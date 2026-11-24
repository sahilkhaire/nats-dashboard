/**
 * Shared HTTP sender for webhook-style channels.
 */

const TIMEOUT_MS = 10_000

export async function postJson(url, body, { method = 'POST', headers = {} } = {}) {
  const payload = typeof body === 'string' ? body : JSON.stringify(body)
  let res
  try {
    res = await fetch(url, {
      method,
      headers: { 'Content-Type': 'application/json; charset=utf-8', ...headers },
      body: payload,
      signal: AbortSignal.timeout(TIMEOUT_MS),
    })
  } catch (err) {
    const reason = err?.name === 'TimeoutError' ? `timed out after ${TIMEOUT_MS / 1000}s` : (err?.cause?.message || err.message)
    throw new Error(`Request to ${hostOf(url)} failed: ${reason}`)
  }
  if (!res.ok) {
    const text = (await res.text().catch(() => '')).slice(0, 200)
    throw new Error(`${hostOf(url)} responded ${res.status}${text ? `: ${text}` : ''}`)
  }
}

/** Only the host goes into error messages: webhook URLs often carry their secret in the path. */
function hostOf(url) {
  try { return new URL(url).host } catch { return 'endpoint' }
}

export function assertHttpUrl(value, label, { hosts } = {}) {
  let u
  try { u = new URL(value) } catch { throw new Error(`${label} must be a valid URL`) }
  if (u.protocol !== 'https:' && u.protocol !== 'http:') throw new Error(`${label} must start with https://`)
  if (hosts && !hosts.includes(u.host)) throw new Error(`${label} must be a ${hosts.join(' or ')} URL`)
}
