import {
  FileText,
  Pencil,
  Play,
  ShieldCheck,
  Trash2,
} from 'lucide-react'
import {
  ProcessTypeBadge,
  RoleBadge,
  StageBadge,
} from '@/components/OnboardingBadges'
import { deleteTemplateApi } from '@/lib/api'
import { confirmAction, showToast } from '@/lib/dootask'
import { useLocale } from '@/lib/i18n'
import type { ProcessTemplate } from '@/lib/types'

interface TemplatesViewProps {
  templates: Array<ProcessTemplate>
  isAdmin: boolean
  onUseTemplate: (tpl: ProcessTemplate) => void
  onEditTemplate: (tpl: ProcessTemplate) => void
  onChanged: () => void
}

export function TemplatesView({
  templates,
  isAdmin,
  onUseTemplate,
  onEditTemplate,
  onChanged,
}: TemplatesViewProps) {
  const { t } = useLocale()

  async function handleDelete(tpl: ProcessTemplate) {
    const ok = await confirmAction({
      title: t('confirmDeleteTplTitle'),
      content: `${t('confirmDeleteTplBody')} (${tpl.name})`,
      okType: 'danger',
    })
    if (!ok) return
    try {
      await deleteTemplateApi(tpl.id)
      void showToast('success', t('toastDeleted'))
      onChanged()
    } catch (err) {
      void showToast('error', (err as Error).message)
    }
  }

  if (templates.length === 0) {
    return (
      <div className="ob-safe-bottom -mx-4 flex-1 overflow-y-auto px-4 md:-mx-6 md:px-6">
        <div className="flex flex-col items-center justify-center rounded-2xl bg-[var(--block)] px-6 py-14 text-center">
          <FileText className="h-10 w-10 text-[var(--text-4)]" />
          <p className="mt-3 text-sm font-medium text-[var(--text)]">
            {t('templatesEmpty')}
          </p>
        </div>
      </div>
    )
  }

  return (
    <div className="ob-safe-bottom -mx-4 flex-1 overflow-y-auto px-4 md:-mx-6 md:px-6">
      <div className="grid grid-cols-1 gap-3.5 lg:grid-cols-2 xl:grid-cols-3">
        {templates.map((tpl) => {
          const mandatoryCount = tpl.items.filter((i) => i.mandatory).length
          return (
            <div
              key={tpl.id}
              className="flex flex-col justify-between rounded-2xl bg-[var(--block)] p-4 transition ob-card-hover"
            >
              <div>
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <h3 className="truncate text-sm font-semibold text-[var(--text)]">
                        {tpl.name}
                      </h3>
                      <ProcessTypeBadge type={tpl.processType} />
                      {tpl.isDefault && (
                        <span className="rounded bg-[var(--fill)] px-1.5 py-0.5 text-[10px] font-medium text-[var(--text-2)]">
                          {t('templateDefaultBadge')}
                        </span>
                      )}
                    </div>
                    {tpl.departmentName && (
                      <p className="mt-0.5 text-xs text-[var(--text-3)]">
                        {tpl.departmentName}
                      </p>
                    )}
                  </div>
                </div>

                {tpl.description && (
                  <p className="mt-2 line-clamp-2 text-xs text-[var(--text-2)]">
                    {tpl.description}
                  </p>
                )}

                <div className="mt-3 flex flex-wrap items-center gap-2 text-[11px] text-[var(--text-2)]">
                  <span className="rounded-md bg-[var(--fill)] px-2 py-0.5 font-medium">
                    {tpl.items.length} {t('itemsUnit')}
                  </span>
                  {mandatoryCount > 0 && (
                    <span className="inline-flex items-center gap-1 rounded-md bg-[var(--danger-soft)] px-2 py-0.5 font-medium text-[var(--danger-text)]">
                      <ShieldCheck className="h-3 w-3" />
                      {mandatoryCount} {t('mandatoryCount')}
                    </span>
                  )}
                </div>

                {/* 清单预览前 4 项 */}
                <div className="mt-3 space-y-1.5 border-t border-[var(--separator)] pt-3">
                  {tpl.items.slice(0, 4).map((item) => (
                    <div
                      key={item.id}
                      className="flex items-center justify-between gap-2 text-xs"
                    >
                      <div className="flex min-w-0 items-center gap-1.5">
                        <StageBadge stage={item.stage} />
                        <span className="truncate text-[var(--text-2)]">
                          {item.title}
                        </span>
                      </div>
                      <div className="flex shrink-0 items-center gap-1">
                        <RoleBadge role={item.ownerRole} />
                        <span className="text-[10px] tabular-nums text-[var(--text-3)]">
                          {item.dueOffsetDays >= 0
                            ? `+${item.dueOffsetDays}d`
                            : `${item.dueOffsetDays}d`}
                        </span>
                      </div>
                    </div>
                  ))}
                  {tpl.items.length > 4 && (
                    <p className="text-[11px] text-[var(--text-3)]">
                      +{tpl.items.length - 4} {t('itemsUnit')}...
                    </p>
                  )}
                </div>
              </div>

              <div className="mt-4 flex items-center justify-between gap-2 border-t border-[var(--separator)] pt-3">
                {isAdmin ? (
                  <button
                    type="button"
                    onClick={() => onUseTemplate(tpl)}
                    className="inline-flex h-9 items-center gap-1.5 rounded-full bg-[var(--primary-soft)] px-3.5 text-xs font-semibold whitespace-nowrap text-[var(--primary-text)] transition hover:bg-[var(--primary-soft-hover)] md:h-8"
                  >
                    <Play className="h-3 w-3" />
                    <span>{t('useTemplate')}</span>
                  </button>
                ) : (
                  <span />
                )}

                {isAdmin && (
                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      onClick={() => onEditTemplate(tpl)}
                      className="inline-flex h-8 items-center gap-1 rounded-lg px-2.5 text-xs font-medium text-[var(--text-2)] transition ob-hover-fill hover:text-[var(--text)]"
                    >
                      <Pencil className="h-3.5 w-3.5" />
                      <span>{t('editTemplate')}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleDelete(tpl)}
                      className="inline-flex h-8 items-center gap-1 rounded-lg px-2 text-xs font-medium text-[var(--danger-text)] transition hover:bg-[var(--danger-soft)]"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                )}
              </div>
            </div>
          )
        })}
      </div>
    </div>
  )
}
