/**
 * Redis panel — running state, version, memory use, and a start action.
 *
 * This module is downloaded with the app and imported by the server, so it
 * talks to the system through the SDK the loader writes beside it (`../sdk.ts`).
 * It proves a remote-only app can ship its own panel without a new image.
 */

import { sdk } from '../sdk.ts'

type Row = {
  id: string
  title: string
  values: Record<string, string>
  status: 'ok' | 'warn' | 'error' | 'idle'
  statusLabel: string
}

const { realExec } = sdk

async function run(argv: string[]): Promise<{ code: number; stdout: string; stderr: string }> {
  try {
    const res = await realExec(argv)
    return { code: 0, stdout: res.stdout ?? '', stderr: res.stderr ?? '' }
  } catch (error) {
    const e = error as { code?: number; stdout?: string; stderr?: string; message?: string }
    return { code: e.code ?? 1, stdout: e.stdout ?? '', stderr: e.stderr ?? e.message ?? '' }
  }
}

async function version(): Promise<string> {
  const res = await run(['redis-server', '--version'])
  const raw = res.stdout || res.stderr || ''
  const m = raw.match(/v=([0-9.]+)/)
  return (m?.[1] ?? raw).trim().slice(0, 40)
}

async function ping(): Promise<string> {
  const res = await run(['redis-cli', 'ping'])
  return res.code === 0 ? (res.stdout || '').trim() : ''
}

export const panel = {
  title: 'Redis 缓存',

  async fetchState() {
    const v = await version()
    const pong = await ping()
    const rows: Row[] = [
      {
        id: 'server',
        title: '服务',
        values: { status: pong === 'PONG' ? '运行中' : '未运行', version: v || '—' },
        status: pong === 'PONG' ? 'ok' : 'idle',
        statusLabel: pong === 'PONG' ? '运行中' : '未运行',
      },
    ]

    if (pong === 'PONG') {
      const info = await run(['redis-cli', 'info', 'memory'])
      const used = info.stdout.match(/used_memory_human:(\S+)/)?.[1] ?? '—'
      const keys = await run(['redis-cli', 'dbsize'])
      rows.push({
        id: 'mem',
        title: '内存',
        values: { used, keys: (keys.stdout || '').trim() || '0' },
        status: 'ok',
        statusLabel: used,
      })
    }

    const notes: string[] = []
    if (pong !== 'PONG') notes.push('Redis 未在运行。用下面的按钮启动，或 `redis-server --daemonize yes`。')

    return {
      title: 'Redis 缓存',
      fields: [
        { key: 'status', label: '状态' },
        { key: 'version', label: '版本' },
      ],
      rows,
      notes,
      actions: [{ id: 'start', label: '启动 Redis（后台）' }],
      hint: '默认监听 127.0.0.1:6379；生产环境请自行配置密码与持久化。',
      fetchedAt: Date.now(),
    }
  },

  async runAction(_exec: unknown, actionId: string) {
    if (actionId !== 'start') throw new Error(`unknown action ${actionId}`)
    const res = await run(['redis-server', '--daemonize', 'yes'])
    const ok = res.code === 0
    return {
      id: actionId,
      ok,
      message: ok ? '已启动 Redis。' : `启动失败：${(res.stderr || res.stdout).trim().slice(0, 300)}`,
    }
  },
}

export default panel
