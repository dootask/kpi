import { useState } from 'react'
import {
  Ban,
  Download,
  ExternalLink,
  History,
  Link2,
  Lock,
  ShieldOff,
} from 'lucide-react'
import { StatusBadge } from '@/components/StatusBadge'
import { ShareModal } from '@/components/ShareModal'
import { api, downloadFile } from '@/lib/api'
import { confirmAction, showToast } from '@/lib/dootask'
import { useI18n } from '@/lib/i18n'
import type { DispatchRecord, DocVersionMeta, ShareGrant } from '@/lib/types'

interface DispatchesTabProps {
  versions: DocVersionMeta[]
  shares: ShareGrant[]
  dispatches: DispatchRecord[]
  canIssueOrShare: boolean
  canVoid: boolean
  onOpenWorkbench: (shipmentId: string) => void
  onReload: () => Promise<void>
}

export function DispatchesTab({
  versions,
  shares,
  dispatches,
  canIssueOrShare,
  canVoid,
  onOpenWorkbench,
  onReload,
}: DispatchesTabProps) {
  const { locale, t } = useI18n()
  const [shareModalGrant, setShareModalGrant] = useState<ShareGrant | null>(null)
  const [shareModalOpen, setShareModalOpen] = useState(false)

  const handleVoid = async (v: DocVersionMeta) => {
    const ok = await confirmAction({
      title: `${t('voidVersion')} · ${v.shipment_no} Rev #${v.revision_no}`,
      message: t('confirmVoidVersion'),
      confirmText: t('voidVersion'),
      cancelText: t('cancel'),
      danger: true,
    })
    if (!ok) return
    try {
      await api.voidVersion(v.shipment_id, v.revision_no, 'Voided from Dispatches ledger')
      void showToast('success', locale === 'zh' ? '版本已作废并撤销关联分享' : 'Revision voided & linked shares revoked')
      await onReload()
    } catch (err) {
      void showToast('error', err instanceof Error ? err.message : 'Void failed')
    }
  }

  const handleRevokeShare = async (g: ShareGrant) => {
    const ok = await confirmAction({
      title: `${t('revokeShare')} · ${g.label}`,
      message: t('confirmRevokeShare'),
      confirmText: t('revokeShare'),
      cancelText: t('cancel'),
      danger: true,
    })
    if (!ok) return
    try {
      await api.revokeShare(g.id)
      void showToast('success', locale === 'zh' ? '分享令牌已撤销' : 'Share token revoked')
      await onReload()
    } catch (err) {
      void showToast('error', err instanceof Error ? err.message : 'Revoke failed')
    }
  }

  const handleQuickShare = async (v: DocVersionMeta) => {
    try {
      const created = await api.createShare({
        shipment_id: v.shipment_id,
        revision_no: v.revision_no,
        label: `${v.shipment_no} Rev #${v.revision_no} Pack`,
        doc_types: ['CI', 'PL', 'SI', 'PD'],
        expires_hours: 168,
      })
      setShareModalGrant(created)
      setShareModalOpen(true)
      await onReload()
    } catch (err) {
      void showToast('error', err instanceof Error ? err.message : 'Create share failed')
    }
  }

  return (
    <div className="space-y-5">
      {/* 1. Immutable Issued Versions Ledger */}
      <section className="space-y-2.5">
        <div className="flex items-center gap-2 text-sm font-semibold text-[var(--text)]">
          <Lock className="h-4 w-4 text-[var(--primary-text)]" />
          <span>{t('secIssuedVersions')}</span>
        </div>

        <div className="overflow-hidden rounded-2xl bg-[var(--block)]">
          {versions.length === 0 ? (
            <div className="py-10 text-center text-xs text-[var(--text-3)]">{t('empty')}</div>
          ) : (
            <div className="min-w-0 overflow-x-auto">
              <table className="w-full border-collapse text-left text-[13px]">
                <thead>
                  <tr className="border-b border-[var(--separator)] text-xs font-medium text-[var(--text-3)]">
                    <th className="py-3 pl-4 pr-3 whitespace-nowrap">{t('colShipmentNo')}</th>
                    <th className="py-3 px-3 whitespace-nowrap">Rev / Hash</th>
                    <th className="py-3 px-3 whitespace-nowrap">{locale === 'zh' ? '冻结金额 / 体积' : 'Frozen Value / CBM'}</th>
                    <th className="py-3 px-3 whitespace-nowrap">{locale === 'zh' ? '发放人与时间' : 'Issued By / At'}</th>
                    <th className="py-3 px-3 whitespace-nowrap">{t('colStatus')}</th>
                    <th className="py-3 pl-3 pr-4 text-right whitespace-nowrap">{t('colActions')}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--separator)]">
                  {versions.map((v) => (
                    <tr key={v.id} className="td-row-hover">
                      <td className="py-3 pl-4 pr-3 whitespace-nowrap">
                        <button
                          type="button"
                          onClick={() => onOpenWorkbench(v.shipment_id)}
                          className="font-semibold text-[var(--text)] hover:text-[var(--primary-text)]"
                        >
                          {v.shipment_no}
                        </button>
                        <div className="text-xs font-mono text-[var(--text-3)]">{v.invoice_no}</div>
                      </td>
                      <td className="py-3 px-3 whitespace-nowrap font-mono text-xs">
                        <div className="font-semibold text-[var(--text)]">Rev #{v.revision_no}</div>
                        <div className="text-[11px] text-[var(--text-3)]">{v.snapshot_hash.slice(0, 12)}…</div>
                      </td>
                      <td className="py-3 px-3 whitespace-nowrap tabular-nums">
                        <div className="font-semibold text-[var(--text)]">
                          {v.currency} {v.total_amount}
                        </div>
                        <div className="text-xs text-[var(--text-3)]">{v.total_cbm} m³</div>
                      </td>
                      <td className="py-3 px-3 text-xs whitespace-nowrap">
                        <div className="text-[var(--text)]">{v.issued_by_name}</div>
                        <div className="text-[var(--text-3)] tabular-nums">
                          {new Date(v.issued_at).toLocaleString()}
                        </div>
                      </td>
                      <td className="py-3 px-3 whitespace-nowrap">
                        <StatusBadge status={v.status} />
                      </td>
                      <td className="py-3 pl-3 pr-4 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() =>
                              void downloadFile(
                                `/api/shipments/${encodeURIComponent(v.shipment_id)}/export?format=zip&revision=${v.revision_no}`,
                                `${v.shipment_no}_rev${v.revision_no}_pack.zip`,
                              )
                            }
                            className="inline-flex h-7 items-center gap-1 rounded-lg bg-[var(--fill)] px-2 text-xs font-medium text-[var(--text)] hover:bg-[var(--fill-hover)]"
                          >
                            <Download className="h-3.5 w-3.5" />
                            <span>ZIP</span>
                          </button>
                          {canIssueOrShare && v.status === 'issued' && (
                            <button
                              type="button"
                              onClick={() => handleQuickShare(v)}
                              className="inline-flex h-7 items-center gap-1 rounded-lg bg-[var(--primary-soft)] px-2 text-xs font-medium text-[var(--primary-text)] hover:bg-[var(--primary-soft-hover)]"
                            >
                              <Link2 className="h-3.5 w-3.5" />
                              <span>{locale === 'zh' ? '分享' : 'Share'}</span>
                            </button>
                          )}
                          {canVoid && v.status !== 'voided' && (
                            <button
                              type="button"
                              onClick={() => handleVoid(v)}
                              className="inline-flex h-7 items-center gap-1 rounded-lg bg-[var(--danger-soft)] px-2 text-xs font-medium text-[var(--danger-text)]"
                            >
                              <Ban className="h-3.5 w-3.5" />
                              <span>{t('voidVersion')}</span>
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </section>

      {/* 2. Forwarder Share Grants */}
      <section className="space-y-2.5">
        <div className="flex items-center gap-2 text-sm font-semibold text-[var(--text)]">
          <ExternalLink className="h-4 w-4 text-[var(--info-text)]" />
          <span>{t('secShareGrants')}</span>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          {shares.length === 0 ? (
            <div className="col-span-full rounded-2xl bg-[var(--block)] py-8 text-center text-xs text-[var(--text-3)]">
              {t('empty')}
            </div>
          ) : (
            shares.map((g) => {
              const status = g.revoked_at ? 'revoked' : g.is_active ? 'active' : 'expired'
              return (
                <div key={g.id} className="rounded-2xl bg-[var(--block)] p-4 space-y-2">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="truncate font-semibold text-sm text-[var(--text)]">{g.label}</div>
                      <div className="mt-0.5 font-mono text-xs text-[var(--text-3)]">
                        {g.shipment_no} · Rev #{g.revision_no} · {g.token_prefix}••••
                      </div>
                    </div>
                    <StatusBadge status={status} />
                  </div>
                  <div className="flex flex-wrap gap-x-3 gap-y-1 text-xs text-[var(--text-2)] tabular-nums">
                    <span>{g.doc_types.join(' / ')}</span>
                    <span>{locale === 'zh' ? '访问次数' : 'Views'}: {g.view_count}</span>
                    <span>{locale === 'zh' ? '到期' : 'Exp'}: {new Date(g.expires_at).toLocaleDateString()}</span>
                  </div>
                  {canIssueOrShare && g.is_active && (
                    <div className="flex justify-end border-t border-[var(--separator)] pt-2">
                      <button
                        type="button"
                        onClick={() => handleRevokeShare(g)}
                        className="inline-flex h-7 items-center gap-1 rounded-lg bg-[var(--danger-soft)] px-2.5 text-xs font-medium text-[var(--danger-text)]"
                      >
                        <ShieldOff className="h-3.5 w-3.5" />
                        <span>{t('revokeShare')}</span>
                      </button>
                    </div>
                  )}
                </div>
              )
            })
          )}
        </div>
      </section>

      {/* 3. Dispatch & Receipt Audit Log */}
      <section className="space-y-2.5">
        <div className="flex items-center gap-2 text-sm font-semibold text-[var(--text)]">
          <History className="h-4 w-4 text-[var(--text-3)]" />
          <span>{t('secDispatchLogs')}</span>
        </div>

        <div className="overflow-hidden rounded-2xl bg-[var(--block)] divide-y divide-[var(--separator)]">
          {dispatches.length === 0 ? (
            <div className="py-8 text-center text-xs text-[var(--text-3)]">{t('empty')}</div>
          ) : (
            dispatches.map((d) => (
              <div key={d.id} className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 text-xs">
                <div>
                  <span className="font-semibold text-[var(--text)]">{d.shipment_no}</span>
                  <span className="mx-1.5 rounded bg-[var(--fill)] px-1.5 py-0.5 font-mono text-[10px] text-[var(--text-2)]">
                    Rev #{d.revision_no} · {d.channel}
                  </span>
                  <span className="text-[var(--text-2)]">{d.recipient_name}</span>
                  {d.notes && <div className="mt-0.5 text-[var(--text-3)]">{d.notes}</div>}
                </div>
                <div className="text-right text-[var(--text-3)] tabular-nums">
                  <div>{d.dispatched_by_name}</div>
                  <div>{new Date(d.dispatched_at).toLocaleString()}</div>
                </div>
              </div>
            ))
          )}
        </div>
      </section>

      <ShareModal
        open={shareModalOpen}
        onOpenChange={setShareModalOpen}
        grant={shareModalGrant}
      />
    </div>
  )
}
