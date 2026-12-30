import { Printer } from 'lucide-react'
import { Modal } from '@/components/Modal'
import { QRCodeCanvas } from '@/components/QRCodeCanvas'
import { useI18n } from '@/lib/i18n'
import type { CustodyRecord, DocumentItem, LoanRecord } from '@/lib/types'

export type PrintPayload =
  | { kind: 'expiry'; docs: DocumentItem[] }
  | { kind: 'loan'; loan: LoanRecord }
  | { kind: 'cabinet'; custody: CustodyRecord }
  | null

export function PrintModal({
  payload,
  onClose,
}: {
  payload: PrintPayload
  onClose: () => void
}) {
  const { t, locale } = useI18n()
  const open = payload !== null

  const title =
    payload?.kind === 'loan'
      ? t('printLoanSlip')
      : payload?.kind === 'cabinet'
        ? t('printCabinetLabel')
        : t('printExpiryList')

  return (
    <Modal
      open={open}
      onOpenChange={(v) => !v && onClose()}
      title={title}
      maxWidthClassName="max-w-2xl"
      footer={
        <>
          <button
            type="button"
            onClick={onClose}
            className="inline-flex h-10 md:h-8 pointer-coarse:h-10 items-center rounded-[10px] md:rounded-lg bg-[var(--fill-button)] px-4 text-xs font-medium text-[var(--text)]"
          >
            {t('close')}
          </button>
          <button
            type="button"
            onClick={() => window.print()}
            className="inline-flex h-10 md:h-8 pointer-coarse:h-10 items-center gap-1.5 rounded-[10px] md:rounded-lg bg-[var(--brand)] px-4 text-xs font-medium text-white pl-hover-primary"
          >
            <Printer className="h-3.5 w-3.5" />
            <span>{t('printBtn')}</span>
          </button>
        </>
      }
    >
      <div className="pl-print-area space-y-4 rounded-xl bg-white p-5 text-[#1f2329]">
        {payload?.kind === 'expiry' && (
          <>
            <div className="flex items-center justify-between border-b border-black/10 pb-3">
              <div>
                <h2 className="text-base font-bold">
                  {locale === 'zh'
                    ? '票证归档 · 到期续证清单'
                    : 'Document Vault · Certificate Expiry Schedule'}
                </h2>
                <p className="text-xs text-black/60">
                  {new Date().toISOString().slice(0, 10)} · {payload.docs.length}{' '}
                  {locale === 'zh' ? '份' : 'items'}
                </p>
              </div>
            </div>
            <table className="w-full border-collapse text-left text-xs">
              <thead>
                <tr className="border-b border-black/15">
                  <th className="py-2 pr-2">档案号</th>
                  <th className="py-2 pr-2">票证名称</th>
                  <th className="py-2 pr-2">证照编号</th>
                  <th className="py-2 pr-2">责任人</th>
                  <th className="py-2 pr-2">到期日期</th>
                  <th className="py-2">柜位</th>
                </tr>
              </thead>
              <tbody>
                {payload.docs.map((d) => (
                  <tr key={d.id} className="border-b border-black/5">
                    <td className="py-2 pr-2 font-mono">{d.doc_no}</td>
                    <td className="py-2 pr-2 font-medium">{d.title}</td>
                    <td className="py-2 pr-2 font-mono">{d.cert_no || '—'}</td>
                    <td className="py-2 pr-2">{d.owner_name}</td>
                    <td className="py-2 pr-2 font-mono">
                      {d.is_permanent ? t('permanent') : d.expiry_date || '—'}
                    </td>
                    <td className="py-2">
                      {d.cabinet_code} {d.folder_no}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </>
        )}

        {payload?.kind === 'loan' && (
          <div className="space-y-4">
            <div className="flex items-center justify-between border-b border-black/15 pb-3">
              <div>
                <h2 className="text-base font-bold">
                  {locale === 'zh' ? '纸质原件借阅签领单' : 'Physical Original Loan Slip'}
                </h2>
                <p className="font-mono text-xs text-black/60">
                  {payload.loan.loan_no} · {payload.loan.physical_barcode}
                </p>
              </div>
              <QRCodeCanvas
                value={`${window.location.origin}/apps/paperless/?doc=${payload.loan.document_id}`}
                size={76}
              />
            </div>
            <div className="grid grid-cols-2 gap-3 text-xs">
              <div>
                <span className="text-black/55">档案号：</span>
                <span className="font-mono font-medium">{payload.loan.doc_no}</span>
              </div>
              <div>
                <span className="text-black/55">柜位卷号：</span>
                <span>
                  {payload.loan.cabinet_code} / {payload.loan.folder_no}
                </span>
              </div>
              <div className="col-span-2">
                <span className="text-black/55">票证名称：</span>
                <span className="font-medium">{payload.loan.doc_title}</span>
              </div>
              <div>
                <span className="text-black/55">借阅人：</span>
                <span>{payload.loan.borrower_name}</span>
              </div>
              <div>
                <span className="text-black/55">经办核准：</span>
                <span>{payload.loan.approver_name}</span>
              </div>
              <div>
                <span className="text-black/55">出柜日期：</span>
                <span className="font-mono">
                  {payload.loan.checkout_at.slice(0, 10)}
                </span>
              </div>
              <div>
                <span className="text-black/55">应还日期：</span>
                <span className="font-mono font-semibold">
                  {payload.loan.due_at.slice(0, 10)}
                </span>
              </div>
              <div className="col-span-2">
                <span className="text-black/55">用途：</span>
                <span>{payload.loan.purpose}</span>
              </div>
            </div>
            <div className="grid grid-cols-2 gap-8 border-t border-black/15 pt-8 text-xs text-black/60">
              <div>借阅人签字：____________________</div>
              <div>档案员核验签字：____________________</div>
            </div>
          </div>
        )}

        {payload?.kind === 'cabinet' && (
          <div className="mx-auto flex max-w-sm items-center gap-4 rounded-xl border border-black/20 p-4">
            <QRCodeCanvas
              value={`${window.location.origin}/apps/paperless/?doc=${payload.custody.document_id}`}
              size={104}
            />
            <div className="min-w-0 flex-1 space-y-1 text-xs">
              <div className="font-mono text-sm font-bold">
                {payload.custody.cabinet_code || 'CAB'} ·{' '}
                {payload.custody.folder_no || 'F-000'}
              </div>
              <div className="font-mono text-[11px] text-black/60">
                {payload.custody.physical_barcode}
              </div>
              <div className="line-clamp-2 font-medium">
                {payload.custody.doc_no} {payload.custody.doc_title}
              </div>
              <div className="text-[10px] text-black/50">
                {locale === 'zh'
                  ? '扫码登录定位档案原件（非免鉴权提取码）'
                  : 'Scan & sign in to locate original'}
              </div>
            </div>
          </div>
        )}
      </div>
    </Modal>
  )
}
