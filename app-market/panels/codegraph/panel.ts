/**
 * CodeGraph panel — index status and the installed CLI version.
 *
 * This module is downloaded with the app and imported by the server, so it
 * talks to the system through the SDK the loader writes beside it (`../sdk.ts`).
 * It is the reference shape for a panel that does not ship with the image.
 */

import { sdk } from '../sdk.ts'

type Row = {
  id: string
  title: string
  values: Record<string, string>
  status: 'ok' | 'warn' | 'error' | 'idle'
  statusLabel: string
}

const { fs, path, realExec, binaryInstallRoot, appConfigHome } = sdk

function cliPath(): string {
  return path.join(binaryInstallRoot(), 'codegraph', 'bin', 'codegraph')
}

async function version(): Promise<string> {
  const bin = cliPath()
  if (!fs.existsSync(bin)) return ''
  const res = await realExec([bin, '--version']).catch(() => null)
  return (res?.stdout ?? '').trim()
}

function indexes(): string[] {
  // Projects are indexed per working tree; findings live in <project>/.codegraph.
  const roots = ['/data/php/newcc', '/data/workspace', process.cwd()]
  const seen = new Set<string>()
  for (const root of roots) {
    const db = path.join(root, '.codegraph')
    try {
      if (fs.existsSync(db)) seen.add(root)
    } catch {
      // unreadable dir — ignore
    }
  }
  return [...seen]
}

export const panel = {
  title: 'CodeGraph 代码知识图谱',

  async fetchState() {
    const rows: Row[] = []
    const notes: string[] = []
    const bin = cliPath()
    const v = await version()

    if (!v) {
      notes.push('未找到 codegraph 可执行文件。重新安装本应用即可。')
    } else {
      rows.push({
        id: 'cli',
        title: 'CLI',
        values: { version: v, path: bin },
        status: 'ok',
        statusLabel: '可用',
      })
    }

    for (const root of indexes()) {
      const db = path.join(root, '.codegraph')
      let size = ''
      try {
        const st = fs.statSync(db)
        size = st.isDirectory() ? '目录' : `${Math.round(st.size / 1024)} KB`
      } catch {
        size = '—'
      }
      rows.push({
        id: root,
        title: root,
        values: { path: root, index: db, size },
        status: 'ok',
        statusLabel: '已索引',
      })
    }
    if (!indexes().length && v) {
      notes.push('还没有项目索引。在项目里运行 `/codegraph init` 或 `codegraph init -i`。')
    }

    const configHome = appConfigHome('codegraph')
    try {
      fs.mkdirSync(configHome, { recursive: true })
    } catch {
      // best effort
    }

    return {
      title: 'CodeGraph 代码知识图谱',
      fields: [
        { key: 'version', label: '版本' },
        { key: 'path', label: '路径' },
        { key: 'index', label: '索引位置' },
        { key: 'size', label: '大小' },
      ],
      rows,
      notes,
      actions: [
        {
          id: 'reindex',
          label: '对当前项目重建索引',
          inputs: [{ key: 'project', label: '项目路径', placeholder: '/data/php/newcc', required: true }],
        },
      ],
      hint: '索引在 codegraph serve --mcp 运行时自动同步；手动重建用上面的按钮。',
      fetchedAt: Date.now(),
    }
  },

  async runAction(_exec: unknown, actionId: string, input: Record<string, string>) {
    if (actionId !== 'reindex') throw new Error(`unknown action ${actionId}`)
    const project = (input.project ?? '').trim()
    if (!project || !fs.existsSync(project)) throw new Error('项目路径不存在')
    const bin = cliPath()
    if (!fs.existsSync(bin)) throw new Error('codegraph 未安装')
    const res = await realExec([bin, 'index', '-f'], { cwd: project }).catch((e: Error) => ({ stdout: '', stderr: e.message }))
    return {
      id: actionId,
      ok: true,
      message: `已重建 ${project} 的索引。${(res.stdout || res.stderr || '').trim().slice(0, 300)}`,
    }
  },
}

export default panel
