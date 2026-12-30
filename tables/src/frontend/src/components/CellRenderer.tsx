import { useEffect, useRef, useState } from 'react'
import {
  AlertCircle,
  Check,
  ExternalLink,
  ImagePlus,
  Plus,
  Sigma,
  UserPlus,
  X,
} from 'lucide-react'
import { Popover } from 'radix-ui'
import { MemberChip, OptionPill, TaskBadge } from '@/components/ui/Badge'
import {
  pickDooTaskImage,
  pickDooTaskUsers,
  previewDooTaskImages,
  showToast,
  useDooTask,
} from '@/lib/dootask'
import {
  formatNumberValue,
  normalizeImageRefs,
  resolveSelectOption,
} from '@/lib/format'
import { overlayCollisionPadding } from '@/lib/host-layout'
import { useLocale } from '@/lib/i18n'
import type {
  CellValue,
  Field,
  ImageRef,
  MemberRef,
  TableRecord,
  TaskRef,
} from '@/lib/types'

export type CellEditCommitDirection = 'down' | 'next' | 'prev' | 'stay'

interface CellRendererProps {
  field: Field
  record: TableRecord
  onCommit: (fieldId: string, value: CellValue) => void
  mode?: 'grid' | 'drawer'
  readOnly?: boolean
  autoFocus?: boolean
  onAutoFocusConsumed?: () => void
  /** Controlled inline editing trigger from TableGridView keyboard navigation */
  externalEditTrigger?: number
  externalInitialChar?: string | null
  onEditingChange?: (editing: boolean) => void
  onEditNavigate?: (dir: CellEditCommitDirection) => void
}

export function CellRenderer({
  field,
  record,
  onCommit,
  mode = 'grid',
  readOnly = false,
  autoFocus = false,
  onAutoFocusConsumed,
  externalEditTrigger,
  externalInitialChar,
  onEditingChange,
  onEditNavigate,
}: CellRendererProps) {
  const { t } = useLocale()
  const { hosted } = useDooTask()
  const [editing, setEditing] = useState(false)
  const [draft, setDraft] = useState('')
  const inputRef = useRef<HTMLInputElement>(null)
  const lastTriggerRef = useRef<number>(externalEditTrigger ?? 0)
  const committedViaKeyRef = useRef(false)

  const rawValue = record.cells[field.id]

  function enterEdit(initialValue?: string) {
    if (readOnly) return
    committedViaKeyRef.current = false
    setDraft(
      initialValue !== undefined
        ? initialValue
        : rawValue !== null && rawValue !== undefined
          ? String(rawValue)
          : '',
    )
    setEditing(true)
    onEditingChange?.(true)
  }

  function exitEdit() {
    setEditing(false)
    onEditingChange?.(false)
  }

  useEffect(() => {
    if (
      !readOnly &&
      autoFocus &&
      mode === 'grid' &&
      (field.type === 'text' || field.type === 'number' || field.type === 'url')
    ) {
      enterEdit()
      onAutoFocusConsumed?.()
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [autoFocus, mode, field.type, readOnly])

  useEffect(() => {
    if (
      !readOnly &&
      mode === 'grid' &&
      externalEditTrigger &&
      externalEditTrigger !== lastTriggerRef.current &&
      (field.type === 'text' ||
        field.type === 'number' ||
        field.type === 'url' ||
        field.type === 'date')
    ) {
      lastTriggerRef.current = externalEditTrigger
      enterEdit(externalInitialChar ?? undefined)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [externalEditTrigger, externalInitialChar, field.type, mode, readOnly])

  useEffect(() => {
    if (editing && inputRef.current) {
      inputRef.current.focus()
      if (externalInitialChar) {
        const len = inputRef.current.value.length
        inputRef.current.setSelectionRange(len, len)
      } else {
        inputRef.current.select()
      }
    }
  }, [editing, externalInitialChar])

  // 1. Formula column (read-only live computed cell with error tooltip)
  if (field.type === 'formula') {
    const comp = record.computed[field.id]
    if (!comp) {
      return <span className="text-xs text-[var(--text-4)]">—</span>
    }
    if (!comp.ok) {
      return (
        <div
          className="inline-flex max-w-full items-center gap-1 rounded-md bg-[var(--danger-soft)] px-2 py-0.5 text-xs text-[var(--danger-text)]"
          title={`${t('formulaErrorPrefix')}: ${comp.error.code} - ${comp.error.message}`}
        >
          <AlertCircle className="h-3.5 w-3.5 shrink-0" />
          <span className="truncate font-mono text-[11px]">
            #{comp.error.code}
          </span>
        </div>
      )
    }

    const val = comp.value
    let formatted = '—'
    if (typeof val === 'number') {
      formatted = formatNumberValue(val, field.config)
    } else if (typeof val === 'boolean') {
      formatted = val ? 'TRUE' : 'FALSE'
    } else if (val !== null && val !== undefined && val !== '') {
      formatted = String(val)
    }

    return (
      <div
        className={`flex w-full items-center gap-1.5 ${
          typeof val === 'number' && mode === 'grid' ? 'justify-end' : ''
        }`}
        title={
          field.config.expression ? `= ${field.config.expression}` : undefined
        }
      >
        {mode === 'drawer' && (
          <Sigma className="h-3.5 w-3.5 shrink-0 text-[var(--primary-text)]" />
        )}
        <span
          className={`truncate text-[13px] font-medium tabular-nums ${
            val === null || val === ''
              ? 'text-[var(--text-4)]'
              : 'text-[var(--primary-text)]'
          }`}
        >
          {formatted}
        </span>
      </div>
    )
  }

  // 2. Checkbox
  if (field.type === 'checkbox') {
    const checked = Boolean(rawValue)
    return (
      <div
        className={`flex items-center ${mode === 'grid' ? 'justify-center' : ''}`}
      >
        <button
          type="button"
          role="checkbox"
          aria-checked={checked}
          disabled={readOnly}
          onClick={(e) => {
            if (readOnly) return
            e.stopPropagation()
            onCommit(field.id, !checked)
          }}
          className={`flex h-5 w-5 items-center justify-center rounded-md border transition ${
            checked
              ? 'border-[var(--brand)] bg-[var(--brand)] text-white'
              : 'border-[var(--fill-strong)] bg-[var(--block)] hover:border-[var(--brand)]'
          } ${readOnly ? 'cursor-default opacity-85' : ''}`}
        >
          {checked && <Check className="h-3.5 w-3.5 stroke-[2.5]" />}
        </button>
      </div>
    )
  }

  // 3. Single Select (Radix Popover picker, zero native select elements)
  if (field.type === 'select') {
    const options = field.config.options ?? []
    const currentOpt = resolveSelectOption(field, rawValue)
    const rawStr = rawValue ? String(rawValue) : ''

    if (readOnly) {
      return (
        <div className="flex w-full items-center">
          {currentOpt ? (
            <OptionPill label={currentOpt.label} color={currentOpt.color} />
          ) : rawStr ? (
            <OptionPill label={rawStr} color="gray" />
          ) : (
            <span className="text-xs text-[var(--text-4)]">—</span>
          )}
        </div>
      )
    }

    return (
      <Popover.Root>
        <Popover.Trigger asChild>
          <button
            type="button"
            className={`flex w-full items-center text-left outline-none ${
              mode === 'drawer'
                ? 'min-h-10 md:min-h-8 rounded-lg bg-[var(--fill)] px-2.5 py-1 hover:bg-[var(--fill-hover)]'
                : 'min-h-[28px] rounded-md px-1 -mx-1 hover:bg-[var(--fill-subtle)]'
            }`}
          >
            {currentOpt ? (
              <OptionPill label={currentOpt.label} color={currentOpt.color} />
            ) : rawStr ? (
              <OptionPill label={rawStr} color="gray" />
            ) : (
              <span className="text-xs text-[var(--text-4)]">
                {mode === 'drawer' ? t('field_select') : ''}
              </span>
            )}
          </button>
        </Popover.Trigger>
        <Popover.Portal>
          <Popover.Content
            align="start"
            sideOffset={4}
            collisionPadding={overlayCollisionPadding()}
            onClick={(e) => e.stopPropagation()}
            className="z-[85] w-48 rounded-xl bg-[var(--overlay)] p-1.5 text-[var(--text)] animate-in fade-in-0 zoom-in-95 duration-150"
            style={{ boxShadow: 'var(--overlay-shadow)' }}
          >
            <div className="max-h-56 space-y-0.5 overflow-y-auto">
              {rawStr && (
                <button
                  type="button"
                  onClick={() => onCommit(field.id, '')}
                  className="flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-xs text-[var(--text-3)] hover:bg-[var(--fill-hover)]"
                >
                  <X className="h-3 w-3" />
                  <span>{t('reset')}</span>
                </button>
              )}
              {options.map((opt) => {
                const selected =
                  currentOpt?.id === opt.id || rawStr === opt.label
                return (
                  <Popover.Close key={opt.id} asChild>
                    <button
                      type="button"
                      onClick={() => onCommit(field.id, opt.id)}
                      className="flex w-full items-center justify-between gap-2 rounded-lg px-2 py-1.5 text-left hover:bg-[var(--fill-hover)]"
                    >
                      <OptionPill
                        label={opt.label}
                        color={opt.color}
                        size="xs"
                      />
                      {selected && (
                        <Check className="h-3.5 w-3.5 shrink-0 text-[var(--primary-text)]" />
                      )}
                    </button>
                  </Popover.Close>
                )
              })}
            </div>
          </Popover.Content>
        </Popover.Portal>
      </Popover.Root>
    )
  }

  // 4. Multi Select (Popover multi-toggle)
  if (field.type === 'multi_select') {
    const options = field.config.options ?? []
    const currentVals = Array.isArray(rawValue) ? (rawValue as string[]) : []

    if (readOnly) {
      return (
        <div className="flex w-full flex-wrap items-center gap-1">
          {currentVals.length > 0 ? (
            currentVals.map((v) => {
              const opt = resolveSelectOption(field, v)
              return (
                <OptionPill
                  key={v}
                  label={opt?.label ?? v}
                  color={opt?.color ?? 'gray'}
                  size="xs"
                />
              )
            })
          ) : (
            <span className="text-xs text-[var(--text-4)]">—</span>
          )}
        </div>
      )
    }

    function toggleOpt(optId: string) {
      const exists = currentVals.includes(optId)
      const next = exists
        ? currentVals.filter((v) => v !== optId)
        : [...currentVals, optId]
      onCommit(field.id, next)
    }

    return (
      <Popover.Root>
        <Popover.Trigger asChild>
          <button
            type="button"
            className={`flex w-full flex-wrap items-center gap-1 text-left outline-none ${
              mode === 'drawer'
                ? 'min-h-10 md:min-h-8 rounded-lg bg-[var(--fill)] px-2.5 py-1.5 hover:bg-[var(--fill-hover)]'
                : 'min-h-[28px] rounded-md px-1 -mx-1 hover:bg-[var(--fill-subtle)]'
            }`}
          >
            {currentVals.length > 0 ? (
              currentVals.map((v) => {
                const opt = resolveSelectOption(field, v)
                return (
                  <OptionPill
                    key={v}
                    label={opt?.label ?? v}
                    color={opt?.color ?? 'gray'}
                    size="xs"
                  />
                )
              })
            ) : (
              <span className="text-xs text-[var(--text-4)]">
                {mode === 'drawer' ? t('field_multi_select') : ''}
              </span>
            )}
          </button>
        </Popover.Trigger>
        <Popover.Portal>
          <Popover.Content
            align="start"
            sideOffset={4}
            collisionPadding={overlayCollisionPadding()}
            onClick={(e) => e.stopPropagation()}
            className="z-[85] w-52 rounded-xl bg-[var(--overlay)] p-1.5 text-[var(--text)] animate-in fade-in-0 zoom-in-95 duration-150"
            style={{ boxShadow: 'var(--overlay-shadow)' }}
          >
            <div className="max-h-56 space-y-0.5 overflow-y-auto">
              {options.map((opt) => {
                const selected =
                  currentVals.includes(opt.id) ||
                  currentVals.includes(opt.label)
                return (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => toggleOpt(opt.id)}
                    className="flex w-full items-center justify-between gap-2 rounded-lg px-2 py-1.5 text-left hover:bg-[var(--fill-hover)]"
                  >
                    <OptionPill label={opt.label} color={opt.color} size="xs" />
                    {selected && (
                      <Check className="h-3.5 w-3.5 shrink-0 text-[var(--primary-text)]" />
                    )}
                  </button>
                )
              })}
            </div>
          </Popover.Content>
        </Popover.Portal>
      </Popover.Root>
    )
  }

  // 5. Image (thumbnails + previewDooTaskImages + pickDooTaskImage / URL popover)
  if (field.type === 'image') {
    const images = normalizeImageRefs(rawValue)
    return (
      <ImageCellEditor
        images={images}
        mode={mode}
        readOnly={readOnly}
        hosted={hosted}
        onCommit={(next) => onCommit(field.id, next)}
      />
    )
  }

  // 6. Member (DooTask native selectUsers + clickable avatar openUserCard)
  if (field.type === 'member') {
    const members = Array.isArray(rawValue) ? (rawValue as MemberRef[]) : []
    async function handlePick(e: React.MouseEvent) {
      e.stopPropagation()
      const picked = await pickDooTaskUsers({
        selected: members.map((m) => m.userid),
        max: field.config.multiple ? 20 : 1,
      })
      if (picked.status === 'unsupported') {
        await showToast('info', t('memberStandaloneHint'))
        return
      }
      if (picked.status === 'picked') {
        onCommit(field.id, picked.users)
      }
    }

    if (mode === 'drawer') {
      return (
        <div className="flex min-h-10 w-full min-w-0 items-center justify-between gap-2 rounded-[10px] bg-[var(--fill)] px-3 py-1.5 md:min-h-8 md:rounded-lg md:py-1">
          <div className="flex min-w-0 flex-1 flex-wrap items-center gap-1.5">
            {members.length > 0 ? (
              members.map((m) => <MemberChip key={m.userid} member={m} />)
            ) : (
              <span className="text-[13px] text-[var(--text-3)]">
                {t('noMember')}
              </span>
            )}
          </div>
          {!readOnly && (
            <button
              type="button"
              onClick={(e) => void handlePick(e)}
              className="inline-flex h-7 shrink-0 items-center gap-1 whitespace-nowrap rounded-lg bg-[var(--block)] px-2.5 text-xs font-medium text-[var(--text)] shadow-xs transition hover:bg-[var(--fill-hover)]"
              title={t('pickMember')}
            >
              <UserPlus className="h-3.5 w-3.5 shrink-0 text-[var(--primary-text)]" />
              <span>{t('pickMember')}</span>
            </button>
          )}
        </div>
      )
    }

    return (
      <div className="flex w-full min-w-0 flex-wrap items-center gap-1">
        {members.map((m) => (
          <MemberChip key={m.userid} member={m} compact />
        ))}
        {!readOnly && (
          <button
            type="button"
            onClick={(e) => void handlePick(e)}
            className="inline-flex h-6 shrink-0 items-center gap-1 whitespace-nowrap rounded-full bg-[var(--fill-subtle)] px-2 text-[11px] text-[var(--text-3)] transition hover:bg-[var(--fill-hover)] hover:text-[var(--text)]"
            title={t('pickMember')}
          >
            <UserPlus className="h-3 w-3 shrink-0" />
            {members.length === 0 && <span>{t('pickMember')}</span>}
          </button>
        )}
        {readOnly && members.length === 0 && (
          <span className="text-xs text-[var(--text-4)]">—</span>
        )}
      </div>
    )
  }

  // 7. Task (clickable badge opening DooTask task, or edit link in popover)
  if (field.type === 'task') {
    const task =
      rawValue && typeof rawValue === 'object' && !Array.isArray(rawValue)
        ? (rawValue as TaskRef)
        : null
    if (readOnly) {
      return task ? (
        <TaskBadge task={task} />
      ) : (
        <span className="text-xs text-[var(--text-4)]">—</span>
      )
    }
    return (
      <TaskCellEditor
        task={task}
        mode={mode}
        onCommit={(next) => onCommit(field.id, next)}
      />
    )
  }

  // 8. Date
  if (field.type === 'date') {
    const str = rawValue ? String(rawValue) : ''
    if (readOnly) {
      return (
        <div className="truncate text-[13px] tabular-nums text-[var(--text)]">
          {str ? str.slice(0, 10) : <span className="text-[var(--text-4)]">—</span>}
        </div>
      )
    }
    if (mode === 'drawer') {
      return (
        <input
          type="date"
          className="tb-input"
          value={str.slice(0, 10)}
          onChange={(e) => onCommit(field.id, e.target.value)}
        />
      )
    }
    if (editing) {
      return (
        <input
          ref={inputRef}
          type="date"
          className="tb-cell-input"
          value={draft.slice(0, 10)}
          onClick={(e) => e.stopPropagation()}
          onChange={(e) => setDraft(e.target.value)}
          onBlur={() => {
            if (committedViaKeyRef.current) return
            exitEdit()
            if (draft !== str) onCommit(field.id, draft)
          }}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault()
              e.stopPropagation()
              committedViaKeyRef.current = true
              exitEdit()
              if (draft !== str) onCommit(field.id, draft)
              onEditNavigate?.('down')
            } else if (e.key === 'Tab') {
              e.preventDefault()
              e.stopPropagation()
              committedViaKeyRef.current = true
              exitEdit()
              if (draft !== str) onCommit(field.id, draft)
              onEditNavigate?.(e.shiftKey ? 'prev' : 'next')
            } else if (e.key === 'Escape') {
              e.preventDefault()
              e.stopPropagation()
              committedViaKeyRef.current = true
              exitEdit()
              onEditNavigate?.('stay')
            }
          }}
        />
      )
    }
    return (
      <div
        onDoubleClick={(e) => {
          e.stopPropagation()
          enterEdit(str)
        }}
        className="flex h-full min-h-[26px] w-full cursor-text items-center truncate text-[13px] tabular-nums text-[var(--text)]"
      >
        {str ? str.slice(0, 10) : <span className="text-[var(--text-4)]" />}
      </div>
    )
  }

  // 9. URL
  if (field.type === 'url') {
    const str = rawValue ? String(rawValue) : ''
    if (readOnly) {
      return str ? (
        <a
          href={/^https?:\/\//i.test(str) ? str : `https://${str}`}
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex max-w-full items-center gap-1 truncate text-[13px] text-[var(--link)] underline decoration-[var(--link)]/40"
        >
          <span className="truncate">{str.replace(/^https?:\/\//i, '')}</span>
          <ExternalLink className="h-3 w-3 shrink-0" />
        </a>
      ) : (
        <span className="text-xs text-[var(--text-4)]">—</span>
      )
    }
    if (mode === 'drawer') {
      return (
        <div className="flex min-w-0 items-center gap-1.5">
          <input
            type="url"
            className="tb-input"
            defaultValue={str}
            placeholder={t('urlPlaceholder')}
            onBlur={(e) => {
              const next = e.target.value.trim()
              if (next !== str) onCommit(field.id, next)
            }}
          />
          {str && (
            <a
              href={/^https?:\/\//i.test(str) ? str : `https://${str}`}
              target="_blank"
              rel="noopener noreferrer"
              className="flex h-10 w-10 shrink-0 items-center justify-center rounded-[10px] bg-[var(--fill)] text-[var(--link)] hover:bg-[var(--fill-hover)] md:h-8 md:w-8 md:rounded-lg"
              title={t('copyLink')}
            >
              <ExternalLink className="h-3.5 w-3.5" />
            </a>
          )}
        </div>
      )
    }

    if (editing) {
      return (
        <input
          ref={inputRef}
          type="url"
          className="tb-cell-input"
          value={draft}
          placeholder={t('urlPlaceholder')}
          onClick={(e) => e.stopPropagation()}
          onChange={(e) => setDraft(e.target.value)}
          onBlur={() => {
            if (committedViaKeyRef.current) return
            exitEdit()
            if (draft.trim() !== str) onCommit(field.id, draft.trim())
          }}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault()
              e.stopPropagation()
              committedViaKeyRef.current = true
              exitEdit()
              if (draft.trim() !== str) onCommit(field.id, draft.trim())
              onEditNavigate?.('down')
            } else if (e.key === 'Tab') {
              e.preventDefault()
              e.stopPropagation()
              committedViaKeyRef.current = true
              exitEdit()
              if (draft.trim() !== str) onCommit(field.id, draft.trim())
              onEditNavigate?.(e.shiftKey ? 'prev' : 'next')
            } else if (e.key === 'Escape') {
              e.preventDefault()
              e.stopPropagation()
              committedViaKeyRef.current = true
              exitEdit()
              onEditNavigate?.('stay')
            }
          }}
        />
      )
    }

    return (
      <div
        onDoubleClick={(e) => {
          e.stopPropagation()
          enterEdit(str)
        }}
        className="flex h-full min-h-[26px] w-full cursor-text items-center justify-between gap-1.5"
      >
        {str ? (
          <>
            <span className="truncate text-[13px] text-[var(--link)] underline decoration-[var(--link)]/40">
              {str.replace(/^https?:\/\//i, '')}
            </span>
            <a
              href={/^https?:\/\//i.test(str) ? str : `https://${str}`}
              target="_blank"
              rel="noopener noreferrer"
              onClick={(e) => e.stopPropagation()}
              className="shrink-0 rounded p-0.5 text-[var(--text-3)] hover:bg-[var(--fill-hover)] hover:text-[var(--link)]"
            >
              <ExternalLink className="h-3 w-3" />
            </a>
          </>
        ) : (
          <span className="text-[var(--text-4)]" />
        )}
      </div>
    )
  }

  // 10. Number
  if (field.type === 'number') {
    const numVal =
      typeof rawValue === 'number' && Number.isFinite(rawValue)
        ? rawValue
        : null

    if (readOnly) {
      return (
        <div className="flex w-full items-center justify-end truncate text-[13px] tabular-nums text-[var(--text)]">
          {numVal !== null ? (
            formatNumberValue(numVal, field.config)
          ) : (
            <span className="text-[var(--text-4)]">—</span>
          )}
        </div>
      )
    }

    if (mode === 'drawer') {
      return (
        <input
          key={`${record.id}:${field.id}`}
          type="number"
          step="any"
          className="tb-input tabular-nums"
          value={numVal ?? ''}
          placeholder="0"
          onChange={(e) => {
            const raw = e.target.value.trim()
            const next = raw === '' ? null : Number(raw)
            if (next === null || Number.isFinite(next)) {
              onCommit(field.id, next)
            }
          }}
        />
      )
    }

    if (editing) {
      const commitNumber = () => {
        const trimmed = draft.trim()
        const next = trimmed === '' ? null : Number(trimmed)
        if (next !== numVal && (next === null || Number.isFinite(next))) {
          onCommit(field.id, next)
        }
      }
      return (
        <input
          ref={inputRef}
          type="number"
          step="any"
          className="tb-cell-input text-right tabular-nums"
          value={draft}
          onClick={(e) => e.stopPropagation()}
          onChange={(e) => setDraft(e.target.value)}
          onBlur={() => {
            if (committedViaKeyRef.current) return
            exitEdit()
            commitNumber()
          }}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault()
              e.stopPropagation()
              committedViaKeyRef.current = true
              exitEdit()
              commitNumber()
              onEditNavigate?.('down')
            } else if (e.key === 'Tab') {
              e.preventDefault()
              e.stopPropagation()
              committedViaKeyRef.current = true
              exitEdit()
              commitNumber()
              onEditNavigate?.(e.shiftKey ? 'prev' : 'next')
            } else if (e.key === 'Escape') {
              e.preventDefault()
              e.stopPropagation()
              committedViaKeyRef.current = true
              exitEdit()
              onEditNavigate?.('stay')
            }
          }}
        />
      )
    }

    return (
      <div
        onDoubleClick={(e) => {
          e.stopPropagation()
          enterEdit(numVal !== null ? String(numVal) : '')
        }}
        className="-mx-1 flex h-full min-h-[28px] w-full cursor-text items-center justify-end truncate rounded px-1 text-[13px] tabular-nums text-[var(--text)] transition hover:bg-[var(--fill-subtle)]"
      >
        {numVal !== null ? (
          formatNumberValue(numVal, field.config)
        ) : (
          <span className="text-xs text-[var(--text-4)] opacity-0 transition group-hover:opacity-60">
            —
          </span>
        )}
      </div>
    )
  }

  // 11. Text (default)
  const textStr = rawValue ? String(rawValue) : ''
  if (readOnly) {
    return (
      <div
        className={`truncate text-[13px] ${
          field.is_primary
            ? 'font-medium text-[var(--text)]'
            : 'text-[var(--text)]'
        }`}
      >
        {textStr || <span className="text-[var(--text-4)]">—</span>}
      </div>
    )
  }

  if (mode === 'drawer') {
    return (
      <input
        key={`${record.id}:${field.id}`}
        type="text"
        className="tb-input"
        value={textStr}
        placeholder={field.name}
        onChange={(e) => onCommit(field.id, e.target.value)}
      />
    )
  }

  if (editing) {
    return (
      <input
        ref={inputRef}
        type="text"
        className="tb-cell-input"
        value={draft}
        onClick={(e) => e.stopPropagation()}
        onChange={(e) => setDraft(e.target.value)}
        onBlur={() => {
          if (committedViaKeyRef.current) return
          exitEdit()
          if (draft !== textStr) onCommit(field.id, draft)
        }}
        onKeyDown={(e) => {
          if (e.key === 'Enter') {
            e.preventDefault()
            e.stopPropagation()
            committedViaKeyRef.current = true
            exitEdit()
            if (draft !== textStr) onCommit(field.id, draft)
            onEditNavigate?.('down')
          } else if (e.key === 'Tab') {
            e.preventDefault()
            e.stopPropagation()
            committedViaKeyRef.current = true
            exitEdit()
            if (draft !== textStr) onCommit(field.id, draft)
            onEditNavigate?.(e.shiftKey ? 'prev' : 'next')
          } else if (e.key === 'Escape') {
            e.preventDefault()
            e.stopPropagation()
            committedViaKeyRef.current = true
            exitEdit()
            onEditNavigate?.('stay')
          }
        }}
      />
    )
  }

  return (
    <div
      onDoubleClick={(e) => {
        e.stopPropagation()
        enterEdit(textStr)
      }}
      className={`-mx-1 flex h-full min-h-[28px] w-full cursor-text items-center truncate rounded px-1 text-[13px] transition hover:bg-[var(--fill-subtle)] ${
        field.is_primary
          ? 'font-medium text-[var(--text)]'
          : 'text-[var(--text)]'
      }`}
    >
      {textStr || (
        <span className="text-xs text-[var(--text-4)] opacity-0 transition group-hover:opacity-60">
          —
        </span>
      )}
    </div>
  )
}

function ImageCellEditor({
  images,
  mode,
  readOnly,
  hosted,
  onCommit,
}: {
  images: ImageRef[]
  mode: 'grid' | 'drawer'
  readOnly: boolean
  hosted: boolean
  onCommit: (next: ImageRef[]) => void
}) {
  const { t } = useLocale()
  const [popoverOpen, setPopoverOpen] = useState(false)
  const [urlInput, setUrlInput] = useState('')

  const urls = images.map((i) => i.url)

  function handlePreview(idx: number) {
    if (readOnly) {
      const target = urls[idx]
      if (target) window.open(target, '_blank', 'noopener,noreferrer')
      return
    }
    void previewDooTaskImages(urls, idx)
  }

  async function handlePickHostImage(e: React.MouseEvent) {
    e.stopPropagation()
    const picked = await pickDooTaskImage()
    if (picked) {
      onCommit([...images, picked])
    }
  }

  function handleAddUrl() {
    const trimmed = urlInput.trim()
    if (!trimmed) return
    onCommit([...images, { url: trimmed }])
    setUrlInput('')
    setPopoverOpen(false)
  }

  function handleRemove(idx: number) {
    onCommit(images.filter((_, i) => i !== idx))
  }

  // Drawer Mode: full thumbnail gallery with add/delete/preview
  if (mode === 'drawer') {
    return (
      <div className="space-y-2">
        <div className="flex flex-wrap items-center gap-2">
          {images.map((img, idx) => (
            <div
              key={`${img.url}-${idx}`}
              className="group/img relative h-16 w-16 overflow-hidden rounded-xl border border-[var(--separator)] bg-[var(--fill-subtle)]"
            >
              <button
                type="button"
                onClick={() => handlePreview(idx)}
                className="h-full w-full"
              >
                <img
                  src={img.url}
                  alt={img.name || `image-${idx + 1}`}
                  className="h-full w-full object-cover transition group-hover/img:scale-105"
                />
              </button>
              {!readOnly && (
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation()
                    handleRemove(idx)
                  }}
                  aria-label={t('delete')}
                  className="absolute right-1 top-1 flex h-5 w-5 items-center justify-center rounded-full bg-black/60 text-white opacity-90 transition hover:bg-[var(--danger)]"
                >
                  <X className="h-3 w-3" />
                </button>
              )}
            </div>
          ))}

          {!readOnly && hosted && (
            <button
              type="button"
              onClick={(e) => void handlePickHostImage(e)}
              className="flex h-16 w-16 flex-col items-center justify-center gap-1 rounded-xl border border-dashed border-[var(--fill-strong)] bg-[var(--fill-subtle)] text-[11px] text-[var(--text-3)] transition hover:border-[var(--brand)] hover:bg-[var(--primary-soft)]/50 hover:text-[var(--primary-text)]"
            >
              <ImagePlus className="h-4 w-4" />
              <span>{t('imageAdd')}</span>
            </button>
          )}
        </div>

        {!readOnly && (
          <div className="flex items-center gap-1.5">
            <input
              type="url"
              className="tb-input flex-1"
              value={urlInput}
              onChange={(e) => setUrlInput(e.target.value)}
              placeholder={t('imageUrlPlaceholder')}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault()
                  handleAddUrl()
                }
              }}
            />
            <button
              type="button"
              disabled={!urlInput.trim()}
              onClick={handleAddUrl}
              className="inline-flex h-10 md:h-8 shrink-0 items-center gap-1 rounded-[10px] md:rounded-lg bg-[var(--fill-button)] px-3 text-xs font-medium text-[var(--text)] transition hover:bg-[var(--fill-button-hover)] disabled:opacity-40"
            >
              <Plus className="h-3.5 w-3.5" />
              <span>{t('imageAddUrl')}</span>
            </button>
          </div>
        )}
      </div>
    )
  }

  // Grid Mode: crisp 28×28 rounded thumbnails + preview + '+' button
  const visible = images.slice(0, 3)
  const overflow = images.length - visible.length

  return (
    <div className="flex items-center gap-1">
      {visible.map((img, idx) => (
        <button
          key={`${img.url}-${idx}`}
          type="button"
          onClick={(e) => {
            e.stopPropagation()
            handlePreview(idx)
          }}
          className="h-7 w-7 shrink-0 overflow-hidden rounded-md border border-[var(--separator)] bg-[var(--fill-subtle)] transition hover:ring-2 hover:ring-[var(--brand)]"
          title={img.name || img.url}
        >
          <img
            src={img.url}
            alt={img.name || `img-${idx + 1}`}
            className="h-full w-full object-cover"
          />
        </button>
      ))}
      {overflow > 0 && (
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation()
            handlePreview(3)
          }}
          className="flex h-7 min-w-7 shrink-0 items-center justify-center rounded-md bg-[var(--fill)] px-1 text-[11px] font-medium tabular-nums text-[var(--text-2)] hover:bg-[var(--fill-hover)]"
        >
          +{overflow}
        </button>
      )}

      {!readOnly &&
        (hosted ? (
          <button
            type="button"
            onClick={(e) => void handlePickHostImage(e)}
            title={t('imageAdd')}
            className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-md border border-dashed border-[var(--fill-strong)] text-[var(--text-3)] transition hover:border-[var(--brand)] hover:bg-[var(--primary-soft)]/50 hover:text-[var(--primary-text)] ${
              images.length > 0 ? 'opacity-0 group-hover:opacity-100' : ''
            }`}
          >
            <Plus className="h-3.5 w-3.5" />
          </button>
        ) : (
          <Popover.Root open={popoverOpen} onOpenChange={setPopoverOpen}>
            <Popover.Trigger asChild>
              <button
                type="button"
                onClick={(e) => e.stopPropagation()}
                title={t('imageAdd')}
                className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-md border border-dashed border-[var(--fill-strong)] text-[var(--text-3)] transition hover:border-[var(--brand)] hover:bg-[var(--primary-soft)]/50 hover:text-[var(--primary-text)] ${
                  images.length > 0 ? 'opacity-0 group-hover:opacity-100' : ''
                }`}
              >
                <Plus className="h-3.5 w-3.5" />
              </button>
            </Popover.Trigger>
            <Popover.Portal>
              <Popover.Content
                align="start"
                sideOffset={4}
                collisionPadding={overlayCollisionPadding()}
                onClick={(e) => e.stopPropagation()}
                className="z-[85] w-64 space-y-2.5 rounded-xl bg-[var(--overlay)] p-3 text-[var(--text)] animate-in fade-in-0 zoom-in-95 duration-150"
                style={{ boxShadow: 'var(--overlay-shadow)' }}
              >
                <div className="text-xs font-semibold text-[var(--text)]">
                  {t('imageAdd')}
                </div>
                {images.length > 0 && (
                  <div className="flex flex-wrap gap-1.5">
                    {images.map((img, idx) => (
                      <div
                        key={`${img.url}-${idx}`}
                        className="relative h-10 w-10 overflow-hidden rounded-lg border border-[var(--separator)]"
                      >
                        <img
                          src={img.url}
                          alt=""
                          className="h-full w-full object-cover"
                        />
                        <button
                          type="button"
                          onClick={() => handleRemove(idx)}
                          className="absolute right-0.5 top-0.5 flex h-4 w-4 items-center justify-center rounded-full bg-black/65 text-white hover:bg-[var(--danger)]"
                        >
                          <X className="h-2.5 w-2.5" />
                        </button>
                      </div>
                    ))}
                  </div>
                )}
                <div className="flex items-center gap-1.5">
                  <input
                    type="url"
                    className="tb-input flex-1"
                    value={urlInput}
                    onChange={(e) => setUrlInput(e.target.value)}
                    placeholder={t('imageUrlPlaceholder')}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        e.preventDefault()
                        handleAddUrl()
                      }
                    }}
                  />
                  <button
                    type="button"
                    disabled={!urlInput.trim()}
                    onClick={handleAddUrl}
                    className="h-8 shrink-0 rounded-lg bg-[var(--brand)] px-2.5 text-xs font-medium text-white tb-hover-primary disabled:opacity-40"
                  >
                    {t('save')}
                  </button>
                </div>
              </Popover.Content>
            </Popover.Portal>
          </Popover.Root>
        ))}

      {readOnly && images.length === 0 && (
        <span className="text-xs text-[var(--text-4)]">—</span>
      )}
    </div>
  )
}

function TaskCellEditor({
  task,
  mode,
  onCommit,
}: {
  task: TaskRef | null
  mode: 'grid' | 'drawer'
  onCommit: (next: TaskRef | null) => void
}) {
  const { t } = useLocale()
  const [open, setOpen] = useState(false)
  const [idVal, setIdVal] = useState(task ? String(task.id) : '')
  const [nameVal, setNameVal] = useState(task ? task.name : '')

  useEffect(() => {
    if (open) {
      setIdVal(task ? String(task.id) : '')
      setNameVal(task ? task.name : '')
    }
  }, [open, task])

  return (
    <div className="flex items-center gap-1.5">
      {task && <TaskBadge task={task} />}
      <Popover.Root open={open} onOpenChange={setOpen}>
        <Popover.Trigger asChild>
          <button
            type="button"
            onClick={(e) => e.stopPropagation()}
            className="inline-flex h-6 items-center gap-1 rounded-md bg-[var(--fill-subtle)] px-1.5 text-[11px] text-[var(--text-3)] hover:bg-[var(--fill-hover)] hover:text-[var(--text)]"
          >
            <Plus className="h-3 w-3" />
            {(!task || mode === 'drawer') && <span>{t('field_task')}</span>}
          </button>
        </Popover.Trigger>
        <Popover.Portal>
          <Popover.Content
            align="start"
            sideOffset={4}
            collisionPadding={overlayCollisionPadding()}
            onClick={(e) => e.stopPropagation()}
            className="z-[85] w-60 space-y-2 rounded-xl bg-[var(--overlay)] p-3 text-[var(--text)] animate-in fade-in-0 zoom-in-95 duration-150"
            style={{ boxShadow: 'var(--overlay-shadow)' }}
          >
            <input
              type="number"
              className="tb-input"
              placeholder={t('taskIdPlaceholder')}
              value={idVal}
              onChange={(e) => setIdVal(e.target.value)}
            />
            <input
              type="text"
              className="tb-input"
              placeholder={t('taskNamePlaceholder')}
              value={nameVal}
              onChange={(e) => setNameVal(e.target.value)}
            />
            <div className="flex items-center justify-between pt-1">
              {task ? (
                <button
                  type="button"
                  onClick={() => {
                    onCommit(null)
                    setOpen(false)
                  }}
                  className="text-xs text-[var(--danger-text)] hover:underline"
                >
                  {t('reset')}
                </button>
              ) : (
                <span />
              )}
              <button
                type="button"
                onClick={() => {
                  const idNum = Number(idVal)
                  if (idNum > 0) {
                    onCommit({
                      id: idNum,
                      name: nameVal.trim() || `Task #${idNum}`,
                    })
                  }
                  setOpen(false)
                }}
                className="rounded-lg bg-[var(--brand)] px-3 py-1 text-xs font-medium text-white tb-hover-primary"
              >
                {t('save')}
              </button>
            </div>
          </Popover.Content>
        </Popover.Portal>
      </Popover.Root>
    </div>
  )
}
