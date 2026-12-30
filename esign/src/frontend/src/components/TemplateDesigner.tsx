import { useEffect, useRef, useState } from 'react'
import {
  AlertTriangle,
  ArrowLeft,
  Calendar,
  CheckCircle2,
  CheckSquare,
  Copy,
  Layers,
  PenTool,
  Plus,
  Save,
  ShieldCheck,
  Stamp,
  Trash2,
  Type,
  User,
} from 'lucide-react'
import {
  fetchBinaryBlob,
  updateTemplateDesigner,
  validateTemplate,
} from '@/lib/api'
import { showToast } from '@/lib/dootask'
import { useBackLayer } from '@/lib/back-intercept'
import { useI18n } from '@/lib/i18n'
import { renderPdfPages, type RenderedPdfPage } from '@/lib/pdf-render'
import { AppSelect } from '@/components/AppSelect'
import type {
  FieldType,
  Template,
  TemplateField,
  TemplateRole,
  TemplateValidationResult,
  TemplateVariable,
} from '@/lib/types'

const ROLE_COLORS = ['#2F7AE5', '#84C56A', '#F5A524', '#9B51E0', '#F04A4A', '#0EA5E9']

const FIELD_PRESETS: Array<{
  type: FieldType
  labelZh: string
  w: number
  h: number
  icon: typeof PenTool
}> = [
  { type: 'signature', labelZh: '签名域', w: 0.24, h: 0.085, icon: PenTool },
  { type: 'seal', labelZh: '印章域', w: 0.16, h: 0.16, icon: Stamp },
  { type: 'name', labelZh: '姓名', w: 0.2, h: 0.045, icon: User },
  { type: 'date', labelZh: '日期', w: 0.18, h: 0.045, icon: Calendar },
  { type: 'text', labelZh: '文本', w: 0.26, h: 0.048, icon: Type },
  { type: 'checkbox', labelZh: '复选框', w: 0.038, h: 0.038, icon: CheckSquare },
]

interface TemplateDesignerProps {
  template: Template
  onBack: () => void
  onSaved: (tpl: Template) => void
}

export function TemplateDesigner({
  template,
  onBack,
  onSaved,
}: TemplateDesignerProps) {
  const { t } = useI18n()
  const [name, setName] = useState(template.name)
  const [description, setDescription] = useState(template.description)
  const [roles, setRoles] = useState<TemplateRole[]>(
    template.roles.length > 0
      ? template.roles
      : [{ roleKey: 'signer_1', roleLabel: '签署方 A', roleType: 'signer', stepOrder: 1, color: ROLE_COLORS[0] }],
  )
  const [variables, setVariables] = useState<TemplateVariable[]>(template.variables ?? [])
  const [fields, setFields] = useState<TemplateField[]>(template.fields ?? [])
  const [activeRoleKey, setActiveRoleKey] = useState(roles[0]?.roleKey ?? 'signer_1')
  const [selectedFieldId, setSelectedFieldId] = useState<string | null>(null)
  const [pages, setPages] = useState<RenderedPdfPage[]>([])
  const [loadingPdf, setLoadingPdf] = useState(true)
  const [saving, setSaving] = useState(false)
  const [validation, setValidation] = useState<TemplateValidationResult | null>(null)
  const [snapGuide, setSnapGuide] = useState<{ page: number; x?: number; y?: number } | null>(null)

  const dragRef = useRef<{
    fieldId: string
    mode: 'move' | 'resize'
    pageEl: HTMLDivElement
    startX: number
    startY: number
    origX: number
    origY: number
    origW: number
    origH: number
  } | null>(null)

  useBackLayer(true, onBack, { escape: false })

  useEffect(() => {
    let active = true
    setLoadingPdf(true)
    fetchBinaryBlob(`/templates/${template.id}/pdf`)
      .then((blob) => blob.arrayBuffer())
      .then((buf) => renderPdfPages(buf, 1.35))
      .then((rendered) => {
        if (active) setPages(rendered)
      })
      .catch(() => {
        if (active) void showToast('error', '加载模板 PDF 失败')
      })
      .finally(() => {
        if (active) setLoadingPdf(false)
      })
    return () => {
      active = false
    }
  }, [template.id])

  // Keyboard arrow nudging & delete for selected field
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (!selectedFieldId) return
      const tag = (e.target as HTMLElement | null)?.tagName?.toLowerCase()
      if (tag === 'input' || tag === 'textarea' || tag === 'select') return

      const step = e.shiftKey ? 0.015 : 0.003
      if (e.key === 'Delete' || e.key === 'Backspace') {
        e.preventDefault()
        setFields((prev) => prev.filter((f) => f.id !== selectedFieldId))
        setSelectedFieldId(null)
        return
      }
      const delta: Record<string, [number, number]> = {
        ArrowLeft: [-step, 0],
        ArrowRight: [step, 0],
        ArrowUp: [0, -step],
        ArrowDown: [0, step],
      }
      const d = delta[e.key]
      if (!d) return
      e.preventDefault()
      setFields((prev) =>
        prev.map((f) => {
          if (f.id !== selectedFieldId) return f
          const nx = Math.max(0, Math.min(1 - f.w, Number((f.x + d[0]).toFixed(4))))
          const ny = Math.max(0, Math.min(1 - f.h, Number((f.y + d[1]).toFixed(4))))
          return { ...f, x: nx, y: ny }
        }),
      )
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [selectedFieldId])

  const selectedField = fields.find((f) => f.id === selectedFieldId) ?? null
  const activeRole = roles.find((r) => r.roleKey === activeRoleKey) ?? roles[0]

  const addField = (type: FieldType, page = 1) => {
    const preset = FIELD_PRESETS.find((p) => p.type === type) ?? FIELD_PRESETS[0]
    const role = activeRole ?? roles[0]
    const count = fields.filter((f) => f.page === page).length
    const id = `fld_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`
    const next: TemplateField = {
      id,
      roleKey: role.roleKey,
      roleLabel: role.roleLabel,
      roleColor: role.color,
      fieldType: type,
      label: `${role.roleLabel} · ${preset.labelZh}`,
      page,
      x: Math.min(0.7, 0.1 + (count % 4) * 0.06),
      y: Math.min(0.82, 0.15 + (count % 6) * 0.08),
      w: preset.w,
      h: preset.h,
      required: true,
      maxLength: 120,
      prefillVar: '',
      defaultValue: '',
      sortOrder: fields.length,
    }
    setFields((prev) => [...prev, next])
    setSelectedFieldId(id)
  }

  const updateSelected = (patch: Partial<TemplateField>) => {
    if (!selectedFieldId) return
    setFields((prev) =>
      prev.map((f) => (f.id === selectedFieldId ? { ...f, ...patch } : f)),
    )
  }

  const copySelectedToAllPages = () => {
    if (!selectedField || pages.length <= 1) return
    const clones: TemplateField[] = []
    for (const p of pages) {
      if (p.pageNumber === selectedField.page) continue
      clones.push({
        ...selectedField,
        id: `fld_${Date.now()}_p${p.pageNumber}_${Math.random().toString(36).slice(2, 5)}`,
        page: p.pageNumber,
        sortOrder: fields.length + clones.length,
      })
    }
    setFields((prev) => [...prev, ...clones])
    void showToast('success', `已复制到其余 ${clones.length} 页相同位置`)
  }

  const addRole = () => {
    const idx = roles.length + 1
    const key = `signer_${idx}`
    const next: TemplateRole = {
      roleKey: key,
      roleLabel: `签署方 ${idx}`,
      roleType: 'signer',
      stepOrder: 1,
      color: ROLE_COLORS[(idx - 1) % ROLE_COLORS.length],
    }
    setRoles((prev) => [...prev, next])
    setActiveRoleKey(key)
  }

  const handleFieldPointerDown = (
    e: React.PointerEvent,
    field: TemplateField,
    mode: 'move' | 'resize',
    pageEl: HTMLDivElement | null,
  ) => {
    if (!pageEl) return
    e.stopPropagation()
    ;(e.currentTarget as HTMLElement).setPointerCapture(e.pointerId)
    setSelectedFieldId(field.id)
    dragRef.current = {
      fieldId: field.id,
      mode,
      pageEl,
      startX: e.clientX,
      startY: e.clientY,
      origX: field.x,
      origY: field.y,
      origW: field.w,
      origH: field.h,
    }
  }

  const handleFieldPointerMove = (e: React.PointerEvent, pageNum: number) => {
    const d = dragRef.current
    if (!d) return
    const rect = d.pageEl.getBoundingClientRect()
    if (rect.width <= 0 || rect.height <= 0) return
    const dx = (e.clientX - d.startX) / rect.width
    const dy = (e.clientY - d.startY) / rect.height

    setFields((prev) =>
      prev.map((f) => {
        if (f.id !== d.fieldId) return f
        if (d.mode === 'move') {
          let nx = Math.max(0, Math.min(1 - f.w, d.origX + dx))
          let ny = Math.max(0, Math.min(1 - f.h, d.origY + dy))
          // Snap alignment with sibling fields on the same page
          let gx: number | undefined
          let gy: number | undefined
          for (const other of prev) {
            if (other.id === f.id || other.page !== pageNum) continue
            if (Math.abs(nx - other.x) < 0.012) {
              nx = other.x
              gx = other.x
            }
            if (Math.abs(ny - other.y) < 0.012) {
              ny = other.y
              gy = other.y
            }
          }
          setSnapGuide(gx !== undefined || gy !== undefined ? { page: pageNum, x: gx, y: gy } : null)
          return { ...f, x: Number(nx.toFixed(4)), y: Number(ny.toFixed(4)) }
        } else {
          const nw = Math.max(0.03, Math.min(1 - f.x, d.origW + dx))
          const nh = Math.max(0.025, Math.min(1 - f.y, d.origH + dy))
          return { ...f, w: Number(nw.toFixed(4)), h: Number(nh.toFixed(4)) }
        }
      }),
    )
  }

  const handleFieldPointerUp = () => {
    dragRef.current = null
    setSnapGuide(null)
  }

  const handleSave = async (runValidate = false) => {
    setSaving(true)
    try {
      const updated = await updateTemplateDesigner(template.id, {
        name,
        description,
        roles,
        variables,
        fields,
      })
      onSaved(updated)
      if (runValidate) {
        const v = await validateTemplate(template.id)
        setValidation(v)
        if (v.valid) {
          void showToast('success', '模板保存并通过发前预检')
        } else {
          void showToast('warning', `发现 ${v.errors.length} 项必填校验错误`)
        }
      } else {
        void showToast('success', '模板设计已保存')
      }
    } catch (err) {
      void showToast('error', String(err instanceof Error ? err.message : err))
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className="flex h-full min-h-0 flex-col">
      {/* Compact single-row subpage header */}
      <div className="es-header flex shrink-0 items-center justify-between gap-2">
        <div className="flex min-w-0 items-center gap-2">
          <button
            type="button"
            onClick={onBack}
            className="inline-flex h-[var(--capsule-height,30px)] shrink-0 items-center gap-1 rounded-lg bg-[var(--fill-button)] px-2.5 text-xs font-medium text-[var(--text)] hover:bg-[var(--fill-button-hover)]"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            {t('back')}
          </button>
          <div className="min-w-0">
            <h1 className="truncate text-[15px] font-semibold text-[var(--text)]">
              {name} <span className="text-xs font-normal text-[var(--text-3)]">v{template.version}</span>
            </h1>
          </div>
        </div>
        <div className="flex shrink-0 items-center gap-2">
          <button
            type="button"
            disabled={saving}
            onClick={() => handleSave(true)}
            className="es-btn-secondary !h-[var(--capsule-height,30px)]"
          >
            <ShieldCheck className="h-3.5 w-3.5" />
            <span className="hidden sm:inline">{t('validateTemplate')}</span>
          </button>
          <button
            type="button"
            disabled={saving}
            onClick={() => handleSave(false)}
            className="es-btn-primary !h-[var(--capsule-height,30px)]"
          >
            <Save className="h-3.5 w-3.5" />
            {t('save')}
          </button>
        </div>
      </div>

      {/* Validation Alert Strip */}
      {validation && (!validation.valid || validation.warnings.length > 0) && (
        <div className="mx-4 mb-3 rounded-xl bg-[var(--warning-soft)] px-4 py-2.5 text-xs text-[var(--warning-text)] md:mx-6">
          <div className="flex items-center gap-2 font-semibold">
            <AlertTriangle className="h-4 w-4 shrink-0" />
            <span>
              预检结果：{validation.errors.length} 项错误，{validation.warnings.length} 项重叠提醒
            </span>
          </div>
          <ul className="mt-1 list-disc space-y-0.5 pl-5">
            {validation.errors.map((e, i) => (
              <li key={`err-${i}`} className="text-[var(--danger-text)]">{e.message}</li>
            ))}
            {validation.warnings.map((w, i) => (
              <li key={`warn-${i}`}>{w.message}</li>
            ))}
          </ul>
        </div>
      )}
      {validation?.valid && validation.warnings.length === 0 && (
        <div className="mx-4 mb-3 flex items-center gap-2 rounded-xl bg-[var(--primary-soft)] px-4 py-2 text-xs font-medium text-[var(--primary-text)] md:mx-6">
          <CheckCircle2 className="h-4 w-4 shrink-0" />
          发前预检全部通过：所有签署角色均已配置域，无越界与重叠。
        </div>
      )}

      {/* 3-pane full-width visual designer */}
      <div className="grid min-h-0 flex-1 grid-cols-1 gap-4 px-4 pb-[calc(16px+var(--safe-area-bottom,0px))] md:px-6 lg:grid-cols-[240px_minmax(0,1fr)_280px]">
        {/* Left Palette: Roles + Field Types + Variables */}
        <div className="flex min-h-0 flex-col gap-3 overflow-y-auto overscroll-contain rounded-2xl bg-[var(--block)] p-4">
          <div>
            <div className="mb-2 flex items-center justify-between">
              <span className="text-xs font-semibold text-[var(--text-2)]">签署角色</span>
              <button
                type="button"
                onClick={addRole}
                className="inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-xs font-medium text-[var(--primary-text)] hover:bg-[var(--primary-soft)]"
              >
                <Plus className="h-3.5 w-3.5" />
                新增
              </button>
            </div>
            <div className="space-y-1.5">
              {roles.map((r, idx) => (
                <div
                  key={r.roleKey}
                  onClick={() => setActiveRoleKey(r.roleKey)}
                  className={`flex cursor-pointer items-center gap-2 rounded-xl px-2.5 py-2 text-xs transition-colors ${
                    activeRoleKey === r.roleKey
                      ? 'bg-[var(--primary-soft)] text-[var(--text)] ring-1 ring-[var(--brand)] ring-inset'
                      : 'bg-[var(--block-2)] text-[var(--text-2)] hover:bg-[var(--fill)]'
                  }`}
                >
                  <span
                    className="h-2.5 w-2.5 shrink-0 rounded-full"
                    style={{ backgroundColor: r.color }}
                  />
                  <input
                    value={r.roleLabel}
                    onClick={(e) => e.stopPropagation()}
                    onChange={(e) => {
                      const val = e.target.value
                      setRoles((prev) =>
                        prev.map((item, i) => (i === idx ? { ...item, roleLabel: val } : item)),
                      )
                    }}
                    className="min-w-0 flex-1 bg-transparent font-medium text-[var(--text)] outline-none"
                  />
                  <span className="shrink-0 rounded bg-[var(--fill)] px-1.5 py-0.5 text-[10px] tabular-nums text-[var(--text-3)]">
                    步 {r.stepOrder}
                  </span>
                </div>
              ))}
            </div>
          </div>

          <div className="border-t border-[var(--separator)] pt-3">
            <div className="mb-2 text-xs font-semibold text-[var(--text-2)]">
              点击添加字段（第 1 页起，可拖拽定位）
            </div>
            <div className="grid grid-cols-2 gap-1.5">
              {FIELD_PRESETS.map((p) => {
                const Icon = p.icon
                return (
                  <button
                    key={p.type}
                    type="button"
                    onClick={() => addField(p.type, 1)}
                    className="flex items-center gap-1.5 rounded-xl bg-[var(--block-2)] px-2.5 py-2 text-xs font-medium text-[var(--text)] transition-colors hover:bg-[var(--fill)]"
                  >
                    <Icon className="h-3.5 w-3.5 shrink-0 text-[var(--primary-text)]" />
                    <span className="truncate">{p.labelZh}</span>
                  </button>
                )
              })}
            </div>
          </div>

          <div className="border-t border-[var(--separator)] pt-3">
            <div className="mb-2 flex items-center justify-between">
              <span className="text-xs font-semibold text-[var(--text-2)]">预填变量</span>
              <button
                type="button"
                onClick={() =>
                  setVariables((prev) => [
                    ...prev,
                    { key: `var_${prev.length + 1}`, label: `变量 ${prev.length + 1}`, defaultValue: '' },
                  ])
                }
                className="inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-xs font-medium text-[var(--primary-text)] hover:bg-[var(--primary-soft)]"
              >
                <Plus className="h-3.5 w-3.5" />
                添加
              </button>
            </div>
            <div className="space-y-1.5">
              {variables.length === 0 ? (
                <p className="text-[11px] text-[var(--text-3)]">
                  可定义如 salary、company 等变量，发起或 CSV 批发时自动预填。
                </p>
              ) : (
                variables.map((v, idx) => (
                  <div key={idx} className="flex items-center gap-1.5">
                    <input
                      value={v.key}
                      onChange={(e) =>
                        setVariables((prev) =>
                          prev.map((item, i) => (i === idx ? { ...item, key: e.target.value } : item)),
                        )
                      }
                      placeholder="key"
                      className="es-input !h-7 !text-xs font-mono"
                    />
                    <button
                      type="button"
                      onClick={() => setVariables((prev) => prev.filter((_, i) => i !== idx))}
                      className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-lg text-[var(--text-3)] hover:bg-[var(--danger-soft)] hover:text-[var(--danger-text)]"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>

        {/* Center PDF Canvas */}
        <div className="min-h-0 overflow-y-auto overscroll-contain rounded-2xl bg-[var(--block-2)] p-4">
          {loadingPdf ? (
            <div className="flex h-64 items-center justify-center text-sm text-[var(--text-3)]">
              {t('loading')}
            </div>
          ) : (
            <div className="mx-auto flex max-w-[820px] flex-col items-center gap-5">
              {pages.map((pg) => {
                const pageFields = fields.filter((f) => f.page === pg.pageNumber)
                const pageMeta = template.pages[pg.pageNumber - 1]
                return (
                  <div key={pg.pageNumber} className="w-full">
                    <div className="mb-1.5 flex items-center justify-between text-xs text-[var(--text-3)]">
                      <span>
                        第 {pg.pageNumber} / {pages.length} 页
                        {pageMeta ? ` · ${Math.round(pageMeta.visualWidth)}×${Math.round(pageMeta.visualHeight)} pt · 旋转 ${pageMeta.rotation}°` : ''}
                      </span>
                      <div className="flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => addField('signature', pg.pageNumber)}
                          className="rounded-md bg-[var(--fill)] px-2 py-0.5 text-[11px] text-[var(--text-2)] hover:text-[var(--text)]"
                        >
                          + 签名域到此页
                        </button>
                      </div>
                    </div>
                    <div
                      className="relative w-full select-none overflow-hidden rounded-xl bg-white shadow-sm"
                      onClick={() => setSelectedFieldId(null)}
                      onPointerMove={(e) => handleFieldPointerMove(e, pg.pageNumber)}
                      onPointerUp={handleFieldPointerUp}
                      onPointerCancel={handleFieldPointerUp}
                    >
                      <img
                        src={pg.dataUrl}
                        alt={`Page ${pg.pageNumber}`}
                        draggable={false}
                        className="block h-auto w-full pointer-events-none"
                      />

                      {/* Snap Alignment Guides */}
                      {snapGuide?.page === pg.pageNumber && snapGuide.x !== undefined && (
                        <div
                          className="pointer-events-none absolute top-0 bottom-0 w-px bg-[var(--brand)]"
                          style={{ left: `${snapGuide.x * 100}%` }}
                        />
                      )}
                      {snapGuide?.page === pg.pageNumber && snapGuide.y !== undefined && (
                        <div
                          className="pointer-events-none absolute left-0 right-0 h-px bg-[var(--brand)]"
                          style={{ top: `${snapGuide.y * 100}%` }}
                        />
                      )}

                      {/* Draggable Field Overlays */}
                      {pageFields.map((f) => {
                        const isSel = f.id === selectedFieldId
                        const color = f.roleColor || '#2F7AE5'
                        return (
                          <div
                            key={f.id}
                            onPointerDown={(e) =>
                              handleFieldPointerDown(
                                e,
                                f,
                                'move',
                                e.currentTarget.parentElement as HTMLDivElement,
                              )
                            }
                            onClick={(e) => {
                              e.stopPropagation()
                              setSelectedFieldId(f.id)
                            }}
                            style={{
                              left: `${f.x * 100}%`,
                              top: `${f.y * 100}%`,
                              width: `${f.w * 100}%`,
                              height: `${f.h * 100}%`,
                              borderColor: color,
                              backgroundColor: `${color}22`,
                            }}
                            className={`absolute flex cursor-move items-center justify-center rounded border-2 px-1 text-[11px] font-medium text-[#1F2329] transition-shadow ${
                              isSel ? 'z-20 ring-2 ring-[var(--brand)] ring-offset-1' : 'z-10'
                            }`}
                          >
                            <span className="truncate leading-tight">
                              {f.required ? '* ' : ''}
                              {f.label || f.fieldType}
                            </span>
                            {/* Bottom-right resize handle */}
                            <div
                              onPointerDown={(e) =>
                                handleFieldPointerDown(
                                  e,
                                  f,
                                  'resize',
                                  e.currentTarget.parentElement?.parentElement as HTMLDivElement,
                                )
                              }
                              className="absolute -right-1.5 -bottom-1.5 h-3 w-3 cursor-nwse-resize rounded-sm bg-[var(--brand)] shadow"
                            />
                          </div>
                        )
                      })}
                    </div>
                  </div>
                )
              })}
            </div>
          )}
        </div>

        {/* Right Properties Inspector */}
        <div className="flex min-h-0 flex-col gap-3 overflow-y-auto overscroll-contain rounded-2xl bg-[var(--block)] p-4">
          <div className="text-xs font-semibold text-[var(--text-2)]">
            {selectedField ? '字段属性' : '模板信息'}
          </div>
          {!selectedField ? (
            <div className="space-y-3">
              <div>
                <label className="mb-1 block text-xs text-[var(--text-2)]">模板名称</label>
                <input
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  className="es-input"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs text-[var(--text-2)]">说明</label>
                <textarea
                  rows={3}
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  className="w-full rounded-lg bg-[var(--fill)] p-2.5 text-xs text-[var(--text)] outline-none focus:bg-[var(--block)] focus:ring-1 focus:ring-[var(--brand)]"
                />
              </div>
              <p className="rounded-xl bg-[var(--block-2)] p-3 text-xs leading-relaxed text-[var(--text-3)]">
                提示：点击画布上的字段可选中调整属性；支持方向键微调（Shift 加速）、Delete 删除与拖拽自动吸附对齐。
              </p>
            </div>
          ) : (
            <div className="space-y-3">
              <div>
                <label className="mb-1 block text-xs text-[var(--text-2)]">归属角色</label>
                <AppSelect
                  value={selectedField.roleKey}
                  onValueChange={(val) => {
                    const r = roles.find((item) => item.roleKey === val)
                    updateSelected({
                      roleKey: val,
                      roleLabel: r?.roleLabel ?? val,
                      roleColor: r?.color ?? '#2F7AE5',
                    })
                  }}
                  options={roles.map((r) => ({ value: r.roleKey, label: r.roleLabel }))}
                />
              </div>
              <div>
                <label className="mb-1 block text-xs text-[var(--text-2)]">字段标签</label>
                <input
                  value={selectedField.label}
                  onChange={(e) => updateSelected({ label: e.target.value })}
                  className="es-input"
                />
              </div>
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="mb-1 block text-xs text-[var(--text-2)]">所在页</label>
                  <input
                    type="number"
                    min={1}
                    max={pages.length || 1}
                    value={selectedField.page}
                    onChange={(e) =>
                      updateSelected({
                        page: Math.max(1, Math.min(pages.length || 1, Number(e.target.value) || 1)),
                      })
                    }
                    className="es-input tabular-nums"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs text-[var(--text-2)]">最大字数</label>
                  <input
                    type="number"
                    min={1}
                    max={500}
                    value={selectedField.maxLength}
                    onChange={(e) => updateSelected({ maxLength: Number(e.target.value) || 120 })}
                    className="es-input tabular-nums"
                  />
                </div>
              </div>
              <div>
                <label className="mb-1 block text-xs text-[var(--text-2)]">绑定预填变量</label>
                <AppSelect
                  value={selectedField.prefillVar}
                  onValueChange={(val) => updateSelected({ prefillVar: val })}
                  options={[
                    { value: '', label: '不绑定' },
                    ...variables.map((v) => ({ value: v.key, label: `${v.label} (${v.key})` })),
                  ]}
                />
              </div>
              <label className="flex cursor-pointer items-center gap-2 text-xs text-[var(--text)]">
                <input
                  type="checkbox"
                  checked={selectedField.required}
                  onChange={(e) => updateSelected({ required: e.target.checked })}
                  className="h-4 w-4 accent-[var(--brand)]"
                />
                必填字段
              </label>
              <div className="rounded-xl bg-[var(--block-2)] p-2.5 font-mono text-[11px] tabular-nums text-[var(--text-3)]">
                X:{(selectedField.x * 100).toFixed(1)}% · Y:{(selectedField.y * 100).toFixed(1)}% · W:{(selectedField.w * 100).toFixed(1)}% · H:{(selectedField.h * 100).toFixed(1)}%
              </div>
              <div className="flex flex-col gap-1.5 pt-1">
                {pages.length > 1 && (
                  <button
                    type="button"
                    onClick={copySelectedToAllPages}
                    className="es-btn-secondary w-full"
                  >
                    <Layers className="h-3.5 w-3.5" />
                    复制到其余所有页
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => {
                    const copy: TemplateField = {
                      ...selectedField,
                      id: `fld_${Date.now()}`,
                      y: Math.min(0.9, selectedField.y + 0.05),
                    }
                    setFields((prev) => [...prev, copy])
                    setSelectedFieldId(copy.id)
                  }}
                  className="es-btn-secondary w-full"
                >
                  <Copy className="h-3.5 w-3.5" />
                  在当前页复制一份
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setFields((prev) => prev.filter((f) => f.id !== selectedField.id))
                    setSelectedFieldId(null)
                  }}
                  className="es-btn-danger w-full"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                  删除字段
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  )
}
