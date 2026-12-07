import { assertHttpUrl, postJson } from './http.js'

/** Emoji shown before the title: severity while firing, status otherwise. */
function emojiFor(alert) {
  if (alert.status === 'resolved') return '✅'
  if (alert.status === 'test') return '🔔'
  return alert.severity === 'critical' ? '🔴' : '🟠'
}

export const googlechat = {
  type: 'googlechat',
  label: 'Google Chat',
  description: 'Posts to a Google Chat space through an incoming webhook.',
  fields: [
    { key: 'webhookUrl', label: 'Space webhook URL', kind: 'url', required: true, secret: true, placeholder: 'https://chat.googleapis.com/v1/spaces/…/messages?key=…' },
  ],
  validate(cfg) {
    assertHttpUrl(cfg.webhookUrl, 'Webhook URL', { hosts: ['chat.googleapis.com'] })
  },
  async send(cfg, alert) {
    const lines = [
      `${emojiFor(alert)} *${alert.title}*`,
      alert.summary,
      ...alert.details.map(([k, v]) => `• ${k}: ${v}`),
      alert.url ? `${alert.timeText} · <${alert.url}|Open dashboard>` : alert.timeText,
    ]
    await postJson(cfg.webhookUrl, { text: lines.join('\n') })
  },
}
