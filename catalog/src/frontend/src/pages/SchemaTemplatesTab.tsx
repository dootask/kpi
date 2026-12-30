import { Copy, FolderTree, Plus, SlidersHorizontal, Table2 } from 'lucide-react'
import { StatusBadge } from '@/components/StatusBadge'
import { useI18n } from '@/lib/i18n'
import type { AttributeDef, Category, DuplicateCandidate, Template } from '@/lib/types'

export function SchemaTemplatesTab({
  categories,
  attributes,
  templates,
  duplicates,
  onNewCategory,
  onNewAttribute,
}: {
  categories: Category[]
  attributes: AttributeDef[]
  templates: Template[]
  duplicates: DuplicateCandidate[]
  onNewCategory: () => void
  onNewAttribute: () => void
}) {
  const { t, locale } = useI18n()

  return (
    <div className="space-y-5">
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        {/* Categories */}
        <section className="rounded-2xl bg-[var(--block)] p-4 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <FolderTree className="h-4 w-4 text-[var(--primary-text)]" />
              <h3 className="text-sm font-semibold text-[var(--text)]">
                {locale === 'zh' ? '商品类目树（防环）' : 'Category Tree (Cycle-Safe)'}
              </h3>
            </div>
            <button
              type="button"
              onClick={onNewCategory}
              className="inline-flex h-8 items-center gap-1 rounded-lg bg-[var(--fill)] px-2.5 text-xs font-medium text-[var(--text)] cat-hover-fill"
            >
              <Plus className="h-3.5 w-3.5" />
              <span>{t('newCategory')}</span>
            </button>
          </div>
          <div className="divide-y divide-[var(--separator)]">
            {categories.map((c) => (
              <div key={c.id} className="flex items-center justify-between gap-2 py-2.5 text-xs">
                <div className={c.parent_id ? 'pl-4' : ''}>
                  <span className="font-medium text-[var(--text)]">
                    {c.parent_id ? '└ ' : ''}
                    {locale === 'zh' ? c.name : c.name_en || c.name}
                  </span>
                  <span className="ml-2 font-mono text-[var(--text-3)]">{c.code}</span>
                </div>
                <StatusBadge tone="primary">{c.status}</StatusBadge>
              </div>
            ))}
          </div>
        </section>

        {/* Attributes */}
        <section className="rounded-2xl bg-[var(--block)] p-4 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <SlidersHorizontal className="h-4 w-4 text-[var(--primary-text)]" />
              <h3 className="text-sm font-semibold text-[var(--text)]">
                {locale === 'zh' ? '版本化属性定义' : 'Versioned Attribute Definitions'}
              </h3>
            </div>
            <button
              type="button"
              onClick={onNewAttribute}
              className="inline-flex h-8 items-center gap-1 rounded-lg bg-[var(--fill)] px-2.5 text-xs font-medium text-[var(--text)] cat-hover-fill"
            >
              <Plus className="h-3.5 w-3.5" />
              <span>{t('newAttribute')}</span>
            </button>
          </div>
          <div className="divide-y divide-[var(--separator)]">
            {attributes.map((a) => (
              <div key={a.id} className="flex flex-wrap items-center justify-between gap-2 py-2.5 text-xs">
                <div>
                  <span className="font-medium text-[var(--text)]">
                    {locale === 'zh' ? a.name : a.name_en || a.name}
                  </span>
                  <span className="ml-2 font-mono text-[var(--text-3)]">{a.code}</span>
                  {a.unit && (
                    <span className="ml-1.5 text-[var(--text-3)]">({a.unit})</span>
                  )}
                </div>
                <div className="flex items-center gap-1.5">
                  <StatusBadge tone="neutral">{a.type}</StatusBadge>
                  <StatusBadge tone="info">v{a.constraint_version}</StatusBadge>
                  {a.is_localizable && (
                    <StatusBadge tone="primary">i18n</StatusBadge>
                  )}
                </div>
              </div>
            ))}
          </div>
        </section>
      </div>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        {/* Templates */}
        <section className="rounded-2xl bg-[var(--block)] p-4 space-y-3">
          <div className="flex items-center gap-2">
            <Table2 className="h-4 w-4 text-[var(--primary-text)]" />
            <h3 className="text-sm font-semibold text-[var(--text)]">{t('importTemplates')}</h3>
          </div>
          {templates.map((tpl) => (
            <div key={tpl.id} className="rounded-xl bg-[var(--block-2)] p-3 text-xs space-y-1">
              <div className="flex items-center justify-between">
                <span className="font-medium text-[var(--text)]">{tpl.name}</span>
                <StatusBadge tone="primary">v{tpl.current_version}</StatusBadge>
              </div>
              <div className="font-mono text-[11px] text-[var(--text-3)]">{tpl.code} · {tpl.kind}</div>
            </div>
          ))}
        </section>

        {/* Duplicate Governance */}
        <section className="rounded-2xl bg-[var(--block)] p-4 space-y-3">
          <div className="flex items-center gap-2">
            <Copy className="h-4 w-4 text-[var(--warning-text)]" />
            <h3 className="text-sm font-semibold text-[var(--text)]">{t('duplicateCandidates')}</h3>
          </div>
          {duplicates.length === 0 ? (
            <p className="py-4 text-xs text-[var(--text-3)]">
              {locale === 'zh' ? '当前无疑似重复商品候选。' : 'No duplicate product candidates detected.'}
            </p>
          ) : (
            <div className="space-y-2">
              {duplicates.map((d, i) => (
                <div key={i} className="rounded-xl bg-[var(--block-2)] p-3 text-xs">
                  <div className="font-medium text-[var(--text)]">
                    {d.product_a_code} ({d.product_a_title}) ↔ {d.product_b_code} ({d.product_b_title})
                  </div>
                  <div className="mt-1 text-[var(--warning-text)]">{d.reason}</div>
                </div>
              ))}
            </div>
          )}
        </section>
      </div>
    </div>
  )
}
