import { useState } from 'react'
import { Check, ChevronDown, Users } from 'lucide-react'
import { Popover as RadixPopover } from 'radix-ui'
import { UserAvatar } from '@/components/UserAvatar'
import { getAllCachedUsers, pickHostUsers } from '@/lib/dootask'
import { overlayCollisionPadding } from '@/lib/host-layout'
import { useLocale } from '@/lib/i18n'
import type { PublicHostItem } from '@/lib/types'

/**
 * 被访人选择器：
 * - 严格遵守 UI_GUIDELINES §5.3 20x20 头像 0px 共心对齐（pl-[10px] pr-3 gap-1.5 + size-5 头像），
 *   与相邻 px-3 gap-2 size-4 带图标输入框实现图标圆心 20px、文字起点 36px 像素级对齐；
 * - 宿主环境优先调用原生 selectUsers，独立模式降级为目录弹层。
 */
export function OwnerPicker({
  userid,
  name,
  hosts,
  onChange,
  disabled = false,
}: {
  userid: number
  name: string
  hosts: Array<PublicHostItem>
  onChange: (next: { userid: number; name: string; dept?: string }) => void
  disabled?: boolean
}) {
  const { t } = useLocale()
  const [open, setOpen] = useState(false)
  const [customName, setCustomName] = useState('')

  const mergedHosts: Array<{ userid: number; nickname: string; dept: string }> = [
    ...hosts,
    ...getAllCachedUsers()
      .filter((u) => !hosts.some((h) => h.userid === u.userid))
      .map((u) => ({ userid: u.userid, nickname: u.nickname, dept: '' })),
  ]

  async function handleTriggerClick(e: React.MouseEvent) {
    e.preventDefault()
    if (disabled) return
    const res = await pickHostUsers({
      selected: userid > 0 ? [userid] : [],
      max: 1,
    })
    if (res.status === 'picked' && res.users.length > 0) {
      const picked = res.users[0]
      onChange({ userid: picked.userid, name: picked.nickname })
    } else if (res.status === 'standalone') {
      setCustomName('')
      setOpen(true)
    }
  }

  return (
    <RadixPopover.Root open={open} onOpenChange={setOpen}>
      <RadixPopover.Trigger asChild>
        <button
          type="button"
          disabled={disabled}
          onClick={handleTriggerClick}
          className="inline-flex h-10 md:h-8 pointer-coarse:h-10 w-full min-w-0 items-center justify-between gap-2 rounded-[10px] md:rounded-lg pointer-coarse:rounded-[10px] border-[1.5px] border-transparent bg-[var(--fill)] pl-[10px] pr-3 text-left transition-colors hover:border-[var(--input-border-hover)] focus:border-[var(--input-border-focus)] focus:bg-[var(--block)] disabled:opacity-50"
        >
          <span className="flex min-w-0 flex-1 items-center gap-1.5">
            <UserAvatar userid={userid} name={name || '?'} size={20} />
            <span className="truncate text-[16px] md:text-[13px] pointer-coarse:text-[16px] font-medium text-[var(--text)]">
              {name || t('chooseHostTitle')}
            </span>
          </span>
          <span className="inline-flex shrink-0 items-center gap-1 text-xs text-[var(--text-3)] whitespace-nowrap">
            <Users className="h-3.5 w-3.5 shrink-0" />
            <span>{t('changeHost')}</span>
            <ChevronDown className="h-3.5 w-3.5 shrink-0" />
          </span>
        </button>
      </RadixPopover.Trigger>

      <RadixPopover.Portal>
        <RadixPopover.Content
          align="start"
          sideOffset={4}
          collisionPadding={overlayCollisionPadding()}
          className="z-[95] w-72 overflow-hidden rounded-xl bg-[var(--overlay)] text-[var(--text)]"
          style={{ boxShadow: 'var(--overlay-shadow)' }}
        >
          <div className="border-b border-[var(--separator)] px-3 py-2 text-xs font-medium text-[var(--text-3)]">
            {t('chooseHostTitle')}
          </div>
          <div className="max-h-52 overflow-y-auto p-1">
            {mergedHosts.map((h) => {
              const selected = h.userid === userid && h.userid > 0
              return (
                <button
                  key={`${h.userid}-${h.nickname}`}
                  type="button"
                  onClick={() => {
                    onChange({
                      userid: h.userid,
                      name: h.nickname,
                      dept: h.dept,
                    })
                    setOpen(false)
                  }}
                  className="flex w-full items-center justify-between gap-2 rounded-lg px-2.5 py-2 text-left text-xs transition-colors hover:bg-[var(--fill-hover)]"
                >
                  <span className="flex min-w-0 items-center gap-2">
                    <UserAvatar userid={h.userid} name={h.nickname} size={20} />
                    <span className="min-w-0 truncate font-medium text-[var(--text)]">
                      {h.nickname}
                    </span>
                    {h.dept ? (
                      <span className="truncate text-[11px] text-[var(--text-3)]">
                        {h.dept}
                      </span>
                    ) : null}
                  </span>
                  {selected ? (
                    <Check className="h-3.5 w-3.5 shrink-0 text-[var(--primary-text)]" />
                  ) : null}
                </button>
              )
            })}
          </div>
          <div className="flex items-center gap-1.5 border-t border-[var(--separator)] p-2">
            <input
              type="text"
              value={customName}
              onChange={(e) => setCustomName(e.target.value)}
              placeholder={t('publicRegisterHostManual')}
              className="vs-input !h-8 flex-1 text-xs"
              onKeyDown={(e) => {
                if (e.key === 'Enter' && customName.trim()) {
                  e.preventDefault()
                  onChange({ userid: 0, name: customName.trim() })
                  setOpen(false)
                }
              }}
            />
            <button
              type="button"
              disabled={!customName.trim()}
              onClick={() => {
                if (!customName.trim()) return
                onChange({ userid: 0, name: customName.trim() })
                setOpen(false)
              }}
              className="inline-flex h-8 shrink-0 items-center rounded-lg bg-[var(--brand)] px-2.5 text-xs font-medium text-white disabled:opacity-40"
            >
              {t('confirm')}
            </button>
          </div>
        </RadixPopover.Content>
      </RadixPopover.Portal>
    </RadixPopover.Root>
  )
}
