import { useState } from 'react'
import { ChevronDown, MessageSquare, User, Users, X } from 'lucide-react'
import {
  normalizeAvatarUrl,
  openUserCardSafe,
  pickGroupSafe,
  pickUsersSafe,
  useUsers,
} from '@/lib/dootask'
import { useLocale } from '@/lib/i18n'
import type { UserLite } from '@/lib/types'

const AVATAR_PALETTE = [
  '#3B7AE0',
  '#35A67E',
  '#E0823B',
  '#7C5CD6',
  '#2E94B9',
  '#D45B7A',
  '#5E9E48',
  '#C98419',
]

function colorForName(name: string): string {
  let hash = 0
  for (let i = 0; i < name.length; i += 1) {
    hash = (hash * 31 + name.charCodeAt(i)) >>> 0
  }
  return AVATAR_PALETTE[hash % AVATAR_PALETTE.length]
}

export function UserAvatar({
  name,
  avatar,
  userid,
  size = 'md',
  clickable = false,
}: {
  name: string
  avatar?: string
  userid?: number
  size?: 'picker' | 'sm' | 'md' | 'lg'
  clickable?: boolean
}) {
  const [imgErr, setImgErr] = useState(false)
  const resolved = normalizeAvatarUrl(avatar)
  const initial = (name || '?').trim().slice(0, 1).toUpperCase()
  const bg = colorForName(name || String(userid || 0))

  const sizeClass =
    size === 'picker'
      ? 'h-5 w-5 text-[10px]'
      : size === 'sm'
        ? 'h-6 w-6 text-[11px]'
        : size === 'lg'
          ? 'h-11 w-11 text-base'
          : 'h-8 w-8 text-xs'

  const content =
    resolved && !imgErr ? (
      <img
        src={resolved}
        alt={name}
        onError={() => setImgErr(true)}
        className={`${sizeClass} shrink-0 rounded-full object-cover`}
      />
    ) : (
      <span
        className={`${sizeClass} inline-flex shrink-0 items-center justify-center rounded-full font-semibold text-white select-none`}
        style={{ backgroundColor: bg }}
      >
        {initial}
      </span>
    )

  if (clickable && userid && userid > 0) {
    return (
      <button
        type="button"
        onClick={(e) => {
          e.stopPropagation()
          void openUserCardSafe(userid)
        }}
        className="inline-flex shrink-0 rounded-full focus:outline-none focus:ring-2 focus:ring-[var(--brand)] focus:ring-offset-1 focus:ring-offset-[var(--block)]"
        title={name}
      >
        {content}
      </button>
    )
  }

  return content
}

/**
 * Single user picker strictly aligned with UI_GUIDELINES.md §5.3:
 * - Unselected: px-3 (12px) + 16px icon + gap-2 (8px) -> icon center 20px, text start 36px
 * - Selected: pl-[10px] (10px) + 20px avatar (size-5) + gap-1.5 (6px) -> avatar center 20px, text start 36px
 * Guaranteed 0px horizontal shift between empty and selected state and with adjacent icon inputs!
 */
export function UserPickerField({
  userid,
  name,
  onChange,
  placeholder,
  disabled = false,
}: {
  userid: number
  name: string
  onChange: (next: { userid: number; name: string }) => void
  placeholder?: string
  disabled?: boolean
}) {
  const { t } = useLocale()
  const userOf = useUsers(userid > 0 ? [userid] : [])
  const resolved: UserLite | null = userid > 0 ? userOf(userid) : null
  const displayName =
    name || (resolved && resolved.userid > 0 ? resolved.nickname : '')
  const hasSelection = Boolean(displayName)

  const [manualOpen, setManualOpen] = useState(false)
  const [manualName, setManualName] = useState('')

  async function handlePick() {
    if (disabled) return
    const res = await pickUsersSafe({
      selected: userid > 0 ? [userid] : [],
      max: 1,
      title: placeholder || t('selectManager'),
    })
    if (res.status === 'picked') {
      const picked = res.users[0]
      if (picked) {
        onChange({ userid: picked.userid, name: picked.nickname })
      }
    } else if (res.status === 'standalone') {
      setManualName(displayName)
      setManualOpen((v) => !v)
    }
  }

  return (
    <div className="space-y-2">
      <div className="flex items-center gap-1.5">
        <button
          type="button"
          disabled={disabled}
          onClick={() => void handlePick()}
          className={`flex h-10 md:h-8 pointer-coarse:h-10 min-w-0 flex-1 items-center justify-between rounded-[10px] md:rounded-lg pointer-coarse:rounded-[10px] border-[1.5px] border-transparent bg-[var(--fill)] text-left text-[16px] md:text-[13px] pointer-coarse:text-[16px] transition-colors hover:border-[var(--input-border-hover)] focus:border-[var(--input-border-focus)] focus:bg-[var(--block)] disabled:opacity-50 ${
            hasSelection ? 'pl-[10px] pr-3' : 'px-3'
          }`}
        >
          <span
            className={`flex min-w-0 items-center ${hasSelection ? 'gap-1.5' : 'gap-2'}`}
          >
            {hasSelection ? (
              <>
                <UserAvatar
                  name={displayName}
                  avatar={resolved?.avatar}
                  userid={userid}
                  size="picker"
                />
                <span className="truncate font-medium text-[var(--text)]">
                  {displayName}
                </span>
              </>
            ) : (
              <>
                <User className="h-4 w-4 shrink-0 text-[var(--text-3)]" />
                <span className="truncate text-[var(--text-3)]">
                  {placeholder || t('selectManager')}
                </span>
              </>
            )}
          </span>
          <span className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap text-xs text-[var(--text-3)]">
            <span>{hasSelection ? t('change') : ''}</span>
            <ChevronDown className="h-3.5 w-3.5" />
          </span>
        </button>
        {hasSelection && !disabled && (
          <button
            type="button"
            onClick={() => onChange({ userid: 0, name: '' })}
            className="inline-flex h-10 w-10 md:h-8 md:w-8 shrink-0 items-center justify-center rounded-lg bg-[var(--fill)] text-[var(--text-3)] rs-hover-fill hover:text-[var(--text)]"
            title={t('clear')}
            aria-label={t('clear')}
          >
            <X className="h-3.5 w-3.5" />
          </button>
        )}
      </div>

      {manualOpen && (
        <div className="flex items-center gap-2 rounded-xl bg-[var(--block-2)] p-2.5">
          <input
            type="text"
            value={manualName}
            onChange={(e) => setManualName(e.target.value)}
            placeholder={t('fieldManager')}
            className="rs-input flex-1"
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault()
                onChange({ userid: 0, name: manualName.trim() })
                setManualOpen(false)
              }
            }}
          />
          <button
            type="button"
            onClick={() => {
              onChange({ userid: 0, name: manualName.trim() })
              setManualOpen(false)
            }}
            className="inline-flex h-8 shrink-0 items-center rounded-lg bg-[var(--brand)] px-3 text-xs font-medium text-white rs-hover-primary"
          >
            {t('confirm')}
          </button>
        </div>
      )}
    </div>
  )
}

/**
 * Multi-user selector for HR contract expiry alert recipients.
 */
export function MultiUserPicker({
  userIds,
  onChange,
}: {
  userIds: Array<number>
  onChange: (ids: Array<number>) => void
}) {
  const { t } = useLocale()
  const userOf = useUsers(userIds)

  async function handlePick() {
    const res = await pickUsersSafe({
      selected: userIds,
      max: 20,
      title: t('celebAlertRecipients'),
    })
    if (res.status === 'picked') {
      onChange(res.users.map((u) => u.userid))
    }
  }

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center gap-2">
        {userIds.map((uid) => {
          const u = userOf(uid)
          return (
            <span
              key={uid}
              className="inline-flex items-center gap-1.5 rounded-full bg-[var(--fill)] py-1 pr-2 pl-1.5 text-xs font-medium text-[var(--text)]"
            >
              <UserAvatar
                name={u.nickname}
                avatar={u.avatar}
                userid={uid}
                size="picker"
              />
              <span className="max-w-[120px] truncate">{u.nickname}</span>
              <button
                type="button"
                onClick={() => onChange(userIds.filter((id) => id !== uid))}
                className="rounded-full p-0.5 text-[var(--text-3)] hover:text-[var(--text)]"
                aria-label="Remove"
              >
                <X className="h-3 w-3" />
              </button>
            </span>
          )
        })}
        <button
          type="button"
          onClick={() => void handlePick()}
          className="inline-flex h-8 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg bg-[var(--fill)] px-3 text-xs font-medium text-[var(--text-2)] rs-hover-fill hover:text-[var(--text)]"
        >
          <Users className="h-3.5 w-3.5" />
          <span>{t('change')}</span>
        </button>
      </div>
    </div>
  )
}

/**
 * Group chat picker using host `selectUsers({ includeGroups: true, onlyGroups: true })`.
 */
export function GroupPickerField({
  dialogId,
  groupName,
  onChange,
}: {
  dialogId: number
  groupName: string
  onChange: (next: { dialogId: number; groupName: string }) => void
}) {
  const { t } = useLocale()
  const [manualOpen, setManualOpen] = useState(false)
  const [manualId, setManualId] = useState(dialogId > 0 ? String(dialogId) : '')
  const [manualTitle, setManualTitle] = useState(groupName)

  async function handlePickGroup() {
    const res = await pickGroupSafe({
      selectedDialogId: dialogId,
      title: t('celebTargetGroup'),
    })
    if (res.status === 'picked') {
      onChange({ dialogId: res.dialogId, groupName: res.name })
    } else if (res.status === 'standalone') {
      setManualId(dialogId > 0 ? String(dialogId) : '')
      setManualTitle(groupName)
      setManualOpen((v) => !v)
    }
  }

  return (
    <div className="space-y-2">
      <div className="flex items-center gap-2">
        <button
          type="button"
          onClick={() => void handlePickGroup()}
          className="flex h-10 md:h-8 pointer-coarse:h-10 min-w-0 flex-1 items-center justify-between gap-2 rounded-[10px] md:rounded-lg pointer-coarse:rounded-[10px] border-[1.5px] border-transparent bg-[var(--fill)] px-3 text-left text-[16px] md:text-[13px] pointer-coarse:text-[16px] transition-colors hover:border-[var(--input-border-hover)] focus:border-[var(--input-border-focus)] focus:bg-[var(--block)]"
        >
          <span className="flex min-w-0 items-center gap-2">
            <MessageSquare className="h-4 w-4 shrink-0 text-[var(--primary-text)]" />
            {dialogId > 0 ? (
              <span className="truncate font-medium text-[var(--text)]">
                {groupName || `#${dialogId}`}
              </span>
            ) : (
              <span className="truncate text-[var(--text-3)]">
                {t('celebNoGroup')}
              </span>
            )}
          </span>
          <span className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap text-xs font-medium text-[var(--primary-text)]">
            <span>{t('celebPickGroup')}</span>
            <ChevronDown className="h-3.5 w-3.5" />
          </span>
        </button>
        {dialogId > 0 && (
          <button
            type="button"
            onClick={() => onChange({ dialogId: 0, groupName: '' })}
            className="inline-flex h-10 w-10 md:h-8 md:w-8 shrink-0 items-center justify-center rounded-lg bg-[var(--fill)] text-[var(--text-3)] rs-hover-fill hover:text-[var(--text)]"
            title={t('clear')}
            aria-label={t('clear')}
          >
            <X className="h-3.5 w-3.5" />
          </button>
        )}
      </div>

      {manualOpen && (
        <div className="grid grid-cols-1 gap-2 rounded-xl bg-[var(--block-2)] p-3 sm:grid-cols-3">
          <input
            type="number"
            value={manualId}
            onChange={(e) => setManualId(e.target.value)}
            placeholder="Group ID"
            className="rs-input"
          />
          <input
            type="text"
            value={manualTitle}
            onChange={(e) => setManualTitle(e.target.value)}
            placeholder={t('celebTargetGroup')}
            className="rs-input"
          />
          <button
            type="button"
            onClick={() => {
              const id = Number(manualId) || 0
              onChange({
                dialogId: id,
                groupName: manualTitle.trim() || (id > 0 ? `#${id}` : ''),
              })
              setManualOpen(false)
            }}
            className="inline-flex h-8 items-center justify-center rounded-lg bg-[var(--brand)] px-3 text-xs font-medium text-white rs-hover-primary"
          >
            {t('confirm')}
          </button>
        </div>
      )}
    </div>
  )
}
