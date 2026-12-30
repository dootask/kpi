import { useMemo, useState } from 'react'
import { Check, Pencil } from 'lucide-react'
import { Button } from '#/components/ui/button.tsx'
import { Input } from '#/components/ui/input.tsx'
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from '#/components/ui/popover.tsx'
import { pickUsers } from '#/lib/dootask'
import { getCachedUsers, useUsers } from '#/lib/use-users'
import { UserAvatar, UserChip } from '#/components/ui/user-chip'
import type { UserLite } from '#/lib/types'

/**
 * 内联负责人展示 + 修改。点头像、名字打开用户卡片；点「修改」图标：
 * - 宿主环境 → 弹出原生会员选择器；
 * - 独立环境 → 弹出带头像与姓名的可选用户列表 + 手动输入 ID 预览。
 */
export function OwnerInlineEdit({
  ownerId,
  userOf,
  onChange,
  disabled,
}: {
  ownerId: number
  userOf: (id: number) => UserLite
  onChange: (ownerId: number) => void | Promise<void>
  disabled?: boolean
}) {
  const [popoverOpen, setPopoverOpen] = useState(false)
  const [manual, setManual] = useState('')
  const [busy, setBusy] = useState(false)

  const parsedManual = Number(manual.trim())
  const previewId =
    Number.isFinite(parsedManual) && parsedManual > 0 ? parsedManual : 0
  const previewUserOf = useUsers(previewId > 0 ? [previewId] : [])

  const cachedUsers = useMemo(() => {
    const list = getCachedUsers()
    const current = userOf(ownerId)
    if (ownerId > 0 && !list.some((u) => u.userid === ownerId)) {
      return [current, ...list]
    }
    return list
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [popoverOpen, ownerId])

  async function commit(nextId: number) {
    if (!Number.isFinite(nextId) || nextId <= 0 || nextId === ownerId) {
      setPopoverOpen(false)
      return
    }
    setBusy(true)
    setPopoverOpen(false)
    try {
      await onChange(nextId)
    } finally {
      setBusy(false)
    }
  }

  async function pick() {
    const res = await pickUsers({ value: [ownerId], multiple: false })
    if (res.status === 'picked') {
      await commit(res.ids[0])
    } else if (res.status === 'standalone') {
      setManual(String(ownerId))
      setPopoverOpen(true)
    }
  }

  return (
    <span className="inline-flex items-center gap-1.5">
      <UserChip user={userOf(ownerId)} />
      <Popover open={popoverOpen} onOpenChange={setPopoverOpen}>
        <PopoverTrigger asChild>
          <Button
            size="icon-sm"
            variant="ghost"
            className="text-[var(--text-3)]"
            disabled={disabled || busy}
            onClick={(e) => {
              e.preventDefault()
              void pick()
            }}
            aria-label="修改负责人"
          >
            <Pencil className="size-3.5" />
          </Button>
        </PopoverTrigger>
        <PopoverContent
          align="start"
          className="w-72 overflow-hidden p-0"
          onOpenAutoFocus={(e) => e.preventDefault()}
        >
          <div className="border-b border-[var(--separator)] px-3 py-2 text-xs font-medium text-[var(--text-3)]">
            更换负责人
          </div>
          {cachedUsers.length > 0 && (
            <ul className="max-h-48 divide-y divide-[var(--separator)] overflow-y-auto">
              {cachedUsers.map((u) => {
                const selected = u.userid === ownerId
                return (
                  <li key={u.userid}>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => void commit(u.userid)}
                      className="flex w-full items-center justify-between gap-2 px-3 py-2 text-left text-sm transition-colors hover:bg-[var(--fill-subtle)]"
                    >
                      <span className="flex min-w-0 items-center gap-2">
                        <UserAvatar user={u} size="md" />
                        <span className="truncate font-medium text-foreground">
                          {u.nickname}
                        </span>
                      </span>
                      {selected && (
                        <Check className="size-4 shrink-0 text-[var(--primary-text)]" />
                      )}
                    </button>
                  </li>
                )
              })}
            </ul>
          )}
          <div className="space-y-2 border-t border-[var(--separator)] bg-[var(--block-2)] p-3">
            <p className="text-[11px] text-[var(--text-3)]">
              或输入用户 ID 指定负责人
            </p>
            <div className="flex items-center gap-2">
              <Input
                type="number"
                value={manual}
                onChange={(e) => setManual(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault()
                    if (previewId > 0) void commit(previewId)
                  }
                }}
                placeholder="用户 ID"
                className="h-8 flex-1 text-xs"
              />
              <Button
                type="button"
                size="sm"
                className="rounded-full"
                disabled={busy || previewId <= 0}
                onClick={() => void commit(previewId)}
              >
                确定
              </Button>
            </div>
            {previewId > 0 && (
              <div className="flex items-center gap-2 pt-0.5 text-xs text-[var(--text-2)]">
                <UserAvatar user={previewUserOf(previewId)} size="sm" />
                <span className="truncate">
                  {previewUserOf(previewId).nickname}
                </span>
              </div>
            )}
          </div>
        </PopoverContent>
      </Popover>
    </span>
  )
}
