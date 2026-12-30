import { useMemo, useState } from 'react'
import { Check, ChevronDown, Users } from 'lucide-react'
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

export interface OrganizerPickerProps {
  userid: number
  name: string
  avatar: string
  onChange: (next: { userid: number; name: string; avatar: string }) => void
  disabled?: boolean
}

/**
 * 活动组织者选择器：
 * - 宿主环境调用 selectUsers + fetchUsers，取消抛 cancelled 时不清空已选；
 * - 严格 20×20 (size-5) 头像 + pl-[10px] pr-3 gap-1.5，与相邻带 16px 图标输入框 0px 共心对齐。
 */
export function OrganizerPicker({
  userid,
  name,
  avatar,
  onChange,
  disabled = false,
}: OrganizerPickerProps) {
  const { t } = useLocale()
  const [popoverOpen, setPopoverOpen] = useState(false)
  const [manualId, setManualId] = useState('')
  const [manualName, setManualName] = useState('')

  const ids = useMemo(() => (userid > 0 ? [userid] : []), [userid])
  const userOf = useResolvedUsers(ids)

  const displayUser: UserLite = useMemo(() => {
    if (userid > 0) {
      const resolved = userOf(userid)
      return {
        userid,
        nickname:
          resolved.nickname && !resolved.nickname.startsWith('#')
            ? resolved.nickname
            : name || resolved.nickname,
        avatar: resolved.avatar || avatar || '',
      }
    }
    return { userid: 0, nickname: name || '—', avatar: avatar || '' }
  }, [userid, name, avatar, userOf])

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

  async function handleTriggerClick() {
    if (disabled) return
    const res = await pickHostUsers({
      selected: userid > 0 ? [userid] : [],
      max: 1,
    })
    if (res.status === 'picked' && res.users.length > 0) {
      const picked = res.users[0]
      onChange({
        userid: picked.userid,
        name: picked.nickname,
        avatar: picked.avatar ?? '',
      })
    } else if (res.status === 'standalone') {
      setManualId(userid > 0 ? String(userid) : '')
      setManualName(displayUser.nickname === '—' ? '' : displayUser.nickname)
      setPopoverOpen(true)
    }
  }

  function applyManual() {
    const parsed = Number(manualId.trim())
    const nextName = manualName.trim()
    if (Number.isFinite(parsed) && parsed > 0) {
      onChange({
        userid: parsed,
        name: nextName || `#${parsed}`,
        avatar: '',
      })
      setPopoverOpen(false)
    } else if (nextName) {
      onChange({ userid: 0, name: nextName, avatar: '' })
      setPopoverOpen(false)
    }
  }

  return (
    <RadixPopover.Root open={popoverOpen} onOpenChange={setPopoverOpen}>
      <RadixPopover.Trigger asChild>
        <button
          type="button"
          disabled={disabled}
          data-slot="organizer-picker-trigger"
          onClick={(e) => {
            e.preventDefault()
            void handleTriggerClick()
          }}
          className="inline-flex h-8 pointer-coarse:h-10 w-full min-w-0 items-center justify-between gap-2 rounded-lg pointer-coarse:rounded-[10px] border-[1.5px] border-transparent bg-[var(--fill)] pl-[10px] pr-3 text-left text-[14px] pointer-coarse:text-[16px] text-[var(--text)] outline-none transition-colors hover:border-[var(--input-border-hover)] focus:border-[var(--input-border-focus)] focus:bg-[var(--block)] disabled:opacity-50"
        >
          <span className="flex min-w-0 flex-1 items-center gap-1.5">
            <UserAvatar
              name={displayUser.nickname}
              avatar={displayUser.avatar}
              userid={displayUser.userid}
              size="picker"
            />
            <span
              data-slot="organizer-picker-name"
              className="truncate font-medium text-[var(--text)]"
            >
              {displayUser.nickname}
            </span>
          </span>
          <span className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap text-xs text-[var(--text-3)]">
            <Users className="h-3.5 w-3.5 shrink-0" />
            <span>{t('organizerChange')}</span>
            <ChevronDown className="h-3.5 w-3.5 shrink-0" />
          </span>
        </button>
      </RadixPopover.Trigger>

      <RadixPopover.Portal>
        <RadixPopover.Content
          align="start"
          sideOffset={4}
          collisionPadding={overlayCollisionPadding()}
          className="z-[90] w-72 overflow-hidden rounded-xl bg-[var(--overlay)] text-[var(--text)] animate-in fade-in-0 zoom-in-95 duration-150"
          style={{ boxShadow: 'var(--overlay-shadow)' }}
        >
          <div className="border-b border-[var(--separator)] px-3 py-2 text-xs font-medium text-[var(--text-3)]">
            {t('organizerSelectHint')}
          </div>
          {cachedUsers.length > 0 && (
            <ul className="max-h-44 divide-y divide-[var(--separator)] overflow-y-auto">
              {cachedUsers.map((u) => {
                const selected = u.userid === userid && u.userid > 0
                return (
                  <li key={u.userid}>
                    <button
                      type="button"
                      onClick={() => {
                        onChange({
                          userid: u.userid,
                          name: u.nickname,
                          avatar: u.avatar ?? '',
                        })
                        setPopoverOpen(false)
                      }}
                      className="flex w-full items-center justify-between gap-2 px-3 py-2 text-left text-sm transition-colors ev-hover-fill"
                    >
                      <span className="flex min-w-0 items-center gap-2">
                        <UserAvatar
                          name={u.nickname}
                          avatar={u.avatar}
                          userid={u.userid}
                          size="sm"
                        />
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
              {t('organizerManualHint')}
            </p>
            <div className="grid grid-cols-2 gap-2">
              <input
                type="text"
                value={manualName}
                onChange={(e) => setManualName(e.target.value)}
                placeholder={t('publicName')}
                className="ev-input"
              />
              <input
                type="number"
                value={manualId}
                onChange={(e) => setManualId(e.target.value)}
                placeholder="ID"
                className="ev-input"
              />
            </div>
            <div className="flex justify-end">
              <button
                type="button"
                onClick={applyManual}
                className="inline-flex h-7 items-center rounded-full bg-[var(--brand)] px-3 text-xs font-medium text-white transition-colors ev-hover-primary"
              >
                {t('confirm')}
              </button>
            </div>
          </div>
        </RadixPopover.Content>
      </RadixPopover.Portal>
    </RadixPopover.Root>
  )
}
