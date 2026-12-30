import { useMemo, useState } from 'react'
import { LayoutTemplate, Plus, Trash2 } from 'lucide-react'
import { Drawer } from '@/components/Drawer'
import { MiniCanvasPreview } from '@/components/MiniCanvasPreview'
import { confirmAction, showToast, useHost } from '@/lib/dootask'
import { useLocale } from '@/lib/i18n'
import type { TemplateItemDTO, UserProfile } from '@/lib/types'

interface TemplateCenterDrawerProps {
  open: boolean
  templates: TemplateItemDTO[]
  currentUser: UserProfile | null
  onOpenChange: (open: boolean) => void
  onUseTemplate: (tpl: TemplateItemDTO) => Promise<void>
  onDeleteTemplate: (tpl: TemplateItemDTO) => Promise<void>
}

export function TemplateCenterDrawer({
  open,
  templates,
  currentUser,
  onOpenChange,
  onUseTemplate,
  onDeleteTemplate,
}: TemplateCenterDrawerProps) {
  const { theme } = useHost()
  const { locale, t } = useLocale()
  const [filter, setFilter] = useState<'all' | 'builtin' | 'team' | 'personal'>('all')
  const [usingId, setUsingId] = useState<string | null>(null)
  const isDark = theme === 'dark'

  const filtered = useMemo(() => {
    return templates.filter((item) => {
      if (filter === 'all') return true
      if (filter === 'builtin') return item.builtIn
      if (filter === 'team') return !item.builtIn && item.scope === 'team'
      return !item.builtIn && item.scope === 'personal'
    })
  }, [templates, filter])

  const handleUse = async (tpl: TemplateItemDTO) => {
    if (usingId) return
    setUsingId(tpl.id)
    try {
      await onUseTemplate(tpl)
      onOpenChange(false)
    } catch (err) {
      await showToast('error', (err as Error).message || t('saveFailed'))
    } finally {
      setUsingId(null)
    }
  }

  const handleDelete = async (tpl: TemplateItemDTO) => {
    const ok = await confirmAction({
      title: t('deleteTemplateConfirmTitle'),
      content: t('deleteTemplateConfirmBody', { name: tpl.name }),
      okType: 'danger',
    })
    if (!ok) return
    await onDeleteTemplate(tpl)
  }

  return (
    <Drawer
      open={open}
      onOpenChange={onOpenChange}
      title={t('templateLibrary')}
      description={t('templateLibraryDesc')}
      sizeClassName="md:max-w-[680px]"
    >
      <div className="space-y-4">
        {/* Filter segmented bar: concentric rounded-[12px] p-0.5 + rounded-[10px] h-[28px] */}
        <div
          role="tablist"
          className="inline-flex flex-wrap items-center rounded-[12px] bg-[var(--fill)] p-0.5 select-none"
        >
          {(
            [
              ['all', t('templateFilterAll')],
              ['builtin', t('templateFilterBuiltin')],
              ['team', t('templateFilterTeam')],
              ['personal', t('templateFilterPersonal')],
            ] as const
          ).map(([key, label]) => {
            const active = filter === key
            return (
              <button
                key={key}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => setFilter(key)}
                className={`inline-flex h-[28px] items-center rounded-[10px] px-3 text-xs font-medium whitespace-nowrap transition-colors ${
                  active
                    ? 'bg-[var(--segment)] text-[var(--text)] shadow-[var(--segment-shadow)]'
                    : 'text-[var(--text-2)] hover:text-[var(--text)]'
                }`}
              >
                {label}
              </button>
            )
          })}
        </div>

        {filtered.length === 0 ? (
          <div className="flex flex-col items-center justify-center rounded-2xl bg-[var(--block-2)] px-6 py-12 text-center">
            <LayoutTemplate className="h-8 w-8 text-[var(--text-4)]" />
            <p className="mt-2.5 text-sm font-medium text-[var(--text)]">
              {t('noTemplates')}
            </p>
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            {filtered.map((tpl) => {
              const title =
                locale === 'en' && tpl.nameEn ? tpl.nameEn : tpl.name
              const desc =
                locale === 'en' && tpl.descriptionEn
                  ? tpl.descriptionEn
                  : tpl.description
              const canDelete =
                !tpl.builtIn &&
                Boolean(currentUser) &&
                (currentUser!.isAdmin || currentUser!.id === tpl.createdBy)

              return (
                <div
                  key={tpl.id}
                  className="group flex flex-col overflow-hidden rounded-2xl bg-[var(--block-2)] transition-colors"
                >
                  <div className="relative">
                    <MiniCanvasPreview
                      shapes={tpl.previewShapes}
                      dark={isDark}
                      heightClassName="h-28"
                      roundedClassName="rounded-t-2xl"
                    />
                    <span className="pointer-events-none absolute left-2.5 top-2.5 inline-flex items-center rounded-full bg-[var(--block)]/90 px-2 py-0.5 text-[11px] font-medium text-[var(--text-2)] backdrop-blur-sm">
                      {tpl.builtIn
                        ? t('templateFilterBuiltin')
                        : tpl.scope === 'team'
                          ? t('templateFilterTeam')
                          : t('templateFilterPersonal')}
                    </span>
                    {canDelete && (
                      <button
                        type="button"
                        onClick={() => void handleDelete(tpl)}
                        aria-label={t('delete')}
                        className="absolute right-2.5 top-2.5 inline-flex h-7 w-7 items-center justify-center rounded-lg bg-[var(--block)]/85 text-[var(--text-3)] transition-colors hover:bg-[var(--danger-soft)] hover:text-[var(--danger-text)]"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    )}
                  </div>

                  <div className="flex flex-1 flex-col justify-between p-3">
                    <div>
                      <div className="flex items-center justify-between gap-2">
                        <h3 className="truncate text-[13px] font-semibold text-[var(--text)]">
                          {title}
                        </h3>
                        <span className="shrink-0 text-[11px] tabular-nums text-[var(--text-3)]">
                          {t('elementsCount', { count: tpl.elementCount })}
                        </span>
                      </div>
                      <p className="mt-1 line-clamp-2 text-xs leading-relaxed text-[var(--text-3)]">
                        {desc}
                      </p>
                    </div>

                    <button
                      type="button"
                      disabled={usingId === tpl.id}
                      onClick={() => void handleUse(tpl)}
                      className="mt-3 inline-flex h-8 pointer-coarse:h-9 w-full items-center justify-center gap-1.5 rounded-lg bg-[var(--brand)] px-3 text-xs font-medium text-white transition-colors wb-hover-primary disabled:opacity-50"
                    >
                      <Plus className="h-3.5 w-3.5 shrink-0" />
                      <span>
                        {usingId === tpl.id ? t('creating') : t('useTemplate')}
                      </span>
                    </button>
                  </div>
                </div>
              )
            })}
          </div>
        )}
      </div>
    </Drawer>
  )
}
