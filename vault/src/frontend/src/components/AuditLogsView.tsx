import { useEffect, useState } from 'react'
import { Search, Shield } from 'lucide-react'
import { AppSelect } from '#/components/ui/AppSelect'
import { UserAvatar } from '#/components/UserAvatar'
import { AuditActionBadge } from '#/components/VaultBadges'
import { fetchAuditLogsApi } from '#/lib/api'
import {
  fetchDooTaskUserProfiles,
  openUserCardSafe,
  showToast,
} from '#/lib/dootask'
import { useLocale } from '#/lib/i18n'
import type { AuditAction, AuditLogEntry, VaultItem } from '#/lib/types'

interface Props {
  vaults: Array<VaultItem>
  canViewAudit: boolean
}

const AUDIT_ACTIONS: Array<AuditAction | 'all'> = [
  'all',
  'view',
  'copy',
  'totp',
  'create',
  'update',
  'delete',
  'member_change',
]

function formatTime(iso: string): string {
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return iso
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`
}

const auditCache = new Map<string, Array<AuditLogEntry>>()

export function AuditLogsView({ vaults, canViewAudit }: Props) {
  const { t } = useLocale()
  const [vaultId, setVaultId] = useState('all')
  const [action, setAction] = useState<string>('all')
  const [keyword, setKeyword] = useState('')
  const cacheKey = `${vaultId}|${action}|${keyword.trim()}`
  const [items, setItems] = useState<Array<AuditLogEntry>>(
    () => auditCache.get(cacheKey) ?? [],
  )
  const [loading, setLoading] = useState(() => !auditCache.has(cacheKey))
  const [actorAvatars, setActorAvatars] = useState<Record<number, string>>({})

  useEffect(() => {
    const ids = items
      .map((log) => log.actorId)
      .filter((id): id is number => Boolean(id && id > 0))
    if (ids.length === 0) return
    let cancelled = false
    void fetchDooTaskUserProfiles(ids).then((profiles) => {
      if (cancelled) return
      setActorAvatars((prev) => {
        const next = { ...prev }
        let changed = false
        for (const [idStr, profile] of Object.entries(profiles)) {
          const uid = Number(idStr)
          if (profile.userimg && next[uid] !== profile.userimg) {
            next[uid] = profile.userimg
            changed = true
          }
        }
        return changed ? next : prev
      })
    })
    return () => {
      cancelled = true
    }
  }, [items])

  useEffect(() => {
    if (!canViewAudit) {
      setLoading(false)
      return
    }
    let cancelled = false
    const cached = auditCache.get(cacheKey)
    if (cached) {
      setItems(cached)
      setLoading(false)
    } else {
      setLoading(true)
    }
    const timer = window.setTimeout(() => {
      void fetchAuditLogsApi({ vaultId, action, keyword })
        .then((res) => {
          auditCache.set(cacheKey, res.items)
          if (!cancelled) setItems(res.items)
        })
        .catch((err) => {
          if (!cancelled) void showToast('error', (err as Error).message)
        })
        .finally(() => {
          if (!cancelled) setLoading(false)
        })
    }, cached ? 50 : 120)

    return () => {
      cancelled = true
      window.clearTimeout(timer)
    }
  }, [canViewAudit, vaultId, action, keyword, cacheKey])

  if (!canViewAudit) {
    return (
      <div className="rounded-xl bg-[var(--block)] p-10 text-center">
        <Shield className="mx-auto h-9 w-9 text-[var(--text-3)]" />
        <p className="mt-3 text-sm font-medium text-[var(--text)]">
          {t('auditNoPerm')}
        </p>
      </div>
    )
  }

  return (
    <div className="space-y-3">
      {/* 筛选条 */}
      <div className="flex flex-col gap-2 md:flex-row md:items-center">
        <div className="relative w-full md:flex-1 min-w-0">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--text-3)]" />
          <input
            type="text"
            value={keyword}
            onChange={(e) => setKeyword(e.target.value)}
            placeholder={t('auditSearchPlaceholder')}
            className="vt-input with-icon"
          />
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <AppSelect
            variant="pill"
            value={vaultId}
            onValueChange={setVaultId}
            options={[
              { value: 'all', label: t('allVaults') },
              ...vaults.map((v) => ({
                value: v.id,
                label: v.name,
                dotColor: v.color,
              })),
            ]}
            className="flex-1 min-w-[136px] md:flex-none md:w-44"
          />
          <AppSelect
            variant="pill"
            value={action}
            onValueChange={setAction}
            options={AUDIT_ACTIONS.map((act) => ({
              value: act,
              label: act === 'all' ? t('allActions') : t(`action_${act}`),
            }))}
            className="flex-1 min-w-[128px] md:flex-none md:w-36"
          />
        </div>
      </div>

      {loading ? (
        <div className="rounded-xl bg-[var(--block)] p-8 text-center text-sm text-[var(--text-3)]">
          {t('loading')}
        </div>
      ) : items.length === 0 ? (
        <div className="rounded-xl bg-[var(--block)] p-10 text-center text-sm text-[var(--text-3)]">
          {t('noAuditLogs')}
        </div>
      ) : (
        <>
          {/* 桌面表格 */}
          <div className="hidden overflow-x-auto rounded-xl bg-[var(--block)] md:block">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-[var(--separator)] text-[var(--text-3)]">
                  <th className="px-4 py-2.5 font-medium whitespace-nowrap">
                    {t('auditColTime')}
                  </th>
                  <th className="px-4 py-2.5 font-medium whitespace-nowrap">
                    {t('auditColActor')}
                  </th>
                  <th className="px-4 py-2.5 font-medium whitespace-nowrap">
                    {t('auditColAction')}
                  </th>
                  <th className="px-4 py-2.5 font-medium whitespace-nowrap">
                    {t('auditColTarget')}
                  </th>
                  <th className="px-4 py-2.5 font-medium whitespace-nowrap">
                    {t('auditColDetail')}
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--separator)]">
                {items.map((log) => (
                  <tr key={log.id} className="vt-hover-block">
                    <td className="px-4 py-2.5 font-mono text-[11px] text-[var(--text-3)] whitespace-nowrap">
                      {formatTime(log.createdAt)}
                    </td>
                    <td className="px-4 py-2.5 whitespace-nowrap">
                      {log.actorId ? (
                        <button
                          type="button"
                          onClick={() => void openUserCardSafe(log.actorId!)}
                          className="inline-flex items-center gap-2 font-medium text-[var(--text)] hover:text-[var(--primary-text)]"
                        >
                          <UserAvatar
                            name={log.actorName || `#${log.actorId}`}
                            avatar={actorAvatars[log.actorId] || log.actorAvatar}
                            seed={log.actorId}
                            size="sm"
                          />
                          <span>{log.actorName || `#${log.actorId}`}</span>
                        </button>
                      ) : (
                        <span className="text-[var(--text-2)]">
                          {log.actorName || '系统'}
                        </span>
                      )}
                    </td>
                    <td className="px-4 py-2.5 whitespace-nowrap">
                      <AuditActionBadge action={log.action} />
                    </td>
                    <td className="px-4 py-2.5 max-w-[240px]">
                      <div className="truncate font-medium text-[var(--text)]">
                        {log.itemTitle || log.vaultName || '-'}
                      </div>
                      {log.itemTitle && log.vaultName && (
                        <div className="truncate text-[11px] text-[var(--text-3)]">
                          {log.vaultName}
                        </div>
                      )}
                    </td>
                    <td className="px-4 py-2.5 text-[var(--text-2)]">
                      {log.detail}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {/* 窄屏卡片 */}
          <div className="space-y-2 md:hidden">
            {items.map((log) => (
              <div
                key={log.id}
                className="rounded-xl bg-[var(--block)] p-3 space-y-1.5"
              >
                <div className="flex items-center justify-between gap-2">
                  <AuditActionBadge action={log.action} />
                  <span className="font-mono text-[11px] text-[var(--text-3)]">
                    {formatTime(log.createdAt)}
                  </span>
                </div>
                <div className="text-sm font-medium text-[var(--text)] break-words">
                  {log.itemTitle || log.vaultName}
                </div>
                <div className="text-xs text-[var(--text-2)] break-words">
                  {log.detail}
                </div>
                <div className="flex items-center justify-between gap-2 text-[11px] text-[var(--text-3)]">
                  <span className="truncate">{log.vaultName}</span>
                  {log.actorId ? (
                    <button
                      type="button"
                      onClick={() => void openUserCardSafe(log.actorId!)}
                      className="inline-flex items-center gap-1.5 font-medium text-[var(--text-2)] shrink-0"
                    >
                      <UserAvatar
                        name={log.actorName || `#${log.actorId}`}
                        avatar={actorAvatars[log.actorId] || log.actorAvatar}
                        seed={log.actorId}
                        size="sm"
                      />
                      <span>{log.actorName || `#${log.actorId}`}</span>
                    </button>
                  ) : (
                    <span>{log.actorName}</span>
                  )}
                </div>
              </div>
            ))}
          </div>
        </>
      )}
    </div>
  )
}
