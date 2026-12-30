import { useEffect, useState } from 'react'
import { Trash2, UserPlus, Users } from 'lucide-react'
import { Drawer } from './Drawer'
import { AppSelect } from './AppSelect'
import { api } from '@/lib/api'
import { confirmAction, isInHost, pickGroupFromHost, pickUsersFromHost, showToast } from '@/lib/host'
import { useFrozenSnapshot } from '@/lib/use-animated-presence'
import type { ErasureJob, PathRule, Site, SiteMember } from '@/lib/types'
import type { Dict } from '@/lib/i18n'

export function SiteDrawer({
  open,
  onOpenChange,
  site,
  dict,
  onSaved,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  site: Site | null
  dict: Dict
  onSaved: (siteId?: string) => void
}) {
  const snap = useFrozenSnapshot(site, open)
  const [name, setName] = useState('')
  const [slug, setSlug] = useState('')
  const [description, setDescription] = useState('')
  const [timezone, setTimezone] = useState('Asia/Shanghai')
  const [consentMode, setConsentMode] = useState<'consent_required' | 'anonymous_pv'>('consent_required')
  const [domainsText, setDomainsText] = useState('')
  const [rulesText, setRulesText] = useState('')
  const [utmsText, setUtmsText] = useState('utm_source, utm_medium, utm_campaign')
  const [propsText, setPropsText] = useState('category, plan, currency')
  const [internalText, setInternalText] = useState('')
  const [botFilter, setBotFilter] = useState(true)
  const [dailyQuota, setDailyQuota] = useState('50000')
  const [notifyDialogId, setNotifyDialogId] = useState(0)
  const [members, setMembers] = useState<SiteMember[]>([])
  const [saving, setSaving] = useState(false)

  // Right to Erasure
  const [eraseInput, setEraseInput] = useState('')
  const [erasing, setErasing] = useState(false)
  const [erasureJobs, setErasureJobs] = useState<ErasureJob[]>([])

  useEffect(() => {
    if (!open) return
    if (site) {
      setName(site.name)
      setSlug(site.slug)
      setDescription(site.description)
      setTimezone(site.timezone)
      setConsentMode(site.consentMode)
      setDomainsText(site.domainAllowlist.join('\n'))
      setRulesText(site.pathRules.map((r) => `${r.pattern} => ${r.template}`).join('\n'))
      setUtmsText(site.utmAllowlist.join(', '))
      setPropsText(site.propAllowlist.join(', '))
      setInternalText(site.excludeInternalTokens.join(', '))
      setBotFilter(site.botFilterEnabled)
      setDailyQuota(String(site.dailyEventQuota))
      setNotifyDialogId(site.notifyDialogId)
      setMembers(site.members || [])
      setEraseInput('')
      api
        .listErasures(site.id)
        .then((r) => setErasureJobs(r.jobs || []))
        .catch(() => setErasureJobs([]))
    } else {
      setName('')
      setSlug('')
      setDescription('')
      setTimezone('Asia/Shanghai')
      setConsentMode('consent_required')
      setDomainsText('shop.example.com')
      setRulesText('^/orders/[0-9A-Za-z_-]+$ => /orders/:id')
      setUtmsText('utm_source, utm_medium, utm_campaign')
      setPropsText('category, plan, currency')
      setInternalText('')
      setBotFilter(true)
      setDailyQuota('50000')
      setNotifyDialogId(0)
      setMembers([])
      setErasureJobs([])
    }
  }, [open, site])

  const pickAnalysts = async () => {
    const picked = await pickUsersFromHost(
      members.map((m) => m.userId),
      20,
    )
    if (!picked) return
    const next: SiteMember[] = picked.map((u) => {
      const existing = members.find((m) => m.userId === u.userid)
      return {
        userId: u.userid,
        userName: u.nickname,
        role: existing?.role || 'analyst',
      }
    })
    setMembers(next)
  }

  const pickGroup = async () => {
    const g = await pickGroupFromHost()
    if (g) setNotifyDialogId(g.dialogId)
  }

  const submit = async () => {
    if (!name.trim()) {
      showToast('warning', 'Site name is required')
      return
    }
    setSaving(true)
    try {
      const domainAllowlist = domainsText
        .split('\n')
        .map((s) => s.trim())
        .filter(Boolean)
      const pathRules: PathRule[] = rulesText
        .split('\n')
        .map((line) => line.trim())
        .filter(Boolean)
        .map((line) => {
          const [pattern, template] = line.split('=>').map((x) => x.trim())
          return { pattern: pattern || '', template: template || '/' }
        })
        .filter((r) => r.pattern !== '')
      const utmAllowlist = utmsText.split(',').map((s) => s.trim()).filter(Boolean)
      const propAllowlist = propsText.split(',').map((s) => s.trim()).filter(Boolean)
      const excludeInternalTokens = internalText.split(',').map((s) => s.trim()).filter(Boolean)

      const payload: Partial<Site> = {
        name: name.trim(),
        slug: slug.trim() || undefined,
        description: description.trim(),
        timezone: timezone.trim() || 'Asia/Shanghai',
        consentMode,
        domainAllowlist,
        pathRules,
        utmAllowlist,
        propAllowlist,
        excludeInternalTokens,
        botFilterEnabled: botFilter,
        dailyEventQuota: Math.max(100, Number(dailyQuota) || 50000),
        notifyDialogId,
      }

      let targetId = snap?.id
      if (snap?.id) {
        await api.updateSite(snap.id, payload)
        await api.replaceMembers(snap.id, members)
      } else {
        const created = await api.createSite(payload)
        targetId = created.id
        if (members.length > 0) {
          await api.replaceMembers(created.id, members)
        }
      }
      showToast('success', dict.common.save)
      onSaved(targetId)
      onOpenChange(false)
    } catch (err) {
      showToast('error', err instanceof Error ? err.message : 'Save failed')
    } finally {
      setSaving(false)
    }
  }

  const runErasure = async () => {
    if (!snap?.id || !eraseInput.trim()) return
    const ok = await confirmAction({
      title: dict.sites.erasureTitle,
      content: dict.sites.erasureConfirm,
      confirmText: dict.sites.erasureAction,
      cancelText: dict.common.cancel,
      danger: true,
    })
    if (!ok) return
    setErasing(true)
    try {
      const job = await api.eraseVisitor(snap.id, eraseInput.trim())
      setErasureJobs((prev) => [job, ...prev])
      setEraseInput('')
      showToast('success', `Erased ${job.deletedEvents} events / ${job.deletedSessions} sessions`)
      onSaved(snap.id)
    } catch (err) {
      showToast('error', err instanceof Error ? err.message : 'Erasure failed')
    } finally {
      setErasing(false)
    }
  }

  return (
    <Drawer
      open={open}
      onOpenChange={onOpenChange}
      title={snap ? dict.sites.editSite : dict.sites.newSite}
      description={snap?.siteKey ? `Key: ${snap.siteKey}` : undefined}
      sizeClassName="md:max-w-xl"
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
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <label className="block space-y-1">
            <span className="text-xs font-medium text-[var(--text-2)]">{dict.sites.siteName}</span>
            <input className="pa-input" value={name} onChange={(e) => setName(e.target.value)} />
          </label>
          <label className="block space-y-1">
            <span className="text-xs font-medium text-[var(--text-2)]">{dict.sites.siteSlug}</span>
            <input
              className="pa-input font-mono text-xs"
              disabled={Boolean(snap)}
              placeholder="auto-generated"
              value={slug}
              onChange={(e) => setSlug(e.target.value)}
            />
          </label>
        </div>

        <label className="block space-y-1">
          <span className="text-xs font-medium text-[var(--text-2)]">{dict.events.description}</span>
          <input className="pa-input" value={description} onChange={(e) => setDescription(e.target.value)} />
        </label>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div className="space-y-1">
            <span className="text-xs font-medium text-[var(--text-2)]">{dict.sites.consentMode}</span>
            <AppSelect
              value={consentMode}
              onValueChange={(v) => setConsentMode(v as 'consent_required' | 'anonymous_pv')}
              options={[
                { value: 'consent_required', label: dict.common.consentRequired },
                { value: 'anonymous_pv', label: dict.common.anonymousPv },
              ]}
            />
          </div>
          <label className="block space-y-1">
            <span className="text-xs font-medium text-[var(--text-2)]">{dict.sites.timezone}</span>
            <input className="pa-input font-mono text-xs" value={timezone} onChange={(e) => setTimezone(e.target.value)} />
          </label>
        </div>

        <label className="block space-y-1">
          <span className="text-xs font-medium text-[var(--text-2)]">{dict.sites.domainAllowlist}</span>
          <textarea
            rows={2}
            className="pa-textarea font-mono text-xs"
            value={domainsText}
            onChange={(e) => setDomainsText(e.target.value)}
          />
        </label>

        <label className="block space-y-1">
          <span className="text-xs font-medium text-[var(--text-2)]">{dict.sites.pathRules}</span>
          <textarea
            rows={3}
            className="pa-textarea font-mono text-xs"
            value={rulesText}
            onChange={(e) => setRulesText(e.target.value)}
          />
        </label>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <label className="block space-y-1">
            <span className="text-xs font-medium text-[var(--text-2)]">{dict.sites.utmAllowlist}</span>
            <input className="pa-input font-mono text-xs" value={utmsText} onChange={(e) => setUtmsText(e.target.value)} />
          </label>
          <label className="block space-y-1">
            <span className="text-xs font-medium text-[var(--text-2)]">{dict.sites.propAllowlist}</span>
            <input className="pa-input font-mono text-xs" value={propsText} onChange={(e) => setPropsText(e.target.value)} />
          </label>
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <label className="block space-y-1">
            <span className="text-xs font-medium text-[var(--text-2)]">{dict.sites.internalTokens}</span>
            <input className="pa-input font-mono text-xs" value={internalText} onChange={(e) => setInternalText(e.target.value)} />
          </label>
          <label className="block space-y-1">
            <span className="text-xs font-medium text-[var(--text-2)]">{dict.sites.dailyQuota}</span>
            <input
              type="number"
              className="pa-input tabular-nums"
              value={dailyQuota}
              onChange={(e) => setDailyQuota(e.target.value)}
            />
          </label>
        </div>

        <label className="flex items-start gap-2.5 cursor-pointer text-xs text-[var(--text)]">
          <span className="flex h-5 items-center">
            <input
              type="checkbox"
              checked={botFilter}
              onChange={(e) => setBotFilter(e.target.checked)}
              className="h-4 w-4 accent-[var(--brand)]"
            />
          </span>
          <span className="leading-5">{dict.sites.botFilter}</span>
        </label>

        {/* Host organization pickers */}
        <div className="space-y-2.5 border-t border-[var(--separator)] pt-4">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-semibold text-[var(--text)]">{dict.sites.membersTitle}</span>
            {isInHost() && (
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={pickAnalysts}
                  className="inline-flex h-7 items-center gap-1 rounded-lg bg-[var(--fill)] px-2.5 text-xs font-medium text-[var(--text-2)] pa-hover-fill"
                >
                  <UserPlus className="h-3.5 w-3.5" />
                  {dict.sites.pickAnalysts}
                </button>
                <button
                  type="button"
                  onClick={pickGroup}
                  className="inline-flex h-7 items-center gap-1 rounded-lg bg-[var(--fill)] px-2.5 text-xs font-medium text-[var(--text-2)] pa-hover-fill"
                >
                  <Users className="h-3.5 w-3.5" />
                  {notifyDialogId > 0 ? `Group #${notifyDialogId}` : dict.sites.pickNotifyGroup}
                </button>
              </div>
            )}
          </div>
          {members.length > 0 && (
            <div className="space-y-1.5">
              {members.map((m, i) => (
                <div key={m.userId} className="flex items-center justify-between gap-2 rounded-lg bg-[var(--block-2)] px-3 py-1.5 text-xs">
                  <span className="truncate font-medium text-[var(--text)]">{m.userName}</span>
                  <div className="flex items-center gap-2">
                    <AppSelect
                      className="w-28"
                      value={m.role}
                      onValueChange={(role) =>
                        setMembers((prev) =>
                          prev.map((x, idx) =>
                            idx === i ? { ...x, role: role as SiteMember['role'] } : x,
                          ),
                        )
                      }
                      options={[
                        { value: 'admin', label: 'Admin' },
                        { value: 'analyst', label: 'Analyst' },
                        { value: 'operator', label: 'Operator' },
                      ]}
                    />
                    <button
                      type="button"
                      onClick={() => setMembers((prev) => prev.filter((_, idx) => idx !== i))}
                      className="inline-flex h-7 w-7 items-center justify-center rounded-md text-[var(--text-3)] hover:text-[var(--danger-text)]"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Right to Erasure section (existing sites only) */}
        {snap && (
          <div className="space-y-2.5 border-t border-[var(--separator)] pt-4">
            <h3 className="text-xs font-semibold text-[var(--danger-text)]">{dict.sites.erasureTitle}</h3>
            <p className="text-xs text-[var(--text-3)]">{dict.sites.erasureDesc}</p>
            <div className="flex items-center gap-2">
              <input
                className="pa-input font-mono text-xs"
                placeholder="v_... or raw anonymous token"
                value={eraseInput}
                onChange={(e) => setEraseInput(e.target.value)}
              />
              <button
                type="button"
                disabled={erasing || !eraseInput.trim()}
                onClick={runErasure}
                className="inline-flex h-8 pointer-coarse:h-10 shrink-0 items-center gap-1.5 rounded-lg bg-[var(--danger)] px-3 text-xs font-medium text-white disabled:opacity-50"
              >
                {dict.sites.erasureAction}
              </button>
            </div>
            {erasureJobs.length > 0 && (
              <div className="space-y-1 text-[11px] text-[var(--text-3)]">
                {erasureJobs.slice(0, 3).map((j) => (
                  <div key={j.id} className="flex items-center justify-between rounded-lg bg-[var(--block-2)] px-2.5 py-1">
                    <code className="text-[var(--text-2)]">{j.visitorIdHash}</code>
                    <span className="tabular-nums">
                      -{j.deletedEvents} ev / -{j.deletedSessions} sess
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
      </div>
    </Drawer>
  )
}
