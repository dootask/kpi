import { useEffect, useState } from 'react'
import {
  AlertTriangle,
  ArrowRightLeft,
  Camera,
  CheckCircle2,
  PackageCheck,
  RefreshCw,
  RotateCcw,
  Share2,
  ShieldAlert,
  UserCheck,
  UserPlus,
  XCircle,
} from 'lucide-react'
import { AppSelect } from '@/components/AppSelect'
import { Drawer } from '@/components/Drawer'
import { QrCodeBox } from '@/components/QrCodeBox'
import { ShareGrantModal } from '@/components/ShareGrantModal'
import { ParcelFlags, ParcelStatusPill } from '@/components/StatusBadge'
import { apiFetch, fetchPhotoBlobUrl } from '@/lib/api'
import {
  confirmAction,
  openUserCardSafe,
  pickUsersSafe,
  previewImageSafe,
  showToast,
} from '@/lib/dootask'
import { useT } from '@/lib/i18n'
import { useFrozenSnapshot } from '@/lib/use-animated-presence'
import type {
  AuthUser,
  DirectoryUser,
  ParcelDetail,
  PickupGrant,
  Shelf,
} from '@/lib/types'

interface ParcelDetailDrawerProps {
  parcelId: string | null
  open: boolean
  onOpenChange: (open: boolean) => void
  me: AuthUser
  shelves: Shelf[]
  directoryUsers: DirectoryUser[]
  onChanged: () => void
}

export function ParcelDetailDrawer({
  parcelId,
  open,
  onOpenChange,
  me,
  shelves,
  directoryUsers,
  onChanged,
}: ParcelDetailDrawerProps) {
  const t = useT()
  const [detail, setDetail] = useState<ParcelDetail | null>(null)
  const [loading, setLoading] = useState(false)
  const [busy, setBusy] = useState(false)
  const [selectedUnits, setSelectedUnits] = useState<string[]>([])
  const [pickupCodeInput, setPickupCodeInput] = useState('')
  const [signatureNote, setSignatureNote] = useState('')
  const [moveShelfCode, setMoveShelfCode] = useState('')
  const [reassignUid, setReassignUid] = useState('')
  const [reassignReason, setReassignReason] = useState('')
  const [returnReceipt, setReturnReceipt] = useState('')
  const [disputeReason, setDisputeReason] = useState('')
  const [delegateUid, setDelegateUid] = useState('')
  const [shareGrant, setShareGrant] = useState<PickupGrant | null>(null)
  const [photoUrls, setPhotoUrls] = useState<Record<string, string>>({})

  const frozenDetail = useFrozenSnapshot(detail, open)

  async function loadDetail(id: string) {
    setLoading(true)
    try {
      const data = await apiFetch<ParcelDetail>(`/parcels/${encodeURIComponent(id)}`)
      setDetail(data)
      setSelectedUnits(
        data.units.filter((u) => u.status === 'stored').map((u) => u.id),
      )
      setMoveShelfCode(data.parcel.shelf_code || '')
    } catch (e) {
      void showToast('error', e instanceof Error ? e.message : t('加载失败', 'Load failed'))
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    if (open && parcelId) {
      void loadDetail(parcelId)
    }
  }, [open, parcelId])

  useEffect(() => {
    if (!detail?.photos?.length) return
    let revoked = false
    const created: string[] = []
    ;(async () => {
      const map: Record<string, string> = {}
      for (const ph of detail.photos) {
        const url = await fetchPhotoBlobUrl(ph.id)
        if (url) {
          created.push(url)
          map[ph.id] = url
        }
      }
      if (!revoked) setPhotoUrls(map)
    })()
    return () => {
      revoked = true
      for (const u of created) URL.revokeObjectURL(u)
    }
  }, [detail?.photos])

  const d = open ? detail : frozenDetail
  const parcel = d?.parcel
  const isOwner = Boolean(parcel && parcel.recipient_userid === me.userid)
  const canDepotStaff = Boolean(
    parcel &&
      (me.is_admin ||
        me.depot_ids.includes(parcel.depot_id) ||
        me.supervisor_depot_ids.includes(parcel.depot_id)),
  )
  const depotShelves = shelves.filter((s) => !parcel || s.depot_id === parcel.depot_id)

  async function handleRotateCode() {
    if (!parcel) return
    const ok = await confirmAction({
      title: t('轮换本人取件码', 'Rotate Pickup Code'),
      content: t(
        '轮换后旧取件码将立即失效，仅最新生成的取件码可用。确认轮换吗？',
        'Rotating immediately invalidates the old pickup code. Continue?',
      ),
    })
    if (!ok) return
    setBusy(true)
    try {
      await apiFetch(`/parcels/${parcel.id}/rotate-code`, { method: 'POST' })
      void showToast('success', t('已生成新取件码，旧码已作废', 'Pickup code rotated'))
      await loadDetail(parcel.id)
      onChanged()
    } catch (e) {
      void showToast('error', e instanceof Error ? e.message : 'Error')
    } finally {
      setBusy(false)
    }
  }

  async function handleCreateGrant() {
    if (!parcel) return
    let uid = Number(delegateUid) || 0
    let name = directoryUsers.find((u) => u.userid === uid)?.nickname || ''
    if (uid <= 0) {
      const picked = await pickUsersSafe({ max: 1, title: t('选择实名代领同事', 'Select Proxy Delegate') })
      if (picked.status === 'picked' && picked.users.length > 0) {
        uid = picked.users[0].userid
        name = picked.users[0].nickname
      } else {
        return
      }
    }
    setBusy(true)
    try {
      const g = await apiFetch<PickupGrant>(`/parcels/${parcel.id}/grants`, {
        method: 'POST',
        body: JSON.stringify({
          delegate_userid: uid,
          delegate_name: name,
          ttl_hours: 24,
        }),
      })
      void showToast('success', t('已创建一次代领授权', 'One-time proxy grant created'))
      setDelegateUid('')
      setShareGrant(g)
      await loadDetail(parcel.id)
      onChanged()
    } catch (e) {
      void showToast('error', e instanceof Error ? e.message : 'Error')
    } finally {
      setBusy(false)
    }
  }

  async function handleRevokeGrant(grantId: string) {
    if (!parcel) return
    const ok = await confirmAction({
      title: t('撤回代领授权', 'Revoke Proxy Grant'),
      content: t(
        '撤回后该代领码与代领链接将立即失效，无法用于领件。',
        'Revoking immediately invalidates this proxy code and link.',
      ),
      okType: 'danger',
    })
    if (!ok) return
    setBusy(true)
    try {
      await apiFetch(`/grants/${grantId}/revoke`, {
        method: 'POST',
        body: JSON.stringify({ reason: '授权人撤回' }),
      })
      void showToast('success', t('代领授权已撤回，旧码已失效', 'Proxy grant revoked'))
      await loadDetail(parcel.id)
      onChanged()
    } catch (e) {
      void showToast('error', e instanceof Error ? e.message : 'Error')
    } finally {
      setBusy(false)
    }
  }

  async function handlePickup(mode: 'code' | 'employee_confirm') {
    if (!parcel) return
    if (selectedUnits.length === 0) {
      void showToast('warning', t('请至少勾选 1 件待领子包裹', 'Select at least 1 unit'))
      return
    }
    setBusy(true)
    try {
      await apiFetch('/pickup/verify', {
        method: 'POST',
        body: JSON.stringify({
          depot_id: parcel.depot_id,
          parcel_id: parcel.id,
          code: pickupCodeInput.trim(),
          mode,
          unit_ids: selectedUnits,
          signature_note: signatureNote.trim(),
        }),
      })
      void showToast(
        'success',
        t(`已核销交付 ${selectedUnits.length} 件子包裹`, `Handed over ${selectedUnits.length} unit(s)`),
      )
      setPickupCodeInput('')
      setSignatureNote('')
      await loadDetail(parcel.id)
      onChanged()
    } catch (e) {
      void showToast('error', e instanceof Error ? e.message : 'Error')
    } finally {
      setBusy(false)
    }
  }

  async function handleMoveShelf() {
    if (!parcel || !moveShelfCode) return
    setBusy(true)
    try {
      await apiFetch(`/parcels/${parcel.id}/move`, {
        method: 'POST',
        body: JSON.stringify({ shelf_code: moveShelfCode }),
      })
      void showToast('success', t(`已移架至 ${moveShelfCode}`, `Moved to ${moveShelfCode}`))
      await loadDetail(parcel.id)
      onChanged()
    } catch (e) {
      void showToast('error', e instanceof Error ? e.message : 'Error')
    } finally {
      setBusy(false)
    }
  }

  async function handleReassign() {
    if (!parcel) return
    let uid = Number(reassignUid) || 0
    let name = ''
    if (uid <= 0) {
      const picked = await pickUsersSafe({ max: 1, title: t('选择新收件人', 'Select New Recipient') })
      if (picked.status === 'picked' && picked.users.length > 0) {
        uid = picked.users[0].userid
        name = picked.users[0].nickname
      } else {
        return
      }
    }
    const ok = await confirmAction({
      title: t('确认改派收件人', 'Confirm Reassignment'),
      content: t(
        '改派后原取件码与所有旧代领授权将立即作废，并向新收件人发放新码。',
        'Old pickup codes and proxy grants will be invalidated immediately.',
      ),
      okType: 'warning',
    })
    if (!ok) return
    setBusy(true)
    try {
      await apiFetch(`/parcels/${parcel.id}/reassign`, {
        method: 'POST',
        body: JSON.stringify({
          recipient_userid: uid,
          recipient_name: name,
          reason: reassignReason.trim() || '前台核验改派',
        }),
      })
      void showToast('success', t('改派成功，旧取件码已作废', 'Reassigned & old code invalidated'))
      setReassignUid('')
      setReassignReason('')
      await loadDetail(parcel.id)
      onChanged()
    } catch (e) {
      void showToast('error', e instanceof Error ? e.message : 'Error')
    } finally {
      setBusy(false)
    }
  }

  async function handleException(action: 'quarantine' | 'confirm') {
    if (!parcel) return
    setBusy(true)
    try {
      await apiFetch(`/parcels/${parcel.id}/exception`, {
        method: 'POST',
        body: JSON.stringify({ action, note: action === 'confirm' ? '确认破损情况并同意领取' : '外箱异常隔离' }),
      })
      void showToast(
        'success',
        action === 'confirm'
          ? t('已确认异常并恢复可领', 'Exception confirmed')
          : t('已转入异常隔离', 'Moved to quarantine'),
      )
      await loadDetail(parcel.id)
      onChanged()
    } catch (e) {
      void showToast('error', e instanceof Error ? e.message : 'Error')
    } finally {
      setBusy(false)
    }
  }

  async function handleReturnToCarrier() {
    if (!parcel) return
    if (!returnReceipt.trim()) {
      void showToast('warning', t('请填写承运商退件回执号', 'Carrier receipt number required'))
      return
    }
    const ok = await confirmAction({
      title: t('退回承运商', 'Return to Carrier'),
      content: t(
        `确认将包裹 ${parcel.parcel_no} 登记回执号「${returnReceipt.trim()}」并退回承运商？此操作将作废取件码。`,
        `Return parcel ${parcel.parcel_no} with receipt "${returnReceipt.trim()}"?`,
      ),
      okType: 'danger',
    })
    if (!ok) return
    setBusy(true)
    try {
      await apiFetch(`/parcels/${parcel.id}/return`, {
        method: 'POST',
        body: JSON.stringify({ receipt_no: returnReceipt.trim(), reason: '滞留超期退回承运商' }),
      })
      void showToast('success', t('已登记承运商退回回执', 'Returned to carrier'))
      setReturnReceipt('')
      await loadDetail(parcel.id)
      onChanged()
    } catch (e) {
      void showToast('error', e instanceof Error ? e.message : 'Error')
    } finally {
      setBusy(false)
    }
  }

  async function handleOpenDispute() {
    if (!parcel) return
    if (!disputeReason.trim()) {
      void showToast('warning', t('请填写错领或争议说明', 'Enter dispute reason'))
      return
    }
    setBusy(true)
    try {
      await apiFetch('/disputes', {
        method: 'POST',
        body: JSON.stringify({ parcel_id: parcel.id, reason: disputeReason.trim() }),
      })
      void showToast('success', t('已发起错领纠纷并冻结照片', 'Dispute opened & photos frozen'))
      setDisputeReason('')
      await loadDetail(parcel.id)
      onChanged()
    } catch (e) {
      void showToast('error', e instanceof Error ? e.message : 'Error')
    } finally {
      setBusy(false)
    }
  }

  async function handleUploadPhoto(file: File | null) {
    if (!parcel || !file) return
    setBusy(true)
    try {
      const fd = new FormData()
      fd.append('kind', 'damage')
      fd.append('file', file)
      await apiFetch(`/parcels/${parcel.id}/photos`, {
        method: 'POST',
        body: fd,
      })
      void showToast('success', t('破损/面单照片已上传', 'Photo uploaded'))
      await loadDetail(parcel.id)
      onChanged()
    } catch (e) {
      void showToast('error', e instanceof Error ? e.message : 'Error')
    } finally {
      setBusy(false)
    }
  }

  const toggleUnit = (uid: string) => {
    setSelectedUnits((prev) =>
      prev.includes(uid) ? prev.filter((x) => x !== uid) : [...prev, uid],
    )
  }

  return (
    <>
      <Drawer
        open={open}
        onOpenChange={onOpenChange}
        title={parcel ? parcel.parcel_no : t('包裹详情', 'Parcel Detail')}
        description={
          parcel
            ? `${parcel.depot_name} · ${parcel.carrier} ${parcel.tracking_no}`
            : undefined
        }
        sizeClassName="md:max-w-[640px]"
      >
        {loading && !parcel ? (
          <div className="space-y-3 py-6">
            <div className="h-16 animate-pulse rounded-xl bg-[var(--fill)]" />
            <div className="h-28 animate-pulse rounded-xl bg-[var(--fill)]" />
          </div>
        ) : parcel ? (
          <div className="space-y-5">
            {/* Summary row (flat, no nested card) */}
            <div className="space-y-2 border-b border-[var(--separator)] pb-4">
              <div className="flex flex-wrap items-center gap-2">
                <ParcelStatusPill status={parcel.status} />
                <ParcelFlags parcel={parcel} />
                {parcel.dispute_frozen && (
                  <span className="inline-flex h-5 items-center rounded-full bg-[var(--danger-soft)] px-2 text-[11px] font-medium text-[var(--danger-text)]">
                    {t('争议冻结（照片免清）', 'Dispute Frozen')}
                  </span>
                )}
              </div>
              <div className="grid grid-cols-2 gap-x-4 gap-y-1.5 pt-1 text-xs">
                <div>
                  <span className="text-[var(--text-3)]">{t('收件人：', 'Recipient: ')}</span>
                  {parcel.recipient_userid > 0 ? (
                    <button
                      type="button"
                      onClick={() => void openUserCardSafe(parcel.recipient_userid)}
                      className="font-medium text-[var(--primary-text)] hover:underline"
                    >
                      {parcel.recipient_name}
                    </button>
                  ) : (
                    <span className="font-medium text-[var(--warning-text)]">
                      {parcel.recipient_name || t('待认领', 'Unclaimed')}
                    </span>
                  )}
                  {parcel.recipient_dept && (
                    <span className="ml-1 text-[var(--text-3)]">({parcel.recipient_dept})</span>
                  )}
                </div>
                <div>
                  <span className="text-[var(--text-3)]">{t('货架格位：', 'Shelf: ')}</span>
                  <span className="font-mono font-semibold">{parcel.shelf_code || '—'}</span>
                </div>
                <div>
                  <span className="text-[var(--text-3)]">{t('件数进度：', 'Units: ')}</span>
                  <span className="tabular-nums font-medium">
                    {parcel.picked_unit_count} / {parcel.unit_count} {t('已领', 'picked')}
                  </span>
                </div>
                <div>
                  <span className="text-[var(--text-3)]">{t('手机尾号：', 'Phone Tail: ')}</span>
                  <span className="tabular-nums">{parcel.recipient_tail || '—'}</span>
                </div>
                {parcel.returned_receipt_no && (
                  <div className="col-span-2">
                    <span className="text-[var(--text-3)]">{t('退回回执号：', 'Return Receipt: ')}</span>
                    <span className="font-mono font-medium">{parcel.returned_receipt_no}</span>
                  </div>
                )}
                {parcel.notes && (
                  <div className="col-span-2 text-[var(--text-2)]">{parcel.notes}</div>
                )}
              </div>
            </div>

            {/* Personal pickup code & QR for owner */}
            {isOwner && parcel.pickup_code && (parcel.status === 'ready' || parcel.status === 'partial_picked') && (
              <div className="flex flex-col items-center gap-3 rounded-xl bg-[var(--fill-subtle)] p-4 sm:flex-row sm:justify-between">
                <div className="space-y-1 text-center sm:text-left">
                  <div className="text-xs text-[var(--text-3)]">
                    {t('本人实时取件码（凭码或扫码领取）', 'Personal Pickup Code')}
                  </div>
                  <div className="font-mono text-2xl font-bold tracking-[0.22em] text-[var(--primary-text)]">
                    {parcel.pickup_code}
                  </div>
                  <div className="flex flex-wrap justify-center gap-2 pt-1 sm:justify-start">
                    <button
                      type="button"
                      disabled={busy}
                      onClick={handleRotateCode}
                      className="inline-flex h-8 items-center gap-1 rounded-lg bg-[var(--fill-button)] px-2.5 text-xs font-medium mr-hover-fill"
                    >
                      <RefreshCw className="size-3.5" />
                      <span>{t('轮换新码', 'Rotate Code')}</span>
                    </button>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => void handlePickup('employee_confirm')}
                      className="inline-flex h-8 items-center gap-1 rounded-lg bg-[var(--brand)] px-3 text-xs font-medium text-white mr-hover-primary"
                    >
                      <UserCheck className="size-3.5" />
                      <span>{t('本人确认签收所选件', 'Self-Confirm Pickup')}</span>
                    </button>
                  </div>
                </div>
                <QrCodeBox value={parcel.pickup_code} size={108} />
              </div>
            )}

            {/* Exception confirm banner */}
            {parcel.status === 'quarantined' && (
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-[var(--danger-soft)] px-3.5 py-2.5 text-xs text-[var(--danger-text)]">
                <div className="flex items-center gap-2">
                  <AlertTriangle className="size-4 shrink-0" />
                  <span>
                    {t(
                      '包裹处于异常破损隔离状态，须收件人或站点主管确认后方可领取。',
                      'Parcel is quarantined. Recipient or supervisor confirmation required before pickup.',
                    )}
                  </span>
                </div>
                {(isOwner || me.is_supervisor || me.is_admin) && (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void handleException('confirm')}
                    className="inline-flex h-7 items-center gap-1 rounded-lg bg-[var(--danger)] px-2.5 text-xs font-medium text-white"
                  >
                    <CheckCircle2 className="size-3.5" />
                    <span>{t('确认放行', 'Confirm & Release')}</span>
                  </button>
                )}
              </div>
            )}

            {/* Multi-unit sub-packages list & partial handover */}
            <div className="space-y-2">
              <div className="text-xs font-semibold text-[var(--text-2)]">
                {t(`子包裹明细 (${d?.units.length ?? 0} 件)`, `Package Units (${d?.units.length ?? 0})`)}
              </div>
              <div className="divide-y divide-[var(--separator)] rounded-xl bg-[var(--fill-subtle)]">
                {(d?.units ?? []).map((u) => {
                  const canCheck = u.status === 'stored'
                  const checked = selectedUnits.includes(u.id)
                  return (
                    <label
                      key={u.id}
                      className="flex items-center justify-between gap-3 px-3 py-2 text-xs"
                    >
                      <div className="flex min-w-0 items-center gap-2.5">
                        <input
                          type="checkbox"
                          disabled={!canCheck}
                          checked={checked}
                          onChange={() => toggleUnit(u.id)}
                          className="size-4 accent-[var(--brand)]"
                        />
                        <div className="min-w-0">
                          <div className="truncate font-mono font-medium text-[var(--text)]">
                            {u.unit_code}
                          </div>
                          <div className="text-[11px] text-[var(--text-3)]">
                            {t('货架', 'Shelf')}: {u.shelf_code || '—'}
                            {u.picked_by_name && ` · ${u.picked_by_name}`}
                          </div>
                        </div>
                      </div>
                      <span
                        className={`shrink-0 rounded-full px-2 py-0.5 text-[11px] font-medium ${
                          u.status === 'stored'
                            ? 'bg-[var(--primary-soft)] text-[var(--primary-text)]'
                            : u.status === 'picked'
                              ? 'bg-[var(--fill)] text-[var(--text-2)]'
                              : 'bg-[var(--danger-soft)] text-[var(--danger-text)]'
                        }`}
                      >
                        {u.status === 'stored'
                          ? t('在库待领', 'Stored')
                          : u.status === 'picked'
                            ? t('已领走', 'Picked')
                            : u.status}
                      </span>
                    </label>
                  )
                })}
              </div>

              {/* Front-desk code verification & partial pickup */}
              {canDepotStaff && (parcel.status === 'ready' || parcel.status === 'partial_picked') && (
                <div className="grid grid-cols-1 gap-2 pt-2 sm:grid-cols-3">
                  <input
                    type="text"
                    value={pickupCodeInput}
                    onChange={(e) => setPickupCodeInput(e.target.value.toUpperCase())}
                    placeholder={t('输入取件码/代领码', 'Pickup / Proxy Code')}
                    className="mr-input font-mono uppercase"
                  />
                  <input
                    type="text"
                    value={signatureNote}
                    onChange={(e) => setSignatureNote(e.target.value)}
                    placeholder={t('签收留证备注（选填）', 'Signature note')}
                    className="mr-input"
                  />
                  <button
                    type="button"
                    disabled={busy || !pickupCodeInput.trim()}
                    onClick={() => void handlePickup('code')}
                    className="inline-flex h-10 md:h-8 pointer-coarse:h-10 items-center justify-center gap-1.5 rounded-[10px] md:rounded-lg bg-[var(--brand)] px-3 text-xs font-medium text-white mr-hover-primary disabled:opacity-50"
                  >
                    <PackageCheck className="size-3.5" />
                    <span>
                      {t(`核销交付 (${selectedUnits.length}件)`, `Handover (${selectedUnits.length})`)}
                    </span>
                  </button>
                </div>
              )}
            </div>

            {/* One-time Proxy Authorization section */}
            {(isOwner || me.is_admin) && (parcel.status === 'ready' || parcel.status === 'partial_picked') && (
              <div className="space-y-2 border-t border-[var(--separator)] pt-4">
                <div className="text-xs font-semibold text-[var(--text-2)]">
                  {t('一次代领授权', 'One-Time Proxy Authorization')}
                </div>
                {parcel.is_valuable ? (
                  <div className="flex items-center gap-2 rounded-xl bg-[var(--warning-soft)] px-3 py-2 text-xs text-[var(--warning-text)]">
                    <ShieldAlert className="size-4 shrink-0" />
                    <span>
                      {t(
                        '贵重件默认禁止代领授权，必须由收件人本人确认领取。',
                        'Valuable parcels prohibit proxy authorization and require in-person pickup.',
                      )}
                    </span>
                  </div>
                ) : (
                  <div className="flex items-center gap-2">
                    <div className="min-w-0 flex-1">
                      <AppSelect
                        value={delegateUid}
                        onValueChange={setDelegateUid}
                        placeholder={t('选择实名代领同事（或点右侧选人）', 'Select delegate colleague')}
                        options={directoryUsers
                          .filter((u) => u.userid !== parcel.recipient_userid)
                          .map((u) => ({
                            value: String(u.userid),
                            label: `${u.nickname} · ${u.department_name || '默认部门'}`,
                          }))}
                      />
                    </div>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={handleCreateGrant}
                      className="inline-flex h-10 md:h-8 pointer-coarse:h-10 shrink-0 items-center gap-1.5 rounded-[10px] md:rounded-lg bg-[var(--brand)] px-3 text-xs font-medium text-white mr-hover-primary"
                    >
                      <UserPlus className="size-3.5" />
                      <span>{t('授权一次代领', 'Authorize Proxy')}</span>
                    </button>
                  </div>
                )}

                {(d?.grants ?? []).length > 0 && (
                  <div className="space-y-1.5 pt-1">
                    {(d?.grants ?? []).map((g) => (
                      <div
                        key={g.id}
                        className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-[var(--fill-subtle)] px-3 py-2 text-xs"
                      >
                        <div>
                          <span className="font-medium">{g.delegate_name}</span>
                          <span className="ml-2 font-mono text-[var(--primary-text)]">
                            {g.status === 'active' ? g.short_code : `[${g.status}]`}
                          </span>
                        </div>
                        {g.status === 'active' && (
                          <div className="flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => setShareGrant(g)}
                              className="inline-flex h-7 items-center gap-1 rounded-md bg-[var(--fill-button)] px-2 text-[11px] font-medium mr-hover-fill"
                            >
                              <Share2 className="size-3" />
                              <span>{t('凭据', 'Voucher')}</span>
                            </button>
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() => void handleRevokeGrant(g.id)}
                              className="inline-flex h-7 items-center gap-1 rounded-md bg-[var(--danger-soft)] px-2 text-[11px] font-medium text-[var(--danger-text)]"
                            >
                              <XCircle className="size-3" />
                              <span>{t('撤回', 'Revoke')}</span>
                            </button>
                          </div>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}

            {/* Staff Operations: Move Shelf, Reassign, Photo, Quarantine, Return */}
            {canDepotStaff && parcel.status !== 'picked' && parcel.status !== 'returned' && parcel.status !== 'voided' && (
              <div className="space-y-3 border-t border-[var(--separator)] pt-4">
                <div className="text-xs font-semibold text-[var(--text-2)]">
                  {t('站点前台处置（移架 / 改派 / 破损照 / 退回）', 'Front-Desk Operations')}
                </div>

                {/* Move shelf */}
                <div className="flex items-center gap-2">
                  <div className="min-w-0 flex-1">
                    <AppSelect
                      value={moveShelfCode}
                      onValueChange={setMoveShelfCode}
                      placeholder={t('选择目标货架', 'Target shelf')}
                      options={depotShelves.map((s) => ({
                        value: s.code,
                        label: `${s.code} (${s.zone} · ${s.occupied}/${s.capacity})`,
                      }))}
                    />
                  </div>
                  <button
                    type="button"
                    disabled={busy || !moveShelfCode}
                    onClick={handleMoveShelf}
                    className="inline-flex h-10 md:h-8 pointer-coarse:h-10 shrink-0 items-center gap-1.5 rounded-[10px] md:rounded-lg bg-[var(--fill-button)] px-3 text-xs font-medium mr-hover-fill"
                  >
                    <ArrowRightLeft className="size-3.5" />
                    <span>{t('移架', 'Move Shelf')}</span>
                  </button>
                </div>

                {/* Reassign recipient */}
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                  <AppSelect
                    value={reassignUid}
                    onValueChange={setReassignUid}
                    placeholder={t('改派收件人（部门+尾号）', 'Reassign recipient')}
                    options={directoryUsers.map((u) => ({
                      value: String(u.userid),
                      label: `${u.nickname} · ${u.department_name || '部门'} · 尾号${u.phone_tail || '—'}`,
                    }))}
                  />
                  <input
                    type="text"
                    value={reassignReason}
                    onChange={(e) => setReassignReason(e.target.value)}
                    placeholder={t('改派原因', 'Reason')}
                    className="mr-input"
                  />
                  <button
                    type="button"
                    disabled={busy}
                    onClick={handleReassign}
                    className="inline-flex h-10 md:h-8 pointer-coarse:h-10 items-center justify-center rounded-[10px] md:rounded-lg bg-[var(--fill-button)] px-3 text-xs font-medium mr-hover-fill"
                  >
                    {t('确认改派（废旧码）', 'Reassign & Invalidate')}
                  </button>
                </div>

                {/* Upload damage photo & quarantine */}
                <div className="flex flex-wrap items-center gap-2">
                  <label className="inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-lg bg-[var(--fill-button)] px-3 text-xs font-medium mr-hover-fill">
                    <Camera className="size-3.5" />
                    <span>{t('上传破损/面单照', 'Upload Photo')}</span>
                    <input
                      type="file"
                      accept="image/png,image/jpeg,image/webp"
                      className="hidden"
                      onChange={(e) => void handleUploadPhoto(e.target.files?.[0] ?? null)}
                    />
                  </label>
                  {parcel.status !== 'quarantined' && (
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => void handleException('quarantine')}
                      className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-[var(--danger-soft)] px-3 text-xs font-medium text-[var(--danger-text)]"
                    >
                      <AlertTriangle className="size-3.5" />
                      <span>{t('转入异常隔离', 'Quarantine')}</span>
                    </button>
                  )}
                </div>

                {/* Return to carrier with receipt */}
                <div className="flex items-center gap-2">
                  <input
                    type="text"
                    value={returnReceipt}
                    onChange={(e) => setReturnReceipt(e.target.value)}
                    placeholder={t('承运商退件回执号（滞留退回必填）', 'Carrier return receipt #')}
                    className="mr-input flex-1"
                  />
                  <button
                    type="button"
                    disabled={busy || !returnReceipt.trim()}
                    onClick={handleReturnToCarrier}
                    className="inline-flex h-10 md:h-8 pointer-coarse:h-10 shrink-0 items-center gap-1.5 rounded-[10px] md:rounded-lg bg-[var(--danger-soft)] px-3 text-xs font-medium text-[var(--danger-text)] disabled:opacity-50"
                  >
                    <RotateCcw className="size-3.5" />
                    <span>{t('退回承运商', 'Return')}</span>
                  </button>
                </div>
              </div>
            )}

            {/* Open mispickup dispute */}
            {(parcel.status === 'picked' || parcel.status === 'partial_picked') && (
              <div className="space-y-2 border-t border-[var(--separator)] pt-4">
                <div className="text-xs font-semibold text-[var(--text-2)]">
                  {t('错领纠纷申报', 'Report Mispickup Dispute')}
                </div>
                <div className="flex items-center gap-2">
                  <input
                    type="text"
                    value={disputeReason}
                    onChange={(e) => setDisputeReason(e.target.value)}
                    placeholder={t('描述错领情况，提交后将自动冻结照片留证', 'Describe mispickup (freezes photos)')}
                    className="mr-input flex-1"
                  />
                  <button
                    type="button"
                    disabled={busy || !disputeReason.trim()}
                    onClick={handleOpenDispute}
                    className="inline-flex h-10 md:h-8 pointer-coarse:h-10 shrink-0 items-center rounded-[10px] md:rounded-lg bg-[var(--warning-soft)] px-3 text-xs font-medium text-[var(--warning-text)] disabled:opacity-50"
                  >
                    {t('发起纠纷', 'Open Dispute')}
                  </button>
                </div>
              </div>
            )}

            {/* Uploaded Photos */}
            {(d?.photos ?? []).length > 0 && (
              <div className="space-y-2 border-t border-[var(--separator)] pt-4">
                <div className="text-xs font-semibold text-[var(--text-2)]">
                  {t('留证照片（按保留期自动清理，争议冻结豁免）', 'Attached Photos')}
                </div>
                <div className="flex flex-wrap gap-2">
                  {(d?.photos ?? []).map((ph) => {
                    const url = photoUrls[ph.id]
                    return (
                      <button
                        key={ph.id}
                        type="button"
                        onClick={() => {
                          if (url) void previewImageSafe([url], 0)
                        }}
                        className="group relative h-20 w-20 overflow-hidden rounded-xl bg-[var(--fill)]"
                      >
                        {url ? (
                          <img src={url} alt={ph.filename} className="h-full w-full object-cover" />
                        ) : (
                          <span className="text-[10px] text-[var(--text-3)]">{ph.filename}</span>
                        )}
                      </button>
                    )
                  })}
                </div>
              </div>
            )}

            {/* Immutable Custody History */}
            <div className="space-y-2 border-t border-[var(--separator)] pt-4">
              <div className="text-xs font-semibold text-[var(--text-2)]">
                {t('全链路托管历史（不可删除）', 'Immutable Custody Timeline')}
              </div>
              <div className="space-y-2">
                {(d?.events ?? []).map((ev) => (
                  <div
                    key={ev.id}
                    className="rounded-lg bg-[var(--fill-subtle)] px-3 py-2 text-xs"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-medium text-[var(--text)]">
                        {ev.actor_name || '系统'} · {ev.event_type}
                      </span>
                      <span className="tabular-nums text-[11px] text-[var(--text-3)]">
                        {ev.created_at.replace('T', ' ').slice(0, 19)}
                      </span>
                    </div>
                    <div className="mt-0.5 text-[var(--text-2)]">{ev.detail}</div>
                  </div>
                ))}
              </div>
            </div>
          </div>
        ) : null}
      </Drawer>

      <ShareGrantModal
        open={Boolean(shareGrant)}
        grant={shareGrant}
        onOpenChange={(v) => {
          if (!v) setShareGrant(null)
        }}
      />
    </>
  )
}
