import { useMemo, useState } from 'react'
import {
  Copy,
  Play,
  Plus,
  Search,
  Settings2,
  ShieldCheck,
} from 'lucide-react'
import {
  DeliveryStatusBadge,
  ProviderBadge,
  formatTimeShort,
} from '#/components/StatusBadge'
import { TruncatedTitle } from '#/components/TruncatedTitle'
import { UserChip } from '#/components/UserChip'
import { confirmAction, copyToClipboard, showToast } from '#/lib/dootask'
import { useI18n } from '#/lib/i18n'
import { PROVIDER_LIST, buildInboundUrl } from '#/lib/providers'
import type { ConnectorDto, ProviderType, UserLite } from '#/lib/types'

export { buildInboundUrl }

export function ConnectorsTab({
  connectors,
  userMap,
  isAdmin,
  loading,
  onCreateNew,
  onOpenConnector,
  onOpenSimulator,
  onToggleConnector,
}: {
  connectors: Array<ConnectorDto>
  userMap: Record<number, UserLite>
  isAdmin: boolean
  loading: boolean
  onCreateNew: (presetProvider?: ProviderType) => void
  onOpenConnector: (c: ConnectorDto) => void
  onOpenSimulator: (c: ConnectorDto) => void
  onToggleConnector: (c: ConnectorDto, nextEnabled: boolean) => Promise<void>
}) {
  const { t, locale } = useI18n()
  const [query, setQuery] = useState('')
  const [providerFilter, setProviderFilter] = useState<string>('all')

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase()
    return connectors.filter((c) => {
      if (providerFilter !== 'all' && c.provider !== providerFilter) return false
      if (!q) return true
      return (
        c.name.toLowerCase().includes(q) ||
        c.slug.toLowerCase().includes(q) ||
        c.provider.toLowerCase().includes(q) ||
        c.description.toLowerCase().includes(q)
      )
    })
  }, [connectors, query, providerFilter])

  async function handleCopyUrl(c: ConnectorDto) {
    const ok = await copyToClipboard(buildInboundUrl(c.slug))
    if (ok) {
      await showToast('success', `${t('copied')}: /hooks/${c.slug}`)
    }
  }

  async function handleToggle(c: ConnectorDto) {
    if (!isAdmin) return
    const next = !c.enabled
    const ok = await confirmAction({
      title: next ? t('enabled') : t('disabled'),
      content: next
        ? t('confirmToggleEnable', { name: c.name })
        : t('confirmToggleDisable', { name: c.name }),
      okType: next ? 'primary' : 'warning',
    })
    if (!ok) return
    await onToggleConnector(c, next)
  }

  return (
    <div className="space-y-4">
      {/* 搜索 + 平台胶囊筛选 */}
      <div className="flex flex-col gap-2.5 md:flex-row md:items-center md:justify-between md:gap-3">
        <div className="relative w-full md:w-72 md:shrink-0">
          <Search className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-text-3" />
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={t('searchConnectors')}
            className="wh-input with-icon md:rounded-full"
          />
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setProviderFilter('all')}
            className={`inline-flex h-9 shrink-0 items-center justify-center whitespace-nowrap rounded-full px-3 text-xs font-medium transition-colors md:h-8 ${
              providerFilter === 'all'
                ? 'bg-primary-soft text-primary-text'
                : 'bg-fill text-text-2 wh-hover-fill'
            }`}
          >
            {locale === 'zh' ? '全部平台' : 'All'}
          </button>
          {PROVIDER_LIST.map((p) => (
            <button
              key={p.id}
              type="button"
              onClick={() => setProviderFilter(p.id)}
              className={`inline-flex h-9 shrink-0 items-center justify-center whitespace-nowrap rounded-full px-3 text-xs font-medium transition-colors md:h-8 ${
                providerFilter === p.id
                  ? 'bg-primary-soft text-primary-text'
                  : 'bg-fill text-text-2 wh-hover-fill'
              }`}
            >
              {p.shortName}
            </button>
          ))}
        </div>
      </div>

      {/* 列表：宽屏表格 + 窄屏色块卡片 */}
      {loading && connectors.length === 0 ? (
        <div className="space-y-3">
          {[1, 2, 3].map((i) => (
            <div key={i} className="h-24 animate-pulse rounded-2xl bg-block" />
          ))}
        </div>
      ) : filtered.length === 0 ? (
        <div className="rounded-2xl bg-block px-6 py-12 text-center">
          <p className="text-sm font-medium text-foreground">
            {locale === 'zh' ? '暂无匹配的入站连接器' : 'No matching connectors'}
          </p>
          {isAdmin && (
            <button
              type="button"
              onClick={() => onCreateNew()}
              className="wh-btn wh-btn-primary mt-4"
            >
              <Plus className="h-4 w-4" />
              <span>{t('newConnector')}</span>
            </button>
          )}
        </div>
      ) : (
        <>
          {/* 宽屏表格 */}
          <div className="hidden overflow-x-auto rounded-2xl bg-block md:block">
            <table className="w-full border-collapse text-left text-sm">
              <thead>
                <tr className="border-b border-separator text-xs text-text-3">
                  <th className="px-5 py-3 font-medium whitespace-nowrap">
                    {locale === 'zh' ? '连接器 / 入站路径' : 'Connector / Endpoint'}
                  </th>
                  <th className="px-3 py-3 font-medium whitespace-nowrap">
                    {locale === 'zh' ? '来源' : 'Provider'}
                  </th>
                  <th className="px-3 py-3 font-medium whitespace-nowrap">
                    {locale === 'zh' ? '状态' : 'Status'}
                  </th>
                  <th className="px-3 py-3 font-medium whitespace-nowrap">
                    {locale === 'zh' ? '规则 / 24h 投递' : 'Rules / 24h'}
                  </th>
                  <th className="px-3 py-3 font-medium whitespace-nowrap">
                    {locale === 'zh' ? '负责人' : 'Owner'}
                  </th>
                  <th className="px-5 py-3 text-right font-medium whitespace-nowrap">
                    {locale === 'zh' ? '操作' : 'Actions'}
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-separator">
                {filtered.map((c) => {
                  const owner = userMap[c.ownerUserId]
                  return (
                    <tr
                      key={c.id}
                      onClick={() => onOpenConnector(c)}
                      className="wh-hover-block cursor-pointer transition-colors"
                    >
                      <td className="max-w-[280px] px-5 py-3.5">
                        <div className="flex items-center gap-2">
                          <TruncatedTitle
                            text={c.name}
                            className="font-medium text-foreground"
                          />
                          {c.hasSecret && (
                            <span title="Secret verification enabled">
                              <ShieldCheck className="h-3.5 w-3.5 shrink-0 text-primary-text" />
                            </span>
                          )}
                        </div>
                        <div className="mt-0.5 truncate font-mono text-xs text-text-3">
                          /hooks/{c.slug}
                        </div>
                      </td>
                      <td className="px-3 py-3.5 whitespace-nowrap">
                        <ProviderBadge provider={c.provider} />
                      </td>
                      <td
                        className="px-3 py-3.5 whitespace-nowrap"
                        onClick={(e) => e.stopPropagation()}
                      >
                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            role="switch"
                            aria-checked={c.enabled}
                            disabled={!isAdmin}
                            onClick={() => void handleToggle(c)}
                            className="wh-switch"
                          />
                          <span className="whitespace-nowrap text-xs text-text-2">
                            {c.enabled ? t('enabled') : t('disabled')}
                          </span>
                        </div>
                      </td>
                      <td className="px-3 py-3.5 whitespace-nowrap">
                        <div className="text-xs tabular-nums text-foreground">
                          {c.ruleCount} {t('rulesUnit')} · {c.deliveries24h}{' '}
                          {t('deliveries24hUnit')}
                        </div>
                        <div className="mt-0.5 flex items-center gap-1.5 text-[11px] tabular-nums text-text-3">
                          {c.lastDeliveryStatus ? (
                            <>
                              <DeliveryStatusBadge
                                status={c.lastDeliveryStatus}
                              />
                              <span className="whitespace-nowrap">
                                {formatTimeShort(c.lastDeliveryAt)}
                              </span>
                            </>
                          ) : (
                            <span>{t('noDataYet')}</span>
                          )}
                        </div>
                      </td>
                      <td
                        className="px-3 py-3.5 whitespace-nowrap"
                        onClick={(e) => e.stopPropagation()}
                      >
                        <UserChip
                          userid={c.ownerUserId}
                          name={owner?.nickname || c.ownerName}
                          avatar={owner?.avatar}
                        />
                      </td>
                      <td
                        className="px-5 py-3.5 text-right whitespace-nowrap"
                        onClick={(e) => e.stopPropagation()}
                      >
                        <div className="inline-flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => void handleCopyUrl(c)}
                            className="wh-btn wh-btn-secondary wh-btn-icon"
                            title={t('copyUrl')}
                          >
                            <Copy className="h-3.5 w-3.5" />
                          </button>
                          {isAdmin && (
                            <button
                              type="button"
                              onClick={() => onOpenSimulator(c)}
                              className="wh-btn wh-btn-secondary"
                            >
                              <Play className="h-3.5 w-3.5 text-primary-text" />
                              <span>{t('testEvent')}</span>
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => onOpenConnector(c)}
                            className="wh-btn wh-btn-secondary"
                          >
                            <Settings2 className="h-3.5 w-3.5" />
                            <span>{t('manageRules')}</span>
                          </button>
                        </div>
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>

          {/* 窄屏色块卡片 */}
          <div className="space-y-3 md:hidden">
            {filtered.map((c) => {
              const owner = userMap[c.ownerUserId]
              return (
                <div
                  key={c.id}
                  onClick={() => onOpenConnector(c)}
                  className="rounded-2xl bg-block p-4"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-1.5">
                        <ProviderBadge provider={c.provider} />
                        <TruncatedTitle
                          text={c.name}
                          className="text-sm font-semibold text-foreground"
                        />
                      </div>
                      <div className="mt-1 truncate font-mono text-xs text-text-3">
                        /hooks/{c.slug}
                      </div>
                    </div>
                    <div onClick={(e) => e.stopPropagation()}>
                      <button
                        type="button"
                        role="switch"
                        aria-checked={c.enabled}
                        disabled={!isAdmin}
                        onClick={() => void handleToggle(c)}
                        className="wh-switch"
                      />
                    </div>
                  </div>

                  <div className="mt-3 flex flex-wrap items-center justify-between gap-2 text-xs text-text-2">
                    <div className="flex items-center gap-2">
                      <span>
                        {c.ruleCount} {t('rulesUnit')}
                      </span>
                      <span>·</span>
                      <span>
                        {c.deliveries24h} {t('deliveries24hUnit')}
                      </span>
                    </div>
                    <UserChip
                      userid={c.ownerUserId}
                      name={owner?.nickname || c.ownerName}
                      avatar={owner?.avatar}
                      size="xs"
                    />
                  </div>

                  <div
                    className="mt-3 flex items-center gap-2 border-t border-separator pt-3"
                    onClick={(e) => e.stopPropagation()}
                  >
                    <button
                      type="button"
                      onClick={() => void handleCopyUrl(c)}
                      className="wh-btn wh-btn-secondary h-10 flex-1 px-3 text-sm"
                    >
                      <Copy className="h-3.5 w-3.5" />
                      <span>URL</span>
                    </button>
                    {isAdmin && (
                      <button
                        type="button"
                        onClick={() => onOpenSimulator(c)}
                        className="wh-btn wh-btn-secondary h-10 flex-1 px-3 text-sm"
                      >
                        <Play className="h-3.5 w-3.5 text-primary-text" />
                        <span>{t('testEvent')}</span>
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => onOpenConnector(c)}
                      className="wh-btn wh-btn-primary h-10 flex-1 px-3 text-sm"
                    >
                      <Settings2 className="h-3.5 w-3.5" />
                      <span>{t('manageRules')}</span>
                    </button>
                  </div>
                </div>
              )
            })}
          </div>
        </>
      )}

      {/* 快捷模板新建区（管理员可见） */}
      {isAdmin && (
        <div className="rounded-2xl bg-block p-4 md:p-5">
          <div className="mb-3 text-xs font-semibold text-text-2">
            {locale === 'zh'
              ? '快速从内置平台模板创建连接器'
              : 'Quick Create from Built-in Provider Templates'}
          </div>
          <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 lg:grid-cols-5">
            {PROVIDER_LIST.map((tpl) => (
              <button
                key={tpl.id}
                type="button"
                onClick={() => onCreateNew(tpl.id)}
                className="wh-hover-fill flex flex-col items-start rounded-xl bg-fill-subtle p-3 text-left transition-colors"
              >
                <ProviderBadge provider={tpl.id} />
                <span className="mt-2 line-clamp-2 text-[11px] leading-relaxed text-text-2">
                  {tpl.description[locale]}
                </span>
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  )
}
