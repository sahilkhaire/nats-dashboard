import { useEffect, useMemo, useState } from 'react'
import { Button } from '../../components/ui/button'
import { Input } from '../../components/ui/input'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '../../components/ui/dialog'
import { BYTE_UNITS, COMPARATOR_LABELS, SCOPE_LABELS, targetText } from './format'

/** Show a byte threshold in the largest unit it reaches, e.g. 5368709120 → 5 GB. */
function splitBytes(n) {
  const v = Number(n) || 0
  const [unit, size] = [...BYTE_UNITS].reverse().find(([, s]) => v >= s) || ['MB', 1024 ** 2]
  return { amount: String(Math.round((v / size) * 100) / 100), unit }
}

function draftFrom(rule, meta) {
  const type = rule?.type || meta.ruleTypes[0]?.type
  const def = meta.ruleTypes.find((d) => d.type === type)
  const threshold = rule?.threshold ?? def?.defaultThreshold ?? 0
  const bytes = splitBytes(threshold)
  return {
    name: rule?.name || '',
    context: rule?.context || meta.contexts[0] || '',
    type,
    stream: rule?.target?.stream || '*',
    consumer: rule?.target?.consumer || '*',
    comparator: rule?.comparator || 'gt',
    amount: def?.unit === 'bytes' ? bytes.amount : String(threshold),
    byteUnit: bytes.unit,
    severity: rule?.severity || 'warning',
    forMinutes: String(rule?.forMinutes ?? 0),
    repeatMinutes: String(rule?.repeatMinutes ?? 60),
    channelIds: rule?.channelIds || [],
    notifyOnResolve: rule?.notifyOnResolve !== false,
    enabled: rule?.enabled !== false,
  }
}

export function RuleDialog({ open, rule, meta, channels, streams, onClose, onSave }) {
  const [f, setF] = useState(() => draftFrom(rule, meta))
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    if (open) {
      const d = draftFrom(rule, meta)
      if (!rule && channels.length === 1) d.channelIds = [channels[0].id]
      setF(d)
      setError('')
    }
  }, [open, rule, meta, channels])

  const def = meta.ruleTypes.find((d) => d.type === f.type)
  const set = (k) => (e) => setF((p) => ({ ...p, [k]: e.target.value }))
  const grouped = useMemo(() => ['stream', 'consumer', 'server'].map((scope) => [scope, meta.ruleTypes.filter((d) => d.scope === scope)]), [meta.ruleTypes])
  const consumerNames = useMemo(() => {
    const names = new Set()
    for (const s of streams) {
      if (f.stream !== '*' && !f.stream.includes('*') && s.name !== f.stream) continue
      for (const c of s.consumer_detail || []) names.add(c.name ?? c.config?.durable_name)
    }
    return [...names].filter(Boolean).sort()
  }, [streams, f.stream])

  const changeType = (e) => {
    const next = meta.ruleTypes.find((d) => d.type === e.target.value)
    const bytes = splitBytes(next?.defaultThreshold)
    setF((p) => ({
      ...p,
      type: next.type,
      amount: next.unit === 'bytes' ? bytes.amount : String(next.defaultThreshold ?? ''),
      byteUnit: bytes.unit,
      stream: next.exactTarget && p.stream.includes('*') ? '' : p.stream,
    }))
  }

  const toggleChannel = (id) => setF((p) => ({ ...p, channelIds: p.channelIds.includes(id) ? p.channelIds.filter((x) => x !== id) : [...p.channelIds, id] }))

  const submit = async (e) => {
    e.preventDefault()
    setError('')
    let threshold
    if (def.unit !== 'bool') {
      const n = Number(f.amount)
      if (!Number.isFinite(n) || n < 0) { setError('Threshold must be a number ≥ 0'); return }
      threshold = def.unit === 'bytes' ? Math.round(n * (BYTE_UNITS.find(([u]) => u === f.byteUnit)?.[1] ?? 1)) : n
    }
    const target = def.scope === 'server' ? {} : def.scope === 'stream' ? { stream: f.stream.trim() || '*' } : { stream: f.stream.trim() || '*', consumer: f.consumer.trim() || '*' }
    const autoName = def.scope === 'server' ? def.label : `${def.label} – ${targetText({ target }, def)}`
    setBusy(true)
    try {
      await onSave({
        name: f.name.trim() || autoName,
        context: f.context,
        type: f.type,
        target,
        comparator: def.unit === 'bool' ? undefined : f.comparator,
        threshold,
        severity: f.severity,
        forMinutes: Number(f.forMinutes) || 0,
        repeatMinutes: Number(f.repeatMinutes) || 0,
        channelIds: f.channelIds,
        notifyOnResolve: f.notifyOnResolve,
        enabled: f.enabled,
      })
      onClose()
    } catch (err) {
      setError(err.message)
    } finally {
      setBusy(false)
    }
  }

  return (
    <Dialog open={open} onOpenChange={(o) => !o && !busy && onClose()}>
      <DialogContent className="max-h-[90vh] max-w-2xl overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{rule ? `Edit ${rule.name}` : 'New alert rule'}</DialogTitle>
          <DialogDescription>Checked on the dashboard server every {Math.round(meta.intervalMs / 1000)}s, even when nobody has the dashboard open.</DialogDescription>
        </DialogHeader>
        <form onSubmit={submit} className="space-y-4">
          {error && <div className="rounded-md border border-nats-error/40 bg-nats-error/10 px-3 py-2 text-sm text-nats-error">{error}</div>}

          <div className="grid gap-4 sm:grid-cols-2">
            <div className="sm:col-span-2">
              <label className="field-label">Alert when</label>
              <select className="input-enterprise" value={f.type} onChange={changeType}>
                {grouped.map(([scope, defs]) => (
                  <optgroup key={scope} label={SCOPE_LABELS[scope]}>
                    {defs.map((d) => <option key={d.type} value={d.type}>{d.label}</option>)}
                  </optgroup>
                ))}
              </select>
              {def?.description && <p className="mt-1 text-xs text-muted-foreground">{def.description}</p>}
            </div>

            {def?.unit !== 'bool' && (
              <div className="sm:col-span-2">
                <label className="field-label">Threshold</label>
                <div className="flex gap-2">
                  <select className="input-enterprise w-20" value={f.comparator} onChange={set('comparator')} aria-label="Comparator">
                    {Object.entries(COMPARATOR_LABELS).map(([k, l]) => <option key={k} value={k}>{l}</option>)}
                  </select>
                  <Input type="number" min="0" step="any" value={f.amount} onChange={set('amount')} className="flex-1 font-mono" required />
                  {def?.unit === 'bytes' ? (
                    <select className="input-enterprise w-24" value={f.byteUnit} onChange={set('byteUnit')} aria-label="Unit">
                      {BYTE_UNITS.map(([u]) => <option key={u} value={u}>{u}</option>)}
                    </select>
                  ) : (
                    <span className="flex w-24 items-center text-sm text-muted-foreground">{def?.unit === 'percent' ? '%' : def?.unit === 'minutes' ? 'minutes' : 'messages'}</span>
                  )}
                </div>
              </div>
            )}

            <div>
              <label className="field-label">Server</label>
              <select className="input-enterprise" value={f.context} onChange={set('context')}>
                {meta.contexts.map((c) => <option key={c} value={c}>{c}</option>)}
              </select>
            </div>
            {def?.scope !== 'server' && (
              <div>
                <label className="field-label">Stream</label>
                <Input value={f.stream} onChange={set('stream')} list="alert-streams" className="font-mono" placeholder={def?.exactTarget ? 'ORDERS' : '* for all, or ORDERS_*'} required={def?.exactTarget} />
                <datalist id="alert-streams">{streams.map((s) => <option key={s.name} value={s.name} />)}</datalist>
              </div>
            )}
            {def?.scope === 'consumer' && (
              <div>
                <label className="field-label">Consumer</label>
                <Input value={f.consumer} onChange={set('consumer')} list="alert-consumers" className="font-mono" placeholder="* for all" />
                <datalist id="alert-consumers">{consumerNames.map((n) => <option key={n} value={n} />)}</datalist>
              </div>
            )}
          </div>

          <div className="grid gap-4 sm:grid-cols-3">
            <div>
              <label className="field-label">Severity</label>
              <select className="input-enterprise" value={f.severity} onChange={set('severity')}>
                <option value="warning">Warning</option>
                <option value="critical">Critical</option>
              </select>
            </div>
            <div>
              <label className="field-label">Only if it lasts (min)</label>
              <Input type="number" min="0" max="1440" value={f.forMinutes} onChange={set('forMinutes')} />
            </div>
            <div>
              <label className="field-label">Remind every (min)</label>
              <Input type="number" min="0" max="10080" value={f.repeatMinutes} onChange={set('repeatMinutes')} />
              <p className="mt-1 text-xs text-muted-foreground">0 = notify once</p>
            </div>
          </div>

          <div>
            <label className="field-label">Send to *</label>
            {channels.length === 0 ? (
              <p className="text-sm text-muted-foreground">Add a channel in the Channels tab first.</p>
            ) : (
              <div className="flex flex-wrap gap-2">
                {channels.map((c) => (
                  <label key={c.id} className={`flex cursor-pointer items-center gap-2 rounded-md border px-3 py-1.5 text-sm ${f.channelIds.includes(c.id) ? 'border-primary bg-primary/10' : 'border-border'}`}>
                    <input type="checkbox" checked={f.channelIds.includes(c.id)} onChange={() => toggleChannel(c.id)} />
                    {c.name}{c.enabled === false ? ' (disabled)' : ''}
                  </label>
                ))}
              </div>
            )}
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label className="field-label">Rule name</label>
              <Input value={f.name} onChange={set('name')} placeholder="Generated from the condition if empty" />
            </div>
            <div className="flex flex-col justify-end gap-2 pb-1 text-sm">
              <label className="flex items-center gap-2"><input type="checkbox" checked={f.notifyOnResolve} onChange={(e) => setF((p) => ({ ...p, notifyOnResolve: e.target.checked }))} /> Notify when resolved</label>
              <label className="flex items-center gap-2"><input type="checkbox" checked={f.enabled} onChange={(e) => setF((p) => ({ ...p, enabled: e.target.checked }))} /> Enabled</label>
            </div>
          </div>

          <DialogFooter className="gap-2">
            <Button type="button" variant="outline" onClick={onClose} disabled={busy}>Cancel</Button>
            <Button type="submit" disabled={busy || !f.channelIds.length || !f.context}>{busy ? 'Saving…' : rule ? 'Save rule' : 'Create rule'}</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
