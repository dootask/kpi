import { AlertTriangle, FileText, Lock, Printer } from 'lucide-react'
import type { DocSnapshot, DocType } from '@/lib/types'
import { useI18n } from '@/lib/i18n'

interface A4DocumentPreviewProps {
  snapshot: DocSnapshot
  docType: DocType
  availableDocs?: DocType[]
  onDocTypeChange?: (dt: DocType) => void
  onPrint?: () => void
  compactToolbar?: boolean
}

export function A4DocumentPreview({
  snapshot,
  docType,
  availableDocs = ['CI', 'PL', 'SI', 'PD'],
  onDocTypeChange,
  onPrint,
  compactToolbar = false,
}: A4DocumentPreviewProps) {
  const { locale, t } = useI18n()

  const docMeta: Record<DocType, { titleEN: string; titleZH: string; no: string }> = {
    CI: { titleEN: 'COMMERCIAL INVOICE', titleZH: '商业发票', no: snapshot.invoice_no },
    PL: { titleEN: 'PACKING LIST', titleZH: '装箱单', no: snapshot.packing_list_no },
    SI: { titleEN: 'SHIPPING INSTRUCTION', titleZH: '托运委托书 (SI)', no: snapshot.si_no },
    PD: { titleEN: 'PACKING DETAILS', titleZH: '装箱明细表', no: snapshot.packing_list_no },
  }
  const activeMeta = docMeta[docType]

  // Estimate A4 pagination (~14 table rows per A4 sheet after header/footer)
  const rowCount =
    docType === 'CI'
      ? snapshot.lines.length
      : docType === 'PL'
        ? snapshot.packages.length
        : docType === 'PD'
          ? snapshot.packages.reduce((acc, p) => acc + Math.max(1, p.lines.length), 0)
          : 8
  const estPages = Math.max(1, Math.ceil(rowCount / 14))
  const hasPageBreak = estPages > 1

  return (
    <div className="flex flex-col gap-3">
      {/* Preview Toolbar (hidden during A4 print) */}
      <div className="no-print flex flex-wrap items-center justify-between gap-2">
        <div className="inline-flex rounded-[12px] bg-[var(--fill)] p-0.5">
          {availableDocs.map((dt) => {
            const active = dt === docType
            return (
              <button
                key={dt}
                type="button"
                onClick={() => onDocTypeChange?.(dt)}
                className={`inline-flex h-[28px] items-center rounded-[10px] px-2.5 text-xs font-medium whitespace-nowrap transition-colors ${
                  active
                    ? 'bg-[var(--segment)] text-[var(--text)]'
                    : 'text-[var(--text-2)] hover:text-[var(--text)]'
                }`}
                style={active ? { boxShadow: 'var(--segment-shadow)' } : undefined}
              >
                {compactToolbar ? dt : t(`doc_${dt}`)}
              </button>
            )
          })}
        </div>

        <div className="flex items-center gap-2 text-xs text-[var(--text-3)]">
          <span className="inline-flex items-center gap-1 rounded-full bg-[var(--fill)] px-2.5 py-1 text-[11px] font-medium text-[var(--text-2)] tabular-nums">
            <FileText className="h-3.5 w-3.5" />
            A4 · {estPages} {locale === 'zh' ? '页' : estPages > 1 ? 'pages' : 'page'}
          </span>
          {hasPageBreak && (
            <span className="inline-flex items-center gap-1 rounded-full bg-[var(--warning-soft)] px-2 py-1 text-[11px] font-medium text-[var(--warning-text)]">
              <AlertTriangle className="h-3 w-3" />
              {locale === 'zh' ? '跨页重复表头' : 'Multi-page thead'}
            </span>
          )}
          {onPrint && (
            <button
              type="button"
              onClick={onPrint}
              className="inline-flex h-7 items-center gap-1.5 rounded-lg bg-[var(--fill-button)] px-2.5 text-xs font-medium text-[var(--text)] hover:bg-[var(--fill-button-hover)]"
            >
              <Printer className="h-3.5 w-3.5" />
              <span>{t('wbPrintPDF')}</span>
            </button>
          )}
        </div>
      </div>

      {/* Controllable A4 Sheet */}
      <div className="td-a4-sheet relative overflow-hidden rounded-xl p-5 sm:p-7 text-[12px] leading-relaxed">
        {/* DRAFT Watermark */}
        {snapshot.is_draft && (
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 flex items-center justify-center overflow-hidden select-none"
          >
            <span className="rotate-[-28deg] text-[72px] sm:text-[92px] font-bold tracking-[0.22em] text-red-600/12">
              DRAFT
            </span>
          </div>
        )}

        {/* Top Header */}
        <div className="relative z-10 flex flex-wrap items-start justify-between gap-4 border-b-2 border-slate-800 pb-3">
          <div className="min-w-0">
            <div className="text-[11px] font-semibold tracking-wider text-slate-500 uppercase">
              {snapshot.shipper?.name_en || 'EXPORTER / SHIPPER'}
            </div>
            {snapshot.shipper?.name_zh && (
              <div className="text-[11px] text-slate-500">{snapshot.shipper.name_zh}</div>
            )}
            <h1 className="mt-1 text-lg font-bold tracking-wide text-slate-900">
              {activeMeta.titleEN}
              <span className="ml-2 text-sm font-medium text-slate-500">
                {activeMeta.titleZH}
              </span>
            </h1>
          </div>
          <div className="text-right text-[11px] tabular-nums">
            <div className="font-semibold text-slate-900">
              No: {activeMeta.no}
            </div>
            <div className="text-slate-600">Date: {snapshot.invoice_date || '—'}</div>
            <div className="mt-1 inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide bg-slate-100 text-slate-700">
              {snapshot.is_draft ? (
                <span>DRAFT PREVIEW</span>
              ) : (
                <>
                  <Lock className="h-2.5 w-2.5 text-emerald-700" />
                  <span>REV #{snapshot.revision_no} SNAPSHOT</span>
                </>
              )}
            </div>
          </div>
        </div>

        {/* Party & Trade Terms Grid */}
        <div className="relative z-10 mt-3 grid grid-cols-1 sm:grid-cols-2 gap-3 border border-slate-200 rounded-md p-3 bg-slate-50/60">
          <div>
            <div className="text-[10px] font-bold uppercase tracking-wider text-slate-500">
              Shipper / Exporter
            </div>
            <div className="mt-0.5 font-semibold text-slate-900">
              {snapshot.shipper?.name_en || '—'}
            </div>
            <div className="text-[11px] text-slate-600 whitespace-pre-line">
              {snapshot.shipper?.address_en || '—'}
            </div>
            {snapshot.shipper?.tax_id && (
              <div className="mt-0.5 text-[10px] text-slate-500">
                TAX ID: {snapshot.shipper.tax_id}
              </div>
            )}
          </div>
          <div>
            <div className="text-[10px] font-bold uppercase tracking-wider text-slate-500">
              Consignee
            </div>
            <div className="mt-0.5 font-semibold text-slate-900">
              {snapshot.consignee?.name_en || '—'}
            </div>
            <div className="text-[11px] text-slate-600 whitespace-pre-line">
              {snapshot.consignee?.address_en || '—'}
            </div>
            {snapshot.notify_party && (
              <div className="mt-1.5 border-t border-slate-200 pt-1">
                <span className="text-[10px] font-bold uppercase text-slate-500">Notify: </span>
                <span className="text-[11px] text-slate-800">{snapshot.notify_party.name_en}</span>
              </div>
            )}
          </div>
        </div>

        {/* Logistics & Terms Strip */}
        <div className="relative z-10 mt-2.5 grid grid-cols-2 sm:grid-cols-4 gap-2 text-[11px] border border-slate-200 rounded-md p-2.5">
          <div>
            <div className="text-[10px] uppercase text-slate-500">Incoterms</div>
            <div className="font-semibold text-slate-900">
              {snapshot.incoterm} {snapshot.incoterm_place}
            </div>
            <div className="text-[10px] text-slate-500">{snapshot.incoterm_version}</div>
          </div>
          <div>
            <div className="text-[10px] uppercase text-slate-500">Port of Loading</div>
            <div className="font-medium text-slate-900">{snapshot.port_of_loading || '—'}</div>
            <div className="text-[10px] text-slate-500">ETD: {snapshot.etd || '—'}</div>
          </div>
          <div>
            <div className="text-[10px] uppercase text-slate-500">Port of Discharge</div>
            <div className="font-medium text-slate-900">{snapshot.port_of_discharge || '—'}</div>
            <div className="text-[10px] text-slate-500">{snapshot.destination_country || '—'}</div>
          </div>
          <div>
            <div className="text-[10px] uppercase text-slate-500">Payment / Vessel</div>
            <div className="font-medium text-slate-900 truncate">{snapshot.payment_terms || '—'}</div>
            <div className="text-[10px] text-slate-500 truncate">
              {snapshot.vessel_voyage || snapshot.transport_mode}
            </div>
          </div>
        </div>

        {/* Document Body Table */}
        <div className="relative z-10 mt-3 overflow-x-auto">
          {docType === 'CI' && (
            <>
              <table className="w-full border-collapse text-[11px]">
                <thead>
                  <tr className="bg-slate-100 text-slate-700">
                    <th className="border border-slate-300 px-2 py-1.5 text-left whitespace-nowrap">Order / SKU</th>
                    <th className="border border-slate-300 px-2 py-1.5 text-left">Description of Goods</th>
                    <th className="border border-slate-300 px-2 py-1.5 text-left whitespace-nowrap">HS Code</th>
                    <th className="border border-slate-300 px-2 py-1.5 text-center whitespace-nowrap">Origin</th>
                    <th className="border border-slate-300 px-2 py-1.5 text-right whitespace-nowrap">Qty</th>
                    <th className="border border-slate-300 px-2 py-1.5 text-right whitespace-nowrap">Unit Price</th>
                    <th className="border border-slate-300 px-2 py-1.5 text-right whitespace-nowrap">Amount ({snapshot.currency})</th>
                  </tr>
                </thead>
                <tbody>
                  {snapshot.lines.map((ln, idx) => (
                    <tr key={`${ln.order_no}-${ln.sku}-${idx}`}>
                      <td className="border border-slate-300 px-2 py-1.5 align-top whitespace-nowrap">
                        <div className="font-medium text-slate-900">{ln.sku}</div>
                        <div className="text-[10px] text-slate-500">{ln.order_no}</div>
                      </td>
                      <td className="border border-slate-300 px-2 py-1.5 align-top">
                        <div className="text-slate-900">{ln.name_en}</div>
                        {ln.name_zh && <div className="text-[10px] text-slate-500">{ln.name_zh}</div>}
                      </td>
                      <td className="border border-slate-300 px-2 py-1.5 align-top font-mono tabular-nums whitespace-nowrap">
                        {ln.hs_code || '—'}
                      </td>
                      <td className="border border-slate-300 px-2 py-1.5 align-top text-center whitespace-nowrap">
                        {ln.origin_country}
                      </td>
                      <td className="border border-slate-300 px-2 py-1.5 align-top text-right tabular-nums whitespace-nowrap">
                        {ln.qty} {ln.unit}
                      </td>
                      <td className="border border-slate-300 px-2 py-1.5 align-top text-right tabular-nums whitespace-nowrap">
                        {ln.unit_price}
                      </td>
                      <td className="border border-slate-300 px-2 py-1.5 align-top text-right font-medium tabular-nums whitespace-nowrap">
                        {ln.line_amount}
                      </td>
                    </tr>
                  ))}
                  <tr className="bg-slate-50 font-bold text-slate-900">
                    <td colSpan={4} className="border border-slate-300 px-2 py-1.5">
                      TOTAL ({snapshot.totals.order_count} Orders · {snapshot.totals.sku_count} SKUs)
                    </td>
                    <td className="border border-slate-300 px-2 py-1.5 text-right tabular-nums">
                      {snapshot.totals.total_invoiced_qty}
                    </td>
                    <td className="border border-slate-300 px-2 py-1.5" />
                    <td className="border border-slate-300 px-2 py-1.5 text-right tabular-nums whitespace-nowrap">
                      {snapshot.currency} {snapshot.totals.total_amount}
                    </td>
                  </tr>
                </tbody>
              </table>
              <div className="mt-2.5 rounded border border-slate-200 bg-slate-50 px-3 py-2 text-[11px] font-semibold text-slate-800">
                {snapshot.totals.amount_in_words}
              </div>
            </>
          )}

          {docType === 'PL' && (
            <table className="w-full border-collapse text-[11px]">
              <thead>
                <tr className="bg-slate-100 text-slate-700">
                  <th className="border border-slate-300 px-2 py-1.5 text-left whitespace-nowrap">Carton No</th>
                  <th className="border border-slate-300 px-2 py-1.5 text-left whitespace-nowrap">Pkgs</th>
                  <th className="border border-slate-300 px-2 py-1.5 text-left">Goods Description</th>
                  <th className="border border-slate-300 px-2 py-1.5 text-right whitespace-nowrap">Qty</th>
                  <th className="border border-slate-300 px-2 py-1.5 text-center whitespace-nowrap">Dims (cm)</th>
                  <th className="border border-slate-300 px-2 py-1.5 text-right whitespace-nowrap">N.W. (kg)</th>
                  <th className="border border-slate-300 px-2 py-1.5 text-right whitespace-nowrap">G.W. (kg)</th>
                  <th className="border border-slate-300 px-2 py-1.5 text-right whitespace-nowrap">CBM (m³)</th>
                </tr>
              </thead>
              <tbody>
                {snapshot.packages.map((p, idx) => (
                  <tr key={`pl-${idx}`}>
                    <td className="border border-slate-300 px-2 py-1.5 align-top font-mono whitespace-nowrap">
                      #{p.carton_no_from}
                      {p.carton_no_to > p.carton_no_from ? `-${p.carton_no_to}` : ''}
                      {p.is_mixed && (
                        <span className="ml-1 rounded bg-amber-100 px-1 py-0.5 text-[9px] font-bold text-amber-800">
                          MIXED
                        </span>
                      )}
                    </td>
                    <td className="border border-slate-300 px-2 py-1.5 align-top whitespace-nowrap">
                      {p.package_count} {p.package_type}
                    </td>
                    <td className="border border-slate-300 px-2 py-1.5 align-top">
                      {p.lines.map((ln, li) => (
                        <div key={li} className={li > 0 ? 'mt-1 border-t border-slate-200 pt-1' : ''}>
                          <span className="font-semibold">{ln.sku}</span> — {ln.name_en}
                        </div>
                      ))}
                    </td>
                    <td className="border border-slate-300 px-2 py-1.5 align-top text-right tabular-nums whitespace-nowrap">
                      {p.lines.map((ln, li) => (
                        <div key={li} className={li > 0 ? 'mt-1 pt-1' : ''}>
                          {ln.qty} {ln.unit}
                        </div>
                      ))}
                    </td>
                    <td className="border border-slate-300 px-2 py-1.5 align-top text-center tabular-nums whitespace-nowrap">
                      {p.length_cm}×{p.width_cm}×{p.height_cm}
                    </td>
                    <td className="border border-slate-300 px-2 py-1.5 align-top text-right tabular-nums whitespace-nowrap">
                      {p.net_weight_kg}
                    </td>
                    <td className="border border-slate-300 px-2 py-1.5 align-top text-right tabular-nums whitespace-nowrap">
                      {p.gross_weight_kg}
                    </td>
                    <td className="border border-slate-300 px-2 py-1.5 align-top text-right font-semibold tabular-nums whitespace-nowrap">
                      {p.cbm}
                    </td>
                  </tr>
                ))}
                <tr className="bg-slate-50 font-bold text-slate-900">
                  <td className="border border-slate-300 px-2 py-1.5">TOTAL</td>
                  <td className="border border-slate-300 px-2 py-1.5 whitespace-nowrap">
                    {snapshot.totals.total_packages} PKGS
                  </td>
                  <td className="border border-slate-300 px-2 py-1.5">
                    Mixed Cartons: {snapshot.totals.mixed_carton_count}
                  </td>
                  <td className="border border-slate-300 px-2 py-1.5 text-right tabular-nums">
                    {snapshot.totals.total_packed_qty}
                  </td>
                  <td className="border border-slate-300 px-2 py-1.5" />
                  <td className="border border-slate-300 px-2 py-1.5 text-right tabular-nums">
                    {snapshot.totals.total_net_weight_kg}
                  </td>
                  <td className="border border-slate-300 px-2 py-1.5 text-right tabular-nums">
                    {snapshot.totals.total_gross_weight_kg}
                  </td>
                  <td className="border border-slate-300 px-2 py-1.5 text-right tabular-nums">
                    {snapshot.totals.total_cbm}
                  </td>
                </tr>
              </tbody>
            </table>
          )}

          {docType === 'SI' && (
            <table className="w-full border-collapse text-[11px]">
              <tbody>
                <tr>
                  <th className="w-40 border border-slate-300 bg-slate-100 px-2.5 py-2 text-left">Transport Mode</th>
                  <td className="border border-slate-300 px-2.5 py-2">{snapshot.transport_mode}</td>
                </tr>
                <tr>
                  <th className="border border-slate-300 bg-slate-100 px-2.5 py-2 text-left">Vessel / Voyage</th>
                  <td className="border border-slate-300 px-2.5 py-2">{snapshot.vessel_voyage || 'TBA'}</td>
                </tr>
                <tr>
                  <th className="border border-slate-300 bg-slate-100 px-2.5 py-2 text-left">Container / Seal No</th>
                  <td className="border border-slate-300 px-2.5 py-2 font-mono">
                    {snapshot.container_no || '—'} / {snapshot.seal_no || '—'}
                  </td>
                </tr>
                <tr>
                  <th className="border border-slate-300 bg-slate-100 px-2.5 py-2 text-left">ETD / ETA / Cutoff</th>
                  <td className="border border-slate-300 px-2.5 py-2 tabular-nums">
                    ETD: {snapshot.etd || '—'} · ETA: {snapshot.eta || '—'} · CY Cutoff: {snapshot.cutoff_date || '—'}
                  </td>
                </tr>
                <tr>
                  <th className="border border-slate-300 bg-slate-100 px-2.5 py-2 text-left">Final Destination</th>
                  <td className="border border-slate-300 px-2.5 py-2">
                    {snapshot.final_destination || snapshot.port_of_discharge} ({snapshot.destination_country})
                  </td>
                </tr>
                <tr>
                  <th className="border border-slate-300 bg-slate-100 px-2.5 py-2 text-left">Shipping Marks</th>
                  <td className="border border-slate-300 px-2.5 py-2 whitespace-pre-line font-mono text-[11px]">
                    {snapshot.shipping_marks || 'N/M'}
                  </td>
                </tr>
                <tr>
                  <th className="border border-slate-300 bg-slate-100 px-2.5 py-2 text-left">Cargo Totals</th>
                  <td className="border border-slate-300 px-2.5 py-2 font-semibold tabular-nums">
                    {snapshot.totals.total_packages} PKGS · N.W. {snapshot.totals.total_net_weight_kg} kg · G.W. {snapshot.totals.total_gross_weight_kg} kg · {snapshot.totals.total_cbm} m³
                  </td>
                </tr>
              </tbody>
            </table>
          )}

          {docType === 'PD' && (
            <table className="w-full border-collapse text-[11px]">
              <thead>
                <tr className="bg-slate-100 text-slate-700">
                  <th className="border border-slate-300 px-2 py-1.5 text-left whitespace-nowrap">Carton</th>
                  <th className="border border-slate-300 px-2 py-1.5 text-left whitespace-nowrap">Pallet / Cntr</th>
                  <th className="border border-slate-300 px-2 py-1.5 text-left whitespace-nowrap">SKU</th>
                  <th className="border border-slate-300 px-2 py-1.5 text-left">Goods</th>
                  <th className="border border-slate-300 px-2 py-1.5 text-left whitespace-nowrap">HS Code</th>
                  <th className="border border-slate-300 px-2 py-1.5 text-right whitespace-nowrap">Qty</th>
                  <th className="border border-slate-300 px-2 py-1.5 text-right whitespace-nowrap">Line N.W.</th>
                  <th className="border border-slate-300 px-2 py-1.5 text-right whitespace-nowrap">Header CBM</th>
                </tr>
              </thead>
              <tbody>
                {snapshot.packages.flatMap((p, pIdx) =>
                  p.lines.map((ln, lIdx) => (
                    <tr key={`pd-${pIdx}-${lIdx}`}>
                      <td className="border border-slate-300 px-2 py-1.5 whitespace-nowrap font-mono">
                        #{p.carton_no_from}
                        {p.carton_no_to > p.carton_no_from ? `-${p.carton_no_to}` : ''}
                      </td>
                      <td className="border border-slate-300 px-2 py-1.5 whitespace-nowrap text-[10px]">
                        {[p.pallet_no, p.container_no].filter(Boolean).join(' / ') || '—'}
                      </td>
                      <td className="border border-slate-300 px-2 py-1.5 font-medium whitespace-nowrap">
                        {ln.sku}
                      </td>
                      <td className="border border-slate-300 px-2 py-1.5">{ln.name_en}</td>
                      <td className="border border-slate-300 px-2 py-1.5 font-mono whitespace-nowrap">
                        {ln.hs_code}
                      </td>
                      <td className="border border-slate-300 px-2 py-1.5 text-right tabular-nums whitespace-nowrap">
                        {ln.qty} {ln.unit}
                      </td>
                      <td className="border border-slate-300 px-2 py-1.5 text-right tabular-nums whitespace-nowrap">
                        {ln.net_weight_kg}
                      </td>
                      <td className="border border-slate-300 px-2 py-1.5 text-right tabular-nums whitespace-nowrap">
                        {lIdx === 0 ? (
                          <span className="font-semibold">{p.cbm} m³</span>
                        ) : (
                          <span className="text-[10px] text-slate-400">(header incl.)</span>
                        )}
                      </td>
                    </tr>
                  )),
                )}
                <tr className="bg-slate-50 font-bold text-slate-900">
                  <td colSpan={5} className="border border-slate-300 px-2 py-1.5">
                    TOTAL ({snapshot.totals.total_packages} PKGS)
                  </td>
                  <td className="border border-slate-300 px-2 py-1.5 text-right tabular-nums">
                    {snapshot.totals.total_packed_qty}
                  </td>
                  <td className="border border-slate-300 px-2 py-1.5 text-right tabular-nums">
                    {snapshot.totals.total_net_weight_kg} kg
                  </td>
                  <td className="border border-slate-300 px-2 py-1.5 text-right tabular-nums">
                    {snapshot.totals.total_cbm} m³
                  </td>
                </tr>
              </tbody>
            </table>
          )}
        </div>

        {/* Visual A4 Page Boundary Indicator when multi-page */}
        {hasPageBreak && (
          <div className="no-print relative z-10 my-3 flex items-center gap-2 text-[10px] text-amber-700">
            <div className="h-px flex-1 border-t border-dashed border-amber-400" />
            <span>A4 Page Break Guide (Est. {estPages} pages)</span>
            <div className="h-px flex-1 border-t border-dashed border-amber-400" />
          </div>
        )}

        {/* Footer & Signature */}
        <div className="relative z-10 mt-5 flex flex-wrap items-end justify-between gap-4 border-t border-slate-200 pt-3 text-[10px] text-slate-600">
          <div className="max-w-md">
            <div>{snapshot.template_footer || 'Certified true and correct.'}</div>
            {snapshot.shipper?.bank_info && docType === 'CI' && (
              <div className="mt-1 text-slate-500">Bank: {snapshot.shipper.bank_info}</div>
            )}
            {snapshot.snapshot_hash && (
              <div className="mt-1 font-mono text-[9px] text-slate-400">
                Snapshot SHA-256: {snapshot.snapshot_hash.slice(0, 16)}…
              </div>
            )}
          </div>
          <div className="text-right">
            <div className="font-semibold text-slate-800">
              {snapshot.signature_label || (snapshot.is_draft ? '(Unsigned Draft)' : snapshot.shipper?.name_en)}
            </div>
            <div className="mt-4 border-t border-slate-400 pt-1 text-[10px] text-slate-500">
              Authorized Signature / Stamp
            </div>
          </div>
        </div>
      </div>
    </div>
  )
}
