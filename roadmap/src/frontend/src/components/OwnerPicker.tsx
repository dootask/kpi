import { useState } from 'react'
import { ChevronDown, User as UserIcon, X } from 'lucide-react'
import { UserAvatar } from '@/components/Badges'
import { pickHostUsers, seedUserProfiles } from '@/lib/dootask'
import { useLocale } from '@/lib/i18n'
import type { UserLite } from '@/lib/types'

export interface OwnerPickerProps {
  userid: number
  name: string
  avatar: string
  onChange: (next: UserLite | null) => void
  disabled?: boolean
}

/**
 * 规范选人控件：
 * - 已选态固定 20×20 (size-5) 头像 + pl-[10px] pr-3 gap-1.5，与相邻 16px 图标输入框 (px-3 gap-2) 保持 0px 中心对齐与文字起点对齐；
 * - 未选态 px-3 gap-2 + size-4 图标，切换零位移；
 * - 宿主环境调用 selectUsers + fetchUsers；独立环境提供轻量 ID 输入降级。
 */
export function OwnerPicker({
  userid,
  name,
  avatar,
  onChange,
  disabled = false,
}: OwnerPickerProps) {
  const { t } = useLocale()
  const [standaloneOpen, setStandaloneOpen] = useState(false)
  const [manualId, setManualId] = useState('')
  const [manualName, setManualName] = useState('')

  const hasOwner = userid > 0

  const handleChoose = async () => {
    if (disabled) return
    const res = await pickHostUsers({
      selected: hasOwner ? [userid] : [],
      max: 1,
    })
    if (res.status === 'picked') {
      const picked = res.users[0] ?? null
      onChange(picked)
    } else if (res.status === 'unsupported') {
      setManualId(hasOwner ? String(userid) : '')
      setManualName(name || '')
      setStandaloneOpen((v) => !v)
    }
  }

  const handleManualCommit = () => {
    const parsed = Number(manualId.trim())
    if (!Number.isFinite(parsed) || parsed <= 0) return
    const next: UserLite = {
      userid: parsed,
      nickname: manualName.trim() || `#${parsed}`,
      avatar: '',
    }
    seedUserProfiles([next])
    onChange(next)
    setStandaloneOpen(false)
  }

  return (
    <div className="space-y-2">
      <div className="flex items-center gap-2">
        <button
          type="button"
          disabled={disabled}
          onClick={() => void handleChoose()}
          className={`flex h-8 pointer-coarse:h-10 min-w-0 flex-1 items-center justify-between rounded-lg pointer-coarse:rounded-[10px] border-[1.5px] border-transparent bg-[var(--fill)] text-left text-[14px] pointer-coarse:text-[16px] transition-colors hover:border-[var(--input-border-hover)] focus:border-[var(--input-border-focus)] focus:bg-[var(--block)] focus:outline-none disabled:opacity-50 ${
            hasOwner ? 'pl-[10px] pr-3 gap-1.5' : 'px-3 gap-2'
          }`}
        >
          <span
            className={`flex min-w-0 flex-1 items-center ${
              hasOwner ? 'gap-1.5' : 'gap-2'
            }`}
          >
            {hasOwner ? (
              <UserAvatar
                userid={userid}
                name={name || `#${userid}`}
                avatar={avatar}
                size="sm"
              />
            ) : (
              <UserIcon className="size-4 shrink-0 text-[var(--text-3)]" />
            )}
            <span
              className={`truncate ${
                hasOwner
                  ? 'font-medium text-[var(--text)]'
                  : 'text-[var(--text-3)]'
              }`}
            >
              {hasOwner ? name || `#${userid}` : t('fieldOwnerChoose')}
            </span>
          </span>
          <span className="inline-flex shrink-0 items-center gap-1 text-xs text-[var(--text-3)] whitespace-nowrap">
            <span>{hasOwner ? t('fieldOwnerChange') : ''}</span>
            <ChevronDown className="h-3.5 w-3.5 shrink-0" />
          </span>
        </button>

        {hasOwner && !disabled ? (
          <button
            type="button"
            onClick={() => onChange(null)}
            className="inline-flex h-8 w-8 pointer-coarse:h-10 pointer-coarse:w-10 shrink-0 items-center justify-center rounded-lg bg-[var(--fill)] text-[var(--text-2)] rm-hover-fill"
            title={t('fieldOwnerClear')}
            aria-label={t('fieldOwnerClear')}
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
            placeholder="UID"
            className="rm-input w-24"
          />
          <input
            type="text"
            value={manualName}
            onChange={(e) => setManualName(e.target.value)}
            placeholder={t('fieldOwner')}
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
