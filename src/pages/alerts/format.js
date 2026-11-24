import { formatBytes } from '../../utils/byteFormatter'

export const SCOPE_LABELS = { stream: 'Stream', consumer: 'Consumer', server: 'Server' }
export const COMPARATOR_LABELS = { gt: '>', gte: '≥', lt: '<' }
export const BYTE_UNITS = [['KB', 1024], ['MB', 1024 ** 2], ['GB', 1024 ** 3], ['TB', 1024 ** 4]]

export function formatThreshold(unit, v) {
  if (v == null) return '—'
  switch (unit) {
    case 'bytes': return formatBytes(Number(v))
    case 'percent': return `${Number(v)}%`
    case 'minutes': return `${Number(v)} min`
    default: return Number(v).toLocaleString('en-US')
  }
}

/** "Stream storage size > 5 GB" or "Stream is missing". */
export function conditionText(rule, def) {
  if (!def) return rule.type
  if (def.unit === 'bool') return def.label
  return `${def.label} ${COMPARATOR_LABELS[rule.comparator] || '>'} ${formatThreshold(def.unit, rule.threshold)}`
}

export function targetText(rule, def) {
  if (!def || def.scope === 'server') return 'whole server'
  const s = rule.target?.stream || '*'
  if (def.scope === 'stream') return s === '*' ? 'all streams' : s
  const c = rule.target?.consumer || '*'
  return `${s === '*' ? 'any stream' : s} › ${c === '*' ? 'all consumers' : c}`
}
