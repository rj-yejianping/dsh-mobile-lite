/**
 * Pure graph/table transforms for the mobile-lite boot. No I/O, so tests can
 * cover every rule without a running DSH host.
 */

export const BOOTSTRAP_ID = '@deepseek-ai/dsh-client-modules'
export const BOOT_GLOBAL = '__DSH_BOOT__'

/** Drop a trailing `/client` subpath the way client-modules normalizes module specifiers. */
export function stripClientSuffix(spec) {
  return spec.endsWith('/client') ? spec.slice(0, -'/client'.length) : spec
}

/**
 * Build an alias resolver: an entry id may be referred to by its bare package
 * name or by `<package>/client`; both must resolve to the one graph row.
 * @param entries - graph entries with string ids.
 * @returns resolve(spec) -> entry id or undefined.
 */
export function makeResolver(entries) {
  const ids = new Set(entries.map(e => e.id))
  const alias = new Map()
  for (const entry of entries) {
    alias.set(entry.id, entry.id)
    alias.set(stripClientSuffix(entry.id), entry.id)
  }
  return spec => ids.has(spec) ? spec : alias.get(stripClientSuffix(spec))
}

/**
 * Compute the kept entry ids: the roots (core + keep, minus drop) plus the
 * transitive closure over `inject` and `external` dependency edges. The
 * bootstrap module (client-modules) is always a root so the loader exists.
 * @param entries - graph entries.
 * @param options - { core, keep, drop } package-id arrays.
 * @returns Set of kept entry ids.
 */
export function computeKeep(entries, options = {}) {
  const resolve = makeResolver(entries)
  const byId = new Map(entries.map(e => [e.id, e]))
  const drop = new Set()
  for (const spec of options.drop ?? []) {
    const id = resolve(spec)
    if (id !== undefined) drop.add(id)
  }
  const keep = new Set()
  const queue = []
  const addRoot = spec => {
    const id = resolve(spec)
    if (id === undefined || drop.has(id) || keep.has(id)) return
    keep.add(id)
    queue.push(id)
  }
  addRoot(BOOTSTRAP_ID)
  for (const spec of options.core ?? []) addRoot(spec)
  for (const spec of options.keep ?? []) addRoot(spec)
  while (queue.length > 0) {
    const entry = byId.get(queue.shift())
    if (entry === undefined) continue
    for (const dep of [...(entry.inject ?? []), ...(entry.external ?? [])]) {
      addRoot(dep)
    }
  }
  return keep
}

/**
 * Filter the host boot graph to the kept entries and expand it into one
 * single-entry batch per kept entry. A single-entry batch reuses the entry's
 * own revisioned combo URL, which the running client-modules server already
 * serves as its fallback response, so no new server route is needed.
 * @param graph - original `__DSH_BOOT__` graph ({rev, release, entries, batches}).
 * @param options - { core, keep, drop }.
 * @returns { graph, kept, total, droppedIds }.
 */
export function filterBootGraph(graph, options = {}) {
  const entries = Array.isArray(graph.entries) ? graph.entries : []
  const keep = computeKeep(entries, options)
  const keptEntries = entries.filter(e => keep.has(e.id))
  const droppedIds = entries.filter(e => !keep.has(e.id)).map(e => e.id)

  // Preserve the original batch order for load order, then append kept
  // script-isolated entries (which belong to no batch).
  const phaseOf = new Map()
  const ordered = []
  for (const batch of Array.isArray(graph.batches) ? graph.batches : []) {
    for (const id of Array.isArray(batch.entries) ? batch.entries : []) {
      if (keep.has(id) && !phaseOf.has(id)) {
        phaseOf.set(id, batch.phase === 'bootstrap' ? 'bootstrap' : 'application')
        ordered.push(id)
      }
    }
  }
  for (const entry of keptEntries) {
    if (!phaseOf.has(entry.id) && !(entry.isolation && entry.isolation.script)) {
      phaseOf.set(entry.id, 'application')
      ordered.push(entry.id)
    }
  }
  const byId = new Map(keptEntries.map(e => [e.id, e]))
  const batches = []
  for (const id of ordered) {
    const entry = byId.get(id)
    batches.push({
      phase: phaseOf.get(id),
      url: entry.url,
      rev: entry.rev,
      entries: [id],
    })
  }
  const filtered = {
    ...graph,
    entries: keptEntries,
    batches,
  }
  return { graph: filtered, kept: keptEntries.length, total: entries.length, droppedIds, keep }
}

/**
 * Rewrite the structured index injection table for a mobile page:
 * - replace the `__DSH_BOOT__` global row's value with the filtered graph;
 * - replace batch preload rows with preloads for the new application batches;
 * - retarget the bootstrap `script-src` row to the new bootstrap batch URL;
 * - keep every other row (queue script, styles, other globals) untouched.
 * @param table - original injection rows.
 * @param options - { core, keep, drop, enabled }.
 * @returns { changed: boolean, rows: newRow[], report }.
 */
export function rewriteIndexRows(table, options = {}) {
  const bootIndex = table.findIndex(row => row && row.kind === 'global' && row.name === BOOT_GLOBAL)
  if (bootIndex === -1) return { changed: false, rows: table, report: undefined }
  const bootRow = table[bootIndex]
  const original = bootRow.value
  if (typeof original !== 'object' || original === null || !Array.isArray(original.entries) || !Array.isArray(original.batches)) {
    return { changed: false, rows: table, report: undefined }
  }
  const result = filterBootGraph(original, options)
  const oldBatchUrls = new Set(original.batches.map(b => b.url))
  const newPreloads = result.graph.batches
    .filter(b => b.phase === 'application')
    .map(b => ({ kind: 'script-preload', src: b.url }))
  const bootstrap = result.graph.batches.find(b => b.phase === 'bootstrap')

  const rows = []
  let insertedPreloads = false
  for (let i = 0; i < table.length; i++) {
    const row = table[i]
    if (i === bootIndex) {
      if (!insertedPreloads) {
        rows.push(...newPreloads)
        insertedPreloads = true
      }
      rows.push({ ...row, value: result.graph })
      continue
    }
    if (row && row.kind === 'script-preload' && oldBatchUrls.has(row.src)) continue
    if (row && row.kind === 'script-src' && oldBatchUrls.has(row.src)) {
      if (bootstrap !== undefined) rows.push({ ...row, src: bootstrap.url })
      continue
    }
    rows.push(row)
  }
  const report = { kept: result.kept, total: result.total, dropped: result.total - result.kept }
  return { changed: true, rows, report }
}
