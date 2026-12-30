import { Sparkles, X } from 'lucide-react'
import { useBackLayer } from '@/lib/back-intercept'
import { useLocale } from '@/lib/i18n'
import type { FieldType, FormTemplate } from '@/lib/types'
import { useAnimatedPresence } from '@/lib/use-animated-presence'

interface TemplatesModalProps {
  open: boolean
  templates: Array<FormTemplate>
  onClose: () => void
  onSelect: (tpl: FormTemplate) => void
}

const TYPE_LABEL_KEY: Partial<Record<FieldType, string>> = {
  text: 'fieldText',
  textarea: 'fieldTextarea',
  radio: 'fieldRadio',
  checkbox: 'fieldCheckbox',
  select: 'fieldSelect',
  number: 'fieldNumber',
  rating: 'fieldRating',
  date: 'fieldDate',
  datetime: 'fieldDatetime',
  email: 'fieldEmail',
  phone: 'fieldPhone',
  url: 'fieldUrl',
  image: 'fieldImage',
  file: 'fieldFile',
  signature: 'fieldSignature',
  section: 'fieldSection',
  page_break: 'fieldPageBreak',
  consent: 'fieldConsent',
}

export function TemplatesModal({
  open,
  templates,
  onClose,
  onSelect,
}: TemplatesModalProps) {
  const { locale, t } = useLocale()
  const { mounted, state } = useAnimatedPresence(open, 180)
  useBackLayer(open, onClose)

  if (!mounted) return null

  const isVisible = state === 'open'

  return (
    <div
      data-state={state}
      className={`fm-backdrop fixed inset-0 z-50 flex items-center justify-center bg-mask px-3 sm:px-4 pt-[calc(var(--overlay-top)+12px)] pb-[calc(var(--safe-area-bottom)+12px)] ${
        isVisible ? '' : 'pointer-events-none'
      }`}
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        data-state={state}
        className="fm-modal-panel w-full max-w-3xl max-h-full flex flex-col overflow-hidden rounded-2xl bg-overlay shadow-[var(--overlay-shadow)]"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between gap-2 px-5 py-4 border-b border-separator shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <button
              type="button"
              onClick={onClose}
              className="flex h-8 w-8 items-center justify-center rounded-lg bg-fill text-text-2 fm-hover-fill shrink-0"
              aria-label="Close"
            >
              <X className="h-4 w-4" />
            </button>
            <div className="min-w-0">
              <div className="flex items-center gap-1.5 text-base font-semibold">
                <Sparkles className="h-4 w-4 text-primary-text shrink-0" />
                <span className="truncate">{t('templatesTitle')}</span>
              </div>
              <p className="text-xs text-text-2 truncate">
                {t('templatesSubtitle')}
              </p>
            </div>
          </div>
        </div>

        <div className="flex-1 overflow-y-auto p-4 sm:p-5">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
            {templates.map((tpl) => {
              const uniqueTypes = Array.from(
                new Set(tpl.fields.map((f) => f.type)),
              ).slice(0, 5)
              const questionCount = tpl.fields.filter(
                (f) => f.type !== 'section' && f.type !== 'page_break',
              ).length

              return (
                <div
                  key={tpl.key}
                  className="flex flex-col justify-between rounded-2xl bg-block-2 p-4 space-y-3 border border-transparent hover:border-brand/40 transition-colors"
                >
                  <div className="space-y-2">
                    <div className="text-sm font-semibold text-foreground">
                      {locale === 'en' ? tpl.title.en : tpl.title.zh}
                    </div>
                    <p className="text-xs text-text-2 leading-relaxed">
                      {locale === 'en'
                        ? tpl.description.en
                        : tpl.description.zh}
                    </p>
                    <div className="flex flex-wrap gap-1 pt-0.5">
                      {uniqueTypes.map((ft) => (
                        <span
                          key={ft}
                          className="rounded-md bg-fill px-2 py-0.5 text-[11px] text-text-2"
                        >
                          {t(TYPE_LABEL_KEY[ft] ?? 'fieldText')}
                        </span>
                      ))}
                    </div>
                  </div>

                  <div className="flex items-center justify-between pt-2.5 border-t border-separator">
                    <span className="text-xs text-text-3">
                      {questionCount} {t('statsFields')}
                    </span>
                    <button
                      type="button"
                      onClick={() => onSelect(tpl)}
                      className="inline-flex h-9 md:h-8 items-center justify-center rounded-xl md:rounded-lg bg-brand px-3.5 text-xs font-medium text-white fm-hover-primary whitespace-nowrap shrink-0"
                    >
                      {t('useTemplate')}
                    </button>
                  </div>
                </div>
              )
            })}
          </div>
        </div>
      </div>
    </div>
  )
}
