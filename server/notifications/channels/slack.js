import { assertHttpUrl, postJson } from './http.js'

const EMOJI = { firing: ':red_circle:', repeat: ':red_circle:', resolved: ':large_green_circle:', test: ':bell:' }

export const slack = {
  type: 'slack',
  label: 'Slack',
  description: 'Posts to a Slack channel through an incoming webhook.',
  fields: [
    { key: 'webhookUrl', label: 'Incoming webhook URL', kind: 'url', required: true, secret: true, placeholder: 'https://hooks.slack.com/services/…' },
  ],
  validate(cfg) {
    assertHttpUrl(cfg.webhookUrl, 'Webhook URL', { hosts: ['hooks.slack.com'] })
  },
  async send(cfg, alert) {
    const icon = alert.status === 'firing' || alert.status === 'repeat'
      ? (alert.severity === 'critical' ? ':red_circle:' : ':large_orange_circle:')
      : EMOJI[alert.status]
    const fields = alert.details.map(([k, v]) => ({ type: 'mrkdwn', text: `*${k}*\n${v}` }))
    const blocks = [
      { type: 'section', text: { type: 'mrkdwn', text: `${icon} *${alert.title}*\n${alert.summary}` } },
      ...(fields.length ? [{ type: 'section', fields: fields.slice(0, 10) }] : []),
      { type: 'context', elements: [{ type: 'mrkdwn', text: alert.url ? `${alert.timeText} · <${alert.url}|Open dashboard>` : alert.timeText }] },
    ]
    await postJson(cfg.webhookUrl, { text: `${alert.title} — ${alert.summary}`, blocks })
  },
}
