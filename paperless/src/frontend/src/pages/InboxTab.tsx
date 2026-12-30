import { useState } from 'react'
import {
  AlertTriangle,
  Camera,
  FileSpreadsheet,
  FileText,
  FolderPlus,
  Layers,
  Upload,
} from 'lucide-react'
import { AppSelect } from '@/components/AppSelect'
import { DocStatusBadge, OCRBadge, SecurityBadge } from '@/components/Badges'
import { api } from '@/lib/api'
import { showToast } from '@/lib/dootask'
import { useI18n } from '@/lib/i18n'
import type { DocumentItem, DuplicateHint, Fond } from '@/lib/types'

export interface InboxTabProps {
  docs: DocumentItem[]
  fonds: Fond[]
  onRefresh: () => void
  onOpenCatalog: (doc: DocumentItem | null, mode?: 'catalog' | 'csv') => void
  onOpenDetail: (docId: string, tab?: 'overview' | 'pages') => void
}

export function InboxTab({
  docs,
  fonds,
  onRefresh,
  onOpenCatalog,
  onOpenDetail,
}: InboxTabProps) {
  const { t, locale } = useI18n()
  const [selectedFond, setSelectedFond] = useState(fonds[0]?.id ?? '')
  const [uploading, setUploading] = useState(false)
  const [dupAlert, setDupAlert] = useState<DuplicateHint | null>(null)
  const [dragActive, setDragActive] = useState(false)

  const inboxDocs = docs.filter(
    (d) => d.status === 'inbox' || d.status === 'pending_review',
  )

  const handleFiles = async (fileList: FileList | null) => {
    if (!fileList || fileList.length === 0) return
    setUploading(true)
    setDupAlert(null)
    let okCount = 0
    for (const file of Array.from(fileList)) {
      try {
        const res = await api.uploadInboxFile(
          file,
          selectedFond || fonds[0]?.id,
        )
        okCount += 1
        if (res.duplicate?.duplicate) {
          setDupAlert(res.duplicate)
        }
      } catch (err) {
        void showToast('error', `${file.name}: ${(err as Error).message}`)
      }
    }
    setUploading(false)
    if (okCount > 0) {
      void showToast(
        'success',
        locale === 'zh'
          ? `已安全收件 ${okCount} 个文件，待编目归档`
          : `Ingested ${okCount} file(s) into Inbox`,
      )
      onRefresh()
    }
  }

  return (
    <div className="space-y-4">
      {/* Upload & Capture Zone */}
      <div
        onDragOver={(e) => {
          e.preventDefault()
          setDragActive(true)
        }}
        onDragLeave={() => setDragActive(false)}
        onDrop={(e) => {
          e.preventDefault()
          setDragActive(false)
          void handleFiles(e.dataTransfer.files)
        }}
        className={`rounded-2xl bg-[var(--block)] p-5 transition-shadow ${
          dragActive ? 'ring-2 ring-inset ring-[var(--brand)]' : ''
        }`}
      >
        <div className="flex flex-col gap-4 md:flex-row md:items-center md:justify-between">
          <div className="min-w-0 space-y-1">
            <div className="flex items-center gap-2 text-sm font-semibold text-[var(--text)]">
              <Upload className="h-4 w-4 text-[var(--primary-text)]" />
              <span>{t('inboxDropTitle')}</span>
            </div>
            <p className="text-xs text-[var(--text-3)]">{t('inboxDropHint')}</p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="w-full sm:w-48">
              <AppSelect
                value={selectedFond || fonds[0]?.id || ''}
                onValueChange={setSelectedFond}
                options={fonds.map((f) => ({ value: f.id, label: f.name }))}
                placeholder={t('allFonds')}
              />
            </div>

            <label className="inline-flex h-10 md:h-8 pointer-coarse:h-10 cursor-pointer items-center gap-1.5 rounded-[10px] md:rounded-lg bg-[var(--brand)] px-3.5 text-xs font-medium text-white transition-colors pl-hover-primary whitespace-nowrap">
              <Upload className="h-3.5 w-3.5 shrink-0" />
              <span>
                {uploading ? t('loading') : t('uploadFiles')}
              </span>
              <input
                type="file"
                multiple
                accept=".pdf,.png,.jpg,.jpeg,.webp,.txt,.zip"
                className="hidden"
                disabled={uploading}
                onChange={(e) => {
                  void handleFiles(e.target.files)
                  e.target.value = ''
                }}
              />
            </label>

            <label className="inline-flex h-10 md:h-8 pointer-coarse:h-10 cursor-pointer items-center gap-1.5 rounded-[10px] md:rounded-lg bg-[var(--fill-button)] px-3 text-xs font-medium text-[var(--text)] hover:bg-[var(--fill-button-hover)] whitespace-nowrap md:hidden">
              <Camera className="h-3.5 w-3.5 shrink-0" />
              <span>{locale === 'zh' ? '拍照扫描' : 'Scan Photo'}</span>
              <input
                type="file"
                accept="image/*"
                capture="environment"
                className="hidden"
                disabled={uploading}
                onChange={(e) => {
                  void handleFiles(e.target.files)
                  e.target.value = ''
                }}
              />
            </label>

            <button
              type="button"
              onClick={() => onOpenCatalog(null, 'csv')}
              className="inline-flex h-10 md:h-8 pointer-coarse:h-10 items-center gap-1.5 rounded-[10px] md:rounded-lg bg-[var(--fill-button)] px-3 text-xs font-medium text-[var(--text)] hover:bg-[var(--fill-button-hover)] whitespace-nowrap"
            >
              <FileSpreadsheet className="h-3.5 w-3.5 shrink-0" />
              <span>{t('csvImport')}</span>
            </button>

            <button
              type="button"
              onClick={() => onOpenCatalog(null, 'catalog')}
              className="inline-flex h-10 md:h-8 pointer-coarse:h-10 items-center gap-1.5 rounded-[10px] md:rounded-lg bg-[var(--fill-button)] px-3 text-xs font-medium text-[var(--text)] hover:bg-[var(--fill-button-hover)] whitespace-nowrap"
            >
              <FolderPlus className="h-3.5 w-3.5 shrink-0" />
              <span>{t('newDoc')}</span>
            </button>
          </div>
        </div>

        {dupAlert && dupAlert.duplicate && (
          <div className="mt-4 flex items-start gap-2 rounded-xl bg-[var(--warning-soft)] p-3 text-xs text-[var(--warning-text)]">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
            <div>
              <div className="font-medium">{t('inboxDuplicateWarn')}</div>
              <div className="mt-1 flex flex-wrap gap-2">
                {dupAlert.same_hash_docs.map((d) => (
                  <button
                    key={d.id}
                    type="button"
                    onClick={() => onOpenDetail(d.id)}
                    className="underline"
                  >
                    {d.doc_no} {d.title}
                  </button>
                ))}
              </div>
            </div>
          </div>
        )}
      </div>

      {/* Pending Inbox & Pending Review Queue */}
      <div className="space-y-2.5">
        <div className="flex items-center justify-between px-1">
          <h3 className="text-xs font-semibold text-[var(--text-2)]">
            {locale === 'zh'
              ? `待整理与待复核队列 (${inboxDocs.length})`
              : `Pending Cataloging & Review (${inboxDocs.length})`}
          </h3>
        </div>

        {inboxDocs.length === 0 ? (
          <div className="flex flex-col items-center justify-center gap-2 rounded-2xl bg-[var(--block)] py-14 text-center text-xs text-[var(--text-3)]">
            <FileText className="h-8 w-8 opacity-40" />
            <span>{t('inboxEmpty')}</span>
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-3 md:grid-cols-2 lg:grid-cols-3">
            {inboxDocs.map((d) => (
              <div
                key={d.id}
                className="pl-card-hover flex flex-col justify-between gap-3 rounded-2xl bg-[var(--block)] p-4"
              >
                <div className="space-y-2">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <DocStatusBadge status={d.status} />
                    <SecurityBadge level={d.security_level} />
                    <OCRBadge
                      indexed={d.indexed_pages}
                      total={d.total_pages}
                      status={d.ocr_status}
                    />
                  </div>
                  <div>
                    <div className="font-mono text-[11px] text-[var(--text-3)]">
                      {d.doc_no} · {d.fond_name || d.legal_entity}
                    </div>
                    <h4 className="mt-0.5 line-clamp-2 text-sm font-semibold text-[var(--text)]">
                      {d.title}
                    </h4>
                  </div>
                  <div className="flex flex-wrap gap-x-3 gap-y-1 text-xs text-[var(--text-2)]">
                    <span>{d.cert_no || (locale === 'zh' ? '待填证号' : 'No cert no')}</span>
                    <span>
                      {d.cabinet_code
                        ? `${d.cabinet_code}/${d.folder_no}`
                        : locale === 'zh'
                          ? '待分配柜位'
                          : 'No cabinet slot'}
                    </span>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2 border-t border-[var(--separator)] pt-3">
                  <button
                    type="button"
                    onClick={() => onOpenCatalog(d, 'catalog')}
                    className="inline-flex h-8 flex-1 items-center justify-center gap-1.5 rounded-lg bg-[var(--brand)] px-3 text-xs font-medium text-white pl-hover-primary"
                  >
                    <Layers className="h-3.5 w-3.5" />
                    <span>{t('catalog')}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => onOpenDetail(d.id, 'pages')}
                    className="inline-flex h-8 items-center justify-center rounded-lg bg-[var(--fill-button)] px-3 text-xs font-medium text-[var(--text)] hover:bg-[var(--fill-button-hover)]"
                  >
                    {locale === 'zh' ? '页文补录' : 'OCR Text'}
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  )
}
