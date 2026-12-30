import { useEffect, useState } from 'react'
import { Info } from 'lucide-react'
import { Drawer } from '@/components/Drawer'
import { api } from '@/lib/api'
import { showToast } from '@/lib/dootask'
import { useI18n } from '@/lib/i18n'
import { useFrozenSnapshot } from '@/lib/use-animated-presence'
import type { DocumentItem } from '@/lib/types'

export interface RenewalDrawerProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  doc: DocumentItem | null
  onSaved: () => void
}

export function RenewalDrawer({
  open,
  onOpenChange,
  doc,
  onSaved,
}: RenewalDrawerProps) {
  const { t, locale } = useI18n()
  const displayDoc = useFrozenSnapshot(doc, open)

  const [certNo, setCertNo] = useState('')
  const [issuer, setIssuer] = useState('')
  const [issueDate, setIssueDate] = useState('')
  const [expiryDate, setExpiryDate] = useState('')
  const [isPermanent, setIsPermanent] = useState(false)
  const [cabinetCode, setCabinetCode] = useState('')
  const [folderNo, setFolderNo] = useState('')
  const [totalPages, setTotalPages] = useState('2')
  const [summary, setSummary] = useState('')
  const [submitting, setSubmitting] = useState(false)

  useEffect(() => {
    if (!open || !doc) return
    setCertNo(doc.cert_no)
    setIssuer(doc.issuer)
    setIssueDate(new Date().toISOString().slice(0, 10))
    const nextYear = new Date()
    nextYear.setFullYear(nextYear.getFullYear() + 3)
    setExpiryDate(nextYear.toISOString().slice(0, 10))
    setIsPermanent(doc.is_permanent)
    setCabinetCode(doc.cabinet_code)
    setFolderNo(doc.folder_no)
    setTotalPages(String(Math.max(1, doc.total_pages)))
    setSummary('')
  }, [open, doc])

  const handleSubmit = async () => {
    if (!displayDoc) return
    setSubmitting(true)
    try {
      await api.createRevision(displayDoc.id, {
        cert_no: certNo.trim(),
        issuer: issuer.trim(),
        issue_date: issueDate,
        expiry_date: isPermanent ? '' : expiryDate,
        is_permanent: isPermanent,
        cabinet_code: cabinetCode.trim(),
        folder_no: folderNo.trim(),
        total_pages: Math.max(1, Number(totalPages) || 1),
        summary: summary.trim(),
        renewal_task_id: displayDoc.renewal_task_id ?? 0,
      })
      void showToast(
        'success',
        locale === 'zh'
          ? '新版本已生效并替代旧版（历史借阅记录完整保留）'
          : 'New revision activated (prior physical loans preserved)',
      )
      onSaved()
      onOpenChange(false)
    } catch (err) {
      void showToast('error', (err as Error).message)
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <Drawer
      open={open}
      onOpenChange={onOpenChange}
      title={`${t('renewRevision')} · ${displayDoc?.doc_no ?? ''}`}
      description={displayDoc?.title}
      footer={
        <>
          <button
            type="button"
            onClick={() => onOpenChange(false)}
            className="inline-flex h-10 md:h-8 pointer-coarse:h-10 items-center justify-center rounded-[10px] md:rounded-lg bg-[var(--fill-button)] px-4 text-xs font-medium text-[var(--text)] hover:bg-[var(--fill-button-hover)]"
          >
            {t('cancel')}
          </button>
          <button
            type="button"
            disabled={submitting}
            onClick={handleSubmit}
            className="inline-flex h-10 md:h-8 pointer-coarse:h-10 items-center justify-center rounded-[10px] md:rounded-lg bg-[var(--brand)] px-4 text-xs font-medium text-white pl-hover-primary disabled:opacity-50"
          >
            {locale === 'zh' ? '登记并生效新版' : 'Activate New Revision'}
          </button>
        </>
      }
    >
      <div className="space-y-4">
        {displayDoc?.custody_status === 'checked_out' && (
          <div className="flex items-start gap-2 rounded-xl bg-[var(--info-soft)] p-3 text-xs text-[var(--info-text)]">
            <Info className="mt-0.5 h-4 w-4 shrink-0" />
            <span>
              {locale === 'zh'
                ? '提示：旧版纸质原件目前正在外借中。登记并生效新版本不会阻断，且旧版原件借阅单将保持在借直至归还验收。'
                : 'Note: The prior revision original is currently checked out. Activating this renewal revision succeeds independently without clearing the active loan on the old original.'}
            </span>
          </div>
        )}

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div>
            <label className="mb-1.5 block text-xs font-medium text-[var(--text-2)]">
              {locale === 'zh' ? '新证编号' : 'New Certificate No.'}
            </label>
            <input
              type="text"
              value={certNo}
              onChange={(e) => setCertNo(e.target.value)}
              className="pl-input"
            />
          </div>
          <div>
            <label className="mb-1.5 block text-xs font-medium text-[var(--text-2)]">
              {locale === 'zh' ? '颁发机关' : 'Issuing Authority'}
            </label>
            <input
              type="text"
              value={issuer}
              onChange={(e) => setIssuer(e.target.value)}
              className="pl-input"
            />
          </div>
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div className="min-w-0">
            <label className="mb-1.5 block text-xs font-medium text-[var(--text-2)]">
              {locale === 'zh' ? '新证签发日期' : 'Issue Date'}
            </label>
            <input
              type="date"
              value={issueDate}
              onChange={(e) => setIssueDate(e.target.value)}
              className="pl-input"
            />
          </div>
          <div className="min-w-0">
            <div className="mb-1.5 flex items-center justify-between">
              <label className="text-xs font-medium text-[var(--text-2)]">
                {locale === 'zh' ? '新有效期至' : 'New Expiry Date'}
              </label>
              <label className="inline-flex cursor-pointer items-center gap-1.5 text-xs text-[var(--text-2)]">
                <input
                  type="checkbox"
                  checked={isPermanent}
                  onChange={(e) => setIsPermanent(e.target.checked)}
                  className="accent-[var(--brand)]"
                />
                <span>{t('permanent')}</span>
              </label>
            </div>
            <input
              type="date"
              value={expiryDate}
              disabled={isPermanent}
              onChange={(e) => setExpiryDate(e.target.value)}
              className="pl-input disabled:opacity-50"
            />
          </div>
        </div>

        <div className="grid grid-cols-3 gap-3">
          <div>
            <label className="mb-1.5 block text-xs font-medium text-[var(--text-2)]">
              {locale === 'zh' ? '新原件柜位' : 'Cabinet'}
            </label>
            <input
              type="text"
              value={cabinetCode}
              onChange={(e) => setCabinetCode(e.target.value)}
              className="pl-input"
            />
          </div>
          <div>
            <label className="mb-1.5 block text-xs font-medium text-[var(--text-2)]">
              {locale === 'zh' ? '卷盒编号' : 'Folder'}
            </label>
            <input
              type="text"
              value={folderNo}
              onChange={(e) => setFolderNo(e.target.value)}
              className="pl-input"
            />
          </div>
          <div>
            <label className="mb-1.5 block text-xs font-medium text-[var(--text-2)]">
              {locale === 'zh' ? '页数' : 'Pages'}
            </label>
            <input
              type="number"
              min={1}
              max={200}
              value={totalPages}
              onChange={(e) => setTotalPages(e.target.value)}
              className="pl-input tabular-nums"
            />
          </div>
        </div>

        <div>
          <label className="mb-1.5 block text-xs font-medium text-[var(--text-2)]">
            {locale === 'zh' ? '换证说明' : 'Renewal Summary'}
          </label>
          <textarea
            value={summary}
            onChange={(e) => setSummary(e.target.value)}
            placeholder={
              locale === 'zh'
                ? '例如：2026 年度复审通过换发新版证书'
                : 'e.g. Renewed after annual audit'
            }
            rows={3}
            className="pl-textarea"
          />
        </div>
      </div>
    </Drawer>
  )
}
