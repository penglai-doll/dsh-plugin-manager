// dsh-plugin-manager — Host half.
//
// A formal (composition-mounted) plugin, modeled on the LocalWhale desktop
// bridge: plain ESM, named exports, webServer routes registered under a
// ctx.effect so teardown removes them. It serves a same-origin JSON API under
// /plugin-manager/* for the client half, and manages two plugin planes:
//
//   - Agent presets (agentPresets service): list / read / validate / copy /
//     remove, plus per-row enable/disable by line surgery on the preset's
//     agent.cordis.yml (user presets only; shipped presets are read-only).
//   - Dynamic Cordis plugins (dynamicCordisRunner service): frame-wide
//     inventory and panel-driven stop.
//
// Trust: the routes are served on the same host/port as the Web UI itself and
// perform the same mutations a user could do from the shipped settings pages.
// No auth is added beyond that boundary; keep this plugin on loopback hosts.

export const name = 'plugin-manager'
export const inject = ['agentPresets', 'webServer', 'dynamicCordisRunner', 'agents', 'fs']

function errText(e) {
  if (e == null) return 'unknown error'
  if (typeof e === 'object' && e.message != null) return String(e.message)
  return String(e)
}

// Minimal parser for agent.cordis.yml top-level rows. It only recognizes
// `- id: x` at column 0 and `name:` / `disabled:` at exactly two-space indent,
// so group members (4-space indent) and block-scalar bodies (6+ indent) never
// leak into the top-level row view. It never rewrites anything on its own.
function parseRows(text) {
  const lines = String(text).split(/\r?\n/)
  const rows = []
  let current = null
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]
    const m = /^- id:\s*(\S+)\s*$/.exec(line)
    if (m) {
      current = { rowId: m[1], name: '', disabled: false, dynamicDisabled: false, start: i, end: i }
      rows.push(current)
      continue
    }
    if (current === null) continue
    current.end = i
    if (/^\s{2}name:\s*.*$/.test(line) && current.name === '') {
      current.name = line.slice(2).replace(/^name:\s*/, '').replace(/^['"]|['"]$/g, '').trim()
    }
    if (/^\s{2}disabled:\s*.*$/.test(line)) {
      const val = line.slice(2).replace(/^disabled:\s*/, '').trim()
      if (val === 'true') current.disabled = true
      else if (val === 'false') current.disabled = false
      else current.dynamicDisabled = true
    }
  }
  return rows
}

// Line surgery: enable removes the row's `disabled:` line, disable writes (or
// inserts after `name:`) a literal `disabled: true`. Everything else is kept
// byte-for-byte.
function setRowEnabled(text, rowId, enabled) {
  const lines = String(text).split(/\r?\n/)
  const rows = parseRows(text)
  const row = rows.find((r) => r.rowId === rowId)
  if (row === undefined) return { ok: false, error: '找不到行: ' + rowId }
  let nameIdx = -1
  let disabledIdx = -1
  for (let i = row.start; i <= row.end; i++) {
    if (/^\s{2}name:/.test(lines[i]) && nameIdx < 0) nameIdx = i
    if (/^\s{2}disabled:/.test(lines[i])) disabledIdx = i
  }
  if (enabled) {
    if (disabledIdx >= 0) lines.splice(disabledIdx, 1)
  } else {
    if (disabledIdx >= 0) {
      lines[disabledIdx] = '  disabled: true'
    } else {
      const anchor = nameIdx >= 0 ? nameIdx : row.start
      lines.splice(anchor + 1, 0, '  disabled: true')
    }
  }
  const out = lines.join('\n')
  return { ok: true, text: out, rows: parseRows(out) }
}

export function apply(ctx) {
  const ap = ctx.agentPresets
  const runner = ctx.dynamicCordisRunner
  const agents = ctx.agents

  function sendJson(res, status, payload) {
    res.statusCode = status
    res.setHeader('Content-Type', 'application/json; charset=utf-8')
    res.setHeader('Cache-Control', 'no-store')
    res.setHeader('X-Content-Type-Options', 'nosniff')
    res.end(JSON.stringify(payload))
  }

  function readBody(req) {
    return new Promise((resolve, reject) => {
      const chunks = []
      let size = 0
      req.on('data', (chunk) => {
        chunks.push(chunk)
        size += chunk.length
        if (size > 1 << 20) {
          reject(new Error('请求体过大'))
          req.destroy()
        }
      })
      req.on('end', () => {
        if (chunks.length === 0) return resolve({})
        try {
          resolve(JSON.parse(Buffer.concat(chunks).toString('utf8')))
        } catch {
          reject(new Error('请求体不是合法 JSON'))
        }
      })
      req.on('error', reject)
    })
  }

  // ---- preset plane ---------------------------------------------------------

  async function presetRows(p) {
    try {
      const text = await ap.read(p.id)
      const rows = parseRows(text)
      return { total: rows.length, disabled: rows.filter((r) => r.disabled || r.dynamicDisabled).length }
    } catch {
      return null
    }
  }

  async function listPresets() {
    const list = await ap.list()
    const out = []
    for (const p of list) {
      out.push({
        id: p.id,
        trust: p.trust,
        path: p.path,
        broken: p.broken == null ? null : String(p.broken),
        rows: await presetRows(p),
      })
    }
    return out
  }

  // ---- dynamic plane ---------------------------------------------------------

  function inventoryRows() {
    return runner.inventory().map((r) => ({
      pluginId: r.pluginId,
      agentId: r.agentId,
      running: !!r.activeRun,
      currentPackageId: r.currentPackageId ?? null,
      nextPackageId: r.nextPackageId ?? null,
      packages: (r.packages || []).map((p) => ({
        packageId: p.packageId,
        name: p.name,
        purpose: p.purpose,
        hasHostHalf: p.hasHostHalf,
        hasClientHalf: p.hasClientHalf,
      })),
    }))
  }

  // ---- routing ----------------------------------------------------------------

  ctx.effect(() => ctx.webServer.register({
    kind: 'prefix',
    path: '/plugin-manager',
    handler: async (req, res) => {
      let pathname = req.url || '/'
      const q = pathname.indexOf('?')
      let queryString = ''
      if (q >= 0) {
        queryString = pathname.slice(q + 1)
        pathname = pathname.slice(0, q)
      }
      const params = new URLSearchParams(queryString)
      const method = req.method || 'GET'
      try {
        if (pathname === '/plugin-manager/list' && method === 'GET') {
          return sendJson(res, 200, await listPresets())
        }
        if (pathname === '/plugin-manager/meta' && method === 'GET') {
          return sendJson(res, 200, {
            defaultId: ap.defaultId == null ? '' : String(ap.defaultId),
            authorable: !!ap.authorable,
          })
        }
        if (pathname === '/plugin-manager/read' && method === 'GET') {
          const id = params.get('id')
          if (!id) return sendJson(res, 400, { ok: false, error: '缺少 id 参数' })
          const text = await ap.read(id)
          return sendJson(res, 200, { text })
        }
        if (pathname === '/plugin-manager/rows' && method === 'GET') {
          const id = params.get('id')
          if (!id) return sendJson(res, 400, { ok: false, error: '缺少 id 参数' })
          const text = await ap.read(id)
          return sendJson(res, 200, { ok: true, rows: parseRows(text) })
        }
        if (pathname === '/plugin-manager/validate' && method === 'GET') {
          const id = params.get('id')
          if (!id) return sendJson(res, 400, { ok: false, error: '缺少 id 参数' })
          try {
            await ap.standingKeyFor(id)
            return sendJson(res, 200, { ok: true })
          } catch (e) {
            return sendJson(res, 200, { ok: false, error: errText(e) })
          }
        }
        if (pathname === '/plugin-manager/copy' && method === 'POST') {
          const body = await readBody(req)
          if (!body.from || !body.id) return sendJson(res, 400, { ok: false, error: '缺少 from 或 id' })
          await ap.copy(body.from, body.id, body.name == null ? undefined : body.name)
          return sendJson(res, 200, { ok: true, id: body.id })
        }
        if (pathname === '/plugin-manager/remove' && method === 'POST') {
          const body = await readBody(req)
          if (!body.id) return sendJson(res, 400, { ok: false, error: '缺少 id' })
          await ap.remove(body.id)
          return sendJson(res, 200, { ok: true, id: body.id })
        }
        if (pathname === '/plugin-manager/set-row-enabled' && method === 'POST') {
          const body = await readBody(req)
          if (!body.id || !body.rowId) return sendJson(res, 400, { ok: false, error: '缺少 id 或 rowId' })
          const preset = (await ap.list()).find((p) => p.id === body.id)
          if (preset === undefined) return sendJson(res, 404, { ok: false, error: 'preset 不存在: ' + body.id })
          if (preset.trust !== 'user') return sendJson(res, 403, { ok: false, error: '随附 preset 只读，请先复制为 user preset' })
          const text = await ap.read(body.id)
          const result = setRowEnabled(text, body.rowId, !!body.enabled)
          if (!result.ok) return sendJson(res, 409, result)
          const target = await ctx.fs.resolve(preset.path)
          await ctx.fs.writeText(target, result.text)
          return sendJson(res, 200, { ok: true, rows: result.rows })
        }
        if (pathname === '/plugin-manager/dynamic' && method === 'GET') {
          return sendJson(res, 200, inventoryRows())
        }
        if (pathname === '/plugin-manager/dynamic/stop' && method === 'POST') {
          const body = await readBody(req)
          if (!body.pluginId) return sendJson(res, 400, { ok: false, error: '缺少 pluginId' })
          const row = runner.inventory().find((r) => r.pluginId === body.pluginId)
          if (row === undefined) return sendJson(res, 404, { ok: false, error: '动态插件不存在: ' + body.pluginId })
          const agent = agents.get(row.agentId)
          if (agent === undefined) return sendJson(res, 409, { ok: false, error: '所属会话不在内存中，无法从面板停止' })
          const result = await runner.stopFromPanel(agent, body.pluginId)
          if (result.ok) return sendJson(res, 200, { ok: true })
          return sendJson(res, 409, { ok: false, error: result.message || result.reason })
        }
        return sendJson(res, 404, { ok: false, error: '未知的 /plugin-manager 路由: ' + method + ' ' + pathname })
      } catch (e) {
        console.error('plugin-manager route failed: %s %s — %s', method, pathname, errText(e))
        return sendJson(res, 500, { ok: false, error: errText(e) })
      }
    },
  }), 'plugin-manager: /plugin-manager routes')
}
