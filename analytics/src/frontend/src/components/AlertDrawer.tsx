import { useEffect, useState } from 'react'
import { Users } from 'lucide-react'
import { Drawer } from './Drawer'
import { AppSelect } from './AppSelect'
import { api } from '@/lib/api'
import { isInHost, pickGroupFromHost, showToast } from '@/lib/host'
import { useFrozenSnapshot } from '@/lib/use-animated-presence'
import type { AlertRule, FunnelSpec } from '@/lib/types'
import type { Dict } from '@/lib/i18n'

export function AlertDrawer({
  open,
  onOpenChange,
  siteId,
  rule,
  funnels,
  dict,
  onSaved,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  siteId: string
  rule: AlertRule | null
  funnels: FunnelSpec[]
  dict: Dict
  onSaved: () => void
}) {
  const snap = useFrozenSnapshot(rule, open)
  const [name, setName] = useState('')
  const [metric, setMetric] = useState<AlertRule['metric']>('sessions')
  const [minVisitors, setMinVisitors] = useState('20')
  const [dropPercent, setDropPercent] = useState('25')
  const [compareDays, setCompareDays] = useState('7')
  const [funnelId, setFunnelId] = useState('')
  const [notifyDialogId, setNotifyDialogId] = useState(0)
  const [enabled, setEnabled] = useState(true)
  const [saving, setSaving] = useState(false)

  useEffect(() => {
    if (!open) return
    if (rule) {
      setName(rule.name)
      setMetric(rule.metric)
      setMinVisitors(String(rule.minVisitors))
      setDropPercent(String(rule.dropPercent))
      setCompareDays(String(rule.compareDays))
      setFunnelId(rule.funnelId)
      setNotifyDialogId(rule.notifyDialogId)
      setEnabled(rule.enabled)
    } else {
      setName('')
      setMetric('sessions')
      setMinVisitors('20')
      setDropPercent('25')
      setCompareDays('7')
      setFunnelId(funnels[0]?.id || '')
      setNotifyDialogId(0)
      setEnabled(true)
    }
  }, [open, rule, funnels])

  const pickGroup = async () => {
    const picked = await pickGroupFromHost()
    if (picked) {
      setNotifyDialogId(picked.dialogId)
    }
  }

  const submit = async () => {
    if (!name.trim()) {
      showToast('warning', 'Alert rule name is required')
      return
    }
    setSaving(true)
    try {
      const payload: Partial<AlertRule> = {
        name: name.trim(),
        metric,
        minVisitors: Math.max(1, Number(minVisitors) || 20),
        dropPercent: Math.max(1, Number(dropPercent) || 25),
        compareDays: Math.max(1, Number(compareDays) || 7),
        funnelId: metric === 'funnel_rate' ? funnelId : '',
        notifyDialogId,
        enabled,
      }
      if (snap?.id) {
        await api.updateAlert(siteId, snap.id, payload)
      } else {
        await api.createAlert(siteId, payload)
      }
      showToast('success', dict.common.save)
      onSaved()
      onOpenChange(false)
    } catch (err) {
      showToast('error', err instanceof Error ? err.message : 'Save failed')
    } finally {
      setSaving(false)
    }
  }

  return (
    <Drawer
      open={open}
      onOpenChange={onOpenChange}
      title={snap ? dict.common.edit : dict.reports.newAlert}
      description={dict.reports.dualConditionHint}
      closeLabel={dict.common.close}
      footer={
        <>
          <button
            type="button"
            onClick={() => onOpenChange(false)}
            className="inline-flex h-8 pointer-coarse:h-10 items-center justify-center rounded-lg bg-[var(--fill-button)] px-3.5 text-xs font-medium text-[var(--text)] pa-hover-button"
          >
            {dict.common.cancel}
          </button>
          <button
            type="button"
            disabled={saving}
            onClick={submit}
            className="inline-flex h-8 pointer-coarse:h-10 items-center justify-center rounded-lg bg-[var(--brand)] px-4 text-xs font-medium text-white pa-hover-primary disabled:opacity-60"
          >
            {saving ? dict.common.saving : dict.common.save}
          </button>
        </>
      }
    >
      <div className="space-y-4">
        <label className="block space-y-1.5">
          <span className="text-xs font-medium text-[var(--text-2)]">Rule Name</span>
          <input className="pa-input" value={name} onChange={(e) => setName(e.target.value)} />
        </label>

        <div className="space-y-1.5">
          <span className="text-xs font-medium text-[var(--text-2)]">Metric</span>
          <AppSelect
            value={metric}
            onValueChange={(v) => setMetric(v as AlertRule['metric'])}
            options={[
              { value: 'sessions', label: dict.overview.sessions },
              { value: 'pageviews', label: dict.overview.pageviews },
              { value: 'goal_conversions', label: dict.overview.conversions },
              { value: 'funnel_rate', label: dict.funnels.overallRate },
            ]}
          />
        </div>

        {metric === 'funnel_rate' && funnels.length > 0 && (
          <div className="space-y-1.5">
            <span className="text-xs font-medium text-[var(--text-2)]">Funnel</span>
            <AppSelect
              value={funnelId}
              onValueChange={setFunnelId}
              options={funnels.map((f) => ({ value: f.id, label: f.name }))}
            />
          </div>
        )}

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          <label className="block space-y-1">
            <span className="text-xs text-[var(--text-2)]">Min Visitors</span>
            <input
              type="number"
              min={1}
              className="pa-input tabular-nums"
              value={minVisitors}
              onChange={(e) => setMinVisitors(e.target.value)}
            />
          </label>
          <label className="block space-y-1">
            <span className="text-xs text-[var(--text-2)]">Drop % &gt;=</span>
            <input
              type="number"
              min={1}
              max={100}
              className="pa-input tabular-nums"
              value={dropPercent}
              onChange={(e) => setDropPercent(e.target.value)}
            />
          </label>
          <label className="block space-y-1">
            <span className="text-xs text-[var(--text-2)]">Window (days)</span>
            <input
              type="number"
              min={1}
              max={30}
              className="pa-input tabular-nums"
              value={compareDays}
              onChange={(e) => setCompareDays(e.target.value)}
            />
          </label>
        </div>

        <div className="space-y-1.5">
          <span className="text-xs font-medium text-[var(--text-2)]">{dict.sites.pickNotifyGroup}</span>
          <div className="flex items-center gap-2">
            <div className="flex h-8 pointer-coarse:h-10 flex-1 items-center rounded-lg bg-[var(--fill)] px-3 text-xs text-[var(--text-2)]">
              {notifyDialogId > 0 ? `Group #${notifyDialogId}` : '—'}
            </div>
            {isInHost() && (
              <button
                type="button"
                onClick={pickGroup}
                className="inline-flex h-8 pointer-coarse:h-10 shrink-0 items-center gap-1.5 rounded-lg bg-[var(--fill-button)] px-3 text-xs font-medium text-[var(--text)] pa-hover-button"
              >
                <Users className="h-3.5 w-3.5" />
                {dict.sites.pickNotifyGroup}
              </button>
            )}
          </div>
        </div>

        <label className="flex items-start gap-2.5 cursor-pointer text-xs text-[var(--text)]">
          <span className="flex h-5 items-center">
            <input
              type="checkbox"
              checked={enabled}
              onChange={(e) => setEnabled(e.target.checked)}
              className="h-4 w-4 accent-[var(--brand)]"
            />
          </span>
          <span className="leading-5">Enabled</span>
        </label>
      </div>
    </Drawer>
  )
}
