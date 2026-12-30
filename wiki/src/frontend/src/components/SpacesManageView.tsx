import {
  AlertCircle,
  BookOpen,
  Briefcase,
  Globe,
  LifeBuoy,
  Lock,
  Pencil,
  Plus,
  Share2,
  ShieldCheck,
  Sparkles,
  Trash2,
} from 'lucide-react'
import type { WikiSpace } from '@/lib/types'

function SpaceIcon({ icon }: { icon: string }) {
  const cls = 'w-5 h-5 text-[var(--primary-text)]'
  switch (icon) {
    case 'shield-check':
      return <ShieldCheck className={cls} />
    case 'sparkles':
      return <Sparkles className={cls} />
    case 'briefcase':
      return <Briefcase className={cls} />
    case 'life-buoy':
      return <LifeBuoy className={cls} />
    default:
      return <BookOpen className={cls} />
  }
}

interface SpacesManageViewProps {
  spaces: Array<WikiSpace>
  onOpenSpace: (spaceId: string) => void
  onCreateSpace: () => void
  onEditSpace: (space: WikiSpace) => void
  onDeleteSpace: (space: WikiSpace) => void
  onShareSpace: (space: WikiSpace) => void
}

export function SpacesManageView({
  spaces,
  onOpenSpace,
  onCreateSpace,
  onEditSpace,
  onDeleteSpace,
  onShareSpace,
}: SpacesManageViewProps) {
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="text-base font-semibold">全部知识空间（{spaces.length}）</h2>
          <p className="text-xs text-[var(--text-3)] mt-0.5">
            按团队或产品线管理独立空间权限，支持一键开启对外免登录帮助中心。
          </p>
        </div>
        <button
          type="button"
          onClick={onCreateSpace}
          className="h-10 md:h-8 px-3.5 rounded-[10px] md:rounded-lg bg-[var(--brand)] text-white text-xs font-medium inline-flex items-center gap-1.5 wiki-hover-primary whitespace-nowrap shrink-0"
        >
          <Plus className="w-3.5 h-3.5" />
          <span>新建知识空间</span>
        </button>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
        {spaces.map((sp) => (
          <div
            key={sp.id}
            className="rounded-2xl bg-[var(--block)] p-5 flex flex-col justify-between gap-4 border border-[var(--separator)] card-hover"
          >
            <div className="space-y-3">
              <div className="flex items-start justify-between gap-3">
                <button
                  type="button"
                  onClick={() => onOpenSpace(sp.id)}
                  className="flex items-center gap-3 min-w-0 text-left group"
                >
                  <div className="w-10 h-10 rounded-xl bg-[var(--primary-soft)] flex items-center justify-center shrink-0">
                    <SpaceIcon icon={sp.icon} />
                  </div>
                  <div className="min-w-0">
                    <div className="text-[15px] font-semibold truncate group-hover:text-[var(--primary-text)] transition-colors">
                      {sp.name}
                    </div>
                    <div className="text-[11px] text-[var(--text-3)] font-mono truncate">
                      /p/{sp.slug}
                    </div>
                  </div>
                </button>

                {sp.isPublic ? (
                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-[var(--primary-soft)] text-[var(--primary-text)] text-[11px] font-medium whitespace-nowrap shrink-0">
                    <Globe className="w-3 h-3" />
                    公开帮助中心
                  </span>
                ) : (
                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-[var(--fill)] text-[var(--text-2)] text-[11px] whitespace-nowrap shrink-0">
                    <Lock className="w-3 h-3" />
                    {sp.accessScope === 'restricted'
                      ? '指定成员/部门'
                      : sp.accessScope === 'all_read'
                        ? '全员只读'
                        : '内部全员'}
                  </span>
                )}
              </div>

              <p className="text-xs text-[var(--text-2)] leading-relaxed line-clamp-2 min-h-[2.25rem]">
                {sp.description || '暂无空间简介'}
              </p>

              <div className="flex flex-wrap items-center gap-3 text-xs text-[var(--text-3)]">
                <span>共 {sp.docCount} 篇文档</span>
                <span>已发布 {sp.publishedCount} 篇</span>
                {sp.staleCount > 0 && (
                  <span className="inline-flex items-center gap-1 text-[var(--warning-text)] font-medium">
                    <AlertCircle className="w-3.5 h-3.5" />
                    {sp.staleCount} 篇待复核
                  </span>
                )}
              </div>
            </div>

            <div className="flex items-center justify-between gap-2 pt-3 border-t border-[var(--separator)]">
              <button
                type="button"
                onClick={() => onOpenSpace(sp.id)}
                className="h-8 px-3 rounded-lg bg-[var(--fill-button)] text-xs font-medium wiki-hover-fill whitespace-nowrap"
              >
                进入文档
              </button>
              <div className="flex items-center gap-1">
                {sp.isPublic && (
                  <button
                    type="button"
                    onClick={() => onShareSpace(sp)}
                    className="h-8 px-2.5 rounded-lg bg-[var(--primary-soft)] text-[var(--primary-text)] text-xs font-medium inline-flex items-center gap-1 hover:bg-[var(--primary-soft-hover)] whitespace-nowrap"
                  >
                    <Share2 className="w-3.5 h-3.5" />
                    <span>分享嵌入</span>
                  </button>
                )}
                {sp.canManage && (
                  <>
                    <button
                      type="button"
                      onClick={() => onEditSpace(sp)}
                      className="w-8 h-8 rounded-lg flex items-center justify-center text-[var(--text-2)] wiki-hover-fill"
                      title="配置空间"
                    >
                      <Pencil className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => onDeleteSpace(sp)}
                      className="w-8 h-8 rounded-lg flex items-center justify-center text-[var(--text-3)] hover:bg-[var(--danger-soft)] hover:text-[var(--danger-text)]"
                      title="删除空间"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </>
                )}
              </div>
            </div>
          </div>
        ))}
      </div>
    </div>
  )
}
