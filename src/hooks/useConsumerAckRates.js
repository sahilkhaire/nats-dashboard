import { useRef } from 'react'

/** Stable id for maps — LIST payloads sometimes omit top-level `name`. */
export function consumerRowKey(c) {
  const n = c?.name ?? c?.config?.durable_name ?? c?.config?.name
  return n != null && String(n) !== '' ? String(n) : null
}

function seqScalar(obj) {
  if (!obj) return null
  const v = obj.stream_seq ?? obj.consumer_seq
  if (v == null || v === '') return null
  const n = Number(v)
  return Number.isFinite(n) ? n : null
}

export function formatAckRate(n) {
  if (n == null || Number.isNaN(n)) return '—'
  if (n === 0) return '0 msg/s'
  if (n >= 100) return `${Math.round(n).toLocaleString()} msg/s`
  if (n >= 10) return `${n.toFixed(1)} msg/s`
  return `${n.toFixed(2)} msg/s`
}

/** Key used in the rate maps: "stream/consumer" when the row carries its stream. */
export function consumerRateKey(c) {
  const name = consumerRowKey(c)
  if (!name) return null
  return c?.stream ? `${c.stream}/${name}` : name
}

/** Previous samples survive page navigation (keyed per connection). */
const stores = new Map()

const EMPTY = Object.freeze({
  inRatesByName: new Map(),
  outRatesByName: new Map(),
  combinedInRate: null,
  combinedOutRate: null,
  intervalMs: 0,
})

function deltaRate(prev, curr, field) {
  if (!prev || prev[field] == null || curr[field] == null || curr.t <= prev.t) return null
  return Math.max(0, (curr[field] - prev[field]) / ((curr.t - prev.t) / 1000))
}

/**
 * Delivery (incoming) and acknowledgement (outgoing) rates per consumer.
 *
 * Each poll is compared with the previous one:
 *
 *   rate = (seq_now - seq_prev) / (t_now - t_prev)
 *
 * The first poll has no previous sample, so its rate is null. If a counter goes
 * backwards (the consumer was recreated), that poll's rate is reported as 0.
 *
 * @param {object[]} consumers — consumer_detail rows (with optional `stream`)
 * @param {number} lastFetch — timestamp of the poll that produced `consumers`
 * @param {string} cacheKey — scope for the stored samples (e.g. connection id + stream)
 */
export function useConsumerAckRates(consumers, lastFetch, cacheKey) {
  const localRef = useRef(null)
  const key = cacheKey ?? null
  if (key === null && !localRef.current) localRef.current = { processedAt: null, samples: new Map(), result: EMPTY }
  const st = key !== null
    ? (stores.get(key) ?? (stores.set(key, { processedAt: null, samples: new Map(), result: EMPTY }), stores.get(key)))
    : localRef.current

  if (lastFetch == null || !consumers) return st.result
  if (st.processedAt != null && lastFetch <= st.processedAt) return st.result

  const inRatesByName = new Map()
  const outRatesByName = new Map()
  const nextSamples = new Map()
  let sumIn = 0
  let sumOut = 0
  let anyIn = false
  let anyOut = false
  let intervalMs = 0

  for (const c of consumers) {
    const id = consumerRateKey(c)
    if (!id) continue
    const curr = { t: lastFetch, delivered: seqScalar(c.delivered), ackFloor: seqScalar(c.ack_floor) }
    const prev = st.samples.get(id)
    nextSamples.set(id, curr)

    const inRate = deltaRate(prev, curr, 'delivered')
    const outRate = deltaRate(prev, curr, 'ackFloor')
    inRatesByName.set(id, inRate)
    outRatesByName.set(id, outRate)
    if (inRate != null) { sumIn += inRate; anyIn = true }
    if (outRate != null) { sumOut += outRate; anyOut = true }
    if (prev) intervalMs = Math.max(intervalMs, curr.t - prev.t)
  }

  const result = {
    inRatesByName,
    outRatesByName,
    combinedInRate: anyIn ? sumIn : null,
    combinedOutRate: anyOut ? sumOut : null,
    intervalMs,
  }
  const next = { processedAt: lastFetch, samples: nextSamples, result }
  if (key !== null) stores.set(key, next)
  else localRef.current = next
  return result
}
