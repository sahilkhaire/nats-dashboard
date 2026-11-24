/**
 * Notification service: store + background rule evaluation + delivery.
 *
 * Every NOTIFY_INTERVAL_MS the engine takes one JetStream snapshot per configured
 * context that has enabled rules, evaluates each rule for each matching target and
 * moves the (rule, target) alert through:
 *
 *   ok → pending (breached, waiting for `forMinutes`) → firing (notify) → resolved (notify, removed)
 *
 * While firing, the alert is re-sent every `repeatMinutes` (0 = never).
 * Alert state is persisted on transitions, so a restart neither loses firing alerts
 * nor sends them again.
 */

import { getConn, natsRequest, listStreamDetails } from '../services/nats.js'
import { HttpError } from '../utils/http.js'
import { createStore } from './store/index.js'
import { CHANNEL_TYPES, channelType } from './channels/index.js'
import { COMPARATORS, formatValue, isBreached, matchName, ruleCatalog, ruleType } from './rules.js'

const MIN = 60_000
const HISTORY_LIMIT = 500
const SEND_ATTEMPTS = 3
const RETRY_DELAYS_MS = [1000, 3000]

const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

export function contextCredentials(ctx) {
  return ctx.token || (ctx.user ? { user: ctx.user, pass: ctx.password || '' } : null)
}

export function createNotificationService({ loadContexts, env = process.env, log = console } = {}) {
  const intervalMs = Math.max(5_000, Number(env.NOTIFY_INTERVAL_MS) || 30_000)
  const engineEnabled = String(env.NOTIFY_ENGINE || 'on').toLowerCase() !== 'off'
  const timezone = env.NOTIFY_TIMEZONE || 'Asia/Kolkata'
  const publicUrl = (env.DASHBOARD_PUBLIC_URL || '').replace(/\/+$/, '')

  const contexts = () => {
    try { return loadContexts().contexts || [] } catch { return [] }
  }
  const findContext = (name) => contexts().find((c) => c.name === name) || null

  let store = null
  let initError = null
  const state = new Map() // key → alert state (persisted on transitions)
  const memo = new Map() // key → scratch values for delta rules (memory only)
  let history = []
  let timer = null
  let running = false
  let lastTick = null

  // The store is retried (at most every 15s) while it fails, e.g. when NATS is down at startup
  // and NOTIFY_STORE=nats-kv.
  let lastInit = 0
  const init = async () => {
    lastInit = Date.now()
    try {
      const next = await createStore(env, {
        getConnection: async () => {
          const all = contexts()
          const ctx = all.find((c) => c.name === env.NOTIFY_KV_CONTEXT) || all[0]
          if (!ctx) throw new Error('nats-kv store needs NATS_URL or a NATS context')
          return getConn(ctx.url, contextCredentials(ctx))
        },
      })
      for (const s of await next.list('state')) state.set(s.key, s)
      history = (await next.get('meta', 'history'))?.events || []
      store = next
      initError = null
      if (!store.durable) log.warn('[notify] NOTIFY_STORE=memory: channels and rules are lost when the dashboard restarts.')
      log.log(`[notify] store: ${store.kind}; engine ${engineEnabled ? `every ${intervalMs / 1000}s` : 'off'}`)
    } catch (err) {
      initError = err
      log.error(`[notify] store init failed: ${err.message}`)
    }
  }
  let ready = init()
  const retryInit = () => {
    if (!store && Date.now() - lastInit >= 15_000) ready = ready.then(init)
    return ready
  }

  async function requireStore() {
    await retryInit()
    if (!store) throw new HttpError(503, `Notifications are unavailable: ${initError?.message || 'store not ready'}`)
    return store
  }

  // ── Snapshot ────────────────────────────────────────────────────────────

  async function takeSnapshot(ctx, withConsumers) {
    const at = Date.now()
    try {
      const nc = await getConn(ctx.url, contextCredentials(ctx))
      const info = await natsRequest(nc, '$JS.API.INFO', {}, 5000)
      if (info?.error) throw new Error(info.error.description || 'JetStream API error')
      const streams = await listStreamDetails(nc, { consumers: withConsumers })
      return { at, ok: true, info, streams }
    } catch (err) {
      return { at, ok: false, error: err.message || String(err), info: null, streams: [] }
    }
  }

  function targetsFor(def, rule, snapshot) {
    if (def.scope === 'server') return [{ key: 'server', label: 'server', target: {} }]
    if (!snapshot.ok) return []
    const t = rule.target || {}
    if (def.scope === 'stream') {
      if (def.exactTarget) {
        const found = snapshot.streams.find((s) => s.name === t.stream)
        return [{ key: `stream:${t.stream}`, label: t.stream, target: { stream: t.stream }, stream: found ? { ...found, exists: true } : { name: t.stream, exists: false } }]
      }
      return snapshot.streams
        .filter((s) => matchName(t.stream, s.name))
        .map((s) => ({ key: `stream:${s.name}`, label: s.name, target: { stream: s.name }, stream: { ...s, exists: true } }))
    }
    const out = []
    for (const s of snapshot.streams) {
      if (!matchName(t.stream, s.name)) continue
      for (const c of s.consumer_detail || []) {
        const cname = c.name ?? c.config?.durable_name
        if (!cname || !matchName(t.consumer, cname)) continue
        out.push({ key: `consumer:${s.name}/${cname}`, label: `${s.name} › ${cname}`, target: { stream: s.name, consumer: cname }, stream: s, consumer: c })
      }
    }
    return out
  }

  // ── Alerts & delivery ───────────────────────────────────────────────────

  function formatTime(ms) {
    try {
      return new Intl.DateTimeFormat('en-IN', { timeZone: timezone, dateStyle: 'medium', timeStyle: 'medium' }).format(new Date(ms)) + ` (${timezone === 'Asia/Kolkata' ? 'IST' : timezone})`
    } catch {
      return new Date(ms).toISOString()
    }
  }

  function linkFor(target) {
    if (!publicUrl) return null
    if (target.stream) return `${publicUrl}/streams/${encodeURIComponent(target.stream)}${target.consumer ? '?tab=consumers' : ''}`
    return `${publicUrl}/`
  }

  function buildAlert(status, rule, def, st, now) {
    const sev = (rule.severity || 'warning').toUpperCase()
    const tag = status === 'resolved' ? 'RESOLVED' : status === 'test' ? 'TEST' : sev
    const valueText = formatValue(def.unit, st.value)
    const thresholdText = def.unit === 'bool' ? null : formatValue(def.unit, rule.threshold)
    const cmp = (COMPARATORS[rule.comparator] || COMPARATORS.gt).label
    let summary
    if (def.unit === 'bool') summary = status === 'resolved' ? 'Condition cleared.' : def.description
    else if (status === 'resolved') summary = `Now ${valueText} (threshold ${cmp} ${thresholdText}).`
    else summary = `${valueText} ${cmp} ${thresholdText}`
    if (st.note) summary += ` ${st.note}`

    const details = [['Rule', rule.name], ['Server', rule.context]]
    if (st.target?.stream) details.push(['Stream', st.target.stream])
    if (st.target?.consumer) details.push(['Consumer', st.target.consumer])
    if (status !== 'test' && st.since) details.push([status === 'resolved' ? 'Started' : 'Since', formatTime(st.since)])

    return {
      status,
      severity: rule.severity || 'warning',
      title: `[${tag}] ${def.label}${st.targetLabel && st.targetLabel !== 'server' ? ` — ${st.targetLabel}` : ''}`,
      summary,
      details,
      rule: { id: rule.id, name: rule.name, type: rule.type },
      context: rule.context,
      target: st.target || {},
      value: st.value ?? null,
      threshold: def.unit === 'bool' ? null : rule.threshold,
      at: new Date(now).toISOString(),
      timeText: formatTime(now),
      url: linkFor(st.target || {}),
    }
  }

  async function deliver(channel, alert, attempts = SEND_ATTEMPTS) {
    const def = channelType(channel.type)
    if (!def) return { channelId: channel.id, channel: channel.name, ok: false, error: `Unknown channel type ${channel.type}` }
    let lastErr
    for (let i = 0; i < attempts; i++) {
      try {
        await def.send(channel.config || {}, alert)
        return { channelId: channel.id, channel: channel.name, ok: true }
      } catch (err) {
        lastErr = err
        if (i < attempts - 1) await sleep(RETRY_DELAYS_MS[i] ?? 3000)
      }
    }
    return { channelId: channel.id, channel: channel.name, ok: false, error: lastErr?.message || 'Send failed' }
  }

  function record(event) {
    history = [event, ...history].slice(0, HISTORY_LIMIT)
  }

  async function notify(status, rule, def, st, now, channelsById) {
    const alert = buildAlert(status, rule, def, st, now)
    const channels = (rule.channelIds || []).map((id) => channelsById.get(id)).filter((c) => c && c.enabled !== false)
    const deliveries = await Promise.all(channels.map((c) => deliver(c, alert)))
    for (const d of deliveries) if (!d.ok) log.error(`[notify] ${alert.title} → ${d.channel}: ${d.error}`)
    record({
      id: `${now}-${Math.random().toString(36).slice(2, 8)}`,
      at: alert.at,
      status,
      severity: alert.severity,
      title: alert.title,
      summary: alert.summary,
      ruleId: rule.id,
      context: rule.context,
      target: st.target,
      deliveries,
    })
  }

  // ── Evaluation ──────────────────────────────────────────────────────────

  async function step(rule, def, t, value, now, channelsById) {
    const key = `${rule.id}|${t.key}`
    const breached = isBreached(def, rule, value)
    let st = state.get(key)
    if (!breached) {
      if (!st) return
      state.delete(key)
      await store.delete('state', key)
      if (st.status === 'firing') {
        st.value = value
        if (rule.notifyOnResolve !== false) await notify('resolved', rule, def, st, now, channelsById)
        else record({ id: `${now}-r`, at: new Date(now).toISOString(), status: 'resolved', severity: rule.severity, title: `[RESOLVED] ${def.label} — ${st.targetLabel}`, summary: 'Not sent (resolve notifications off).', ruleId: rule.id, context: rule.context, target: st.target, deliveries: [] })
      }
      return
    }

    let changed = false
    if (!st) {
      st = { key, ruleId: rule.id, targetKey: t.key, targetLabel: t.label, target: t.target, status: 'pending', since: now, firedAt: null, lastNotifiedAt: null }
      state.set(key, st)
      changed = true
    }
    st.value = value
    st.updatedAt = now
    const forMs = Math.max(0, Number(rule.forMinutes) || 0) * MIN
    if (st.status === 'pending' && now - st.since >= forMs) {
      st.status = 'firing'
      st.firedAt = now
      st.lastNotifiedAt = now
      changed = true
      await notify('firing', rule, def, st, now, channelsById)
    } else if (st.status === 'firing' && Number(rule.repeatMinutes) > 0 && now - st.lastNotifiedAt >= Number(rule.repeatMinutes) * MIN) {
      st.lastNotifiedAt = now
      changed = true
      await notify('repeat', rule, def, st, now, channelsById)
    }
    if (changed) await store.put('state', key, st)
  }

  async function tick() {
    if (!store) await retryInit()
    if (running || !store) return
    running = true
    const historyBefore = history[0]
    try {
      const rules = (await store.list('rules')).filter((r) => r.enabled !== false && ruleType(r.type))
      const channelsById = new Map((await store.list('channels')).map((c) => [c.id, c]))
      const rulesById = new Map(rules.map((r) => [r.id, r]))
      const okContexts = new Set()
      const seen = new Set()

      const byContext = new Map()
      for (const r of rules) {
        if (!byContext.has(r.context)) byContext.set(r.context, [])
        byContext.get(r.context).push(r)
      }

      for (const [ctxName, ctxRules] of byContext) {
        const ctx = findContext(ctxName)
        const withConsumers = ctxRules.some((r) => ruleType(r.type).scope !== 'server')
        const snapshot = ctx
          ? await takeSnapshot(ctx, withConsumers)
          : { at: Date.now(), ok: false, error: `Context "${ctxName}" is not configured`, info: null, streams: [] }
        if (snapshot.ok) okContexts.add(ctxName)
        for (const rule of ctxRules) {
          const def = ruleType(rule.type)
          if (!snapshot.ok && def.type !== 'server_unreachable') continue
          for (const t of targetsFor(def, rule, snapshot)) {
            const key = `${rule.id}|${t.key}`
            seen.add(key)
            if (!memo.has(key)) memo.set(key, {})
            let value
            try {
              value = def.value({ snapshot, stream: t.stream, consumer: t.consumer, now: snapshot.at, memo: memo.get(key) })
            } catch (err) {
              log.error(`[notify] rule ${rule.name}: ${err.message}`)
              continue
            }
            await step(rule, def, t, value, snapshot.at, channelsById)
          }
        }
      }

      // Alerts whose rule is gone, or whose target disappeared from a reachable server.
      for (const [key, st] of [...state]) {
        if (seen.has(key)) continue
        const rule = rulesById.get(st.ruleId)
        if (!rule) {
          state.delete(key)
          memo.delete(key)
          await store.delete('state', key)
          continue
        }
        if (!okContexts.has(rule.context)) continue
        st.note = 'The target no longer exists.'
        await step(rule, ruleType(rule.type), { key: st.targetKey }, null, Date.now(), channelsById)
        memo.delete(key)
      }
      for (const key of memo.keys()) if (!seen.has(key) && !state.has(key)) memo.delete(key)
    } catch (err) {
      log.error(`[notify] evaluation failed: ${err.message}`)
    } finally {
      lastTick = Date.now()
      running = false
      if (history[0] !== historyBefore) {
        await store.put('meta', 'history', { events: history }).catch((err) => log.error(`[notify] history save failed: ${err.message}`))
      }
    }
  }

  function start() {
    if (!engineEnabled || timer) return
    const loop = async () => {
      await ready
      await tick()
      timer = setTimeout(loop, intervalMs)
      timer.unref?.()
    }
    timer = setTimeout(loop, Math.min(5_000, intervalMs))
    timer.unref?.()
  }

  function stop() {
    clearTimeout(timer)
    timer = null
  }

  // ── Read models for the API ─────────────────────────────────────────────

  async function listAlerts() {
    const s = await requireStore()
    const rules = new Map((await s.list('rules')).map((r) => [r.id, r]))
    return [...state.values()].map((st) => {
      const rule = rules.get(st.ruleId)
      const def = ruleType(rule?.type)
      return {
        key: st.key,
        status: st.status,
        since: st.since ? new Date(st.since).toISOString() : null,
        firedAt: st.firedAt ? new Date(st.firedAt).toISOString() : null,
        target: st.target,
        targetLabel: st.targetLabel,
        value: st.value ?? null,
        valueText: def ? formatValue(def.unit, st.value) : String(st.value),
        thresholdText: def && def.unit !== 'bool' ? `${(COMPARATORS[rule.comparator] || COMPARATORS.gt).label} ${formatValue(def.unit, rule.threshold)}` : null,
        rule: rule ? { id: rule.id, name: rule.name, type: rule.type, typeLabel: def?.label, severity: rule.severity, context: rule.context } : null,
      }
    }).sort((a, b) => (a.status === b.status ? (a.since < b.since ? 1 : -1) : a.status === 'firing' ? -1 : 1))
  }

  async function sendTest(channel) {
    const def = { label: 'Test notification', unit: 'bool', description: 'Your NATS Dashboard alerts will arrive here.' }
    const rule = { id: 'test', name: 'Test from NATS Dashboard', type: 'test', severity: 'warning', context: contexts()[0]?.name || 'nats' }
    const alert = buildAlert('test', rule, def, { target: {}, targetLabel: 'server', value: null }, Date.now())
    const result = await deliver(channel, alert, 1)
    if (!result.ok) throw new HttpError(502, result.error)
  }

  function meta() {
    return {
      store: store?.kind ?? null,
      durable: store?.durable ?? false,
      storeError: initError?.message ?? null,
      engine: engineEnabled,
      intervalMs,
      timezone,
      publicUrl: publicUrl || null,
      lastTick: lastTick ? new Date(lastTick).toISOString() : null,
      contexts: contexts().map((c) => c.name),
      channelTypes: CHANNEL_TYPES.map(({ type, label, description, fields }) => ({ type, label, description, fields })),
      ruleTypes: ruleCatalog(),
    }
  }

  return {
    get ready() { return ready },
    requireStore,
    start,
    stop,
    tick,
    meta,
    listAlerts,
    history: () => history,
    sendTest,
    findContext,
  }
}
