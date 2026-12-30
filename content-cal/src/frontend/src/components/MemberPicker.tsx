import { useMemo, useState } from 'react'
import { Check, ChevronDown, User, X } from 'lucide-react'
import { Popover as RadixPopover } from 'radix-ui'
import { UserAvatar } from '@/components/UserAvatar'
import {
  getCachedUsers,
  pickHostUsers,
  useResolvedUsers,
} from '@/lib/dootask'
import { overlayCollisionPadding } from '@/lib/host-layout'
import { useLocale } from '@/lib/i18n'
import type { UserLite } from '@/lib/types'

export interface MemberPickerProps {
  userid: number
  name: string
  avatar: string
  onChange: (next: { userid: number; name: string; avatar: string }) => void
  placeholder?: string
  allowClear?: boolean
  disabled?: boolean
}

/**
 * Unified member picker strictly adhering to UI_GUIDELINES §5.3:
 * - Selected state: 20px (size-5) avatar with `pl-[10px] pr-3 gap-1.5` -> avatar center 20px, text start 36px.
 * - Empty state: 16px (size-4) icon with `px-3 gap-2` -> icon center 20px, text start 36px (0px shift!).
 * - In host environment calls native `selectUsers`; in standalone falls back to popover list.
 */
export function MemberPicker({
  userid,
  name,
  avatar,
  onChange,
  placeholder,
  allowClear = true,
  disabled = false,
}: MemberPickerProps) {
  const { t } = useLocale()
  const [open, setOpen] = useState(false)
  const [manualName, setManualName] = useState('')

  const idsToResolve = useMemo(() => (userid > 0 ? [userid] : []), [userid])
  const userOf = useResolvedUsers(idsToResolve)

  const resolved: UserLite | null = useMemo(() => {
    if (userid <= 0 && !name.trim()) return null
    if (userid > 0) {
      const fromCache = userOf(userid)
      return {
        userid,
        nickname:
          fromCache.nickname && !fromCache.nickname.startsWith('#')
            ? fromCache.nickname
            : name || fromCache.nickname,
        avatar: fromCache.avatar || avatar || '',
      }
    }
    return { userid: 0, nickname: name.trim(), avatar }
  }, [userid, name, avatar, userOf])

  const cachedUsers = useMemo(() => {
    const list = getCachedUsers()
    if (
      resolved &&
      resolved.userid > 0 &&
      !list.some((u) => u.userid === resolved.userid)
    ) {
      return [resolved, ...list]
    }
    return list
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, resolved])

  async function handleTriggerClick() {
    if (disabled) return
    const res = await pickHostUsers({
      selected: userid > 0 ? [userid] : [],
      max: 1,
    })
    if (res.status === 'picked' && res.users[0]) {
      const u = res.users[0]
      onChange({ userid: u.userid, name: u.nickname, avatar: u.avatar || '' })
    } else if (res.status === 'standalone') {
      setManualName(resolved?.nickname || '')
      setOpen(true)
    }
  }

  return (
    <div className="flex min-w-0 items-center gap-1.5">
      <RadixPopover.Root open={open} onOpenChange={setOpen}>
        <RadixPopover.Trigger asChild>
          <button
            type="button"
            disabled={disabled}
            onClick={(e) => {
              e.preventDefault()
              void handleTriggerClick()
            }}
            className={`flex h-8 pointer-coarse:h-10 min-w-0 flex-1 items-center justify-between rounded-lg pointer-coarse:rounded-[10px] border-[1.5px] border-transparent bg-[var(--fill)] text-left text-[14px] pointer-coarse:text-[16px] text-[var(--text)] outline-none transition-colors hover:border-[var(--input-border-hover)] focus:border-[var(--input-border-focus)] focus:bg-[var(--block)] disabled:opacity-50 ${
              resolved ? 'pl-[10px] pr-3 gap-1.5' : 'px-3 gap-2'
            }`}
          >
            <span
              className={`flex min-w-0 flex-1 items-center ${
                resolved ? 'gap-1.5' : 'gap-2'
              }`}
            >
              {resolved ? (
                <>
                  <UserAvatar
                    userid={resolved.userid}
                    name={resolved.nickname}
                    avatar={resolved.avatar}
                    size="picker"
                  />
                  <span className="truncate text-[13px] md:text-[14px] font-medium text-[var(--text)]">
                    {resolved.nickname}
                  </span>
                </>
              ) : (
                <>
                  <User className="size-4 shrink-0 text-[var(--text-3)]" />
                  <span className="truncate text-[13px] md:text-[14px] text-[var(--text-3)]">
                    {placeholder || t('pickMember')}
                  </span>
                </>
              )}
            </span>
            <ChevronDown className="h-3.5 w-3.5 shrink-0 text-[var(--text-3)]" />
          </button>
        </RadixPopover.Trigger>

        <RadixPopover.Portal>
          <RadixPopover.Content
            align="start"
            sideOffset={4}
            collisionPadding={overlayCollisionPadding()}
            className="z-[90] w-64 overflow-hidden rounded-xl bg-[var(--overlay)] text-[var(--text)] animate-in fade-in-0 zoom-in-95 duration-150"
            style={{ boxShadow: 'var(--overlay-shadow)' }}
          >
            <div className="border-b border-[var(--separator)] px-3 py-2 text-xs font-medium text-[var(--text-3)]">
              {t('pickMember')}
            </div>
            {cachedUsers.length > 0 && (
              <ul className="max-h-44 divide-y divide-[var(--separator)] overflow-y-auto">
                {cachedUsers.map((u) => {
                  const selected = u.userid === userid && userid > 0
                  return (
                    <li key={u.userid}>
                      <button
                        type="button"
                        onClick={() => {
                          onChange({
                            userid: u.userid,
                            name: u.nickname,
                            avatar: u.avatar || '',
                          })
                          setOpen(false)
                        }}
                        className="flex w-full items-center justify-between gap-2 px-3 py-2 text-left text-xs transition-colors cc-hover-fill"
                      >
                        <span className="flex min-w-0 items-center gap-2">
                          <UserAvatar
                            userid={u.userid}
                            name={u.nickname}
                            avatar={u.avatar}
                            size="picker"
                          />
                          <span className="truncate font-medium">
                            {u.nickname}
                          </span>
                        </span>
                        {selected && (
                          <Check className="h-3.5 w-3.5 shrink-0 text-[var(--primary-text)]" />
                        )}
                      </button>
                    </li>
                  )
                })}
              </ul>
            )}
            <div className="border-t border-[var(--separator)] bg-[var(--block-2)] p-2.5">
              <div className="flex items-center gap-1.5">
                <input
                  type="text"
                  value={manualName}
                  onChange={(e) => setManualName(e.target.value)}
                  placeholder={t('pickMember')}
                  className="cc-input cc-input-surface flex-1 text-xs"
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && manualName.trim()) {
                      e.preventDefault()
                      onChange({
                        userid: 0,
                        name: manualName.trim(),
                        avatar: '',
                      })
                      setOpen(false)
                    }
                  }}
                />
                <button
                  type="button"
                  disabled={!manualName.trim()}
                  onClick={() => {
                    onChange({
                      userid: 0,
                      name: manualName.trim(),
                      avatar: '',
                    })
                    setOpen(false)
                  }}
                  className="inline-flex h-8 shrink-0 items-center rounded-lg bg-[var(--brand)] px-2.5 text-xs font-medium text-white disabled:opacity-50"
                >
                  {t('save')}
                </button>
              </div>
            </div>
          </RadixPopover.Content>
        </RadixPopover.Portal>
      </RadixPopover.Root>

      {allowClear && resolved && !disabled && (
        <button
          type="button"
          onClick={() => onChange({ userid: 0, name: '', avatar: '' })}
          aria-label={t('clearMember')}
          className="inline-flex h-8 w-8 pointer-coarse:h-10 pointer-coarse:w-10 shrink-0 items-center justify-center rounded-lg text-[var(--text-3)] transition-colors cc-hover-fill hover:text-[var(--text)]"
        >
          <X className="h-3.5 w-3.5" />
        </button>
      )}
    </div>
  )
}
