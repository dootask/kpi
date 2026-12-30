import { User } from 'lucide-react'
import { pickUsersSafe } from '@/lib/dootask'
import { useT } from '@/lib/i18n'
import { AppSelect } from '@/components/AppSelect'
import type { EmployeeProfile } from '@/lib/types'

interface UserPickerFieldProps {
  value: number
  employees: EmployeeProfile[]
  onChange: (userid: number, name?: string) => void
  placeholder?: string
}

/**
 * Host-native user selector with 20x20 avatar aligned 0px with 16px icons
 * (pl-[10px] pr-3 gap-1.5 per UI_GUIDELINES.md §5.3), with employee list dropdown fallback.
 */
export function UserPickerField({
  value,
  employees,
  onChange,
  placeholder,
}: UserPickerFieldProps) {
  const t = useT()
  const selectedEmp = employees.find((e) => e.userid === value)

  async function handlePickHost() {
    const res = await pickUsersSafe({
      selected: value > 0 ? [value] : [],
      max: 1,
      title: t('选择成员', 'Select Member'),
    })
    if (res.status === 'picked' && res.users.length > 0) {
      onChange(res.users[0].userid, res.users[0].nickname)
    }
  }

  return (
    <div className="flex items-center gap-2">
      <div className="min-w-0 flex-1">
        <AppSelect
          value={value > 0 ? String(value) : ''}
          onValueChange={(v) => {
            const id = Number(v) || 0
            const emp = employees.find((e) => e.userid === id)
            onChange(id, emp?.name)
          }}
          placeholder={placeholder ?? t('选择成员', 'Select member')}
          options={employees.map((e) => ({
            value: String(e.userid),
            label: `${e.name} (${e.employee_no || `#${e.userid}`})`,
          }))}
        />
      </div>
      <button
        type="button"
        onClick={handlePickHost}
        className={`inline-flex h-10 md:h-8 pointer-coarse:h-10 shrink-0 items-center rounded-[10px] md:rounded-lg pointer-coarse:rounded-[10px] bg-[var(--fill)] text-xs font-medium text-[var(--text)] transition-colors lv-hover-fill whitespace-nowrap ${
          selectedEmp ? 'pl-[10px] pr-3 gap-1.5' : 'px-3 gap-2'
        }`}
      >
        {selectedEmp ? (
          selectedEmp.avatar ? (
            <img
              src={selectedEmp.avatar}
              alt={selectedEmp.name}
              className="size-5 shrink-0 rounded-full object-cover"
            />
          ) : (
            <span className="inline-flex size-5 shrink-0 items-center justify-center rounded-full bg-[var(--primary-soft)] text-[11px] font-semibold text-[var(--primary-text)]">
              {selectedEmp.name.slice(0, 1)}
            </span>
          )
        ) : (
          <User className="size-4 shrink-0 text-[var(--text-3)]" />
        )}
        <span>{t('选人', 'Pick')}</span>
      </button>
    </div>
  )
}
