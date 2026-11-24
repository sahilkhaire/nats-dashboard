/**
 * Channel registry. To add a channel type, create a module exporting
 * { type, label, description, fields, validate(cfg), send(cfg, alert) } and list it here.
 */

import { slack } from './slack.js'
import { googlechat } from './googlechat.js'
import { webhook } from './webhook.js'

export const CHANNEL_TYPES = [slack, googlechat, webhook]
const byType = new Map(CHANNEL_TYPES.map((c) => [c.type, c]))

export function channelType(type) {
  return byType.get(type) || null
}

const MASK = '••••'

function maskValue(v) {
  const s = String(v ?? '')
  return s ? `${MASK}${s.slice(-4)}` : ''
}

const isMasked = (v) => typeof v === 'string' && v.startsWith(MASK)

/** Channel as returned by the API: secret fields are masked. */
export function publicChannel(ch) {
  const def = channelType(ch.type)
  const config = { ...ch.config }
  for (const f of def?.fields || []) {
    if (!f.secret || config[f.key] == null) continue
    config[f.key] = f.kind === 'headers'
      ? (config[f.key] || []).map((h) => ({ key: h.key, value: maskValue(h.value) }))
      : maskValue(config[f.key])
  }
  return { ...ch, config }
}

/**
 * Build the stored config from user input. Masked values (unchanged in the UI) keep
 * the stored secret. Throws on invalid input.
 */
export function buildChannelConfig(type, input = {}, previous = {}) {
  const def = channelType(type)
  if (!def) throw new Error(`Unknown channel type "${type}"`)
  const cfg = {}
  for (const f of def.fields) {
    let v = input[f.key]
    if (f.kind === 'headers') {
      const prevByKey = new Map((previous[f.key] || []).map((h) => [h.key, h.value]))
      v = (Array.isArray(v) ? v : [])
        .filter((h) => h && String(h.key || '').trim())
        .map((h) => ({ key: String(h.key).trim(), value: isMasked(h.value) ? (prevByKey.get(String(h.key).trim()) ?? '') : String(h.value ?? '') }))
    } else {
      if (f.secret && isMasked(v)) v = previous[f.key]
      v = v == null ? '' : String(v).trim()
      if (!v && f.default) v = f.default
    }
    if (f.required && (!v || (Array.isArray(v) && !v.length))) throw new Error(`${f.label} is required`)
    if (v !== '' && !(Array.isArray(v) && !v.length)) cfg[f.key] = v
  }
  def.validate?.(cfg)
  return cfg
}
