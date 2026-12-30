import { useEffect, useState } from 'react'
import { ArrowLeft, Plus, Trash2, X } from 'lucide-react'
import { AppSelect } from '@/components/AppSelect'
import { createTemplateApi, updateTemplateApi } from '@/lib/api'
import { useBackLayer } from '@/lib/back-intercept'
import { showToast } from '@/lib/dootask'
import { holdDrawerCapsule } from '@/lib/host-layout'
import { useLocale } from '@/lib/i18n'
import {
  useAnimatedPresence,
  useFrozenValue,
} from '@/lib/use-animated-presence'
import type { ChecklistTemplate, ItemType, TemplateItem } from '@/lib/types'

function newBlankItem(index: number): TemplateItem {
  return {
    id: `item_${Date.now().toString(36)}_${index}`,
    label: '',
    itemType: 'status',
    required: true,
    minValue: null,
    maxValue: null,
    unit: '',
    hint: '',
  }
}

export function TemplateFormModal({
  open,
  editingTemplate,
  onClose,
  onSaved,
}: {
  open: boolean
  editingTemplate: ChecklistTemplate | null
  onClose: () => void
  onSaved: () => void
}) {
  const { t } = useLocale()
  const { rendered, state } = useAnimatedPresence(open, 200)
  const frozenEditing = useFrozenValue(editingTemplate)
  const activeEditing = open ? editingTemplate : frozenEditing

  const [name, setName] = useState('')
  const [category, setCategory] = useState('')
  const [description, setDescription] = useState('')
  const [requirePhotoOnAbnormal, setRequirePhotoOnAbnormal] = useState(true)
  const [forceCamera, setForceCamera] = useState(false)
  const [items, setItems] = useState<Array<TemplateItem>>([])
  const [saving, setSaving] = useState(false)

  useBackLayer(open, onClose)

  useEffect(() => {
    if (!open) return
    return holdDrawerCapsule()
  }, [open])

  useEffect(() => {
    if (!open) return
    if (editingTemplate) {
      setName(editingTemplate.name)
      setCategory(editingTemplate.category)
      setDescription(editingTemplate.description)
      setRequirePhotoOnAbnormal(editingTemplate.requirePhotoOnAbnormal)
      setForceCamera(editingTemplate.forceCamera)
      setItems(editingTemplate.items.map((it) => ({ ...it })))
    } else {
      setName('')
      setCategory('')
      setDescription('')
      setRequirePhotoOnAbnormal(true)
      setForceCamera(false)
      setItems([newBlankItem(1)])
    }
  }, [open, editingTemplate])

  if (!rendered) return null

  function updateItem(idx: number, patch: Partial<TemplateItem>) {
    setItems((prev) =>
      prev.map((it, i) => (i === idx ? { ...it, ...patch } : it)),
    )
  }

  function removeItem(idx: number) {
    setItems((prev) => (prev.length <= 1 ? prev : prev.filter((_, i) => i !== idx)))
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault()
    const validItems = items.filter((it) => it.label.trim() !== '')
    if (!name.trim()) {
      await showToast('warning', '请填写模板名称')
      return
    }
    if (validItems.length === 0) {
      await showToast('warning', '请至少保留 1 条有名称的检查项')
      return
    }
    setSaving(true)
    try {
      const payload = {
        name: name.trim(),
        category: category.trim(),
        description: description.trim(),
        items: validItems,
        requirePhotoOnAbnormal,
        forceCamera,
      }
      if (activeEditing) {
        await updateTemplateApi(activeEditing.id, payload)
        await showToast('success', '检查表模板已更新')
      } else {
        await createTemplateApi(payload)
        await showToast('success', '检查表模板已创建')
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
    <div
      className="fixed inset-0 z-[70] flex justify-end"
      role="dialog"
      aria-modal="true"
      data-state={state}
    >
      <div
        className="ins-backdrop fixed inset-0"
        data-state={state}
        onClick={onClose}
      />
      <form
        onSubmit={(e) => void handleSubmit(e)}
        className="ins-drawer-panel relative z-10 flex h-full w-full max-w-2xl flex-col bg-[var(--block)]"
        data-state={state}
        style={{ boxShadow: 'var(--drawer-shadow)' }}
      >
        <div className="ins-drawer-header border-b border-[var(--separator)]">
          <button
            type="button"
            onClick={onClose}
            aria-label={t('close')}
            className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-[var(--text-2)] ins-hover-fill"
          >
            <ArrowLeft className="h-4 w-4 md:hidden" />
            <X className="hidden h-4 w-4 md:block" />
          </button>
          <h3 className="min-w-0 flex-1 truncate text-[15px] font-semibold text-[var(--text)]">
            {activeEditing ? '编辑检查表模板' : '新建检查表模板'}
          </h3>
        </div>

        <div className="min-h-0 flex-1 space-y-4 overflow-y-auto px-4 py-4 md:px-5">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs font-medium text-[var(--text-2)]">
                模板名称 *
              </label>
              <input
                className="ins-input"
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="如：配电室巡检标准表"
                required
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-[var(--text-2)]">
                适用分类
              </label>
              <input
                className="ins-input"
                value={category}
                onChange={(e) => setCategory(e.target.value)}
                placeholder="如：机房运维 / 消防安全"
              />
            </div>
          </div>

          <div>
            <label className="mb-1 block text-xs font-medium text-[var(--text-2)]">
              模板说明
            </label>
            <input
              className="ins-input"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="巡检指引与注意事项"
            />
          </div>

          <div className="grid grid-cols-1 gap-3 rounded-xl bg-[var(--fill-subtle)] p-3.5 sm:grid-cols-2">
            <div className="flex items-center justify-between gap-2">
              <div>
                <div className="text-xs font-medium text-[var(--text)]">
                  异常必拍现场照
                </div>
                <div className="text-[11px] text-[var(--text-3)]">
                  有异常项时强制至少上传 1 张水印照
                </div>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={requirePhotoOnAbnormal}
                onClick={() => setRequirePhotoOnAbnormal((v) => !v)}
                className="ins-switch"
              />
            </div>
            <div className="flex items-center justify-between gap-2">
              <div>
                <div className="text-xs font-medium text-[var(--text)]">
                  强制现场相机拍摄
                </div>
                <div className="text-[11px] text-[var(--text-3)]">
                  启用 capture=environment 防相册旧图
                </div>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={forceCamera}
                onClick={() => setForceCamera((v) => !v)}
                className="ins-switch"
              />
            </div>
          </div>

          <div className="space-y-2.5">
            <div className="flex items-center justify-between">
              <div className="text-xs font-semibold text-[var(--text)]">
                检查项配置（{items.length}）
              </div>
              <button
                type="button"
                onClick={() =>
                  setItems((prev) => [...prev, newBlankItem(prev.length + 1)])
                }
                className="inline-flex h-8 items-center gap-1 rounded-lg bg-[var(--primary-soft)] px-2.5 text-xs font-medium text-[var(--primary-text)] hover:bg-[var(--primary-soft-hover)]"
              >
                <Plus className="h-3.5 w-3.5" />
                添加检查项
              </button>
            </div>

            {items.map((item, idx) => (
              <div
                key={item.id}
                className="space-y-2.5 rounded-xl bg-[var(--block-2)] p-3"
              >
                <div className="flex flex-wrap items-center gap-2 sm:flex-nowrap">
                  <span className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-md bg-[var(--fill)] text-xs font-semibold tabular-nums text-[var(--text-2)]">
                    {idx + 1}
                  </span>
                  <input
                    className="ins-input min-w-0 flex-1"
                    value={item.label}
                    onChange={(e) => updateItem(idx, { label: e.target.value })}
                    placeholder="检查项名称（如：机房环境温度）"
                    required
                  />
                  <div className="w-full shrink-0 sm:w-36">
                    <AppSelect
                      value={item.itemType}
                      onValueChange={(v) =>
                        updateItem(idx, { itemType: v as ItemType })
                      }
                      options={[
                        { value: 'status', label: t('itemType_status') },
                        { value: 'number', label: t('itemType_number') },
                        { value: 'checkbox', label: t('itemType_checkbox') },
                        { value: 'text', label: t('itemType_text') },
                      ]}
                    />
                  </div>
                  <button
                    type="button"
                    onClick={() => removeItem(idx)}
                    disabled={items.length <= 1}
                    className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-[var(--text-3)] hover:bg-[var(--danger-soft)] hover:text-[var(--danger-text)] disabled:opacity-30"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>

                {item.itemType === 'number' && (
                  <div className="grid grid-cols-3 gap-2">
                    <input
                      type="number"
                      step="any"
                      className="ins-input"
                      value={item.minValue ?? ''}
                      onChange={(e) =>
                        updateItem(idx, {
                          minValue:
                            e.target.value === ''
                              ? null
                              : Number(e.target.value),
                        })
                      }
                      placeholder="下限 min"
                    />
                    <input
                      type="number"
                      step="any"
                      className="ins-input"
                      value={item.maxValue ?? ''}
                      onChange={(e) =>
                        updateItem(idx, {
                          maxValue:
                            e.target.value === ''
                              ? null
                              : Number(e.target.value),
                        })
                      }
                      placeholder="上限 max"
                    />
                    <input
                      className="ins-input"
                      value={item.unit}
                      onChange={(e) =>
                        updateItem(idx, { unit: e.target.value })
                      }
                      placeholder="单位（如 ℃ / MPa）"
                    />
                  </div>
                )}

                <div className="flex items-center gap-3">
                  <input
                    className="ins-input flex-1"
                    value={item.hint}
                    onChange={(e) => updateItem(idx, { hint: e.target.value })}
                    placeholder="填写提示或验收标准（可选）"
                  />
                  <label className="inline-flex shrink-0 cursor-pointer items-center gap-1.5 text-xs text-[var(--text-2)]">
                    <input
                      type="checkbox"
                      checked={item.required}
                      onChange={(e) =>
                        updateItem(idx, { required: e.target.checked })
                      }
                      className="h-3.5 w-3.5 accent-[var(--brand)]"
                    />
                    必填
                  </label>
                </div>
              </div>
            ))}
          </div>
        </div>

        <div className="flex shrink-0 items-center justify-end gap-2 border-t border-[var(--separator)] px-4 pt-3 pb-[calc(20px+var(--safe-area-bottom,0px))] md:px-5">
          <button
            type="button"
            onClick={onClose}
            className="inline-flex h-10 md:h-8 items-center rounded-lg bg-[var(--fill-button)] px-4 text-xs font-medium text-[var(--text)] ins-hover-fill"
          >
            {t('cancel')}
          </button>
          <button
            type="submit"
            disabled={saving}
            className="inline-flex h-10 md:h-8 items-center rounded-lg bg-[var(--brand)] px-4 text-xs font-medium text-white ins-hover-primary disabled:opacity-50"
          >
            {saving ? t('saving') : t('save')}
          </button>
        </div>
      </form>
    </div>
  )
}
