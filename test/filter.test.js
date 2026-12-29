import test from 'node:test'
import assert from 'node:assert/strict'
import { BOOT_GLOBAL, BOOTSTRAP_ID, computeKeep, filterBootGraph, makeResolver, rewriteIndexRows } from '../src/filter.js'
import { DEFAULT_DROP } from '../src/core.js'

const entry = (id, extra = {}) => ({
  id,
  url: `plugins/??${id}/client.js&rev=${id.length}`,
  rev: String(id.length),
  inject: [],
  ...extra,
})

function makeGraph() {
  const entries = [
    entry('@deepseek-ai/dsh-client-modules', { immediately: true }),
    entry('@deepseek-ai/dsh-client-ui-layout', { inject: ['@deepseek-ai/dsh-client-ui-slots'] }),
    entry('@deepseek-ai/dsh-client-ui-slots', { inject: ['@deepseek-ai/dsh-client-ui-react'] }),
    entry('@deepseek-ai/dsh-client-ui-react'),
    entry('@deepseek-ai/dsh-client-ui-chat', { inject: ['@deepseek-ai/dsh-client-ui-session'], external: ['@deepseek-ai/dsh-api-gateway/client'] }),
    entry('@deepseek-ai/dsh-client-ui-session'),
    entry('@deepseek-ai/dsh-api-gateway'),
    entry('@deepseek-ai/dsh-client-ui-primitives'),
    entry('extra-plugin', { inject: ['@deepseek-ai/dsh-client-ui-layout'] }),
    entry('isolated-plugin', { isolation: { script: true, style: false } }),
  ]
  const batches = [
    { phase: 'bootstrap', url: 'plugins/??batch-boot', rev: 'boot', entries: ['@deepseek-ai/dsh-client-modules'] },
    { phase: 'application', url: 'plugins/??batch-app', rev: 'app', entries: entries.filter(e => e.id !== BOOTSTRAP_ID && !e.isolation).map(e => e.id) },
  ]
  return { rev: 'graphrev', release: { version: '0.4.0-rc.1' }, entries, batches }
}

test('makeResolver resolves bare package and /client subpath', () => {
  const resolve = makeResolver([entry('@scope/pkg'), entry('plain')])
  assert.equal(resolve('@scope/pkg'), '@scope/pkg')
  assert.equal(resolve('@scope/pkg/client'), '@scope/pkg')
  assert.equal(resolve('plain/client'), 'plain')
  assert.equal(resolve('missing'), undefined)
})

test('computeKeep closes over inject and external edges and honours drop', () => {
  const graph = makeGraph()
  const keep = computeKeep(graph.entries, { core: ['@scope/nope', '@deepseek-ai/dsh-client-ui-chat'], drop: ['@deepseek-ai/dsh-client-ui-session'] })
  assert.ok(keep.has(BOOTSTRAP_ID))
  assert.ok(keep.has('@deepseek-ai/dsh-client-ui-chat'))
  assert.ok(keep.has('@deepseek-ai/dsh-api-gateway'), 'external gateway edge is kept')
  assert.ok(!keep.has('@deepseek-ai/dsh-client-ui-session'), 'drop overrides closure')
  assert.ok(!keep.has('extra-plugin'))
})

test('DEFAULT_DROP excludes codex-ui even when listed as a root or inject dependency', () => {
  const entries = [
    entry(BOOTSTRAP_ID, { immediately: true }),
    entry('@michengai/dsh-codex-ui', { isolation: { script: true, style: false } }),
    entry('dependent', { inject: ['@michengai/dsh-codex-ui/client'] }),
  ]
  const keep = computeKeep(entries, { core: ['@michengai/dsh-codex-ui', 'dependent'], drop: DEFAULT_DROP })
  assert.ok(!keep.has('@michengai/dsh-codex-ui'), 'codex-ui stays dropped despite root and inject edges')
  assert.ok(keep.has('dependent'))
  const graph = { rev: 'g', entries, batches: [{ phase: 'application', url: 'plugins/??b', rev: 'b', entries: ['dependent'] }] }
  const result = filterBootGraph(graph, { core: ['@michengai/dsh-codex-ui', 'dependent'], drop: DEFAULT_DROP })
  assert.ok(!result.graph.entries.some(e => e.id === '@michengai/dsh-codex-ui'))
})

test('filterBootGraph keeps dependency closure, preserves order and uses single-entry batch urls', () => {
  const graph = makeGraph()
  const result = filterBootGraph(graph, { core: ['@deepseek-ai/dsh-client-ui-layout'] })
  const ids = result.graph.entries.map(e => e.id)
  assert.deepEqual(ids, [
    '@deepseek-ai/dsh-client-modules',
    '@deepseek-ai/dsh-client-ui-layout',
    '@deepseek-ai/dsh-client-ui-slots',
    '@deepseek-ai/dsh-client-ui-react',
  ])
  assert.equal(result.kept, 4)
  assert.equal(result.total, 10)
  const ide = new Map(graph.entries.map(e => [e.id, e]))
  const boot = result.graph.batches.filter(b => b.phase === 'bootstrap')
  assert.deepEqual(boot.map(b => b.entries), [[BOOTSTRAP_ID]])
  assert.equal(boot[0].url, ide.get(BOOTSTRAP_ID).url)
  const app = result.graph.batches.filter(b => b.phase === 'application')
  assert.equal(app.length, 3)
  for (const batch of app) {
    assert.equal(batch.entries.length, 1)
    assert.equal(batch.url, ide.get(batch.entries[0]).url, 'batch url must be an already-served single-entry combo url')
    assert.equal(batch.rev, ide.get(batch.entries[0]).rev)
  }
  const allBatchIds = result.graph.batches.flatMap(b => b.entries)
  const entryIds = new Set(ids)
  for (const id of allBatchIds) assert.ok(entryIds.has(id))
  assert.equal(new Set(allBatchIds).size, allBatchIds.length, 'each entry belongs to exactly one batch')
})

test('filterBootGraph keeps script-isolated entries out of batches', () => {
  const graph = makeGraph()
  const result = filterBootGraph(graph, { core: ['isolated-plugin'] })
  assert.ok(result.graph.entries.some(e => e.id === 'isolated-plugin'))
  assert.ok(result.graph.batches.every(b => !b.entries.includes('isolated-plugin')))
})

test('rewriteIndexRows replaces global, preloads and bootstrap script-src', () => {
  const graph = makeGraph()
  const table = [
    { kind: 'script', placement: 'head', text: 'queue()' },
    { kind: 'script-preload', src: 'plugins/??batch-app' },
    { kind: 'script-src', placement: 'head', src: 'plugins/??batch-boot' },
    { kind: 'global', name: BOOT_GLOBAL, value: graph },
    { kind: 'style', text: 'body{}' },
  ]
  const result = rewriteIndexRows(table, { core: ['@deepseek-ai/dsh-client-ui-layout'] })
  assert.equal(result.changed, true)
  assert.deepEqual(result.report, { kept: 4, total: 10, dropped: 6 })
  const rows = result.rows
  assert.equal(rows[0].kind, 'script')
  assert.equal(rows[0].text, 'queue()')
  const preloads = rows.filter(r => r.kind === 'script-preload')
  assert.equal(preloads.length, 3)
  assert.ok(preloads.every(r => r.src.startsWith('plugins/??@deepseek-ai/')))
  assert.ok(!preloads.some(r => r.src === 'plugins/??batch-app'))
  const scripts = rows.filter(r => r.kind === 'script-src')
  assert.equal(scripts.length, 1)
  assert.equal(scripts[0].src, entry(BOOTSTRAP_ID).url)
  const globalRow = rows.find(r => r.kind === 'global' && r.name === BOOT_GLOBAL)
  assert.equal(globalRow.value.entries.length, 4)
  assert.equal(globalRow.value.batches.length, 4)
  assert.ok(rows.some(r => r.kind === 'style'))
})

test('rewriteIndexRows leaves a table without the boot global untouched', () => {
  const table = [{ kind: 'script', placement: 'head', text: 'x' }]
  const result = rewriteIndexRows(table, {})
  assert.equal(result.changed, false)
  assert.equal(result.rows, table)
})
