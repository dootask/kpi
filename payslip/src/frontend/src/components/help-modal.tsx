import type { LucideIcon } from 'lucide-react'
import {
  BarChart3,
  BellRing,
  CalendarClock,
  DatabaseBackup,
  FileBadge,
  KeyRound,
  LayoutTemplate,
  MessageSquareWarning,
  Pencil,
  Plus,
  ScrollText,
  Send,
  ShieldCheck,
  UploadCloud,
  UserRound,
} from 'lucide-react'
import { SideDrawer } from '#/components/responsive-modal'
import { useT } from '#/lib/i18n'

/**
 * 应用内帮助中心（管理员）：逐模块讲清每个功能的用途与用法。
 *
 * 文案集中在词典（key 前缀 help.*），与图标解耦；本表只持有标题/段落的
 * 词条 key，渲染时用 t() 取词——别把这些字符串打散到 JSX 拼接里。
 * 注意：这是应用内帮助，与 AI 知识库（ai-kb）各自独立。
 */
interface HelpSection {
  icon: LucideIcon
  titleKey: string
  paragraphKeys: Array<string>
}

const HELP_SECTIONS: Array<HelpSection> = [
  {
    icon: ShieldCheck,
    titleKey: 'help.roles.title',
    paragraphKeys: ['help.roles.p1', 'help.roles.p2'],
  },
  {
    icon: Plus,
    titleKey: 'help.issue.title',
    paragraphKeys: ['help.issue.p1', 'help.issue.p2', 'help.issue.p3'],
  },
  {
    icon: Pencil,
    titleKey: 'help.edit.title',
    paragraphKeys: ['help.edit.p1', 'help.edit.p2', 'help.edit.p3'],
  },
  {
    icon: UploadCloud,
    titleKey: 'help.batch.title',
    paragraphKeys: [
      'help.batch.p1',
      'help.batch.p2',
      'help.batch.p3',
      'help.batch.p4',
    ],
  },
  {
    icon: CalendarClock,
    titleKey: 'help.schedule.title',
    paragraphKeys: ['help.schedule.p1', 'help.schedule.p2'],
  },
  {
    icon: LayoutTemplate,
    titleKey: 'help.template.title',
    paragraphKeys: ['help.template.p1', 'help.template.p2'],
  },
  {
    icon: BarChart3,
    titleKey: 'help.stats.title',
    paragraphKeys: ['help.stats.p1', 'help.stats.p2', 'help.stats.p3'],
  },
  {
    icon: BellRing,
    titleKey: 'help.notify.title',
    paragraphKeys: ['help.notify.p1', 'help.notify.p2'],
  },
  {
    icon: MessageSquareWarning,
    titleKey: 'help.dispute.title',
    paragraphKeys: ['help.dispute.p1', 'help.dispute.p2'],
  },
  {
    icon: Send,
    titleKey: 'help.bot.title',
    paragraphKeys: ['help.bot.p1', 'help.bot.p2'],
  },
  {
    icon: KeyRound,
    titleKey: 'help.viewpw.title',
    paragraphKeys: ['help.viewpw.p1', 'help.viewpw.p2'],
  },
  {
    icon: ScrollText,
    titleKey: 'help.audit.title',
    paragraphKeys: ['help.audit.p1', 'help.audit.p2'],
  },
  {
    icon: DatabaseBackup,
    titleKey: 'help.backup.title',
    paragraphKeys: ['help.backup.p1', 'help.backup.p2'],
  },
  {
    icon: CalendarClock,
    titleKey: 'help.auto.title',
    paragraphKeys: ['help.auto.p1', 'help.auto.p2'],
  },
  {
    icon: FileBadge,
    titleKey: 'help.export.title',
    paragraphKeys: ['help.export.p1', 'help.export.p2'],
  },
  {
    icon: UserRound,
    titleKey: 'help.employee.title',
    paragraphKeys: ['help.employee.p1', 'help.employee.p2'],
  },
]

/**
 * 帮助中心弹层：面向管理员，逐模块说明用途与用法（含一节「员工怎么用」）。
 * 视觉与「操作记录」「数据备份」弹层对齐。
 */
export function HelpModal({
  open,
  onOpenChange,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
}) {
  const { t } = useT()
  return (
    <SideDrawer
      open={open}
      onOpenChange={onOpenChange}
      title={t('help.modal.title')}
      description={t('help.modal.description')}
      className="sm:max-w-[660px]"
    >
      <div className="space-y-2.5">
        <p className="rounded-2xl bg-[var(--primary-soft)] p-3.5 text-sm text-[var(--primary-text)]">
          {t('help.intro')}
          <span className="font-semibold">
            {t('help.intro.highlight')}
          </span>
          {t('help.intro.tail')}
        </p>
        {HELP_SECTIONS.map((section) => (
          <HelpSectionBlock key={section.titleKey} section={section} />
        ))}
      </div>
    </SideDrawer>
  )
}

function HelpSectionBlock({ section }: { section: HelpSection }) {
  const { t } = useT()
  const Icon = section.icon
  return (
    <section className="rounded-2xl bg-[var(--fill-subtle)] p-4 text-sm">
      <h3 className="flex items-center gap-2 font-semibold text-foreground">
        <span className="inline-flex size-6 shrink-0 items-center justify-center rounded-lg bg-[var(--primary-soft)] text-[var(--primary-text)]">
          <Icon className="size-3.5" />
        </span>
        {t(section.titleKey)}
      </h3>
      <div className="mt-2 space-y-1.5 text-xs text-text-2">
        {section.paragraphKeys.map((key) => (
          <p key={key} className="leading-relaxed">
            {t(key)}
          </p>
        ))}
      </div>
    </section>
  )
}
