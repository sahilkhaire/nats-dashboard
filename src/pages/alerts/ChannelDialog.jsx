import { useEffect, useState } from 'react'
import { Plus, Send, X } from 'lucide-react'
import { Button } from '../../components/ui/button'
import { Input } from '../../components/ui/input'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '../../components/ui/dialog'

function emptyConfig(def) {
  const cfg = {}
  for (const f of def?.fields || []) cfg[f.key] = f.kind === 'headers' ? [] : (f.default ?? '')
  return cfg
}

function HeadersEditor({ value = [], onChange }) {
  const rows = value.length ? value : []
  const set = (i, k, v) => onChange(rows.map((r, j) => (j === i ? { ...r, [k]: v } : r)))
  return (
    <div className="space-y-2">
      {rows.map((h, i) => (
        <div key={i} className="flex gap-2">
          <Input value={h.key} onChange={(e) => set(i, 'key', e.target.value)} placeholder="Authorization" className="w-40 font-mono text-xs" />
          <Input value={h.value} onChange={(e) => set(i, 'value', e.target.value)} placeholder="Bearer …" className="flex-1 font-mono text-xs" />
          <Button type="button" variant="ghost" size="icon" className="h-9 w-9 shrink-0" onClick={() => onChange(rows.filter((_, j) => j !== i))} aria-label="Remove header">
            <X size={14} />
          </Button>
        </div>
      ))}
      <Button type="button" variant="outline" size="sm" onClick={() => onChange([...rows, { key: '', value: '' }])}><Plus size={13} /> Add header</Button>
    </div>
  )
}

/**
 * Create or edit a notification channel. The form is generated from the channel type's
 * `fields`. Saved secrets come back masked (••••abcd); leaving them unchanged keeps them.
 */
export function ChannelDialog({ open, channel, channelTypes, onClose, onSave, onTest }) {
  const editing = Boolean(channel)
  const [type, setType] = useState('')
  const [name, setName] = useState('')
  const [enabled, setEnabled] = useState(true)
  const [config, setConfig] = useState({})
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [busy, setBusy] = useState('')

  useEffect(() => {
    if (!open) return
    const t = channel?.type || channelTypes[0]?.type || ''
    setType(t)
    setName(channel?.name || '')
    setEnabled(channel?.enabled !== false)
    setConfig(channel ? { ...emptyConfig(channelTypes.find((d) => d.type === t)), ...channel.config } : emptyConfig(channelTypes.find((d) => d.type === t)))
    setError('')
    setNotice('')
  }, [open, channel, channelTypes])

  const def = channelTypes.find((d) => d.type === type)
  const setField = (k, v) => setConfig((c) => ({ ...c, [k]: v }))

  const run = async (kind, fn) => {
    setError('')
    setNotice('')
    setBusy(kind)
    try {
      await fn()
    } catch (err) {
      setError(err.message)
    } finally {
      setBusy('')
    }
  }

  const submit = (e) => {
    e.preventDefault()
    run('save', async () => {
      await onSave({ name: name.trim(), type, enabled, config })
      onClose()
    })
  }

  const test = () => run('test', async () => {
    await onTest({ id: channel?.id, type, name: name.trim() || def?.label, config })
    setNotice('Test notification sent. Check the channel.')
  })

  return (
    <Dialog open={open} onOpenChange={(o) => !o && !busy && onClose()}>
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle>{editing ? `Edit ${channel.name}` : 'Add notification channel'}</DialogTitle>
          <DialogDescription>{def?.description || 'Where alerts are delivered.'}</DialogDescription>
        </DialogHeader>
        <form onSubmit={submit} className="space-y-4">
          {error && <div className="rounded-md border border-nats-error/40 bg-nats-error/10 px-3 py-2 text-sm text-nats-error">{error}</div>}
          {notice && <div className="rounded-md border border-nats-ok/40 bg-nats-ok/10 px-3 py-2 text-sm text-nats-ok">{notice}</div>}
          {!editing && (
            <div>
              <label className="field-label">Type</label>
              <div className="flex flex-wrap gap-2">
                {channelTypes.map((d) => (
                  <button key={d.type} type="button" onClick={() => { setType(d.type); setConfig(emptyConfig(d)) }}
                    className={`rounded-md border px-3 py-1.5 text-sm transition-colors ${type === d.type ? 'border-primary bg-primary/10 text-primary' : 'border-border text-muted-foreground hover:text-foreground'}`}>
                    {d.label}
                  </button>
                ))}
              </div>
            </div>
          )}
          <div>
            <label className="field-label">Name *</label>
            <Input value={name} onChange={(e) => setName(e.target.value)} placeholder={def ? `${def.label} – on-call` : ''} required autoFocus />
          </div>
          {(def?.fields || []).map((f) => (
            <div key={f.key}>
              <label className="field-label">{f.label}{f.required ? ' *' : ''}</label>
              {f.kind === 'headers' ? (
                <HeadersEditor value={config[f.key] || []} onChange={(v) => setField(f.key, v)} />
              ) : f.kind === 'select' ? (
                <select className="input-enterprise" value={config[f.key] || f.default || ''} onChange={(e) => setField(f.key, e.target.value)}>
                  {f.options.map((o) => <option key={o} value={o}>{o}</option>)}
                </select>
              ) : (
                <Input
                  type={f.kind === 'password' ? 'password' : 'text'}
                  value={config[f.key] || ''}
                  onChange={(e) => setField(f.key, e.target.value)}
                  onFocus={(e) => { if (String(e.target.value).startsWith('••••')) e.target.select() }}
                  placeholder={f.placeholder}
                  className="font-mono text-xs"
                  autoComplete="off"
                  required={f.required}
                />
              )}
              {f.help && <p className="mt-1 text-xs text-muted-foreground">{f.help}</p>}
              {editing && f.secret && f.kind !== 'headers' && <p className="mt-1 text-xs text-muted-foreground">Stored securely; leave as is to keep the current value.</p>}
            </div>
          ))}
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" checked={enabled} onChange={(e) => setEnabled(e.target.checked)} /> Enabled
          </label>
          <DialogFooter className="gap-2 sm:justify-between">
            <Button type="button" variant="outline" onClick={test} disabled={Boolean(busy) || !def}>
              <Send size={13} /> {busy === 'test' ? 'Sending…' : 'Send test'}
            </Button>
            <div className="flex gap-2">
              <Button type="button" variant="outline" onClick={onClose} disabled={Boolean(busy)}>Cancel</Button>
              <Button type="submit" disabled={Boolean(busy) || !name.trim()}>{busy === 'save' ? 'Saving…' : editing ? 'Save' : 'Add channel'}</Button>
            </div>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
