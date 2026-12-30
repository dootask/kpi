import { useMemo, useState } from 'react'
import { Check, ChevronDown, Users } from 'lucide-react'
import { Popover } from 'radix-ui'
import { pickHostUser } from '@/lib/dootask'
import { overlayCollisionPadding } from '@/lib/host-layout'
import { useI18n } from '@/lib/i18n'
import { getCachedUsers, seedUsersCache, useUsers } from '@/lib/use-users'
import type { UserLite } from '@/lib/types'
import { UserAvatar } from './UserChip'

/**
 * Project owner picker strictly following UI_GUIDELINES.md §5.3:
 * - Fixed 20x20px (size-5) avatar with pl-[10px] pr-3 gap-1.5 -> 0px center alignment with 16px icon inputs (10 + 10 = 20px, text at 36px)
 * - Uses host selectUsers + fetchUsers; cancellation never clears or errors
 * - Standalone fallback popover with cached users + manual ID input
 */
export function OwnerPicker({
  ownerId,
  ownerName,
  onChange,
  disabled = false,
}: {
  ownerId: number
  ownerName: string
  onChange: (next: { ownerId: number; ownerName: string }) => void
  disabled?: boolean
}) {
  const { t } = useI18n()
  const [popoverOpen, setPopoverOpen] = useState(false)
  const [manualId, setManualId] = useState('')
  const [manualName, setManualName] = useState('')

  const idsToResolve = useMemo(
    () => (ownerId > 0 ? [ownerId] : []),
    [ownerId],
  )
  const userOf = useUsers(idsToResolve)

  const displayUser: UserLite = useMemo(() => {
    if (ownerId > 0) {
      return userOf(ownerId, ownerName)
    }
    return { userid: 0, nickname: ownerName || '—' }
  }, [ownerId, ownerName, userOf])

  const cachedUsers = useMemo(() => {
    const list = getCachedUsers()
    if (
      displayUser.userid > 0 &&
      !list.some((u) => u.userid === displayUser.userid)
    ) {
      return [displayUser, ...list]
    }
    return list
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [popoverOpen, displayUser])

  async function handleChoose() {
    if (disabled) return
    const res = await pickHostUser(ownerId)
    if (res.status === 'picked') {
      seedUsersCache([res.user])
      onChange({ ownerId: res.user.userid, ownerName: res.user.nickname })
    } else if (res.status === 'standalone') {
      setManualId(ownerId > 0 ? String(ownerId) : '')
      setManualName(ownerName || '')
      setPopoverOpen(true)
    }
  }

  function handleCommitManual() {
    const parsed = parseInt(manualId.trim(), 10)
    const nextId = Number.isFinite(parsed) && parsed > 0 ? parsed : ownerId || 1
    const nextName = manualName.trim() || `用户#${nextId}`
    seedUsersCache([{ userid: nextId, nickname: nextName }])
    onChange({ ownerId: nextId, ownerName: nextName })
    setPopoverOpen(false)
  }

  return (
    <Popover.Root open={popoverOpen} onOpenChange={setPopoverOpen}>
      <Popover.Trigger asChild>
        <button
          type="button"
          disabled={disabled}
          data-testid="owner-picker-trigger"
          onClick={(e) => {
            e.preventDefault()
            void handleChoose()
          }}
          className="flex h-8 pointer-coarse:h-10 w-full min-w-0 items-center justify-between gap-2 rounded-lg pointer-coarse:rounded-[10px] border-[1.5px] border-transparent bg-[var(--fill)] pl-[10px] pr-3 text-left text-[13px] pointer-coarse:text-[16px] text-[var(--text)] outline-none transition-colors hover:border-[var(--input-border-hover)] focus:border-[var(--input-border-focus)] focus:bg-[var(--block)] disabled:opacity-50"
        >
          <span className="flex min-w-0 items-center gap-1.5">
            <UserAvatar
              user={displayUser}
              size="picker"
              className="owner-picker-avatar"
            />
            <span
              data-testid="owner-picker-name"
              className="truncate font-medium text-[var(--text)]"
            >
              {displayUser.nickname}
            </span>
          </span>
          <span className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap text-xs text-[var(--text-3)]">
            <Users className="h-3.5 w-3.5 shrink-0" />
            <span>{t('changeOwner')}</span>
            <ChevronDown className="h-3.5 w-3.5 shrink-0" />
          </span>
        </button>
      </Popover.Trigger>

      <Popover.Portal>
        <Popover.Content
          align="start"
          sideOffset={4}
          collisionPadding={overlayCollisionPadding()}
          className="z-[95] w-72 overflow-hidden rounded-xl bg-[var(--overlay)] text-[var(--text)]"
          style={{ boxShadow: 'var(--overlay-shadow)' }}
        >
          <div className="border-b border-[var(--separator)] px-3 py-2 text-xs font-medium text-[var(--text-3)]">
            {t('selectOwnerTitle')}
          </div>
          {cachedUsers.length > 0 && (
            <ul className="max-h-44 divide-y divide-[var(--separator)] overflow-y-auto">
              {cachedUsers.map((u) => {
                const selected = u.userid === ownerId
                return (
                  <li key={u.userid}>
                    <button
                      type="button"
                      onClick={() => {
                        onChange({ ownerId: u.userid, ownerName: u.nickname })
                        setPopoverOpen(false)
                      }}
                      className="flex w-full items-center justify-between gap-2 px-3 py-2 text-left text-[13px] transition-colors hover:bg-[var(--fill-subtle)]"
                    >
                      <span className="flex min-w-0 items-center gap-2">
                        <UserAvatar user={u} size="picker" />
                        <span className="truncate font-medium">
                          {u.nickname}
                        </span>
                      </span>
                      {selected && (
                        <Check className="h-4 w-4 shrink-0 text-[var(--primary-text)]" />
                      )}
                    </button>
                  </li>
                )
              })}
            </ul>
          )}
          <div className="space-y-2 border-t border-[var(--separator)] bg-[var(--block-2)] p-3">
            <p className="text-[11px] text-[var(--text-3)]">
              {t('manualOwnerHint')}
            </p>
            <div className="grid grid-cols-2 gap-2">
              <input
                type="number"
                value={manualId}
                onChange={(e) => setManualId(e.target.value)}
                placeholder={t('ownerIdPlaceholder')}
                className="ch-input"
              />
              <input
                type="text"
                value={manualName}
                onChange={(e) => setManualName(e.target.value)}
                placeholder={t('fieldOwner')}
                className="ch-input"
              />
            </div>
            <div className="flex justify-end">
              <button
                type="button"
                onClick={handleCommitManual}
                className="inline-flex h-7 items-center rounded-lg bg-[var(--brand)] px-3 text-xs font-medium text-white transition-colors hover:bg-[var(--brand-hover)]"
              >
                {t('confirm')}
              </button>
            </div>
          </div>
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  )
}
