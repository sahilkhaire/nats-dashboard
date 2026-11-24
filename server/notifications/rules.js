/**
 * Alert rule catalog.
 *
 * Each rule type reads one value from a JetStream snapshot for one target
 * (a stream, a consumer, or the server). Numeric values are compared with the
 * rule's threshold; boolean values breach when true. `null` means "not applicable"
 * (e.g. a percentage of a limit the stream does not have) and never breaches.
 *
 * Snapshot: { at, ok, error, info ($JS.API.INFO), streams: [{ name, config, state, cluster, consumer_detail }] }
 */

import { consumerHealth } from '../shared/consumerHealth.js'

const MIN = 60_000

function minutesSince(iso, now) {
  const t = iso ? Date.parse(iso) : NaN
  if (!Number.isFinite(t) || t <= 0 || new Date(t).getUTCFullYear() < 1971) return null
  return Math.max(0, (now - t) / MIN)
}

const pct = (value, limit) => (limit > 0 && value != null ? (value / limit) * 100 : null)

export const RULE_TYPES = [
  // ── Stream ───────────────────────────────────────────────────────────────
  {
    type: 'stream_bytes', scope: 'stream', unit: 'bytes', defaultThreshold: 1024 ** 3,
    label: 'Stream storage size', description: 'Bytes stored by the stream.',
    value: ({ stream }) => stream.state?.bytes ?? 0,
  },
  {
    type: 'stream_bytes_pct', scope: 'stream', unit: 'percent', defaultThreshold: 80,
    label: 'Stream storage % of max bytes', description: 'Only for streams with a max bytes limit.',
    value: ({ stream }) => pct(stream.state?.bytes ?? 0, stream.config?.max_bytes),
  },
  {
    type: 'stream_messages', scope: 'stream', unit: 'count', defaultThreshold: 1_000_000,
    label: 'Stream message count', description: 'Messages stored by the stream.',
    value: ({ stream }) => stream.state?.messages ?? 0,
  },
  {
    type: 'stream_messages_pct', scope: 'stream', unit: 'percent', defaultThreshold: 80,
    label: 'Stream messages % of max messages', description: 'Only for streams with a max messages limit.',
    value: ({ stream }) => pct(stream.state?.messages ?? 0, stream.config?.max_msgs),
  },
  {
    type: 'stream_pending', scope: 'stream', unit: 'count', defaultThreshold: 10_000,
    label: 'Stream pending messages', description: 'Messages not yet delivered, summed over the stream’s consumers.',
    value: ({ stream }) => (stream.consumer_detail || []).reduce((s, c) => s + (c.num_pending ?? 0), 0),
  },
  {
    type: 'stream_idle', scope: 'stream', unit: 'minutes', defaultThreshold: 30,
    label: 'No new messages for', description: 'Minutes since the last message was stored.',
    value: ({ stream, now }) => minutesSince(stream.state?.last_ts, now) ?? minutesSince(stream.created, now),
  },
  {
    type: 'stream_missing', scope: 'stream', unit: 'bool', exactTarget: true,
    label: 'Stream is missing', description: 'The named stream does not exist (deleted or never created).',
    value: ({ stream }) => !stream.exists,
  },
  {
    type: 'stream_replicas_lagging', scope: 'stream', unit: 'count', defaultThreshold: 0,
    label: 'Replicas not current', description: 'Number of stream replicas that are offline or behind the leader.',
    value: ({ stream }) => (stream.cluster?.replicas || []).filter((r) => !r.current || r.offline).length,
  },

  // ── Consumer ─────────────────────────────────────────────────────────────
  {
    type: 'consumer_pending', scope: 'consumer', unit: 'count', defaultThreshold: 10_000,
    label: 'Consumer pending messages', description: 'Messages not yet delivered to the consumer.',
    value: ({ consumer }) => consumer.num_pending ?? 0,
  },
  {
    type: 'consumer_ack_pending', scope: 'consumer', unit: 'count', defaultThreshold: 1_000,
    label: 'Consumer ack pending', description: 'Messages delivered but not yet acknowledged.',
    value: ({ consumer }) => consumer.num_ack_pending ?? 0,
  },
  {
    type: 'consumer_ack_pending_full', scope: 'consumer', unit: 'bool',
    label: 'Ack pending at max', description: 'Ack pending reached max_ack_pending, so delivery is paused.',
    value: ({ consumer }) => {
      const max = consumer.config?.max_ack_pending
      return max > 0 && (consumer.num_ack_pending ?? 0) >= max
    },
  },
  {
    type: 'consumer_no_progress', scope: 'consumer', unit: 'minutes', defaultThreshold: 10,
    label: 'No ack progress for', description: 'Minutes without an acknowledgement while messages are waiting.',
    value: ({ consumer, now }) => {
      const waiting = (consumer.num_pending ?? 0) + (consumer.num_ack_pending ?? 0)
      if (!waiting) return 0
      const progress = consumer.config?.ack_policy === 'none' ? consumer.delivered : consumer.ack_floor
      return minutesSince(progress?.last_active, now) ?? minutesSince(consumer.created, now)
    },
  },
  {
    type: 'consumer_redelivered', scope: 'consumer', unit: 'count', defaultThreshold: 100,
    label: 'Consumer redelivered messages', description: 'Messages redelivered at least once and still unacknowledged.',
    value: ({ consumer }) => consumer.num_redelivered ?? 0,
  },
  {
    type: 'consumer_stalled', scope: 'consumer', unit: 'bool',
    label: 'Consumer marked stalled', description: 'Same rule as the “stalled” badge in the Consumers page.',
    value: ({ consumer }) => consumerHealth(consumer).label === 'stalled',
  },
  {
    type: 'consumer_unbound', scope: 'consumer', unit: 'bool',
    label: 'Push consumer has no subscriber', description: 'A push consumer with no active subscription.',
    value: ({ consumer }) => Boolean(consumer.config?.deliver_subject) && consumer.push_bound === false,
  },

  // ── Server ───────────────────────────────────────────────────────────────
  {
    type: 'server_unreachable', scope: 'server', unit: 'bool',
    label: 'Server unreachable', description: 'The dashboard cannot connect to the server or JetStream does not respond.',
    value: ({ snapshot }) => !snapshot.ok,
  },
  {
    type: 'js_storage_pct', scope: 'server', unit: 'percent', defaultThreshold: 80,
    label: 'JetStream storage % of limit', description: 'Account file storage used, as % of its limit. Skipped when unlimited.',
    value: ({ snapshot }) => pct(snapshot.info?.storage, snapshot.info?.limits?.max_storage),
  },
  {
    type: 'js_memory_pct', scope: 'server', unit: 'percent', defaultThreshold: 80,
    label: 'JetStream memory % of limit', description: 'Account memory storage used, as % of its limit. Skipped when unlimited.',
    value: ({ snapshot }) => pct(snapshot.info?.memory, snapshot.info?.limits?.max_memory),
  },
  {
    type: 'js_api_errors', scope: 'server', unit: 'count', defaultThreshold: 10,
    label: 'New JetStream API errors', description: 'API errors since the previous check.',
    value: ({ snapshot, memo }) => {
      const errors = snapshot.info?.api?.errors
      if (errors == null) return null
      const prev = memo.lastErrors
      memo.lastErrors = errors
      return prev == null || errors < prev ? null : errors - prev
    },
  },
]

const byType = new Map(RULE_TYPES.map((r) => [r.type, r]))

export function ruleType(type) {
  return byType.get(type) || null
}

/** Public catalog for the UI (no functions). */
export function ruleCatalog() {
  return RULE_TYPES.map(({ value, ...rest }) => rest)
}

export const COMPARATORS = {
  gt: { label: '>', test: (v, t) => v > t },
  gte: { label: '≥', test: (v, t) => v >= t },
  lt: { label: '<', test: (v, t) => v < t },
}

export function isBreached(def, rule, value) {
  if (value == null) return false
  if (def.unit === 'bool') return value === true
  const cmp = COMPARATORS[rule.comparator] || COMPARATORS.gt
  return cmp.test(Number(value), Number(rule.threshold))
}

// ── Target matching ─────────────────────────────────────────────────────────

/** "*" matches everything; "ORDERS_*" is a glob; anything else is an exact name. */
export function matchName(pattern, name) {
  if (!pattern || pattern === '*') return true
  if (!pattern.includes('*')) return pattern === name
  const re = new RegExp(`^${pattern.split('*').map((p) => p.replace(/[.+?^${}()|[\]\\]/g, '\\$&')).join('.*')}$`)
  return re.test(name)
}

// ── Formatting ──────────────────────────────────────────────────────────────

function formatBytes(n) {
  if (!Number.isFinite(n)) return String(n)
  const units = ['B', 'KB', 'MB', 'GB', 'TB']
  let i = 0
  let v = n
  while (Math.abs(v) >= 1024 && i < units.length - 1) { v /= 1024; i++ }
  return `${i === 0 ? v : v.toFixed(v >= 100 ? 0 : 1)} ${units[i]}`
}

export function formatValue(unit, v) {
  if (v == null) return '—'
  switch (unit) {
    case 'bytes': return formatBytes(Number(v))
    case 'percent': return `${Number(v).toFixed(1)}%`
    case 'minutes': return Number(v) >= 120 ? `${(Number(v) / 60).toFixed(1)} h` : `${Math.round(Number(v))} min`
    case 'bool': return v ? 'yes' : 'no'
    default: return Number(v).toLocaleString('en-US')
  }
}
