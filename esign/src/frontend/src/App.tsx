import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Toaster } from 'sonner'
import {
  AlertTriangle,
  Archive,
  CheckCircle2,
  Copy,
  FilePlus2,
  FileSpreadsheet,
  FileText,
  KeyRound,
  LayoutTemplate,
  PenTool,
  Plus,
  Search,
  Send,
  ShieldCheck,
  Stamp,
  Upload,
} from 'lucide-react'
import {
  cloneTemplateVersion,
  downloadFile,
  getEnvelope,
  getMe,
  getTemplate,
  listEnvelopes,
  listTemplates,
  setTemplateStatus,
  uploadTemplate,
  validateTemplate,
} from '@/lib/api'
import { confirmAction, HostProvider, showToast, useHost } from '@/lib/dootask'
import { I18nProvider, useI18n } from '@/lib/i18n'
import { AppSelect } from '@/components/AppSelect'
import { Drawer } from '@/components/Drawer'
import { TemplateDesigner } from '@/components/TemplateDesigner'
import { SigningWorkspace } from '@/components/SigningWorkspace'
import { SendEnvelopeDrawer } from '@/components/SendEnvelopeDrawer'
import { EnvelopeDetailDrawer, StatusPill } from '@/components/EnvelopeDetailDrawer'
import { CSVBatchDrawer } from '@/components/CSVBatchDrawer'
import { SealsAndKeysDrawer } from '@/components/SealsAndKeysDrawer'
import { VerifyPanel } from '@/components/VerifyPanel'
import { ExternalSignPage } from '@/pages/ExternalSignPage'
import { PublicVerifyPage } from '@/pages/PublicVerifyPage'
import type { Envelope, MeResponse, Recipient, Template } from '@/lib/types'

type MainTab = 'inbox' | 'sent' | 'templates' | 'archive'

function detectPublicRoute(): {
  kind: 'main' | 'external_sign' | 'public_verify'
  token?: string
  verifyCode?: string
} {
  if (typeof window === 'undefined') return { kind: 'main' }
  const sp = new URLSearchParams(window.location.search)
  const signParam = sp.get('sign')?.trim()
  if (signParam) return { kind: 'external_sign', token: signParam }

  const pathname = window.location.pathname
  const signMatch = pathname.match(/\/sign\/([^/]+)$/)
  if (signMatch?.[1]) return { kind: 'external_sign', token: decodeURIComponent(signMatch[1]) }

  const verifyParam = sp.get('verify')
  if (verifyParam !== null) {
    return { kind: 'public_verify', verifyCode: verifyParam === '1' ? '' : verifyParam }
  }
  if (/\/verify\/?$/.test(pathname)) {
    return { kind: 'public_verify', verifyCode: '' }
  }
  return { kind: 'main' }
}

function BrandIcon() {
  return (
    <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-[8px] bg-[#1F7A5C] text-white">
      <PenTool className="h-4 w-4" />
    </div>
  )
}

function Workbench() {
  const { t, locale } = useI18n()
  const { status: hostStatus, hosted, theme } = useHost()
  const [tab, setTab] = useState<MainTab>('inbox')
  const [me, setMe] = useState<MeResponse | null>(null)
  const [hasLoaded, setHasLoaded] = useState(false)
  const [envelopes, setEnvelopes] = useState<Envelope[]>([])
  const [templates, setTemplates] = useState<Template[]>([])
  const [search, setSearch] = useState('')
  const [statusFilter, setStatusFilter] = useState('all')

  // Sub-views
  const [designingTemplate, setDesigningTemplate] = useState<Template | null>(null)
  const [signingCtx, setSigningCtx] = useState<{ envelope: Envelope; recipient: Recipient } | null>(null)

  // Drawers
  const [sendOpen, setSendOpen] = useState(false)
  const [sendTemplateId, setSendTemplateId] = useState<string | undefined>(undefined)
  const [detailOpen, setDetailOpen] = useState(false)
  const [detailEnvelope, setDetailEnvelope] = useState<Envelope | null>(null)
  const [freshTokens, setFreshTokens] = useState<Record<string, string>>({})
  const [batchOpen, setBatchOpen] = useState(false)
  const [sealsOpen, setSealsOpen] = useState(false)
  const [uploadOpen, setUploadOpen] = useState(false)
  const [uploadName, setUploadName] = useState('')
  const [uploadDesc, setUploadDesc] = useState('')
  const [uploadFile, setUploadFile] = useState<File | null>(null)
  const [uploading, setUploading] = useState(false)

  const searchTimerRef = useRef<number | null>(null)
  const deepLinkConsumedRef = useRef(false)

  const loadData = useCallback(
    async (activeTab: MainTab, q = search, st = statusFilter) => {
      if (!hosted && hostStatus === 'standalone') {
        setHasLoaded(true)
        return
      }
      try {
        const [meRes, tplList] = await Promise.all([getMe(), listTemplates(true)])
        setMe(meRes)
        setTemplates(tplList)
        if (activeTab !== 'templates') {
          const list = await listEnvelopes(activeTab, st, q)
          setEnvelopes(list)
        }
      } catch {
        // Standalone or unauthenticated fallback
      } finally {
        setHasLoaded(true)
      }
    },
    [hosted, hostStatus, search, statusFilter],
  )

  useEffect(() => {
    if (hostStatus === 'loading') return
    if (hostStatus === 'standalone' && !hosted) {
      setTab('archive')
      setHasLoaded(true)
      return
    }
    void loadData(tab)
  }, [hostStatus, hosted, tab])

  useEffect(() => {
    if (!hasLoaded || !hosted || tab === 'templates') return
    if (searchTimerRef.current) window.clearTimeout(searchTimerRef.current)
    searchTimerRef.current = window.setTimeout(() => {
      listEnvelopes(tab, statusFilter, search)
        .then(setEnvelopes)
        .catch(() => {})
    }, 220)
    return () => {
      if (searchTimerRef.current) window.clearTimeout(searchTimerRef.current)
    }
  }, [search, statusFilter, tab, hasLoaded, hosted])

  const openEnvelopeDetail = useCallback(async (id: string) => {
    try {
      const full = await getEnvelope(id)
      setDetailEnvelope(full)
      setDetailOpen(true)
    } catch (err) {
      void showToast('error', String(err instanceof Error ? err.message : err))
    }
  }, [])

  // Consume deep-link params (?envelope_id=... / ?template_id=... / ?tab=...) from unified search
  useEffect(() => {
    if (!hasLoaded || !hosted || deepLinkConsumedRef.current) return
    if (typeof window === 'undefined') return
    const url = new URL(window.location.href)
    const deepEnvelopeId =
      url.searchParams.get('envelope_id') || url.searchParams.get('envelopeId')
    const deepTemplateId =
      url.searchParams.get('template_id') || url.searchParams.get('templateId')
    const deepTab = url.searchParams.get('tab')
    if (!deepEnvelopeId && !deepTemplateId && !deepTab) return

    deepLinkConsumedRef.current = true
    url.searchParams.delete('envelope_id')
    url.searchParams.delete('envelopeId')
    url.searchParams.delete('template_id')
    url.searchParams.delete('templateId')
    url.searchParams.delete('tab')
    window.history.replaceState(null, '', url.pathname + url.search + url.hash)

    if (
      deepTab === 'inbox' ||
      deepTab === 'sent' ||
      deepTab === 'templates' ||
      deepTab === 'archive'
    ) {
      setTab(deepTab)
    }
    if (deepEnvelopeId) {
      void openEnvelopeDetail(deepEnvelopeId)
    } else if (deepTemplateId) {
      setTab('templates')
      getTemplate(deepTemplateId)
        .then((tpl) => {
          setDesigningTemplate(tpl)
        })
        .catch(() => {})
    }
  }, [hasLoaded, hosted, openEnvelopeDetail])

  const openEnvelopeSign = async (envId: string) => {
    try {
      const full = await getEnvelope(envId)
      const meId = me?.user.userId ?? 0
      const rec = full.recipients?.find((r) => r.userId === meId && r.roleType === 'signer')
      if (!rec) {
        setDetailEnvelope(full)
        setDetailOpen(true)
        return
      }
      setSigningCtx({ envelope: full, recipient: rec })
    } catch (err) {
      void showToast('error', String(err instanceof Error ? err.message : err))
    }
  }

  const handleUploadTemplate = async () => {
    if (!uploadFile) {
      void showToast('warning', '请选择 PDF 文件')
      return
    }
    setUploading(true)
    try {
      const tpl = await uploadTemplate(
        uploadFile,
        uploadName.trim() || uploadFile.name.replace(/\.pdf$/i, ''),
        uploadDesc.trim(),
      )
      setTemplates((prev) => [tpl, ...prev])
      setUploadOpen(false)
      setUploadFile(null)
      setUploadName('')
      setUploadDesc('')
      void showToast('success', 'PDF 模板校验通过，正在进入可视化制模工作面')
      setDesigningTemplate(tpl)
    } catch (err) {
      void showToast('error', String(err instanceof Error ? err.message : err))
    } finally {
      setUploading(false)
    }
  }

  const pendingActionCount =
    (me?.stats.pendingMySign ?? 0) + (me?.stats.pendingSealGrants ?? 0)

  const tabs: Array<{ id: MainTab; label: string; count?: number }> = useMemo(
    () => [
      { id: 'inbox', label: t('tabInbox'), count: pendingActionCount },
      { id: 'sent', label: t('tabSent'), count: me?.stats.sentInProgress },
      { id: 'templates', label: t('tabTemplates') },
      { id: 'archive', label: t('tabArchive') },
    ],
    [t, pendingActionCount, me?.stats.sentInProgress],
  )

  // Subpage 1: Full-width Visual PDF Template Designer
  if (designingTemplate) {
    return (
      <TemplateDesigner
        template={designingTemplate}
        onBack={() => {
          setDesigningTemplate(null)
          void loadData(tab)
        }}
        onSaved={(updated) => {
          setDesigningTemplate(updated)
          setTemplates((prev) => prev.map((x) => (x.id === updated.id ? updated : x)))
        }}
      />
    )
  }

  // Subpage 2: Full-width Internal Signing Workspace
  if (signingCtx) {
    return (
      <SigningWorkspace
        mode="internal"
        envelope={signingCtx.envelope}
        recipient={signingCtx.recipient}
        onBack={() => {
          setSigningCtx(null)
          void loadData(tab)
        }}
        onCompleted={(updated) => {
          setSigningCtx(null)
          if (updated) {
            setDetailEnvelope(updated)
            setDetailOpen(true)
          }
          void loadData(tab)
        }}
      />
    )
  }

  const tabBar = (
    <div className="inline-flex rounded-[12px] bg-[var(--fill)] p-0.5">
      {tabs.map((item) => {
        const active = tab === item.id
        return (
          <button
            key={item.id}
            type="button"
            onClick={() => setTab(item.id)}
            className={`inline-flex h-[28px] items-center gap-1.5 rounded-[10px] px-3 text-xs font-medium whitespace-nowrap select-none transition-colors ${
              active
                ? 'bg-[var(--segment)] text-[var(--text)]'
                : 'text-[var(--text-2)] hover:text-[var(--text)]'
            }`}
            style={active ? { boxShadow: 'var(--segment-shadow)' } : undefined}
          >
            <span className="leading-none">{item.label}</span>
            {item.count !== undefined && item.count > 0 && (
              <span className="inline-flex h-[18px] min-w-[18px] shrink-0 items-center justify-center rounded-full bg-[var(--primary-soft)] px-1 text-[11px] font-semibold leading-none tabular-nums text-[var(--primary-text)]">
                <span>{item.count}</span>
              </span>
            )}
          </button>
        )
      })}
    </div>
  )

  return (
    <div className="flex h-full min-h-0 flex-col">
      {/* Transparent borderless header aligned with host capsule */}
      <header className="es-header flex shrink-0 items-center justify-between gap-3">
        <div className="flex min-w-0 items-center gap-3">
          <div className="flex shrink-0 items-center gap-2">
            <BrandIcon />
            <span className="text-[15px] font-semibold tracking-tight text-[var(--text)]">
              {t('appTitle')}
            </span>
          </div>
          <div className="hidden md:flex">{tabBar}</div>
        </div>

        <div className="flex shrink-0 items-center gap-1.5">
          {hosted && (
            <>
              <button
                type="button"
                onClick={() => setSealsOpen(true)}
                className="es-btn-secondary hidden sm:inline-flex !h-[var(--capsule-height,30px)] !px-2.5 !text-xs"
                title={t('manageSeals')}
              >
                <KeyRound className="h-3.5 w-3.5" />
                <span className="hidden lg:inline">{t('manageSeals')}</span>
              </button>
              <button
                type="button"
                onClick={() => setBatchOpen(true)}
                className="es-btn-secondary hidden sm:inline-flex !h-[var(--capsule-height,30px)] !px-2.5 !text-xs"
                title={t('batchSend')}
              >
                <FileSpreadsheet className="h-3.5 w-3.5" />
                <span className="hidden lg:inline">{t('batchSend')}</span>
              </button>
              {tab === 'templates' ? (
                <button
                  type="button"
                  onClick={() => setUploadOpen(true)}
                  className="es-btn-primary !h-[var(--capsule-height,30px)] !px-2.5 sm:!px-3 !text-xs"
                >
                  <Upload className="h-3.5 w-3.5" />
                  <span>{t('uploadTemplate')}</span>
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => {
                    if (templates.filter((x) => x.status === 'active').length === 0) {
                      setUploadOpen(true)
                      void showToast('info', locale === 'en' ? 'Upload a PDF template first' : '请先上传一份 PDF 模板再发起签约')
                    } else {
                      setSendTemplateId(undefined)
                      setSendOpen(true)
                    }
                  }}
                  className="es-btn-primary !h-[var(--capsule-height,30px)] !px-2.5 sm:!px-3 !text-xs"
                >
                  <Plus className="h-3.5 w-3.5" />
                  <span className="hidden sm:inline">{t('newEnvelope')}</span>
                  <span className="sm:hidden">{locale === 'en' ? 'New' : '发起'}</span>
                </button>
              )}
            </>
          )}
        </div>
      </header>

      {/* Mobile separate top-level Tab bar */}
      <div className="es-no-scrollbar shrink-0 overflow-x-auto bg-transparent px-4 pt-0 pb-3 md:hidden">
        {tabBar}
      </div>

      {/* Main Content Area (Desktop px-6 pt-4; Mobile px-4 pt-0) */}
      <main className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 pt-0 pb-[calc(20px+var(--safe-area-bottom,0px))] md:px-6 md:pt-4 md:pb-[calc(24px+var(--safe-area-bottom,0px))]">
        <div className="space-y-4">
          {/* Missing Org Key Warning Banner */}
          {me && !me.signingEnabled && (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl bg-[var(--danger-soft)] px-4 py-3 text-xs text-[var(--danger-text)]">
              <div className="flex items-center gap-2">
                <AlertTriangle className="h-4 w-4 shrink-0" />
                <span>{t('keyWarningBanner')}</span>
              </div>
              <button
                type="button"
                onClick={() => setSealsOpen(true)}
                className="es-btn-secondary !h-7 !text-xs"
              >
                前往配置密钥
              </button>
            </div>
          )}

          {!hosted && hostStatus === 'standalone' && (
            <div className="rounded-2xl bg-[var(--info-soft)] px-4 py-3 text-xs text-[var(--info-text)]">
              {t('standaloneHint')}
            </div>
          )}

          {/* KPI Summary Strip */}
          {hosted && me && (tab === 'inbox' || tab === 'sent') && (
            <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
              {[
                { label: t('kpiPendingMySign'), val: me.stats.pendingMySign, accent: 'text-[var(--warning-text)]' },
                { label: t('kpiPendingSeals'), val: me.stats.pendingSealGrants, accent: 'text-[var(--info-text)]' },
                { label: t('kpiSentActive'), val: me.stats.sentInProgress, accent: 'text-[var(--text)]' },
                { label: `${t('kpiCompleted')} · ${me.stats.completionRatePct}%`, val: me.stats.completedTotal, accent: 'text-[var(--primary-text)]' },
              ].map((k) => (
                <div
                  key={k.label}
                  className="es-card-hover rounded-2xl bg-[var(--block)] px-4 py-3.5"
                >
                  <div className="text-xs text-[var(--text-3)]">{k.label}</div>
                  <div className={`mt-1 text-2xl font-semibold tabular-nums ${k.accent}`}>
                    {k.val}
                  </div>
                </div>
              ))}
            </div>
          )}

          {/* Search & Filter Toolbar for Envelope Tabs */}
          {hosted && tab !== 'templates' && (
            <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
              <div className="relative flex-1 sm:max-w-sm">
                <Search className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-[var(--text-3)]" />
                <input
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder={t('searchPlaceholder')}
                  className="es-input !pl-9"
                />
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <AppSelect
                  variant="pill"
                  value={statusFilter}
                  onValueChange={setStatusFilter}
                  options={[
                    { value: 'all', label: t('statusAll') },
                    { value: 'sent', label: t('statusSent') },
                    { value: 'in_progress', label: t('statusInProgress') },
                    { value: 'completed', label: t('statusCompleted') },
                    { value: 'declined', label: t('statusDeclined') },
                    { value: 'voided', label: t('statusVoided') },
                    { value: 'draft', label: t('statusDraft') },
                  ]}
                />
                <button
                  type="button"
                  onClick={() => setSealsOpen(true)}
                  className="es-btn-secondary sm:hidden !h-8 !px-2.5 !text-xs"
                >
                  <KeyRound className="h-3.5 w-3.5" />
                  <span>{t('manageSeals')}</span>
                </button>
                <button
                  type="button"
                  onClick={() => setBatchOpen(true)}
                  className="es-btn-secondary sm:hidden !h-8 !px-2.5 !text-xs"
                >
                  <FileSpreadsheet className="h-3.5 w-3.5" />
                  <span>{t('batchSend')}</span>
                </button>
                {(search.trim() || statusFilter !== 'all') && (
                  <button
                    type="button"
                    onClick={() => {
                      setSearch('')
                      setStatusFilter('all')
                    }}
                    className="text-xs font-medium text-[var(--text-2)] hover:text-[var(--text)]"
                  >
                    重置
                  </button>
                )}
              </div>
            </div>
          )}

          {/* TAB 1 & 2: Inbox / Sent Envelopes */}
          {(tab === 'inbox' || tab === 'sent') && hosted && (
            <EnvelopeListSection
              envelopes={envelopes}
              currentUserId={me?.user.userId ?? 0}
              emptyText={tab === 'inbox' ? t('emptyInbox') : t('emptySent')}
              onOpenDetail={openEnvelopeDetail}
              onOpenSign={openEnvelopeSign}
            />
          )}

          {/* TAB 3: Templates Library */}
          {tab === 'templates' && hosted && (
            <div className="space-y-3">
              {templates.length === 0 ? (
                <div className="flex flex-col items-center justify-center rounded-2xl bg-[var(--block)] px-6 py-14 text-center">
                  <LayoutTemplate className="mb-3 h-9 w-9 text-[var(--text-3)]" />
                  <p className="text-sm text-[var(--text-2)]">{t('emptyTemplates')}</p>
                  <button
                    type="button"
                    onClick={() => setUploadOpen(true)}
                    className="es-btn-primary mt-4"
                  >
                    <Upload className="h-3.5 w-3.5" />
                    {t('uploadTemplate')}
                  </button>
                </div>
              ) : (
                <div className="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-3">
                  {templates.map((tpl) => (
                    <div
                      key={tpl.id}
                      className="es-card-hover flex flex-col justify-between gap-3 rounded-2xl bg-[var(--block)] p-4"
                    >
                      <div>
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0">
                            <h3 className="truncate text-sm font-semibold text-[var(--text)]">
                              {tpl.name}
                            </h3>
                            <p className="mt-0.5 text-xs text-[var(--text-3)]">
                              {tpl.code} · v{tpl.version} · {tpl.pageCount} 页 · {tpl.fields.length} 个域
                            </p>
                          </div>
                          <span
                            className={`shrink-0 rounded-full px-2 py-0.5 text-[11px] font-medium ${
                              tpl.status === 'active'
                                ? 'bg-[var(--primary-soft)] text-[var(--primary-text)]'
                                : 'bg-[var(--fill)] text-[var(--text-3)]'
                            }`}
                          >
                            {tpl.status === 'active' ? '启用中' : '已停用'}
                          </span>
                        </div>
                        {tpl.description && (
                          <p className="mt-2 line-clamp-2 text-xs text-[var(--text-2)]">
                            {tpl.description}
                          </p>
                        )}
                        <div className="mt-2.5 flex flex-wrap gap-1.5">
                          {tpl.roles.map((r) => (
                            <span
                              key={r.roleKey}
                              className="inline-flex items-center gap-1 rounded-full bg-[var(--fill)] px-2 py-0.5 text-[11px] text-[var(--text-2)]"
                            >
                              <span
                                className="h-2 w-2 rounded-full"
                                style={{ backgroundColor: r.color }}
                              />
                              {r.roleLabel}
                            </span>
                          ))}
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center justify-between gap-1.5 border-t border-[var(--separator)] pt-3">
                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => setDesigningTemplate(tpl)}
                            className="es-btn-secondary !h-7 !px-2.5 !text-xs"
                          >
                            <LayoutTemplate className="h-3.5 w-3.5" />
                            {t('designTemplate')}
                          </button>
                          <button
                            type="button"
                            onClick={async () => {
                              const v = await validateTemplate(tpl.id)
                              void showToast(
                                v.valid ? 'success' : 'warning',
                                v.valid
                                  ? '发前预检通过'
                                  : `预检发现 ${v.errors.length} 项错误`,
                              )
                            }}
                            className="es-btn-secondary !h-7 !px-2 !text-xs"
                            title={t('validateTemplate')}
                          >
                            <ShieldCheck className="h-3.5 w-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={async () => {
                              const cloned = await cloneTemplateVersion(tpl.id)
                              setTemplates((p) => [cloned, ...p])
                              void showToast('success', `已生成新版本 v${cloned.version}`)
                            }}
                            className="es-btn-secondary !h-7 !px-2 !text-xs"
                            title={t('newVersion')}
                          >
                            <Copy className="h-3.5 w-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={async () => {
                              const next = tpl.status === 'active' ? 'disabled' : 'active'
                              const ok = await confirmAction({
                                title: next === 'disabled' ? '停用模板' : '重新启用模板',
                                content: `模板「${tpl.name}」停用后不影响历史已发信封。确认操作？`,
                                okType: next === 'disabled' ? 'warning' : 'primary',
                              })
                              if (!ok) return
                              await setTemplateStatus(tpl.id, next)
                              setTemplates((p) =>
                                p.map((x) => (x.id === tpl.id ? { ...x, status: next } : x)),
                              )
                            }}
                            className="es-btn-secondary !h-7 !px-2 !text-xs"
                          >
                            {tpl.status === 'active' ? t('disableTemplate') : t('enableTemplate')}
                          </button>
                        </div>
                        {tpl.status === 'active' && (
                          <button
                            type="button"
                            onClick={() => {
                              setSendTemplateId(tpl.id)
                              setSendOpen(true)
                            }}
                            className="es-btn-primary !h-7 !px-2.5 !text-xs"
                          >
                            <Send className="h-3 w-3" />
                            {t('useTemplate')}
                          </button>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {/* TAB 4: Archive & Tamper Verification */}
          {tab === 'archive' && (
            <div className="space-y-4">
              <VerifyPanel />
              {hosted && (
                <div className="space-y-2.5">
                  <div className="flex items-center justify-between">
                    <h2 className="text-sm font-semibold text-[var(--text)]">已归档与终结信封</h2>
                  </div>
                  <EnvelopeListSection
                    envelopes={envelopes}
                    currentUserId={me?.user.userId ?? 0}
                    emptyText={t('emptyArchive')}
                    onOpenDetail={openEnvelopeDetail}
                    onOpenSign={openEnvelopeSign}
                    showDownloads
                  />
                </div>
              )}
            </div>
          )}
        </div>
      </main>

      {/* Upload PDF Template Drawer */}
      <Drawer
        open={uploadOpen}
        onClose={() => setUploadOpen(false)}
        title={t('uploadTemplate')}
        subtitle="上传未加密且无活动脚本的安全 PDF，系统将自动提取 CropBox 与页面旋转角度"
        footer={
          <>
            <button
              type="button"
              onClick={() => setUploadOpen(false)}
              className="es-btn-secondary"
            >
              {t('cancel')}
            </button>
            <button
              type="button"
              disabled={uploading || !uploadFile}
              onClick={handleUploadTemplate}
              className="es-btn-primary"
            >
              <FilePlus2 className="h-3.5 w-3.5" />
              {uploading ? '校验中…' : '上传并开始制模'}
            </button>
          </>
        }
      >
        <div className="space-y-4">
          <label className="flex cursor-pointer flex-col items-center justify-center rounded-xl border border-dashed border-[var(--separator)] bg-[var(--block-2)] px-4 py-8 text-center transition-colors hover:border-[var(--brand)]">
            <Upload className="mb-2 h-6 w-6 text-[var(--primary-text)]" />
            <div className="text-sm font-medium text-[var(--text)]">
              {uploadFile ? uploadFile.name : '点击选择或拖入 PDF 文件'}
            </div>
            <div className="mt-1 text-xs text-[var(--text-3)]">
              自动拒绝加密 PDF、含 JavaScript/OpenAction 活动脚本、内嵌附件及已有数字签名的 PDF
            </div>
            <input
              type="file"
              accept="application/pdf,.pdf"
              className="hidden"
              onChange={(e) => {
                const f = e.target.files?.[0] ?? null
                setUploadFile(f)
                if (f && !uploadName) setUploadName(f.name.replace(/\.pdf$/i, ''))
              }}
            />
          </label>

          <div>
            <label className="mb-1.5 block text-xs font-medium text-[var(--text-2)]">
              模板名称
            </label>
            <input
              value={uploadName}
              onChange={(e) => setUploadName(e.target.value)}
              placeholder="例如：标准保密协议 (NDA)"
              className="es-input"
            />
          </div>

          <div>
            <label className="mb-1.5 block text-xs font-medium text-[var(--text-2)]">
              适用说明（可选）
            </label>
            <textarea
              rows={3}
              value={uploadDesc}
              onChange={(e) => setUploadDesc(e.target.value)}
              placeholder="简要说明适用场景与填写要求"
              className="w-full rounded-xl bg-[var(--fill)] p-3 text-xs text-[var(--text)] outline-none focus:bg-[var(--block)] focus:ring-1 focus:ring-[var(--brand)]"
            />
          </div>
        </div>
      </Drawer>

      <SendEnvelopeDrawer
        open={sendOpen}
        templates={templates}
        initialTemplateId={sendTemplateId}
        onClose={() => setSendOpen(false)}
        onCreated={(env) => {
          const tokMap: Record<string, string> = {}
          for (const r of env.recipients ?? []) {
            if (r.inviteToken) tokMap[r.id] = r.inviteToken
          }
          setFreshTokens((prev) => ({ ...prev, ...tokMap }))
          setDetailEnvelope(env)
          setDetailOpen(true)
          void loadData(tab)
        }}
      />

      <EnvelopeDetailDrawer
        open={detailOpen}
        envelope={detailEnvelope}
        currentUser={me?.user ?? null}
        freshTokens={freshTokens}
        onClose={() => setDetailOpen(false)}
        onOpenSign={(env, rec) => setSigningCtx({ envelope: env, recipient: rec })}
        onUpdated={async (env) => {
          const tokMap: Record<string, string> = {}
          for (const r of env.recipients ?? []) {
            if (r.inviteToken) tokMap[r.id] = r.inviteToken
          }
          if (Object.keys(tokMap).length > 0) {
            setFreshTokens((prev) => ({ ...prev, ...tokMap }))
          }
          const latest = await getEnvelope(env.id).catch(() => env)
          setDetailEnvelope(latest)
          void loadData(tab)
        }}
      />

      <CSVBatchDrawer
        open={batchOpen}
        templates={templates}
        onClose={() => setBatchOpen(false)}
        onBatchSent={() => void loadData(tab)}
      />

      <SealsAndKeysDrawer
        open={sealsOpen}
        currentUser={me?.user ?? null}
        onClose={() => setSealsOpen(false)}
        onChanged={() => void loadData(tab)}
      />

      <Toaster theme={theme} position="top-center" richColors />
    </div>
  )
}

function EnvelopeListSection({
  envelopes,
  currentUserId,
  emptyText,
  onOpenDetail,
  onOpenSign,
  showDownloads = false,
}: {
  envelopes: Envelope[]
  currentUserId: number
  emptyText: string
  onOpenDetail: (id: string) => void
  onOpenSign: (id: string) => void
  showDownloads?: boolean
}) {
  if (envelopes.length === 0) {
    return (
      <div className="flex flex-col items-center justify-center rounded-2xl bg-[var(--block)] px-6 py-14 text-center">
        <FileText className="mb-3 h-9 w-9 text-[var(--text-3)]" />
        <p className="text-sm text-[var(--text-2)]">{emptyText}</p>
      </div>
    )
  }

  const progressText = (env: Envelope) => {
    const signers = (env.recipients ?? []).filter((r) => r.roleType === 'signer')
    const signed = signers.filter((r) => r.status === 'signed').length
    return `${signed}/${signers.length} 已签`
  }

  const canSignNow = (env: Envelope) =>
    (env.status === 'sent' || env.status === 'in_progress') &&
    Boolean(
      (env.recipients ?? []).find(
        (r) => r.userId === currentUserId && r.roleType === 'signer' && r.status === 'pending',
      ),
    )

  return (
    <>
      {/* Desktop Wide Table */}
      <div className="hidden overflow-hidden rounded-2xl bg-[var(--block)] md:block">
        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-left text-xs">
            <thead>
              <tr className="border-b border-[var(--separator)] text-[var(--text-3)]">
                <th className="py-3 pl-4 pr-3 font-medium whitespace-nowrap">文档与编号</th>
                <th className="px-3 py-3 font-medium whitespace-nowrap">状态</th>
                <th className="px-3 py-3 font-medium whitespace-nowrap">签署进度</th>
                <th className="px-3 py-3 font-medium whitespace-nowrap">发起人</th>
                <th className="px-3 py-3 font-medium whitespace-nowrap">更新时间</th>
                <th className="py-3 pl-3 pr-4 text-right font-medium whitespace-nowrap">操作</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--separator)]">
              {envelopes.map((env) => (
                <tr
                  key={env.id}
                  onClick={() => onOpenDetail(env.id)}
                  className="es-hover-block cursor-pointer"
                >
                  <td className="py-3 pl-4 pr-3">
                    <div className="font-medium text-sm text-[var(--text)]">{env.title}</div>
                    <div className="mt-0.5 font-mono text-[11px] text-[var(--text-3)]">
                      {env.envelopeNo} · {env.verifyCode}
                    </div>
                  </td>
                  <td className="px-3 py-3 whitespace-nowrap">
                    <StatusPill status={env.status} />
                  </td>
                  <td className="px-3 py-3 whitespace-nowrap tabular-nums text-[var(--text-2)]">
                    {progressText(env)}
                  </td>
                  <td className="px-3 py-3 whitespace-nowrap text-[var(--text-2)]">
                    {env.senderName}
                  </td>
                  <td className="px-3 py-3 whitespace-nowrap tabular-nums text-[var(--text-3)]">
                    {env.updatedAt.slice(0, 16).replace('T', ' ')}
                  </td>
                  <td
                    className="py-3 pl-3 pr-4 text-right whitespace-nowrap"
                    onClick={(e) => e.stopPropagation()}
                  >
                    <div className="inline-flex items-center justify-end gap-1.5">
                      {canSignNow(env) && (
                        <button
                          type="button"
                          onClick={() => onOpenSign(env.id)}
                          className="es-btn-primary !h-7 !px-2.5 !text-xs"
                        >
                          <PenTool className="h-3 w-3" />
                          立即签署
                        </button>
                      )}
                      {showDownloads && env.status === 'completed' && (
                        <button
                          type="button"
                          onClick={() =>
                            downloadFile(
                              `/envelopes/${env.id}/evidence.zip`,
                              `${env.envelopeNo}-evidence.zip`,
                            )
                          }
                          className="es-btn-secondary !h-7 !px-2.5 !text-xs"
                        >
                          <Archive className="h-3 w-3" />
                          证据包
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => onOpenDetail(env.id)}
                        className="es-btn-secondary !h-7 !px-2.5 !text-xs"
                      >
                        详情
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* Narrow Screen Cards (< 768px) */}
      <div className="space-y-2.5 md:hidden">
        {envelopes.map((env) => (
          <div
            key={env.id}
            onClick={() => onOpenDetail(env.id)}
            className="rounded-2xl bg-[var(--block)] p-4"
          >
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0">
                <div className="truncate text-sm font-semibold text-[var(--text)]">
                  {env.title}
                </div>
                <div className="mt-0.5 font-mono text-[11px] text-[var(--text-3)]">
                  {env.envelopeNo}
                </div>
              </div>
              <StatusPill status={env.status} />
            </div>
            <div className="mt-2.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-[var(--text-3)]">
              <span className="tabular-nums">{progressText(env)}</span>
              <span>发起人：{env.senderName}</span>
              <span className="tabular-nums">{env.updatedAt.slice(0, 10)}</span>
            </div>
            <div
              className="mt-3 flex items-center justify-end gap-2"
              onClick={(e) => e.stopPropagation()}
            >
              {canSignNow(env) && (
                <button
                  type="button"
                  onClick={() => onOpenSign(env.id)}
                  className="es-btn-primary !h-8 !px-3 !text-xs"
                >
                  <PenTool className="h-3.5 w-3.5" />
                  立即签署
                </button>
              )}
              <button
                type="button"
                onClick={() => onOpenDetail(env.id)}
                className="es-btn-secondary !h-8 !px-3 !text-xs"
              >
                查看详情
              </button>
            </div>
          </div>
        ))}
      </div>
    </>
  )
}

export function App() {
  const route = useMemo(() => detectPublicRoute(), [])
  return (
    <I18nProvider>
      <HostProvider>
        {route.kind === 'external_sign' && route.token ? (
          <ExternalSignPage token={route.token} />
        ) : route.kind === 'public_verify' ? (
          <PublicVerifyPage initialCode={route.verifyCode} />
        ) : (
          <Workbench />
        )}
      </HostProvider>
    </I18nProvider>
  )
}
