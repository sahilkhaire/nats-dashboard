import { createHmac } from 'crypto'
import { assertHttpUrl, postJson } from './http.js'

const HEADER_NAME = /^[!#$%&'*+.^_`|~0-9A-Za-z-]+$/

export const webhook = {
  type: 'webhook',
  label: 'Webhook',
  description: 'Sends the alert as JSON to any HTTP endpoint (PagerDuty, Opsgenie, in-house services…).',
  fields: [
    { key: 'url', label: 'URL', kind: 'url', required: true, secret: true, placeholder: 'https://example.com/hooks/nats' },
    { key: 'method', label: 'Method', kind: 'select', options: ['POST', 'PUT'], default: 'POST' },
    { key: 'headers', label: 'Headers', kind: 'headers', secret: true, help: 'Sent with every request, e.g. Authorization.' },
    { key: 'hmacSecret', label: 'Signing secret', kind: 'password', secret: true, help: 'Optional. Adds X-Signature-256: sha256=<hmac of the body>.' },
  ],
  validate(cfg) {
    assertHttpUrl(cfg.url, 'URL')
    if (cfg.method && !['POST', 'PUT'].includes(cfg.method)) throw new Error('Method must be POST or PUT')
    for (const h of cfg.headers || []) {
      if (!HEADER_NAME.test(h.key || '')) throw new Error(`Invalid header name "${h.key}"`)
    }
  },
  async send(cfg, alert) {
    const body = JSON.stringify({
      version: 1,
      status: alert.status,
      severity: alert.severity,
      title: alert.title,
      summary: alert.summary,
      rule: alert.rule,
      context: alert.context,
      target: alert.target,
      value: alert.value,
      threshold: alert.threshold,
      at: alert.at,
      url: alert.url || null,
    })
    const headers = {}
    for (const h of cfg.headers || []) if (h.key) headers[h.key] = h.value ?? ''
    if (cfg.hmacSecret) headers['X-Signature-256'] = `sha256=${createHmac('sha256', cfg.hmacSecret).update(body).digest('hex')}`
    await postJson(cfg.url, body, { method: cfg.method || 'POST', headers })
  },
}
