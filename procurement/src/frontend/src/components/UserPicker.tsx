import { User, Users } from 'lucide-react'
import { UserAvatar } from '@/components/ProcurementBadges'
import { pickHostUsers, showToast, useDooTask } from '@/lib/dootask'
import { useLocale } from '@/lib/i18n'

/**
 * 20x20 (size-5) avatar picker with exact 0px center alignment to adjacent size-4 icon inputs:
 * - Icon input: px-3 (12px) + size-4 (16px) + gap-2 (8px) => center 20px, text start 36px
 * - Selected picker: pl-[10px] + size-5 (20px) + gap-1.5 (6px) => center 20px, text start 36px
 * - Unselected picker: px-3 + size-4 + gap-2 => zero shift on toggle
 */
export function UserPicker({
  userid,
  name,
  placeholder,
  onChange,
  disabled = false,
}: {
  userid: number
  name: string
  placeholder?: string
  onChange: (next: { userid: number; name: string }) => void
  disabled?: boolean
}) {
  const { hosted } = useDooTask()
  const { locale } = useLocale()
  const hasSelected = userid > 0 || name.trim() !== ''

  async function handlePick() {
    if (disabled) return
    if (hosted) {
      const picked = await pickHostUsers({
        selected: userid > 0 ? [userid] : [],
        max: 1,
      })
      if (picked && picked.length > 0) {
        onChange({ userid: picked[0].userid, name: picked[0].nickname })
      } else if (picked && picked.length === 0) {
        onChange({ userid: 0, name: '' })
      }
      return
    }
    await showToast(
      'info',
      locale === 'zh'
        ? '请在 DooTask 客户端内选择成员'
        : 'Please select a member inside DooTask',
    )
  }

  return (
    <button
      type="button"
      disabled={disabled}
      onClick={() => void handlePick()}
      className={`inline-flex h-10 md:h-8 pointer-coarse:h-10 w-full min-w-0 items-center justify-between rounded-[10px] md:rounded-lg pointer-coarse:rounded-[10px] bg-[var(--fill)] text-[16px] md:text-[13px] pointer-coarse:text-[16px] text-left outline-none transition-colors border-[1.5px] border-transparent hover:border-[var(--input-border-hover)] focus:border-[var(--input-border-focus)] focus:bg-[var(--block)] disabled:opacity-50 ${
        hasSelected ? 'pl-[10px] pr-3 gap-1.5' : 'px-3 gap-2'
      }`}
    >
      <span
        className={`flex min-w-0 flex-1 items-center ${
          hasSelected ? 'gap-1.5' : 'gap-2'
        }`}
      >
        {hasSelected ? (
          <UserAvatar userid={userid} name={name} size={20} />
        ) : (
          <User className="size-4 shrink-0 text-[var(--text-3)]" />
        )}
        <span
          className={`truncate ${
            hasSelected ? 'text-[var(--text)]' : 'text-[var(--text-3)]'
          }`}
        >
          {hasSelected
            ? name || `#${userid}`
            : placeholder || (locale === 'zh' ? '选择成员' : 'Select member')}
        </span>
      </span>
      <Users className="h-3.5 w-3.5 shrink-0 text-[var(--text-3)]" />
    </button>
  )
}
