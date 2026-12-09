# 应用市场（App Market）

容器部署下的应用市场，让 ClaudeCN 容器里能按需安装服务端工具（git、python、php-fpm、node、cloudflared、rclone、frp 等 30 个）。

本目录是**远程目录（remote catalog）**的发布处：服务端通过 raw.githubusercontent.com 拉取这里的 `catalog.json`，与镜像内置的应用列表**合并**（远端新增条目，远端缺的内置应用保持可见，旧远端数据不会压掉新内置应用）。往目录里加一个应用**不需要重新构建镜像**。

这个地址只是**默认值**：设置 → 应用市场 →「目录来源」可以改填任意 http(s) 地址，指向另一个格式相同的 `catalog.json`（自建市场通常就是内网 http 镜像 + 非标准端口）。改完立刻切换并持久化，重启容器不丢；点「恢复默认」回到公开仓。所以自建市场可以直接照抄本目录的结构发布。

## 工作机制

```
镜像内置目录（builtin，兜底）
        +
远程目录 catalog.json（本目录，可随时更新）
        ↓
应用市场 UI（设置 → 应用市场，仅容器部署可见）
        ↓
安装后端：apt / pip / npm / bun / binary 五种 installer，串行队列执行
```

- 安装落在持久卷（`$CLAUDE_CONFIG_DIR/claude-cn/app-market/`），容器重建不丢。
- apt 安装的应用在容器重建后由服务端启动时的 reconcile 自动补装。
- 磁盘剩余不足 1 GiB 时拒绝新安装。

## catalog.json 字段规范

顶层结构：

```json
{
  "version": 1,
  "revision": "2026-11-28-001",
  "apps": [ ... ]
}
```

`revision` 任意字符串，UI 原样展示，用于区分目录版本；改了内容就递增一次（建议 `日期-序号`）。

每个 app 的字段（服务端做**严格白名单清洗**，未列出的字段一律丢弃）：

| 字段 | 必填 | 说明 |
|---|---|---|
| `id` | 是 | `[a-z0-9][a-z0-9-]{0,63}`，安装/卸载 API 用它寻址 |
| `name` | 否 | 显示名，缺省用 `id`，最长 120 字符 |
| `summary` | 否 | 一句话说明，最长 300 字符 |
| `installer.type` | 是 | `apt` \| `pip` \| `npm` \| `bun` \| `binary` |
| `installer.packages` | apt | 包名数组，每个须匹配 `[A-Za-z0-9][A-Za-z0-9+._@/-]*` |
| `installer.spec` | pip/npm/bun | 包 spec 字符串，最长 200，只允许 `[A-Za-z0-9@/._:~^-]`（shell 元字符直接拒绝，不做转义） |
| `installer.requires` | binary/pip/npm/bun（可选） | 依赖的应用 id 数组，安装前自动先装（只认目录里已有的 id）。例：composer 需要 `["php-fpm"]`，否则装上后运行时报找不到 `php` |
| `installer.aptSources` | apt（可选） | 额外 apt 源。字符串 = 引用内置 curated 源 id；对象 = 完整声明 `{ id, name, url, key 或 keyUrl, suite?, components? }`，**自建市场可以这样加自己的 PPA，不用发版**。`id`/`suite`/`components` 限定字符集（不能逃出 sources.list 那一行），`url`/`keyUrl` 需 http(s) 且不能带凭据，`key` 是 40 位大写指纹（走 keyserver.ubuntu.com） |
| `installer` 合并 | 否 | 同 id 已内置时，远程条目的 `installer` 与内置**逐字段合并**：只覆盖你写出来的字段，没写的（如 `packages`/`aptSources`/`urls`）保留内置值。只给 `name`/`summary` 做改写的条目不会抹掉下载计划 |
| `installer.urls` | binary（可选） | `{ "amd64": "https://…", "arm64": "https://…" }`。**远程目录可以给 binary 应用自带下载地址**，加应用不用重建镜像。地址只要求 http(s) 且不带内嵌凭据——**没有主机白名单、没有 https-only、不限端口**（自建市场常用内网 http 镜像）。不符合的整对丢弃 |
| `skill` | 否（可选） | `{ name, description, whenToUse?, argumentHint?, body }`，装后写成 `<CLAUDE_CONFIG_DIR>/skills/<id>/SKILL.md`，卸载时删除。纯 Markdown，不会被执行 |
| `binDirs` | binary/npm/bun（**仅远程独有 id 有效**） | 安装后导出到 PATH 的目录名。**同 id 已内置时以镜像里的内置声明为准**（解包布局由安装器代码决定，远程写错只会把 PATH 指到空目录），远程值被忽略 |
| `installInputs` | 否（可选） | 安装前选项数组（如版本选择）。每项 `{ key, label, defaultValue?, options?: [{value,label}], required? }`。UI 在点「安装」时弹表单；options 渲染成下拉，defaultValue 是未触碰时的提交值。服务端按声明白名单校验，未知/越界值直接拒绝 |
| `panel` | 否（可选） | `{ "title": "隧道管理", "script": "https://…/panel.ts" }`。`script` 让**面板代码随应用下发**：安装时下载到持久卷、请求时动态加载，加一个带面板的应用不需要新镜像。地址只要求 http(s) 且不带凭据（**没有主机白名单**，自建市场可以直接托管面板）。**只写 `title` 表示面板随镜像内置**（老应用）。面板模块通过 `../sdk.ts` 使用 `fs/path/realExec/bin paths`，见目录下 `panels/` 示例 |

当前内置 curated apt 源只有一个：`ondrej-php`（ondrej/php PPA，PHP 8.x）。自建市场不必动服务端代码——把完整的 `AptSourceDecl` 写进 `installer.aptSources` 即可。

### 地址规则

所有由目录提供的 URL（`installer.urls`、`panel.script`、`installer.aptSources[].url` / `keyUrl`）只校验两件事：

1. 协议是 `http` 或 `https`；
2. URL 里没有内嵌用户名/密码。

主机、端口、是否 https 都不限制。这些 URL 只作为 `curl` 的一个 argv 传入、从不拼进 shell 字符串，所以「不能带凭据」纯粹是避免它们进日志。目录本身仍然是**数据**：字段清洗按白名单逐字段进行，未知字段丢弃。

### 示例

apt 应用：

```json
{
  "id": "sqlite",
  "name": "SQLite",
  "summary": "嵌入式数据库 CLI",
  "installer": { "type": "apt", "packages": ["sqlite3"] }
}
```

binary 应用（下载静态可执行文件）：

```json
{
  "id": "cloudflared",
  "name": "Cloudflare Tunnel",
  "summary": "cloudflared 客户端：把内网服务通过隧道发布到公网",
  "installer": { "type": "binary" },
  "panel": { "title": "隧道管理" }
}
```

带安装前选项（版本选择）的应用：

```json
{
  "id": "php-fpm",
  "name": "PHP-FPM",
  "summary": "PHP FastCGI 进程管理器（8.3.x；sock 监听，nginx 反代即用）",
  "installer": { "type": "apt", "packages": ["php8.3-fpm", "php8.3-cli", "php8.3-curl", "php8.3-mbstring", "php8.3-xml"], "aptSources": ["ondrej-php"] },
  "installInputs": [
    {
      "key": "version",
      "label": "PHP 版本",
      "defaultValue": "8.3.36",
      "options": [
        { "value": "8.3.36", "label": "8.3.36（精确版本）" },
        { "value": "latest", "label": "8.3 最新（跟随 PPA 更新）" }
      ],
      "required": true
    }
  ]
}
```

`installInputs` 的取值含义由服务端安装器解释（`options` 是硬白名单，越界值 API 直接 400）。上例中 `8.3.36` 走 Launchpad build 归档的精确 deb 安装（PPA pool 只留每分支最新 patch），`latest` 走普通 PPA 安装。

注意：binary 类型的下载地址写在 `installer.urls`（见字段表），远程目录可以直接带。地址只要求 **http(s) 且不带内嵌凭据**，没有主机白名单（规则见上面「地址规则」）。服务端 `binaryDownloadUrls()` 仍作为老条目的兜底。

## 当前应用清单（30 个）

| id | 名称 | 类型 | 用途 |
|---|---|---|---|
| git | Git | apt | 版本控制 |
| python3 | Python 3 + pip | apt | Python 运行时与包管理器 |
| php-fpm | PHP-FPM | apt | PHP 8.3 运行时：CLI + FPM + 常用扩展（版本可选，默认 8.3.36） |
| node | Node.js LTS | binary | Node.js 运行时（持久卷，重建不丢） |
| sqlite | SQLite | apt | 嵌入式数据库 CLI |
| mysql-client | MySQL 客户端 | apt | 连接外部 MySQL |
| postgresql-client | PostgreSQL 客户端 | apt | 连接外部 PostgreSQL |
| tools | 常用工具包 | apt | wget / curl / unzip / htop / jq |
| cloudflared | Cloudflare Tunnel | binary | 内网服务发布到公网（带隧道管理面板） |
| ripgrep | ripgrep | apt | 极快的代码搜索（rg） |
| rsync | rsync | apt | 增量文件同步与备份 |
| rclone | rclone | apt | 云存储同步（70+ 后端） |
| aria2 | aria2 | apt | 多协议轻量下载器 |
| tmux | tmux | apt | 终端复用器 |
| caddy | Caddy | binary | 现代 Web 服务器，自动 HTTPS |
| frp | frp | binary | 内网穿透（frps + frpc） |
| codegraph | CodeGraph | binary | 代码知识图谱：预索引成符号+调用图，代码探索更快更准（装后自动注册 /codegraph skill） |
| bugx | BugX | pip | 自主代码审查与测试 agent：并发排查深层 bug、自动跑黑盒/功能测试（装后自动注册 /bugx skill） |
| craft-anything | Craft Anything | binary | 逆向调查与重建引擎：320 个检查工具研究成品软件，结论带证据（装后自动注册 /craft-anything skill） |
| java | Java (OpenJDK 21) | apt | Java 运行时 + 编译器（OpenJDK 21 LTS） |
| go | Go | binary | Go 编译环境（官方 tar 包，持久卷） |
| rust | Rust | binary | Rust 工具链（rustup minimal：rustc + cargo，持久卷） |
| dotnet | .NET 8 SDK | binary | .NET 8 运行时 + SDK（官方 tar 包） |
| deno | Deno | binary | 新一代 JavaScript/TypeScript 运行时 |
| bun | Bun | binary | All-in-one JavaScript 运行时 |
| composer | Composer | binary | PHP 依赖管理（需先装 PHP-FPM） |
| ffmpeg | FFmpeg | apt | 音视频转码/剪辑/推流 |
| ollama | Ollama | binary | 本地跑大模型（约 1.6GB；无 GPU 只适合小模型） |
| redis | Redis | apt | 内存数据库 / 缓存（带状态与启动面板，面板代码随应用下发） |
| hfhub | HFHub | binary | HuggingFace 存储管理器：多 token/多仓库，文件浏览、定时同步、super-squash（内置 Web UI，单二进制） |

## 新增一个应用（不改镜像）

1. 在本目录 `catalog.json` 的 `apps` 里加一个条目，遵守上面的字段规范。
2. 需要管理面板的，把面板模块放到 `panels/<id>/panel.ts`，条目里写 `"panel": { "title": "...", "script": "https://raw.githubusercontent.com/host1syan/ClaudeCN/main/app-market/panels/<id>/panel.ts" }`（见下一节）。
3. 递增 `revision`。
4. 提交推送。服务端每分钟重新拉一次目录（拉取失败保留旧副本），**不需要重启、不需要新镜像**：发布后一分钟内应用市场 UI 就能看到新应用。

限制（现在只剩这些）：

- `apt` / `pip` / `npm` / `bun`：直接加，安装走包管理器。
- `binary`：远程条目自带 `installer.urls` 即可，同样不用发版。只有在**新增一类下载布局**（比如新的压缩格式）时才需要改服务端。

## 应用配套面板（per-app panel）

部分应用可以带一个**管理面板**：设置 → 应用市场 → 应用卡片上的「面板」按钮，打开后能看到应用的状态（如 cloudflared 的隧道列表）并执行面板声明的操作。

**面板随应用下发，不随镜像走。** 加一个带面板的应用同样不需要发版：

| 面板形态 | 怎么下发 |
|---|---|
| 应用自带 Web UI | 面板模块导出 `proxyTarget: { port }`，UI 用 iframe 反代应用自己的页面 |
| 需要服务端读状态/执行动作 | 面板模块导出 `fetchState`（和可选 `runAction`），条目写 `panel.script` |

安装时服务端把 `panel.script` 下载到持久卷 `<config>/claude-cn/app-market/panels/<id>/panel.ts`，并按需旁写 `panels/sdk.ts`；请求时动态 `import()`，模块结构校验不过就不显示面板入口。模块通过 SDK 拿 `fs / path / realExec / binaryInstallRoot / packageInstallRoot / appConfigHome / panelDir`，与系统交互走 `Exec` seam（argv 数组、无 shell）。

可靠性保证（都是实测过的）：

- **已安装的老应用**：远程目录后来才给它加 `panel.script` 时，重新点「安装」会补下载面板，不用卸载重装。
- **面板文件损坏/加载失败**：同样按「缺失」处理，重新点「安装」会重新下载并替换。
- **刚推送的面板源码**：安装时会真的 `import` 一次做校验；失败会改走 GitHub contents API 重取（raw 的 `@main` 有 5 分钟 CDN 缓存），仍失败才让任务报错并把坏文件删掉——不会留下一个「看着装好了但永远打不开」的面板。

### 新增一个面板（不需要发版）

1. 建 `panels/<id>/panel.ts`，按下面的结构导出（示例见 `panels/redis/panel.ts`、`panels/codegraph/panel.ts`）：

   ```ts
   import { sdk } from '../sdk.ts'
   const { realExec, fs, path, binaryInstallRoot } = sdk

   export const panel = {
     title: '我的面板',
     async fetchState() {
       // 失败不要抛——把信息放进 notes，UI 会渲染
       return { title: '我的面板', fields: [], rows: [], notes: [], actions: [], fetchedAt: Date.now() }
     },
     async runAction(_exec: unknown, actionId: string, input: Record<string, string>) {
       return { id: actionId, ok: true, message: '...' }
     },
   }
   export default panel
   ```

2. catalog 条目的 `panel.script` 指向它的 URL（任意 http(s)，自建市场可以托管在自己的服务器上）。
3. 没有必要改 `src/server/services/appMarket/panels/index.ts`，也不需要发版。内置 `panels/<id>.ts` 只是老应用的兜底。

### 重装即换代码（不需要重启进程）

面板按**内容寻址**加载：服务端先把 TS 源码转译，再从 `data:text/javascript` 动态 `import()`。Bun 的模块缓存按文件路径做 key、忽略 `?v=` query，所以早先「重新下载同名文件 + 加 query」会让旧代码继续跑；现在改的是 URL 内容本身，重装后下一次请求就是新代码。

## 应用配套面板（老机制：面板编译进镜像）

内置应用的面板可以随镜像走（服务端进程内的 TS 模块，仓库 `src/server/services/appMarket/panels/<appId>.ts`）。远程目录只能声明「这个应用有面板」（`panel: { title }`）并引用内置实现，不能提供代码——远程数据永远是数据。面板通过 `Exec` seam 与系统交互：argv 数组、无 shell。

### 新增一个内置面板（需要发版）

1. 在 `src/server/services/appMarket/panels/<appId>.ts` 实现 `AppPanel`：

   ```ts
   export const myPanel: AppPanel = {
     title: '我的面板',
     async fetchState(exec) {
       // exec 接收 argv 数组（无 shell），返回 { stdout, stderr }
       // 失败时不要抛 —— 把信息放进 state.notes，UI 会渲染成提示
       const res = await exec(['my-binary', 'status', '--json'])
       // ... 解析 res.stdout，返回 AppPanelState
     },
     async runAction(exec, actionId) {
       // actionId 必须对应 fetchState 返回的 actions 列表
       return { id: actionId, ok: true, message: '...' }
     },
   }
   ```

2. 在 `panels/index.ts` 底部注册：

   ```ts
   import { myPanel } from './myapp.js'
   registerAppPanel('myapp', myPanel)
   ```

3. catalog 条目加 `panel: { title: '我的面板' }`（内置目录与远程目录都可以声明）。
4. UI 是通用的：`AppPanelState`（fields/rows/notes/actions/hint）驱动渲染，新面板不需要改前端代码。
5. 面板代码走和安装器一样的测试基建：假执行器跑 `fetchState`，见 `panels/panels.test.ts`。

### 面板状态结构（UI 契约）

```ts
type AppPanelState = {
  title: string                    // 面板标题（Modal 头）
  fields: { key, label }[]         // 每行展示哪些列，按顺序
  rows: {                          // 行（如隧道列表）
    id, title,
    values: Record<key, string>,   // key ↔ fields.key
    status: 'ok'|'warn'|'error'|'idle',
    statusLabel: string,           // 徽标文案（如「活跃」）
  }[]
  notes: string[]                  // 非行状信息（登录提示、错误文字）
  actions: {                       // UI 渲染成按钮；带 inputs 时渲染成
                                   // 表单（文本框或 options 下拉）+ 提交按钮
    id, label, danger?,
    inputs?: {                     // 动作输入
      key, label,
      defaultValue?: string,       // 预填值——用户改端口即可，不用从零输入
      options?: { value, label }[],// 固定选项——渲染成下拉（如「选择线路」，
                                   // 停用/删除的面板直接列出所有线路，含临时链接）
      placeholder?, secret?, required?,
    }[],
  }[]
  hint?: string                    // 页脚提示（常用命令等）
  fetchedAt: number
}
```

## 目录文件

- `catalog.json` —— 远程目录本体（服务端默认从 `raw.githubusercontent.com/host1syan/ClaudeCN/main/app-market/catalog.json` 拉取，常量 `REMOTE_CATALOG_URL`；设置页可改指向别处）。改用了 raw 而不是 jsDelivr，因为 jsDelivr 对 `@main` 缓存数小时，推送后仍返回旧 revision。raw 本身也有最长 5 分钟的 CDN 缓存，所以刚推送的改动最多 5 分钟后生效。
- `panels/<id>/panel.ts` —— 该应用的面板模块，随应用下发（见上一节）。

镜像内置目录在服务端仓库 `src/server/services/appMarket/catalog.ts`，两边字段规范一致。
