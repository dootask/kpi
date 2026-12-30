import { AlignJustify, Rows3 } from 'lucide-react'
import { cn } from '#/lib/utils'
import { segmentClass, segmentListClass } from '#/components/ui/controls'

export type ListView = 'simple' | 'detailed'

const OPTIONS = [
  { value: 'simple', label: '简洁', title: '简洁列表', icon: AlignJustify },
  { value: 'detailed', label: '详细', title: '详细列表', icon: Rows3 },
] as const

/** 列表「简洁 / 详细」视图切换段控件。详细模式额外展示最近一条跟进。 */
export function ViewToggle({
  value,
  onChange,
  className,
}: {
  value: ListView
  onChange: (v: ListView) => void
  className?: string
}) {
  return (
    <div className={cn(segmentListClass, 'shrink-0', className)}>
      {OPTIONS.map(({ value: v, label, title, icon: Icon }) => (
        <button
          key={v}
          type="button"
          onClick={() => onChange(v)}
          title={title}
          aria-pressed={value === v}
          className={cn(
            segmentClass(value === v),
            'h-[26px] gap-1 px-2.5 text-xs',
          )}
        >
          <Icon className="size-3.5" />
          {label}
        </button>
      ))}
    </div>
  )
}
