import { useEffect, useState } from 'react'
import {
  CheckCircle2,
  FileBadge2,
  Pencil,
  Plus,
  Printer,
  Trash2,
} from 'lucide-react'
import { AppSelect } from '@/components/AppSelect'
import { Drawer } from '@/components/Drawer'
import type { PrintableCertificate } from '@/components/PrintCertificateModal'
import { api } from '@/lib/api'
import { confirmAction, showToast } from '@/lib/dootask'
import { useLocale } from '@/lib/i18n'
import type {
  CertificatePreviewResult,
  CertificateRecord,
  CertificateTemplate,
  Employee,
} from '@/lib/types'

const TEMPLATE_VARIABLES = [
  '{{company_name}}',
  '{{name}}',
  '{{employee_no}}',
  '{{id_card}}',
  '{{department}}',
  '{{position}}',
  '{{job_level}}',
  '{{hire_date}}',
  '{{tenure}}',
  '{{monthly_salary}}',
  '{{annual_salary}}',
  '{{work_location}}',
  '{{issue_date}}',
  '{{purpose}}',
]

function formatCnDate(ymd: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(ymd)
  if (!m) return ymd
  return `${m[1]}年${Number(m[2])}月${Number(m[3])}日`
}

export function CertificatesTab({
  employees,
  templates,
  records,
  defaultCompanyName,
  preselectedEmployeeId,
  isAdmin,
  onPrint,
  onRefresh,
}: {
  employees: Array<Employee>
  templates: Array<CertificateTemplate>
  records: Array<CertificateRecord>
  defaultCompanyName: string
  preselectedEmployeeId?: string | null
  isAdmin: boolean
  onPrint: (cert: PrintableCertificate) => void
  onRefresh: () => void
}) {
  const { t } = useLocale()
  const [selectedTplId, setSelectedTplId] = useState('')
  const [selectedEmpId, setSelectedEmpId] = useState('')
  const [companyName, setCompanyName] = useState(defaultCompanyName || '本公司')
  const [purpose, setPurpose] = useState('办理个人相关事务')
  const [issueDate, setIssueDate] = useState(() =>
    new Date().toISOString().slice(0, 10),
  )
  const [maskIdCard, setMaskIdCard] = useState(false)
  const [preview, setPreview] = useState<CertificatePreviewResult | null>(null)
  const [issuing, setIssuing] = useState(false)

  // Template Drawer state
  const [tplDrawerOpen, setTplDrawerOpen] = useState(false)
  const [editingTpl, setEditingTpl] = useState<CertificateTemplate | null>(null)
  const [tplName, setTplName] = useState('')
  const [tplTitle, setTplTitle] = useState('')
  const [tplSubtitle, setTplSubtitle] = useState('')
  const [tplBody, setTplBody] = useState('')
  const [tplFooter, setTplFooter] = useState('')
  const [savingTpl, setSavingTpl] = useState(false)

  useEffect(() => {
    if (!selectedTplId && templates.length > 0) {
      setSelectedTplId(templates[0].id)
    }
  }, [templates, selectedTplId])

  useEffect(() => {
    if (preselectedEmployeeId) {
      setSelectedEmpId(preselectedEmployeeId)
    } else if (!selectedEmpId && employees.length > 0) {
      setSelectedEmpId(employees[0].id)
    }
  }, [preselectedEmployeeId, employees, selectedEmpId])

  useEffect(() => {
    if (defaultCompanyName) setCompanyName(defaultCompanyName)
  }, [defaultCompanyName])

  // Fetch live server-rendered preview whenever inputs change
  useEffect(() => {
    if (!selectedTplId || !selectedEmpId) {
      setPreview(null)
      return
    }
    let cancelled = false
    const timer = window.setTimeout(() => {
      api
        .previewCertificate({
          templateId: selectedTplId,
          employeeId: selectedEmpId,
          purpose,
          companyName,
          issueDate,
          maskIdCard,
        })
        .then((res) => {
          if (!cancelled) setPreview(res)
        })
        .catch(() => {
          // ignore transient preview error
        })
    }, 150)
    return () => {
      cancelled = true
      window.clearTimeout(timer)
    }
  }, [
    selectedTplId,
    selectedEmpId,
    purpose,
    companyName,
    issueDate,
    maskIdCard,
  ])

  function openNewTemplate() {
    setEditingTpl(null)
    setTplName('')
    setTplTitle('')
    setTplSubtitle('')
    setTplBody(
      '兹证明 {{name}}（员工工号：{{employee_no}}，证件号码：{{id_card}}）系{{company_name}}在职员工，现任 {{department}} {{position}}。\n\n本证明仅用于 {{purpose}}。\n\n特此证明。',
    )
    setTplFooter('注：本证明自开具之日起 30 日内有效。')
    setTplDrawerOpen(true)
  }

  function openEditTemplate(tpl: CertificateTemplate) {
    setEditingTpl(tpl)
    setTplName(tpl.name)
    setTplTitle(tpl.title)
    setTplSubtitle(tpl.subtitle)
    setTplBody(tpl.bodyTemplate)
    setTplFooter(tpl.footerNote)
    setTplDrawerOpen(true)
  }

  async function handleSaveTemplate(e: React.FormEvent) {
    e.preventDefault()
    if (!tplName.trim() || !tplBody.trim()) {
      await showToast('warning', t('tplName'))
      return
    }
    setSavingTpl(true)
    try {
      const payload = {
        name: tplName.trim(),
        title: tplTitle.trim() || tplName.trim(),
        subtitle: tplSubtitle.trim(),
        bodyTemplate: tplBody.trim(),
        footerNote: tplFooter.trim(),
      }
      if (editingTpl) {
        await api.updateCertTemplate(editingTpl.id, payload)
      } else {
        const res = await api.createCertTemplate(payload)
        setSelectedTplId(res.template.id)
      }
      await showToast('success', t('saveSuccess'))
      setTplDrawerOpen(false)
      onRefresh()
    } catch (err) {
      await showToast(
        'error',
        err instanceof Error ? err.message : t('actionFailed'),
      )
    } finally {
      setSavingTpl(false)
    }
  }

  async function handleDeleteTemplate(tpl: CertificateTemplate) {
    const ok = await confirmAction({
      title: t('deleteTemplateTitle'),
      content: t('deleteTemplateDesc', { name: tpl.name }),
      okType: 'danger',
    })
    if (!ok) return
    try {
      await api.deleteCertTemplate(tpl.id)
      if (selectedTplId === tpl.id) {
        setSelectedTplId(templates.find((x) => x.id !== tpl.id)?.id ?? '')
      }
      await showToast('success', t('saveSuccess'))
      onRefresh()
    } catch (err) {
      await showToast(
        'error',
        err instanceof Error ? err.message : t('actionFailed'),
      )
    }
  }

  async function handleIssue(openPrintAfter: boolean) {
    if (!selectedTplId || !selectedEmpId) return
    setIssuing(true)
    try {
      const res = await api.issueCertificate({
        templateId: selectedTplId,
        employeeId: selectedEmpId,
        purpose,
        companyName,
        issueDate,
        maskIdCard,
      })
      await showToast('success', t('certIssuedSuccess'))
      onRefresh()
      if (openPrintAfter) {
        onPrint({
          certNo: res.record.certNo,
          renderedTitle: res.record.renderedTitle,
          renderedSubtitle: res.record.renderedSubtitle,
          renderedBody: res.record.renderedBody,
          renderedFooter: res.record.renderedFooter,
          companyName: res.record.companyName,
          issueDate: res.record.issueDate,
        })
      }
    } catch (err) {
      await showToast(
        'error',
        err instanceof Error ? err.message : t('actionFailed'),
      )
    } finally {
      setIssuing(false)
    }
  }

  async function handleDeleteRecord(rec: CertificateRecord) {
    const ok = await confirmAction({
      title: t('deleteCertTitle'),
      content: t('deleteCertDesc', { no: rec.certNo }),
      okType: 'danger',
    })
    if (!ok) return
    try {
      await api.deleteCertRecord(rec.id)
      await showToast('success', t('saveSuccess'))
      onRefresh()
    } catch (err) {
      await showToast(
        'error',
        err instanceof Error ? err.message : t('actionFailed'),
      )
    }
  }

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
        {/* Left: Template Library & Parameters */}
        <div className="space-y-4 lg:col-span-5">
          {/* Template Library Card */}
          <div className="rounded-2xl bg-[var(--block)] p-4 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-sm font-semibold text-[var(--text)]">
                {t('certTemplatesTitle')}
              </h3>
              {isAdmin && (
                <button
                  type="button"
                  onClick={openNewTemplate}
                  className="inline-flex h-8 shrink-0 items-center gap-1 whitespace-nowrap rounded-lg bg-[var(--fill)] px-2.5 text-xs font-medium text-[var(--text)] rs-hover-fill"
                >
                  <Plus className="h-3.5 w-3.5" />
                  <span>{t('newTemplate')}</span>
                </button>
              )}
            </div>

            <div className="space-y-1.5">
              {templates.map((tpl) => {
                const active = tpl.id === selectedTplId
                return (
                  <div
                    key={tpl.id}
                    onClick={() => setSelectedTplId(tpl.id)}
                    className={`flex cursor-pointer items-center justify-between gap-2 rounded-xl px-3 py-2.5 transition-colors ${
                      active
                        ? 'bg-[var(--primary-soft)] text-[var(--primary-text)]'
                        : 'bg-[var(--block-2)] text-[var(--text)] rs-hover-fill'
                    }`}
                  >
                    <div className="flex min-w-0 items-center gap-2">
                      <FileBadge2 className="h-4 w-4 shrink-0" />
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5">
                          <span className="truncate text-xs font-semibold">
                            {tpl.name}
                          </span>
                          <span className="rounded-full bg-[var(--block)] px-1.5 py-0.5 text-[10px] leading-none text-[var(--text-3)]">
                            {tpl.isBuiltin ? t('builtinBadge') : t('customBadge')}
                          </span>
                        </div>
                        <div className="truncate text-[11px] opacity-75">
                          {tpl.title}
                        </div>
                      </div>
                    </div>
                    {isAdmin && (
                      <div
                        className="flex shrink-0 items-center gap-1"
                        onClick={(e) => e.stopPropagation()}
                      >
                        <button
                          type="button"
                          onClick={() => openEditTemplate(tpl)}
                          className="inline-flex h-7 w-7 items-center justify-center rounded-lg text-[var(--text-2)] hover:bg-[var(--block)]"
                          title={t('editTemplate')}
                          aria-label={t('editTemplate')}
                        >
                          <Pencil className="h-3.5 w-3.5" />
                        </button>
                        {!tpl.isBuiltin && (
                          <button
                            type="button"
                            onClick={() => void handleDeleteTemplate(tpl)}
                            className="inline-flex h-7 w-7 items-center justify-center rounded-lg text-[var(--text-3)] hover:bg-[var(--danger-soft)] hover:text-[var(--danger-text)]"
                            aria-label="Delete"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        )}
                      </div>
                    )}
                  </div>
                )
              })}
            </div>
          </div>

          {/* Generator Parameters Card */}
          <div className="rounded-2xl bg-[var(--block)] p-4 space-y-3.5">
            <h3 className="text-sm font-semibold text-[var(--text)]">
              {t('certGeneratorTitle')}
            </h3>

            <div className="space-y-1.5">
              <label className="block text-xs font-medium text-[var(--text-2)]">
                {t('selectEmployee')}
              </label>
              <AppSelect
                value={selectedEmpId}
                onValueChange={setSelectedEmpId}
                placeholder={t('selectEmployee')}
                options={employees.map((e) => ({
                  value: e.id,
                  label: `${e.name} (${e.employeeNo} · ${e.departmentName || '-'})`,
                }))}
              />
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div className="min-w-0 space-y-1.5">
                <label className="block text-xs font-medium text-[var(--text-2)]">
                  {t('certCompanyName')}
                </label>
                <input
                  type="text"
                  value={companyName}
                  onChange={(e) => setCompanyName(e.target.value)}
                  className="rs-input"
                />
              </div>
              <div className="min-w-0 space-y-1.5">
                <label className="block text-xs font-medium text-[var(--text-2)]">
                  {t('certIssueDate')}
                </label>
                <input
                  type="date"
                  value={issueDate}
                  onChange={(e) => setIssueDate(e.target.value)}
                  className="rs-input"
                />
              </div>
            </div>

            <div className="space-y-1.5">
              <label className="block text-xs font-medium text-[var(--text-2)]">
                {t('certPurpose')}
              </label>
              <input
                type="text"
                value={purpose}
                onChange={(e) => setPurpose(e.target.value)}
                placeholder={t('certPurposePlaceholder')}
                className="rs-input"
              />
            </div>

            <div className="flex items-center justify-between pt-1">
              <span className="text-xs font-medium text-[var(--text-2)]">
                {t('certMaskId')}
              </span>
              <button
                type="button"
                role="switch"
                aria-checked={maskIdCard}
                onClick={() => setMaskIdCard((v) => !v)}
                className="rs-switch"
              />
            </div>

            <div className="flex flex-wrap items-center gap-2 pt-2">
              <button
                type="button"
                disabled={!preview}
                onClick={() => {
                  if (!preview) return
                  onPrint({
                    renderedTitle: preview.renderedTitle,
                    renderedSubtitle: preview.renderedSubtitle,
                    renderedBody: preview.renderedBody,
                    renderedFooter: preview.renderedFooter,
                    companyName: preview.companyName,
                    issueDate: preview.issueDate,
                  })
                }}
                className="inline-flex h-10 md:h-8 pointer-coarse:h-10 flex-1 items-center justify-center gap-1.5 whitespace-nowrap rounded-lg bg-[var(--fill-button)] px-3.5 text-xs font-medium text-[var(--text)] rs-hover-fill disabled:opacity-50"
              >
                <Printer className="h-3.5 w-3.5" />
                <span>{t('certPrintPdf')}</span>
              </button>
              <button
                type="button"
                disabled={!preview || issuing}
                onClick={() => void handleIssue(true)}
                className="inline-flex h-10 md:h-8 pointer-coarse:h-10 flex-1 items-center justify-center gap-1.5 whitespace-nowrap rounded-lg bg-[var(--brand)] px-3.5 text-xs font-semibold text-white rs-hover-primary disabled:opacity-50"
              >
                <CheckCircle2 className="h-3.5 w-3.5" />
                <span>{issuing ? t('saving') : t('certIssueArchive')}</span>
              </button>
            </div>
          </div>
        </div>

        {/* Right: Live A4 Preview Sheet */}
        <div className="rounded-2xl bg-[var(--block)] p-4 lg:col-span-7">
          <div className="mb-3 flex items-center justify-between">
            <span className="text-xs font-semibold text-[var(--text-2)]">
              A4 {t('celebPreview')}
            </span>
            {preview && (
              <button
                type="button"
                onClick={() =>
                  onPrint({
                    renderedTitle: preview.renderedTitle,
                    renderedSubtitle: preview.renderedSubtitle,
                    renderedBody: preview.renderedBody,
                    renderedFooter: preview.renderedFooter,
                    companyName: preview.companyName,
                    issueDate: preview.issueDate,
                  })
                }
                className="inline-flex h-7 items-center gap-1 whitespace-nowrap rounded-lg bg-[var(--fill)] px-2.5 text-xs font-medium text-[var(--text)] rs-hover-fill"
              >
                <Printer className="h-3.5 w-3.5" />
                <span>{t('printNow')}</span>
              </button>
            )}
          </div>

          <div className="rounded-xl bg-[var(--block-2)] p-3 md:p-5">
            {preview ? (
              <div className="mx-auto flex min-h-[480px] max-w-[640px] flex-col justify-between rounded-lg bg-white p-6 text-[#1f2329] shadow-sm md:p-10">
                <div>
                  <div className="flex items-center justify-between border-b-2 border-[#1f2329] pb-3 text-[11px] text-[#646a73]">
                    <span className="text-xs font-bold text-[#1f2329]">
                      {preview.companyName}
                    </span>
                    <span className="font-mono">PREVIEW</span>
                  </div>
                  <div className="mt-7 text-center">
                    <h2 className="text-xl font-bold tracking-[0.2em] text-[#1f2329]">
                      {preview.renderedTitle}
                    </h2>
                    {preview.renderedSubtitle && (
                      <p className="mt-1 text-[10px] font-semibold tracking-[0.16em] text-[#646a73]">
                        {preview.renderedSubtitle}
                      </p>
                    )}
                  </div>
                  <div className="mt-7 space-y-4 text-[13px] leading-[2] text-[#1f2329]">
                    {preview.renderedBody
                      .split(/\n{2,}/)
                      .filter((p) => p.trim() !== '')
                      .map((p, i) => (
                        <p
                          key={i}
                          className="whitespace-pre-line indent-7 text-justify"
                        >
                          {p.trim()}
                        </p>
                      ))}
                  </div>
                </div>

                <div className="mt-10">
                  <div className="flex justify-end">
                    <div className="relative min-w-[180px] text-right">
                      <div className="pointer-events-none absolute -top-4 right-24 flex h-20 w-20 items-center justify-center rounded-full border-2 border-dashed border-[#d12c32]/40 text-center text-[9px] leading-tight text-[#d12c32]/60">
                        <span className="whitespace-pre-line px-1">
                          {t('officialSealBox')}
                        </span>
                      </div>
                      <div className="text-xs font-semibold text-[#1f2329]">
                        {preview.companyName}
                      </div>
                      <div className="mt-0.5 text-[11px] text-[#4b5563]">
                        人力资源部
                      </div>
                      <div className="mt-1 text-[11px] tabular-nums text-[#4b5563]">
                        {formatCnDate(preview.issueDate)}
                      </div>
                    </div>
                  </div>
                  {preview.renderedFooter && (
                    <div className="mt-8 border-t border-neutral-200 pt-2.5 text-[10px] text-[#646a73]">
                      {preview.renderedFooter}
                    </div>
                  )}
                </div>
              </div>
            ) : (
              <div className="py-20 text-center text-xs text-[var(--text-3)]">
                {t('noData')}
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Bottom: Issued Certificate Records Archive */}
      <div className="overflow-hidden rounded-2xl bg-[var(--block)]">
        <div className="flex items-center justify-between border-b border-[var(--separator)] px-4 py-3">
          <h3 className="text-sm font-semibold text-[var(--text)]">
            {t('certRecordsTitle')}
          </h3>
          <span className="inline-flex h-[18px] min-w-[18px] shrink-0 items-center justify-center rounded-full bg-[var(--fill)] px-1.5 text-[11px] font-semibold leading-none tabular-nums text-[var(--text-2)]">
            <span>{records.length}</span>
          </span>
        </div>

        {records.length === 0 ? (
          <div className="py-10 text-center text-xs text-[var(--text-3)]">
            {t('noCertRecords')}
          </div>
        ) : (
          <div className="min-w-0 overflow-x-auto">
            <table className="w-full border-collapse text-left text-xs">
              <thead>
                <tr className="border-b border-[var(--separator)] text-[var(--text-3)]">
                  <th className="whitespace-nowrap py-2.5 pr-3 pl-4 font-medium">
                    {t('certNoLabel')}
                  </th>
                  <th className="whitespace-nowrap px-3 py-2.5 font-medium">
                    {t('colEmployee')}
                  </th>
                  <th className="whitespace-nowrap px-3 py-2.5 font-medium">
                    {t('tplName')}
                  </th>
                  <th className="whitespace-nowrap px-3 py-2.5 font-medium">
                    {t('certPurpose')}
                  </th>
                  <th className="whitespace-nowrap px-3 py-2.5 font-medium">
                    {t('certIssueDate')}
                  </th>
                  <th className="whitespace-nowrap py-2.5 pr-4 pl-3 text-right font-medium">
                    {t('colActions')}
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--separator)]">
                {records.map((rec) => (
                  <tr key={rec.id} className="rs-hover-block">
                    <td className="whitespace-nowrap py-3 pr-3 pl-4 font-mono font-medium text-[var(--text)]">
                      {rec.certNo}
                    </td>
                    <td className="whitespace-nowrap px-3 py-3">
                      <span className="font-medium text-[var(--text)]">
                        {rec.employeeName}
                      </span>
                      <span className="ml-1.5 text-[var(--text-3)]">
                        {rec.departmentName}
                      </span>
                    </td>
                    <td className="whitespace-nowrap px-3 py-3 text-[var(--text-2)]">
                      {rec.templateName}
                    </td>
                    <td className="max-w-xs truncate px-3 py-3 text-[var(--text-2)]">
                      {rec.purpose}
                    </td>
                    <td className="whitespace-nowrap px-3 py-3 tabular-nums text-[var(--text-3)]">
                      {rec.issueDate}
                    </td>
                    <td className="whitespace-nowrap py-3 pr-4 pl-3 text-right">
                      <div className="inline-flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() =>
                            onPrint({
                              certNo: rec.certNo,
                              renderedTitle: rec.renderedTitle,
                              renderedSubtitle: rec.renderedSubtitle,
                              renderedBody: rec.renderedBody,
                              renderedFooter: rec.renderedFooter,
                              companyName: rec.companyName,
                              issueDate: rec.issueDate,
                            })
                          }
                          className="inline-flex h-7 items-center gap-1 whitespace-nowrap rounded-lg bg-[var(--fill)] px-2.5 text-xs font-medium text-[var(--text)] rs-hover-fill"
                        >
                          <Printer className="h-3.5 w-3.5" />
                          <span>{t('certPrintPdf')}</span>
                        </button>
                        {isAdmin && (
                          <button
                            type="button"
                            onClick={() => void handleDeleteRecord(rec)}
                            className="inline-flex h-7 w-7 items-center justify-center rounded-lg text-[var(--text-3)] hover:bg-[var(--danger-soft)] hover:text-[var(--danger-text)]"
                            aria-label="Delete"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Template Create/Edit Drawer */}
      <Drawer
        open={tplDrawerOpen}
        onOpenChange={setTplDrawerOpen}
        title={editingTpl ? t('editTemplate') : t('newTemplate')}
        sizeClassName="md:max-w-[560px]"
        zIndexClassName="z-[55]"
        footer={
          <>
            <button
              type="button"
              onClick={() => setTplDrawerOpen(false)}
              className="inline-flex h-10 md:h-8 pointer-coarse:h-10 items-center rounded-lg bg-[var(--fill-button)] px-3.5 text-xs font-medium text-[var(--text)] rs-hover-fill"
            >
              {t('cancel')}
            </button>
            <button
              type="submit"
              form="roster-tpl-form"
              disabled={savingTpl}
              className="inline-flex h-10 md:h-8 pointer-coarse:h-10 items-center rounded-lg bg-[var(--brand)] px-4 text-xs font-semibold text-white rs-hover-primary disabled:opacity-60"
            >
              {savingTpl ? t('saving') : t('save')}
            </button>
          </>
        }
      >
        <form
          id="roster-tpl-form"
          onSubmit={(e) => void handleSaveTemplate(e)}
          className="space-y-4"
        >
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="min-w-0 space-y-1">
              <label className="block text-xs font-medium text-[var(--text-2)]">
                {t('tplName')} *
              </label>
              <input
                type="text"
                required
                value={tplName}
                onChange={(e) => setTplName(e.target.value)}
                className="rs-input"
              />
            </div>
            <div className="min-w-0 space-y-1">
              <label className="block text-xs font-medium text-[var(--text-2)]">
                {t('tplTitle')}
              </label>
              <input
                type="text"
                value={tplTitle}
                onChange={(e) => setTplTitle(e.target.value)}
                className="rs-input"
              />
            </div>
          </div>

          <div className="space-y-1">
            <label className="block text-xs font-medium text-[var(--text-2)]">
              {t('tplSubtitle')}
            </label>
            <input
              type="text"
              value={tplSubtitle}
              onChange={(e) => setTplSubtitle(e.target.value)}
              placeholder="CERTIFICATE OF EMPLOYMENT"
              className="rs-input"
            />
          </div>

          <div className="space-y-1.5">
            <label className="block text-xs font-medium text-[var(--text-2)]">
              {t('tplBody')} *
            </label>
            <textarea
              required
              rows={7}
              value={tplBody}
              onChange={(e) => setTplBody(e.target.value)}
              className="rs-textarea font-mono text-xs leading-relaxed"
            />
            <div className="space-y-1.5 pt-1">
              <div className="text-[11px] text-[var(--text-3)]">
                {t('tplVarsHint')}
              </div>
              <div className="flex flex-wrap gap-1.5">
                {TEMPLATE_VARIABLES.map((v) => (
                  <button
                    key={v}
                    type="button"
                    onClick={() => setTplBody((prev) => `${prev}${v}`)}
                    className="rounded-md bg-[var(--fill)] px-2 py-1 font-mono text-[11px] text-[var(--text-2)] rs-hover-fill hover:text-[var(--primary-text)]"
                  >
                    {v}
                  </button>
                ))}
              </div>
            </div>
          </div>

          <div className="space-y-1">
            <label className="block text-xs font-medium text-[var(--text-2)]">
              {t('tplFooter')}
            </label>
            <input
              type="text"
              value={tplFooter}
              onChange={(e) => setTplFooter(e.target.value)}
              className="rs-input"
            />
          </div>
        </form>
      </Drawer>
    </div>
  )
}
