import { useRef, useState } from 'react'
import {
  Camera,
  CheckCircle2,
  PackagePlus,
  RotateCcw,
  UserPlus,
  Volume2,
  VolumeX,
} from 'lucide-react'
import { AppSelect } from '@/components/AppSelect'
import { BarcodeScannerModal } from '@/components/BarcodeScannerModal'
import { ParcelFlags, ParcelStatusPill } from '@/components/StatusBadge'
import { apiFetch } from '@/lib/api'
import { confirmAction, pickUsersSafe, showToast } from '@/lib/dootask'
import { useT } from '@/lib/i18n'
import type { Depot, DirectoryUser, Parcel, Shelf } from '@/lib/types'

const CARRIERS = ['顺丰速运', '京东物流', '中通快递', '圆通速递', '韵达快递', '申通快递', 'EMS', '德邦快递', 'DHL']

interface IntakePageProps {
  depots: Depot[]
  activeDepotId: number
  onDepotChange: (id: number) => void
  shelves: Shelf[]
  directoryUsers: DirectoryUser[]
  onOpenParcel: (id: string) => void
  onChanged: () => void
}

function playBeep(ok: boolean) {
  try {
    const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext
    if (!AudioCtx) return
    const ctx = new AudioCtx()
    const osc = ctx.createOscillator()
    const gain = ctx.createGain()
    osc.type = ok ? 'sine' : 'sawtooth'
    osc.frequency.value = ok ? 920 : 280
    gain.gain.value = 0.08
    osc.connect(gain)
    gain.connect(ctx.destination)
    osc.start()
    osc.stop(ctx.currentTime + (ok ? 0.09 : 0.22))
  } catch {
    // ignore audio block
  }
}

export function IntakePage({
  depots,
  activeDepotId,
  onDepotChange,
  shelves,
  directoryUsers,
  onOpenParcel,
  onChanged,
}: IntakePageProps) {
  const t = useT()
  const inputRef = useRef<HTMLInputElement | null>(null)
  const [carrier, setCarrier] = useState('顺丰速运')
  const [trackingNo, setTrackingNo] = useState('')
  const [unitCount, setUnitCount] = useState('1')
  const [shelfCode, setShelfCode] = useState('')
  const [recipientQuery, setRecipientQuery] = useState('')
  const [recipientUid, setRecipientUid] = useState(0)
  const [recipientName, setRecipientName] = useState('')
  const [recipientDept, setRecipientDept] = useState('')
  const [recipientTail, setRecipientTail] = useState('')
  const [isCold, setIsCold] = useState(false)
  const [isValuable, setIsValuable] = useState(false)
  const [isDamaged, setIsDamaged] = useState(false)
  const [notes, setNotes] = useState('')
  const [soundOn, setSoundOn] = useState(true)
  const [scannerOpen, setScannerOpen] = useState(false)
  const [submitting, setSubmitting] = useState(false)
  const [batchNo, setBatchNo] = useState(() => `B-${Date.now().toString(36).toUpperCase().slice(-5)}`)
  const [recentParcels, setRecentParcels] = useState<Parcel[]>([])
  const [successCount, setSuccessCount] = useState(0)

  const depotShelves = shelves.filter((s) => s.depot_id === activeDepotId)
  const matchedUsers = recipientQuery.trim()
    ? directoryUsers.filter(
        (u) =>
          u.nickname.includes(recipientQuery.trim()) ||
          u.phone_tail.includes(recipientQuery.trim()) ||
          u.department_name.includes(recipientQuery.trim()),
      )
    : []

  async function submitIntake(overrideTracking?: string) {
    const trk = (overrideTracking ?? trackingNo).trim()
    if (!trk) {
      void showToast('warning', t('请扫描或输入运单号', 'Scan or enter tracking number'))
      return
    }
    setSubmitting(true)
    try {
      const res = await apiFetch<{ parcel: Parcel }>('/parcels/intake', {
        method: 'POST',
        idempotencyKey: `intake-${activeDepotId}-${trk}-${Date.now()}`,
        body: JSON.stringify({
          depot_id: activeDepotId,
          carrier,
          tracking_no: trk,
          unit_count: Math.max(1, Math.min(50, Number(unitCount) || 1)),
          recipient_userid: recipientUid,
          recipient_name: recipientName || recipientQuery.trim(),
          recipient_dept: recipientDept,
          recipient_tail: recipientTail,
          shelf_code: shelfCode || depotShelves[0]?.code || '',
          is_cold: isCold,
          is_valuable: isValuable,
          is_damaged: isDamaged,
          batch_no: batchNo,
          notes: notes.trim(),
        }),
      })
      if (soundOn) playBeep(true)
      setRecentParcels((prev) => [res.parcel, ...prev].slice(0, 30))
      setSuccessCount((c) => c + 1)
      // Reset tracking & flags while keeping batch, carrier, shelf for fast continuous scanning
      setTrackingNo('')
      setUnitCount('1')
      setRecipientUid(0)
      setRecipientName('')
      setRecipientDept('')
      setRecipientTail('')
      setRecipientQuery('')
      setIsCold(false)
      setIsValuable(false)
      setIsDamaged(false)
      setNotes('')
      onChanged()
      void showToast(
        'success',
        t(
          `已连收 ${res.parcel.parcel_no}（${res.parcel.status === 'unclaimed' ? '进待认领队列' : `货架 ${res.parcel.shelf_code}`}）`,
          `Received ${res.parcel.parcel_no}`,
        ),
      )
      setTimeout(() => inputRef.current?.focus(), 40)
    } catch (e) {
      if (soundOn) playBeep(false)
      // Keep current input intact on failure so operator can correct without retyping!
      void showToast('error', e instanceof Error ? e.message : t('入库失败', 'Intake failed'))
    } finally {
      setSubmitting(false)
    }
  }

  async function handleVoidBatch() {
    if (recentParcels.length === 0) return
    const ok = await confirmAction({
      title: t('撤回当前批次并作废旧码', 'Void Intake Batch'),
      content: t(
        `确认撤回批次 ${batchNo} 中尚未领取的包裹？所有已生成的旧取件码将立即失效。`,
        `Void unpicked parcels in batch ${batchNo}? All issued pickup codes will be invalidated.`,
      ),
      okType: 'danger',
    })
    if (!ok) return
    try {
      const r = await apiFetch<{ voided_count: number }>('/parcels/void-batch', {
        method: 'POST',
        body: JSON.stringify({ batch_no: batchNo, reason: '前台连收批次错录撤回' }),
      })
      void showToast(
        'success',
        t(`已撤回 ${r.voided_count} 件并作废旧码`, `Voided ${r.voided_count} parcel(s)`),
      )
      setRecentParcels([])
      setSuccessCount(0)
      setBatchNo(`B-${Date.now().toString(36).toUpperCase().slice(-5)}`)
      onChanged()
    } catch (e) {
      void showToast('error', e instanceof Error ? e.message : 'Error')
    }
  }

  async function handlePickHostUser() {
    const res = await pickUsersSafe({ max: 1, title: t('匹配收件人', 'Match Recipient') })
    if (res.status === 'picked' && res.users.length > 0) {
      const u = res.users[0]
      setRecipientUid(u.userid)
      setRecipientName(u.nickname)
      setRecipientQuery(u.nickname)
      const dir = directoryUsers.find((d) => d.userid === u.userid)
      setRecipientDept(dir?.department_name || '')
      setRecipientTail(dir?.phone_tail || '')
    }
  }

  return (
    <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
      {/* Left: Continuous Scan Intake Console */}
      <div className="rounded-2xl bg-[var(--block)] p-4 md:p-5 lg:col-span-7">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-[15px] font-semibold text-[var(--text)]">
              {t('批量扫码连收台', 'Continuous Scan Intake')}
            </h2>
            <p className="text-xs text-[var(--text-3)]">
              {t(
                '支持条码枪 Enter 连续录入与摄像头扫码；失败保留输入，不确定收件人留空自动进待认领队列。',
                'Supports hardware scanner Enter and camera scanning. Unmatched recipients go to Unclaimed.',
              )}
            </p>
          </div>
          <div className="flex items-center gap-2">
            <span className="inline-flex h-8 items-center gap-1.5 rounded-full bg-[var(--primary-soft)] px-3 text-xs font-semibold text-[var(--primary-text)] tabular-nums">
              <CheckCircle2 className="size-3.5" />
              <span>{t(`本批已连收 ${successCount} 件`, `${successCount} scanned`)}</span>
            </span>
            <button
              type="button"
              onClick={() => setSoundOn((v) => !v)}
              className="inline-flex h-8 w-8 items-center justify-center rounded-lg bg-[var(--fill)] text-[var(--text-2)] mr-hover-fill"
              title={soundOn ? t('关闭提示音', 'Mute beep') : t('开启提示音', 'Enable beep')}
            >
              {soundOn ? <Volume2 className="size-4" /> : <VolumeX className="size-4" />}
            </button>
          </div>
        </div>

        <form
          className="space-y-3.5"
          onSubmit={(e) => {
            e.preventDefault()
            void submitIntake()
          }}
        >
          {/* Row 1: Depot, Carrier, Shelf, Units */}
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 md:grid-cols-4">
            <div className="space-y-1">
              <label className="text-xs font-medium text-[var(--text-2)]">
                {t('收件站点', 'Site')}
              </label>
              <AppSelect
                value={String(activeDepotId)}
                onValueChange={(v) => onDepotChange(Number(v))}
                options={depots.map((d) => ({ value: String(d.id), label: d.name }))}
              />
            </div>
            <div className="space-y-1">
              <label className="text-xs font-medium text-[var(--text-2)]">
                {t('快递公司', 'Carrier')}
              </label>
              <AppSelect
                value={carrier}
                onValueChange={setCarrier}
                options={CARRIERS.map((c) => ({ value: c, label: c }))}
              />
            </div>
            <div className="space-y-1">
              <label className="text-xs font-medium text-[var(--text-2)]">
                {t('上架货架', 'Shelf')}
              </label>
              <AppSelect
                value={shelfCode || depotShelves[0]?.code || ''}
                onValueChange={setShelfCode}
                placeholder={t('选择货架', 'Select shelf')}
                options={depotShelves.map((s) => ({
                  value: s.code,
                  label: `${s.code} (${s.zone})`,
                }))}
              />
            </div>
            <div className="space-y-1">
              <label className="text-xs font-medium text-[var(--text-2)]">
                {t('子件数（多件分包）', 'Sub-units')}
              </label>
              <input
                type="number"
                min={1}
                max={50}
                value={unitCount}
                onChange={(e) => setUnitCount(e.target.value)}
                className="mr-input tabular-nums"
              />
            </div>
          </div>

          {/* Row 2: Waybill scan input + Camera button */}
          <div className="space-y-1">
            <label className="text-xs font-medium text-[var(--text-2)]">
              {t('运单号（条码枪扫码自动回车提交）', 'Tracking Number (Scanner Enter)')}
            </label>
            <div className="flex items-center gap-2">
              <input
                ref={inputRef}
                type="text"
                value={trackingNo}
                onChange={(e) => setTrackingNo(e.target.value)}
                placeholder={t('扫描或输入运单号，如 SF1029384756', 'Scan or type tracking number')}
                className="mr-input flex-1 font-mono"
                autoComplete="off"
              />
              <button
                type="button"
                onClick={() => setScannerOpen(true)}
                className="inline-flex h-10 md:h-8 pointer-coarse:h-10 shrink-0 items-center gap-1.5 rounded-[10px] md:rounded-lg bg-[var(--fill-button)] px-3 text-xs font-medium text-[var(--text)] mr-hover-fill"
              >
                <Camera className="size-4" />
                <span className="hidden sm:inline">{t('摄像头', 'Camera')}</span>
              </button>
            </div>
          </div>

          {/* Row 3: Privacy-safe Recipient matching (duplicate name shows ONLY dept + phone tail) */}
          <div className="space-y-1.5">
            <div className="flex items-center justify-between">
              <label className="text-xs font-medium text-[var(--text-2)]">
                {t('匹配收件人（同名仅示部门与尾号；不确定留空进待认领）', 'Match Recipient (Dept + Tail only)')}
              </label>
              {recipientUid > 0 && (
                <button
                  type="button"
                  onClick={() => {
                    setRecipientUid(0)
                    setRecipientName('')
                    setRecipientDept('')
                    setRecipientTail('')
                    setRecipientQuery('')
                  }}
                  className="text-xs text-[var(--text-3)] hover:text-[var(--text)]"
                >
                  {t('清除改为待认领', 'Clear -> Unclaimed')}
                </button>
              )}
            </div>
            <div className="flex items-center gap-2">
              <input
                type="text"
                value={recipientQuery}
                onChange={(e) => {
                  setRecipientQuery(e.target.value)
                  if (recipientUid > 0) setRecipientUid(0)
                }}
                placeholder={t('输入姓名、部门或4位尾号检索，如「张敏」', 'Search name, dept, or 4-digit tail')}
                className="mr-input flex-1"
              />
              <button
                type="button"
                onClick={handlePickHostUser}
                className="inline-flex h-10 md:h-8 pointer-coarse:h-10 shrink-0 items-center gap-1.5 rounded-[10px] md:rounded-lg bg-[var(--fill)] px-3 text-xs font-medium text-[var(--text)] mr-hover-fill whitespace-nowrap"
              >
                <UserPlus className="size-4 text-[var(--text-3)]" />
                <span>{t('组织选人', 'Directory')}</span>
              </button>
            </div>
            {recipientUid > 0 ? (
              <div className="inline-flex items-center gap-2 rounded-lg bg-[var(--primary-soft)] px-2.5 py-1 text-xs font-medium text-[var(--primary-text)]">
                <span>{recipientName}</span>
                {recipientDept && <span>· {recipientDept}</span>}
                {recipientTail && <span>· 尾号 {recipientTail}</span>}
              </div>
            ) : (
              matchedUsers.length > 0 && (
                <div className="flex flex-wrap gap-1.5 pt-0.5">
                  {matchedUsers.slice(0, 6).map((u) => (
                    <button
                      key={u.userid}
                      type="button"
                      onClick={() => {
                        setRecipientUid(u.userid)
                        setRecipientName(u.nickname)
                        setRecipientDept(u.department_name)
                        setRecipientTail(u.phone_tail)
                        setRecipientQuery(u.nickname)
                      }}
                      className="inline-flex items-center gap-1.5 rounded-lg bg-[var(--fill)] px-2.5 py-1 text-xs text-[var(--text)] mr-hover-fill"
                    >
                      <span className="font-medium">{u.nickname}</span>
                      <span className="text-[var(--text-3)]">
                        {u.department_name || t('默认部门', 'Dept')} · 尾号{u.phone_tail || '—'}
                      </span>
                    </button>
                  ))}
                </div>
              )
            )}
          </div>

          {/* Row 4: Flags & Notes */}
          <div className="flex flex-wrap items-center gap-4 pt-1">
            <label className="inline-flex cursor-pointer items-center gap-2 text-xs">
              <input
                type="checkbox"
                checked={isCold}
                onChange={(e) => setIsCold(e.target.checked)}
                className="size-4 accent-[var(--brand)]"
              />
              <span>{t('冷藏件（优先催领）', 'Cold Chain')}</span>
            </label>
            <label className="inline-flex cursor-pointer items-center gap-2 text-xs">
              <input
                type="checkbox"
                checked={isValuable}
                onChange={(e) => setIsValuable(e.target.checked)}
                className="size-4 accent-[var(--brand)]"
              />
              <span>{t('贵重件（禁代领·本人确认）', 'Valuable (No Proxy)')}</span>
            </label>
            <label className="inline-flex cursor-pointer items-center gap-2 text-xs">
              <input
                type="checkbox"
                checked={isDamaged}
                onChange={(e) => setIsDamaged(e.target.checked)}
                className="size-4 accent-[var(--brand)]"
              />
              <span>{t('外箱破损（入异常隔离）', 'Damaged (Quarantine)')}</span>
            </label>
          </div>

          <div className="flex flex-wrap items-center gap-2 pt-1">
            <input
              type="text"
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder={t('备注（如外包装说明、冷链温度要求）', 'Notes (optional)')}
              className="mr-input flex-1"
            />
            <button
              type="submit"
              disabled={submitting}
              className="inline-flex h-10 md:h-8 pointer-coarse:h-10 shrink-0 items-center gap-1.5 rounded-[10px] md:rounded-lg bg-[var(--brand)] px-4 text-xs font-semibold text-white mr-hover-primary disabled:opacity-50"
            >
              <PackagePlus className="size-4" />
              <span>{submitting ? t('入库中...', 'Saving...') : t('确认入库', 'Receive Parcel')}</span>
            </button>
          </div>
        </form>
      </div>

      {/* Right: Current Batch Stream & One-Click Void */}
      <div className="flex flex-col rounded-2xl bg-[var(--block)] p-4 md:p-5 lg:col-span-5">
        <div className="mb-3 flex items-center justify-between gap-2">
          <div>
            <h3 className="text-sm font-semibold text-[var(--text)]">
              {t(`当前连收批次 · ${batchNo}`, `Active Batch · ${batchNo}`)}
            </h3>
            <p className="text-xs text-[var(--text-3)]">
              {t('如发生错录可一键撤回本批并立即作废旧取件码', 'Void erroneous batch to invalidate issued codes')}
            </p>
          </div>
          {recentParcels.length > 0 && (
            <button
              type="button"
              onClick={handleVoidBatch}
              className="inline-flex h-8 shrink-0 items-center gap-1 rounded-lg bg-[var(--danger-soft)] px-2.5 text-xs font-medium text-[var(--danger-text)]"
            >
              <RotateCcw className="size-3.5" />
              <span>{t('撤回本批', 'Void Batch')}</span>
            </button>
          )}
        </div>

        {recentParcels.length === 0 ? (
          <div className="flex flex-1 flex-col items-center justify-center rounded-xl bg-[var(--fill-subtle)] py-10 text-center text-xs text-[var(--text-3)]">
            <PackagePlus className="mb-2 size-7 opacity-40" />
            <div>{t('扫描第一件运单后将在此实时显示连收流水', 'Scanned parcels in this batch appear here')}</div>
          </div>
        ) : (
          <div className="divide-y divide-[var(--separator)] overflow-y-auto">
            {recentParcels.map((p) => (
              <button
                key={p.id}
                type="button"
                onClick={() => onOpenParcel(p.id)}
                className="flex w-full items-center justify-between gap-2 py-2.5 text-left transition-colors mr-hover-block"
              >
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2">
                    <span className="truncate font-mono text-xs font-semibold text-[var(--text)]">
                      {p.parcel_no}
                    </span>
                    <ParcelStatusPill status={p.status} />
                  </div>
                  <div className="mt-0.5 truncate text-xs text-[var(--text-2)]">
                    {p.carrier} {p.tracking_no} · {p.recipient_name || t('待认领', 'Unclaimed')} ·{' '}
                    {p.unit_count}件 · {p.shelf_code || '—'}
                  </div>
                </div>
                <ParcelFlags parcel={p} />
              </button>
            ))}
          </div>
        )}
      </div>

      <BarcodeScannerModal
        open={scannerOpen}
        onOpenChange={setScannerOpen}
        onDetected={(code) => {
          setTrackingNo(code)
          void submitIntake(code)
        }}
        title={t('扫描快递运单条码', 'Scan Parcel Waybill')}
      />
    </div>
  )
}
