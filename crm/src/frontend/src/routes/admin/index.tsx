import { createFileRoute, Link } from '@tanstack/react-router'
import { Bell, ChevronRight, Database, Target, Users } from 'lucide-react'
import { AdminGate } from '#/components/admin/admin-gate.tsx'
import { cn } from '#/lib/utils'

// /admin 入口页：提供四个管理功能入口。
export const Route = createFileRoute('/admin/')({ component: AdminIndexPage })

const ENTRIES = [
  {
    to: '/admin/backup',
    icon: Database,
    tone: 'bg-[var(--info-soft)] text-[var(--info-text)]',
    title: '数据备份',
    desc: '备份、还原与下载 CRM 数据库与上传附件',
  },
  {
    to: '/admin/customer-status',
    icon: Users,
    tone: 'bg-[var(--primary-soft)] text-[var(--primary-text)]',
    title: '客户状态',
    desc: '维护客户状态选项（名称 / 颜色 / 排序 / 停用）',
  },
  {
    to: '/admin/opportunity-stage',
    icon: Target,
    tone: 'bg-[var(--violet-soft)] text-[var(--violet-text)]',
    title: '商机阶段',
    desc: '维护商机阶段选项（名称 / 颜色 / 排序 / 停用）',
  },
  {
    to: '/admin/settings',
    icon: Bell,
    tone: 'bg-[var(--warning-soft)] text-[var(--warning-text)]',
    title: '动态推送',
    desc: '配置 CRM 机器人，把变更与到期提醒推送到关联任务',
  },
] as const

function AdminIndexPage() {
  return (
    <AdminGate>
      <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
        {ENTRIES.map(({ to, icon: Icon, tone, title, desc }) => (
          <Link
            key={to}
            to={to}
            className="crm-card-hover flex items-center gap-4 rounded-2xl bg-[var(--block)] p-5 outline-none focus-visible:ring-2 focus-visible:ring-ring/50"
          >
            <span
              className={cn(
                'inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl',
                tone,
              )}
            >
              <Icon className="h-5 w-5" />
            </span>
            <div className="min-w-0 flex-1">
              <p className="text-[15px] font-semibold text-foreground">
                {title}
              </p>
              <p className="mt-0.5 text-xs leading-relaxed text-[var(--text-2)]">
                {desc}
              </p>
            </div>
            <ChevronRight className="h-4 w-4 shrink-0 text-[var(--text-4)]" />
          </Link>
        ))}
      </div>
    </AdminGate>
  )
}
