import { useEffect, useState } from 'react'
import { ArrowLeft, Plus, Trash2, X } from 'lucide-react'
import { createTemplateApi, updateTemplateApi } from '@/lib/api'
import { useBackLayer } from '@/lib/back-intercept'
import { showToast } from '@/lib/dootask'
import { holdDrawerCapsule } from '@/lib/host-layout'
import { useLocale } from '@/lib/i18n'
import {
  useAnimatedPresence,
  useFrozenSnapshot,
} from '@/lib/use-animated-presence'
import type { AgendaTemplate } from '@/lib/types'

export function TemplateFormDrawer({
  open,
  editing,
  onClose,
  onSaved,
}: {
  open: boolean
  editing: AgendaTemplate | null
  onClose: () => void
  onSaved: () => void
}) {
  const { locale, t } = useLocale()
  const { rendered, state } = useAnimatedPresence(open, 200)
  const displayEditing = useFrozenSnapshot(editing, open)

  const [name, setName] = useState('')
  const [description, setDescription] = useState('')
  const [items, setItems] = useState<Array<string>>(['', ''])
  const [saving, setSaving] = useState(false)

  useBackLayer(open, onClose)

  useEffect(() => {
    if (!open) return
    return holdDrawerCapsule()
  }, [open])

  useEffect(() => {
    if (!open) return
    if (editing) {
      setName(editing.name)
      setDescription(editing.description)
      setItems(editing.items.length > 0 ? [...editing.items] : [''])
    } else {
      setName('')
      setDescription('')
      setItems(['', ''])
    }
  }, [open, editing])

  if (!rendered) return null

  async function handleSave() {
    const cleanItems = items.map((s) => s.trim()).filter(Boolean)
    if (!name.trim()) {
      await showToast(
        'warning',
        locale === 'zh' ? '请填写模板名称' : 'Please enter template name',
      )
      return
    }
    if (cleanItems.length === 0) {
      await showToast(
        'warning',
        locale === 'zh'
          ? '请至少填写一条默认议题'
          : 'Please add at least one agenda topic',
      )
      return
    }
    setSaving(true)
    try {
      if (editing) {
        await updateTemplateApi(editing.id, {
          name: name.trim(),
          description: description.trim(),
          items: cleanItems,
        })
        await showToast(
          'success',
          locale === 'zh' ? '自定义模板已更新' : 'Template updated',
        )
      } else {
        await createTemplateApi({
          name: name.trim(),
          description: description.trim(),
          items: cleanItems,
        })
        await showToast(
          'success',
          locale === 'zh' ? '自定义模板已创建' : 'Template created',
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
                  ? '编辑个人议程模板'
                  : 'Edit Personal Template'
                : locale === 'zh'
                  ? '新建个人议程模板'
                  : 'New Personal Template'}
            </h2>
            <p className="mt-0.5 truncate text-xs text-[var(--text-3)]">
              {locale === 'zh'
                ? '仅您本人可见与使用的自定义谈话框架'
                : 'Personal template accessible only to you'}
            </p>
          </div>
        </div>

        <div className="min-h-0 flex-1 space-y-4 overflow-y-auto overscroll-contain px-4 py-4 md:px-5">
          <div className="space-y-1.5">
            <label className="block text-xs font-medium text-[var(--text-2)]">
              {locale === 'zh' ? '模板名称 *' : 'Template Name *'}
            </label>
            <input
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder={
                locale === 'zh'
                  ? '例如：季度晋升辅导清单'
                  : 'e.g. Quarterly Promotion Coaching'
              }
              className="ooo-input"
            />
          </div>

          <div className="space-y-1.5">
            <label className="block text-xs font-medium text-[var(--text-2)]">
              {locale === 'zh' ? '适用场景说明' : 'Description'}
            </label>
            <textarea
              rows={2}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder={
                locale === 'zh'
                  ? '简述该模板适合哪类谈话场景...'
                  : 'Briefly describe when to use this template...'
              }
              className="ooo-textarea min-h-[64px]"
            />
          </div>

          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <label className="text-xs font-medium text-[var(--text-2)]">
                {locale === 'zh' ? '预设议题清单 *' : 'Default Agenda Topics *'}
              </label>
              <button
                type="button"
                onClick={() => setItems((prev) => [...prev, ''])}
                className="inline-flex h-7 items-center gap-1 rounded-lg bg-[var(--primary-soft)] px-2.5 text-xs font-medium text-[var(--primary-text)] transition-colors hover:bg-[var(--primary-soft-hover)]"
              >
                <Plus className="size-3.5" />
                <span>{locale === 'zh' ? '添加一条' : 'Add Topic'}</span>
              </button>
            </div>
            <div className="space-y-2">
              {items.map((item, idx) => (
                <div key={idx} className="flex items-center gap-2">
                  <span className="w-5 shrink-0 text-center text-xs font-medium tabular-nums text-[var(--text-3)]">
                    {idx + 1}.
                  </span>
                  <input
                    type="text"
                    value={item}
                    onChange={(e) =>
                      setItems((prev) =>
                        prev.map((v, i) => (i === idx ? e.target.value : v)),
                      )
                    }
                    placeholder={
                      locale === 'zh'
                        ? `输入第 ${idx + 1} 条默认议题...`
                        : `Agenda topic #${idx + 1}...`
                    }
                    className="ooo-input flex-1"
                  />
                  {items.length > 1 && (
                    <button
                      type="button"
                      onClick={() =>
                        setItems((prev) => prev.filter((_, i) => i !== idx))
                      }
                      aria-label={t('common.delete')}
                      className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-[var(--text-3)] transition-colors hover:bg-[var(--danger-soft)] hover:text-[var(--danger-text)]"
                    >
                      <Trash2 className="size-3.5" />
                    </button>
                  )}
                </div>
              ))}
            </div>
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
