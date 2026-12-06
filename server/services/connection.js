/**
 * Resolves which NATS server (and credentials) a request should talk to.
 *
 * The UI sends:
 *   server — the monitoring URL (http://host:8222) or a NATS URL (nats://host:4222)
 *   nats   — optional explicit NATS protocol URL (from a NATS context)
 *   token  — optional token (also accepted as `Authorization: Bearer …`)
 *
 * The resolved `token` is either a token string or { user, pass } from a context.
 *
 * When the request omits them, configured defaults are used. Default / context
 * tokens are only ever sent to the host they were configured for.
 */

import { getConn, toNatsUrl } from './nats.js'
import { HttpError } from '../utils/http.js'

export function hostOf(url) {
  try {
    return new URL(/^[a-z]+:\/\//i.test(url) ? url : `nats://${url}`).hostname.toLowerCase()
  } catch {
    return null
  }
}

/** Parse ALLOWED_HOSTS: comma-separated host names, IPs or "*.example.com" patterns. */
export function parseAllowedHosts(value) {
  return String(value || '')
    .split(',')
    .map((h) => h.trim().toLowerCase())
    .filter(Boolean)
}

/**
 * Host allowlist. Returns null (allow everything) when no patterns are given.
 * Hosts of configured servers (defaults and contexts) are always allowed.
 */
export function createHostPolicy(patterns, configuredUrls = () => []) {
  if (!patterns?.length) return null
  const matches = (host) => patterns.some((p) => (p.startsWith('*.') ? host.endsWith(p.slice(1)) : host === p))
  function isAllowed(url) {
    const parts = String(url || '').split(',').map((u) => u.trim()).filter(Boolean)
    if (!parts.length) return true
    const configured = new Set(configuredUrls().map(hostOf).filter(Boolean))
    return parts.every((u) => {
      const host = hostOf(u)
      return !!host && (configured.has(host) || matches(host))
    })
  }
  function assertAllowed(url) {
    if (!isAllowed(url)) {
      throw new HttpError(403, `Server ${hostOf(String(url).split(',')[0]) || url} is not in ALLOWED_HOSTS on the dashboard`)
    }
  }
  return { isAllowed, assertAllowed }
}

export function createConnectionResolver({ defaults = {}, loadContexts = () => ({ contexts: [] }), allowedHosts = [] }) {
  const configuredUrls = () => {
    let contexts = []
    try { contexts = loadContexts().contexts || [] } catch { /* ignore */ }
    return [defaults.natsUrl, defaults.monitoringUrl, ...contexts.flatMap((c) => [c.url, c.monitoringUrl])].filter(Boolean)
  }
  const hostPolicy = createHostPolicy(allowedHosts, configuredUrls)

  function resolve(req, params = {}) {
    const headerToken = req?.headers?.authorization?.replace(/^Bearer\s+/i, '') || null
    const explicitServer = params.server || null
    const server = explicitServer || defaults.monitoringUrl || defaults.natsUrl || ''
    let natsUrl = params.nats || null
    const clientToken = params.token || headerToken || null
    let token = clientToken
    let credHost = null // host of the NATS server a configured credential belongs to

    const host = hostOf(server)

    // Match a configured context (dev: ~/.config/nats, prod: env) for its NATS URL / token.
    if (host && (!natsUrl || !token)) {
      let contexts = []
      try { contexts = loadContexts().contexts || [] } catch { /* ignore */ }
      const ctx = contexts.find((c) => c.monitoringUrl === server || c.url === server)
        || contexts.find((c) => hostOf(c.url) === host || hostOf(c.monitoringUrl) === host)
      if (ctx) {
        natsUrl ||= ctx.url
        if (!token) {
          token = ctx.token || (ctx.user ? { user: ctx.user, pass: ctx.password || '' } : null)
          if (token) credHost = hostOf(ctx.url)
        }
      }
    }

    if (!explicitServer) natsUrl ||= defaults.natsUrl || null
    if (!token && defaults.token && host && (host === hostOf(defaults.natsUrl) || host === hostOf(defaults.monitoringUrl))) {
      token = defaults.token
      credHost = hostOf(defaults.natsUrl)
    }

    natsUrl ||= toNatsUrl(server)
    // Configured credentials only ever go to the NATS host they were configured for,
    // even when the client supplies its own `nats` URL.
    if (credHost && hostOf(natsUrl) !== credHost) token = clientToken

    if (hostPolicy) {
      if (server) hostPolicy.assertAllowed(server)
      if (natsUrl) hostPolicy.assertAllowed(natsUrl)
    }

    return {
      monitoringUrl: server,
      natsUrl,
      token,
    }
  }

  async function connectFor(req, params = {}) {
    const { natsUrl, token } = resolve(req, params)
    return getConn(natsUrl, token)
  }

  return { resolve, connectFor, hostPolicy }
}
