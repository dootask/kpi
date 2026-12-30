import { useEffect, useState } from 'react'
import { ArrowLeft, Calendar, RefreshCw, X } from 'lucide-react'
import { AppSelect } from '@/components/AppSelect'
import { createSessionApi } from '@/lib/api'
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
  PairSummary,
  SessionRecord,
  SessionStatus,
} from '@/lib/types'

function todayIsoDate(): string {
  const now = new Date()
  const y = now.getFullYear()
  const m = String(now.getMonth() + 1).padStart(2, '0')
  const d = String(now.getDate()).padStart(2, '0')
  return `${y}-${m}-${d}`
}

export function SessionFormDrawer({
  open,
  pair,
  templates,
  pendingRolloverCount,
  onClose,
  onCreated,
}: {
  open: boolean
  pair: PairSummary | null
  templates: Array<AgendaTemplate>
  pendingRolloverCount: number
  onClose: () => void
  onCreated: (session: SessionRecord, rolledCount: number) => void
}) {
  const { locale, t } = useLocale()
  const { rendered, state } = useAnimatedPresence(open, 200)
  const displayPair = useFrozenSnapshot(pair, open)

  const [sessionDate, setSessionDate] = useState(todayIsoDate())
  const [title, setTitle] = useState('')
  const [templateId, setTemplateId] = useState('')
  const [status, setStatus] = useState<SessionStatus>('in_progress')
  const [saving, setSaving] = useState(false)

  useBackLayer(open, onClose)

  useEffect(() => {
    if (!open) return
    return holdDrawerCapsule()
  }, [open])

  useEffect(() => {
    if (!open || !pair) return
    const today = todayIsoDate()
    setSessionDate(today)
    setTitle(
      locale === 'zh'
        ? `${today} 一对一谈话`
        : `1-on-1 Session (${today})`,
    )
    setTemplateId(pair.defaultTemplateId || 'tpl_weekly_sync')
    setStatus('in_progress')
  }, [open, pair, locale])

  if (!rendered) return null

  const selectedTemplate = templates.find((item) => item.id === templateId)
  const templateOptions = [
    { value: '', label: locale === 'zh' ? '空白场次（不套用模板）' : 'Blank session (no template)' },
    ...templates.map((tpl) => ({
      value: tpl.id,
      label: locale === 'en' && tpl.nameEn ? tpl.nameEn : tpl.name,
    })),
  ]

  async function handleCreate() {
    if (!pair) return
    setSaving(true)
    try {
      const res = await createSessionApi(pair.id, {
        sessionDate: sessionDate || todayIsoDate(),
        title:
          title.trim() ||
          (locale === 'zh'
            ? `${sessionDate || todayIsoDate()} 一对一谈话`
            : `1-on-1 (${sessionDate || todayIsoDate()})`),
        templateId,
        status,
      })
      const rolledTip =
        res.rolledCount > 0
          ? locale === 'zh'
            ? `，已自动滚入 ${res.rolledCount} 项未完成行动项`
            : `, auto-rolled ${res.rolledCount} open action item(s)`
          : ''
      await showToast(
        'success',
        `${locale === 'zh' ? '新场次已创建' : 'Session created'}${rolledTip}`,
      )
      onCreated(res.session, res.rolledCount)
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
        className="ooo-drawer-panel relative z-10 flex h-full w-full max-w-[500px] flex-col bg-[var(--block)]"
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
              {locale === 'zh' ? '发起新一场 1-on-1 谈话' : 'Start New 1-on-1 Session'}
            </h2>
            <p className="mt-0.5 truncate text-xs text-[var(--text-3)]">
              {displayPair ? displayPair.partnerName : ''}
            </p>
          </div>
        </div>

        <div className="min-h-0 flex-1 space-y-4 overflow-y-auto overscroll-contain px-4 py-4 md:px-5">
          {pendingRolloverCount > 0 && (
            <div className="flex items-start gap-2.5 rounded-xl bg-[var(--warning-soft)] px-3.5 py-2.5 text-xs text-[var(--warning-text)]">
              <RefreshCw className="mt-0.5 size-4 shrink-0" />
              <span>
                {locale === 'zh'
                  ? `上一场谈话有 ${pendingRolloverCount} 条未完成的行动项，创建新场次时将自动滚入并标注来源日期。`
                  : `${pendingRolloverCount} open action item(s) from the previous session will automatically roll over into this session.`}
              </span>
            </div>
          )}

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="min-w-0 space-y-1.5">
              <label className="block text-xs font-medium text-[var(--text-2)]">
                {locale === 'zh' ? '谈话日期 *' : 'Session Date *'}
              </label>
              <div className="relative min-w-0">
                <Calendar className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-[var(--text-3)]" />
                <input
                  type="date"
                  value={sessionDate}
                  onChange={(e) => setSessionDate(e.target.value)}
                  className="ooo-input with-icon"
                />
              </div>
            </div>

            <div className="min-w-0 space-y-1.5">
              <label className="block text-xs font-medium text-[var(--text-2)]">
                {locale === 'zh' ? '初始状态' : 'Initial Status'}
              </label>
              <AppSelect
                value={status}
                onValueChange={(v) => setStatus(v as SessionStatus)}
                options={[
                  { value: 'in_progress', label: t('session.status.in_progress') },
                  { value: 'scheduled', label: t('session.status.scheduled') },
                ]}
              />
            </div>
          </div>

          <div className="space-y-1.5">
            <label className="block text-xs font-medium text-[var(--text-2)]">
              {locale === 'zh' ? '谈话主题' : 'Session Title'}
            </label>
            <input
              type="text"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder={
                locale === 'zh'
                  ? '例如：本周一对一例会 / Q4 阶段复盘'
                  : 'e.g. Weekly Sync / Q4 Career Check-in'
              }
              className="ooo-input"
            />
          </div>

          <div className="space-y-1.5">
            <label className="block text-xs font-medium text-[var(--text-2)]">
              {locale === 'zh' ? '套用议程模板' : 'Agenda Template'}
            </label>
            <AppSelect
              value={templateId}
              onValueChange={setTemplateId}
              options={templateOptions}
            />
          </div>

          {selectedTemplate && selectedTemplate.items.length > 0 && (
            <div className="space-y-2 rounded-xl bg-[var(--block-2)] p-3.5">
              <div className="text-xs font-medium text-[var(--text-2)]">
                {locale === 'zh'
                  ? `将自动导入 ${selectedTemplate.items.length} 条预设议题：`
                  : `Will pre-populate ${selectedTemplate.items.length} agenda topics:`}
              </div>
              <ul className="space-y-1.5 text-xs text-[var(--text-2)]">
                {selectedTemplate.items.map((item, idx) => (
                  <li key={idx} className="flex items-start gap-2">
                    <span className="mt-1 size-1.5 shrink-0 rounded-full bg-[var(--brand)]" />
                    <span>{item}</span>
                  </li>
                ))}
              </ul>
            </div>
          )}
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
            onClick={() => void handleCreate()}
            className="inline-flex h-10 md:h-8 pointer-coarse:h-10 items-center justify-center rounded-lg bg-[var(--brand)] px-4 text-xs font-medium text-white transition-colors ooo-hover-primary disabled:opacity-50"
          >
            {saving ? t('common.saving') : t('cta.newSession')}
          </button>
        </div>
      </aside>
    </div>
  )
}
