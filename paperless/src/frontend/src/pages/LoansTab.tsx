import { useEffect, useState } from 'react'
import {
  AlertTriangle,
  Archive,
  CheckCircle2,
  KeyRound,
  Package,
  Printer,
  RotateCw,
  Search,
  Trash2,
} from 'lucide-react'
import { CustodyBadge } from '@/components/Badges'
import { api } from '@/lib/api'
import { confirmAction, promptDialog, showToast } from '@/lib/dootask'
import { useI18n } from '@/lib/i18n'
import type {
  AccessGrant,
  CustodyRecord,
  LoanRecord,
} from '@/lib/types'

export interface LoansTabProps {
  onOpenLoanDrawer: (mode: 'physical' | 'electronic', docId?: string) => void
  onOpenDetail: (docId: string) => void
  onPrintLoan: (loan: LoanRecord) => void
  onPrintCabinet: (custody: CustodyRecord) => void
  refreshNonce: number
  onChanged: () => void
}

export function LoansTab({
  onOpenLoanDrawer,
  onOpenDetail,
  onPrintLoan,
  onPrintCabinet,
  refreshNonce,
  onChanged,
}: LoansTabProps) {
  const { t, locale } = useI18n()
  const [subTab, setSubTab] = useState<'physical' | 'electronic' | 'cabinet'>(
    'physical',
  )
  const [searchQ, setSearchQ] = useState('')
  const [custody, setCustody] = useState<CustodyRecord[]>([])
  const [loans, setLoans] = useState<LoanRecord[]>([])
  const [grants, setGrants] = useState<AccessGrant[]>([])
  const [loading, setLoading] = useState(false)

  useEffect(() => {
    setLoading(true)
    Promise.all([
      api.getCustody(searchQ.trim() || undefined),
      api.listAccessGrants(),
    ])
      .then(([custRes, grantRes]) => {
        setCustody(custRes.custody ?? [])
        setLoans(custRes.loans ?? [])
        setGrants(grantRes.grants ?? [])
      })
      .catch((err) => void showToast('error', (err as Error).message))
      .finally(() => setLoading(false))
  }, [searchQ, refreshNonce])

  const handleRenew = async (l: LoanRecord) => {
    try {
      await api.renewLoan(l.id, 7, 'renewed +7 days')
      void showToast(
        'success',
        locale === 'zh' ? '已续借 7 天' : 'Loan renewed +7 days',
      )
      onChanged()
    } catch (err) {
      void showToast('error', (err as Error).message)
    }
  }

  const handleReturn = async (
    l: LoanRecord,
    stage: 'pending_inspect' | 'returned',
  ) => {
    const ok = await confirmAction({
      title:
        stage === 'returned'
          ? t('loanReturnComplete')
          : t('loanReturnInspect'),
      content:
        stage === 'returned'
          ? locale === 'zh'
            ? `确认 ${l.loan_no}（${l.doc_title}）纸质原件查验完好并归柜？`
            : `Confirm ${l.loan_no} original passed inspection and returned to cabinet?`
          : locale === 'zh'
            ? `标记 ${l.loan_no} 已交回，进入待查验状态？`
            : `Mark ${l.loan_no} as pending return inspection?`,
    })
    if (!ok) return
    try {
      await api.returnLoan(
        l.id,
        stage,
        stage === 'returned' ? '原件完好验收归柜' : '已交回待查验',
      )
      void showToast(
        'success',
        stage === 'returned'
          ? locale === 'zh'
            ? '原件已验收归柜'
            : 'Returned to cabinet'
          : locale === 'zh'
            ? '已转入归还待验'
            : 'Marked pending inspection',
      )
      onChanged()
    } catch (err) {
      void showToast('error', (err as Error).message)
    }
  }

  const handleLoss = async (l: LoanRecord) => {
    const disposition = await promptDialog({
      title:
        locale === 'zh'
          ? '登记原件遗失处置'
          : 'Loss Disposition & Re-issuance Plan',
      placeholder:
        locale === 'zh'
          ? '请填写原件遗失处置与登报补办说明'
          : 'Enter loss disposition and re-issuance plan',
      okType: 'danger',
      multiline: true,
    })
    if (!disposition?.trim()) return
    const ok = await confirmAction({
      title: t('loanLoss'),
      content:
        locale === 'zh'
          ? `确认将 ${l.loan_no} 标记为纸质原件遗失？`
          : `Mark ${l.loan_no} physical original as lost?`,
      okType: 'danger',
    })
    if (!ok) return
    try {
      await api.reportLoanLoss(l.id, disposition.trim())
      void showToast(
        'warning',
        locale === 'zh' ? '已登记原件遗失处置' : 'Loss disposition recorded',
      )
      onChanged()
    } catch (err) {
      void showToast('error', (err as Error).message)
    }
  }

  const handleRevokeGrant = async (g: AccessGrant) => {
    const ok = await confirmAction({
      title: t('revoke'),
      content:
        locale === 'zh'
          ? `确认立即撤销 ${g.grantee_name} 对 ${g.doc_no} 的电子阅览/下载权限？撤销后已生成的资质包下载也将即时阻断。`
          : `Revoke ${g.grantee_name}'s electronic access to ${g.doc_no}? Live bundle downloads will also fail immediately.`,
      okType: 'danger',
    })
    if (!ok) return
    try {
      await api.revokeAccessGrant(g.id, 'revoked by archivist')
      void showToast(
        'success',
        locale === 'zh' ? '电子权限已即时撤销' : 'Electronic grant revoked',
      )
      onChanged()
    } catch (err) {
      void showToast('error', (err as Error).message)
    }
  }

  return (
    <div className="space-y-4">
      {/* Top Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-2.5">
        <div className="inline-flex rounded-[12px] bg-[var(--fill)] p-0.5">
          {(
            [
              { key: 'physical', label: `${t('subTabPhysical')} (${loans.length})` },
              {
                key: 'electronic',
                label: `${t('subTabElectronic')} (${grants.length})`,
              },
              {
                key: 'cabinet',
                label: `${t('subTabCabinet')} (${custody.length})`,
              },
            ] as const
          ).map((item) => {
            const active = subTab === item.key
            return (
              <button
                key={item.key}
                type="button"
                onClick={() => setSubTab(item.key)}
                className={`h-[28px] whitespace-nowrap rounded-[10px] px-3 text-xs font-medium transition-colors ${
                  active
                    ? 'bg-[var(--segment)] text-[var(--text)]'
                    : 'text-[var(--text-2)] hover:text-[var(--text)]'
                }`}
                style={
                  active ? { boxShadow: 'var(--segment-shadow)' } : undefined
                }
              >
                {item.label}
              </button>
            )
          })}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="relative w-full sm:w-56">
            <Search className="pointer-events-none absolute top-1/2 left-3 h-3.5 w-3.5 -translate-y-1/2 text-[var(--text-3)]" />
            <input
              type="text"
              value={searchQ}
              onChange={(e) => setSearchQ(e.target.value)}
              placeholder={
                locale === 'zh'
                  ? '扫码/输柜位条码或单号'
                  : 'Scan barcode / cabinet / loan no'
              }
              className="pl-input with-icon bg-[var(--block)]"
            />
          </div>
          <button
            type="button"
            onClick={() => onOpenLoanDrawer('physical')}
            className="inline-flex h-10 md:h-8 pointer-coarse:h-10 items-center gap-1.5 rounded-[10px] md:rounded-lg bg-[var(--brand)] px-3 text-xs font-medium text-white pl-hover-primary whitespace-nowrap"
          >
            <Package className="h-3.5 w-3.5" />
            <span>{t('loanCheckout')}</span>
          </button>
          <button
            type="button"
            onClick={() => onOpenLoanDrawer('electronic')}
            className="inline-flex h-10 md:h-8 pointer-coarse:h-10 items-center gap-1.5 rounded-[10px] md:rounded-lg bg-[var(--block)] px-3 text-xs font-medium text-[var(--text)] pl-hover-block whitespace-nowrap"
          >
            <KeyRound className="h-3.5 w-3.5" />
            <span>{t('grantElectronic')}</span>
          </button>
        </div>
      </div>

      {loading && loans.length === 0 && grants.length === 0 ? (
        <div className="py-12 text-center text-xs text-[var(--text-3)]">
          {t('loading')}
        </div>
      ) : subTab === 'physical' ? (
        loans.length === 0 ? (
          <div className="rounded-2xl bg-[var(--block)] py-14 text-center text-xs text-[var(--text-3)]">
            {t('empty')}
          </div>
        ) : (
          <div className="divide-y divide-[var(--separator)] overflow-hidden rounded-2xl bg-[var(--block)]">
            {loans.map((l) => {
              const isOpen =
                l.status === 'active' ||
                l.status === 'overdue' ||
                l.status === 'pending_inspect'
              return (
                <div
                  key={l.id}
                  className="flex flex-col gap-3 p-4 pl-hover-block md:flex-row md:items-center md:justify-between"
                >
                  <div className="min-w-0 flex-1 space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-mono text-xs font-semibold text-[var(--text)]">
                        {l.loan_no}
                      </span>
                      <span className="font-mono text-[11px] text-[var(--text-3)]">
                        {l.physical_barcode} · v{l.rev_no}
                      </span>
                      <span
                        className={`rounded-full px-2 py-0.5 text-[11px] font-medium ${
                          l.status === 'overdue' || l.status === 'lost'
                            ? 'bg-[var(--danger-soft)] text-[var(--danger-text)]'
                            : l.status === 'active'
                              ? 'bg-[var(--warning-soft)] text-[var(--warning-text)]'
                              : l.status === 'pending_inspect'
                                ? 'bg-[var(--info-soft)] text-[var(--info-text)]'
                                : 'bg-[var(--primary-soft)] text-[var(--primary-text)]'
                        }`}
                      >
                        {l.status}
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={() => onOpenDetail(l.document_id)}
                      className="text-left text-sm font-semibold text-[var(--text)] hover:text-[var(--primary-text)]"
                    >
                      {l.doc_no} · {l.doc_title}
                    </button>
                    <div className="flex flex-wrap gap-x-3 gap-y-1 text-xs text-[var(--text-2)]">
                      <span>
                        {locale === 'zh' ? '借阅人' : 'Borrower'}:{' '}
                        {l.borrower_name}
                      </span>
                      <span>
                        {locale === 'zh' ? '用途' : 'Purpose'}: {l.purpose}
                      </span>
                      <span className="tabular-nums">
                        {l.checkout_at.slice(0, 10)} → {l.due_at.slice(0, 10)}
                      </span>
                    </div>
                  </div>

                  <div className="flex shrink-0 flex-wrap items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => onPrintLoan(l)}
                      className="inline-flex h-8 items-center gap-1 rounded-lg bg-[var(--fill-button)] px-2.5 text-xs font-medium text-[var(--text)] hover:bg-[var(--fill-button-hover)]"
                    >
                      <Printer className="h-3.5 w-3.5" />
                      <span>{t('printLoanSlip')}</span>
                    </button>
                    {isOpen && (
                      <>
                        {l.status !== 'pending_inspect' && (
                          <button
                            type="button"
                            onClick={() => void handleRenew(l)}
                            className="inline-flex h-8 items-center gap-1 rounded-lg bg-[var(--fill-button)] px-2.5 text-xs font-medium text-[var(--text)] hover:bg-[var(--fill-button-hover)]"
                          >
                            <RotateCw className="h-3.5 w-3.5" />
                            <span>{t('loanRenew')}</span>
                          </button>
                        )}
                        {l.status !== 'pending_inspect' && (
                          <button
                            type="button"
                            onClick={() =>
                              void handleReturn(l, 'pending_inspect')
                            }
                            className="inline-flex h-8 items-center gap-1 rounded-lg bg-[var(--info-soft)] px-2.5 text-xs font-medium text-[var(--info-text)]"
                          >
                            <span>{t('loanReturnInspect')}</span>
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => void handleReturn(l, 'returned')}
                          className="inline-flex h-8 items-center gap-1 rounded-lg bg-[var(--brand)] px-2.5 text-xs font-medium text-white pl-hover-primary"
                        >
                          <CheckCircle2 className="h-3.5 w-3.5" />
                          <span>{t('loanReturnComplete')}</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => void handleLoss(l)}
                          className="inline-flex h-8 items-center gap-1 rounded-lg bg-[var(--danger-soft)] px-2.5 text-xs font-medium text-[var(--danger-text)]"
                        >
                          <AlertTriangle className="h-3.5 w-3.5" />
                          <span>{t('loanLoss')}</span>
                        </button>
                      </>
                    )}
                  </div>
                </div>
              )
            })}
          </div>
        )
      ) : subTab === 'electronic' ? (
        grants.length === 0 ? (
          <div className="rounded-2xl bg-[var(--block)] py-14 text-center text-xs text-[var(--text-3)]">
            {t('empty')}
          </div>
        ) : (
          <div className="divide-y divide-[var(--separator)] overflow-hidden rounded-2xl bg-[var(--block)]">
            {grants.map((g) => (
              <div
                key={g.id}
                className="flex flex-col gap-3 p-4 pl-hover-block md:flex-row md:items-center md:justify-between"
              >
                <div className="min-w-0 flex-1 space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-semibold text-sm text-[var(--text)]">
                      {g.grantee_name}
                    </span>
                    <span
                      className={`rounded-full px-2 py-0.5 text-[11px] font-medium ${
                        g.is_active
                          ? 'bg-[var(--primary-soft)] text-[var(--primary-text)]'
                          : 'bg-[var(--fill)] text-[var(--text-3)]'
                      }`}
                    >
                      {g.is_active ? t('grantActive') : t('grantRevoked')}
                    </span>
                    <span className="rounded-full bg-[var(--info-soft)] px-2 py-0.5 text-[11px] font-medium text-[var(--info-text)]">
                      {g.allow_download ? t('downloadAllowed') : t('viewOnly')}
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() => onOpenDetail(g.document_id)}
                    className="text-left text-xs font-medium text-[var(--text-2)] hover:text-[var(--primary-text)]"
                  >
                    {g.doc_no} · {g.doc_title}
                  </button>
                  <div className="flex flex-wrap gap-x-3 gap-y-1 text-xs text-[var(--text-3)]">
                    <span>{g.purpose}</span>
                    <span>
                      {locale === 'zh' ? '水印' : 'Watermark'}:{' '}
                      {g.watermark_text}
                    </span>
                    <span className="tabular-nums">
                      {locale === 'zh' ? '到期' : 'Expires'}:{' '}
                      {g.expires_at.slice(0, 16).replace('T', ' ')}
                    </span>
                  </div>
                </div>
                {g.is_active && (
                  <button
                    type="button"
                    onClick={() => void handleRevokeGrant(g)}
                    className="inline-flex h-8 shrink-0 items-center gap-1 rounded-lg bg-[var(--danger-soft)] px-3 text-xs font-medium text-[var(--danger-text)]"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                    <span>{t('revoke')}</span>
                  </button>
                )}
              </div>
            ))}
          </div>
        )
      ) : (
        <div className="grid grid-cols-1 gap-3 md:grid-cols-2 lg:grid-cols-3">
          {custody.map((c) => (
            <div
              key={c.id}
              className="pl-card-hover flex flex-col justify-between gap-3 rounded-2xl bg-[var(--block)] p-4"
            >
              <div className="space-y-1.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-mono text-xs font-semibold text-[var(--text)]">
                    {c.cabinet_code || '—'} / {c.folder_no || '—'}
                  </span>
                  <CustodyBadge status={c.status} />
                </div>
                <div className="font-mono text-[11px] text-[var(--text-3)]">
                  {c.physical_barcode} · v{c.rev_no}
                </div>
                <button
                  type="button"
                  onClick={() => onOpenDetail(c.document_id)}
                  className="line-clamp-2 text-left text-sm font-medium text-[var(--text)] hover:text-[var(--primary-text)]"
                >
                  {c.doc_no} · {c.doc_title}
                </button>
                {c.current_borrower_name && (
                  <div className="text-xs text-[var(--warning-text)]">
                    {locale === 'zh' ? '当前借阅' : 'Holder'}:{' '}
                    {c.current_borrower_name} (
                    {c.current_due_at?.slice(0, 10)})
                  </div>
                )}
              </div>
              <div className="flex items-center gap-2 border-t border-[var(--separator)] pt-2.5">
                <button
                  type="button"
                  onClick={() => onPrintCabinet(c)}
                  className="inline-flex h-8 flex-1 items-center justify-center gap-1 rounded-lg bg-[var(--fill-button)] px-2.5 text-xs font-medium text-[var(--text)] hover:bg-[var(--fill-button-hover)]"
                >
                  <Archive className="h-3.5 w-3.5" />
                  <span>{t('printCabinetLabel')}</span>
                </button>
                {c.status === 'in_cabinet' && (
                  <button
                    type="button"
                    onClick={() => onOpenLoanDrawer('physical', c.document_id)}
                    className="inline-flex h-8 items-center justify-center rounded-lg bg-[var(--brand)] px-3 text-xs font-medium text-white pl-hover-primary"
                  >
                    {t('loanCheckout')}
                  </button>
                )}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  )
}
