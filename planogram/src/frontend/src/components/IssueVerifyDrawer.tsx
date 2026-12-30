import { useRef, useState } from 'react'
import {
  Camera,
  CheckCircle2,
  ClipboardPlus,
  ShieldAlert,
  XCircle,
} from 'lucide-react'
import { AuthImage } from '@/components/AuthImage'
import { Drawer } from '@/components/Drawer'
import { api, uploadEvidencePhoto } from '@/lib/api'
import { confirmAction, createIssueTaskSafe, showToast } from '@/lib/host'
import { useI18n } from '@/lib/i18n'
import { useFrozenSnapshot } from '@/lib/use-animated-presence'
import type { DisplayIssue } from '@/lib/types'

interface IssueVerifyDrawerProps {
  open: boolean
  issue: DisplayIssue | null
  currentUserId: number
  onClose: () => void
  onChanged: () => void
}

export default function IssueVerifyDrawer({
  open,
  issue,
  currentUserId,
  onClose,
  onChanged,
}: IssueVerifyDrawerProps) {
  const { t } = useI18n()
  const displayIssue = useFrozenSnapshot(issue, open)
  const [busy, setBusy] = useState(false)
  const [fixFileId, setFixFileId] = useState('')
  const [fixPreviewUrl, setFixPreviewUrl] = useState('')
  const [fixNote, setFixNote] = useState('')
  const [replenRef, setReplenRef] = useState('')
  const [verifyNote, setVerifyNote] = useState('')
  const fileRef = useRef<HTMLInputElement | null>(null)

  const handleUploadFixPhoto = async (
    e: React.ChangeEvent<HTMLInputElement>,
  ) => {
    const f = e.target.files?.[0]
    e.target.value = ''
    if (!f || !displayIssue) return
    setBusy(true)
    try {
      const up = await uploadEvidencePhoto({
        file: f,
        storeId: displayIssue.store_id,
        regionId: displayIssue.region_id,
        capturedAt: new Date(f.lastModified || Date.now()).toISOString(),
        capturedSource: 'device_clock',
      })
      setFixFileId(up.id)
      setFixPreviewUrl(up.download_url)
      void showToast('success', `整改照片已上传（${t('exifStripped')}）`)
    } catch (err) {
      void showToast('error', (err as Error).message)
    } finally {
      setBusy(false)
    }
  }

  const handleSubmitFix = async () => {
    if (!displayIssue) return
    if (!fixFileId) {
      void showToast('warning', '请先上传整改后的现场照片')
      return
    }
    setBusy(true)
    try {
      await api.submitFix(displayIssue.id, {
        evidence_file_id: fixFileId,
        note: fixNote.trim() || '已按陈列标准调整完毕',
        replenishment_ref: replenRef.trim(),
        expected_version: displayIssue.version,
      })
      setFixFileId('')
      setFixPreviewUrl('')
      setFixNote('')
      setReplenRef('')
      void showToast('success', '整改补图已提交，等待独立督导复验')
      onChanged()
      onClose()
    } catch (e) {
      void showToast('error', (e as Error).message)
    } finally {
      setBusy(false)
    }
  }

  const handleVerify = async (result: 'pass' | 'reject') => {
    if (!displayIssue) return
    const ok = await confirmAction({
      title: result === 'pass' ? t('verifyPass') : t('verifyReject'),
      content:
        result === 'pass'
          ? '确认复验通过？系统将更新“整改后合规率”，同时保留原巡店单的原始合规率不变。'
          : '确认驳回整改并要求门店继续补拍处理？',
      okType: result === 'pass' ? 'primary' : 'danger',
    })
    if (!ok) return
    setBusy(true)
    try {
      await api.verifyFix(displayIssue.id, {
        result,
        note:
          verifyNote.trim() ||
          (result === 'pass' ? '现场陈列与排面核验通过' : '排面仍不足，请重新调整'),
        expected_version: displayIssue.version,
      })
      setVerifyNote('')
      void showToast(
        'success',
        result === 'pass'
          ? '独立复验通过，整改后合规率已更新'
          : '已驳回，问题退回整改中',
      )
      onChanged()
      onClose()
    } catch (e) {
      void showToast('error', (e as Error).message)
    } finally {
      setBusy(false)
    }
  }

  const handleCreateHostTask = async () => {
    if (!displayIssue) return
    const res = await createIssueTaskSafe({
      storeName: displayIssue.store_name,
      slotKey: displayIssue.slot_key,
      itemName: displayIssue.item_name,
      reason: displayIssue.detail_note || displayIssue.reason,
      owner: displayIssue.owner_id > 0 ? [displayIssue.owner_id] : undefined,
    })
    if (res) {
      void showToast('success', `已关联工作台任务 #${res.taskId}`)
    } else {
      void showToast('info', '请在工作台宿主环境中发起任务关联')
    }
  }

  const isSelfSubmitter =
    displayIssue !== null &&
    displayIssue.fix_submitter_id > 0 &&
    displayIssue.fix_submitter_id === currentUserId

  return (
    <Drawer
      open={open}
      onClose={onClose}
      title={
        displayIssue
          ? `${displayIssue.store_name} · ${displayIssue.slot_key}`
          : t('tabRemediation')
      }
      subtitle={
        displayIssue
          ? `${displayIssue.fixture_code} · ${displayIssue.item_name} · ${displayIssue.status}`
          : undefined
      }
      widthClass="md:max-w-[700px]"
      footer={
        displayIssue ? (
          <div className="flex flex-wrap items-center justify-between gap-2">
            <button
              type="button"
              onClick={handleCreateHostTask}
              className="inline-flex h-10 md:h-8 items-center gap-1.5 rounded-lg bg-[var(--fill-button)] px-3 text-xs font-medium text-[var(--text)] pg-hover-fill"
            >
              <ClipboardPlus className="h-3.5 w-3.5" />
              <span>{t('createHostTask')}</span>
            </button>

            <div className="flex flex-wrap items-center gap-2">
              {displayIssue.status === 'open' || displayIssue.status === 'fixing' ? (
                <button
                  type="button"
                  disabled={busy}
                  onClick={handleSubmitFix}
                  className="inline-flex h-10 md:h-8 items-center gap-1.5 rounded-lg bg-[var(--brand)] px-3.5 text-xs font-medium text-white pg-hover-primary disabled:opacity-50"
                >
                  <CheckCircle2 className="h-3.5 w-3.5" />
                  <span>{t('submitFix')}</span>
                </button>
              ) : null}

              {displayIssue.status === 'pending_verify' &&
              displayIssue.allowed_actions.includes('verify_pass') ? (
                <>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => handleVerify('reject')}
                    className="inline-flex h-10 md:h-8 items-center gap-1.5 rounded-lg bg-[var(--danger-soft)] px-3 text-xs font-medium text-[var(--danger-text)]"
                  >
                    <XCircle className="h-3.5 w-3.5" />
                    <span>{t('verifyReject')}</span>
                  </button>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => handleVerify('pass')}
                    className="inline-flex h-10 md:h-8 items-center gap-1.5 rounded-lg bg-[var(--brand)] px-3.5 text-xs font-medium text-white pg-hover-primary"
                  >
                    <CheckCircle2 className="h-3.5 w-3.5" />
                    <span>{t('verifyPass')}</span>
                  </button>
                </>
              ) : null}
            </div>
          </div>
        ) : undefined
      }
    >
      {displayIssue ? (
        <div className="space-y-5">
          {/* Defect metadata */}
          <div className="grid grid-cols-2 gap-3 rounded-xl bg-[var(--block-2)] p-3.5 text-xs sm:grid-cols-4">
            <div>
              <div className="text-[var(--text-3)]">缺陷类型</div>
              <div className="mt-0.5 font-semibold text-[var(--text)]">
                {displayIssue.reason}
              </div>
            </div>
            <div>
              <div className="text-[var(--text-3)]">责任人</div>
              <div className="mt-0.5 font-semibold text-[var(--text)]">
                {displayIssue.owner_name || '—'}
              </div>
            </div>
            <div>
              <div className="text-[var(--text-3)]">整改提交人</div>
              <div className="mt-0.5 font-semibold text-[var(--text)]">
                {displayIssue.fix_submitter_name || '待提交'}
              </div>
            </div>
            <div>
              <div className="text-[var(--text-3)]">截止时间</div>
              <div className="mt-0.5 font-semibold tabular-nums text-[var(--text)]">
                {displayIssue.due_at.slice(0, 10)}
              </div>
            </div>
          </div>

          {displayIssue.detail_note ? (
            <div className="text-xs text-[var(--text-2)]">
              原缺陷说明：{displayIssue.detail_note}
            </div>
          ) : null}

          {/* Side-by-side comparison: Defect photo vs Fix photo */}
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="space-y-1.5 rounded-xl bg-[var(--block-2)] p-3">
              <div className="text-xs font-semibold text-[var(--text-2)]">
                {t('compareDefect')}
              </div>
              <AuthImage
                src={displayIssue.original_photo_url}
                alt="defect"
                className="h-44 w-full rounded-lg object-cover"
              />
            </div>
            <div className="space-y-1.5 rounded-xl bg-[var(--block-2)] p-3">
              <div className="text-xs font-semibold text-[var(--text-2)]">
                {t('compareFix')}
              </div>
              <AuthImage
                src={fixPreviewUrl || displayIssue.fix_download_url}
                alt="fix"
                className="h-44 w-full rounded-lg object-cover"
              />
              {displayIssue.fix_note ? (
                <div className="text-[11px] text-[var(--text-2)]">
                  整改说明：{displayIssue.fix_note}
                </div>
              ) : null}
            </div>
          </div>

          {/* Fix upload form for open/fixing issues */}
          {displayIssue.status === 'open' || displayIssue.status === 'fixing' ? (
            <div className="space-y-3 border-t border-[var(--separator)] pt-4">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold text-[var(--text)]">
                  上传整改现场图
                </span>
                <input
                  ref={fileRef}
                  type="file"
                  accept="image/*"
                  className="hidden"
                  onChange={handleUploadFixPhoto}
                />
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => fileRef.current?.click()}
                  className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-[var(--fill-button)] px-3 text-xs font-medium text-[var(--text)] pg-hover-fill"
                >
                  <Camera className="h-3.5 w-3.5" />
                  <span>{t('fixPhoto')}</span>
                </button>
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-[var(--text-2)]">
                  整改说明
                </label>
                <textarea
                  className="pg-textarea"
                  rows={2}
                  value={fixNote}
                  onChange={(e) => setFixNote(e.target.value)}
                  placeholder="说明排面复位或补货上架情况"
                />
              </div>
              {displayIssue.reason === 'out_of_stock' ? (
                <div>
                  <label className="mb-1 block text-xs font-medium text-[var(--text-2)]">
                    {t('replenishmentRef')}
                  </label>
                  <input
                    className="pg-input"
                    value={replenRef}
                    onChange={(e) => setReplenRef(e.target.value)}
                    placeholder="如 REPL-20270311-01"
                  />
                </div>
              ) : null}
            </div>
          ) : null}

          {/* Independent verification section */}
          {displayIssue.status === 'pending_verify' ? (
            <div className="space-y-3 border-t border-[var(--separator)] pt-4">
              {isSelfSubmitter ? (
                <div className="flex items-center gap-2 rounded-xl bg-[var(--warning-soft)] p-3 text-xs text-[var(--warning-text)]">
                  <ShieldAlert className="h-4 w-4 shrink-0" />
                  <span>{t('selfVerifyBlocked')}</span>
                </div>
              ) : (
                <div>
                  <label className="mb-1 block text-xs font-medium text-[var(--text-2)]">
                    督导独立复验意见（不会覆盖原巡店原始合规率）
                  </label>
                  <textarea
                    className="pg-textarea"
                    rows={2}
                    value={verifyNote}
                    onChange={(e) => setVerifyNote(e.target.value)}
                    placeholder="核对标准图与整改图排面一致…"
                  />
                </div>
              )}
            </div>
          ) : null}

          {/* Verification history */}
          {displayIssue.verifications && displayIssue.verifications.length > 0 ? (
            <div className="space-y-2 border-t border-[var(--separator)] pt-4">
              <div className="text-xs font-semibold text-[var(--text-2)]">
                复验历史
              </div>
              {displayIssue.verifications.map((ver) => (
                <div
                  key={ver.id}
                  className="flex items-center justify-between rounded-xl bg-[var(--block-2)] px-3 py-2 text-xs"
                >
                  <div>
                    <span className="font-semibold text-[var(--text)]">
                      {ver.verifier_name}
                    </span>
                    <span className="ml-2 text-[var(--text-2)]">{ver.note}</span>
                  </div>
                  <span
                    className={`rounded-full px-2 py-0.5 text-[11px] font-medium ${
                      ver.result === 'pass'
                        ? 'bg-[var(--primary-soft)] text-[var(--primary-text)]'
                        : 'bg-[var(--danger-soft)] text-[var(--danger-text)]'
                    }`}
                  >
                    {ver.result === 'pass' ? '复验通过' : '驳回续改'}
                  </span>
                </div>
              ))}
            </div>
          ) : null}
        </div>
      ) : null}
    </Drawer>
  )
}
