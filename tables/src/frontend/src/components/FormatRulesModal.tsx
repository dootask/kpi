import { useEffect, useMemo, useRef, useState } from 'react'
import {
  AlertCircle,
  CheckCircle2,
  Edit3,
  Palette,
  Plus,
  Sigma,
  Trash2,
} from 'lucide-react'
import { AppSelect } from '@/components/ui/AppSelect'
import { AnimatedDrawer } from '@/components/ui/ModalShell'
import { confirmAction } from '@/lib/dootask'
import {
  FORMAT_RULE_STYLES,
  getFormatRulePalette,
} from '@/lib/format'
import {
  buildRowContextByFieldName,
  evalFormula,
  validateFormula,
} from '@/lib/formula-engine'
import { useLocale } from '@/lib/i18n'
import type {
  Field,
  FormatRule,
  FormatRuleStyle,
  TableRecord,
} from '@/lib/types'

interface FormatRulesModalProps {
  open: boolean
  fields: Field[]
  rules: FormatRule[]
  sampleRecord: TableRecord | null
  onClose: () => void
  onSaveRules: (nextRules: FormatRule[]) => Promise<void>
}

interface DraftRule {
  id: string | null
  name: string
  expression: string
  target_field_id: string
  style: FormatRuleStyle
  enabled: boolean
}

function createEmptyDraft(): DraftRule {
  return {
    id: null,
    name: '',
    expression: '',
    target_field_id: '',
    style: 'amber',
    enabled: true,
  }
}

export function FormatRulesModal({
  open,
  fields,
  rules,
  sampleRecord,
  onClose,
  onSaveRules,
}: FormatRulesModalProps) {
  const { t } = useLocale()
  const exprRef = useRef<HTMLTextAreaElement>(null)
  const [localRules, setLocalRules] = useState<FormatRule[]>([])
  const [editingDraft, setEditingDraft] = useState<DraftRule | null>(null)
  const [saving, setSaving] = useState(false)

  useEffect(() => {
    if (!open) return
    setLocalRules(rules.map((r) => ({ ...r })))
    setEditingDraft(null)
  }, [open, rules])

  const fieldNames = useMemo(() => fields.map((f) => f.name), [fields])
  const fieldById = useMemo(
    () => new Map(fields.map((f) => [f.id, f])),
    [fields],
  )

  const targetOptions = useMemo(
    () => [
      { value: '', label: t('formatRuleEntireRow') },
      ...fields.map((f) => ({ value: f.id, label: f.name })),
    ],
    [fields, t],
  )

  const draftDiagnostics = useMemo(() => {
    if (!editingDraft) return null
    const trimmed = editingDraft.expression.trim()
    if (!trimmed) {
      return {
        valid: false,
        errors: [] as Array<{ code: string; message: string }>,
        matched: null as boolean | null,
      }
    }
    const validation = validateFormula(trimmed, fieldNames)
    let matched: boolean | null = null
    if (validation.valid && sampleRecord) {
      const ctx = buildRowContextByFieldName(fields, sampleRecord.cells)
      for (const f of fields) {
        if (f.type === 'formula') {
          const c = sampleRecord.computed[f.id]
          if (c && c.ok) ctx[f.name] = c.value
        }
      }
      const res = evalFormula(trimmed, ctx)
      if (res.ok) {
        matched = Boolean(
          res.value !== null &&
            res.value !== undefined &&
            res.value !== false &&
            res.value !== 0 &&
            res.value !== '',
        )
      }
    }
    return {
      valid: validation.valid,
      errors: validation.errors,
      matched,
    }
  }, [editingDraft, fieldNames, fields, sampleRecord])

  function insertFieldChip(fieldName: string) {
    if (!editingDraft) return
    const snippet = `{${fieldName}}`
    const el = exprRef.current
    if (!el) {
      setEditingDraft((prev) =>
        prev ? { ...prev, expression: `${prev.expression}${snippet}` } : prev,
      )
      return
    }
    const start = el.selectionStart ?? editingDraft.expression.length
    const end = el.selectionEnd ?? editingDraft.expression.length
    const next =
      editingDraft.expression.slice(0, start) +
      snippet +
      editingDraft.expression.slice(end)
    setEditingDraft((prev) => (prev ? { ...prev, expression: next } : prev))
    window.requestAnimationFrame(() => {
      el.focus()
      const pos = start + snippet.length
      el.setSelectionRange(pos, pos)
    })
  }

  async function persistRules(nextRules: FormatRule[]) {
    setLocalRules(nextRules)
    setSaving(true)
    try {
      await onSaveRules(nextRules)
    } finally {
      setSaving(false)
    }
  }

  async function handleCommitDraft() {
    if (!editingDraft) return
    const expr = editingDraft.expression.trim()
    if (!expr || (draftDiagnostics && !draftDiagnostics.valid)) return

    const rule: FormatRule = {
      id:
        editingDraft.id ??
        `rule_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
      name:
        editingDraft.name.trim() ||
        (editingDraft.target_field_id
          ? fieldById.get(editingDraft.target_field_id)?.name ?? expr.slice(0, 24)
          : expr.slice(0, 24)),
      expression: expr,
      target_field_id: editingDraft.target_field_id || null,
      style: editingDraft.style,
      enabled: editingDraft.enabled,
    }

    const next = editingDraft.id
      ? localRules.map((r) => (r.id === editingDraft.id ? rule : r))
      : [...localRules, rule]

    await persistRules(next)
    setEditingDraft(null)
  }

  function handleToggleRule(id: string) {
    const next = localRules.map((r) =>
      r.id === id ? { ...r, enabled: !r.enabled } : r,
    )
    void persistRules(next)
  }

  async function handleDeleteRule(id: string) {
    const rule = localRules.find((r) => r.id === id)
    const ok = await confirmAction({
      title: t('delete'),
      content: rule?.name || t('formatRulesTitle'),
      okType: 'danger',
    })
    if (!ok) return
    const next = localRules.filter((r) => r.id !== id)
    void persistRules(next)
    if (editingDraft?.id === id) setEditingDraft(null)
  }

  function startEdit(rule: FormatRule) {
    setEditingDraft({
      id: rule.id,
      name: rule.name,
      expression: rule.expression,
      target_field_id: rule.target_field_id ?? '',
      style: rule.style,
      enabled: rule.enabled,
    })
  }

  return (
    <AnimatedDrawer
      open={open}
      onClose={onClose}
      title={t('formatRulesTitle')}
      widthClass="md:max-w-2xl"
      footer={
        editingDraft ? (
          <>
            <button
              type="button"
              onClick={() => setEditingDraft(null)}
              className="h-10 pointer-coarse:h-10 rounded-[10px] md:rounded-lg pointer-coarse:rounded-[10px] bg-[var(--fill-button)] px-4 text-sm font-medium text-[var(--text)] hover:bg-[var(--fill-button-hover)] md:h-8 md:text-[13px]"
            >
              {t('cancel')}
            </button>
            <button
              type="button"
              disabled={
                saving ||
                !editingDraft.expression.trim() ||
                Boolean(draftDiagnostics && !draftDiagnostics.valid)
              }
              onClick={() => void handleCommitDraft()}
              className="h-10 pointer-coarse:h-10 rounded-[10px] md:rounded-lg pointer-coarse:rounded-[10px] bg-[var(--brand)] px-4 text-sm font-medium text-white tb-hover-primary disabled:opacity-50 md:h-8 md:text-[13px]"
            >
              {saving ? t('saving') : t('save')}
            </button>
          </>
        ) : (
          <button
            type="button"
            onClick={onClose}
            className="h-10 pointer-coarse:h-10 rounded-[10px] md:rounded-lg pointer-coarse:rounded-[10px] bg-[var(--fill-button)] px-4 text-sm font-medium text-[var(--text)] hover:bg-[var(--fill-button-hover)] md:h-8 md:text-[13px]"
          >
            {t('close')}
          </button>
        )
      }
    >
      <div className="space-y-4">
        {/* Existing Rules List */}
        {localRules.length === 0 && !editingDraft ? (
          <div className="flex flex-col items-center justify-center rounded-2xl bg-[var(--fill-subtle)] px-6 py-8 text-center">
            <Palette className="h-7 w-7 text-[var(--text-3)]" />
            <p className="mt-2 text-xs text-[var(--text-2)]">
              {t('formatRulesEmpty')}
            </p>
            <button
              type="button"
              onClick={() => setEditingDraft(createEmptyDraft())}
              className="mt-4 inline-flex h-8 items-center gap-1.5 rounded-full bg-[var(--brand)] px-4 text-xs font-medium text-white tb-hover-primary"
            >
              <Plus className="h-3.5 w-3.5" />
              <span>{t('formatRuleAdd')}</span>
            </button>
          </div>
        ) : (
          <div className="space-y-2">
            {localRules.map((rule) => {
              const palette = getFormatRulePalette(rule.style)
              const targetLabel = rule.target_field_id
                ? fieldById.get(rule.target_field_id)?.name ??
                  rule.target_field_id
                : t('formatRuleEntireRow')
              return (
                <div
                  key={rule.id}
                  className="flex items-center justify-between gap-3 rounded-xl border border-[var(--separator)] p-3 transition"
                  style={{
                    backgroundColor: rule.enabled
                      ? palette.bg
                      : 'var(--fill-subtle)',
                  }}
                >
                  <div className="min-w-0 flex-1 space-y-1">
                    <div className="flex items-center gap-2">
                      <span
                        className="h-2.5 w-2.5 shrink-0 rounded-full"
                        style={{ backgroundColor: palette.dot }}
                      />
                      <span
                        className={`truncate text-[13px] font-semibold ${
                          rule.enabled
                            ? 'text-[var(--text)]'
                            : 'text-[var(--text-3)] line-through'
                        }`}
                      >
                        {rule.name}
                      </span>
                      <span className="shrink-0 rounded-full bg-[var(--block)]/80 px-2 py-0.5 text-[11px] text-[var(--text-2)]">
                        {targetLabel}
                      </span>
                    </div>
                    <div className="truncate font-mono text-[11px] text-[var(--text-2)]">
                      = {rule.expression}
                    </div>
                  </div>

                  <div className="flex shrink-0 items-center gap-1.5">
                    <button
                      type="button"
                      role="switch"
                      aria-checked={rule.enabled}
                      onClick={() => handleToggleRule(rule.id)}
                      className="tb-switch"
                    />
                    <button
                      type="button"
                      onClick={() => startEdit(rule)}
                      title={t('edit')}
                      className="flex h-7 w-7 items-center justify-center rounded-lg text-[var(--text-2)] hover:bg-[var(--block)]/70 hover:text-[var(--text)]"
                    >
                      <Edit3 className="h-3.5 w-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => handleDeleteRule(rule.id)}
                      title={t('delete')}
                      className="flex h-7 w-7 items-center justify-center rounded-lg text-[var(--text-2)] hover:bg-[var(--danger-soft)] hover:text-[var(--danger-text)]"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
              )
            })}

            {!editingDraft && (
              <button
                type="button"
                onClick={() => setEditingDraft(createEmptyDraft())}
                className="inline-flex h-8 items-center gap-1.5 rounded-full bg-[var(--fill)] px-3.5 text-xs font-medium text-[var(--text)] transition hover:bg-[var(--fill-hover)]"
              >
                <Plus className="h-3.5 w-3.5" />
                <span>{t('formatRuleAdd')}</span>
              </button>
            )}
          </div>
        )}

        {/* Create / Edit Rule Editor */}
        {editingDraft && (
          <div className="space-y-3.5 rounded-2xl border border-[var(--separator)] bg-[var(--block-2)] p-4">
            <div className="text-xs font-semibold text-[var(--text)]">
              {editingDraft.id ? t('formatRuleEdit') : t('formatRuleAdd')}
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div className="space-y-1.5">
                <label className="text-xs font-medium text-[var(--text-2)]">
                  {t('formatRuleName')}
                </label>
                <input
                  type="text"
                  className="tb-input"
                  value={editingDraft.name}
                  onChange={(e) =>
                    setEditingDraft((prev) =>
                      prev ? { ...prev, name: e.target.value } : prev,
                    )
                  }
                  placeholder={t('formatRuleNamePlaceholder')}
                />
              </div>

              <div className="space-y-1.5">
                <label className="text-xs font-medium text-[var(--text-2)]">
                  {t('formatRuleTarget')}
                </label>
                <AppSelect
                  value={editingDraft.target_field_id}
                  onValueChange={(v) =>
                    setEditingDraft((prev) =>
                      prev ? { ...prev, target_field_id: v } : prev,
                    )
                  }
                  options={targetOptions}
                />
              </div>
            </div>

            {/* Color style chips */}
            <div className="space-y-1.5">
              <label className="text-xs font-medium text-[var(--text-2)]">
                {t('formatRuleStyle')}
              </label>
              <div className="flex flex-wrap items-center gap-2">
                {FORMAT_RULE_STYLES.map((style) => {
                  const pal = getFormatRulePalette(style)
                  const selected = editingDraft.style === style
                  return (
                    <button
                      key={style}
                      type="button"
                      onClick={() =>
                        setEditingDraft((prev) =>
                          prev ? { ...prev, style } : prev,
                        )
                      }
                      style={{ backgroundColor: pal.bg, color: pal.text }}
                      className={`inline-flex h-8 items-center gap-1.5 rounded-full px-3 text-xs font-medium transition ${
                        selected
                          ? 'ring-2 ring-[var(--brand)] ring-offset-1 ring-offset-[var(--block-2)]'
                          : 'opacity-80 hover:opacity-100'
                      }`}
                    >
                      <span
                        className="h-2.5 w-2.5 rounded-full"
                        style={{ backgroundColor: pal.dot }}
                      />
                      <span>{t(`formatStyle_${style}`)}</span>
                    </button>
                  )
                })}
              </div>
            </div>

            {/* MoonBit boolean expression */}
            <div className="space-y-1.5">
              <label className="flex items-center gap-1.5 text-xs font-medium text-[var(--text-2)]">
                <Sigma className="h-3.5 w-3.5 text-[var(--primary-text)]" />
                <span>{t('formatRuleExpr')}</span>
              </label>
              <textarea
                ref={exprRef}
                rows={2}
                className="tb-textarea font-mono text-[13px]"
                value={editingDraft.expression}
                onChange={(e) =>
                  setEditingDraft((prev) =>
                    prev ? { ...prev, expression: e.target.value } : prev,
                  )
                }
                placeholder={t('formatRuleExprPlaceholder')}
              />
            </div>

            {/* Clickable {Field} chips */}
            {fields.length > 0 && (
              <div className="space-y-1">
                <div className="text-[11px] text-[var(--text-3)]">
                  {t('insertField')}
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {fields.map((f) => (
                    <button
                      key={f.id}
                      type="button"
                      onClick={() => insertFieldChip(f.name)}
                      className="rounded-full bg-[var(--block)] px-2.5 py-1 text-xs font-medium text-[var(--text)] transition hover:bg-[var(--primary-soft)] hover:text-[var(--primary-text)]"
                    >
                      {`{${f.name}}`}
                    </button>
                  ))}
                </div>
              </div>
            )}

            {/* Live validation feedback */}
            {draftDiagnostics && editingDraft.expression.trim() !== '' && (
              <div
                className={`space-y-1 rounded-xl p-2.5 text-xs ${
                  draftDiagnostics.valid
                    ? 'bg-[var(--primary-soft)]/70'
                    : 'bg-[var(--danger-soft)]'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5 font-medium">
                    {draftDiagnostics.valid ? (
                      <>
                        <CheckCircle2 className="h-3.5 w-3.5 text-[var(--primary-text)]" />
                        <span className="text-[var(--primary-text)]">
                          {t('formulaValid')}
                        </span>
                      </>
                    ) : (
                      <>
                        <AlertCircle className="h-3.5 w-3.5 text-[var(--danger-text)]" />
                        <span className="text-[var(--danger-text)]">
                          {t('formulaInvalid')}
                        </span>
                      </>
                    )}
                  </div>
                  {draftDiagnostics.valid &&
                    draftDiagnostics.matched !== null && (
                      <span className="rounded-md bg-[var(--block)] px-2 py-0.5 font-mono text-[11px] text-[var(--text-2)]">
                        {t('formulaPreview')}:{' '}
                        <strong
                          className={
                            draftDiagnostics.matched
                              ? 'text-[var(--primary-text)]'
                              : 'text-[var(--text-3)]'
                          }
                        >
                          {draftDiagnostics.matched ? 'TRUE' : 'FALSE'}
                        </strong>
                      </span>
                    )}
                </div>
                {draftDiagnostics.errors.length > 0 && (
                  <ul className="space-y-0.5 text-[11px] text-[var(--danger-text)]">
                    {draftDiagnostics.errors.map((err, i) => (
                      <li key={i}>• {err.message}</li>
                    ))}
                  </ul>
                )}
              </div>
            )}
          </div>
        )}
      </div>
    </AnimatedDrawer>
  )
}
