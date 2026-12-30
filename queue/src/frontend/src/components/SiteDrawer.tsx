import { useEffect, useState } from 'react'
import { Users } from 'lucide-react'
import { Drawer } from '@/components/Drawer'
import { AppSelect } from '@/components/AppSelect'
import { api } from '@/lib/api'
import { pickGroupSafe, showToast } from '@/lib/dootask'
import { useI18n } from '@/lib/i18n'
import { useFrozenSnapshot } from '@/lib/use-animated-presence'
import type { Department, Site } from '@/lib/types'

const TIMEZONES = [
  'Asia/Shanghai',
  'Asia/Hong_Kong',
  'Asia/Tokyo',
  'Asia/Singapore',
  'UTC',
  'Europe/London',
  'America/New_York',
  'America/Los_Angeles',
]

export function SiteDrawer({
  open,
  onOpenChange,
  site,
  departments,
  onSaved,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  site: Site | null
  departments: Department[]
  onSaved: (saved: Site) => void
}) {
  const { t } = useI18n()
  const snap = useFrozenSnapshot(site, open)
  const isEdit = Boolean(snap)

  const [code, setCode] = useState('')
  const [name, setName] = useState('')
  const [deptId, setDeptId] = useState('0')
  const [timezone, setTimezone] = useState('Asia/Shanghai')
  const [openTime, setOpenTime] = useState('09:00')
  const [closeTime, setCloseTime] = useState('18:00')
  const [lunchStart, setLunchStart] = useState('12:00')
  const [lunchEnd, setLunchEnd] = useState('13:30')
  const [allowRemote, setAllowRemote] = useState(false)
  const [ratioNormal, setRatioNormal] = useState('3')
  const [longWaitBoost, setLongWaitBoost] = useState('30')
  const [missedGrace, setMissedGrace] = useState('15')
  const [maxWaiting, setMaxWaiting] = useState('200')
  const [dynPassEnabled, setDynPassEnabled] = useState(false)
  const [dynPass, setDynPass] = useState('')
  const [groupId, setGroupId] = useState(0)
  const [groupName, setGroupName] = useState('')
  const [isTemplate, setIsTemplate] = useState(false)
  const [submitting, setSubmitting] = useState(false)

  useEffect(() => {
    if (!open) return
    if (site) {
      setCode(site.code)
      setName(site.name)
      setDeptId(String(site.department_id || 0))
      setTimezone(site.timezone || 'Asia/Shanghai')
      setOpenTime(site.open_time || '09:00')
      setCloseTime(site.close_time || '18:00')
      setLunchStart(site.lunch_start || '')
      setLunchEnd(site.lunch_end || '')
      setAllowRemote(site.allow_remote_take)
      setRatioNormal(String(site.priority_ratio_normal || 3))
      setLongWaitBoost(String(site.long_wait_boost_min || 30))
      setMissedGrace(String(site.missed_grace_min || 15))
      setMaxWaiting(String(site.max_waiting_total || 200))
      setDynPassEnabled(site.dynamic_passcode_enabled)
      setDynPass(site.dynamic_passcode || '')
      setGroupId(site.support_group_id || 0)
      setGroupName(site.support_group_name || '')
      setIsTemplate(site.is_template)
    } else {
      setCode('')
      setName('')
      setDeptId('0')
      setTimezone('Asia/Shanghai')
      setOpenTime('09:00')
      setCloseTime('18:00')
      setLunchStart('12:00')
      setLunchEnd('13:30')
      setAllowRemote(false)
      setRatioNormal('3')
      setLongWaitBoost('30')
      setMissedGrace('15')
      setMaxWaiting('200')
      setDynPassEnabled(false)
      setDynPass('')
      setGroupId(0)
      setGroupName('')
      setIsTemplate(false)
    }
  }, [open, site?.id])

  const handlePickGroup = async () => {
    const res = await pickGroupSafe({
      selected: groupId > 0 ? [groupId] : [],
      title: t('pickSupportGroup'),
    })
    if (res.status === 'picked') {
      setGroupId(res.group?.id ?? 0)
      setGroupName(res.group?.name ?? '')
    }
  }

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!name.trim() || submitting) return
    setSubmitting(true)
    const deptNum = Number(deptId) || 0
    const deptName = departments.find((d) => d.id === deptNum)?.name ?? ''
    const payload = {
      code: code.trim(),
      name: name.trim(),
      department_id: deptNum,
      department_name: deptName,
      timezone,
      open_time: openTime,
      close_time: closeTime,
      lunch_start: lunchStart,
      lunch_end: lunchEnd,
      allow_remote_take: allowRemote,
      priority_ratio_normal: Math.max(1, Number(ratioNormal) || 3),
      priority_ratio_vip: 1,
      long_wait_boost_min: Math.max(5, Number(longWaitBoost) || 30),
      missed_grace_min: Math.max(1, Number(missedGrace) || 15),
      max_waiting_total: Math.max(10, Number(maxWaiting) || 200),
      dynamic_passcode_enabled: dynPassEnabled,
      dynamic_passcode: dynPass.trim(),
      support_group_id: groupId,
      support_group_name: groupName,
      is_template: isTemplate,
    }
    try {
      const res = site
        ? await api.updateSite(site.id, payload)
        : await api.createSite(payload)
      void showToast('success', t('siteSaved'))
      onSaved(res.site)
      onOpenChange(false)
    } catch (err) {
      void showToast('error', err instanceof Error ? err.message : String(err))
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <Drawer
      open={open}
      onOpenChange={onOpenChange}
      title={isEdit ? t('siteDrawerEdit') : t('siteDrawerNew')}
      description={snap?.name}
      sizeClassName="md:max-w-[580px]"
      footer={
        <>
          <button
            type="button"
            onClick={() => onOpenChange(false)}
            className="h-10 md:h-8 pointer-coarse:h-10 rounded-[10px] md:rounded-lg bg-[var(--fill-button)] px-4 text-xs font-medium text-[var(--text)] qd-hover-fill"
          >
            {t('cancel')}
          </button>
          <button
            type="submit"
            form="site-rules-form"
            disabled={!name.trim() || submitting}
            className="h-10 md:h-8 pointer-coarse:h-10 rounded-[10px] md:rounded-lg bg-[var(--brand)] px-4 text-xs font-medium text-white qd-hover-primary disabled:opacity-50"
          >
            {submitting ? t('saving') : t('save')}
          </button>
        </>
      }
    >
      <form id="site-rules-form" onSubmit={handleSubmit} className="space-y-4">
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div className="space-y-1.5">
            <label className="block text-xs font-medium text-[var(--text-2)]">
              {t('siteName')} *
            </label>
            <input
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              className="qd-input"
              required
            />
          </div>
          <div className="space-y-1.5">
            <label className="block text-xs font-medium text-[var(--text-2)]">
              {t('siteCode')}
            </label>
            <input
              type="text"
              value={code}
              onChange={(e) => setCode(e.target.value)}
              disabled={isEdit}
              placeholder="HALL-01"
              className="qd-input disabled:opacity-60"
            />
          </div>
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div className="space-y-1.5">
            <label className="block text-xs font-medium text-[var(--text-2)]">
              {t('siteDept')}
            </label>
            <AppSelect
              value={deptId}
              onValueChange={setDeptId}
              options={[
                { value: '0', label: t('all') },
                ...departments.map((d) => ({
                  value: String(d.id),
                  label: d.name,
                })),
              ]}
            />
          </div>
          <div className="space-y-1.5">
            <label className="block text-xs font-medium text-[var(--text-2)]">
              {t('siteTimezone')}
            </label>
            <AppSelect
              value={timezone}
              onValueChange={setTimezone}
              options={TIMEZONES.map((tz) => ({ value: tz, label: tz }))}
            />
          </div>
        </div>

        <div className="grid grid-cols-2 gap-3">
          <div className="min-w-0 space-y-1.5">
            <label className="block text-xs font-medium text-[var(--text-2)]">
              {t('siteHours')} (Start)
            </label>
            <input
              type="time"
              value={openTime}
              onChange={(e) => setOpenTime(e.target.value)}
              className="qd-input"
            />
          </div>
          <div className="min-w-0 space-y-1.5">
            <label className="block text-xs font-medium text-[var(--text-2)]">
              {t('siteHours')} (End)
            </label>
            <input
              type="time"
              value={closeTime}
              onChange={(e) => setCloseTime(e.target.value)}
              className="qd-input"
            />
          </div>
        </div>

        <div className="grid grid-cols-2 gap-3">
          <div className="min-w-0 space-y-1.5">
            <label className="block text-xs font-medium text-[var(--text-2)]">
              {t('siteLunch')} (Start)
            </label>
            <input
              type="time"
              value={lunchStart}
              onChange={(e) => setLunchStart(e.target.value)}
              className="qd-input"
            />
          </div>
          <div className="min-w-0 space-y-1.5">
            <label className="block text-xs font-medium text-[var(--text-2)]">
              {t('siteLunch')} (End)
            </label>
            <input
              type="time"
              value={lunchEnd}
              onChange={(e) => setLunchEnd(e.target.value)}
              className="qd-input"
            />
          </div>
        </div>

        <div className="grid grid-cols-2 gap-3">
          <div className="space-y-1.5">
            <label className="block text-xs font-medium text-[var(--text-2)]">
              {t('sitePriorityRatio')}
            </label>
            <input
              type="number"
              min={1}
              max={10}
              value={ratioNormal}
              onChange={(e) => setRatioNormal(e.target.value)}
              className="qd-input"
            />
          </div>
          <div className="space-y-1.5">
            <label className="block text-xs font-medium text-[var(--text-2)]">
              {t('siteLongWaitBoost')}
            </label>
            <input
              type="number"
              min={5}
              max={180}
              value={longWaitBoost}
              onChange={(e) => setLongWaitBoost(e.target.value)}
              className="qd-input"
            />
          </div>
        </div>

        <div className="grid grid-cols-2 gap-3">
          <div className="space-y-1.5">
            <label className="block text-xs font-medium text-[var(--text-2)]">
              {t('siteMissedGrace')}
            </label>
            <input
              type="number"
              min={1}
              max={120}
              value={missedGrace}
              onChange={(e) => setMissedGrace(e.target.value)}
              className="qd-input"
            />
          </div>
          <div className="space-y-1.5">
            <label className="block text-xs font-medium text-[var(--text-2)]">
              {t('siteMaxWaiting')}
            </label>
            <input
              type="number"
              min={10}
              max={2000}
              value={maxWaiting}
              onChange={(e) => setMaxWaiting(e.target.value)}
              className="qd-input"
            />
          </div>
        </div>

        <div className="space-y-1.5">
          <label className="block text-xs font-medium text-[var(--text-2)]">
            {t('siteSupportGroup')}
          </label>
          <button
            type="button"
            onClick={handlePickGroup}
            className="flex h-10 md:h-8 pointer-coarse:h-10 w-full items-center gap-2 rounded-[10px] md:rounded-lg bg-[var(--fill)] px-3 text-left text-[13px] text-[var(--text)] qd-hover-fill"
          >
            <Users className="size-4 shrink-0 text-[var(--text-3)]" />
            <span className="min-w-0 flex-1 truncate">
              {groupName || t('pickSupportGroup')}
            </span>
          </button>
        </div>

        <label className="flex cursor-pointer items-start gap-2.5 pt-1">
          <span className="flex h-5 items-center">
            <input
              type="checkbox"
              checked={allowRemote}
              onChange={(e) => setAllowRemote(e.target.checked)}
              className="size-4 accent-[var(--brand)]"
            />
          </span>
          <span className="text-xs leading-5 text-[var(--text)]">
            <span className="block font-medium">{t('siteAllowRemote')}</span>
            <span className="block text-[var(--text-3)]">
              {t('siteAllowRemoteHint')}
            </span>
          </span>
        </label>

        <label className="flex cursor-pointer items-start gap-2.5">
          <span className="flex h-5 items-center">
            <input
              type="checkbox"
              checked={dynPassEnabled}
              onChange={(e) => setDynPassEnabled(e.target.checked)}
              className="size-4 accent-[var(--brand)]"
            />
          </span>
          <span className="text-xs leading-5 font-medium text-[var(--text)]">
            {t('siteDynamicPasscode')}
          </span>
        </label>

        {dynPassEnabled && (
          <input
            type="text"
            value={dynPass}
            onChange={(e) => setDynPass(e.target.value)}
            placeholder={t('sitePasscodePlaceholder')}
            className="qd-input"
          />
        )}

        <label className="flex cursor-pointer items-start gap-2.5">
          <span className="flex h-5 items-center">
            <input
              type="checkbox"
              checked={isTemplate}
              onChange={(e) => setIsTemplate(e.target.checked)}
              className="size-4 accent-[var(--brand)]"
            />
          </span>
          <span className="text-xs leading-5 font-medium text-[var(--text)]">
            {t('siteTemplateToggle')}
          </span>
        </label>
      </form>
    </Drawer>
  )
}
