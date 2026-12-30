import { useState } from 'react'
import {
  Package,
  RefreshCw,
  Share2,
  ShieldAlert,
  UserCheck,
  XCircle,
} from 'lucide-react'
import { QrCodeBox } from '@/components/QrCodeBox'
import { ShareGrantModal } from '@/components/ShareGrantModal'
import { ParcelFlags, ParcelStatusPill } from '@/components/StatusBadge'
import { apiFetch } from '@/lib/api'
import { confirmAction, showToast } from '@/lib/dootask'
import { useT } from '@/lib/i18n'
import type { Parcel, PickupGrant } from '@/lib/types'

interface MyParcelsPageProps {
  parcels: Parcel[]
  grants: PickupGrant[]
  onOpenParcel: (id: string) => void
  onChanged: () => void
  compactEmbed?: boolean
}

export function MyParcelsPage({
  parcels,
  grants,
  onOpenParcel,
  onChanged,
  compactEmbed = false,
}: MyParcelsPageProps) {
  const t = useT()
  const [shareGrant, setShareGrant] = useState<PickupGrant | null>(null)
  const [busyId, setBusyId] = useState('')

  const activeParcels = parcels.filter(
    (p) =>
      p.status === 'ready' ||
      p.status === 'partial_picked' ||
      p.status === 'quarantined' ||
      p.status === 'disputed',
  )
  const historyParcels = parcels.filter(
    (p) => p.status === 'picked' || p.status === 'returned' || p.status === 'voided',
  )
  const activeGrants = grants.filter((g) => g.status === 'active')

  async function handleRotate(p: Parcel) {
    const ok = await confirmAction({
      title: t('轮换本人取件码', 'Rotate Pickup Code'),
      content: t(
        `轮换后 ${p.parcel_no} 的旧取件码将立即失效，仅新码可用。`,
        `Old pickup code for ${p.parcel_no} will be invalidated immediately.`,
      ),
    })
    if (!ok) return
    setBusyId(p.id)
    try {
      await apiFetch(`/parcels/${p.id}/rotate-code`, { method: 'POST' })
      void showToast('success', t('已生成新取件码，旧码已作废', 'Pickup code rotated'))
      onChanged()
    } catch (e) {
      void showToast('error', e instanceof Error ? e.message : 'Error')
    } finally {
      setBusyId('')
    }
  }

  async function handleSelfConfirm(p: Parcel) {
    const ok = await confirmAction({
      title: t('本人确认签收', 'Self-Confirm Pickup'),
      content: t(
        `确认您已现场领取包裹 ${p.parcel_no} 全部剩余 ${p.remaining_unit_count} 件吗？`,
        `Confirm you have received all ${p.remaining_unit_count} remaining unit(s) of ${p.parcel_no}?`,
      ),
    })
    if (!ok) return
    setBusyId(p.id)
    try {
      await apiFetch('/pickup/verify', {
        method: 'POST',
        body: JSON.stringify({
          parcel_id: p.id,
          mode: 'employee_confirm',
          signature_note: '员工自助确认签收',
        }),
      })
      void showToast('success', t('已完成签收', 'Pickup confirmed'))
      onChanged()
    } catch (e) {
      void showToast('error', e instanceof Error ? e.message : 'Error')
    } finally {
      setBusyId('')
    }
  }

  async function handleRevokeGrant(g: PickupGrant) {
    const ok = await confirmAction({
      title: t('撤回代领授权', 'Revoke Proxy Grant'),
      content: t(
        `确认撤回授权给「${g.delegate_name}」的一次代领码？撤回后立即失效。`,
        `Revoke one-time proxy code for ${g.delegate_name}?`,
      ),
      okType: 'danger',
    })
    if (!ok) return
    try {
      await apiFetch(`/grants/${g.id}/revoke`, {
        method: 'POST',
        body: JSON.stringify({ reason: '授权人撤回' }),
      })
      void showToast('success', t('代领授权已撤回，旧码已失效', 'Proxy grant revoked'))
      onChanged()
    } catch (e) {
      void showToast('error', e instanceof Error ? e.message : 'Error')
    }
  }

  return (
    <div className="space-y-4">
      {/* Active pending parcels with QR & rotating pickup code */}
      {activeParcels.length === 0 ? (
        <div className="flex flex-col items-center justify-center rounded-2xl bg-[var(--block)] py-14 text-center">
          <Package className="mb-2.5 size-9 text-[var(--text-4)]" />
          <div className="text-sm font-medium text-[var(--text)]">
            {t('当前暂无待领取包裹', 'No pending parcels')}
          </div>
          <p className="mt-1 text-xs text-[var(--text-3)]">
            {t('包裹到站后系统将自动发送私信通知并生成本人实时取件码', 'You will receive a private notice and pickup code when parcels arrive')}
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-3.5 lg:grid-cols-2">
          {activeParcels.map((p) => (
            <div
              key={p.id}
              className="mr-card-hover flex flex-col justify-between gap-3 rounded-2xl bg-[var(--block)] p-4 sm:flex-row"
            >
              <div className="min-w-0 flex-1 space-y-2">
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => onOpenParcel(p.id)}
                    className="font-mono text-sm font-semibold text-[var(--text)] hover:text-[var(--primary-text)]"
                  >
                    {p.parcel_no}
                  </button>
                  <ParcelStatusPill status={p.status} />
                  <ParcelFlags parcel={p} />
                </div>
                <div className="text-xs text-[var(--text-2)]">
                  {p.depot_name} · {t('货架', 'Shelf')}{' '}
                  <span className="font-mono font-semibold text-[var(--text)]">
                    {p.shelf_code || '—'}
                  </span>{' '}
                  · {p.carrier} {p.tracking_no_masked}
                </div>
                <div className="text-xs text-[var(--text-3)] tabular-nums">
                  {t(
                    `共 ${p.unit_count} 件，剩余 ${p.remaining_unit_count} 件待领`,
                    `${p.remaining_unit_count} of ${p.unit_count} unit(s) remaining`,
                  )}
                </div>

                {p.is_valuable && (
                  <div className="inline-flex items-center gap-1 text-[11px] font-medium text-[var(--warning-text)]">
                    <ShieldAlert className="size-3.5" />
                    <span>{t('贵重件：禁止代领，须本人确认', 'Valuable: In-person only')}</span>
                  </div>
                )}

                {p.pickup_code && (p.status === 'ready' || p.status === 'partial_picked') && (
                  <div className="pt-1">
                    <div className="text-[11px] text-[var(--text-3)]">
                      {t('本人取件码', 'Pickup Code')}
                    </div>
                    <div className="font-mono text-2xl font-bold tracking-[0.2em] text-[var(--primary-text)]">
                      {p.pickup_code}
                    </div>
                  </div>
                )}

                <div className="flex flex-wrap items-center gap-2 pt-1">
                  <button
                    type="button"
                    onClick={() => onOpenParcel(p.id)}
                    className="inline-flex h-8 items-center rounded-lg bg-[var(--fill-button)] px-3 text-xs font-medium mr-hover-fill"
                  >
                    {t('详情 / 代领 / 异常确认', 'Details & Proxy')}
                  </button>
                  {(p.status === 'ready' || p.status === 'partial_picked') && (
                    <>
                      <button
                        type="button"
                        disabled={busyId === p.id}
                        onClick={() => void handleRotate(p)}
                        className="inline-flex h-8 items-center gap-1 rounded-lg bg-[var(--fill)] px-2.5 text-xs font-medium text-[var(--text-2)] mr-hover-fill"
                      >
                        <RefreshCw className="size-3.5" />
                        <span>{t('轮换码', 'Rotate')}</span>
                      </button>
                      <button
                        type="button"
                        disabled={busyId === p.id}
                        onClick={() => void handleSelfConfirm(p)}
                        className="inline-flex h-8 items-center gap-1 rounded-lg bg-[var(--brand)] px-3 text-xs font-medium text-white mr-hover-primary"
                      >
                        <UserCheck className="size-3.5" />
                        <span>{t('确认已领', 'Confirm')}</span>
                      </button>
                    </>
                  )}
                </div>
              </div>

              {p.pickup_code && (p.status === 'ready' || p.status === 'partial_picked') && (
                <div className="flex shrink-0 items-center justify-center sm:flex-col">
                  <QrCodeBox value={p.pickup_code} size={108} />
                </div>
              )}
            </div>
          ))}
        </div>
      )}

      {/* Active Proxy Grants (Authorized by me or delegated to me) */}
      {activeGrants.length > 0 && (
        <div className="rounded-2xl bg-[var(--block)] p-4">
          <h3 className="mb-2.5 text-xs font-semibold text-[var(--text-2)]">
            {t(`生效中的一次代领授权 (${activeGrants.length})`, `Active Proxy Grants (${activeGrants.length})`)}
          </h3>
          <div className="divide-y divide-[var(--separator)]">
            {activeGrants.map((g) => (
              <div
                key={g.id}
                className="flex flex-wrap items-center justify-between gap-2 py-2.5 text-xs"
              >
                <div>
                  <span className="font-mono font-semibold">{g.parcel_no}</span>
                  <span className="ml-2 text-[var(--text-2)]">
                    {g.depot_name} · {t('代领人', 'Delegate')}: {g.delegate_name}
                  </span>
                  <span className="ml-2 font-mono font-bold text-[var(--primary-text)]">
                    {g.short_code}
                  </span>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setShareGrant(g)}
                    className="inline-flex h-7 items-center gap-1 rounded-lg bg-[var(--fill-button)] px-2.5 text-[11px] font-medium mr-hover-fill"
                  >
                    <Share2 className="size-3" />
                    <span>{t('分享凭据/嵌入', 'Share')}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleRevokeGrant(g)}
                    className="inline-flex h-7 items-center gap-1 rounded-lg bg-[var(--danger-soft)] px-2.5 text-[11px] font-medium text-[var(--danger-text)]"
                  >
                    <XCircle className="size-3" />
                    <span>{t('撤回', 'Revoke')}</span>
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* History parcels (hidden in compact embed unless present) */}
      {!compactEmbed && historyParcels.length > 0 && (
        <div className="rounded-2xl bg-[var(--block)] p-4">
          <h3 className="mb-2.5 text-xs font-semibold text-[var(--text-2)]">
            {t(`已结案历史包裹 (${historyParcels.length})`, `History (${historyParcels.length})`)}
          </h3>
          <div className="divide-y divide-[var(--separator)]">
            {historyParcels.map((p) => (
              <button
                key={p.id}
                type="button"
                onClick={() => onOpenParcel(p.id)}
                className="flex w-full items-center justify-between gap-2 py-2.5 text-left text-xs transition-colors mr-hover-block"
              >
                <div className="min-w-0">
                  <span className="font-mono font-medium text-[var(--text)]">{p.parcel_no}</span>
                  <span className="ml-2 text-[var(--text-3)]">
                    {p.depot_name} · {p.carrier} {p.tracking_no_masked}
                  </span>
                </div>
                <ParcelStatusPill status={p.status} />
              </button>
            ))}
          </div>
        </div>
      )}

      <ShareGrantModal
        open={Boolean(shareGrant)}
        grant={shareGrant}
        onOpenChange={(v) => {
          if (!v) setShareGrant(null)
        }}
      />
    </div>
  )
}
