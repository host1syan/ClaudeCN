# ClaudeCN — Docker 镜像

<div align="center">

[![Docker Hub](https://img.shields.io/badge/Docker_Hub-host1syan/claude--cn-blue)](https://hub.docker.com/r/host1syan/claude-cn)
[![GitHub](https://img.shields.io/badge/GitHub-host1syan/ClaudeCN-black)](https://github.com/host1syan/ClaudeCN)
[![中文](https://img.shields.io/badge/中文-当前-blue)](#中文)
[![English](https://img.shields.io/badge/English-Available-green)](#english)

</div>

镜像标签：`latest`、`v1.1.4`（当前版本以 `/api/version` 或设置页显示为准）。多架构：`linux/amd64` + `linux/arm64`。

---

## 中文

### 这是什么

ClaudeCN 是一套中文提示词为主的智能体工作台。桌面端有终端 CLI、本地服务端和图形界面；这个 Docker 镜像是同一套前端的**无头 Web 版**：

- **浏览器即用**：打开 `http://服务器:3456` 就能用，不需要装 Bun / Node.js / 桌面客户端。
- **中文 Agent 工作流**：任务管理、验证 Agent、工具提示词的默认语言是中文。
- **多会话工作台**：标签页、项目切换、会话历史、分支与 Worktree 隔离、代码 Diff、权限审批。
- **多模型渠道**：Anthropic 兼容接口、第三方网关、本地模型；渠道与密钥在设置页配置。
- **H5 远程访问**：手机浏览器通过同一个令牌访问。
- **IM 接入**：Telegram、飞书、微信、钉钉。
- **应用市场（仅容器版）**：在容器内一键安装 git / python / node / go / rust / ffmpeg / ollama 等工具链，装完自动注册对应的 skill 或面板。
- **在线升级**：设置页可以直接拉新镜像并原地替换，`/data` 不受影响。
- **magpie 路由面板**：设置页内嵌 `/magpie/`，管理模型请求路由。

不包含：PHP-FPM、`/php/` 站点、内置数据库。旧版镜像里的 PHP 7.4 已经移除，需要 PHP 请在应用市场安装。

### 最少启动

```bash
docker pull host1syan/claude-cn:latest

docker run -d \
  --name claude-cn \
  --restart unless-stopped \
  -p 3456:3456 \
  -e CLAUDE_H5_TOKEN=your_secret_token \
  -v claude-data:/data \
  host1syan/claude-cn:latest
```

打开 `http://localhost:3456`，用 `CLAUDE_H5_TOKEN` 登录。

两个要点：

- **`--restart unless-stopped` 必须加**。镜像没有 init 系统，`/entrypoint.sh` 就是 PID 1；容器退出后不会自己回来。在线升级也依赖这条策略。
- **不设 `CLAUDE_H5_TOKEN` 也能启动**，但外部访问就没有鉴权守卫：镜像内置 `CC_CN_DOCKER_MODE=1`，任何能连到 3456 端口的人都能直接使用。只要端口可能被他人触达，就必须设令牌。

### 环境变量

| 变量 | 必需 | 说明 |
|------|------|------|
| `CLAUDE_H5_TOKEN` | 强烈建议 | H5 访问令牌。启动时写入 `/data/.claude/claude-cn/settings.json` 的 `h5Access`（只在文件不存在时写入），之后也可在设置页改。 |
| `WEBDAV_USER` / `WEBDAV_PASSWORD` | 可选 | **两个都设**才启用 WebDAV（`http://host:3456/webdav/`）。不设则只打印 `WebDAV disabled` 并继续启动。 |
| `ANTHROPIC_AUTH_TOKEN` | 可选 | 模型 API 密钥；也可在设置页填。 |
| `ANTHROPIC_BASE_URL` | 可选 | Anthropic 兼容网关地址。 |
| `ANTHROPIC_MODEL` | 可选 | 默认模型。 |
| `ANTHROPIC_DEFAULT_SONNET_MODEL` / `_HAIKU_MODEL` / `_OPUS_MODEL` | 可选 | 按档位覆盖模型名。 |
| `API_TIMEOUT_MS` | 可选 | 请求超时，默认 `3000000`。 |
| `CC_CN_LOCAL_ACCESS_TOKEN` | 可选 | 适配器 ↔ 服务端本地鉴权令牌；不设则每次启动随机生成。 |

镜像已内置这些默认值，不用手动传：

```
SERVER_HOST=0.0.0.0   SERVER_PORT=3457
HOME=/data/php         CLAUDE_CONFIG_DIR=/data/.claude
DISABLE_TELEMETRY=1   CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC=1
CC_CN_DOCKER_MODE=1    IS_SANDBOX=1
MAGPIE_HOME=/data/php/magpie   MAGPIE_WEB_PORT=4430   MAGPIE_GATEWAY_PORT=4425
```

> 内网端口是 3457（Bun 服务）和 4430/4425（magpie），全部只监听回环，对外只有 nginx 的 3456。

### 端口与路由

| 路径 | 说明 |
|------|------|
| `/` | Web 工作台（nginx → 127.0.0.1:3457） |
| `/health` | 健康检查，不受 H5 开关影响（HEALTHCHECK 用的就是它） |
| `/webdav/` | WebDAV，需设 `WEBDAV_USER` + `WEBDAV_PASSWORD` |
| `/magpie/` | magpie 路由面板 |
| `/api/version` | 当前版本与最新版本 |

镜像只 `EXPOSE 3456`，宿主侧映射 `-p 3456:3456`。

### 数据持久化

所有持久状态都在 `/data`：

| 路径 | 内容 |
|------|------|
| `/data/.claude/` | 账号、会话、Skills、插件、渠道与 H5 设置 |
| `/data/php/` | 容器 `HOME`，用户工作区通常也在这里 |
| `/data/php/autostart.d/` | 你在容器里自建服务的启动 hook |

```bash
# Docker 卷
-v claude-data:/data

# 或宿主机目录
-v /path/to/claude-data:/data
```

容器升级只替换镜像自带的路径，`/data` 里的东西一律不动。

### 自启动服务

镜像没有 systemd / init。要让自己装的服务（中转、worker、定时器）随容器启动，把脚本放进持久卷：

```bash
mkdir -p /data/php/autostart.d
cat > /data/php/autostart.d/01-my-relay.sh <<'EOF'
#!/bin/bash
set -uo pipefail
pgrep -f 'my-relay' >/dev/null && exit 0
setsid nohup /data/php/bin/my-relay --config /data/php/my-relay.toml \
  >>/data/php/logs/my-relay.log 2>&1 &
EOF
chmod +x /data/php/autostart.d/01-my-relay.sh
```

规则：按文件名排序执行（用 `NN-` 前缀排依赖）、必须幂等、长驻服务要 `setsid nohup ... &` 后立即返回、单脚本最长 60 秒。失败或语法坏的脚本会被跳过并记日志，不影响其他服务，也不会阻止容器启动。

预检：

```bash
docker exec claude-cn claude-cn-autostart --check
docker exec claude-cn cat /data/php/logs/autostart.log
```

### 应用市场

只在容器版出现（服务端报 `runtime: 'docker'` 时设置页才渲染这个标签）。目录 = 内置快照 + 远端目录（默认从公开仓的 `app-market/catalog.json` 拉，一分钟刷新）。支持 apt / pip / npm / bun / binary 五类安装器，装到 `/data/.claude/claude-cn/app-market/`，容器重建不丢。apt 类应用在启动时自动核对并补装。

- 目录来源可以在设置页改：填任意 http(s) 的 `catalog.json` 地址即可接入自建市场，修复面板或新增 binary 应用不需要重新打镜像。
- 远端条目只按**已定义字段**覆盖内置条目，`binDirs`（安装布局）永远以内置为准。
- 安装结果按事实校验：apt 装完查 dpkg 真实状态、binary 装完检查 `binDirs` 非空，不再只看退出码。
- 面板随应用下发，下载到持久卷后按内容寻址加载，重装立即生效。

### 在线升级

设置 → 镜像升级。默认仓库是 **`docker.1panel.live`**（Docker Hub 在部分大陆网络不可达），下拉里也有 `registry-1.docker.io`，其他镜像可手填。升级会拉新镜像、解层替换镜像自带路径、重启进程；`/data` 不动。

升级后必须重启进程才加载新文件；如果开了「自启动 hook」，重启会自动带回你的服务。

### H5 访问与关闭

H5 是「把本机工作台暴露到浏览器」的机制，不是公开 SaaS 登录。拿到令牌即可访问核心聊天能力，只应放在可控网络里。

需要临时对外关掉时，不要停容器，创建一个标记文件即可（nginx 每请求 stat，立即生效）：

```bash
touch /data/php/.h5-off   # 对外 503
rm /data/php/.h5-off      # 恢复
```

`/health` 不受影响，健康检查不会因此失败。

### 常用命令

```bash
docker logs -f claude-cn
docker exec -it claude-cn bash
docker exec claude-cn sh -c 'cat /entrypoint.sh | head -5'   # 看引导脚本版本
docker restart claude-cn
docker inspect claude-cn --format '{{.State.Status}} {{.State.Health.Status}}'
```

### 排障

**打开页面一直转圈 / 500**

```bash
docker logs claude-cn | tail -50
docker exec claude-cn ls /app/desktop/dist/frontend-integrity.json
```

镜像带前端完整性校验：`frontend-integrity.json` 与 dist 任一文件不匹配，前端会拒绝服务并返回 500。出现这种情况说明镜像被改过，重新 `docker pull` 一个干净镜像。

**上传大文件失败**：nginx `client_max_body_size` 是 100M，超过就返回 413。文件管理器会给出「文件过大（上限 100 MB）」。

**WebDAV 连不上**

```bash
docker exec claude-cn ls -l /etc/nginx/.htpasswd-webdav
docker inspect claude-cn --format '{{range .Config.Env}}{{println .}}{{end}}' | grep WEBDAV
```

两个变量缺一个就不会生成密码文件。

**服务重启后没了**：确认用了 `--restart unless-stopped`，且你的服务写进了 `/data/php/autostart.d/`（改 `/entrypoint.sh` 没有用，升级会把它覆盖回去）。

**升级后版本号没变**：镜像没拉到新版本。确认 `docker.1panel.live` 或你填的镜像可达；也可以手动 `docker pull` 后在设置页重试。

**容器起不来且无限重启**

```bash
docker update --restart=no claude-cn
docker logs claude-cn
```

最常见的两种原因：`/data` 权限不对，或手动往镜像里塞了与镜像版本不匹配的 `entrypoint.sh` / `server.js`。

### 安全提示

1. 端口暴露到公网前必须设强 `CLAUDE_H5_TOKEN`。
2. 不在需要时不要映射 3456 到 `0.0.0.0`；内网用就绑内网地址。
3. WebDAV 密码同样要强，它直接映射 `/data`。
4. 定期 `docker pull` 新镜像获取修复。

### 链接

- 仓库与源码：[github.com/host1syan/ClaudeCN](https://github.com/host1syan/ClaudeCN)
- 桌面端与更新说明：[github.com/host1syan/ClaudeCN/releases](https://github.com/host1syan/ClaudeCN/releases)
- 问题反馈：[github.com/host1syan/ClaudeCN/issues](https://github.com/host1syan/ClaudeCN/issues)

### 许可证

MIT。原始 Claude Code 源码版权归 Anthropic 所有。

---

## English

### What this is

ClaudeCN is a Chinese-first agent workbench. This Docker image is the **headless web build** of the same frontend:

- **Browser only** — open `http://host:3456`; no Bun, Node.js, or desktop client required.
- **Chinese-first agent workflow** — task management, verifier agent, and tool prompts default to Chinese.
- **Multi-session workbench** — tabs, project switching, session history, branch/worktree isolation, diffs, permission approvals.
- **Multi-provider** — Anthropic-compatible APIs, third-party gateways, local models; configured in Settings.
- **H5 remote access** — phone browsers use the same token.
- **IM adapters** — Telegram, Feishu, WeChat, DingTalk.
- **App market (container only)** — install git / python / node / go / rust / ffmpeg / ollama inside the container; tools register their own skill or panel.
- **In-place upgrade** — pull a new image from Settings; `/data` is untouched.
- **magpie panel** — request-routing UI embedded at `/magpie/`.

Not included: PHP-FPM, the `/php/` site, a database. PHP 7.4 was removed from the image; install PHP from the app market if you need it.

### Minimal run

```bash
docker pull host1syan/claude-cn:latest

docker run -d \
  --name claude-cn \
  --restart unless-stopped \
  -p 3456:3456 \
  -e CLAUDE_H5_TOKEN=your_secret_token \
  -v claude-data:/data \
  host1syan/claude-cn:latest
```

Open `http://localhost:3456` and log in with `CLAUDE_H5_TOKEN`.

Two things to know:

- **`--restart unless-stopped` is required.** The image has no init system; `/entrypoint.sh` is PID 1 and the container does not come back by itself. In-place upgrades rely on this policy too.
- **The container starts without `CLAUDE_H5_TOKEN`**, but then nothing guards external access: the image sets `CC_CN_DOCKER_MODE=1`, so anyone who can reach port 3456 can use it. Set a token whenever the port is reachable by others.

### Environment variables

| Variable | Required | Notes |
|----------|----------|-------|
| `CLAUDE_H5_TOKEN` | Strongly recommended | H5 access token, seeded into `/data/.claude/claude-cn/settings.json` (`h5Access`, only when that file does not exist yet). Editable later in Settings. |
| `WEBDAV_USER` / `WEBDAV_PASSWORD` | Optional | Both must be set to enable WebDAV at `/webdav/`. Otherwise the entrypoint logs `WebDAV disabled` and continues. |
| `ANTHROPIC_AUTH_TOKEN` | Optional | Model API key; can also be set in Settings. |
| `ANTHROPIC_BASE_URL` | Optional | Anthropic-compatible gateway URL. |
| `ANTHROPIC_MODEL` | Optional | Default model. |
| `ANTHROPIC_DEFAULT_SONNET_MODEL` / `_HAIKU_MODEL` / `_OPUS_MODEL` | Optional | Per-tier model overrides. |
| `API_TIMEOUT_MS` | Optional | Request timeout, default `3000000`. |
| `CC_CN_LOCAL_ACCESS_TOKEN` | Optional | Adapter ↔ server token; random per boot when unset. |

Baked-in defaults (no need to pass):

```
SERVER_HOST=0.0.0.0   SERVER_PORT=3457
HOME=/data/php         CLAUDE_CONFIG_DIR=/data/.claude
DISABLE_TELEMETRY=1   CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC=1
CC_CN_DOCKER_MODE=1    IS_SANDBOX=1
MAGPIE_HOME=/data/php/magpie   MAGPIE_WEB_PORT=4430   MAGPIE_GATEWAY_PORT=4425
```

> Internal ports 3457 (Bun) and 4430/4425 (magpie) are loopback-only. Only nginx's 3456 is reachable from outside.

### Routes

| Path | What |
|------|------|
| `/` | Web workbench (nginx → 127.0.0.1:3457) |
| `/health` | Health check; unaffected by the H5 switch |
| `/webdav/` | WebDAV (needs both WEBDAV vars) |
| `/magpie/` | magpie routing panel |
| `/api/version` | Current and latest version |

The image only `EXPOSE 3456`.

### Persistence

| Path | Content |
|------|---------|
| `/data/.claude/` | Accounts, sessions, skills, plugins, providers, H5 settings |
| `/data/php/` | Container `HOME`; user workspaces usually live here |
| `/data/php/autostart.d/` | Your boot hooks |

Upgrades replace only image-owned paths; `/data` is never touched.

### Autostart hooks

There is no init system. Put scripts under `/data/php/autostart.d/` (run in filename order, `NN-` prefix for dependencies). Rules: idempotent, background long-running services with `setsid nohup … &` and return, 60 s cap per script. A broken or failing hook is skipped and logged; it cannot block startup.

```bash
docker exec claude-cn claude-cn-autostart --check
docker exec claude-cn cat /data/php/logs/autostart.log
```

### App market

Container-only (rendered when the server reports `runtime: 'docker'`). Catalog = builtin snapshot + remote catalog (fetched from the public repo's `app-market/catalog.json` every minute). Installers: apt / pip / npm / bun / binary; installs live under `/data/.claude/claude-cn/app-market/` and survive container rebuilds. apt apps are reconciled on boot.

- The catalog source is editable in Settings: any http(s) `catalog.json` works, so a self-hosted market and its own apt PPAs need no image rebuild.
- Remote entries override builtin ones **per defined field**; `binDirs` (an installer layout fact) always stays builtin-owned.
- Installs are verified by fact, not exit code: dpkg status after apt, non-empty `binDirs` after binary, `.tar.xz`/`.tar.bz2` actually unpacked.
- Panels ship with the app and load content-addressed from the volume, so a reinstall takes effect immediately.

### In-place upgrade

Settings → image upgrade. Default registry is **`docker.1panel.live`** (Docker Hub is unreachable from many mainland networks); `registry-1.docker.io` is in the same dropdown and any other mirror can be typed. An upgrade pulls layers, replaces image-owned paths, and restarts; `/data` stays.

### Turning H5 off temporarily

```bash
touch /data/php/.h5-off   # external requests get 503
rm /data/php/.h5-off      # back to normal
```

nginx stats it per request; `/health` is unaffected.

### Troubleshooting

- **Blank page / 500** — the image verifies `desktop/dist` against `frontend-integrity.json`; any mismatch makes it refuse to serve. Pull a clean image.
- **Uploads over 100 MB fail** — nginx `client_max_body_size` is 100M, returning 413.
- **WebDAV fails** — both `WEBDAV_USER` and `WEBDAV_PASSWORD` must be set.
- **Your service disappears after restart** — use `--restart unless-stopped` and put it in `/data/php/autostart.d/`; editing `/entrypoint.sh` does not survive upgrades.
- **Version unchanged after upgrade** — the new image was not pulled; check registry reachability.
- **Crash loop** — `docker update --restart=no claude-cn`, then read `docker logs`. Usual causes: wrong `/data` permissions, or a hand-copied `entrypoint.sh` / `server.js` that does not match the image.

### Security

1. Always set a strong `CLAUDE_H5_TOKEN` before exposing 3456.
2. Do not publish 3456 on `0.0.0.0` unless you mean to.
3. WebDAV maps `/data` directly — use a strong password.
4. Pull new images regularly.

### Links

- Source: [github.com/host1syan/ClaudeCN](https://github.com/host1syan/ClaudeCN)
- Releases: [github.com/host1syan/ClaudeCN/releases](https://github.com/host1syan/ClaudeCN/releases)
- Issues: [github.com/host1syan/ClaudeCN/issues](https://github.com/host1syan/ClaudeCN/issues)

### License

MIT. Original Claude Code source is copyright Anthropic.
