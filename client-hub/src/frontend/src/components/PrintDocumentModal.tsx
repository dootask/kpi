import { useEffect } from 'react'
import { createPortal } from 'react-dom'
import { Printer, X } from 'lucide-react'
import { useBackLayer } from '@/lib/back-intercept'
import { useI18n } from '@/lib/i18n'
import { useAnimatedPresence } from '@/lib/use-animated-presence'
import type { MilestoneRecord, ProjectDetailResponse } from '@/lib/types'
import { formatBytes, formatDate, formatDateTime } from '@/lib/utils'

export type PrintDocumentTarget =
  | { mode: 'milestone'; milestone: MilestoneRecord }
  | { mode: 'project_report' }

/**
 * Professional borderless A4 Print Preview Modal for:
 * 1) Milestone Acceptance Certificate (single milestone)
 * 2) Project Delivery Closing Report (whole project)
 * Uses clean white ink-friendly A4 paper layout and @media print rules
 * that hide host chrome, buttons, and backdrop cleanly.
 */
export function PrintDocumentModal({
  open,
  target,
  detail,
  onOpenChange,
}: {
  open: boolean
  target: PrintDocumentTarget | null
  detail: ProjectDetailResponse | null
  onOpenChange: (open: boolean) => void
}) {
  const { t, locale } = useI18n()
  const { rendered, state: animState } = useAnimatedPresence(open, 180)
  const close = () => onOpenChange(false)

  useBackLayer(open, close)

  useEffect(() => {
    if (!open) return
    const prevOverflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    document.body.classList.add('ch-print-active')
    return () => {
      document.body.style.overflow = prevOverflow
      document.body.classList.remove('ch-print-active')
    }
  }, [open])

  if (!rendered || !target || !detail || typeof document === 'undefined') {
    return null
  }

  const { project, milestones, deliverables, downloadLogs, clientRequests } =
    detail
  const isCert = target.mode === 'milestone'
  const milestone = isCert ? target.milestone : null
  const generatedTime = formatDateTime(new Date().toISOString(), locale)
  const docCode = isCert
    ? `AC-${project.id.slice(-6).toUpperCase()}-${(milestone?.sortOrder ?? 1).toString().padStart(2, '0')}`
    : `CR-${project.id.slice(-6).toUpperCase()}`

  const approvedCount = milestones.filter((m) => m.status === 'approved').length
  const progressPct =
    milestones.length > 0
      ? Math.round((approvedCount / milestones.length) * 100)
      : 0

  const linkedDeliverables = milestone
    ? deliverables.filter((d) => d.milestoneId === milestone.id)
    : deliverables

  return createPortal(
    <div
      data-ch-print-root="true"
      data-testid="print-preview-modal"
      className="fixed inset-0 z-[80] flex flex-col bg-black/50 pt-[calc(var(--overlay-top,0px)+12px)] pb-[calc(var(--safe-area-bottom,0px)+12px)] px-3 sm:px-6"
    >
      {/* Top Action Bar (hidden during @media print) */}
      <div
        data-state={animState}
        className="ch-no-print ch-modal-panel mx-auto mb-3 flex w-full max-w-[820px] shrink-0 items-center justify-between gap-3 rounded-2xl bg-[var(--block)] px-4 py-2.5 text-[var(--text)]"
        style={{ boxShadow: 'var(--overlay-shadow)' }}
      >
        <div className="flex min-w-0 items-center gap-2.5">
          <button
            type="button"
            onClick={close}
            data-testid="print-close-btn"
            className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-[var(--text-2)] transition-colors hover:bg-[var(--fill)] hover:text-[var(--text)]"
            aria-label={t('close')}
          >
            <X className="h-4 w-4" />
          </button>
          <div className="min-w-0">
            <div className="truncate text-[14px] font-semibold">
              {isCert ? t('certTitle') : t('reportTitle')}
            </div>
            <div className="truncate text-xs text-[var(--text-3)]">
              {project.name} · {docCode}
            </div>
          </div>
        </div>

        <button
          type="button"
          data-testid="print-exec-btn"
          onClick={() => window.print()}
          className="inline-flex h-8 pointer-coarse:h-10 shrink-0 items-center gap-1.5 rounded-lg bg-[var(--brand)] px-3.5 text-xs font-medium text-white transition-colors hover:bg-[var(--brand-hover)]"
        >
          <Printer className="h-3.5 w-3.5" />
          <span>{t('printBtn')}</span>
        </button>
      </div>

      {/* Scrollable A4 Paper Container */}
      <div className="ch-print-scroll min-h-0 flex-1 overflow-y-auto overscroll-contain pb-4">
        <article
          data-testid="print-a4-sheet"
          className="ch-print-sheet mx-auto w-full max-w-[820px] rounded-2xl bg-white p-6 text-[#1F2329] shadow-xl sm:p-10"
        >
          {/* Accent Top Rule */}
          <div
            className="h-1.5 w-full rounded-full"
            style={{ backgroundColor: project.accentColor || '#2A74E8' }}
          />

          {/* Document Header */}
          <header className="mt-6 flex flex-wrap items-start justify-between gap-4 border-b border-[#E5E7EB] pb-5">
            <div className="space-y-1">
              <div className="text-xs font-semibold uppercase tracking-wider text-[#646A73]">
                {project.clientName}
              </div>
              <h1 className="text-2xl font-bold tracking-tight text-[#1F2329]">
                {isCert ? t('certTitle') : t('reportTitle')}
              </h1>
              <div className="text-sm font-medium text-[#374151]">
                {project.name}
              </div>
            </div>
            <div className="space-y-1 text-right text-xs text-[#646A73] tabular-nums">
              <div>
                <span className="text-[#8F959E]">{t('docNumber')}：</span>
                <span className="font-mono font-semibold text-[#1F2329]">
                  {docCode}
                </span>
              </div>
              <div>
                <span className="text-[#8F959E]">{t('generatedAt')}：</span>
                <span>{generatedTime}</span>
              </div>
            </div>
          </header>

          {/* MODE A: Single Milestone Acceptance Certificate */}
          {isCert && milestone && (
            <div className="mt-6 space-y-6">
              {/* Party & Milestone Info Grid */}
              <section className="ch-print-avoid-break">
                <h2 className="text-xs font-semibold uppercase tracking-wider text-[#646A73]">
                  {t('printProjectInfo')}
                </h2>
                <div className="mt-2.5 grid grid-cols-2 gap-3 rounded-xl bg-[#F7F8FA] p-4 text-xs sm:grid-cols-3">
                  <div>
                    <div className="text-[#8F959E]">{t('fieldClientName')}</div>
                    <div className="mt-0.5 font-semibold text-[#1F2329]">
                      {project.clientName}
                    </div>
                  </div>
                  <div>
                    <div className="text-[#8F959E]">{t('clientContact')}</div>
                    <div className="mt-0.5 font-semibold text-[#1F2329]">
                      {project.contactName || '—'}
                    </div>
                  </div>
                  <div>
                    <div className="text-[#8F959E]">{t('projectManager')}</div>
                    <div className="mt-0.5 font-semibold text-[#1F2329]">
                      {milestone.ownerName || project.ownerName || '—'}
                    </div>
                  </div>
                  <div className="col-span-2">
                    <div className="text-[#8F959E]">{t('milestoneTitle')}</div>
                    <div className="mt-0.5 font-semibold text-[#1F2329]">
                      {milestone.title}
                    </div>
                  </div>
                  <div>
                    <div className="text-[#8F959E]">{t('milestoneDueDate')}</div>
                    <div className="mt-0.5 font-semibold tabular-nums text-[#1F2329]">
                      {formatDate(milestone.dueDate)}
                    </div>
                  </div>
                </div>
              </section>

              {/* Scope */}
              <section className="ch-print-avoid-break">
                <h2 className="text-xs font-semibold uppercase tracking-wider text-[#646A73]">
                  {t('printDeliveryScope')}
                </h2>
                <p className="mt-2 rounded-xl bg-[#F7F8FA] px-4 py-3 text-[13px] leading-relaxed text-[#374151]">
                  {milestone.description || project.description || '—'}
                </p>
              </section>

              {/* Linked Deliverables */}
              <section className="ch-print-avoid-break">
                <h2 className="text-xs font-semibold uppercase tracking-wider text-[#646A73]">
                  {t('printLinkedDeliverables')}
                </h2>
                {linkedDeliverables.length === 0 ? (
                  <p className="mt-2 text-xs text-[#8F959E]">
                    {t('printNoDeliverables')}
                  </p>
                ) : (
                  <table className="mt-2.5 w-full border-collapse text-left text-xs">
                    <thead>
                      <tr className="border-b border-[#E5E7EB] text-[#646A73]">
                        <th className="py-2 pr-3 font-medium">
                          {t('fieldDeliverableTitle')}
                        </th>
                        <th className="px-3 py-2 font-medium">
                          {t('fieldPackageName')}
                        </th>
                        <th className="px-3 py-2 font-medium">
                          {t('fieldVersion')}
                        </th>
                        <th className="py-2 pl-3 text-right font-medium">
                          {t('kpiTotalDownloads')}
                        </th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#F0F1F4]">
                      {linkedDeliverables.map((d) => (
                        <tr key={d.id}>
                          <td className="py-2 pr-3 font-medium text-[#1F2329]">
                            {d.title}
                            {d.fileName ? (
                              <span className="ml-1.5 text-[11px] font-normal text-[#646A73]">
                                ({d.fileName}, {formatBytes(d.fileSize)})
                              </span>
                            ) : null}
                          </td>
                          <td className="px-3 py-2 text-[#4B5563]">
                            {d.packageName}
                          </td>
                          <td className="px-3 py-2 tabular-nums text-[#4B5563]">
                            {d.version}
                          </td>
                          <td className="py-2 pl-3 text-right tabular-nums text-[#4B5563]">
                            {d.downloadCount}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                )}
              </section>

              {/* Online Sign-Off Evidence */}
              <section className="ch-print-avoid-break">
                <h2 className="text-xs font-semibold uppercase tracking-wider text-[#646A73]">
                  {t('printAcceptanceEvidence')}
                </h2>
                <div className="mt-2.5 rounded-xl bg-[#F7F8FA] p-4 text-xs space-y-2.5">
                  <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
                    <div>
                      <div className="text-[#8F959E]">{t('milestoneStatus')}</div>
                      <div className="mt-0.5 font-semibold text-[#347D1A]">
                        {t(`ms.${milestone.status}`)}
                      </div>
                    </div>
                    <div>
                      <div className="text-[#8F959E]">{t('acceptedBy')}</div>
                      <div className="mt-0.5 font-semibold text-[#1F2329]">
                        {milestone.acceptedBy || t('printNoSignatureYet')}
                      </div>
                    </div>
                    <div>
                      <div className="text-[#8F959E]">{t('acceptedAt')}</div>
                      <div className="mt-0.5 font-semibold tabular-nums text-[#1F2329]">
                        {milestone.acceptedAt
                          ? formatDateTime(milestone.acceptedAt, locale)
                          : '—'}
                      </div>
                    </div>
                  </div>
                  {milestone.acceptanceNote && (
                    <div className="border-t border-[#E5E7EB] pt-2.5 text-[13px] text-[#374151]">
                      <span className="font-medium text-[#646A73]">
                        {t('acceptanceNote')}：
                      </span>
                      {milestone.acceptanceNote}
                    </div>
                  )}
                  <div className="border-t border-[#E5E7EB] pt-2.5">
                    <div className="text-[#8F959E]">{t('signatureLabel')}</div>
                    {milestone.signatureType === 'drawn' &&
                    milestone.signatureData ? (
                      <div className="mt-2 inline-block rounded-lg border border-[#E5E7EB] bg-white p-2">
                        <img
                          src={milestone.signatureData}
                          alt="Client Handwritten Signature"
                          className="h-16 max-w-[240px] object-contain"
                        />
                      </div>
                    ) : milestone.signatureData ? (
                      <div className="mt-1.5 font-serif text-base italic text-[#1F2329]">
                        {milestone.signatureData}
                      </div>
                    ) : (
                      <div className="mt-1 text-[#8F959E]">
                        {t('printNoSignatureYet')}
                      </div>
                    )}
                  </div>
                </div>
              </section>

              {/* Dual-Party Signature Footer */}
              <section className="ch-print-avoid-break pt-4">
                <h2 className="text-xs font-semibold uppercase tracking-wider text-[#646A73]">
                  {t('printDualSignOff')}
                </h2>
                <div className="mt-3 grid grid-cols-2 gap-6">
                  <div className="rounded-xl bg-[#F7F8FA] p-4">
                    <div className="text-xs font-medium text-[#646A73]">
                      {t('printClientParty')}
                    </div>
                    <div className="mt-8 border-b border-[#CBD5E1]" />
                    <div className="mt-2 text-[11px] text-[#8F959E]">
                      {t('printSignDate')}
                    </div>
                  </div>
                  <div className="rounded-xl bg-[#F7F8FA] p-4">
                    <div className="text-xs font-medium text-[#646A73]">
                      {t('printDeliveryParty')}
                    </div>
                    <div className="mt-8 border-b border-[#CBD5E1]" />
                    <div className="mt-2 text-[11px] text-[#8F959E]">
                      {t('printSignDate')}
                    </div>
                  </div>
                </div>
              </section>
            </div>
          )}

          {/* MODE B: Full Project Delivery Closing Report */}
          {!isCert && (
            <div className="mt-6 space-y-6">
              {/* Executive Summary & Metrics */}
              <section className="ch-print-avoid-break">
                <h2 className="text-xs font-semibold uppercase tracking-wider text-[#646A73]">
                  {t('printExecutiveSummary')}
                </h2>
                <div className="mt-2.5 grid grid-cols-2 gap-3 rounded-xl bg-[#F7F8FA] p-4 text-xs sm:grid-cols-4">
                  <div>
                    <div className="text-[#8F959E]">{t('fieldClientName')}</div>
                    <div className="mt-0.5 font-semibold text-[#1F2329]">
                      {project.clientName}
                    </div>
                  </div>
                  <div>
                    <div className="text-[#8F959E]">{t('clientContact')}</div>
                    <div className="mt-0.5 font-semibold text-[#1F2329]">
                      {project.contactName || '—'}
                    </div>
                  </div>
                  <div>
                    <div className="text-[#8F959E]">{t('projectManager')}</div>
                    <div className="mt-0.5 font-semibold text-[#1F2329]">
                      {project.ownerName || '—'}
                    </div>
                  </div>
                  <div>
                    <div className="text-[#8F959E]">{t('fieldStatus')}</div>
                    <div className="mt-0.5 font-semibold text-[#1F2329]">
                      {t(`status.${project.status}`)}
                    </div>
                  </div>
                  <div>
                    <div className="text-[#8F959E]">{t('overallProgress')}</div>
                    <div className="mt-0.5 font-semibold tabular-nums text-[#347D1A]">
                      {approvedCount}/{milestones.length} ({progressPct}%)
                    </div>
                  </div>
                  <div>
                    <div className="text-[#8F959E]">{t('colDeliverables')}</div>
                    <div className="mt-0.5 font-semibold tabular-nums text-[#1F2329]">
                      {deliverables.length}
                    </div>
                  </div>
                  <div>
                    <div className="text-[#8F959E]">{t('kpiTotalDownloads')}</div>
                    <div className="mt-0.5 font-semibold tabular-nums text-[#1F2329]">
                      {project.downloadCount}
                    </div>
                  </div>
                  <div>
                    <div className="text-[#8F959E]">{t('portalVisitsLabel')}</div>
                    <div className="mt-0.5 font-semibold tabular-nums text-[#1F2329]">
                      {project.portalVisits}
                    </div>
                  </div>
                </div>
                {project.description && (
                  <p className="mt-2.5 text-[13px] leading-relaxed text-[#4B5563]">
                    {project.description}
                  </p>
                )}
              </section>

              {/* Milestones & Acceptance Records */}
              <section>
                <h2 className="text-xs font-semibold uppercase tracking-wider text-[#646A73]">
                  {t('printMilestonesSection')}
                </h2>
                <table className="mt-2.5 w-full border-collapse text-left text-xs">
                  <thead>
                    <tr className="border-b border-[#E5E7EB] text-[#646A73]">
                      <th className="py-2 pr-2 font-medium">#</th>
                      <th className="px-2 py-2 font-medium">
                        {t('milestoneTitle')}
                      </th>
                      <th className="px-2 py-2 font-medium">
                        {t('milestoneStatus')}
                      </th>
                      <th className="px-2 py-2 font-medium">
                        {t('acceptedBy')}
                      </th>
                      <th className="py-2 pl-2 font-medium">
                        {t('signatureLabel')}
                      </th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#F0F1F4]">
                    {milestones.map((ms, idx) => (
                      <tr key={ms.id} className="ch-print-avoid-break">
                        <td className="py-2.5 pr-2 align-top tabular-nums text-[#646A73]">
                          {idx + 1}
                        </td>
                        <td className="px-2 py-2.5 align-top">
                          <div className="font-medium text-[#1F2329]">
                            {ms.title}
                          </div>
                          {ms.acceptanceNote && (
                            <div className="mt-0.5 text-[11px] text-[#646A73]">
                              {ms.acceptanceNote}
                            </div>
                          )}
                        </td>
                        <td className="whitespace-nowrap px-2 py-2.5 align-top font-medium text-[#374151]">
                          {t(`ms.${ms.status}`)}
                        </td>
                        <td className="whitespace-nowrap px-2 py-2.5 align-top text-[#374151]">
                          <div>{ms.acceptedBy || '—'}</div>
                          {ms.acceptedAt && (
                            <div className="text-[10px] tabular-nums text-[#8F959E]">
                              {formatDateTime(ms.acceptedAt, locale)}
                            </div>
                          )}
                        </td>
                        <td className="py-2.5 pl-2 align-top">
                          {ms.signatureType === 'drawn' && ms.signatureData ? (
                            <img
                              src={ms.signatureData}
                              alt="Signature"
                              className="h-9 max-w-[120px] object-contain"
                            />
                          ) : ms.signatureData ? (
                            <span className="font-serif italic text-[#1F2329]">
                              {ms.signatureData}
                            </span>
                          ) : (
                            <span className="text-[#8F959E]">—</span>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </section>

              {/* Deliverables & Download Audit Summary */}
              <section>
                <h2 className="text-xs font-semibold uppercase tracking-wider text-[#646A73]">
                  {t('printDeliverablesSection')}
                </h2>
                {deliverables.length === 0 ? (
                  <p className="mt-2 text-xs text-[#8F959E]">
                    {t('printNoDeliverables')}
                  </p>
                ) : (
                  <table className="mt-2.5 w-full border-collapse text-left text-xs">
                    <thead>
                      <tr className="border-b border-[#E5E7EB] text-[#646A73]">
                        <th className="py-2 pr-2 font-medium">
                          {t('fieldPackageName')}
                        </th>
                        <th className="px-2 py-2 font-medium">
                          {t('fieldDeliverableTitle')}
                        </th>
                        <th className="px-2 py-2 font-medium">
                          {t('fieldVersion')}
                        </th>
                        <th className="py-2 pl-2 text-right font-medium">
                          {t('kpiTotalDownloads')}
                        </th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#F0F1F4]">
                      {deliverables.map((d) => (
                        <tr key={d.id}>
                          <td className="px-0 py-2 pr-2 text-[#4B5563]">
                            {d.packageName}
                          </td>
                          <td className="px-2 py-2 font-medium text-[#1F2329]">
                            {d.title}
                            {d.fileName ? (
                              <span className="ml-1 text-[11px] font-normal text-[#646A73]">
                                ({formatBytes(d.fileSize)})
                              </span>
                            ) : null}
                          </td>
                          <td className="px-2 py-2 tabular-nums text-[#4B5563]">
                            {d.version}
                          </td>
                          <td className="py-2 pl-2 text-right tabular-nums text-[#4B5563]">
                            {d.downloadCount}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                )}
                {downloadLogs.length > 0 && (
                  <div className="mt-2.5 rounded-xl bg-[#F7F8FA] px-3.5 py-2.5 text-[11px] text-[#646A73]">
                    {t('downloadAuditTitle')}：
                    {downloadLogs
                      .slice(0, 5)
                      .map(
                        (l) =>
                          `${l.actorName} (${formatDateTime(l.downloadedAt, locale)})`,
                      )
                      .join(' · ')}
                  </div>
                )}
              </section>

              {/* Client Material Handover Checklist */}
              <section>
                <h2 className="text-xs font-semibold uppercase tracking-wider text-[#646A73]">
                  {t('printHandoverSection')}
                </h2>
                {clientRequests.length === 0 ? (
                  <p className="mt-2 text-xs text-[#8F959E]">
                    {t('printNoRequests')}
                  </p>
                ) : (
                  <table className="mt-2.5 w-full border-collapse text-left text-xs">
                    <thead>
                      <tr className="border-b border-[#E5E7EB] text-[#646A73]">
                        <th className="py-2 pr-2 font-medium">
                          {t('requestTitle')}
                        </th>
                        <th className="px-2 py-2 font-medium">
                          {t('colStatus')}
                        </th>
                        <th className="px-2 py-2 font-medium">
                          {t('submittedByLabel')}
                        </th>
                        <th className="py-2 pl-2 font-medium">
                          {t('reviewedByLabel')}
                        </th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#F0F1F4]">
                      {clientRequests.map((req) => (
                        <tr key={req.id}>
                          <td className="py-2 pr-2">
                            <div className="font-medium text-[#1F2329]">
                              {req.title}
                            </div>
                            {req.fileName && (
                              <div className="text-[11px] text-[#646A73]">
                                {req.fileName} ({formatBytes(req.fileSize)})
                              </div>
                            )}
                          </td>
                          <td className="whitespace-nowrap px-2 py-2 text-[#374151]">
                            {t(`reqStatus.${req.status}`)}
                          </td>
                          <td className="whitespace-nowrap px-2 py-2 text-[#4B5563]">
                            {req.submittedBy || '—'}
                          </td>
                          <td className="whitespace-nowrap py-2 pl-2 text-[#4B5563]">
                            {req.reviewedByName || '—'}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                )}
              </section>

              {/* Closing Dual Sign-Off */}
              <section className="ch-print-avoid-break pt-4">
                <h2 className="text-xs font-semibold uppercase tracking-wider text-[#646A73]">
                  {t('printClosingSignOff')}
                </h2>
                <div className="mt-3 grid grid-cols-2 gap-6">
                  <div className="rounded-xl bg-[#F7F8FA] p-4">
                    <div className="text-xs font-medium text-[#646A73]">
                      {t('printClientParty')}
                    </div>
                    <div className="mt-8 border-b border-[#CBD5E1]" />
                    <div className="mt-2 text-[11px] text-[#8F959E]">
                      {t('printSignDate')}
                    </div>
                  </div>
                  <div className="rounded-xl bg-[#F7F8FA] p-4">
                    <div className="text-xs font-medium text-[#646A73]">
                      {t('printDeliveryParty')}
                    </div>
                    <div className="mt-8 border-b border-[#CBD5E1]" />
                    <div className="mt-2 text-[11px] text-[#8F959E]">
                      {t('printSignDate')}
                    </div>
                  </div>
                </div>
              </section>
            </div>
          )}
        </article>
      </div>
    </div>,
    document.body,
  )
}
