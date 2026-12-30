import { useEffect, useState } from 'react'
import {
  AlertTriangle,
  Building2,
  Car,
  ClipboardPaste,
  Package,
  ParkingCircle,
  Phone,
  Plus,
  Trash2,
  User,
  Users,
} from 'lucide-react'
import { AppSelect } from '@/components/AppSelect'
import { Drawer } from '@/components/Drawer'
import { OwnerPicker } from '@/components/OwnerPicker'
import { ApiError, visitorsApi } from '@/lib/api'
import { showToast } from '@/lib/dootask'
import { useLocale } from '@/lib/i18n'
import type {
  AuthUser,
  CompanionDraft,
  FrequentVisitor,
  ParkingSpot,
  PublicHostItem,
  VisitRecord,
  VisitorSettings,
} from '@/lib/types'
import { useFrozenSnapshot } from '@/lib/use-animated-presence'

function defaultExpectedAt(): string {
  const now = new Date()
  now.setMinutes(now.getMinutes() + 30)
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}T${pad(now.getHours())}:${pad(now.getMinutes())}`
}

function parseBatchCompanions(raw: string): Array<CompanionDraft> {
  const out: Array<CompanionDraft> = []
  for (const line of raw.split(/\r?\n/)) {
    const trimmed = line.trim()
    if (!trimmed) continue
    const parts = trimmed
      .split(/[,，\t|]+|\s{2,}/)
      .map((p) => p.trim())
      .filter(Boolean)
    if (parts.length === 1 && /\s/.test(parts[0])) {
      const ws = parts[0].split(/\s+/).filter(Boolean)
      out.push({
        name: ws[0] || '',
        phone: ws[1] || '',
        idNo: ws[2] || '',
      })
    } else {
      out.push({
        name: parts[0] || '',
        phone: parts[1] || '',
        idNo: parts[2] || '',
      })
    }
  }
  return out.filter((c) => c.name.length > 0)
}

export interface InviteDrawerProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  editingVisit: VisitRecord | null
  prefillFrequent?: FrequentVisitor | null
  currentUser: AuthUser | null
  settings: VisitorSettings | null
  hosts: Array<PublicHostItem>
  frequentVisitors: Array<FrequentVisitor>
  parkingSpots: Array<ParkingSpot>
  onSaved: (visit: VisitRecord, isNew: boolean) => void
}

export function InviteDrawer({
  open,
  onOpenChange,
  editingVisit,
  prefillFrequent,
  currentUser,
  settings,
  hosts,
  frequentVisitors,
  parkingSpots,
  onSaved,
}: InviteDrawerProps) {
  const { t } = useLocale()
  const displayEditing = useFrozenSnapshot(editingVisit, open)
  const isEditing = Boolean(displayEditing)

  const [visitorName, setVisitorName] = useState('')
  const [visitorPhone, setVisitorPhone] = useState('')
  const [visitorCompany, setVisitorCompany] = useState('')
  const [visitorIdNo, setVisitorIdNo] = useState('')
  const [purpose, setPurpose] = useState('')
  const [expectedAt, setExpectedAt] = useState(defaultExpectedAt)
  const [expectedEndAt, setExpectedEndAt] = useState('')
  const [companionCount, setCompanionCount] = useState(1)
  const [companions, setCompanions] = useState<Array<CompanionDraft>>([])
  const [showBatchPaste, setShowBatchPaste] = useState(false)
  const [batchText, setBatchText] = useState('')
  const [plateNumber, setPlateNumber] = useState('')
  const [parkingSpotId, setParkingSpotId] = useState('')
  const [belongings, setBelongings] = useState('')
  const [receptionLocation, setReceptionLocation] = useState('')
  const [hostUserid, setHostUserid] = useState(0)
  const [hostName, setHostName] = useState('')
  const [hostDept, setHostDept] = useState('')
  const [requireNda, setRequireNda] = useState(true)
  const [notes, setNotes] = useState('')
  const [saveAsFrequent, setSaveAsFrequent] = useState(false)
  const [selectedFrequentId, setSelectedFrequentId] = useState('')
  const [submitting, setSubmitting] = useState(false)
  const [errorMsg, setErrorMsg] = useState('')

  useEffect(() => {
    if (!open) return
    setErrorMsg('')
    setSelectedFrequentId('')
    setShowBatchPaste(false)
    setBatchText('')
    if (editingVisit) {
      setVisitorName(editingVisit.visitorName)
      setVisitorPhone(editingVisit.visitorPhone)
      setVisitorCompany(editingVisit.visitorCompany)
      setVisitorIdNo(editingVisit.visitorIdNo)
      setPurpose(editingVisit.purpose)
      setExpectedAt(editingVisit.expectedAt || defaultExpectedAt())
      setExpectedEndAt(editingVisit.expectedEndAt)
      setCompanionCount(editingVisit.companionCount || 1)
      setCompanions(
        (editingVisit.companions ?? []).map((c) => ({
          name: c.name,
          phone: c.phone,
          idNo: c.idNo || '',
        })),
      )
      setPlateNumber(editingVisit.plateNumber)
      setParkingSpotId(editingVisit.parkingSpotId || '')
      setBelongings(editingVisit.belongings)
      setReceptionLocation(
        editingVisit.receptionLocation || settings?.defaultLocation || '',
      )
      setHostUserid(editingVisit.hostUserid)
      setHostName(editingVisit.hostName)
      setHostDept(editingVisit.hostDept)
      setRequireNda(editingVisit.requireNda)
      setNotes(editingVisit.notes)
      setSaveAsFrequent(false)
      return
    }
    setVisitorName(prefillFrequent?.visitorName ?? '')
    setVisitorPhone(prefillFrequent?.visitorPhone ?? '')
    setVisitorCompany(prefillFrequent?.visitorCompany ?? '')
    setVisitorIdNo(prefillFrequent?.visitorIdNo ?? '')
    setPurpose(prefillFrequent?.defaultPurpose ?? '')
    setExpectedAt(defaultExpectedAt())
    setExpectedEndAt('')
    setCompanionCount(1)
    setCompanions([])
    setPlateNumber(prefillFrequent?.plateNumber ?? '')
    setParkingSpotId('')
    setBelongings('')
    setReceptionLocation(settings?.defaultLocation || 'A座一楼大堂前台')
    setHostUserid(currentUser?.userid ?? 0)
    setHostName(currentUser?.nickname ?? '')
    setHostDept('')
    setRequireNda(settings?.defaultRequireNda ?? true)
    setNotes(prefillFrequent?.notes ?? '')
    setSaveAsFrequent(false)
  }, [open, editingVisit, prefillFrequent, currentUser, settings])

  const updateCompanions = (next: Array<CompanionDraft>) => {
    setCompanions(next)
    setCompanionCount(Math.max(1, 1 + next.length))
  }

  const handleBatchImport = () => {
    const parsed = parseBatchCompanions(batchText)
    if (parsed.length === 0) return
    updateCompanions([...companions, ...parsed])
    setBatchText('')
    setShowBatchPaste(false)
  }

  const handleFrequentPick = (fvId: string) => {
    setSelectedFrequentId(fvId)
    const fv = frequentVisitors.find((f) => f.id === fvId)
    if (!fv) return
    setVisitorName(fv.visitorName)
    setVisitorPhone(fv.visitorPhone)
    setVisitorCompany(fv.visitorCompany)
    setVisitorIdNo(fv.visitorIdNo)
    setPlateNumber(fv.plateNumber)
    if (fv.defaultPurpose) setPurpose(fv.defaultPurpose)
    if (fv.notes) setNotes(fv.notes)
  }

  const parkingOptions = [
    { value: '', label: t('fieldParkingSpotNone') },
    ...parkingSpots
      .filter(
        (s) =>
          s.status === 'available' ||
          (editingVisit && s.currentVisitId === editingVisit.id),
      )
      .map((s) => ({
        value: s.id,
        label: `${s.code}${s.label ? ` · ${s.label}` : ''}`,
      })),
  ]

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    setErrorMsg('')
    if (!visitorName.trim() || !visitorPhone.trim() || !expectedAt.trim()) {
      setErrorMsg('请完整填写访客姓名、手机号与预计到访时间')
      return
    }
    const cleanedCompanions = companions
      .map((c) => ({
        name: c.name.trim(),
        phone: c.phone.trim(),
        idNo: c.idNo.trim(),
      }))
      .filter((c) => c.name !== '')
    const finalCount = Math.max(companionCount, 1 + cleanedCompanions.length)

    setSubmitting(true)
    try {
      if (editingVisit) {
        const res = await visitorsApi.updateVisit(editingVisit.id, {
          visitorName: visitorName.trim(),
          visitorPhone: visitorPhone.trim(),
          visitorCompany: visitorCompany.trim(),
          visitorIdNo: visitorIdNo.trim(),
          purpose: purpose.trim(),
          expectedAt: expectedAt.trim(),
          expectedEndAt: expectedEndAt.trim(),
          companionCount: finalCount,
          companions: cleanedCompanions,
          plateNumber: plateNumber.trim(),
          parkingSpotId,
          belongings: belongings.trim(),
          receptionLocation: receptionLocation.trim(),
          hostUserid,
          hostName: hostName.trim(),
          hostDept: hostDept.trim(),
          requireNda,
          notes: notes.trim(),
        })
        void showToast('success', t('toastInviteUpdated'))
        onSaved(res.visit, false)
        onOpenChange(false)
      } else {
        const res = await visitorsApi.createVisit({
          visitorName: visitorName.trim(),
          visitorPhone: visitorPhone.trim(),
          visitorCompany: visitorCompany.trim(),
          visitorIdNo: visitorIdNo.trim(),
          purpose: purpose.trim(),
          expectedAt: expectedAt.trim(),
          expectedEndAt: expectedEndAt.trim(),
          companionCount: finalCount,
          companions: cleanedCompanions,
          plateNumber: plateNumber.trim(),
          parkingSpotId: parkingSpotId || undefined,
          belongings: belongings.trim(),
          receptionLocation: receptionLocation.trim(),
          hostUserid,
          hostName: hostName.trim(),
          hostDept: hostDept.trim(),
          requireNda,
          notes: notes.trim(),
          saveAsFrequent,
        })
        void showToast('success', t('toastInviteCreated'))
        onSaved(res.visit, true)
        onOpenChange(false)
      }
    } catch (err) {
      const msg =
        err instanceof ApiError
          ? err.message
          : err instanceof Error
            ? err.message
            : '提交失败'
      setErrorMsg(msg)
      void showToast('error', msg)
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <Drawer
      open={open}
      onOpenChange={onOpenChange}
      title={isEditing ? t('inviteEditTitle') : t('inviteTitle')}
      description={t('inviteSubtitle')}
      sizeClassName="md:max-w-[580px]"
      footer={
        <>
          <button
            type="button"
            onClick={() => onOpenChange(false)}
            className="inline-flex h-10 md:h-8 pointer-coarse:h-10 items-center rounded-[10px] md:rounded-lg bg-[var(--fill-button)] px-4 text-xs font-medium text-[var(--text)] transition-colors hover:bg-[var(--fill-button-hover)]"
          >
            {t('cancel')}
          </button>
          <button
            type="submit"
            form="vs-invite-form"
            disabled={submitting}
            className="inline-flex h-10 md:h-8 pointer-coarse:h-10 items-center rounded-[10px] md:rounded-lg bg-[var(--brand)] px-4 text-xs font-medium text-white transition-colors vs-hover-primary disabled:opacity-50"
          >
            {submitting
              ? t('saving')
              : isEditing
                ? t('updateInviteSubmit')
                : t('createInviteSubmit')}
          </button>
        </>
      }
    >
      <form id="vs-invite-form" onSubmit={handleSubmit} className="space-y-4">
        {errorMsg ? (
          <div className="flex items-start gap-2.5 rounded-xl bg-[var(--danger-soft)] px-3.5 py-3 text-xs text-[var(--danger-text)]">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
            <span className="leading-relaxed">{errorMsg}</span>
          </div>
        ) : null}

        {!isEditing && frequentVisitors.length > 0 ? (
          <div className="space-y-1.5">
            <label className="text-xs font-medium text-[var(--text-2)]">
              {t('frequentFillLabel')}
            </label>
            <AppSelect
              value={selectedFrequentId}
              onValueChange={handleFrequentPick}
              placeholder={t('frequentFillPlaceholder')}
              options={frequentVisitors.map((f) => ({
                value: f.id,
                label: `${f.visitorName}${f.visitorCompany ? ` · ${f.visitorCompany}` : ''} (${f.visitorPhone})`,
              }))}
            />
          </div>
        ) : null}

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div className="space-y-1.5">
            <label className="text-xs font-medium text-[var(--text-2)]">
              {t('fieldVisitorName')}{' '}
              <span className="text-[var(--danger-text)]">*</span>
            </label>
            <div className="relative">
              <User className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--text-3)]" />
              <input
                type="text"
                required
                value={visitorName}
                onChange={(e) => setVisitorName(e.target.value)}
                placeholder="林致远"
                className="vs-input with-icon"
              />
            </div>
          </div>

          <div className="space-y-1.5">
            <label className="text-xs font-medium text-[var(--text-2)]">
              {t('fieldVisitorPhone')}{' '}
              <span className="text-[var(--danger-text)]">*</span>
            </label>
            <div className="relative">
              <Phone className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--text-3)]" />
              <input
                type="tel"
                required
                value={visitorPhone}
                onChange={(e) => setVisitorPhone(e.target.value)}
                placeholder="13800138000"
                className="vs-input with-icon"
              />
            </div>
          </div>
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div className="space-y-1.5">
            <label className="text-xs font-medium text-[var(--text-2)]">
              {t('fieldVisitorCompany')}
            </label>
            <div className="relative">
              <Building2 className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--text-3)]" />
              <input
                type="text"
                value={visitorCompany}
                onChange={(e) => setVisitorCompany(e.target.value)}
                placeholder="远景云数科技有限公司"
                className="vs-input with-icon"
              />
            </div>
          </div>

          <div className="space-y-1.5">
            <label className="text-xs font-medium text-[var(--text-2)]">
              {t('fieldHost')}
            </label>
            <OwnerPicker
              userid={hostUserid}
              name={hostName}
              hosts={hosts}
              onChange={(next) => {
                setHostUserid(next.userid)
                setHostName(next.name)
                if (next.dept !== undefined) setHostDept(next.dept)
              }}
            />
          </div>
        </div>

        <div className="space-y-1.5">
          <label className="text-xs font-medium text-[var(--text-2)]">
            {t('fieldPurpose')}
          </label>
          <input
            type="text"
            value={purpose}
            onChange={(e) => setPurpose(e.target.value)}
            placeholder="商务洽谈 / 技术方案评审 / 供应商交付"
            className="vs-input"
          />
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div className="min-w-0 space-y-1.5">
            <label className="text-xs font-medium text-[var(--text-2)]">
              {t('fieldExpectedAt')}{' '}
              <span className="text-[var(--danger-text)]">*</span>
            </label>
            <input
              type="datetime-local"
              required
              value={expectedAt}
              onChange={(e) => setExpectedAt(e.target.value)}
              className="vs-input"
            />
          </div>

          <div className="min-w-0 space-y-1.5">
            <label className="text-xs font-medium text-[var(--text-2)]">
              {t('fieldExpectedEndAt')}
            </label>
            <input
              type="datetime-local"
              value={expectedEndAt}
              onChange={(e) => setExpectedEndAt(e.target.value)}
              className="vs-input"
            />
          </div>
        </div>

        {/* 团体 / 随行人员明细（直接平铺在单一抽屉表面，用 block-2 轻分区） */}
        <div className="rounded-xl bg-[var(--block-2)] p-3.5 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="min-w-0">
              <div className="flex items-center gap-1.5 text-xs font-semibold text-[var(--text)]">
                <Users className="h-3.5 w-3.5 text-[var(--primary-text)]" />
                <span>
                  {t('companionsSectionTitle')}（共{' '}
                  {Math.max(companionCount, 1 + companions.length)}{' '}
                  {t('peopleUnit')}）
                </span>
              </div>
              <div className="mt-0.5 text-[11px] text-[var(--text-3)]">
                {t('companionsSectionDesc')}
              </div>
            </div>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => setShowBatchPaste((v) => !v)}
                className="inline-flex h-7 items-center gap-1 rounded-lg bg-[var(--block)] px-2.5 text-[11px] font-medium text-[var(--text-2)] hover:text-[var(--text)]"
              >
                <ClipboardPaste className="h-3 w-3 shrink-0" />
                <span>{t('companionBatchToggle')}</span>
              </button>
              <button
                type="button"
                onClick={() =>
                  updateCompanions([
                    ...companions,
                    { name: '', phone: '', idNo: '' },
                  ])
                }
                className="inline-flex h-7 items-center gap-1 rounded-lg bg-[var(--primary-soft)] px-2.5 text-[11px] font-medium text-[var(--primary-text)] hover:bg-[var(--primary-soft-hover)]"
              >
                <Plus className="h-3 w-3 shrink-0" />
                <span>{t('companionAddBtn')}</span>
              </button>
            </div>
          </div>

          {showBatchPaste ? (
            <div className="space-y-2 rounded-lg bg-[var(--block)] p-3">
              <div className="text-[11px] text-[var(--text-3)]">
                {t('companionBatchHint')}
              </div>
              <textarea
                value={batchText}
                onChange={(e) => setBatchText(e.target.value)}
                rows={3}
                placeholder={t('companionBatchPlaceholder')}
                className="vs-textarea font-mono text-xs"
              />
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setShowBatchPaste(false)}
                  className="inline-flex h-7 items-center rounded-lg bg-[var(--fill)] px-2.5 text-xs text-[var(--text-2)]"
                >
                  {t('cancel')}
                </button>
                <button
                  type="button"
                  onClick={handleBatchImport}
                  className="inline-flex h-7 items-center rounded-lg bg-[var(--brand)] px-3 text-xs font-medium text-white"
                >
                  {t('companionBatchImportBtn')}
                </button>
              </div>
            </div>
          ) : null}

          {companions.length > 0 ? (
            <div className="space-y-2">
              {companions.map((c, idx) => (
                <div
                  key={idx}
                  className="grid grid-cols-1 gap-2 sm:grid-cols-[1fr_1fr_96px_32px] items-center"
                >
                  <input
                    type="text"
                    value={c.name}
                    onChange={(e) =>
                      setCompanions((prev) =>
                        prev.map((item, i) =>
                          i === idx ? { ...item, name: e.target.value } : item,
                        ),
                      )
                    }
                    placeholder={t('companionNamePlaceholder')}
                    className="vs-input !bg-[var(--block)]"
                  />
                  <input
                    type="tel"
                    value={c.phone}
                    onChange={(e) =>
                      setCompanions((prev) =>
                        prev.map((item, i) =>
                          i === idx ? { ...item, phone: e.target.value } : item,
                        ),
                      )
                    }
                    placeholder={t('companionPhonePlaceholder')}
                    className="vs-input !bg-[var(--block)]"
                  />
                  <input
                    type="text"
                    value={c.idNo}
                    onChange={(e) =>
                      setCompanions((prev) =>
                        prev.map((item, i) =>
                          i === idx ? { ...item, idNo: e.target.value } : item,
                        ),
                      )
                    }
                    placeholder={t('companionIdPlaceholder')}
                    className="vs-input !bg-[var(--block)]"
                  />
                  <button
                    type="button"
                    onClick={() =>
                      updateCompanions(companions.filter((_, i) => i !== idx))
                    }
                    className="inline-flex h-8 w-8 items-center justify-center rounded-lg bg-[var(--danger-soft)] text-[var(--danger-text)]"
                    aria-label={t('delete')}
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              ))}
            </div>
          ) : null}
        </div>

        {/* 车牌号 + 临时车位分配 + 人数 */}
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          <div className="space-y-1.5">
            <label className="text-xs font-medium text-[var(--text-2)]">
              {t('fieldPlateNumber')}
            </label>
            <div className="relative">
              <Car className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--text-3)]" />
              <input
                type="text"
                value={plateNumber}
                onChange={(e) => setPlateNumber(e.target.value)}
                placeholder="沪A·D86219"
                className="vs-input with-icon"
              />
            </div>
          </div>

          <div className="space-y-1.5">
            <label className="flex items-center gap-1 text-xs font-medium text-[var(--text-2)]">
              <ParkingCircle className="h-3.5 w-3.5 text-[var(--primary-text)]" />
              <span>{t('fieldParkingSpot')}</span>
            </label>
            <AppSelect
              value={parkingSpotId}
              onValueChange={setParkingSpotId}
              options={parkingOptions}
            />
          </div>

          <div className="space-y-1.5">
            <label className="text-xs font-medium text-[var(--text-2)]">
              {t('fieldCompanionCount')}
            </label>
            <input
              type="number"
              min={Math.max(1, 1 + companions.length)}
              max={99}
              value={Math.max(companionCount, 1 + companions.length)}
              onChange={(e) =>
                setCompanionCount(
                  Math.max(1 + companions.length, Number(e.target.value) || 1),
                )
              }
              className="vs-input tabular-nums"
            />
          </div>
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          <div className="space-y-1.5">
            <label className="text-xs font-medium text-[var(--text-2)]">
              {t('fieldVisitorIdNo')}
            </label>
            <input
              type="text"
              value={visitorIdNo}
              onChange={(e) => setVisitorIdNo(e.target.value)}
              placeholder="选填"
              className="vs-input"
            />
          </div>

          <div className="space-y-1.5">
            <label className="text-xs font-medium text-[var(--text-2)]">
              {t('fieldLocation')}
            </label>
            <input
              type="text"
              value={receptionLocation}
              onChange={(e) => setReceptionLocation(e.target.value)}
              className="vs-input"
            />
          </div>

          <div className="space-y-1.5">
            <label className="text-xs font-medium text-[var(--text-2)]">
              {t('fieldBelongings')}
            </label>
            <div className="relative">
              <Package className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--text-3)]" />
              <input
                type="text"
                value={belongings}
                onChange={(e) => setBelongings(e.target.value)}
                placeholder="笔记本、样品等"
                className="vs-input with-icon"
              />
            </div>
          </div>
        </div>

        <div className="space-y-2.5 pt-1">
          <div className="flex items-center justify-between gap-3 rounded-xl bg-[var(--block-2)] px-3.5 py-2.5">
            <div className="min-w-0">
              <div className="text-xs font-medium text-[var(--text)]">
                {t('fieldRequireNda')}
              </div>
              <div className="text-[11px] text-[var(--text-3)]">
                {t('fieldRequireNdaDesc')}
              </div>
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={requireNda}
              onClick={() => setRequireNda((v) => !v)}
              className="vs-switch"
            />
          </div>

          {!isEditing ? (
            <div className="flex items-center justify-between gap-3 rounded-xl bg-[var(--block-2)] px-3.5 py-2.5">
              <div className="min-w-0">
                <div className="text-xs font-medium text-[var(--text)]">
                  {t('fieldSaveFrequent')}
                </div>
                <div className="text-[11px] text-[var(--text-3)]">
                  {t('fieldSaveFrequentDesc')}
                </div>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={saveAsFrequent}
                onClick={() => setSaveAsFrequent((v) => !v)}
                className="vs-switch"
              />
            </div>
          ) : null}
        </div>

        <div className="space-y-1.5">
          <label className="text-xs font-medium text-[var(--text-2)]">
            {t('fieldNotes')}
          </label>
          <textarea
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            rows={2}
            placeholder="接待安排、访客牌编号或特殊事项"
            className="vs-textarea"
          />
        </div>
      </form>
    </Drawer>
  )
}
