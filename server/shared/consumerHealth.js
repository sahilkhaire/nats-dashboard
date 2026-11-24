/**
 * Consumer health badge, shared by the UI (Consumers tables) and the alert engine,
 * so "stalled" and "lagging" mean the same thing in both places.
 * @returns {{ status: 'ok'|'warn'|'error'|'info'|'neutral', label: string }}
 */
export function consumerHealth(c) {
  if (c.paused) return { status: 'info', label: 'paused' }
  if ((c.num_pending ?? 0) > 10000 || (c.num_ack_pending ?? 0) >= (c.config?.max_ack_pending > 0 ? c.config.max_ack_pending : Infinity)) {
    return { status: 'error', label: 'stalled' }
  }
  if ((c.num_pending ?? 0) > 1000 || (c.num_redelivered ?? 0) > 0) return { status: 'warn', label: 'lagging' }
  if (c.push_bound === false && c.config?.deliver_subject) return { status: 'neutral', label: 'unbound' }
  return { status: 'ok', label: 'ok' }
}
