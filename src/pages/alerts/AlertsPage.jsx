import { useMemo, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { BellRing, CheckCircle2, Megaphone, PencilLine, Plus, Trash2, XCircle } from 'lucide-react'
import { useApiQuery } from '../../hooks/useApiQuery'
import { useJetStreamData } from '../../hooks/useJetStreamData'
import { useNotifyApi } from '../../hooks/useNotifyApi'
import { useNotifications } from '../../context/NotificationContext'
import { useConfirmDialog } from '../../components/shared/ConfirmDialogProvider'
import { PageHeader } from '../../components/shared/PageHeader'
import { EmptyState } from '../../components/shared/EmptyState'
import { LoadingState } from '../../components/shared/PageState'
import { Button } from '../../components/ui/button'
import { StatusBadge } from '../../components/ui/StatusBadge'
import { timeAgo, formatDateTime } from '../../utils/duration'
import { ChannelDialog } from './ChannelDialog'
import { RuleDialog } from './RuleDialog'
import { conditionText, targetText } from './format'

const TABS = ['active', 'rules', 'channels', 'history']
const SEVERITY_STATUS = { critical: 'error', warning: 'warn' }

function ErrorBox({ children }) {
  return <div className="rounded-md border border-nats-error/40 bg-nats-error/10 px-3 py-2 text-sm text-nats-error">{children}</div>
}

function targetLink(target, label) {
  if (!target?.stream) return <span className="font-mono text-xs">{label || 'server'}</span>
  return (
    <Link to={`/streams/${encodeURIComponent(target.stream)}${target.consumer ? '?tab=consumers' : ''}`} className="link font-mono text-xs">
      {label || target.stream}
    </Link>
  )
}

function ActiveTab({ alerts }) {
  if (!alerts.length) {
    return <div className="surface-card"><EmptyState icon={CheckCircle2} title="All clear" description="No rule is breached right now." /></div>
  }
  return (
    <div className="premium-table-wrap">
      <table className="premium-table">
        <thead><tr><th>Severity</th><th>Status</th><th>Rule</th><th>Target</th><th>Value</th><th>Since</th></tr></thead>
        <tbody>
          {alerts.map((a) => (
            <tr key={a.key}>
              <td><StatusBadge status={SEVERITY_STATUS[a.rule?.severity] || 'warn'} dot>{a.rule?.severity || 'warning'}</StatusBadge></td>
              <td>{a.status === 'firing' ? <StatusBadge status="error">firing</StatusBadge> : <StatusBadge status="neutral">pending</StatusBadge>}</td>
              <td><div className="text-sm">{a.rule?.name ?? 'Deleted rule'}</div><div className="text-xs text-muted-foreground">{a.rule?.typeLabel} · {a.rule?.context}</div></td>
              <td>{targetLink(a.target, a.targetLabel)}</td>
              <td className="font-mono text-xs">{a.valueText}{a.thresholdText && <span className="text-muted-foreground"> ({a.thresholdText})</span>}</td>
              <td className="text-xs text-muted-foreground" title={a.since}>{timeAgo(a.since)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

function RulesTab({ rules, meta, channels, alerts, onEdit, onToggle, onDelete }) {
  const defs = useMemo(() => new Map(meta.ruleTypes.map((d) => [d.type, d])), [meta.ruleTypes])
  const channelNames = useMemo(() => new Map(channels.map((c) => [c.id, c.name])), [channels])
  const firing = useMemo(() => {
    const m = new Map()
    for (const a of alerts) if (a.status === 'firing' && a.rule) m.set(a.rule.id, (m.get(a.rule.id) || 0) + 1)
    return m
  }, [alerts])

  if (!rules.length) {
    return <div className="surface-card"><EmptyState icon={BellRing} title="No alert rules yet" description="Create a rule such as “stream storage above 80% of max bytes” or “consumer has no ack progress for 10 minutes”." /></div>
  }
  return (
    <div className="premium-table-wrap">
      <table className="premium-table">
        <thead><tr><th>Rule</th><th>Condition</th><th>Target</th><th>Severity</th><th>Channels</th><th>State</th><th className="text-right">Actions</th></tr></thead>
        <tbody>
          {rules.map((r) => {
            const def = defs.get(r.type)
            const n = firing.get(r.id) || 0
            return (
              <tr key={r.id} className={r.enabled === false ? 'opacity-60' : ''}>
                <td><div className="text-sm">{r.name}</div><div className="text-xs text-muted-foreground">{r.context}{r.forMinutes ? ` · after ${r.forMinutes} min` : ''}{r.repeatMinutes ? ` · every ${r.repeatMinutes} min` : ''}</div></td>
                <td className="text-xs">{conditionText(r, def)}</td>
                <td className="font-mono text-xs">{targetText(r, def)}</td>
                <td><StatusBadge status={SEVERITY_STATUS[r.severity] || 'warn'}>{r.severity}</StatusBadge></td>
                <td className="text-xs text-muted-foreground">{(r.channelIds || []).map((id) => channelNames.get(id) || 'deleted').join(', ')}</td>
                <td>
                  {r.enabled === false ? <StatusBadge status="neutral">disabled</StatusBadge>
                    : n ? <StatusBadge status="error" dot>{n} firing</StatusBadge>
                      : <StatusBadge status="ok">ok</StatusBadge>}
                </td>
                <td className="text-right">
                  <div className="flex justify-end gap-1">
                    <Button variant="ghost" size="sm" onClick={() => onToggle(r)}>{r.enabled === false ? 'Enable' : 'Disable'}</Button>
                    <Button variant="ghost" size="icon" className="h-8 w-8" onClick={() => onEdit(r)} aria-label={`Edit ${r.name}`}><PencilLine size={14} /></Button>
                    <Button variant="ghost" size="icon" className="h-8 w-8 hover:text-nats-error" onClick={() => onDelete(r)} aria-label={`Delete ${r.name}`}><Trash2 size={14} /></Button>
                  </div>
                </td>
              </tr>
            )
          })}
        </tbody>
      </table>
    </div>
  )
}

function ChannelsTab({ channels, meta, onEdit, onDelete }) {
  const labels = new Map(meta.channelTypes.map((t) => [t.type, t.label]))
  if (!channels.length) {
    return <div className="surface-card"><EmptyState icon={Megaphone} title="No channels yet" description="Add a Slack, Google Chat or webhook channel. Rules send their alerts to one or more channels." /></div>
  }
  return (
    <div className="premium-table-wrap">
      <table className="premium-table">
        <thead><tr><th>Name</th><th>Type</th><th>Used by</th><th>Status</th><th className="text-right">Actions</th></tr></thead>
        <tbody>
          {channels.map((c) => (
            <tr key={c.id}>
              <td className="text-sm">{c.name}</td>
              <td className="text-xs">{labels.get(c.type) || c.type}</td>
              <td className="text-xs text-muted-foreground">{c.ruleCount ? `${c.ruleCount} rule${c.ruleCount > 1 ? 's' : ''}` : 'no rules'}</td>
              <td>{c.enabled === false ? <StatusBadge status="neutral">disabled</StatusBadge> : <StatusBadge status="ok">enabled</StatusBadge>}</td>
              <td className="text-right">
                <div className="flex justify-end gap-1">
                  <Button variant="ghost" size="icon" className="h-8 w-8" onClick={() => onEdit(c)} aria-label={`Edit ${c.name}`}><PencilLine size={14} /></Button>
                  <Button variant="ghost" size="icon" className="h-8 w-8 hover:text-nats-error" onClick={() => onDelete(c)} aria-label={`Delete ${c.name}`}><Trash2 size={14} /></Button>
                </div>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

const EVENT_STATUS = { firing: 'error', repeat: 'warn', resolved: 'ok' }

function HistoryTab({ events }) {
  if (!events.length) {
    return <div className="surface-card"><EmptyState icon={BellRing} title="No notifications sent yet" description="Fired and resolved alerts appear here with their delivery results." /></div>
  }
  return (
    <div className="premium-table-wrap">
      <table className="premium-table">
        <thead><tr><th>Time</th><th>Status</th><th>Alert</th><th>Delivery</th></tr></thead>
        <tbody>
          {events.map((e) => (
            <tr key={e.id}>
              <td className="whitespace-nowrap text-xs text-muted-foreground" title={e.at}>{formatDateTime(e.at)}</td>
              <td><StatusBadge status={EVENT_STATUS[e.status] || 'neutral'}>{e.status === 'repeat' ? 'reminder' : e.status}</StatusBadge></td>
              <td><div className="text-sm">{e.title}</div><div className="text-xs text-muted-foreground">{e.summary}</div></td>
              <td className="text-xs">
                {e.deliveries?.length ? e.deliveries.map((d) => (
                  <div key={d.channelId} className="flex items-center gap-1" title={d.error || undefined}>
                    {d.ok ? <CheckCircle2 size={12} className="text-nats-ok" /> : <XCircle size={12} className="text-nats-error" />}
                    <span>{d.channel}</span>
                    {!d.ok && <span className="truncate text-nats-error">{d.error}</span>}
                  </div>
                )) : <span className="text-muted-foreground">—</span>}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

export function AlertsPage() {
  const [params, setParams] = useSearchParams()
  const tab = TABS.includes(params.get('tab')) ? params.get('tab') : 'active'
  const setTab = (t) => setParams((p) => { const n = new URLSearchParams(p); n.set('tab', t); return n }, { replace: true })

  const meta = useApiQuery('/api/notify/meta')
  const channels = useApiQuery('/api/notify/channels')
  const rules = useApiQuery('/api/notify/rules')
  const alerts = useApiQuery('/api/notify/alerts', {}, { refreshMs: 10_000 })
  const history = useApiQuery(tab === 'history' ? '/api/notify/history' : null, {}, { refreshMs: 15_000 })
  const { streams } = useJetStreamData()

  const api = useNotifyApi()
  const { notifyError, notifySuccess } = useNotifications()
  const { confirm } = useConfirmDialog()
  const [channelDialog, setChannelDialog] = useState({ open: false, channel: null })
  const [ruleDialog, setRuleDialog] = useState({ open: false, rule: null })

  const m = meta.data
  const channelList = channels.data?.channels ?? []
  const ruleList = rules.data?.rules ?? []
  const alertList = alerts.data?.alerts ?? []
  const firingCount = alertList.filter((a) => a.status === 'firing').length
  const reloadAll = () => { channels.reload({ silent: true }); rules.reload({ silent: true }); alerts.reload({ silent: true }) }

  const saveChannel = async (body) => {
    if (channelDialog.channel) await api.updateChannel(channelDialog.channel.id, body)
    else await api.createChannel(body)
    notifySuccess('Channel saved', body.name, 'alerts')
    reloadAll()
  }

  const deleteChannel = async (c) => {
    if (!(await confirm(`Delete channel "${c.name}"?`, 'Alerts will no longer be sent to it.', { confirmLabel: 'Delete channel' }))) return
    try {
      await api.deleteChannel(c.id)
      reloadAll()
    } catch (err) {
      notifyError('Delete failed', err.message, 'alerts')
    }
  }

  const saveRule = async (body) => {
    if (ruleDialog.rule) await api.updateRule(ruleDialog.rule.id, body)
    else await api.createRule(body)
    notifySuccess('Rule saved', body.name, 'alerts')
    reloadAll()
  }

  const toggleRule = async (r) => {
    try {
      await api.updateRule(r.id, { enabled: r.enabled === false })
      reloadAll()
    } catch (err) {
      notifyError('Update failed', err.message, 'alerts')
    }
  }

  const deleteRule = async (r) => {
    if (!(await confirm(`Delete rule "${r.name}"?`, 'Its open alerts are cleared without a resolve notification.', { confirmLabel: 'Delete rule' }))) return
    try {
      await api.deleteRule(r.id)
      reloadAll()
    } catch (err) {
      notifyError('Delete failed', err.message, 'alerts')
    }
  }

  const tabs = [
    { id: 'active', label: 'Active', count: firingCount },
    { id: 'rules', label: 'Rules', count: ruleList.length },
    { id: 'channels', label: 'Channels', count: channelList.length },
    { id: 'history', label: 'History' },
  ]

  const loadError = meta.error || channels.error || rules.error

  return (
    <div>
      <PageHeader
        title="Alerts"
        icon={BellRing}
        description="Rules checked in the background on the dashboard server, delivered to your team's channels."
        actions={m && !m.storeError && (
          <>
            <Button variant="outline" onClick={() => setChannelDialog({ open: true, channel: null })}><Plus size={14} /> Channel</Button>
            <Button onClick={() => setRuleDialog({ open: true, rule: null })} disabled={!channelList.length || !m.contexts.length}
              title={!channelList.length ? 'Add a channel first' : undefined}>
              <Plus size={14} /> Rule
            </Button>
          </>
        )}
      />

      {!m && !loadError ? <LoadingState cards={0} /> : (
        <div className="space-y-4">
          {loadError && <ErrorBox>{loadError}</ErrorBox>}
          {m?.storeError && <ErrorBox>Alert storage failed to start: {m.storeError}. Check the NOTIFY_STORE settings on the dashboard server.</ErrorBox>}
          {m && !m.engine && (
            <div className="rounded-md border border-nats-warn/40 bg-nats-warn/10 px-3 py-2 text-sm text-nats-warn">
              Rule checks are turned off on this dashboard instance (NOTIFY_ENGINE=off). Rules are saved but not evaluated here.
            </div>
          )}
          {m && m.store === 'memory' && (
            <div className="rounded-md border border-nats-warn/40 bg-nats-warn/10 px-3 py-2 text-sm text-nats-warn">
              Channels and rules are kept in memory and are lost when the dashboard restarts. Set NOTIFY_STORE to file, nats-kv, redis or postgres to keep them.
            </div>
          )}
          {m && !m.contexts.length && (
            <ErrorBox>No NATS server is configured on the dashboard server (NATS_URL), so rules have nothing to watch.</ErrorBox>
          )}

          <div className="premium-tabs" role="tablist">
            {tabs.map((t) => (
              <button key={t.id} type="button" role="tab" aria-selected={tab === t.id} onClick={() => setTab(t.id)}
                className={`premium-tab-btn ${tab === t.id ? 'premium-tab-btn-active' : ''}`}>
                {t.label}
                {t.count > 0 && <span className={`rounded-full px-1.5 font-mono text-[10px] ${t.id === 'active' ? 'bg-nats-error/15 text-nats-error' : 'bg-muted text-muted-foreground'}`}>{t.count}</span>}
              </button>
            ))}
          </div>

          {m && tab === 'active' && <ActiveTab alerts={alertList} />}
          {m && tab === 'rules' && (
            <RulesTab rules={ruleList} meta={m} channels={channelList} alerts={alertList}
              onEdit={(r) => setRuleDialog({ open: true, rule: r })} onToggle={toggleRule} onDelete={deleteRule} />
          )}
          {m && tab === 'channels' && <ChannelsTab channels={channelList} meta={m} onEdit={(c) => setChannelDialog({ open: true, channel: c })} onDelete={deleteChannel} />}
          {tab === 'history' && (history.error ? <ErrorBox>{history.error}</ErrorBox> : <HistoryTab events={history.data?.events ?? []} />)}

          {m && (
            <p className="text-xs text-muted-foreground">
              Storage: <span className="font-mono">{m.store ?? 'unavailable'}</span> · checks every {Math.round(m.intervalMs / 1000)}s
              {m.lastTick && <> · last check {timeAgo(m.lastTick)}</>} · times in {m.timezone}
            </p>
          )}
        </div>
      )}

      {m && (
        <>
          <ChannelDialog open={channelDialog.open} channel={channelDialog.channel} channelTypes={m.channelTypes}
            onClose={() => setChannelDialog({ open: false, channel: null })} onSave={saveChannel} onTest={api.testChannel} />
          <RuleDialog open={ruleDialog.open} rule={ruleDialog.rule} meta={m} channels={channelList} streams={streams}
            onClose={() => setRuleDialog({ open: false, rule: null })} onSave={saveRule} />
        </>
      )}
    </div>
  )
}
