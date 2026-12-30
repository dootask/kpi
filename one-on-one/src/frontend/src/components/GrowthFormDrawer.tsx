import { useEffect, useState } from 'react'
import { ArrowLeft, Calendar, X } from 'lucide-react'
import { AppSelect } from '@/components/AppSelect'
import { createGrowthRecordApi, updateGrowthRecordApi } from '@/lib/api'
import { useBackLayer } from '@/lib/back-intercept'
import { showToast } from '@/lib/dootask'
import { holdDrawerCapsule } from '@/lib/host-layout'
import { useLocale } from '@/lib/i18n'
import {
  useAnimatedPresence,
  useFrozenSnapshot,
} from '@/lib/use-animated-presence'
import type { GrowthCategory, GrowthRecord } from '@/lib/types'

function todayIsoDate(): string {
  const now = new Date()
  const y = now.getFullYear()
  const m = String(now.getMonth() + 1).padStart(2, '0')
  const d = String(now.getDate()).padStart(2, '0')
  return `${y}-${m}-${d}`
}

export function GrowthFormDrawer({
  open,
  pairId,
  editing,
  onClose,
  onSaved,
}: {
  open: boolean
  pairId: string
  editing: GrowthRecord | null
  onClose: () => void
  onSaved: () => void
}) {
  const { locale, t } = useLocale()
  const { rendered, state } = useAnimatedPresence(open, 200)
  const displayEditing = useFrozenSnapshot(editing, open)

  const [category, setCategory] = useState<GrowthCategory>('milestone')
  const [recordDate, setRecordDate] = useState(todayIsoDate())
  const [title, setTitle] = useState('')
  const [description, setDescription] = useState('')
  const [saving, setSaving] = useState(false)

  useBackLayer(open, onClose)

  useEffect(() => {
    if (!open) return
    return holdDrawerCapsule()
  }, [open])

  useEffect(() => {
    if (!open) return
    if (editing) {
      setCategory(editing.category)
      setRecordDate(editing.recordDate)
      setTitle(editing.title)
      setDescription(editing.description)
    } else {
      setCategory('milestone')
      setRecordDate(todayIsoDate())
      setTitle('')
      setDescription('')
    }
  }, [open, editing])

  if (!rendered) return null

  async function handleSave() {
    if (!title.trim()) {
      await showToast(
        'warning',
        locale === 'zh' ? '请填写成长记录标题' : 'Please enter a title',
      )
      return
    }
    setSaving(true)
    try {
      if (editing) {
        await updateGrowthRecordApi(editing.id, {
          category,
          recordDate,
          title: title.trim(),
          description: description.trim(),
        })
        await showToast(
          'success',
          locale === 'zh' ? '成长记录已更新' : 'Growth record updated',
        )
      } else {
        await createGrowthRecordApi(pairId, {
          category,
          recordDate,
          title: title.trim(),
          description: description.trim(),
        })
        await showToast(
          'success',
          locale === 'zh' ? '成长记录已添加' : 'Growth record added',
        )
      }
      onSaved()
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
              {displayEditing
                ? locale === 'zh'
                  ? '编辑成长记录'
                  : 'Edit Growth Record'
                : t('cta.newGrowth')}
            </h2>
          </div>
        </div>

        <div className="min-h-0 flex-1 space-y-4 overflow-y-auto overscroll-contain px-4 py-4 md:px-5">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="min-w-0 space-y-1.5">
              <label className="block text-xs font-medium text-[var(--text-2)]">
                {locale === 'zh' ? '记录分类 *' : 'Category *'}
              </label>
              <AppSelect
                value={category}
                onValueChange={(v) => setCategory(v as GrowthCategory)}
                options={[
                  { value: 'milestone', label: t('growth.milestone') },
                  { value: 'recognition', label: t('growth.recognition') },
                  { value: 'skill', label: t('growth.skill') },
                  { value: 'career', label: t('growth.career') },
                  { value: 'review', label: t('growth.review') },
                ]}
              />
            </div>

            <div className="min-w-0 space-y-1.5">
              <label className="block text-xs font-medium text-[var(--text-2)]">
                {locale === 'zh' ? '记录日期 *' : 'Date *'}
              </label>
              <div className="relative min-w-0">
                <Calendar className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-[var(--text-3)]" />
                <input
                  type="date"
                  value={recordDate}
                  onChange={(e) => setRecordDate(e.target.value)}
                  className="ooo-input with-icon"
                />
              </div>
            </div>
          </div>

          <div className="space-y-1.5">
            <label className="block text-xs font-medium text-[var(--text-2)]">
              {locale === 'zh' ? '标题 *' : 'Title *'}
            </label>
            <input
              type="text"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder={
                locale === 'zh'
                  ? '例如：主导完成核心服务迁移并零事故上线'
                  : 'e.g. Led core service migration with zero downtime'
              }
              className="ooo-input"
            />
          </div>

          <div className="space-y-1.5">
            <label className="block text-xs font-medium text-[var(--text-2)]">
              {locale === 'zh' ? '具体事迹与成长说明' : 'Details & Reflection'}
            </label>
            <textarea
              rows={5}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder={
                locale === 'zh'
                  ? '记录具体背景、可量化成果、展现的优势或下一步成长计划...'
                  : 'Capture context, measurable outcomes, strengths demonstrated, or next growth steps...'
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
            {saving ? t('common.saving') : t('common.save')}
          </button>
        </div>
      </aside>
    </div>
  )
}
