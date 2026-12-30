import { useState } from 'react'
import { ChevronDown, Users, X } from 'lucide-react'
import { pickHostGroups } from '@/lib/dootask'
import { useLocale } from '@/lib/i18n'
import type { DialogLiteDTO } from '@/lib/types'

interface GroupPickerProps {
  dialogId: number
  dialogName: string
  dialogs: Array<DialogLiteDTO>
  onChange: (next: { id: number; name: string } | null) => void
  disabled?: boolean
}

export function GroupPicker({
  dialogId,
  dialogName,
  dialogs,
  onChange,
  disabled = false,
}: GroupPickerProps) {
  const { t } = useLocale()
  const [standaloneOpen, setStandaloneOpen] = useState(false)
  const [manualId, setManualId] = useState('')
  const [manualName, setManualName] = useState('')

  const hasGroup = dialogId > 0
  const matched = dialogs.find((d) => d.id === dialogId)
  const resolvedName =
    dialogName || matched?.name || (hasGroup ? `#${dialogId}` : '')

  const handleChoose = async () => {
    if (disabled) return
    const res = await pickHostGroups({
      selected: hasGroup ? [dialogId] : [],
      max: 1,
    })
    if (res.status === 'picked') {
      const pickedId = res.groupIds[0] ?? 0
      if (pickedId > 0) {
        const found = dialogs.find((d) => d.id === pickedId)
        onChange({
          id: pickedId,
          name: found?.name || `#${pickedId}`,
        })
      } else {
        onChange(null)
      }
    } else if (res.status === 'unsupported') {
      setManualId(hasGroup ? String(dialogId) : '')
      setManualName(resolvedName)
      setStandaloneOpen((v) => !v)
    }
  }

  const handleManualCommit = () => {
    const parsed = Number(manualId.trim())
    if (!Number.isFinite(parsed) || parsed <= 0) return
    const found = dialogs.find((d) => d.id === parsed)
    onChange({
      id: parsed,
      name: manualName.trim() || found?.name || `#${parsed}`,
    })
    setStandaloneOpen(false)
  }

  return (
    <div className="space-y-2">
      <div className="flex items-center gap-2">
        <button
          type="button"
          disabled={disabled}
          onClick={() => void handleChoose()}
          className="flex h-8 pointer-coarse:h-10 min-w-0 flex-1 items-center justify-between gap-2 rounded-lg pointer-coarse:rounded-[10px] border-[1.5px] border-transparent bg-[var(--fill)] px-3 text-left text-[14px] pointer-coarse:text-[16px] transition-colors hover:border-[var(--input-border-hover)] focus:border-[var(--input-border-focus)] focus:bg-[var(--block)] focus:outline-none disabled:opacity-50"
        >
          <span className="flex min-w-0 flex-1 items-center gap-2">
            <Users className="size-4 shrink-0 text-[var(--text-3)]" />
            <span
              className={`truncate ${
                hasGroup
                  ? 'font-medium text-[var(--text)]'
                  : 'text-[var(--text-3)]'
              }`}
            >
              {hasGroup ? resolvedName : t('spaceNotifyGroupChoose')}
            </span>
          </span>
          <span className="inline-flex shrink-0 items-center gap-1 text-xs text-[var(--text-3)] whitespace-nowrap">
            <span>{hasGroup ? t('spaceNotifyGroupChange') : ''}</span>
            <ChevronDown className="h-3.5 w-3.5 shrink-0" />
          </span>
        </button>

        {hasGroup && !disabled ? (
          <button
            type="button"
            onClick={() => onChange(null)}
            className="inline-flex h-8 w-8 pointer-coarse:h-10 pointer-coarse:w-10 shrink-0 items-center justify-center rounded-lg bg-[var(--fill)] text-[var(--text-2)] rm-hover-fill"
            title={t('spaceNotifyGroupClear')}
            aria-label={t('spaceNotifyGroupClear')}
          >
            <X className="h-3.5 w-3.5" />
          </button>
        ) : null}
      </div>

      {standaloneOpen ? (
        <div className="flex flex-wrap items-center gap-2 rounded-xl bg-[var(--block-2)] p-2.5">
          <input
            type="number"
            value={manualId}
            onChange={(e) => setManualId(e.target.value)}
            placeholder={t('spaceNotifyGroupFallbackId')}
            className="rm-input w-28"
          />
          <input
            type="text"
            value={manualName}
            onChange={(e) => setManualName(e.target.value)}
            placeholder={t('spaceNotifyGroupFallbackName')}
            className="rm-input min-w-0 flex-1"
          />
          <button
            type="button"
            onClick={handleManualCommit}
            className="inline-flex h-8 shrink-0 items-center rounded-lg bg-[var(--brand)] px-3 text-xs font-medium text-white whitespace-nowrap rm-hover-primary"
          >
            {t('save')}
          </button>
        </div>
      ) : null}
    </div>
  )
}
