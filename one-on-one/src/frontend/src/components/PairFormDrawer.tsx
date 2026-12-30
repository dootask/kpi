import { useEffect, useState } from 'react'
import { ArrowLeft, Calendar, Clock, ShieldCheck, X } from 'lucide-react'
import { AppSelect } from '@/components/AppSelect'
import { UserPicker } from '@/components/UserPicker'
import { createPairApi, updatePairApi } from '@/lib/api'
import { useBackLayer } from '@/lib/back-intercept'
import { showToast } from '@/lib/dootask'
import { holdDrawerCapsule } from '@/lib/host-layout'
import { useLocale } from '@/lib/i18n'
import {
  useAnimatedPresence,
  useFrozenSnapshot,
} from '@/lib/use-animated-presence'
import type {
  AgendaTemplate,
  PairCadence,
  PairRole,
  PairSummary,
} from '@/lib/types'

export function PairFormDrawer({
  open,
  editing,
  templates,
  onClose,
  onSaved,
}: {
  open: boolean
  editing: PairSummary | null
  templates: Array<AgendaTemplate>
  onClose: () => void
  onSaved: (pair: PairSummary) => void
}) {
  const { locale, t } = useLocale()
  const { rendered, state } = useAnimatedPresence(open, 200)
  const displayEditing = useFrozenSnapshot(editing, open)

  const [partnerId, setPartnerId] = useState(0)
  const [partnerName, setPartnerName] = useState('')
  const [myRole, setMyRole] = useState<PairRole>('manager')
  const [cadence, setCadence] = useState<PairCadence>('weekly')
  const [preferredWeekday, setPreferredWeekday] = useState('3')
  const [preferredTime, setPreferredTime] = useState('15:00')
  const [defaultTemplateId, setDefaultTemplateId] = useState('tpl_weekly_sync')
  const [nextSessionDate, setNextSessionDate] = useState('')
  const [notes, setNotes] = useState('')
  const [saving, setSaving] = useState(false)

  useBackLayer(open, onClose)

  useEffect(() => {
    if (!open) return
    return holdDrawerCapsule()
  }, [open])

  useEffect(() => {
    if (!open) return
    if (editing) {
      setPartnerId(editing.partnerId)
      setPartnerName(editing.partnerName)
      setMyRole(editing.myRole)
      setCadence(editing.cadence)
      setPreferredWeekday(String(editing.preferredWeekday || 3))
      setPreferredTime(editing.preferredTime || '15:00')
      setDefaultTemplateId(editing.defaultTemplateId || 'tpl_weekly_sync')
      setNextSessionDate(editing.nextSessionDate || '')
      setNotes(editing.notes || '')
    } else {
      setPartnerId(0)
      setPartnerName('')
      setMyRole('manager')
      setCadence('weekly')
      setPreferredWeekday('3')
      setPreferredTime('15:00')
      setDefaultTemplateId(templates[0]?.id || 'tpl_weekly_sync')
      setNextSessionDate('')
      setNotes('')
    }
  }, [open, editing, templates])

  if (!rendered) return null

  const templateOptions = [
    { value: '', label: locale === 'zh' ? '不预设模板' : 'No default template' },
    ...templates.map((tpl) => ({
      value: tpl.id,
      label:
        locale === 'en' && tpl.nameEn
          ? tpl.nameEn
          : tpl.name,
    })),
  ]

  async function handleSave() {
    if (!editing && partnerId <= 0) {
      await showToast(
        'warning',
        locale === 'zh' ? '请选择谈话对象' : 'Please select a partner',
      )
      return
    }
    setSaving(true)
    try {
      if (editing) {
        const res = await updatePairApi(editing.id, {
          cadence,
          preferredWeekday: Number(preferredWeekday) || 3,
          preferredTime,
          defaultTemplateId,
          nextSessionDate,
          notes,
        })
        await showToast(
          'success',
          locale === 'zh' ? '谈话配对设置已更新' : 'Pair settings updated',
        )
        onSaved(res.pair)
      } else {
        const res = await createPairApi({
          partnerId,
          partnerName,
          myRole,
          cadence,
          preferredWeekday: Number(preferredWeekday) || 3,
          preferredTime,
          defaultTemplateId,
          nextSessionDate,
          notes,
        })
        await showToast(
          'success',
          locale === 'zh' ? '一对一谈话空间已创建' : '1-on-1 pair created',
        )
        onSaved(res.pair)
      }
      onClose()
    } catch (err) {
      await showToast('error', (err as Error).message)
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex justify-end">
      <div
        data-state={state}
        onClick={onClose}
        className="ooo-backdrop fixed inset-0 bg-[var(--mask)]"
      />
      <aside
        role="dialog"
        aria-modal="true"
        data-state={state}
        className="ooo-drawer-panel relative z-10 flex h-full w-full max-w-[520px] flex-col bg-[var(--block)]"
        style={{ boxShadow: 'var(--drawer-shadow)' }}
      >
        <div className="ooo-drawer-header" data-slot="drawer-header">
          <button
            type="button"
            onClick={onClose}
            aria-label={t('common.close')}
            className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-[var(--text-2)] transition-colors ooo-hover-fill hover:text-[var(--text)]"
          >
            <ArrowLeft className="size-4 md:hidden" />
            <X className="hidden size-4 md:block" />
          </button>
          <div className="min-w-0 flex-1">
            <h2 className="truncate text-[15px] font-semibold leading-tight text-[var(--text)]">
              {displayEditing
                ? locale === 'zh'
                  ? '编辑 1-on-1 配对设置'
                  : 'Edit 1-on-1 Pair Settings'
                : locale === 'zh'
                  ? '新建 1-on-1 谈话配对'
                  : 'New 1-on-1 Pair'}
            </h2>
            <p className="mt-0.5 truncate text-xs text-[var(--text-3)]">
              {displayEditing
                ? `${displayEditing.partnerName} · ${t(`role.${displayEditing.myRole}`)}`
                : locale === 'zh'
                  ? '仅配对双方可见的私密一对一空间'
                  : 'Private workspace visible only to both participants'}
            </p>
          </div>
        </div>

        <div className="min-h-0 flex-1 space-y-4 overflow-y-auto overscroll-contain px-4 py-4 md:px-5">
          {/* Privacy assurance notice */}
          <div className="flex items-start gap-2.5 rounded-xl bg-[var(--private-soft)] px-3.5 py-2.5 text-xs text-[var(--private-text)]">
            <ShieldCheck className="mt-0.5 size-4 shrink-0" />
            <span>
              {locale === 'zh'
                ? '严格隐私隔离：创建后仅您与谈话对象可访问，其他成员及系统管理员均无权限查看。'
                : 'Strict privacy isolation: accessible exclusively to you and your partner; third parties and system administrators cannot view it.'}
            </span>
          </div>

          {!displayEditing && (
            <>
              <div className="space-y-1.5">
                <label className="block text-xs font-medium text-[var(--text-2)]">
                  {locale === 'zh' ? '谈话对象 *' : 'Partner *'}
                </label>
                <UserPicker
                  userid={partnerId}
                  name={partnerName}
                  placeholder={
                    locale === 'zh'
                      ? '从组织架构选择成员'
                      : 'Select organization member'
                  }
                  onChange={(next) => {
                    setPartnerId(next.userid)
                    setPartnerName(next.name)
                  }}
                />
              </div>

              <div className="space-y-1.5">
                <label className="block text-xs font-medium text-[var(--text-2)]">
                  {locale === 'zh' ? '我的角色 *' : 'My Role *'}
                </label>
                <div className="grid grid-cols-2 gap-2">
                  {(['manager', 'member'] as const).map((r) => {
                    const active = myRole === r
                    return (
                      <button
                        key={r}
                        type="button"
                        onClick={() => setMyRole(r)}
                        className={`flex h-10 md:h-9 items-center justify-center rounded-xl text-xs font-medium transition-colors ${
                          active
                            ? 'bg-[var(--primary-soft)] text-[var(--primary-text)] ring-1 ring-inset ring-[var(--brand)]'
                            : 'bg-[var(--fill)] text-[var(--text-2)] ooo-hover-fill'
                        }`}
                      >
                        {t(`role.${r}`)}
                      </button>
                    )
                  })}
                </div>
              </div>
            </>
          )}

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="min-w-0 space-y-1.5">
              <label className="block text-xs font-medium text-[var(--text-2)]">
                {locale === 'zh' ? '沟通周期' : 'Cadence'}
              </label>
              <AppSelect
                value={cadence}
                onValueChange={(v) => setCadence(v as PairCadence)}
                options={[
                  { value: 'weekly', label: t('cadence.weekly') },
                  { value: 'biweekly', label: t('cadence.biweekly') },
                  { value: 'monthly', label: t('cadence.monthly') },
                ]}
              />
            </div>

            <div className="min-w-0 space-y-1.5">
              <label className="block text-xs font-medium text-[var(--text-2)]">
                {locale === 'zh' ? '建议谈话日' : 'Preferred Day'}
              </label>
              <AppSelect
                value={preferredWeekday}
                onValueChange={setPreferredWeekday}
                options={[1, 2, 3, 4, 5, 6, 7].map((d) => ({
                  value: String(d),
                  label: t(`weekday.${d}`),
                }))}
              />
            </div>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="min-w-0 space-y-1.5">
              <label className="block text-xs font-medium text-[var(--text-2)]">
                {locale === 'zh' ? '建议时间' : 'Preferred Time'}
              </label>
              <div className="relative min-w-0">
                <Clock className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-[var(--text-3)]" />
                <input
                  type="time"
                  value={preferredTime}
                  onChange={(e) => setPreferredTime(e.target.value)}
                  className="ooo-input with-icon"
                />
              </div>
            </div>

            <div className="min-w-0 space-y-1.5">
              <label className="block text-xs font-medium text-[var(--text-2)]">
                {locale === 'zh' ? '下次谈话日期' : 'Next Session Date'}
              </label>
              <div className="relative min-w-0">
                <Calendar className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-[var(--text-3)]" />
                <input
                  type="date"
                  value={nextSessionDate}
                  onChange={(e) => setNextSessionDate(e.target.value)}
                  className="ooo-input with-icon"
                />
              </div>
            </div>
          </div>

          <div className="space-y-1.5">
            <label className="block text-xs font-medium text-[var(--text-2)]">
              {locale === 'zh' ? '默认议程模板' : 'Default Agenda Template'}
            </label>
            <AppSelect
              value={defaultTemplateId}
              onValueChange={setDefaultTemplateId}
              options={templateOptions}
            />
          </div>

          <div className="space-y-1.5">
            <label className="block text-xs font-medium text-[var(--text-2)]">
              {locale === 'zh' ? '谈话目标与备注' : 'Focus & Notes'}{' '}
              <span className="font-normal text-[var(--text-3)]">
                ({t('common.optional')})
              </span>
            </label>
            <textarea
              rows={3}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder={
                locale === 'zh'
                  ? '例如：聚焦季度目标拆解、跨团队资源支持与个人成长规划...'
                  : 'e.g. Focus on quarterly execution, cross-team blockers, and career growth...'
              }
              className="ooo-textarea"
            />
          </div>
        </div>

        <div className="flex shrink-0 items-center justify-end gap-2.5 border-t border-[var(--separator)] px-4 pt-3 pb-[calc(20px+var(--safe-area-bottom,0px))] md:px-5">
          <button
            type="button"
            onClick={onClose}
            className="inline-flex h-10 md:h-8 pointer-coarse:h-10 items-center justify-center rounded-lg bg-[var(--fill-button)] px-4 text-xs font-medium text-[var(--text)] transition-colors hover:bg-[var(--fill-button-hover)]"
          >
            {t('common.cancel')}
          </button>
          <button
            type="button"
            disabled={saving}
            onClick={() => void handleSave()}
            className="inline-flex h-10 md:h-8 pointer-coarse:h-10 items-center justify-center rounded-lg bg-[var(--brand)] px-4 text-xs font-medium text-white transition-colors ooo-hover-primary disabled:opacity-50"
          >
            {saving
              ? t('common.saving')
              : displayEditing
                ? t('common.save')
                : t('common.create')}
          </button>
        </div>
      </aside>
    </div>
  )
}
