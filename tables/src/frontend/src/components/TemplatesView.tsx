import { useState } from 'react'
import {
  Boxes,
  CalendarDays,
  Cpu,
  PartyPopper,
  Plus,
  ShoppingCart,
  Sigma,
  Sparkles,
  Table2,
} from 'lucide-react'
import { useLocale } from '@/lib/i18n'
import type { TemplateInfo } from '@/lib/types'

interface TemplatesViewProps {
  templates: TemplateInfo[]
  hasActiveWorkbook: boolean
  onCreateWorkbookFromTemplate: (tpl: TemplateInfo) => Promise<void>
  onCreateTableFromTemplate: (tpl: TemplateInfo) => Promise<void>
  onAICreateTable: () => void
}

function TemplateIcon({ icon }: { icon: string }) {
  switch (icon) {
    case 'shopping-cart':
      return <ShoppingCart className="h-5 w-5" />
    case 'package':
    case 'boxes':
      return <Boxes className="h-5 w-5" />
    case 'calendar':
    case 'megaphone':
      return <CalendarDays className="h-5 w-5" />
    case 'cpu':
    case 'rocket':
      return <Cpu className="h-5 w-5" />
    case 'party-popper':
    case 'wallet':
      return <PartyPopper className="h-5 w-5" />
    default:
      return <Sparkles className="h-5 w-5" />
  }
}

export function TemplatesView({
  templates,
  hasActiveWorkbook,
  onCreateWorkbookFromTemplate,
  onCreateTableFromTemplate,
  onAICreateTable,
}: TemplatesViewProps) {
  const { locale, t } = useLocale()
  const [busyId, setBusyId] = useState<string | null>(null)

  async function runAction(
    key: string,
    fn: () => Promise<void>,
  ) {
    setBusyId(key)
    try {
      await fn()
    } finally {
      setBusyId(null)
    }
  }

  return (
    <div className="tb-safe-bottom flex-1 space-y-4 overflow-y-auto">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="space-y-1">
          <h2 className="text-base font-semibold text-[var(--text)]">
            {t('templatesTitle')}
          </h2>
          <p className="text-xs text-[var(--text-3)]">
            {t('templatesSubtitle')}
          </p>
        </div>

        <button
          type="button"
          onClick={onAICreateTable}
          className="inline-flex h-8 items-center gap-1.5 rounded-full bg-[var(--primary-soft)] px-3.5 text-xs font-medium text-[var(--primary-text)] transition hover:bg-[var(--primary-soft-hover)]"
        >
          <Sparkles className="h-3.5 w-3.5" />
          <span>{t('aiCreateTable')}</span>
        </button>
      </div>

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-3">
        {templates.map((tpl) => {
          const title = locale === 'en' ? tpl.name_en || tpl.name : tpl.name
          const desc =
            locale === 'en'
              ? tpl.description_en || tpl.description
              : tpl.description
          return (
            <div
              key={tpl.id}
              className="flex flex-col justify-between gap-4 rounded-2xl bg-[var(--block)] p-4 transition tb-card-hover"
            >
              <div className="space-y-3">
                <div className="flex items-start gap-3">
                  <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[var(--primary-soft)] text-[var(--primary-text)]">
                    <TemplateIcon icon={tpl.icon} />
                  </span>
                  <div className="min-w-0 flex-1">
                    <h3 className="truncate text-sm font-semibold text-[var(--text)]">
                      {title}
                    </h3>
                    <p className="mt-1 line-clamp-2 text-xs leading-relaxed text-[var(--text-2)]">
                      {desc}
                    </p>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                  <span className="inline-flex items-center gap-1 rounded-full bg-[var(--fill)] px-2.5 py-0.5 text-[var(--text-2)]">
                    <Table2 className="h-3 w-3" />
                    {t('templateFields', { n: tpl.field_count })}
                  </span>
                  <span className="inline-flex items-center gap-1 rounded-full bg-[var(--primary-soft)] px-2.5 py-0.5 font-medium text-[var(--primary-text)]">
                    <Sigma className="h-3 w-3" />
                    {t('templateFormulas', { n: tpl.formula_count })}
                  </span>
                  <span className="inline-flex items-center rounded-full bg-[var(--fill)] px-2.5 py-0.5 text-[var(--text-2)]">
                    {t('templateRows', { n: tpl.sample_rows })}
                  </span>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2 border-t border-[var(--separator)] pt-3">
                <button
                  type="button"
                  disabled={busyId !== null}
                  onClick={() =>
                    void runAction(`wb:${tpl.id}`, () =>
                      onCreateWorkbookFromTemplate(tpl),
                    )
                  }
                  className="inline-flex h-8 flex-1 items-center justify-center gap-1.5 rounded-full bg-[var(--brand)] px-3 text-xs font-medium text-white transition tb-hover-primary disabled:opacity-50"
                >
                  <Plus className="h-3.5 w-3.5" />
                  <span>{t('templateUseWorkbook')}</span>
                </button>
                {hasActiveWorkbook && (
                  <button
                    type="button"
                    disabled={busyId !== null}
                    onClick={() =>
                      void runAction(`tbl:${tpl.id}`, () =>
                        onCreateTableFromTemplate(tpl),
                      )
                    }
                    className="inline-flex h-8 items-center justify-center rounded-full bg-[var(--fill-button)] px-3 text-xs font-medium text-[var(--text)] transition hover:bg-[var(--fill-button-hover)] disabled:opacity-50"
                  >
                    {t('templateUseTable')}
                  </button>
                )}
              </div>
            </div>
          )
        })}
      </div>
    </div>
  )
}
