/**
 * dsh-mobile-lite — Host plugin that serves a minimal client plugin graph to
 * mobile browsers.
 *
 * Mechanism (uses only documented WebServer surfaces):
 * - `webserver/request` waterfall listener wraps each mobile request in an
 *   AsyncLocalStorage scope carrying the per-request state;
 * - `webserver/index-inject` listener, reached synchronously while the index
 *   renders inside that scope, rewrites the `__DSH_BOOT__` graph row and its
 *   batch preload/script-src rows for the filtered entry set.
 *
 * Desktop user agents are untouched: deep links, HMR streams, and the normal
 * two-batch boot stay exactly as before. A mobile page can load dropped
 * feature bundles later only by full reload of this plugin (out of scope for
 * the prototype).
 *
 * @module dsh-mobile-lite
 */

import { AsyncLocalStorage } from 'node:async_hooks'
import { DEFAULT_CORE, DEFAULT_DROP, DEFAULT_UA_PATTERN } from './src/core.js'
import { BOOT_GLOBAL, rewriteIndexRows } from './src/filter.js'

/** Loader plugin name. */
export const name = 'mobile-lite'

/** Required services; clientModules must apply first so its injection rows exist. */
export const inject = ['webServer', 'clientModules']

/** Per-request state, available only inside the wrapped handler chain. */
const requestScope = new AsyncLocalStorage()

/**
 * @param {import('@deepseek-ai/cordis').Context} ctx
 * @param {Record<string, unknown>} rawConfig
 */
export function apply(ctx, rawConfig = {}) {
  const config = {
    enabled: rawConfig.enabled !== false,
    uaPattern: typeof rawConfig.uaPattern === 'string' && rawConfig.uaPattern.length > 0 ? rawConfig.uaPattern : DEFAULT_UA_PATTERN,
    core: Array.isArray(rawConfig.core) ? rawConfig.core.filter(x => typeof x === 'string') : DEFAULT_CORE,
    keep: Array.isArray(rawConfig.keep) ? rawConfig.keep.filter(x => typeof x === 'string') : [],
    drop: [...new Set([...DEFAULT_DROP, ...(Array.isArray(rawConfig.drop) ? rawConfig.drop.filter(x => typeof x === 'string') : [])])],
  }
  const uaRe = new RegExp(config.uaPattern, 'i')
  const options = { core: config.core, keep: config.keep, drop: config.drop }
  const loggedRevs = new Set()

  ctx.on('webserver/request', async (req, res, next) => {
    if (!config.enabled) return next()
    const ua = req.headers['user-agent']
    if (typeof ua !== 'string' || !uaRe.test(ua)) return next()
    const state = { report: undefined }
    const originalWriteHead = res.writeHead
    res.writeHead = function patchedWriteHead(...args) {
      try {
        if (state.report !== undefined && !res.headersSent) {
          res.setHeader('x-dsh-mobile-lite', `${state.report.kept}/${state.report.total}`)
        }
      } catch {
        // Header reporting is diagnostic only; never fail the response for it.
      }
      return originalWriteHead.apply(this, args)
    }
    try {
      await requestScope.run(state, next)
    } finally {
      res.writeHead = originalWriteHead
    }
  })

  ctx.on('webserver/index-inject', (table) => {
    const state = requestScope.getStore()
    if (state === undefined || table === undefined) return
    const result = rewriteIndexRows(table, options)
    if (!result.changed) return
    table.splice(0, table.length, ...result.rows)
    state.report = result.report
    const bootRow = result.rows.find(row => row.kind === 'global' && row.name === BOOT_GLOBAL)
    const rev = bootRow && bootRow.value && typeof bootRow.value.rev === 'string' ? bootRow.value.rev : 'unknown'
    if (!loggedRevs.has(rev)) {
      loggedRevs.add(rev)
      ctx.logger?.info?.(`mobile-lite: serving ${result.report.kept}/${result.report.total} client entries for mobile (graph rev ${rev})`)
    }
  })

  ctx.logger?.info?.(`mobile-lite: enabled=${config.enabled} core=${config.core.length}`)
}
