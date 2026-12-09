/**
 * HFHub panel — runs the app's own web UI behind the market's reverse proxy.
 *
 * hfhub ships a complete single-page UI (tokens / storages / sync jobs /
 * file browser). The panel therefore declares a proxyTarget: the iframe loads
 * the UI through /api/app-market/panel/hfhub/proxy/ and every call the page
 * makes is forwarded to the local process, so no separate form UI is needed.
 *
 * Lifecycle: fetchState spawns the binary when it is not running and waits for
 * /api/state to answer, so the iframe (rendered after fetchState resolves)
 * finds a live upstream. Config lives on the persistent volume
 * (app-market/config/hfhub) via HFHUB_HOME, and the credential key is a
 * generated secret persisted next to it — the machine-derived fallback would
 * change when the container is recreated, silently breaking saved tokens.
 *
 * This module is downloaded with the app and imported by the server; it talks
 * to the system only through the SDK written beside it (`../sdk.ts`).
 */

import { sdk } from '../sdk.ts'

const { fs, path, realExec, binaryInstallRoot, appConfigHome } = sdk

const APP_ID = 'hfhub'
const PORT = 8787

type Row = {
  id: string
  title: string
  values: Record<string, string>
  status: 'ok' | 'warn' | 'error' | 'idle'
  statusLabel: string
}

/** Spawn the binary detached, with HFHUB_HOME/SECRET in its environment. */
async function spawnDetached(bin: string, logFile: string, pid: string, env: Record<string, string>): Promise<void> {
  const quoted = `'${bin}'`
  const inner = `nohup ${quoted} -addr 127.0.0.1:${PORT} >> '${logFile}' 2>&1 & echo $! > '${pid}'`
  // `env` is prepended so the process inherits the panel's environment (PATH)
  // plus the two app variables. realExec passes env when given; use it here so
  // PATH stays intact and HFHUB_* lands on the child.
  await realExec(['sh', '-c', inner], { env: { ...process.env, ...env } })
}

function binPath(): string {
  return path.join(binaryInstallRoot(), APP_ID, 'hfhub')
}

/** Generated once, then read back: a stable key keeps stored tokens decryptable. */
function secret(): string {
  const file = path.join(appConfigHome(APP_ID), '.secret')
  try {
    const value = fs.readFileSync(file, 'utf8').trim()
    if (value) return value
  } catch {
    // not written yet
  }
  const hex = Array.from(crypto.getRandomValues(new Uint8Array(32)))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('')
  fs.mkdirSync(path.dirname(file), { recursive: true })
  fs.writeFileSync(file, hex, { mode: 0o600 })
  return hex
}

function pidFile(): string {
  return path.join(appConfigHome(APP_ID), 'run.pid')
}

function readPid(): number | null {
  try {
    const pid = parseInt(fs.readFileSync(pidFile(), 'utf8').trim(), 10)
    return Number.isFinite(pid) && pid > 0 ? pid : null
  } catch {
    return null
  }
}

function pidAlive(pid: number): boolean {
  try {
    const cmdline = fs.readFileSync(`/proc/${pid}/cmdline`, 'utf8')
    return cmdline.includes('hfhub')
  } catch {
    return false
  }
}

async function probe(): Promise<{ ok: boolean }> {
  try {
    const res = await fetch(`http://127.0.0.1:${PORT}/api/state`, { signal: AbortSignal.timeout(1500) })
    if (!res.ok) return { ok: false }
    await res.json()
    return { ok: true }
  } catch {
    return { ok: false }
  }
}

async function start(): Promise<void> {
  const existing = readPid()
  if (existing !== null && pidAlive(existing)) return
  fs.mkdirSync(appConfigHome(APP_ID), { recursive: true })
  const logFile = path.join(appConfigHome(APP_ID), 'hfhub.log')
  // Detached via sh: the server process owns no child relation, and the pid
  // file is what later calls reconcile against.
  await spawnDetached(binPath(), logFile, pidFile(), {
    HFHUB_HOME: appConfigHome(APP_ID),
    HFHUB_SECRET: secret(),
  })
  // Wait for the listener so the iframe does not race a 502.
  for (let i = 0; i < 20; i++) {
    await new Promise((r) => setTimeout(r, 150))
    if ((await probe()).ok) return
  }
}

async function stop(): Promise<void> {
  const pid = readPid()
  if (pid !== null && pidAlive(pid)) {
    try { process.kill(pid, 'SIGTERM') } catch { /* already gone */ }
  }
  try { fs.rmSync(pidFile(), { force: true }) } catch { /* absent */ }
}

export const panel = {
  title: 'HFHub',
  proxyTarget: { port: PORT, lifecycle: 'stateful' },

  async fetchState() {
    const before = await probe()
    if (!before.ok) {
      await start()
    }
    const up = await probe()
    const pid = readPid()
    const running = pid !== null && pidAlive(pid)
    const rows: Row[] = [
      {
        id: 'hfhub',
        title: 'HFHub',
        values: {
          status: up.ok ? '运行中' : '未运行',
          port: String(PORT),
          pid: running && pid ? String(pid) : '—',
          home: appConfigHome(APP_ID),
        },
        status: up.ok ? 'ok' : 'error',
        statusLabel: up.ok ? '运行中' : '未运行',
      },
    ]
    return {
      title: 'HFHub',
      fields: [
        { key: 'status', label: '状态' },
        { key: 'port', label: '端口' },
        { key: 'pid', label: 'PID' },
        { key: 'home', label: '配置目录' },
      ],
      rows,
      notes: up.ok
        ? ['上方即 HFHub 的完整界面：令牌、仓库、同步任务与文件浏览都在其中操作。']
        : [`HFHub 未能在 127.0.0.1:${PORT} 启动，查看 ${path.join(appConfigHome(APP_ID), 'hfhub.log')}。`],
      actions: [
        { id: 'restart', label: '重启服务' },
        { id: 'stop', label: '停止服务', danger: true },
      ],
      hint: '面板打开时会自动拉起服务；配置与令牌保存在持久卷，重建容器不丢。',
      fetchedAt: Date.now(),
    }
  },

  async runAction(_exec, actionId) {
    switch (actionId) {
      case 'restart': {
        await stop()
        await start()
        const up = await probe()
        return { id: actionId, ok: up.ok, message: up.ok ? 'HFHub 已重启。' : 'HFHub 重启后未响应，请查看日志。' }
      }
      case 'stop': {
        await stop()
        return { id: actionId, ok: true, message: 'HFHub 已停止。再次打开面板会自动启动。' }
      }
      default:
        throw new Error(`unknown action ${actionId}`)
    }
  },
}
