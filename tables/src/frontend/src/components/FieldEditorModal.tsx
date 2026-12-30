import { useEffect, useMemo, useRef, useState } from 'react'
import {
  AlertCircle,
  CheckCircle2,
  Cpu,
  Plus,
  Search,
  Sigma,
  Sparkles,
  Trash2,
} from 'lucide-react'
import { AppSelect } from '@/components/ui/AppSelect'
import { AnimatedDrawer } from '@/components/ui/ModalShell'
import { openDooTaskAI } from '@/lib/dootask'
import {
  formatNumberValue,
  getOptionColorStyle,
  OPTION_COLORS,
} from '@/lib/format'
import {
  buildRowContextByFieldName,
  checkCycles,
  evalFormula,
  getEngineMode,
  listFunctions,
  validateFormula,
} from '@/lib/formula-engine'
import { useLocale } from '@/lib/i18n'
import type {
  Field,
  FieldConfig,
  FieldType,
  OptionColor,
  SelectOptionItem,
  TableRecord,
} from '@/lib/types'

interface FieldEditorModalProps {
  open: boolean
  field: Field | null
  defaultType?: FieldType
  allFields: Field[]
  sampleRecord: TableRecord | null
  onClose: () => void
  onSubmit: (payload: {
    name: string
    type: FieldType
    config: FieldConfig
    width: number
  }) => Promise<void>
}

const ALL_FIELD_TYPES: FieldType[] = [
  'text',
  'number',
  'select',
  'multi_select',
  'date',
  'checkbox',
  'member',
  'url',
  'image',
  'task',
  'formula',
]

export function FieldEditorModal({
  open,
  field,
  defaultType = 'text',
  allFields,
  sampleRecord,
  onClose,
  onSubmit,
}: FieldEditorModalProps) {
  const { t } = useLocale()
  const lastIsEditRef = useRef(Boolean(field))
  const lastIsPrimaryRef = useRef(Boolean(field?.is_primary))
  if (open) {
    lastIsEditRef.current = Boolean(field)
    lastIsPrimaryRef.current = Boolean(field?.is_primary)
  }
  const isEdit = open ? Boolean(field) : lastIsEditRef.current
  const isPrimary = open
    ? Boolean(field?.is_primary)
    : lastIsPrimaryRef.current
  const exprRef = useRef<HTMLTextAreaElement>(null)

  const [name, setName] = useState('')
  const [type, setType] = useState<FieldType>('text')
  const [width, setWidth] = useState('160')
  const [numFormat, setNumFormat] = useState<
    'number' | 'currency' | 'percent' | 'text'
  >('number')
  const [precision, setPrecision] = useState('2')
  const [currency, setCurrency] = useState('¥')
  const [options, setOptions] = useState<SelectOptionItem[]>([])
  const [expression, setExpression] = useState('')
  const [fnQuery, setFnQuery] = useState('')
  const [saving, setSaving] = useState(false)

  useEffect(() => {
    if (!open) return
    if (field) {
      setName(field.name)
      setType(field.type)
      setWidth(String(field.width || 160))
      setNumFormat(field.config.format ?? 'number')
      setPrecision(String(field.config.precision ?? 2))
      setCurrency(field.config.currency ?? '¥')
      setOptions(
        field.config.options?.length
          ? field.config.options.map((o) => ({ ...o }))
          : [
              { id: 'opt_1', label: '选项 1', color: 'green' },
              { id: 'opt_2', label: '选项 2', color: 'blue' },
            ],
      )
      setExpression(field.config.expression ?? '')
    } else {
      setName('')
      setType(defaultType)
      setWidth('160')
      setNumFormat('number')
      setPrecision('2')
      setCurrency('¥')
      setOptions([
        { id: 'opt_1', label: '待处理', color: 'amber' },
        { id: 'opt_2', label: '进行中', color: 'blue' },
        { id: 'opt_3', label: '已完成', color: 'green' },
      ])
      setExpression('')
    }
    setFnQuery('')
  }, [open, field, defaultType])

  const engineMode = getEngineMode()
  const functions = useMemo(() => listFunctions(), [open])
  const filteredFunctions = useMemo(() => {
    const q = fnQuery.trim().toLowerCase()
    if (!q) return functions
    return functions.filter(
      (fn) =>
        fn.name.toLowerCase().includes(q) ||
        fn.category.toLowerCase().includes(q) ||
        fn.description.toLowerCase().includes(q),
    )
  }, [functions, fnQuery])

  const availableRefFields = useMemo(() => {
    return allFields.filter((f) => f.id !== field?.id)
  }, [allFields, field])

  const availableFieldNames = useMemo(() => {
    const names = availableRefFields.map((f) => f.name)
    if (name.trim() && !names.includes(name.trim())) {
      names.push(name.trim())
    }
    return names
  }, [availableRefFields, name])

  // Live MoonBit formula validation + cycle detection + sample preview
  const formulaDiagnostics = useMemo(() => {
    if (type !== 'formula') return null
    const trimmed = expression.trim()
    if (!trimmed) {
      return {
        valid: false,
        errors: [{ code: 'EMPTY', message: t('formulaPlaceholder') }],
        dependencies: [] as string[],
        cycleError: null as string | null,
        preview: null as ReturnType<typeof evalFormula> | null,
      }
    }

    const validation = validateFormula(trimmed, availableFieldNames)
    let cycleError: string | null = null
    if (validation.valid) {
      const formulasMap: Record<string, string> = {}
      for (const f of allFields) {
        if (f.type === 'formula' && f.id !== field?.id) {
          formulasMap[f.name] = f.config.expression ?? ''
        }
      }
      const targetName = name.trim() || '__current_formula__'
      formulasMap[targetName] = trimmed
      const cycleRes = checkCycles(formulasMap)
      if (!cycleRes.ok && cycleRes.error) {
        cycleError = cycleRes.error.message
      }
    }

    let preview: ReturnType<typeof evalFormula> | null = null
    if (validation.valid && !cycleError) {
      const rowCtx = sampleRecord
        ? buildRowContextByFieldName(allFields, sampleRecord.cells)
        : {}
      // Also attach already-computed values of other formula fields
      if (sampleRecord) {
        for (const f of allFields) {
          if (f.type === 'formula' && f.id !== field?.id) {
            const c = sampleRecord.computed[f.id]
            if (c && c.ok) rowCtx[f.name] = c.value
          }
        }
      }
      preview = evalFormula(trimmed, rowCtx)
    }

    return {
      valid: validation.valid && !cycleError,
      errors: validation.errors,
      dependencies: validation.dependencies,
      cycleError,
      preview,
    }
  }, [
    type,
    expression,
    availableFieldNames,
    allFields,
    field,
    name,
    sampleRecord,
    t,
  ])

  function handleAIFormula() {
    const fieldList = availableRefFields.map((f) => `{${f.name}}`).join('、')
    const targetLabel = name.trim() ? `「${name.trim()}」` : '新公式列'
    const currentExpr = expression.trim()
      ? `\n当前草稿公式：${expression.trim()}`
      : ''
    const prompt = `请帮我为多维表格的公式字段${targetLabel}编写 MoonBit 公式表达式。\n可用字段：${fieldList || '（暂无其他字段）'}${currentExpr}\n\nMoonBit 公式语法说明：\n- 用 {字段名} 引用同行的其他字段值\n- 支持四则运算与比较运算符（+ - * / == != > >= < <= && ||）\n- 支持内置函数如 IF(条件, 真值, 假值)、ROUND(值, 小数位)、ABS、MIN、MAX、SUM、CONCAT、LEN、TRIM、DATEDIF、TODAY、NOW、COALESCE 等\n\n我的计算需求是：`
    void openDooTaskAI(prompt, false)
  }

  function insertIntoFormula(snippet: string) {
    const el = exprRef.current
    if (!el) {
      setExpression((prev) => `${prev}${snippet}`)
      return
    }
    const start = el.selectionStart ?? expression.length
    const end = el.selectionEnd ?? expression.length
    const next = expression.slice(0, start) + snippet + expression.slice(end)
    setExpression(next)
    window.requestAnimationFrame(() => {
      el.focus()
      const pos = start + snippet.length
      el.setSelectionRange(pos, pos)
    })
  }

  function addOption() {
    const idx = options.length
    setOptions((prev) => [
      ...prev,
      {
        id: `opt_${Date.now().toString(36)}_${idx}`,
        label: `${t('optionPlaceholder')} ${idx + 1}`,
        color: OPTION_COLORS[idx % OPTION_COLORS.length],
      },
    ])
  }

  function updateOption(id: string, patch: Partial<SelectOptionItem>) {
    setOptions((prev) =>
      prev.map((o) => (o.id === id ? { ...o, ...patch } : o)),
    )
  }

  function removeOption(id: string) {
    setOptions((prev) => prev.filter((o) => o.id !== id))
  }

  async function handleSave() {
    const trimmedName = name.trim()
    if (!trimmedName) return
    if (type === 'formula' && formulaDiagnostics && !formulaDiagnostics.valid) {
      return
    }

    const config: FieldConfig = {}
    if (type === 'number') {
      config.format = numFormat === 'text' ? 'number' : numFormat
      config.precision = Math.max(0, Math.min(4, Number(precision) || 0))
      if (config.format === 'currency') config.currency = currency || '¥'
    } else if (type === 'select' || type === 'multi_select') {
      config.options = options
        .filter((o) => o.label.trim() !== '')
        .map((o) => ({ ...o, label: o.label.trim() }))
    } else if (type === 'formula') {
      config.expression = expression.trim()
      config.format = numFormat
      config.precision = Math.max(0, Math.min(4, Number(precision) || 0))
      if (numFormat === 'currency') config.currency = currency || '¥'
    } else if (type === 'date') {
      config.include_time = false
    } else if (type === 'member') {
      config.multiple = true
    }

    setSaving(true)
    try {
      await onSubmit({
        name: trimmedName,
        type,
        config,
        width: Math.max(96, Math.min(480, Number(width) || 160)),
      })
      onClose()
    } finally {
      setSaving(false)
    }
  }

  const fieldTypeOptions = ALL_FIELD_TYPES.map((ft) => ({
    value: ft,
    label: t(`field_${ft}`),
  }))

  const formatOptions = [
    { value: 'number', label: t('format_number') },
    { value: 'currency', label: t('format_currency') },
    { value: 'percent', label: t('format_percent') },
    ...(type === 'formula'
      ? [{ value: 'text', label: t('format_text') }]
      : []),
  ]

  const precisionOptions = ['0', '1', '2', '3', '4'].map((n) => ({
    value: n,
    label: n,
  }))

  const currencyOptions = [
    { value: '¥', label: '¥ (CNY)' },
    { value: '$', label: '$ (USD)' },
    { value: '€', label: '€ (EUR)' },
  ]

  const colorOptions = OPTION_COLORS.map((c) => ({
    value: c,
    label: c.toUpperCase(),
  }))

  const canSubmit =
    Boolean(name.trim()) &&
    !saving &&
    (type !== 'formula' || Boolean(formulaDiagnostics?.valid))

  return (
    <AnimatedDrawer
      open={open}
      onClose={onClose}
      title={isEdit ? t('editField') : t('addField')}
      widthClass={type === 'formula' ? 'md:max-w-2xl' : 'md:max-w-lg'}
      headerRight={
        type === 'formula' ? (
          <span className="inline-flex items-center gap-1 rounded-full bg-[var(--primary-soft)] px-2 py-0.5 text-[11px] font-medium text-[var(--primary-text)]">
            <Cpu className="h-3 w-3" />
            <span>
              {engineMode === 'wasm-gc' ? t('engineWasm') : t('engineJs')}
            </span>
          </span>
        ) : null
      }
      footer={
        <>
          <button
            type="button"
            onClick={onClose}
            className="h-10 pointer-coarse:h-10 rounded-[10px] md:rounded-lg pointer-coarse:rounded-[10px] bg-[var(--fill-button)] px-4 text-sm font-medium text-[var(--text)] hover:bg-[var(--fill-button-hover)] md:h-8 md:text-[13px]"
          >
            {t('cancel')}
          </button>
          <button
            type="button"
            disabled={!canSubmit}
            onClick={() => void handleSave()}
            className="h-10 pointer-coarse:h-10 rounded-[10px] md:rounded-lg pointer-coarse:rounded-[10px] bg-[var(--brand)] px-4 text-sm font-medium text-white tb-hover-primary disabled:opacity-50 md:h-8 md:text-[13px]"
          >
            {saving ? t('saving') : t('save')}
          </button>
        </>
      }
    >
      <div className="space-y-4">
        {/* Name + Type */}
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div className="space-y-1.5">
            <label className="text-xs font-medium text-[var(--text-2)]">
              {t('fieldName')}
            </label>
            <input
              type="text"
              className="tb-input"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder={t('fieldNamePlaceholder')}
            />
          </div>

          <div className="space-y-1.5">
            <label className="text-xs font-medium text-[var(--text-2)]">
              {t('fieldType')}
            </label>
            <AppSelect
              value={type}
              onValueChange={(v) => setType(v as FieldType)}
              options={fieldTypeOptions}
              disabled={isPrimary}
            />
          </div>
        </div>

        {/* Number / Formula Format Config */}
        {(type === 'number' || type === 'formula') && (
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
            <div className="space-y-1.5">
              <label className="text-xs font-medium text-[var(--text-2)]">
                {t('numberFormat')}
              </label>
              <AppSelect
                value={numFormat}
                onValueChange={(v) =>
                  setNumFormat(
                    v as 'number' | 'currency' | 'percent' | 'text',
                  )
                }
                options={formatOptions}
              />
            </div>

            {numFormat !== 'text' && (
              <div className="space-y-1.5">
                <label className="text-xs font-medium text-[var(--text-2)]">
                  {t('precision')}
                </label>
                <AppSelect
                  value={precision}
                  onValueChange={setPrecision}
                  options={precisionOptions}
                />
              </div>
            )}

            {numFormat === 'currency' && (
              <div className="space-y-1.5">
                <label className="text-xs font-medium text-[var(--text-2)]">
                  {t('currencySymbol')}
                </label>
                <AppSelect
                  value={currency}
                  onValueChange={setCurrency}
                  options={currencyOptions}
                />
              </div>
            )}
          </div>
        )}

        {/* Select / Multi-Select Options Editor */}
        {(type === 'select' || type === 'multi_select') && (
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <label className="text-xs font-medium text-[var(--text-2)]">
                {t('optionsConfig')}
              </label>
              <button
                type="button"
                onClick={addOption}
                className="inline-flex items-center gap-1 rounded-lg bg-[var(--fill)] px-2.5 py-1 text-xs font-medium text-[var(--text)] hover:bg-[var(--fill-hover)]"
              >
                <Plus className="h-3.5 w-3.5" />
                <span>{t('addOption')}</span>
              </button>
            </div>
            <div className="space-y-2 rounded-xl bg-[var(--fill-subtle)] p-2.5">
              {options.map((opt) => {
                const pal = getOptionColorStyle(opt.color)
                return (
                  <div key={opt.id} className="flex items-center gap-2">
                    <span
                      className="h-3 w-3 shrink-0 rounded-full"
                      style={{ backgroundColor: pal.dot }}
                    />
                    <input
                      type="text"
                      className="tb-input flex-1"
                      value={opt.label}
                      onChange={(e) =>
                        updateOption(opt.id, { label: e.target.value })
                      }
                      placeholder={t('optionPlaceholder')}
                    />
                    <AppSelect
                      variant="compact"
                      className="w-24 shrink-0"
                      value={opt.color}
                      onValueChange={(v) =>
                        updateOption(opt.id, { color: v as OptionColor })
                      }
                      options={colorOptions}
                    />
                    <button
                      type="button"
                      onClick={() => removeOption(opt.id)}
                      className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-[var(--text-3)] hover:bg-[var(--danger-soft)] hover:text-[var(--danger-text)]"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                )
              })}
            </div>
          </div>
        )}

        {/* Interactive MoonBit Formula Editor */}
        {type === 'formula' && (
          <div className="space-y-3">
            <div className="space-y-1.5">
              <div className="flex items-center justify-between gap-2">
                <label className="flex items-center gap-1.5 text-xs font-medium text-[var(--text-2)]">
                  <Sigma className="h-3.5 w-3.5 text-[var(--primary-text)]" />
                  <span>{t('formulaExpression')}</span>
                </label>
                <button
                  type="button"
                  onClick={handleAIFormula}
                  className="inline-flex h-6 items-center gap-1 rounded-full bg-[var(--primary-soft)] px-2.5 text-[11px] font-medium text-[var(--primary-text)] transition hover:bg-[var(--primary-soft-hover)]"
                >
                  <Sparkles className="h-3 w-3" />
                  <span>{t('aiWriteFormula')}</span>
                </button>
              </div>
              <textarea
                ref={exprRef}
                className="tb-textarea font-mono text-[13px]"
                rows={3}
                value={expression}
                onChange={(e) => setExpression(e.target.value)}
                placeholder={t('formulaPlaceholder')}
              />
            </div>

            {/* Clickable {Field} chips */}
            {availableRefFields.length > 0 && (
              <div className="space-y-1.5">
                <div className="text-[11px] font-medium text-[var(--text-3)]">
                  {t('insertField')}
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {availableRefFields.map((f) => (
                    <button
                      key={f.id}
                      type="button"
                      onClick={() => insertIntoFormula(`{${f.name}}`)}
                      className="inline-flex items-center gap-1 rounded-full bg-[var(--fill)] px-2.5 py-1 text-xs font-medium text-[var(--text)] transition hover:bg-[var(--primary-soft)] hover:text-[var(--primary-text)]"
                    >
                      <span>{`{${f.name}}`}</span>
                    </button>
                  ))}
                </div>
              </div>
            )}

            {/* Live Validation & Sample Row Preview */}
            {formulaDiagnostics && expression.trim() !== '' && (
              <div
                className={`space-y-2 rounded-xl p-3 text-xs ${
                  formulaDiagnostics.valid
                    ? 'bg-[var(--primary-soft)]/70'
                    : 'bg-[var(--danger-soft)]'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5 font-medium">
                    {formulaDiagnostics.valid ? (
                      <>
                        <CheckCircle2 className="h-4 w-4 shrink-0 text-[var(--primary-text)]" />
                        <span className="text-[var(--primary-text)]">
                          {t('formulaValid')}
                        </span>
                      </>
                    ) : (
                      <>
                        <AlertCircle className="h-4 w-4 shrink-0 text-[var(--danger-text)]" />
                        <span className="text-[var(--danger-text)]">
                          {t('formulaInvalid')}
                        </span>
                      </>
                    )}
                  </div>

                  {formulaDiagnostics.valid && formulaDiagnostics.preview && (
                    <div className="flex items-center gap-1.5 font-mono">
                      <span className="text-[11px] text-[var(--text-2)]">
                        {t('formulaPreview')}:
                      </span>
                      {formulaDiagnostics.preview.ok ? (
                        <span className="rounded-md bg-[var(--block)] px-2 py-0.5 font-semibold text-[var(--primary-text)]">
                          {typeof formulaDiagnostics.preview.value === 'number'
                            ? formatNumberValue(
                                formulaDiagnostics.preview.value,
                                {
                                  format: numFormat,
                                  precision: Number(precision) || 0,
                                  currency,
                                },
                              )
                            : String(formulaDiagnostics.preview.value ?? '—')}
                        </span>
                      ) : (
                        <span className="text-[var(--danger-text)]">
                          {formulaDiagnostics.preview.error?.message}
                        </span>
                      )}
                    </div>
                  )}
                </div>

                {formulaDiagnostics.cycleError && (
                  <div className="text-[11px] text-[var(--danger-text)]">
                    {formulaDiagnostics.cycleError}
                  </div>
                )}

                {formulaDiagnostics.errors.length > 0 && (
                  <ul className="space-y-0.5 text-[11px] text-[var(--danger-text)]">
                    {formulaDiagnostics.errors.map((err, i) => (
                      <li key={i}>• {err.message}</li>
                    ))}
                  </ul>
                )}

                {formulaDiagnostics.dependencies.length > 0 && (
                  <div className="flex flex-wrap items-center gap-1 text-[11px] text-[var(--text-2)]">
                    <span>{t('formulaDeps')}:</span>
                    {formulaDiagnostics.dependencies.map((d) => (
                      <span
                        key={d}
                        className="rounded bg-[var(--block)] px-1.5 py-0.5 font-mono"
                      >
                        {d}
                      </span>
                    ))}
                  </div>
                )}
              </div>
            )}

            {/* Searchable MoonBit Built-in Functions Reference */}
            <div className="space-y-2 rounded-xl bg-[var(--fill-subtle)] p-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs font-semibold text-[var(--text)]">
                  {t('formulaFunctions', { n: functions.length })}
                </span>
                <div className="relative w-48">
                  <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3 w-3 -translate-y-1/2 text-[var(--text-3)]" />
                  <input
                    type="text"
                    className="h-7 w-full rounded-full bg-[var(--block)] pl-7 pr-2.5 text-xs text-[var(--text)] outline-none focus:ring-1 focus:ring-[var(--brand)]"
                    value={fnQuery}
                    onChange={(e) => setFnQuery(e.target.value)}
                    placeholder={t('searchFunctions')}
                  />
                </div>
              </div>

              <div className="grid max-h-44 grid-cols-1 gap-1.5 overflow-y-auto sm:grid-cols-2">
                {filteredFunctions.map((fn) => (
                  <button
                    key={fn.name}
                    type="button"
                    onClick={() => insertIntoFormula(`${fn.name}()`)}
                    className="rounded-lg bg-[var(--block)] p-2 text-left transition tb-hover-block"
                  >
                    <div className="flex items-center justify-between gap-1">
                      <span className="font-mono text-xs font-semibold text-[var(--primary-text)]">
                        {fn.name}
                      </span>
                      <span className="rounded bg-[var(--fill)] px-1.5 py-0.5 text-[10px] text-[var(--text-3)]">
                        {fn.category}
                      </span>
                    </div>
                    <div className="mt-0.5 truncate font-mono text-[10px] text-[var(--text-3)]">
                      {fn.signature}
                    </div>
                    <div className="mt-0.5 line-clamp-1 text-[11px] text-[var(--text-2)]">
                      {fn.description}
                    </div>
                  </button>
                ))}
              </div>
            </div>
          </div>
        )}

        {/* Column Width */}
        <div className="space-y-1.5">
          <label className="text-xs font-medium text-[var(--text-2)]">
            {t('fieldWidth')}
          </label>
          <input
            type="number"
            min={96}
            max={480}
            className="tb-input w-32 tabular-nums"
            value={width}
            onChange={(e) => setWidth(e.target.value)}
          />
        </div>
      </div>
    </AnimatedDrawer>
  )
}
