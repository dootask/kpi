import { useMemo, useState } from 'react'
import { Check, ChevronDown, RotateCcw, Users } from 'lucide-react'
import { fieldBaseClass, fieldHeightClass } from '#/components/ui/controls.ts'
import { Button } from '#/components/ui/button.tsx'
import { Input } from '#/components/ui/input.tsx'
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from '#/components/ui/popover.tsx'
import { UserAvatar } from '#/components/ui/user-chip.tsx'
import { useAppShell } from '#/components/app-shell.tsx'
import { pickUsers, useDooTask } from '#/lib/dootask'
import { getCachedUsers, useUsers } from '#/lib/use-users'
import type { UserLite } from '#/lib/types'
import { cn } from '#/lib/utils'

/**
 * 统一的负责人选择器（用于新建/编辑客户与商机表单）：
 * - 始终以「真实头像（含首字母兜底）+ 姓名」垂直居中展示当前负责人；
 * - 宿主环境调用原生选人组件；独立环境展开头像+姓名选项列表并支持手动输入用户 ID。
 */
export function OwnerPicker({
  value,
  onChange,
  allowDefault = true,
  disabled = false,
}: {
  /** null 表示采用默认当前用户（仅 allowDefault=true 时生效） */
  value: number | null
  onChange: (next: number | null) => void
  allowDefault?: boolean
  disabled?: boolean
}) {
  const { currentUserId } = useAppShell()
  const dootask = useDooTask()
  const [popoverOpen, setPopoverOpen] = useState(false)
  const [manualInput, setManualInput] = useState('')

  const effectiveId =
    value != null && value > 0
      ? value
      : (dootask.user?.userid ?? currentUserId ?? 0)

  const parsedManual = Number(manualInput.trim())
  const previewManualId =
    Number.isFinite(parsedManual) && parsedManual > 0 ? parsedManual : 0

  const idsToResolve = useMemo(() => {
    const out: Array<number> = []
    if (effectiveId > 0) out.push(effectiveId)
    if (previewManualId > 0) out.push(previewManualId)
    return out
  }, [effectiveId, previewManualId])

  const userOf = useUsers(idsToResolve)

  const displayUser: UserLite = useMemo(() => {
    if (effectiveId > 0) {
      const resolved = userOf(effectiveId)
      if (
        dootask.user &&
        dootask.user.userid === effectiveId &&
        (!resolved.avatar || resolved.nickname.startsWith('用户#'))
      ) {
        return {
          userid: effectiveId,
          nickname: dootask.user.nickname || resolved.nickname,
          email: dootask.user.email || resolved.email,
          avatar: dootask.user.userimg || resolved.avatar,
        }
      }
      return resolved
    }
    return { userid: 0, nickname: '当前用户' }
  }, [effectiveId, userOf, dootask.user])

  const cachedUsers = useMemo(() => {
    const list = getCachedUsers()
    if (
      displayUser.userid > 0 &&
      !list.some((u) => u.userid === displayUser.userid)
    ) {
      return [displayUser, ...list]
    }
    return list
    // popoverOpen 打开时刷新一次缓存列表
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [popoverOpen, displayUser])

  async function handleChooseClick() {
    if (disabled) return
    const res = await pickUsers({
      value: effectiveId > 0 ? [effectiveId] : [],
      multiple: false,
    })
    if (res.status === 'picked') {
      onChange(res.ids[0])
    } else if (res.status === 'standalone') {
      setManualInput(value && value > 0 ? String(value) : '')
      setPopoverOpen(true)
    }
  }

  function commitManual() {
    if (previewManualId > 0) {
      onChange(previewManualId)
      setPopoverOpen(false)
      setManualInput('')
    }
  }

  const isDefault = allowDefault && value == null

  return (
    <div className="flex items-center gap-2">
      <Popover open={popoverOpen} onOpenChange={setPopoverOpen}>
        <PopoverTrigger asChild>
          <button
            type="button"
            disabled={disabled}
            onClick={(e) => {
              e.preventDefault()
              void handleChooseClick()
            }}
            className={cn(
              'flex min-w-0 flex-1 items-center justify-between gap-2 pl-[10px] pr-3 text-left',
              fieldBaseClass,
              fieldHeightClass,
            )}
          >
            <span className="flex min-w-0 items-center gap-1.5">
              <UserAvatar user={displayUser} size="picker" />
              <span className="truncate text-sm font-medium text-foreground">
                {displayUser.nickname}
              </span>
              {isDefault && (
                <span className="shrink-0 rounded-full bg-[var(--block)] px-1.5 py-0.5 text-[11px] leading-none text-[var(--text-3)]">
                  默认
                </span>
              )}
            </span>
            <span className="inline-flex shrink-0 items-center gap-1 text-xs text-[var(--text-3)]">
              <Users className="size-3.5" />
              <span>更换</span>
              <ChevronDown className="size-3.5" />
            </span>
          </button>
        </PopoverTrigger>

        <PopoverContent
          align="start"
          className="w-72 overflow-hidden p-0"
          onOpenAutoFocus={(e) => e.preventDefault()}
        >
          <div className="border-b border-[var(--separator)] px-3 py-2 text-xs font-medium text-[var(--text-3)]">
            选择负责人
          </div>

          {cachedUsers.length > 0 && (
            <ul className="max-h-48 divide-y divide-[var(--separator)] overflow-y-auto">
              {cachedUsers.map((u) => {
                const selected = u.userid === effectiveId
                return (
                  <li key={u.userid}>
                    <button
                      type="button"
                      onClick={() => {
                        onChange(u.userid)
                        setPopoverOpen(false)
                      }}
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
                value={manualInput}
                onChange={(e) => setManualInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault()
                    commitManual()
                  }
                }}
                placeholder="用户 ID"
                className="h-8 flex-1 text-xs"
              />
              <Button
                type="button"
                size="sm"
                className="rounded-full"
                disabled={previewManualId <= 0}
                onClick={commitManual}
              >
                确定
              </Button>
            </div>
            {previewManualId > 0 && (
              <div className="flex items-center gap-2 pt-0.5 text-xs text-[var(--text-2)]">
                <UserAvatar user={userOf(previewManualId)} size="sm" />
                <span className="truncate">
                  {userOf(previewManualId).nickname}
                </span>
              </div>
            )}
          </div>
        </PopoverContent>
      </Popover>

      {allowDefault && value != null && (
        <Button
          type="button"
          variant="ghost"
          size="sm"
          disabled={disabled}
          onClick={() => onChange(null)}
          title="恢复为当前用户"
          className="shrink-0 text-[var(--text-2)]"
        >
          <RotateCcw className="size-3.5" />
          默认
        </Button>
      )}
    </div>
  )
}
