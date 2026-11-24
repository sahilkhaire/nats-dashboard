/**
 * Alerts & notification channels:
 *   GET    /api/notify/meta                 — channel/rule catalogs, contexts, store info
 *   GET    /api/notify/channels             — channels (secrets masked)
 *   POST   /api/notify/channels             — create channel
 *   POST   /api/notify/channels/test        — send a test (saved or unsaved channel)
 *   POST   /api/notify/channels/:id         — update channel
 *   DELETE /api/notify/channels/:id         — delete channel (409 while rules use it)
 *   GET    /api/notify/rules                — rules
 *   POST   /api/notify/rules                — create rule
 *   POST   /api/notify/rules/:id            — update rule
 *   DELETE /api/notify/rules/:id            — delete rule
 *   GET    /api/notify/alerts               — pending / firing alerts
 *   GET    /api/notify/history              — recent notifications
 */

import { randomBytes } from 'crypto'
import { buildChannelConfig, channelType, publicChannel } from '../notifications/channels/index.js'
import { COMPARATORS, ruleType } from '../notifications/rules.js'
import { readJsonBody, sendJson, route, HttpError } from '../utils/http.js'

const newId = () => randomBytes(8).toString('hex')
const TARGET_RE = /^[^\s.>/\\\0]+$/ // stream/consumer name, may contain * as a wildcard

function text(value, label, { max = 120, required = true } = {}) {
  const v = typeof value === 'string' ? value.trim() : ''
  if (required && !v) throw new HttpError(400, `${label} is required`)
  if (v.length > max) throw new HttpError(400, `${label} must be at most ${max} characters`)
  return v
}

function int(value, label, min, max, fallback) {
  if (value === undefined || value === null || value === '') return fallback
  const n = Number(value)
  if (!Number.isFinite(n) || n < min || n > max) throw new HttpError(400, `${label} must be between ${min} and ${max}`)
  return Math.round(n)
}

function buildChannel(body, previous) {
  const type = previous?.type ?? body.type
  if (!channelType(type)) throw new HttpError(400, 'Unknown channel type')
  let config
  try {
    config = buildChannelConfig(type, body.config || {}, previous?.config || {})
  } catch (err) {
    throw new HttpError(400, err.message)
  }
  const now = new Date().toISOString()
  return {
    id: previous?.id ?? newId(),
    name: text(body.name, 'Name'),
    type,
    enabled: body.enabled !== false,
    config,
    createdAt: previous?.createdAt ?? now,
    updatedAt: now,
  }
}

function buildRule(body, previous, { contexts, channelIds }) {
  const def = ruleType(body.type)
  if (!def) throw new HttpError(400, 'Unknown rule type')
  const context = text(body.context, 'Server')
  if (!contexts.includes(context)) throw new HttpError(400, `Server "${context}" is not configured on the dashboard`)

  const target = {}
  if (def.scope !== 'server') {
    target.stream = text(body.target?.stream || '*', 'Stream', { max: 255 })
    if (!TARGET_RE.test(target.stream)) throw new HttpError(400, 'Stream must be a stream name or a pattern with *')
    if (def.exactTarget && target.stream.includes('*')) throw new HttpError(400, 'This rule needs an exact stream name')
  }
  if (def.scope === 'consumer') {
    target.consumer = text(body.target?.consumer || '*', 'Consumer', { max: 255 })
    if (!TARGET_RE.test(target.consumer)) throw new HttpError(400, 'Consumer must be a consumer name or a pattern with *')
  }

  let comparator = null
  let threshold = null
  if (def.unit !== 'bool') {
    comparator = body.comparator || 'gt'
    if (!COMPARATORS[comparator]) throw new HttpError(400, 'Comparator must be gt, gte or lt')
    threshold = Number(body.threshold ?? def.defaultThreshold)
    if (!Number.isFinite(threshold) || threshold < 0) throw new HttpError(400, 'Threshold must be a number ≥ 0')
  }

  const ids = Array.isArray(body.channelIds) ? [...new Set(body.channelIds.map(String))] : []
  if (!ids.length) throw new HttpError(400, 'Choose at least one channel')
  const unknown = ids.filter((id) => !channelIds.has(id))
  if (unknown.length) throw new HttpError(400, 'Some selected channels no longer exist')

  const severity = body.severity || 'warning'
  if (!['warning', 'critical'].includes(severity)) throw new HttpError(400, 'Severity must be warning or critical')

  const now = new Date().toISOString()
  return {
    id: previous?.id ?? newId(),
    name: text(body.name, 'Name'),
    enabled: body.enabled !== false,
    context,
    type: def.type,
    target,
    comparator,
    threshold,
    forMinutes: int(body.forMinutes, 'For (minutes)', 0, 1440, 0),
    repeatMinutes: int(body.repeatMinutes, 'Repeat (minutes)', 0, 10080, 60),
    severity,
    channelIds: ids,
    notifyOnResolve: body.notifyOnResolve !== false,
    createdAt: previous?.createdAt ?? now,
    updatedAt: now,
  }
}

export function registerNotificationRoutes(router, { notify }) {
  const r = (fn, fallback) => route(async (req, res) => {
    const store = await notify.requireStore()
    await fn({ req, res, store })
  }, fallback)

  const byId = async (store, col, id, label) => {
    const doc = await store.get(col, id)
    if (!doc) throw new HttpError(404, `${label} not found`)
    return doc
  }

  router.get('/api/notify/meta', route(async (req, res) => {
    await notify.requireStore().catch(() => {}) // retries a failed store; meta() reports the error
    sendJson(res, 200, notify.meta())
  }))

  // ── Channels ────────────────────────────────────────────────────────────

  router.get('/api/notify/channels', r(async ({ res, store }) => {
    const rules = await store.list('rules')
    const channels = (await store.list('channels'))
      .sort((a, b) => a.name.localeCompare(b.name))
      .map((c) => ({ ...publicChannel(c), ruleCount: rules.filter((x) => x.channelIds?.includes(c.id)).length }))
    sendJson(res, 200, { channels })
  }))

  router.post('/api/notify/channels', r(async ({ req, res, store }) => {
    const channel = buildChannel(await readJsonBody(req, 64 * 1024))
    await store.put('channels', channel.id, channel)
    sendJson(res, 201, { ok: true, channel: publicChannel(channel) })
  }, 'Failed to create channel'))

  router.post('/api/notify/channels/test', r(async ({ req, res, store }) => {
    const body = await readJsonBody(req, 64 * 1024)
    const previous = body.id ? await byId(store, 'channels', String(body.id), 'Channel') : null
    const channel = buildChannel({ name: body.name || previous?.name || 'Test', type: body.type, config: body.config || previous?.config, enabled: true }, previous)
    await notify.sendTest(channel)
    sendJson(res, 200, { ok: true })
  }, 'Test notification failed'))

  router.post('/api/notify/channels/:id', r(async ({ req, res, store }) => {
    const previous = await byId(store, 'channels', req.params.id, 'Channel')
    const channel = buildChannel(await readJsonBody(req, 64 * 1024), previous)
    await store.put('channels', channel.id, channel)
    sendJson(res, 200, { ok: true, channel: publicChannel(channel) })
  }, 'Failed to update channel'))

  router.delete('/api/notify/channels/:id', r(async ({ req, res, store }) => {
    await byId(store, 'channels', req.params.id, 'Channel')
    const users = (await store.list('rules')).filter((x) => x.channelIds?.includes(req.params.id))
    if (users.length) {
      throw new HttpError(409, `Channel is used by ${users.length} rule(s): ${users.map((x) => x.name).join(', ')}. Remove it from those rules first.`)
    }
    await store.delete('channels', req.params.id)
    sendJson(res, 200, { ok: true })
  }, 'Failed to delete channel'))

  // ── Rules ───────────────────────────────────────────────────────────────

  const ruleDeps = async (store) => ({
    contexts: notify.meta().contexts,
    channelIds: new Set((await store.list('channels')).map((c) => c.id)),
  })

  router.get('/api/notify/rules', r(async ({ res, store }) => {
    const rules = (await store.list('rules')).sort((a, b) => a.name.localeCompare(b.name))
    sendJson(res, 200, { rules })
  }))

  router.post('/api/notify/rules', r(async ({ req, res, store }) => {
    const rule = buildRule(await readJsonBody(req, 64 * 1024), null, await ruleDeps(store))
    await store.put('rules', rule.id, rule)
    sendJson(res, 201, { ok: true, rule })
  }, 'Failed to create rule'))

  router.post('/api/notify/rules/:id', r(async ({ req, res, store }) => {
    const previous = await byId(store, 'rules', req.params.id, 'Rule')
    const body = await readJsonBody(req, 64 * 1024)
    const rule = buildRule({ ...previous, ...body }, previous, await ruleDeps(store))
    await store.put('rules', rule.id, rule)
    sendJson(res, 200, { ok: true, rule })
  }, 'Failed to update rule'))

  router.delete('/api/notify/rules/:id', r(async ({ req, res, store }) => {
    await byId(store, 'rules', req.params.id, 'Rule')
    await store.delete('rules', req.params.id)
    sendJson(res, 200, { ok: true })
  }, 'Failed to delete rule'))

  // ── Alerts ──────────────────────────────────────────────────────────────

  router.get('/api/notify/alerts', r(async ({ res }) => {
    sendJson(res, 200, { alerts: await notify.listAlerts() })
  }))

  router.get('/api/notify/history', r(async ({ res }) => {
    sendJson(res, 200, { events: notify.history() })
  }))
}
