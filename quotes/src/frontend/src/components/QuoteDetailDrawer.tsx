import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import {
  ArrowLeft,
  Ban,
  CheckSquare,
  Clock,
  CopyPlus,
  Edit3,
  Eye,
  History,
  Lock,
  MessageSquareWarning,
  Printer,
  Share2,
  ShieldCheck,
  Trash2,
  TrendingUp,
  X,
} from 'lucide-react'
import {
  DocTypeBadge,
  MarginBadge,
  QuoteStatusBadge,
  UserChip,
  VersionPill,
} from '@/components/QuoteBadges'
import {
  deleteQuoteApi,
  fetchQuoteDetail,
  reviseQuoteApi,
  voidQuoteApi,
} from '@/lib/api'
import { useBackLayer } from '@/lib/back-intercept'
import { formatDateTime, formatMoney } from '@/lib/domain'
import {
  confirmAction,
  openDooTaskAddTask,
  showToast,
} from '@/lib/dootask'
import { holdDrawerCapsule } from '@/lib/host-layout'
import { useLocale } from '@/lib/i18n'
import type { Quote } from '@/lib/types'
import { useAnimatedPresence } from '@/lib/use-animated-presence'

interface QuoteDetailDrawerProps {
  quoteId: string | null
  initialQuote: Quote | null
  onClose: () => void
  onSelectVersion: (id: string) => void
  onEdit: (quote: Quote) => void
  onShare: (quote: Quote) => void
  onPrint: (quote: Quote) => void
  onMutated: (nextSelectId?: string | null) => void
}

export function QuoteDetailDrawer({
  quoteId,
  initialQuote,
  onClose,
  onSelectVersion,
  onEdit,
  onShare,
  onPrint,
  onMutated,
}: QuoteDetailDrawerProps) {
  const { t } = useLocale()
  const open = Boolean(quoteId)
  const { rendered, state } = useAnimatedPresence(open, 200)
  const [detail, setDetail] = useState<Quote | null>(initialQuote)
  const [busy, setBusy] = useState(false)

  const currentDetail =
    detail && detail.id === quoteId ? detail : initialQuote
  const frozenRef = useRef<Quote | null>(currentDetail)
  if (open && currentDetail) frozenRef.current = currentDetail
  const q = open ? (currentDetail ?? frozenRef.current) : frozenRef.current

  useBackLayer(open, onClose)

  useEffect(() => {
    if (!open) return
    return holdDrawerCapsule()
  }, [open])

  useEffect(() => {
    if (!quoteId) return
    if (initialQuote && initialQuote.id === quoteId) {
      setDetail(initialQuote)
    }
    let cancelled = false
    void fetchQuoteDetail(quoteId)
      .then((res) => {
        if (!cancelled) setDetail(res.quote)
      })
      .catch((err: Error) => {
        if (!cancelled) void showToast('error', err.message)
      })
    return () => {
      cancelled = true
    }
  }, [quoteId, initialQuote])

  if (!rendered || !q) return null

  const isLocked = q.status === 'confirmed'
  const isVoid = q.status === 'void'

  async function handleRevise() {
    if (!q) return
    const ok = await confirmAction({
      title: '另存为新版本修订',
      content: `将基于 ${q.quoteNo} (v${q.version}) 克隆生成 v${q.version + 1} 草稿，原版本完整保留并可用于差价对比。是否继续？`,
      okType: 'primary',
    })
    if (!ok) return
    setBusy(true)
    try {
      const res = await reviseQuoteApi(q.id)
      await showToast('success', `已生成新版本 v${res.quote.version}（草稿）`)
      setDetail(res.quote)
      onMutated(res.quote.id)
      onEdit(res.quote)
    } catch (err) {
      await showToast('error', (err as Error).message)
    } finally {
      setBusy(false)
    }
  }

  async function handleVoid() {
    if (!q) return
    const ok = await confirmAction({
      title: '作废单据',
      content: `确定作废 ${q.quoteNo} (v${q.version}) 吗？作废后客户链接将无法继续签字确认。`,
      okType: 'danger',
    })
    if (!ok) return
    setBusy(true)
    try {
      const res = await voidQuoteApi(q.id, '业务主动取消')
      setDetail(res.quote)
      await showToast('success', '单据已作废')
      onMutated(q.id)
    } catch (err) {
      await showToast('error', (err as Error).message)
    } finally {
      setBusy(false)
    }
  }

  async function handleDelete() {
    if (!q) return
    const ok = await confirmAction({
      title: '删除单据',
      content: `确定永久删除 ${q.quoteNo} (v${q.version}) 吗？此操作不可撤销。`,
      okType: 'danger',
    })
    if (!ok) return
    setBusy(true)
    try {
      await deleteQuoteApi(q.id)
      await showToast('success', '已删除单据')
      onMutated(null)
      onClose()
    } catch (err) {
      await showToast('error', (err as Error).message)
    } finally {
      setBusy(false)
    }
  }

  async function handleCreateFollowupTask() {
    if (!q) return
    const actionLabel =
      q.docType === 'statement' ? '开票回款跟进' : '合同签约跟进'
    const lines = [
      `客户名称：${q.customerName}`,
      `单据编号：${q.quoteNo} (v${q.version})`,
      `单据标题：${q.title}`,
      `含税总额：${formatMoney(q.grandTotal, q.currency)}（不含税 ${formatMoney(q.subtotalExclTax, q.currency)}，税额 ${formatMoney(q.taxTotal, q.currency)}）`,
      q.status === 'confirmed'
        ? `客户确认人：${q.confirmedByName}（${formatDateTime(q.confirmedAt)}）`
        : `当前状态：${t(`status_${q.status}`)}`,
      q.contentSha256 ? `防篡改摘要：${q.contentSha256.slice(0, 16)}...` : '',
    ].filter(Boolean)

    const res = await openDooTaskAddTask({
      name: `[${actionLabel}] ${q.customerName} - ${q.quoteNo}`,
      content: lines.join('\n'),
      projectId: q.projectId || undefined,
    })
    if (res === 'unsupported') {
      await showToast('info', '请在工作台内使用一键创建跟进任务')
    }
  }

  return createPortal(
    <div
      data-state={state}
      className="qt-backdrop fixed inset-0 z-40 flex justify-end bg-mask"
      onClick={onClose}
    >
      <aside
        role="dialog"
        aria-modal="true"
        data-state={state}
        className="qt-drawer-panel flex h-full w-full max-w-2xl flex-col bg-block shadow-[var(--drawer-shadow)]"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Drawer Header */}
        <div className="qt-drawer-header border-b border-separator">
          <button
            type="button"
            onClick={onClose}
            className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-fill text-text-2 qt-hover-fill"
            aria-label="Close"
          >
            <ArrowLeft className="h-4 w-4 md:hidden" />
            <X className="hidden h-4 w-4 md:block" />
          </button>
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="font-mono text-xs font-semibold text-foreground">
                {q.quoteNo}
              </span>
              <VersionPill version={q.version} />
              <DocTypeBadge docType={q.docType} />
              <QuoteStatusBadge status={q.status} />
            </div>
            <h2 className="mt-0.5 truncate text-[15px] font-semibold text-foreground">
              {q.title}
            </h2>
          </div>
        </div>

        {/* Action Toolbar */}
        <div className="flex shrink-0 flex-wrap items-center gap-2 border-b border-separator px-4 py-2.5 md:px-5">
          {!isVoid && (
            <button
              type="button"
              onClick={() => onShare(q)}
              className="inline-flex h-8 pointer-coarse:h-10 items-center gap-1.5 whitespace-nowrap rounded-lg bg-brand px-3 text-xs font-semibold text-white qt-hover-primary"
            >
              <Share2 className="h-3.5 w-3.5" />
              <span>{t('sendAndShareBtn')}</span>
            </button>
          )}
          <button
            type="button"
            onClick={() => onPrint(q)}
            className="inline-flex h-8 pointer-coarse:h-10 items-center gap-1.5 whitespace-nowrap rounded-lg bg-fill px-3 text-xs font-medium text-foreground qt-hover-fill"
          >
            <Printer className="h-3.5 w-3.5" />
            <span>{t('printBtn')}</span>
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={() => void handleRevise()}
            className="inline-flex h-8 pointer-coarse:h-10 items-center gap-1.5 whitespace-nowrap rounded-lg bg-fill px-3 text-xs font-medium text-foreground qt-hover-fill disabled:opacity-50"
          >
            <CopyPlus className="h-3.5 w-3.5" />
            <span>{t('reviseBtn')}</span>
          </button>
          {!isLocked && !isVoid && (
            <button
              type="button"
              onClick={() => onEdit(q)}
              className="inline-flex h-8 pointer-coarse:h-10 items-center gap-1.5 whitespace-nowrap rounded-lg bg-fill px-3 text-xs font-medium text-foreground qt-hover-fill"
            >
              <Edit3 className="h-3.5 w-3.5" />
              <span>{t('editBtn')}</span>
            </button>
          )}
          <button
            type="button"
            onClick={() => void handleCreateFollowupTask()}
            className="inline-flex h-8 pointer-coarse:h-10 items-center gap-1.5 whitespace-nowrap rounded-lg bg-fill px-3 text-xs font-medium text-foreground qt-hover-fill"
          >
            <CheckSquare className="h-3.5 w-3.5" />
            <span>{t('createTaskBtn')}</span>
          </button>
          {!isLocked && !isVoid && (
            <button
              type="button"
              disabled={busy}
              onClick={() => void handleVoid()}
              className="inline-flex h-8 pointer-coarse:h-10 items-center gap-1 whitespace-nowrap rounded-lg bg-fill px-2.5 text-xs font-medium text-warning-text qt-hover-fill disabled:opacity-50"
            >
              <Ban className="h-3.5 w-3.5" />
              <span>{t('voidBtn')}</span>
            </button>
          )}
          {!isLocked && (
            <button
              type="button"
              disabled={busy}
              onClick={() => void handleDelete()}
              className="inline-flex h-8 pointer-coarse:h-10 items-center gap-1 whitespace-nowrap rounded-lg bg-fill px-2.5 text-xs font-medium text-danger-text qt-hover-fill disabled:opacity-50"
            >
              <Trash2 className="h-3.5 w-3.5" />
              <span>{t('deleteBtn')}</span>
            </button>
          )}
        </div>

        {/* Scrollable Content (单一 --block 表面平铺，禁卡片套卡片) */}
        <div className="qt-safe-bottom min-h-0 flex-1 space-y-5 overflow-y-auto overscroll-contain px-4 py-4 md:px-5">
          {/* Confirmed SHA-256 Lock Certificate */}
          {isLocked && (
            <div className="space-y-2.5 rounded-xl bg-primary-soft p-3.5">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-1.5 text-xs font-semibold text-primary-text">
                  <ShieldCheck className="h-4 w-4 shrink-0" />
                  <span>{t('confirmCertTitle')}</span>
                </div>
                <span className="inline-flex items-center gap-1 rounded-full bg-block px-2 py-0.5 text-[11px] font-semibold text-primary-text">
                  <Lock className="h-3 w-3" />
                  {t('lockedBadge')}
                </span>
              </div>
              <p className="text-[11px] leading-relaxed text-primary-text/90">
                {t('lockedEditHint')}
              </p>
              <div className="grid grid-cols-1 gap-2 border-t border-brand/20 pt-2.5 text-xs sm:grid-cols-2">
                <div>
                  <span className="text-text-3">{t('confirmedBy')}：</span>
                  <span className="font-semibold text-foreground">
                    {q.confirmedByName}
                  </span>
                </div>
                <div>
                  <span className="text-text-3">{t('confirmedAt')}：</span>
                  <span className="tabular-nums text-foreground">
                    {formatDateTime(q.confirmedAt)}
                  </span>
                </div>
                {q.confirmedByContact && (
                  <div className="sm:col-span-2">
                    <span className="text-text-3">{t('confirmedContact')}：</span>
                    <span className="text-foreground">{q.confirmedByContact}</span>
                  </div>
                )}
                {q.confirmedRemark && (
                  <div className="sm:col-span-2">
                    <span className="text-text-3">{t('confirmedRemark')}：</span>
                    <span className="text-foreground">{q.confirmedRemark}</span>
                  </div>
                )}
                {q.signatureData && (
                  <div className="sm:col-span-2">
                    <div className="mb-1 text-[11px] text-text-3">手写电子签名：</div>
                    <img
                      src={q.signatureData}
                      alt="Handwritten signature"
                      className="h-20 rounded-lg border border-separator bg-white p-1.5 object-contain"
                    />
                  </div>
                )}
                {q.contentSha256 && (
                  <div className="sm:col-span-2">
                    <div className="text-[10px] text-text-3">{t('sha256Label')}</div>
                    <div className="mt-0.5 break-all rounded-md bg-block-2 px-2 py-1 font-mono text-[11px] text-text-2">
                      {q.contentSha256}
                    </div>
                  </div>
                )}
              </div>
            </div>
          )}

          {/* Customer Revision Request Banner */}
          {q.status === 'revision_requested' && q.revisionComment && (
            <div className="space-y-1.5 rounded-2xl bg-warning-soft p-3.5 text-xs text-warning-text">
              <div className="flex items-center justify-between gap-2 font-semibold">
                <span className="inline-flex items-center gap-1.5">
                  <MessageSquareWarning className="h-4 w-4 shrink-0" />
                  {t('revisionFeedbackTitle')}
                </span>
                <span className="text-[11px] font-normal">
                  {q.revisionRequestedBy} · {formatDateTime(q.revisionRequestedAt)}
                </span>
              </div>
              <p className="leading-relaxed text-foreground">
                {q.revisionComment}
              </p>
            </div>
          )}

          {/* Multi-Version History & Price Delta Comparison */}
          {q.revisions && q.revisions.length > 1 && (
            <div className="space-y-2">
              <div className="flex items-center gap-1.5 text-xs font-semibold text-foreground">
                <History className="h-3.5 w-3.5 text-text-2" />
                <span>
                  {t('versionHistory')} ({q.revisions.length})
                </span>
              </div>
              <div className="space-y-1.5">
                {q.revisions.map((rev, idx) => {
                  const prevRev = q.revisions[idx + 1]
                  const delta = prevRev
                    ? rev.grandTotal - prevRev.grandTotal
                    : null
                  const active = rev.id === q.id
                  return (
                    <button
                      key={rev.id}
                      type="button"
                      onClick={() => onSelectVersion(rev.id)}
                      className={`flex w-full items-center justify-between gap-2 rounded-xl px-3 py-2 text-left text-xs transition ${
                        active
                          ? 'bg-primary-soft font-semibold ring-1 ring-inset ring-brand'
                          : 'bg-fill-subtle qt-hover-fill'
                      }`}
                    >
                      <div className="flex min-w-0 items-center gap-2">
                        <VersionPill version={rev.version} />
                        <QuoteStatusBadge status={rev.status} />
                        {rev.isLatest && (
                          <span className="rounded bg-primary-soft px-1.5 py-0.5 text-[10px] font-medium text-primary-text">
                            最新
                          </span>
                        )}
                      </div>
                      <div className="flex shrink-0 items-center gap-2 tabular-nums">
                        {delta !== null && Math.abs(delta) > 0.005 && (
                          <span
                            className={`text-[11px] font-medium ${
                              delta < 0
                                ? 'text-primary-text'
                                : 'text-warning-text'
                            }`}
                          >
                            {delta > 0 ? '+' : ''}
                            {formatMoney(delta, rev.currency)}
                          </span>
                        )}
                        <span className="font-semibold text-foreground">
                          {formatMoney(rev.grandTotal, rev.currency)}
                        </span>
                      </div>
                    </button>
                  )
                })}
              </div>
            </div>
          )}

          {/* Customer & Tracking Summary */}
          <div className="grid grid-cols-1 gap-3 rounded-2xl bg-block-2 p-3.5 text-xs sm:grid-cols-2">
            <div className="space-y-1">
              <div className="text-[11px] text-text-3">{t('customerName')}</div>
              <div className="text-sm font-semibold text-foreground">
                {q.customerName}
              </div>
              {q.customerContact && (
                <div className="text-text-2">{q.customerContact}</div>
              )}
              {(q.customerPhone || q.customerEmail) && (
                <div className="text-text-3">
                  {[q.customerPhone, q.customerEmail].filter(Boolean).join(' · ')}
                </div>
              )}
            </div>

            <div className="space-y-1.5">
              <div className="flex items-center justify-between">
                <span className="text-text-3">{t('ownerLabel')}</span>
                <UserChip
                  userid={q.ownerUserid}
                  name={q.ownerName}
                  avatar={q.ownerAvatar}
                />
              </div>
              <div className="flex items-center justify-between">
                <span className="text-text-3">签发 / 有效期</span>
                <span className="tabular-nums text-foreground">
                  {q.issueDate} ~ {q.validUntil || '-'}
                </span>
              </div>
              {q.billingPeriod && (
                <div className="flex items-center justify-between">
                  <span className="text-text-3">{t('billingPeriod')}</span>
                  <span className="tabular-nums text-foreground">
                    {q.billingPeriod}
                  </span>
                </div>
              )}
              <div className="flex items-center justify-between">
                <span className="inline-flex items-center gap-1 text-text-3">
                  <Eye className="h-3.5 w-3.5" />
                  客户浏览追踪
                </span>
                <span className="tabular-nums text-foreground">
                  {q.viewCount > 0
                    ? `${q.viewCount} 次（最近 ${formatDateTime(q.lastViewedAt)}）`
                    : t('neverViewed')}
                </span>
              </div>
            </div>
          </div>

          {/* Line Items Breakdown */}
          <div className="space-y-2 border-t border-separator pt-4">
            <div className="text-xs font-semibold text-foreground">
              {t('itemsTitle')} ({q.items.length})
            </div>
            <div className="divide-y divide-separator rounded-xl bg-block-2">
              {q.items.map((it, idx) => (
                <div
                  key={it.id || idx}
                  className="flex items-start justify-between gap-3 px-3.5 py-3 text-xs"
                >
                  <div className="min-w-0 flex-1">
                    <div className="font-medium text-foreground">
                      {it.code ? (
                        <span className="mr-1.5 font-mono text-[11px] text-text-3">
                          {it.code}
                        </span>
                      ) : null}
                      {it.name}
                    </div>
                    {it.spec && (
                      <div className="mt-0.5 text-[11px] text-text-3">
                        {it.spec}
                      </div>
                    )}
                    <div className="mt-1 flex flex-wrap items-center gap-2 text-[11px] text-text-2 tabular-nums">
                      <span>
                        {it.quantity} {it.unit} ×{' '}
                        {formatMoney(it.unitPrice, q.currency)}
                      </span>
                      {it.discountPercent > 0 && (
                        <span className="rounded bg-primary-soft px-1.5 py-0.5 text-[10px] font-medium text-primary-text">
                          -{it.discountPercent}%
                        </span>
                      )}
                      <span>税率 {it.taxRate}%</span>
                      <span className="text-text-3">
                        （内部成本 {formatMoney(it.lineCost ?? 0, q.currency)}）
                      </span>
                    </div>
                  </div>
                  <div className="shrink-0 text-right tabular-nums">
                    <div className="font-semibold text-foreground">
                      {formatMoney(it.lineTotal, q.currency)}
                    </div>
                    <div className="text-[10px] text-text-3">
                      税额 {formatMoney(it.lineTax, q.currency)}
                    </div>
                  </div>
                </div>
              ))}
            </div>

            {/* Totals */}
            <div className="space-y-1 rounded-xl bg-fill-subtle p-3 text-xs">
              <div className="flex justify-between text-text-2">
                <span>{t('subtotalExclTax')}</span>
                <span className="tabular-nums">
                  {formatMoney(q.subtotalExclTax, q.currency)}
                </span>
              </div>
              {q.discountTotal > 0 && (
                <div className="flex justify-between text-primary-text">
                  <span>{t('discountTotal')}</span>
                  <span className="tabular-nums">
                    -{formatMoney(q.discountTotal, q.currency)}
                  </span>
                </div>
              )}
              <div className="flex justify-between text-text-2">
                <span>{t('taxTotal')}</span>
                <span className="tabular-nums">
                  {formatMoney(q.taxTotal, q.currency)}
                </span>
              </div>
              <div className="flex justify-between border-t border-separator pt-1.5 text-sm font-bold text-foreground">
                <span>{t('grandTotal')}</span>
                <span className="tabular-nums">
                  {formatMoney(q.grandTotal, q.currency)}
                </span>
              </div>
            </div>
          </div>

          {/* Internal Cost & Gross Margin Panel (Strictly hidden on public page) */}
          <div className="space-y-2.5 border-t border-separator pt-4">
            <div className="flex items-center justify-between gap-2">
              <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-foreground">
                <TrendingUp className="h-3.5 w-3.5 text-primary-text" />
                {t('internalCostPanel')}
              </span>
              <MarginBadge margin={q.grossMargin} />
            </div>
            <div className="grid grid-cols-3 gap-2 text-xs">
              <div className="rounded-xl bg-block-2 p-2.5">
                <div className="text-[11px] text-text-3">{t('costTotal')}</div>
                <div className="mt-1 font-semibold tabular-nums text-foreground">
                  {formatMoney(q.costTotal, q.currency)}
                </div>
              </div>
              <div className="rounded-xl bg-block-2 p-2.5">
                <div className="text-[11px] text-text-3">{t('grossProfit')}</div>
                <div className="mt-1 font-semibold tabular-nums text-primary-text">
                  {formatMoney(q.grossProfit, q.currency)}
                </div>
              </div>
              <div className="rounded-xl bg-block-2 p-2.5">
                <div className="text-[11px] text-text-3">{t('grossMarginLabel')}</div>
                <div className="mt-1 font-semibold tabular-nums text-foreground">
                  {q.grossMargin.toFixed(2)}%
                </div>
              </div>
            </div>
            {q.internalNotes && (
              <div className="rounded-xl bg-warning-soft/60 px-3 py-2 text-xs text-warning-text">
                <span className="font-semibold">内部备注：</span>
                {q.internalNotes}
              </div>
            )}
          </div>

          {/* Terms & Bank Info */}
          {(q.bankInfo || q.terms || q.notes) && (
            <div className="space-y-2.5 rounded-2xl bg-block-2 p-3.5 text-xs leading-relaxed">
              {q.bankInfo && (
                <div>
                  <div className="mb-1 font-semibold text-foreground">
                    {t('bankInfo')}
                  </div>
                  <div className="whitespace-pre-line text-text-2">
                    {q.bankInfo}
                  </div>
                </div>
              )}
              {q.terms && (
                <div>
                  <div className="mb-1 font-semibold text-foreground">
                    {t('termsLabel')}
                  </div>
                  <div className="whitespace-pre-line text-text-2">{q.terms}</div>
                </div>
              )}
              {q.notes && (
                <div>
                  <div className="mb-1 font-semibold text-foreground">
                    {t('notesLabel')}
                  </div>
                  <div className="whitespace-pre-line text-text-2">{q.notes}</div>
                </div>
              )}
            </div>
          )}

          {/* Events Timeline */}
          {q.events && q.events.length > 0 && (
            <div className="space-y-2 border-t border-separator pt-4">
              <div className="flex items-center gap-1.5 text-xs font-semibold text-foreground">
                <Clock className="h-3.5 w-3.5 text-text-2" />
                <span>{t('timelineTitle')}</span>
              </div>
              <div className="divide-y divide-separator rounded-xl bg-block-2">
                {q.events.map((ev) => (
                  <div
                    key={ev.id}
                    className="flex items-start justify-between gap-2 px-3 py-2 text-xs"
                  >
                    <div className="min-w-0">
                      <span className="font-medium text-foreground">
                        {ev.actorName}
                      </span>
                      <span className="mx-1.5 text-text-3">·</span>
                      <span className="text-text-2">{ev.summary}</span>
                    </div>
                    <span className="shrink-0 text-[11px] tabular-nums text-text-3">
                      {formatDateTime(ev.createdAt)}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      </aside>
    </div>,
    document.body,
  )
}
