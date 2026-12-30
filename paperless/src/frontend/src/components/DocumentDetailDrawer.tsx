import { useCallback, useEffect, useState } from 'react'
import {
  AlertTriangle,
  CalendarClock,
  CheckCircle2,
  Download,
  ExternalLink,
  FileText,
  History,
  KeyRound,
  Lock,
  Package,
  RefreshCw,
  Share2,
  ShieldAlert,
  Trash2,
  Upload,
  UserCheck,
} from 'lucide-react'
import {
  CustodyBadge,
  DocStatusBadge,
  ExpiryBadge,
  OCRBadge,
  SecurityBadge,
} from '@/components/Badges'
import { Drawer } from '@/components/Drawer'
import { UserPickerField } from '@/components/UserPickerField'
import { api, downloadBlob, fetchFilePreviewBlobUrl } from '@/lib/api'
import {
  confirmAction,
  createRenewalTaskSafe,
  openUserCardSafe,
  showToast,
} from '@/lib/dootask'
import { useI18n, type I18nKey } from '@/lib/i18n'
import { useFrozenSnapshot } from '@/lib/use-animated-presence'
import type { DocumentDetail, DocumentItem, UserLite } from '@/lib/types'

export interface DocumentDetailDrawerProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  docId: string | null
  initialTab?: 'overview' | 'pages' | 'history' | 'governance'
  initialPage?: number
  onChanged: () => void
  onOpenEdit: (doc: DocumentItem) => void
  onOpenRenewal: (doc: DocumentItem) => void
  onOpenLoan: (doc: DocumentItem, mode: 'physical' | 'electronic') => void
  onOpenShare: (doc: DocumentItem) => void
}

export function DocumentDetailDrawer({
  open,
  onOpenChange,
  docId,
  initialTab = 'overview',
  initialPage = 1,
  onChanged,
  onOpenEdit,
  onOpenRenewal,
  onOpenLoan,
  onOpenShare,
}: DocumentDetailDrawerProps) {
  const { t, locale } = useI18n()
  const activeDocId = useFrozenSnapshot(docId, open)

  const [detail, setDetail] = useState<DocumentDetail | null>(null)
  const [loading, setLoading] = useState(false)
  const [subTab, setSubTab] = useState<
    'overview' | 'pages' | 'history' | 'governance'
  >(initialTab)
  const [selectedPageNo, setSelectedPageNo] = useState<number>(initialPage)
  const [pageDraft, setPageDraft] = useState('')
  const [pageSource, setPageSource] = useState<'manual' | 'ocr_local' | 'pdf_text'>('manual')
  const [savingPage, setSavingPage] = useState(false)
  const [previewUrl, setPreviewUrl] = useState<string>('')

  // Governance sub-forms
  const [holdReason, setHoldReason] = useState('')
  const [holdUntil, setHoldUntil] = useState('')
  const [destroyApprover, setDestroyApprover] = useState<UserLite | null>(null)
  const [destroyReason, setDestroyReason] = useState('')
  const [transferUser, setTransferUser] = useState<UserLite | null>(null)
  const [transferReason, setTransferReason] = useState('')

  const loadDetail = useCallback(async (id: string) => {
    setLoading(true)
    try {
      const res = await api.getDocument(id)
      setDetail(res)
    } catch (err) {
      void showToast('error', (err as Error).message)
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    if (!open || !docId) return
    setSubTab(initialTab)
    setSelectedPageNo(initialPage || 1)
    setHoldReason('')
    setHoldUntil('')
    setDestroyApprover(null)
    setDestroyReason('')
    setTransferUser(null)
    setTransferReason('')
    void loadDetail(docId)
  }, [open, docId, initialTab, initialPage, loadDetail])

  // Sync page draft whenever selected page or detail changes
  useEffect(() => {
    if (!detail) return
    const pg =
      detail.pages.find((p) => p.page_no === selectedPageNo) ?? detail.pages[0]
    if (pg) {
      setPageDraft(pg.text_content)
      setPageSource(
        pg.source === 'pdf_text' || pg.source === 'ocr_local'
          ? pg.source
          : 'manual',
      )
    }
  }, [detail, selectedPageNo])

  // Load preview blob URL for primary file
  useEffect(() => {
    let revoked = false
    let objectUrl = ''
    if (!open || !detail || detail.files.length === 0) {
      setPreviewUrl('')
      return
    }
    const primary = detail.files[0]
    fetchFilePreviewBlobUrl(primary.id)
      .then((u) => {
        if (revoked) {
          URL.revokeObjectURL(u)
          return
        }
        objectUrl = u
        setPreviewUrl(u)
      })
      .catch(() => setPreviewUrl(''))
    return () => {
      revoked = true
      if (objectUrl) URL.revokeObjectURL(objectUrl)
    }
  }, [open, detail])

  const doc = detail?.document ?? null

  const handleSavePage = async () => {
    if (!doc) return
    setSavingPage(true)
    try {
      const res = await api.savePageText(
        doc.current_revision_id,
        selectedPageNo,
        {
          source: pageSource,
          text_content: pageDraft,
        },
      )
      void showToast(
        'success',
        locale === 'zh'
          ? `第 ${selectedPageNo} 页已保存并重建索引（${res.indexed_pages}/${res.total_pages}）`
          : `Page ${selectedPageNo} saved & reindexed (${res.indexed_pages}/${res.total_pages})`,
      )
      await loadDetail(doc.id)
      onChanged()
    } catch (err) {
      void showToast('error', (err as Error).message)
    } finally {
      setSavingPage(false)
    }
  }

  const handleReindex = async () => {
    if (!doc) return
    try {
      const res = await api.reindexRevision(doc.current_revision_id)
      void showToast(
        'success',
        locale === 'zh'
          ? `索引已重建（${res.indexed_pages}/${res.total_pages} 页）`
          : `Index rebuilt (${res.indexed_pages}/${res.total_pages} pages)`,
      )
      await loadDetail(doc.id)
      onChanged()
    } catch (err) {
      void showToast('error', (err as Error).message)
    }
  }

  const handleImportTxt = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const f = e.target.files?.[0]
    if (!f) return
    const txt = await f.text()
    setPageDraft(txt)
    setPageSource('ocr_local')
    void showToast(
      'info',
      locale === 'zh'
        ? '已导入本地识别文本，点击保存以重建索引'
        : 'Local OCR text loaded; click Save to rebuild index',
    )
    e.target.value = ''
  }

  const handleCreateRenewalTask = async () => {
    if (!doc) return
    const deepLink = `${window.location.origin}/apps/paperless/?doc=${doc.id}`
    const taskRes = await createRenewalTaskSafe({
      docNo: doc.doc_no,
      title: doc.title,
      certNo: doc.cert_no,
      expiryDate: doc.expiry_date,
      legalEntity: doc.legal_entity,
      deepLink,
      owner: doc.owner_id > 0 ? [doc.owner_id] : undefined,
    })
    if (!taskRes) {
      void showToast(
        'warning',
        locale === 'zh'
          ? '未创建任务（已取消或当前非工作台宿主环境）'
          : 'No task created (cancelled or standalone mode)',
      )
      return
    }
    try {
      await api.linkRenewalTask(doc.id, taskRes.taskId)
      void showToast(
        'success',
        locale === 'zh'
          ? `已关联续证任务 #${taskRes.taskId}`
          : `Linked renewal task #${taskRes.taskId}`,
      )
      await loadDetail(doc.id)
      onChanged()
    } catch (err) {
      void showToast('error', (err as Error).message)
    }
  }

  const handlePlaceHold = async () => {
    if (!doc || !holdReason.trim()) return
    try {
      await api.createHold(doc.id, holdReason.trim(), holdUntil)
      setHoldReason('')
      setHoldUntil('')
      void showToast(
        'success',
        locale === 'zh' ? '保留冻结已生效' : 'Retention hold placed',
      )
      await loadDetail(doc.id)
      onChanged()
    } catch (err) {
      void showToast('error', (err as Error).message)
    }
  }

  const handleReleaseHold = async (holdId: string) => {
    if (!doc) return
    const ok = await confirmAction({
      title: t('releaseHold'),
      content:
        locale === 'zh'
          ? '解除该保留冻结后，若无其他生效冻结项，档案将恢复可销毁状态。确认解除？'
          : 'Releasing this retention hold removes its destruction block. Proceed?',
      okType: 'warning',
    })
    if (!ok) return
    try {
      await api.releaseHold(holdId, 'manual release')
      void showToast(
        'success',
        locale === 'zh' ? '保留冻结已解除' : 'Retention hold released',
      )
      await loadDetail(doc.id)
      onChanged()
    } catch (err) {
      void showToast('error', (err as Error).message)
    }
  }

  const handleDestroy = async () => {
    if (!doc) return
    if (!destroyApprover?.userid || !destroyReason.trim()) {
      void showToast(
        'warning',
        locale === 'zh'
          ? '销毁必须指定独立审批人并填写原因'
          : 'Independent approver and reason are required',
      )
      return
    }
    const ok = await confirmAction({
      title: t('destroyArchive'),
      content:
        locale === 'zh'
          ? `确认销毁 ${doc.doc_no}（${doc.title}）的纸质原件并封存档案？该操作将撤销全部外部分享且不可逆。`
          : `Destroy physical original and archive ${doc.doc_no}? All external shares will be revoked.`,
      okType: 'danger',
    })
    if (!ok) return
    try {
      await api.destroyDocument(doc.id, {
        approver_id: destroyApprover.userid,
        approver_name: destroyApprover.nickname,
        reason: destroyReason.trim(),
      })
      void showToast(
        'success',
        locale === 'zh' ? '档案原件销毁已完成并封存' : 'Document destroyed and archived',
      )
      await loadDetail(doc.id)
      onChanged()
    } catch (err) {
      void showToast('error', (err as Error).message)
    }
  }

  const handleTransferOwner = async () => {
    if (!doc || !transferUser?.userid) return
    try {
      await api.transferOwner(doc.id, {
        owner_id: transferUser.userid,
        owner_name: transferUser.nickname,
        reason: transferReason.trim() || 'owner handover',
      })
      setTransferUser(null)
      setTransferReason('')
      void showToast(
        'success',
        locale === 'zh' ? '续证责任人已转交' : 'Owner transferred',
      )
      await loadDetail(doc.id)
      onChanged()
    } catch (err) {
      void showToast('error', (err as Error).message)
    }
  }

  const handleMergeCopy = async () => {
    if (!doc) return
    const order = Array.from({ length: Math.max(1, doc.total_pages) }, (_, i) => i + 1)
    try {
      await api.mergeArchiveCopy({ document_id: doc.id, page_order: order })
      void showToast(
        'success',
        locale === 'zh'
          ? '已按当前页序生成只读归档合并副本（原件保持不变）'
          : 'Merged archive copy generated (original remains read-only)',
      )
      await loadDetail(doc.id)
    } catch (err) {
      void showToast('error', (err as Error).message)
    }
  }

  const subTabs: Array<{
    key: 'overview' | 'pages' | 'history' | 'governance'
    label: string
  }> = [
    { key: 'overview', label: t('tabOverview') },
    {
      key: 'pages',
      label: `${t('tabPages')} (${doc?.indexed_pages ?? 0}/${Math.max(1, doc?.total_pages ?? 1)})`,
    },
    { key: 'history', label: t('tabHistory') },
    { key: 'governance', label: t('tabGovernance') },
  ]

  return (
    <Drawer
      open={open}
      onOpenChange={onOpenChange}
      sizeClassName="md:max-w-[780px]"
      title={doc ? `${doc.doc_no} · ${doc.title}` : activeDocId ?? t('detail')}
      description={
        doc
          ? `${doc.fond_name || doc.legal_entity} · ${doc.cert_no || '—'}`
          : undefined
      }
      footer={
        doc && (
          <div className="flex w-full flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-1.5">
              {detail?.can_edit && (
                <>
                  <button
                    type="button"
                    onClick={() => onOpenEdit(doc)}
                    className="inline-flex h-8 items-center gap-1 rounded-lg bg-[var(--fill-button)] px-2.5 text-xs font-medium text-[var(--text)] hover:bg-[var(--fill-button-hover)]"
                  >
                    {t('edit')}
                  </button>
                  <button
                    type="button"
                    onClick={() => onOpenRenewal(doc)}
                    className="inline-flex h-8 items-center gap-1 rounded-lg bg-[var(--primary-soft)] px-2.5 text-xs font-medium text-[var(--primary-text)] hover:bg-[var(--primary-soft-hover)]"
                  >
                    <RefreshCw className="h-3.5 w-3.5" />
                    <span>{t('renewRevision')}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => onOpenLoan(doc, 'physical')}
                    className="inline-flex h-8 items-center gap-1 rounded-lg bg-[var(--fill-button)] px-2.5 text-xs font-medium text-[var(--text)] hover:bg-[var(--fill-button-hover)]"
                  >
                    <Package className="h-3.5 w-3.5" />
                    <span>{t('checkoutPhysical')}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => onOpenLoan(doc, 'electronic')}
                    className="inline-flex h-8 items-center gap-1 rounded-lg bg-[var(--fill-button)] px-2.5 text-xs font-medium text-[var(--text)] hover:bg-[var(--fill-button-hover)]"
                  >
                    <KeyRound className="h-3.5 w-3.5" />
                    <span>{t('grantElectronic')}</span>
                  </button>
                </>
              )}
              <button
                type="button"
                onClick={() => onOpenShare(doc)}
                className="inline-flex h-8 items-center gap-1 rounded-lg bg-[var(--fill-button)] px-2.5 text-xs font-medium text-[var(--text)] hover:bg-[var(--fill-button-hover)]"
              >
                <Share2 className="h-3.5 w-3.5" />
                <span>{t('externalShare')}</span>
              </button>
            </div>
            <button
              type="button"
              onClick={() => void handleCreateRenewalTask()}
              className="inline-flex h-8 items-center gap-1 rounded-lg bg-[var(--brand)] px-3 text-xs font-medium text-white pl-hover-primary"
            >
              <CalendarClock className="h-3.5 w-3.5" />
              <span>{t('createRenewalTask')}</span>
            </button>
          </div>
        )
      }
    >
      {loading && !detail ? (
        <div className="space-y-3 py-8 text-center text-xs text-[var(--text-3)]">
          {t('loading')}
        </div>
      ) : !doc || !detail ? (
        <div className="py-8 text-center text-xs text-[var(--text-3)]">
          {t('empty')}
        </div>
      ) : (
        <div className="space-y-4">
          {/* Status bar */}
          <div className="flex flex-wrap items-center gap-2">
            <DocStatusBadge status={doc.status} />
            <SecurityBadge level={doc.security_level} />
            <CustodyBadge status={doc.custody_status} />
            <OCRBadge
              indexed={doc.indexed_pages}
              total={doc.total_pages}
              status={doc.ocr_status}
            />
            <ExpiryBadge
              expiryDate={doc.expiry_date}
              isPermanent={doc.is_permanent}
              daysUntilExpiry={doc.days_until_expiry}
            />
            {doc.active_hold_count > 0 && (
              <span className="inline-flex items-center gap-1 rounded-full bg-[var(--danger-soft)] px-2 py-0.5 text-[11px] font-medium text-[var(--danger-text)]">
                <Lock className="h-3 w-3" />
                <span>
                  {locale === 'zh'
                    ? `保留冻结 (${doc.active_hold_count})`
                    : `Hold (${doc.active_hold_count})`}
                </span>
              </span>
            )}
          </div>

          {/* Segmented Sub-tabs */}
          <div className="inline-flex max-w-full overflow-x-auto rounded-[12px] bg-[var(--fill)] p-0.5 pl-no-scrollbar">
            {subTabs.map((item) => {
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
                  style={active ? { boxShadow: 'var(--segment-shadow)' } : undefined}
                >
                  {item.label}
                </button>
              )
            })}
          </div>

          {/* Tab 1: Dual-pane Preview + Metadata */}
          {subTab === 'overview' && (
            <div className="grid grid-cols-1 gap-5 md:grid-cols-12">
              {/* Left: Watermarked preview & files */}
              <div className="space-y-3 md:col-span-6">
                <div className="relative overflow-hidden rounded-xl bg-[var(--block-2)] p-4">
                  <div className="pl-watermark-overlay" aria-hidden="true">
                    {Array.from({ length: 6 }).map((_, idx) => (
                      <div
                        key={idx}
                        className="-rotate-24 whitespace-nowrap text-xs font-semibold text-[var(--text)]"
                      >
                        {doc.doc_no} · {doc.owner_name} ·{' '}
                        {new Date().toISOString().slice(0, 10)}
                      </div>
                    ))}
                  </div>
                  <div className="relative z-[1] space-y-2.5">
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-medium text-[var(--text-2)]">
                        {locale === 'zh' ? '归档副本预览' : 'Archived Copy Preview'}
                      </span>
                      {detail.files[0] && detail.can_download && (
                        <button
                          type="button"
                          onClick={() =>
                            void downloadBlob(
                              `/files/${detail.files[0].id}/download`,
                              detail.files[0].orig_name,
                            )
                          }
                          className="inline-flex h-7 items-center gap-1 rounded-lg bg-[var(--fill-button)] px-2 text-xs font-medium text-[var(--text)] hover:bg-[var(--fill-button-hover)]"
                        >
                          <Download className="h-3.5 w-3.5" />
                          <span>{t('download')}</span>
                        </button>
                      )}
                    </div>

                    {previewUrl && detail.files[0]?.mime_type.startsWith('image/') ? (
                      <img
                        src={previewUrl}
                        alt={doc.title}
                        className="max-h-64 w-full rounded-lg object-contain bg-white"
                      />
                    ) : previewUrl && detail.files[0]?.mime_type === 'application/pdf' ? (
                      <iframe
                        src={previewUrl}
                        title={doc.title}
                        className="h-64 w-full rounded-lg border-0 bg-white"
                      />
                    ) : (
                      <div className="flex h-44 flex-col items-center justify-center gap-2 rounded-lg bg-[var(--fill-subtle)] text-xs text-[var(--text-3)]">
                        <FileText className="h-8 w-8 opacity-50" />
                        <span>
                          {detail.files[0]?.orig_name ??
                            (locale === 'zh'
                              ? '尚未上传扫描件'
                              : 'No scan file attached')}
                        </span>
                      </div>
                    )}

                    {doc.indexed_pages < doc.total_pages && (
                      <button
                        type="button"
                        onClick={() => setSubTab('pages')}
                        className="flex w-full items-center justify-between gap-2 rounded-lg bg-[var(--warning-soft)] px-3 py-2 text-left text-xs text-[var(--warning-text)]"
                      >
                        <span>
                          {t('noTextScanHint', {
                            indexed: doc.indexed_pages,
                            total: doc.total_pages,
                          })}
                        </span>
                        <ExternalLink className="h-3.5 w-3.5 shrink-0" />
                      </button>
                    )}
                  </div>
                </div>

                {/* Attached Files List */}
                <div className="space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-medium text-[var(--text-2)]">
                      {locale === 'zh'
                        ? `关联文件 (${detail.files.length})`
                        : `Files (${detail.files.length})`}
                    </span>
                    {detail.can_edit && detail.files.length > 0 && (
                      <button
                        type="button"
                        onClick={() => void handleMergeCopy()}
                        className="text-xs font-medium text-[var(--primary-text)] hover:underline"
                      >
                        {t('inboxMergeBtn')}
                      </button>
                    )}
                  </div>
                  <div className="divide-y divide-[var(--separator)] rounded-xl bg-[var(--fill-subtle)] px-3">
                    {detail.files.length === 0 ? (
                      <div className="py-3 text-xs text-[var(--text-3)]">—</div>
                    ) : (
                      detail.files.map((f) => (
                        <div
                          key={f.id}
                          className="flex items-center justify-between gap-2 py-2 text-xs"
                        >
                          <div className="min-w-0 flex-1">
                            <div className="truncate font-medium text-[var(--text)]">
                              {f.orig_name}
                            </div>
                            <div className="truncate font-mono text-[11px] text-[var(--text-3)]">
                              SHA256 {f.sha256.slice(0, 12)} ·{' '}
                              {(f.size_bytes / 1024).toFixed(1)} KB ·{' '}
                              {f.is_merged_archive
                                ? locale === 'zh'
                                  ? '合并归档副本'
                                  : 'Merged Copy'
                                : locale === 'zh'
                                  ? '原件只读'
                                  : 'Original Read-Only'}
                            </div>
                          </div>
                          {detail.can_download && (
                            <button
                              type="button"
                              onClick={() =>
                                void downloadBlob(
                                  `/files/${f.id}/download`,
                                  f.orig_name,
                                )
                              }
                              className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-lg text-[var(--text-2)] pl-hover-fill"
                              aria-label="Download"
                            >
                              <Download className="h-3.5 w-3.5" />
                            </button>
                          )}
                        </div>
                      ))
                    )}
                  </div>
                </div>
              </div>

              {/* Right: Structured metadata fields */}
              <div className="space-y-3 md:col-span-6">
                <dl className="grid grid-cols-2 gap-x-4 gap-y-3 text-xs">
                  <div>
                    <dt className="text-[var(--text-3)]">
                      {locale === 'zh' ? '档案编号' : 'Doc No.'}
                    </dt>
                    <dd className="mt-0.5 font-mono font-medium text-[var(--text)]">
                      {doc.doc_no}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-[var(--text-3)]">
                      {locale === 'zh' ? '证照编号' : 'Certificate No.'}
                    </dt>
                    <dd className="mt-0.5 font-mono font-medium text-[var(--text)] break-all">
                      {doc.cert_no || '—'}
                    </dd>
                  </div>
                  <div className="col-span-2">
                    <dt className="text-[var(--text-3)]">
                      {locale === 'zh' ? '法人主体 / 卷宗' : 'Entity / Fond'}
                    </dt>
                    <dd className="mt-0.5 font-medium text-[var(--text)]">
                      {doc.legal_entity} ({doc.fond_name})
                    </dd>
                  </div>
                  <div className="col-span-2">
                    <dt className="text-[var(--text-3)]">
                      {locale === 'zh' ? '颁发机关' : 'Issuing Authority'}
                    </dt>
                    <dd className="mt-0.5 text-[var(--text)]">
                      {doc.issuer || '—'}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-[var(--text-3)]">
                      {locale === 'zh' ? '签发日期' : 'Issue Date'}
                    </dt>
                    <dd className="mt-0.5 tabular-nums text-[var(--text)]">
                      {doc.issue_date || '—'}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-[var(--text-3)]">
                      {locale === 'zh' ? '到期日期' : 'Expiry Date'}
                    </dt>
                    <dd className="mt-0.5 tabular-nums text-[var(--text)]">
                      {doc.is_permanent ? t('permanent') : doc.expiry_date || '—'}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-[var(--text-3)]">
                      {locale === 'zh' ? '实体柜位 / 卷号' : 'Cabinet / Folder'}
                    </dt>
                    <dd className="mt-0.5 font-mono text-[var(--text)]">
                      {doc.cabinet_code || '—'} / {doc.folder_no || '—'}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-[var(--text-3)]">
                      {locale === 'zh' ? '续证责任人' : 'Owner'}
                    </dt>
                    <dd className="mt-0.5">
                      <button
                        type="button"
                        onClick={() => void openUserCardSafe(doc.owner_id)}
                        className="font-medium text-[var(--primary-text)] hover:underline"
                      >
                        {doc.owner_name || '—'}
                      </button>
                    </dd>
                  </div>
                  <div className="col-span-2">
                    <dt className="text-[var(--text-3)]">
                      {locale === 'zh' ? '标签' : 'Tags'}
                    </dt>
                    <dd className="mt-1 flex flex-wrap gap-1.5">
                      {(doc.tags ?? []).length === 0 ? (
                        <span className="text-[var(--text-3)]">—</span>
                      ) : (
                        doc.tags.map((tg) => (
                          <span
                            key={tg}
                            className="rounded-full bg-[var(--fill)] px-2 py-0.5 text-[11px] text-[var(--text-2)]"
                          >
                            {tg}
                          </span>
                        ))
                      )}
                    </dd>
                  </div>
                  {doc.notes && (
                    <div className="col-span-2">
                      <dt className="text-[var(--text-3)]">
                        {locale === 'zh' ? '备注' : 'Notes'}
                      </dt>
                      <dd className="mt-0.5 whitespace-pre-wrap text-[var(--text-2)]">
                        {doc.notes}
                      </dd>
                    </div>
                  )}
                </dl>

                {detail.can_edit && (
                  <div className="space-y-2 border-t border-[var(--separator)] pt-3">
                    <div className="flex items-center gap-1.5 text-xs font-medium text-[var(--text-2)]">
                      <UserCheck className="h-3.5 w-3.5" />
                      <span>{t('transferOwner')}</span>
                    </div>
                    <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                      <UserPickerField
                        value={transferUser}
                        onChange={setTransferUser}
                        placeholder={
                          locale === 'zh' ? '选择新责任人' : 'Select new owner'
                        }
                      />
                      <input
                        type="text"
                        value={transferReason}
                        onChange={(e) => setTransferReason(e.target.value)}
                        placeholder={
                          locale === 'zh' ? '离职 / 岗位交接说明' : 'Handover note'
                        }
                        className="pl-input"
                      />
                    </div>
                    {transferUser && (
                      <button
                        type="button"
                        onClick={() => void handleTransferOwner()}
                        className="inline-flex h-8 items-center rounded-lg bg-[var(--fill-button)] px-3 text-xs font-medium text-[var(--text)] hover:bg-[var(--fill-button-hover)]"
                      >
                        {t('confirm')}
                      </button>
                    )}
                  </div>
                )}
              </div>
            </div>
          )}

          {/* Tab 2: Page-Level Text & Local OCR Curation */}
          {subTab === 'pages' && (
            <div className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-1.5">
                  {detail.pages.map((p) => {
                    const active = p.page_no === selectedPageNo
                    const hasText = p.text_content.trim().length > 0
                    return (
                      <button
                        key={p.page_no}
                        type="button"
                        onClick={() => setSelectedPageNo(p.page_no)}
                        className={`inline-flex h-8 items-center gap-1.5 rounded-lg px-2.5 text-xs font-medium tabular-nums transition-colors ${
                          active
                            ? 'bg-[var(--brand)] text-white'
                            : hasText
                              ? 'bg-[var(--primary-soft)] text-[var(--primary-text)]'
                              : 'bg-[var(--warning-soft)] text-[var(--warning-text)]'
                        }`}
                      >
                        <span>P{p.page_no}</span>
                        {!hasText && <AlertTriangle className="h-3 w-3" />}
                        {hasText && <CheckCircle2 className="h-3 w-3" />}
                      </button>
                    )
                  })}
                </div>
                {detail.can_edit && (
                  <div className="flex items-center gap-2">
                    <label className="inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-lg bg-[var(--fill-button)] px-2.5 text-xs font-medium text-[var(--text)] hover:bg-[var(--fill-button-hover)]">
                      <Upload className="h-3.5 w-3.5" />
                      <span>{t('importPageTxt')}</span>
                      <input
                        type="file"
                        accept=".txt,text/plain"
                        className="hidden"
                        onChange={handleImportTxt}
                      />
                    </label>
                    <button
                      type="button"
                      onClick={() => void handleReindex()}
                      className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-[var(--fill-button)] px-2.5 text-xs font-medium text-[var(--text)] hover:bg-[var(--fill-button-hover)]"
                    >
                      <RefreshCw className="h-3.5 w-3.5" />
                      <span>{t('reindexAll')}</span>
                    </button>
                  </div>
                )}
              </div>

              <div className="space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                  <span className="font-medium text-[var(--text)]">
                    {locale === 'zh'
                      ? `第 ${selectedPageNo} 页正文内容（共 ${doc.total_pages} 页，已索引 ${doc.indexed_pages}/${doc.total_pages}）`
                      : `Page ${selectedPageNo} Text (${doc.indexed_pages}/${doc.total_pages} indexed)`}
                  </span>
                  <div className="inline-flex items-center gap-2">
                    {(['manual', 'ocr_local', 'pdf_text'] as const).map((src) => (
                      <button
                        key={src}
                        type="button"
                        onClick={() => setPageSource(src)}
                        className={`rounded-full px-2 py-0.5 text-[11px] font-medium ${
                          pageSource === src
                            ? 'bg-[var(--primary-soft)] text-[var(--primary-text)]'
                            : 'bg-[var(--fill)] text-[var(--text-2)]'
                        }`}
                      >
                        {t(`ocrSource_${src}` as I18nKey)}
                      </button>
                    ))}
                  </div>
                </div>
                <textarea
                  value={pageDraft}
                  onChange={(e) => setPageDraft(e.target.value)}
                  disabled={!detail.can_edit}
                  rows={8}
                  placeholder={
                    locale === 'zh'
                      ? '本页为纯扫描件尚无正文。可手工补录关键证照条款或导入本地 OCR TXT，保存后即时重建中文二元倒排索引并支持全文检索。'
                      : 'This scanned page has no indexed text yet. Transcribe key terms or import local OCR text, then save to rebuild the inverted index.'
                  }
                  className="pl-textarea font-mono text-xs leading-relaxed"
                />
                {detail.can_edit && (
                  <div className="flex justify-end">
                    <button
                      type="button"
                      disabled={savingPage}
                      onClick={() => void handleSavePage()}
                      className="inline-flex h-10 md:h-8 pointer-coarse:h-10 items-center gap-1.5 rounded-[10px] md:rounded-lg bg-[var(--brand)] px-4 text-xs font-medium text-white pl-hover-primary disabled:opacity-50"
                    >
                      <CheckCircle2 className="h-3.5 w-3.5" />
                      <span>{t('savePageText')}</span>
                    </button>
                  </div>
                )}
              </div>
            </div>
          )}

          {/* Tab 3: Revision History & Physical Custody / Loans */}
          {subTab === 'history' && (
            <div className="space-y-5">
              <div>
                <h4 className="mb-2 flex items-center gap-1.5 text-xs font-semibold text-[var(--text-2)]">
                  <History className="h-3.5 w-3.5" />
                  <span>
                    {locale === 'zh'
                      ? `版本谱系 (${detail.revisions.length})`
                      : `Revisions (${detail.revisions.length})`}
                  </span>
                </h4>
                <div className="divide-y divide-[var(--separator)] rounded-xl bg-[var(--fill-subtle)] px-3">
                  {detail.revisions.map((r) => (
                    <div
                      key={r.id}
                      className="flex flex-wrap items-center justify-between gap-2 py-2.5 text-xs"
                    >
                      <div className="min-w-0">
                        <div className="flex items-center gap-2 font-medium text-[var(--text)]">
                          <span className="font-mono">v{r.rev_no}</span>
                          <span>{r.summary || r.cert_no}</span>
                          <span
                            className={`rounded-full px-2 py-0.5 text-[11px] ${
                              r.status === 'active'
                                ? 'bg-[var(--primary-soft)] text-[var(--primary-text)]'
                                : 'bg-[var(--fill)] text-[var(--text-3)]'
                            }`}
                          >
                            {r.status}
                          </span>
                        </div>
                        <div className="mt-0.5 text-[11px] text-[var(--text-3)] tabular-nums">
                          {r.cert_no || '—'} · {r.issue_date || '—'} →{' '}
                          {r.is_permanent ? t('permanent') : r.expiry_date || '—'} ·
                          OCR {r.indexed_pages}/{r.total_pages}
                        </div>
                      </div>
                      <span className="text-[11px] text-[var(--text-3)]">
                        {r.created_by_name}
                      </span>
                    </div>
                  ))}
                </div>
              </div>

              <div>
                <h4 className="mb-2 text-xs font-semibold text-[var(--text-2)]">
                  {locale === 'zh'
                    ? `实体原件保管与借阅 (${detail.custody_list.length})`
                    : `Physical Custody & Loans (${detail.custody_list.length})`}
                </h4>
                <div className="divide-y divide-[var(--separator)] rounded-xl bg-[var(--fill-subtle)] px-3">
                  {detail.custody_list.map((c) => (
                    <div
                      key={c.id}
                      className="flex flex-wrap items-center justify-between gap-2 py-2.5 text-xs"
                    >
                      <div>
                        <div className="flex items-center gap-2 font-mono font-medium text-[var(--text)]">
                          <span>v{c.rev_no}</span>
                          <span>{c.physical_barcode}</span>
                          <CustodyBadge status={c.status} />
                        </div>
                        <div className="mt-0.5 text-[11px] text-[var(--text-3)]">
                          {c.cabinet_code || '—'} / {c.folder_no || '—'}
                          {c.current_borrower_name &&
                            ` · ${locale === 'zh' ? '借阅人' : 'Borrower'}: ${c.current_borrower_name}`}
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              </div>

              {detail.loans.length > 0 && (
                <div>
                  <h4 className="mb-2 text-xs font-semibold text-[var(--text-2)]">
                    {locale === 'zh'
                      ? `历史借阅记录 (${detail.loans.length})`
                      : `Loan Records (${detail.loans.length})`}
                  </h4>
                  <div className="divide-y divide-[var(--separator)] rounded-xl bg-[var(--fill-subtle)] px-3">
                    {detail.loans.map((l) => (
                      <div key={l.id} className="py-2.5 text-xs">
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-mono font-medium text-[var(--text)]">
                            {l.loan_no} (v{l.rev_no}) · {l.borrower_name}
                          </span>
                          <span className="rounded-full bg-[var(--fill)] px-2 py-0.5 text-[11px] text-[var(--text-2)]">
                            {l.status}
                          </span>
                        </div>
                        <div className="mt-0.5 text-[11px] text-[var(--text-3)]">
                          {l.purpose} · {l.checkout_at.slice(0, 10)} →{' '}
                          {l.due_at.slice(0, 10)}
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}

          {/* Tab 4: Retention Holds, Dual-Approval Destruction & Audit */}
          {subTab === 'governance' && (
            <div className="space-y-5">
              {/* Retention Holds */}
              <div className="space-y-2.5">
                <h4 className="flex items-center gap-1.5 text-xs font-semibold text-[var(--text-2)]">
                  <ShieldAlert className="h-3.5 w-3.5" />
                  <span>
                    {locale === 'zh'
                      ? `保留冻结记录 (${detail.retention_holds.length})`
                      : `Retention Holds (${detail.retention_holds.length})`}
                  </span>
                </h4>
                {detail.retention_holds.length > 0 && (
                  <div className="divide-y divide-[var(--separator)] rounded-xl bg-[var(--fill-subtle)] px-3">
                    {detail.retention_holds.map((h) => (
                      <div
                        key={h.id}
                        className="flex items-center justify-between gap-2 py-2.5 text-xs"
                      >
                        <div className="min-w-0 flex-1">
                          <div className="font-medium text-[var(--text)]">
                            {h.reason}
                          </div>
                          <div className="mt-0.5 text-[11px] text-[var(--text-3)]">
                            {h.created_by_name} ·{' '}
                            {h.hold_until ||
                              (locale === 'zh' ? '直至手动解除' : 'Until released')}
                          </div>
                        </div>
                        {h.status === 'active' ? (
                          <button
                            type="button"
                            onClick={() => void handleReleaseHold(h.id)}
                            className="shrink-0 rounded-lg bg-[var(--warning-soft)] px-2.5 py-1 text-xs font-medium text-[var(--warning-text)]"
                          >
                            {t('releaseHold')}
                          </button>
                        ) : (
                          <span className="shrink-0 text-[11px] text-[var(--text-3)]">
                            {locale === 'zh' ? '已解除' : 'Released'}
                          </span>
                        )}
                      </div>
                    ))}
                  </div>
                )}

                {detail.can_edit && (
                  <div className="grid grid-cols-1 gap-2 sm:grid-cols-12">
                    <input
                      type="text"
                      value={holdReason}
                      onChange={(e) => setHoldReason(e.target.value)}
                      placeholder={
                        locale === 'zh'
                          ? '填写法律诉讼 / 审计取证保留冻结原因'
                          : 'Reason for legal/audit retention hold'
                      }
                      className="pl-input sm:col-span-6"
                    />
                    <div className="min-w-0 sm:col-span-3">
                      <input
                        type="date"
                        value={holdUntil}
                        onChange={(e) => setHoldUntil(e.target.value)}
                        className="pl-input"
                      />
                    </div>
                    <button
                      type="button"
                      disabled={!holdReason.trim()}
                      onClick={() => void handlePlaceHold()}
                      className="inline-flex h-10 md:h-8 pointer-coarse:h-10 items-center justify-center rounded-[10px] md:rounded-lg bg-[var(--fill-button)] px-3 text-xs font-medium text-[var(--text)] hover:bg-[var(--fill-button-hover)] disabled:opacity-50 sm:col-span-3"
                    >
                      {t('addRetentionHold')}
                    </button>
                  </div>
                )}
              </div>

              {/* Dual-Approval Archival Destruction */}
              <div className="space-y-2.5 border-t border-[var(--separator)] pt-4">
                <h4 className="flex items-center gap-1.5 text-xs font-semibold text-[var(--danger-text)]">
                  <Trash2 className="h-3.5 w-3.5" />
                  <span>{t('destroyArchive')}</span>
                </h4>
                {doc.active_hold_count > 0 ? (
                  <div className="flex items-center gap-2 rounded-xl bg-[var(--danger-soft)] p-3 text-xs text-[var(--danger-text)]">
                    <Lock className="h-4 w-4 shrink-0" />
                    <span>{t('holdBlocksDestroy')}</span>
                  </div>
                ) : doc.status === 'archived' ? (
                  <div className="text-xs text-[var(--text-3)]">
                    {locale === 'zh'
                      ? '该档案已完成销毁封存。'
                      : 'This record is already destroyed and archived.'}
                  </div>
                ) : (
                  <div className="space-y-2.5">
                    <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                      <UserPickerField
                        value={destroyApprover}
                        onChange={setDestroyApprover}
                        placeholder={
                          locale === 'zh'
                            ? '选择独立核准人（不得为本人）'
                            : 'Select independent approver'
                        }
                      />
                      <input
                        type="text"
                        value={destroyReason}
                        onChange={(e) => setDestroyReason(e.target.value)}
                        placeholder={
                          locale === 'zh'
                            ? '销毁依据（例如：超保管年限经法务复核）'
                            : 'Destruction justification'
                        }
                        className="pl-input"
                      />
                    </div>
                    <button
                      type="button"
                      disabled={!destroyApprover || !destroyReason.trim()}
                      onClick={() => void handleDestroy()}
                      className="inline-flex h-10 md:h-8 pointer-coarse:h-10 items-center gap-1.5 rounded-[10px] md:rounded-lg bg-[var(--danger)] px-3.5 text-xs font-medium text-white disabled:opacity-50"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                      <span>{t('destroyArchive')}</span>
                    </button>
                  </div>
                )}
              </div>

              {/* Document Audit Events */}
              <div className="space-y-2 border-t border-[var(--separator)] pt-4">
                <h4 className="text-xs font-semibold text-[var(--text-2)]">
                  {t('auditTitle')}
                </h4>
                <div className="divide-y divide-[var(--separator)] rounded-xl bg-[var(--fill-subtle)] px-3">
                  {detail.audit_events.length === 0 ? (
                    <div className="py-3 text-xs text-[var(--text-3)]">—</div>
                  ) : (
                    detail.audit_events.map((ev) => (
                      <div key={ev.id} className="py-2 text-xs">
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-mono font-medium text-[var(--text)]">
                            {ev.action}
                          </span>
                          <span className="text-[11px] tabular-nums text-[var(--text-3)]">
                            {ev.created_at.slice(0, 16).replace('T', ' ')}
                          </span>
                        </div>
                        <div className="mt-0.5 text-[11px] text-[var(--text-3)]">
                          {ev.actor_name}
                          {ev.after_state ? ` · ${ev.after_state}` : ''}
                          {ev.reason ? ` · ${ev.reason}` : ''}
                        </div>
                      </div>
                    ))
                  )}
                </div>
              </div>
            </div>
          )}
        </div>
      )}
    </Drawer>
  )
}
