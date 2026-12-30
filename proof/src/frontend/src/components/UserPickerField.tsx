import { User as UserIcon, X } from 'lucide-react'
import { pickUsersSafe } from '@/lib/dootask'
import type { UserLite } from '@/lib/types'

export interface UserPickerFieldProps {
  value: UserLite | null
  onChange: (user: UserLite | null) => void
  placeholder: string
  title?: string
}

/**
 * Single-user selector aligned strictly to UI_GUIDELINES §5.3:
 * Selected 20x20 (`size-5`) avatar uses `pl-[10px] pr-3 gap-1.5` so avatar center (20px)
 * and text origin (36px) match adjacent 16px-icon inputs (`px-3 gap-2`) with 0px shift.
 */
export function UserPickerField({
  value,
  onChange,
  placeholder,
  title,
}: UserPickerFieldProps) {
  const handlePick = async () => {
    const res = await pickUsersSafe({
      selected: value ? [value.userid] : [],
      max: 1,
      title,
    })
    if (res.status === 'picked') {
      onChange(res.users[0] ?? null)
    }
  }

  return (
    <div className="relative flex items-center">
      <button
        type="button"
        onClick={handlePick}
        className={`flex h-10 md:h-8 pointer-coarse:h-10 w-full min-w-0 items-center rounded-[10px] md:rounded-lg pointer-coarse:rounded-[10px] border-[1.5px] border-transparent bg-[var(--fill)] text-left text-[16px] md:text-[13px] pointer-coarse:text-[16px] transition-colors hover:border-[var(--input-border-hover)] focus:border-[var(--input-border-focus)] focus:bg-[var(--block)] ${
          value ? 'pl-[10px] pr-8 gap-1.5' : 'px-3 gap-2'
        }`}
      >
        {value ? (
          <>
            {value.avatar ? (
              <img
                src={value.avatar}
                alt={value.nickname}
                className="size-5 shrink-0 rounded-full object-cover"
              />
            ) : (
              <span className="inline-flex size-5 shrink-0 items-center justify-center rounded-full bg-[var(--primary-soft)] text-[10px] font-semibold text-[var(--primary-text)]">
                {value.nickname.slice(0, 1).toUpperCase()}
              </span>
            )}
            <span className="min-w-0 flex-1 truncate text-[var(--text)]">
              {value.nickname}
            </span>
          </>
        ) : (
          <>
            <UserIcon className="size-4 shrink-0 text-[var(--text-3)]" />
            <span className="min-w-0 flex-1 truncate text-[var(--text-3)]">
              {placeholder}
            </span>
          </>
        )}
      </button>
      {value && (
        <button
          type="button"
          onClick={() => onChange(null)}
          className="absolute right-2 inline-flex h-5 w-5 items-center justify-center rounded-full text-[var(--text-3)] pf-hover-fill hover:text-[var(--text)]"
          aria-label="Clear"
        >
          <X className="h-3.5 w-3.5" />
        </button>
      )}
    </div>
  )
}
