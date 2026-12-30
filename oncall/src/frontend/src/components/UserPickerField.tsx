import { useState } from 'react'
import { UserPlus, X } from 'lucide-react'
import { UserAvatar } from '@/components/UserAvatar'
import {
  pickDooTaskSingleUser,
  showToast,
  useDooTask,
} from '@/lib/dootask'
import { useLocale } from '@/lib/i18n'
import { seedUserProfiles, useUserProfile } from '@/lib/user-profiles'

export interface SelectedUserValue {
  userid: number
  userName: string
  userAvatar: string
}

interface UserPickerFieldProps {
  value: SelectedUserValue | null
  onChange: (next: SelectedUserValue | null) => void
  placeholder?: string
  clearable?: boolean
  disabled?: boolean
  disabledUserIds?: Array<number>
}

/**
 * 全系统一原生选人条：
 * - 高度与普通输入框严格对齐（min-h-10 md:min-h-8）
 * - 宿主环境点击直接唤起 DooTask 原生 selectUsers({ max: 1 })
 * - 选中态展示圆形头像 + 真实昵称 + 更换/清除按钮（均 whitespace-nowrap shrink-0）
 * - 非宿主独立环境降级为手动输入真实用户 ID 与昵称（绝不展示虚拟演示用户下拉）
 */
export function UserPickerField({
  value,
  onChange,
  placeholder,
  clearable = true,
  disabled = false,
  disabledUserIds,
}: UserPickerFieldProps) {
  const { t } = useLocale()
  const { hosted } = useDooTask()
  const cached = useUserProfile(value?.userid ?? 0)

  const [manualOpen, setManualOpen] = useState(false)
  const [manualId, setManualId] = useState('')
  const [manualName, setManualName] = useState('')

  const resolvedName = cached?.nickname || value?.userName || ''
  const resolvedAvatar = cached?.avatar || value?.userAvatar || ''

  const handlePick = async () => {
    if (disabled) return
    if (hosted) {
      const picked = await pickDooTaskSingleUser(
        value?.userid,
        disabledUserIds,
      )
      if (picked) {
        seedUserProfiles([
          {
            userid: picked.userid,
            nickname: picked.userName,
            avatar: picked.userAvatar,
          },
        ])
        onChange(picked)
      }
      return
    }

    // 非宿主独立模式：降级手动输入
    setManualId(value ? String(value.userid) : '')
    setManualName(value ? resolvedName : '')
    setManualOpen((prev) => !prev)
  }

  const handleApplyManual = async () => {
    const uid = Number(manualId.trim())
    if (!Number.isInteger(uid) || uid <= 0) {
      await showToast('warning', t('manualUserIdInvalid'))
      return
    }
    const name = manualName.trim() || `用户#${uid}`
    onChange({
      userid: uid,
      userName: name,
      userAvatar: '',
    })
    setManualOpen(false)
  }

  return (
    <div className="min-w-0 space-y-1.5">
      <div
        role="button"
        tabIndex={disabled ? -1 : 0}
        aria-disabled={disabled}
        onClick={() => void handlePick()}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault()
            void handlePick()
          }
        }}
        className={`flex min-h-10 md:min-h-8 w-full min-w-0 items-center justify-between gap-2 rounded-[10px] md:rounded-lg border-[1.5px] border-transparent bg-[var(--fill)] py-1 text-left transition-colors outline-none ${
          value ? 'pl-[10px] pr-3' : 'px-3'
        } ${
          disabled
            ? 'cursor-not-allowed opacity-50'
            : 'cursor-pointer hover:border-[var(--input-border-hover)] focus:border-[var(--input-border-focus)] focus:bg-[var(--block)]'
        }`}
      >
        {value ? (
          <div className="flex min-w-0 flex-1 items-center gap-1.5">
            <UserAvatar
              userid={value.userid}
              name={resolvedName}
              avatar={resolvedAvatar}
              size="xs"
            />
            <span className="truncate text-[16px] md:text-[13px] font-medium text-foreground">
              {resolvedName}
            </span>
          </div>
        ) : (
          <div className="flex min-w-0 flex-1 items-center gap-2 text-[16px] md:text-[13px] text-text-3">
            <UserPlus className="h-4 w-4 shrink-0" />
            <span className="truncate">
              {placeholder || t('selectColleaguePlaceholder')}
            </span>
          </div>
        )}

        <div className="flex shrink-0 items-center gap-1">
          <span className="whitespace-nowrap shrink-0 rounded-md bg-block px-2 py-0.5 text-xs font-medium text-text-2">
            {value ? t('changeMember') : t('pickMember')}
          </span>
          {value && clearable && !disabled ? (
            <button
              type="button"
              aria-label={t('clearMember')}
              onClick={(e) => {
                e.stopPropagation()
                onChange(null)
              }}
              className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-md text-text-3 transition-colors oc-hover-fill hover:text-foreground"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          ) : null}
        </div>
      </div>

      {!hosted && manualOpen ? (
        <div className="flex flex-wrap items-center gap-2 rounded-xl bg-block-2 p-2">
          <input
            type="number"
            min={1}
            className="oc-input w-24 shrink-0"
            value={manualId}
            onChange={(e) => setManualId(e.target.value)}
            placeholder={t('manualUserIdPlaceholder')}
          />
          <input
            type="text"
            className="oc-input min-w-0 flex-1"
            value={manualName}
            onChange={(e) => setManualName(e.target.value)}
            placeholder={t('manualUserNamePlaceholder')}
          />
          <button
            type="button"
            onClick={() => void handleApplyManual()}
            className="oc-btn-primary !h-9 md:!h-8 !px-3 !text-xs whitespace-nowrap shrink-0"
          >
            {t('confirm')}
          </button>
        </div>
      ) : null}
    </div>
  )
}
