import { useEffect, useState } from 'react'
import { AlertTriangle, FileSpreadsheet, Upload } from 'lucide-react'
import { AppSelect } from '@/components/AppSelect'
import { Drawer } from '@/components/Drawer'
import { UserPickerField } from '@/components/UserPickerField'
import { api, downloadBlob } from '@/lib/api'
import { showToast } from '@/lib/dootask'
import { useI18n } from '@/lib/i18n'
import { useFrozenSnapshot } from '@/lib/use-animated-presence'
import type {
  CSVPreviewResult,
  DocStatus,
  DocumentItem,
  Fond,
  SecurityLevel,
  Template,
  UserLite,
} from '@/lib/types'

export interface CatalogDrawerProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  mode: 'catalog' | 'csv'
  editingDoc: DocumentItem | null
  fonds: Fond[]
  templates: Template[]
  onSaved: () => void
}

export function CatalogDrawer({
  open,
  onOpenChange,
  mode,
  editingDoc,
  fonds,
  templates,
  onSaved,
}: CatalogDrawerProps) {
  const { t, locale } = useI18n()
  const displayDoc = useFrozenSnapshot(editingDoc, open)
  const displayMode = useFrozenSnapshot(mode, open) ?? 'catalog'

  const [fondId, setFondId] = useState('')
  const [templateId, setTemplateId] = useState('')
  const [title, setTitle] = useState('')
  const [category, setCategory] = useState('industry_license')
  const [certNo, setCertNo] = useState('')
  const [issuer, setIssuer] = useState('')
  const [legalEntity, setLegalEntity] = useState('')
  const [owner, setOwner] = useState<UserLite | null>(null)
  const [securityLevel, setSecurityLevel] = useState<SecurityLevel>('internal')
  const [status, setStatus] = useState<DocStatus>('active')
  const [issueDate, setIssueDate] = useState('')
  const [expiryDate, setExpiryDate] = useState('')
  const [isPermanent, setIsPermanent] = useState(false)
  const [cabinetCode, setCabinetCode] = useState('')
  const [folderNo, setFolderNo] = useState('')
  const [tagsInput, setTagsInput] = useState('')
  const [totalPages, setTotalPages] = useState('1')
  const [notes, setNotes] = useState('')
  const [dupHint, setDupHint] = useState<string>('')
  const [submitting, setSubmitting] = useState(false)

  // CSV state
  const [csvName, setCsvName] = useState('')
  const [csvText, setCsvText] = useState('')
  const [csvPreview, setCsvPreview] = useState<CSVPreviewResult | null>(null)

  useEffect(() => {
    if (!open) return
    setDupHint('')
    setCsvPreview(null)
    setCsvText('')
    setCsvName('')
    if (editingDoc) {
      setFondId(editingDoc.fond_id)
      setTemplateId(editingDoc.template_id ?? '')
      setTitle(editingDoc.title)
      setCategory(editingDoc.category)
      setCertNo(editingDoc.cert_no)
      setIssuer(editingDoc.issuer)
      setLegalEntity(editingDoc.legal_entity)
      setOwner(
        editingDoc.owner_id
          ? {
              userid: editingDoc.owner_id,
              nickname: editingDoc.owner_name,
              avatar: editingDoc.owner_avatar,
            }
          : null,
      )
      setSecurityLevel(editingDoc.security_level)
      setStatus(
        editingDoc.status === 'inbox' ? 'active' : editingDoc.status,
      )
      setIssueDate(editingDoc.issue_date)
      setExpiryDate(editingDoc.expiry_date)
      setIsPermanent(editingDoc.is_permanent)
      setCabinetCode(editingDoc.cabinet_code)
      setFolderNo(editingDoc.folder_no)
      setTagsInput((editingDoc.tags ?? []).join(', '))
      setTotalPages(String(Math.max(1, editingDoc.total_pages)))
      setNotes(editingDoc.notes)
    } else {
      const defFond = fonds[0]
      setFondId(defFond?.id ?? '')
      setTemplateId('')
      setTitle('')
      setCategory('industry_license')
      setCertNo('')
      setIssuer('')
      setLegalEntity(defFond?.legal_entity ?? '')
      setOwner(null)
      setSecurityLevel('internal')
      setStatus('active')
      setIssueDate(new Date().toISOString().slice(0, 10))
      setExpiryDate('')
      setIsPermanent(false)
      setCabinetCode('')
      setFolderNo('')
      setTagsInput('')
      setTotalPages('1')
      setNotes('')
    }
  }, [open, editingDoc, fonds])

  const applyTemplate = (tid: string) => {
    setTemplateId(tid)
    const tpl = templates.find((item) => item.id === tid)
    if (tpl) {
      setCategory(tpl.category)
      setSecurityLevel(tpl.default_security_level)
    }
  }

  const checkCertDuplicate = async () => {
    const cleaned = certNo.trim()
    if (!cleaned) {
      setDupHint('')
      return
    }
    try {
      const res = await api.checkDuplicate({ cert_no: cleaned })
      const others = (res.suspected_cert_docs ?? []).filter(
        (d) => d.id !== displayDoc?.id,
      )
      if (others.length > 0) {
        setDupHint(
          others.map((d) => `${d.doc_no} ${d.title}`).join(' / '),
        )
      } else {
        setDupHint('')
      }
    } catch {
      setDupHint('')
    }
  }

  const handleSaveCatalog = async () => {
    if (!title.trim()) {
      void showToast(
        'warning',
        locale === 'zh' ? '请填写票证标题' : 'Document title is required',
      )
      return
    }
    setSubmitting(true)
    try {
      const tags = tagsInput
        .split(/[,，;；]/)
        .map((s) => s.trim())
        .filter(Boolean)

      if (displayDoc) {
        await api.updateDocument(displayDoc.id, {
          version: displayDoc.version,
          fond_id: fondId,
          title: title.trim(),
          category,
          cert_no: certNo.trim(),
          issuer: issuer.trim(),
          legal_entity: legalEntity.trim(),
          owner_id: owner?.userid,
          owner_name: owner?.nickname,
          security_level: securityLevel,
          status,
          issue_date: issueDate,
          expiry_date: isPermanent ? '' : expiryDate,
          is_permanent: isPermanent,
          cabinet_code: cabinetCode.trim(),
          folder_no: folderNo.trim(),
          tags,
          notes,
          reason: displayDoc.status === 'inbox' ? 'catalog from inbox' : 'update metadata',
        })
        void showToast(
          'success',
          locale === 'zh' ? '档案编目已保存' : 'Catalog saved',
        )
      } else {
        await api.createDocument(
          {
            fond_id: fondId,
            template_id: templateId,
            title: title.trim(),
            category,
            cert_no: certNo.trim(),
            issuer: issuer.trim(),
            legal_entity: legalEntity.trim(),
            owner_id: owner?.userid ?? 0,
            owner_name: owner?.nickname ?? '',
            security_level: securityLevel,
            status,
            issue_date: issueDate,
            expiry_date: isPermanent ? '' : expiryDate,
            is_permanent: isPermanent,
            cabinet_code: cabinetCode.trim(),
            folder_no: folderNo.trim(),
            tags,
            notes,
            total_pages: Math.max(1, Number(totalPages) || 1),
          },
          `doc-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
        )
        void showToast(
          'success',
          locale === 'zh' ? '新档案已登记入库' : 'Document registered',
        )
      }
      onSaved()
      onOpenChange(false)
    } catch (err) {
      void showToast('error', (err as Error).message)
    } finally {
      setSubmitting(false)
    }
  }

  const handleCSVFileChange = async (
    e: React.ChangeEvent<HTMLInputElement>,
  ) => {
    const f = e.target.files?.[0]
    if (!f) return
    setCsvName(f.name)
    const text = await f.text()
    setCsvText(text)
    try {
      const preview = await api.previewCSV(text)
      setCsvPreview(preview)
    } catch (err) {
      void showToast('error', (err as Error).message)
    }
  }

  const handleCommitCSV = async () => {
    if (!csvText) return
    setSubmitting(true)
    try {
      const res = await api.commitCSV(csvName || 'import.csv', csvText)
      void showToast(
        'success',
        locale === 'zh'
          ? `导入完成：新增 ${res.create_count} 条，跳过重复 ${res.duplicate_count} 条`
          : `Imported ${res.create_count} records (${res.duplicate_count} duplicates skipped)`,
      )
      onSaved()
      onOpenChange(false)
    } catch (err) {
      void showToast('error', (err as Error).message)
    } finally {
      setSubmitting(false)
    }
  }

  const drawerTitle =
    displayMode === 'csv'
      ? t('csvImport')
      : displayDoc
        ? `${t('catalog')} · ${displayDoc.doc_no}`
        : t('newDoc')

  return (
    <Drawer
      open={open}
      onOpenChange={onOpenChange}
      title={drawerTitle}
      description={
        displayMode === 'csv'
          ? locale === 'zh'
            ? '支持 UTF-8 BOM 清单预览、重复证号跳过与错误行校验'
            : 'UTF-8 BOM preview, duplicate skipping, and row validation'
          : locale === 'zh'
            ? '填写法人卷宗、证照编号、密级、有效期与柜位卷号'
            : 'Assign legal entity fond, certificate no, clearance, expiry, and cabinet slot'
      }
      footer={
        <>
          <button
            type="button"
            onClick={() => onOpenChange(false)}
            className="inline-flex h-10 md:h-8 pointer-coarse:h-10 items-center justify-center rounded-[10px] md:rounded-lg bg-[var(--fill-button)] px-4 text-xs font-medium text-[var(--text)] transition-colors hover:bg-[var(--fill-button-hover)]"
          >
            {t('cancel')}
          </button>
          {displayMode === 'csv' ? (
            <button
              type="button"
              disabled={submitting || !csvPreview || csvPreview.create_count === 0}
              onClick={handleCommitCSV}
              className="inline-flex h-10 md:h-8 pointer-coarse:h-10 items-center justify-center rounded-[10px] md:rounded-lg bg-[var(--brand)] px-4 text-xs font-medium text-white transition-colors pl-hover-primary disabled:opacity-50"
            >
              {locale === 'zh' ? '提交导入' : 'Commit Import'}
            </button>
          ) : (
            <button
              type="button"
              disabled={submitting}
              onClick={handleSaveCatalog}
              className="inline-flex h-10 md:h-8 pointer-coarse:h-10 items-center justify-center rounded-[10px] md:rounded-lg bg-[var(--brand)] px-4 text-xs font-medium text-white transition-colors pl-hover-primary disabled:opacity-50"
            >
              {t('save')}
            </button>
          )}
        </>
      }
    >
      {displayMode === 'csv' ? (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-[var(--fill-subtle)] p-3">
            <div className="flex items-center gap-2 text-xs text-[var(--text-2)]">
              <FileSpreadsheet className="h-4 w-4 text-[var(--primary-text)]" />
              <span>
                {locale === 'zh'
                  ? '下载标准 UTF-8 BOM 示例模板后填充清单'
                  : 'Download the UTF-8 BOM template and fill certificate rows'}
              </span>
            </div>
            <button
              type="button"
              onClick={() =>
                void downloadBlob(
                  '/imports/csv/template',
                  'document-vault-template.csv',
                )
              }
              className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-[var(--fill-button)] px-3 text-xs font-medium text-[var(--text)] hover:bg-[var(--fill-button-hover)]"
            >
              {locale === 'zh' ? '下载模板' : 'Template'}
            </button>
          </div>

          <label className="flex cursor-pointer flex-col items-center justify-center gap-2 rounded-xl border border-dashed border-[var(--separator)] bg-[var(--fill-subtle)] p-6 text-center transition-colors hover:border-[var(--brand)]">
            <Upload className="h-6 w-6 text-[var(--text-3)]" />
            <span className="text-sm font-medium text-[var(--text)]">
              {csvName ||
                (locale === 'zh' ? '选择 CSV 文件进行校验预览' : 'Choose CSV file to preview')}
            </span>
            <span className="text-xs text-[var(--text-3)]">
              {locale === 'zh'
                ? '单次最多 10,000 行 / 10 MB，不执行公式或宏'
                : 'Up to 10,000 rows / 10 MB; formulas and macros are ignored'}
            </span>
            <input
              type="file"
              accept=".csv,text/csv"
              className="hidden"
              onChange={handleCSVFileChange}
            />
          </label>

          {csvPreview && (
            <div className="space-y-3">
              <div className="grid grid-cols-4 gap-2 text-center">
                <div className="rounded-xl bg-[var(--fill-subtle)] p-2.5">
                  <div className="text-lg font-semibold tabular-nums text-[var(--text)]">
                    {csvPreview.total_rows}
                  </div>
                  <div className="text-[11px] text-[var(--text-3)]">
                    {locale === 'zh' ? '总行数' : 'Total'}
                  </div>
                </div>
                <div className="rounded-xl bg-[var(--primary-soft)] p-2.5">
                  <div className="text-lg font-semibold tabular-nums text-[var(--primary-text)]">
                    {csvPreview.create_count}
                  </div>
                  <div className="text-[11px] text-[var(--primary-text)]">
                    {locale === 'zh' ? '可新增' : 'Create'}
                  </div>
                </div>
                <div className="rounded-xl bg-[var(--warning-soft)] p-2.5">
                  <div className="text-lg font-semibold tabular-nums text-[var(--warning-text)]">
                    {csvPreview.duplicate_count}
                  </div>
                  <div className="text-[11px] text-[var(--warning-text)]">
                    {locale === 'zh' ? '重复跳过' : 'Duplicate'}
                  </div>
                </div>
                <div className="rounded-xl bg-[var(--danger-soft)] p-2.5">
                  <div className="text-lg font-semibold tabular-nums text-[var(--danger-text)]">
                    {csvPreview.error_count}
                  </div>
                  <div className="text-[11px] text-[var(--danger-text)]">
                    {locale === 'zh' ? '校验错误' : 'Errors'}
                  </div>
                </div>
              </div>

              <div className="max-h-72 overflow-y-auto divide-y divide-[var(--separator)]">
                {csvPreview.rows.slice(0, 50).map((row) => (
                  <div
                    key={row.row_num}
                    className="flex items-start justify-between gap-2 py-2 text-xs"
                  >
                    <div className="min-w-0 flex-1">
                      <div className="truncate font-medium text-[var(--text)]">
                        #{row.row_num} {row.title || '—'}
                      </div>
                      <div className="truncate text-[var(--text-3)]">
                        {row.cert_no || '—'} · {row.security_level} ·{' '}
                        {row.expiry_date || t('permanent')}
                      </div>
                      {row.error && (
                        <div className="mt-0.5 text-[var(--danger-text)]">
                          {row.error}
                        </div>
                      )}
                    </div>
                    <span
                      className={`shrink-0 rounded-full px-2 py-0.5 text-[11px] font-medium ${
                        row.action === 'create'
                          ? 'bg-[var(--primary-soft)] text-[var(--primary-text)]'
                          : row.action === 'duplicate'
                            ? 'bg-[var(--warning-soft)] text-[var(--warning-text)]'
                            : 'bg-[var(--danger-soft)] text-[var(--danger-text)]'
                      }`}
                    >
                      {row.action}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      ) : (
        <div className="space-y-4">
          {!displayDoc && templates.length > 0 && (
            <div>
              <label className="mb-1.5 block text-xs font-medium text-[var(--text-2)]">
                {locale === 'zh' ? '快速套用类别模板' : 'Category Template'}
              </label>
              <AppSelect
                value={templateId}
                onValueChange={applyTemplate}
                placeholder={locale === 'zh' ? '可选：选择模板' : 'Optional: pick template'}
                options={[
                  { value: '', label: locale === 'zh' ? '不套用模板' : 'No template' },
                  ...templates.map((tpl) => ({
                    value: tpl.id,
                    label: `${tpl.name} (${tpl.code})`,
                  })),
                ]}
              />
            </div>
          )}

          <div>
            <label className="mb-1.5 block text-xs font-medium text-[var(--text-2)]">
              {locale === 'zh' ? '票证标题 *' : 'Document Title *'}
            </label>
            <input
              type="text"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder={
                locale === 'zh'
                  ? '例如：营业执照（正副本）或 ISO 9001 体系证书'
                  : 'e.g. Corporate Business License or ISO 9001 Certificate'
              }
              className="pl-input"
            />
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1.5 block text-xs font-medium text-[var(--text-2)]">
                {locale === 'zh' ? '所属法人卷宗 *' : 'Legal Entity Fond *'}
              </label>
              <AppSelect
                value={fondId}
                onValueChange={(v) => {
                  setFondId(v)
                  const f = fonds.find((item) => item.id === v)
                  if (f && !legalEntity) setLegalEntity(f.legal_entity)
                }}
                options={fonds.map((f) => ({ value: f.id, label: f.name }))}
                placeholder={t('allFonds')}
              />
            </div>
            <div>
              <label className="mb-1.5 block text-xs font-medium text-[var(--text-2)]">
                {locale === 'zh' ? '票证类别' : 'Category'}
              </label>
              <AppSelect
                value={category}
                onValueChange={setCategory}
                options={[
                  { value: 'business_license', label: t('cat_business_license') },
                  { value: 'iso_cert', label: t('cat_iso_cert') },
                  { value: 'industry_license', label: t('cat_industry_license') },
                  { value: 'ip_secret', label: t('cat_ip_secret') },
                  { value: 'other', label: t('cat_other') },
                ]}
              />
            </div>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1.5 block text-xs font-medium text-[var(--text-2)]">
                {locale === 'zh' ? '证照编号' : 'Certificate No.'}
              </label>
              <input
                type="text"
                value={certNo}
                onChange={(e) => setCertNo(e.target.value)}
                onBlur={() => void checkCertDuplicate()}
                placeholder="91310115MA1K..."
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
                placeholder={locale === 'zh' ? '市场监督管理局 / 认证中心' : 'Authority / Registry'}
                className="pl-input"
              />
            </div>
          </div>

          {dupHint && (
            <div className="flex items-start gap-2 rounded-xl bg-[var(--warning-soft)] p-3 text-xs text-[var(--warning-text)]">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
              <div>
                <div className="font-medium">{t('inboxDuplicateWarn')}</div>
                <div className="mt-0.5 opacity-90">{dupHint}</div>
              </div>
            </div>
          )}

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1.5 block text-xs font-medium text-[var(--text-2)]">
                {locale === 'zh' ? '法人主体' : 'Legal Entity'}
              </label>
              <input
                type="text"
                value={legalEntity}
                onChange={(e) => setLegalEntity(e.target.value)}
                className="pl-input"
              />
            </div>
            <div>
              <label className="mb-1.5 block text-xs font-medium text-[var(--text-2)]">
                {locale === 'zh' ? '续证责任人' : 'Owner'}
              </label>
              <UserPickerField
                value={owner}
                onChange={setOwner}
                placeholder={locale === 'zh' ? '选择责任人' : 'Select owner'}
                title={locale === 'zh' ? '选择续证责任人' : 'Select Owner'}
              />
            </div>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1.5 block text-xs font-medium text-[var(--text-2)]">
                {locale === 'zh' ? '密级' : 'Security Clearance'}
              </label>
              <AppSelect
                value={securityLevel}
                onValueChange={(v) => setSecurityLevel(v as SecurityLevel)}
                options={[
                  { value: 'public', label: t('sec_public') },
                  { value: 'internal', label: t('sec_internal') },
                  { value: 'confidential', label: t('sec_confidential') },
                  { value: 'secret', label: t('sec_secret') },
                ]}
              />
            </div>
            <div>
              <label className="mb-1.5 block text-xs font-medium text-[var(--text-2)]">
                {locale === 'zh' ? '归档状态' : 'Archive Status'}
              </label>
              <AppSelect
                value={status}
                onValueChange={(v) => setStatus(v as DocStatus)}
                options={[
                  { value: 'inbox', label: t('status_inbox') },
                  { value: 'pending_review', label: t('status_pending_review') },
                  { value: 'active', label: t('status_active') },
                  { value: 'expired', label: t('status_expired') },
                ]}
              />
            </div>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="min-w-0">
              <label className="mb-1.5 block text-xs font-medium text-[var(--text-2)]">
                {locale === 'zh' ? '签发日期' : 'Issue Date'}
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
                  {locale === 'zh' ? '有效期至' : 'Expiry Date'}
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

          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
            <div>
              <label className="mb-1.5 block text-xs font-medium text-[var(--text-2)]">
                {locale === 'zh' ? '实体柜位' : 'Cabinet'}
              </label>
              <input
                type="text"
                value={cabinetCode}
                onChange={(e) => setCabinetCode(e.target.value)}
                placeholder="A-01"
                className="pl-input"
              />
            </div>
            <div>
              <label className="mb-1.5 block text-xs font-medium text-[var(--text-2)]">
                {locale === 'zh' ? '卷盒编号' : 'Folder No.'}
              </label>
              <input
                type="text"
                value={folderNo}
                onChange={(e) => setFolderNo(e.target.value)}
                placeholder="F-001"
                className="pl-input"
              />
            </div>
            {!displayDoc && (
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
            )}
          </div>

          <div>
            <label className="mb-1.5 block text-xs font-medium text-[var(--text-2)]">
              {locale === 'zh' ? '标签（逗号分隔）' : 'Tags (comma separated)'}
            </label>
            <input
              type="text"
              value={tagsInput}
              onChange={(e) => setTagsInput(e.target.value)}
              placeholder={locale === 'zh' ? '招投标必备, 年检核心' : 'bidding, compliance'}
              className="pl-input"
            />
          </div>

          <div>
            <label className="mb-1.5 block text-xs font-medium text-[var(--text-2)]">
              {locale === 'zh' ? '归档备注' : 'Notes'}
            </label>
            <textarea
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              rows={3}
              className="pl-textarea"
            />
          </div>
        </div>
      )}
    </Drawer>
  )
}
