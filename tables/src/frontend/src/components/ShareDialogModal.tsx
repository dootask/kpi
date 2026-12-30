import { useEffect, useMemo, useRef, useState } from 'react'
import {
  Check,
  Code2,
  Copy,
  ExternalLink,
  Globe,
  Link2,
  Lock,
  RefreshCw,
  Send,
  Users,
  X,
} from 'lucide-react'
import { AppSelect } from '@/components/ui/AppSelect'
import { AnimatedModal } from '@/components/ui/ModalShell'
import {
  fetchDooTaskDialogs,
  fetchTableShareApi,
  rotateTableShareApi,
  shareTableToDialogApi,
  updateTableShareApi,
} from '@/lib/api'
import {
  confirmAction,
  pickDooTaskGroup,
  showToast,
  useDooTask,
} from '@/lib/dootask'
import { buildTableShareSummary } from '@/lib/format'
import { useLocale } from '@/lib/i18n'
import type {
  DooTaskDialog,
  Field,
  ShareConfig,
  TableRecord,
  ViewConfig,
} from '@/lib/types'

interface ShareDialogModalProps {
  open: boolean
  tableId: string | null
  tableName: string
  fields: Field[]
  records: TableRecord[]
  views: ViewConfig[]
  onClose: () => void
}

type ShareTab = 'public' | 'group'
type PublicSubTab = 'link' | 'embed'
type EmbedTheme = 'auto' | 'light' | 'dark'

async function copyTextSafe(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text)
      return true
    }
  } catch {
    // fallback below
  }
  try {
    const ta = document.createElement('textarea')
    ta.value = text
    ta.style.position = 'fixed'
    ta.style.opacity = '0'
    document.body.appendChild(ta)
    ta.select()
    const ok = document.execCommand('copy')
    ta.remove()
    return ok
  } catch {
    return false
  }
}

export function ShareDialogModal({
  open,
  tableId,
  tableName,
  fields,
  records,
  views,
  onClose,
}: ShareDialogModalProps) {
  const { t } = useLocale()
  const { hosted } = useDooTask()
  const [tab, setTab] = useState<ShareTab>('public')
  const [publicSubTab, setPublicSubTab] = useState<PublicSubTab>('link')

  // Freeze subtitle during modal exit transition so closing never flickers
  const frozenTableNameRef = useRef(tableName)
  if (open && tableName) {
    frozenTableNameRef.current = tableName
  }
  const displayTableName = open ? tableName : frozenTableNameRef.current

  // Public share state
  const [loadingShare, setLoadingShare] = useState(false)
  const [savingShare, setSavingShare] = useState(false)
  const [rotating, setRotating] = useState(false)
  const [shareCfg, setShareCfg] = useState<ShareConfig | null>(null)
  const [enabled, setEnabled] = useState(false)
  const [password, setPassword] = useState('')
  const [clearPassword, setClearPassword] = useState(false)
  const [expiresAt, setExpiresAt] = useState('')
  const [viewId, setViewId] = useState('')
  const [allowExport, setAllowExport] = useState(true)
  const [embedTheme, setEmbedTheme] = useState<EmbedTheme>('auto')
  const [embedHideHeader, setEmbedHideHeader] = useState(false)
  const [copiedKey, setCopiedKey] = useState<'url' | 'embed' | null>(null)

  // Group share state
  const [dialogs, setDialogs] = useState<DooTaskDialog[]>([])
  const [loadingDialogs, setLoadingDialogs] = useState(false)
  const [dialogId, setDialogId] = useState('')
  const [groupAvatarFailed, setGroupAvatarFailed] = useState(false)
  const [summary, setSummary] = useState('')
  const [sending, setSending] = useState(false)

  useEffect(() => {
    if (!open || !tableId) return
    setSummary(buildTableShareSummary(tableName, fields, records))
    setPassword('')
    setClearPassword(false)
    setCopiedKey(null)
    setPublicSubTab('link')

    setLoadingShare(true)
    void fetchTableShareApi(tableId)
      .then((cfg) => {
        setShareCfg(cfg)
        setEnabled(Boolean(cfg.enabled))
        setExpiresAt(cfg.expires_at ? cfg.expires_at.slice(0, 10) : '')
        setViewId(cfg.view_id ?? '')
        setAllowExport(Boolean(cfg.allow_export))
      })
      .catch(() => {
        setShareCfg(null)
        setEnabled(false)
      })
      .finally(() => setLoadingShare(false))

    setLoadingDialogs(true)
    void fetchDooTaskDialogs()
      .then((list) => {
        const nextList = Array.isArray(list) ? list : []
        setDialogs(nextList)
        // Only auto-select first dialog in standalone dropdown fallback mode
        if (!hosted && nextList.length > 0 && !dialogId) {
          setDialogId(String(nextList[0].id))
        }
      })
      .catch(() => {
        setDialogs([])
      })
      .finally(() => setLoadingDialogs(false))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, tableId, tableName])

  useEffect(() => {
    setGroupAvatarFailed(false)
  }, [dialogId])

  const publicUrl = useMemo(() => {
    if (!shareCfg?.token) return ''
    const path = shareCfg.share_path || `/apps/tables/s/${shareCfg.token}`
    if (path.startsWith('http://') || path.startsWith('https://')) return path
    const normalized = path.startsWith('/') ? path : `/${path}`
    return `${window.location.origin}${normalized}`
  }, [shareCfg])

  const embedCode = useMemo(() => {
    if (!publicUrl) return ''
    const params = new URLSearchParams()
    params.set('embed', '1')
    if (embedHideHeader) params.set('hideHeader', '1')
    if (embedTheme === 'light' || embedTheme === 'dark') {
      params.set('theme', embedTheme)
    }
    const src = `${publicUrl}?${params.toString()}`
    const styleParts = ['width:100%', 'min-height:480px', 'border:0']
    if (embedTheme === 'light' || embedTheme === 'dark') {
      styleParts.push(`color-scheme:${embedTheme}`)
    }
    return `<iframe src="${src}" style="${styleParts.join(';')};" loading="lazy" allowtransparency="true"></iframe>`
  }, [publicUrl, embedTheme, embedHideHeader])

  const selectedDialog = useMemo(() => {
    if (!dialogId) return null
    return dialogs.find((d) => String(d.id) === String(dialogId)) ?? null
  }, [dialogs, dialogId])

  async function saveShareSettings(overrides?: { enabled?: boolean }) {
    if (!tableId) return
    const nextEnabled = overrides?.enabled ?? enabled
    setSavingShare(true)
    try {
      const updated = await updateTableShareApi(tableId, {
        enabled: nextEnabled,
        password: password.trim() ? password.trim() : undefined,
        clear_password: clearPassword && !password.trim(),
        expires_at: expiresAt ? `${expiresAt}T23:59:59Z` : '',
        view_id: viewId || null,
        allow_export: allowExport,
      })
      setShareCfg(updated)
      setEnabled(updated.enabled)
      if (!updated.enabled) setPublicSubTab('link')
      setPassword('')
      setClearPassword(false)
      setExpiresAt(updated.expires_at ? updated.expires_at.slice(0, 10) : '')
      setViewId(updated.view_id ?? '')
      setAllowExport(updated.allow_export)
      await showToast('success', t('publicShareSaved'))
    } catch (err) {
      await showToast('error', (err as Error).message)
    } finally {
      setSavingShare(false)
    }
  }

  async function handleToggleEnabled() {
    const next = !enabled
    setEnabled(next)
    await saveShareSettings({ enabled: next })
  }

  async function handleRotateLink() {
    if (!tableId || rotating) return
    const ok = await confirmAction({
      title: t('publicShareRotateConfirmTitle'),
      content: t('publicShareRotateConfirmDesc'),
      okType: 'warning',
    })
    if (!ok) return
    setRotating(true)
    try {
      const updated = await rotateTableShareApi(tableId)
      setShareCfg(updated)
      await showToast('success', t('publicShareRotated'))
    } catch (err) {
      await showToast('error', (err as Error).message)
    } finally {
      setRotating(false)
    }
  }

  async function handleCopy(kind: 'url' | 'embed', text: string) {
    if (!text) return
    const ok = await copyTextSafe(text)
    if (ok) {
      setCopiedKey(kind)
      await showToast('success', t('publicShareCopied'))
      window.setTimeout(() => {
        setCopiedKey((prev) => (prev === kind ? null : prev))
      }, 2000)
    }
  }

  async function handlePickNativeGroup() {
    const currentNum = Number(dialogId)
    const picked = await pickDooTaskGroup({
      selected: currentNum > 0 ? [currentNum] : [],
      title: t('shareSelectDialog'),
      placeholder: t('shareDialogPlaceholder'),
    })
    if (picked === null) return
    if (picked <= 0) {
      setDialogId('')
      return
    }
    const nextId = String(picked)
    setDialogId(nextId)
    if (!dialogs.some((d) => String(d.id) === nextId)) {
      void fetchDooTaskDialogs()
        .then((list) => {
          if (Array.isArray(list) && list.length > 0) setDialogs(list)
        })
        .catch(() => {})
    }
  }

  async function handleSendGroup() {
    if (!tableId || !dialogId || !summary.trim()) return
    setSending(true)
    try {
      await shareTableToDialogApi(tableId, {
        dialog_id: Number(dialogId),
        title: tableName,
        summary: summary.trim(),
      })
      await showToast('success', t('shareSuccess'))
      onClose()
    } catch (err) {
      await showToast('error', (err as Error).message)
    } finally {
      setSending(false)
    }
  }

  const viewOptions = [
    { value: '', label: t('publicShareDefaultView') },
    ...views.map((v) => ({ value: v.id, label: v.name })),
  ]

  const dialogOptions = (Array.isArray(dialogs) ? dialogs : []).map((d) => ({
    value: String(d.id),
    label: d.people ? `${d.name} (${d.people})` : d.name,
  }))

  const hasPasswordActive = Boolean(shareCfg?.has_password) && !clearPassword
  const selectedGroupLabel = selectedDialog
    ? selectedDialog.people
      ? `${selectedDialog.name} (${selectedDialog.people})`
      : selectedDialog.name
    : dialogId
      ? t('shareGroupFallback', { id: dialogId })
      : ''

  return (
    <AnimatedModal
      open={open}
      onClose={onClose}
      title={t('shareModalTitle')}
      subtitle={displayTableName}
      maxWidthClass="max-w-xl"
      footer={
        tab === 'public' ? (
          <>
            <button
              type="button"
              onClick={onClose}
              className="h-10 rounded-full bg-[var(--fill-button)] px-4 text-sm font-medium text-[var(--text)] hover:bg-[var(--fill-button-hover)] md:h-8 md:text-[13px]"
            >
              {t('close')}
            </button>
            <button
              type="button"
              disabled={savingShare || loadingShare}
              onClick={() => void saveShareSettings()}
              className="h-10 rounded-full bg-[var(--brand)] px-4 text-sm font-medium text-white tb-hover-primary disabled:opacity-50 md:h-8 md:text-[13px]"
            >
              {savingShare ? t('saving') : t('save')}
            </button>
          </>
        ) : (
          <>
            <button
              type="button"
              onClick={onClose}
              className="h-10 rounded-full bg-[var(--fill-button)] px-4 text-sm font-medium text-[var(--text)] hover:bg-[var(--fill-button-hover)] md:h-8 md:text-[13px]"
            >
              {t('cancel')}
            </button>
            <button
              type="button"
              disabled={sending || !dialogId || !summary.trim()}
              onClick={() => void handleSendGroup()}
              className="inline-flex h-10 items-center gap-1.5 rounded-full bg-[var(--brand)] px-4 text-sm font-medium text-white tb-hover-primary disabled:opacity-50 md:h-8 md:text-[13px]"
            >
              <Send className="h-3.5 w-3.5" />
              <span>{sending ? t('saving') : t('shareSend')}</span>
            </button>
          </>
        )
      }
    >
      <div className="space-y-4">
        {/* Top-level Segmented 2-Tab Pill Switcher */}
        <div className="flex items-center gap-0.5 rounded-[12px] bg-[var(--fill)] p-0.5 select-none">
          <button
            type="button"
            onClick={() => setTab('public')}
            className={`inline-flex h-[28px] flex-1 items-center justify-center gap-1.5 whitespace-nowrap rounded-[10px] px-3 text-xs transition-all ${
              tab === 'public'
                ? 'bg-[var(--segment)] font-semibold text-[var(--text)] shadow-[var(--segment-shadow)]'
                : 'font-medium text-[var(--text-2)] hover:text-[var(--text)]'
            }`}
          >
            <Globe className="h-3.5 w-3.5 shrink-0" />
            <span className="leading-none">{t('shareTabPublic')}</span>
          </button>
          <button
            type="button"
            onClick={() => setTab('group')}
            className={`inline-flex h-[28px] flex-1 items-center justify-center gap-1.5 whitespace-nowrap rounded-[10px] px-3 text-xs transition-all ${
              tab === 'group'
                ? 'bg-[var(--segment)] font-semibold text-[var(--text)] shadow-[var(--segment-shadow)]'
                : 'font-medium text-[var(--text-2)] hover:text-[var(--text)]'
            }`}
          >
            <Send className="h-3.5 w-3.5 shrink-0" />
            <span className="leading-none">{t('shareTabGroup')}</span>
          </button>
        </div>

        {/* Tab 1: Public Read-Only Share */}
        {tab === 'public' ? (
          loadingShare ? (
            <div className="rounded-xl bg-[var(--fill-subtle)] py-10 text-center text-xs text-[var(--text-3)]">
              {t('loading')}
            </div>
          ) : (
            <div className="space-y-3.5">
              {/* Enable toggle row */}
              <div className="flex items-center justify-between gap-3 rounded-xl bg-[var(--fill-subtle)] p-3.5">
                <div className="min-w-0">
                  <div className="text-[13px] font-semibold text-[var(--text)]">
                    {t('publicShareEnable')}
                  </div>
                  <div className="mt-0.5 text-xs text-[var(--text-3)]">
                    {t('publicShareEnableDesc')}
                  </div>
                </div>
                <button
                  type="button"
                  role="switch"
                  aria-checked={enabled}
                  disabled={savingShare}
                  onClick={() => void handleToggleEnabled()}
                  className="tb-switch"
                />
              </div>

              {/* Compact Sub-Tab Switcher: Link & Settings vs Embed (iframe) */}
              {enabled && publicUrl && (
                <div className="flex items-center gap-1 border-b border-[var(--separator)] pb-2">
                  <button
                    type="button"
                    onClick={() => setPublicSubTab('link')}
                    className={`inline-flex h-7 items-center gap-1.5 whitespace-nowrap rounded-full px-3 text-xs transition ${
                      publicSubTab === 'link'
                        ? 'bg-[var(--primary-soft)] font-semibold text-[var(--primary-text)]'
                        : 'font-medium text-[var(--text-2)] hover:bg-[var(--fill)] hover:text-[var(--text)]'
                    }`}
                  >
                    <Link2 className="h-3.5 w-3.5 shrink-0" />
                    <span>{t('publicShareSubTabLink')}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setPublicSubTab('embed')}
                    className={`inline-flex h-7 items-center gap-1.5 whitespace-nowrap rounded-full px-3 text-xs transition ${
                      publicSubTab === 'embed'
                        ? 'bg-[var(--primary-soft)] font-semibold text-[var(--primary-text)]'
                        : 'font-medium text-[var(--text-2)] hover:bg-[var(--fill)] hover:text-[var(--text)]'
                    }`}
                  >
                    <Code2 className="h-3.5 w-3.5 shrink-0" />
                    <span>{t('publicShareSubTabEmbed')}</span>
                  </button>
                </div>
              )}

              {/* Sub-tab 1: Link + Access Settings */}
              {(!enabled || publicSubTab === 'link') && (
                <div className="space-y-3.5">
                  {enabled && publicUrl && (
                    <div className="space-y-2 rounded-xl border border-[var(--separator)] bg-[var(--block-2)] p-3.5">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-medium text-[var(--text-2)]">
                          {t('publicShareUrl')}
                        </span>
                        <button
                          type="button"
                          disabled={rotating}
                          onClick={() => void handleRotateLink()}
                          className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap text-[11px] text-[var(--text-3)] transition hover:text-[var(--text)] disabled:opacity-50"
                        >
                          <RefreshCw
                            className={`h-3 w-3 ${rotating ? 'animate-spin' : ''}`}
                          />
                          <span>{t('publicShareRotate')}</span>
                        </button>
                      </div>
                      <div className="flex min-w-0 items-center gap-1.5">
                        <input
                          type="text"
                          readOnly
                          value={publicUrl}
                          onFocus={(e) => e.currentTarget.select()}
                          className="tb-input flex-1 font-mono text-xs"
                        />
                        <button
                          type="button"
                          onClick={() => void handleCopy('url', publicUrl)}
                          className="inline-flex h-10 shrink-0 items-center gap-1 whitespace-nowrap rounded-[10px] bg-[var(--brand)] px-3 text-xs font-medium text-white tb-hover-primary md:h-8 md:rounded-lg"
                        >
                          {copiedKey === 'url' ? (
                            <Check className="h-3.5 w-3.5" />
                          ) : (
                            <Copy className="h-3.5 w-3.5" />
                          )}
                          <span>{t('publicShareCopyUrl')}</span>
                        </button>
                        <a
                          href={publicUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          title={t('publicShareOpen')}
                          className="flex h-10 w-10 shrink-0 items-center justify-center rounded-[10px] bg-[var(--fill-button)] text-[var(--text)] hover:bg-[var(--fill-button-hover)] md:h-8 md:w-8 md:rounded-lg"
                        >
                          <ExternalLink className="h-3.5 w-3.5" />
                        </a>
                      </div>
                    </div>
                  )}

                  {/* Settings Grid: Bound View & Expiration */}
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    <div className="min-w-0 space-y-1.5">
                      <label className="text-xs font-medium text-[var(--text-2)]">
                        {t('publicShareView')}
                      </label>
                      <AppSelect
                        value={viewId}
                        onValueChange={setViewId}
                        options={viewOptions}
                      />
                    </div>

                    <div className="min-w-0 space-y-1.5">
                      <label className="text-xs font-medium text-[var(--text-2)]">
                        {t('publicShareExpires')}
                      </label>
                      <div className="flex min-w-0 items-center gap-1.5">
                        <input
                          type="date"
                          className="tb-input flex-1"
                          value={expiresAt}
                          onChange={(e) => setExpiresAt(e.target.value)}
                        />
                        {expiresAt && (
                          <button
                            type="button"
                            onClick={() => setExpiresAt('')}
                            title={t('reset')}
                            className="flex h-10 w-10 shrink-0 items-center justify-center rounded-[10px] bg-[var(--fill)] text-[var(--text-3)] hover:bg-[var(--fill-hover)] hover:text-[var(--text)] md:h-8 md:w-8 md:rounded-lg"
                          >
                            <X className="h-3.5 w-3.5" />
                          </button>
                        )}
                      </div>
                    </div>
                  </div>

                  {/* Password */}
                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between gap-2">
                      <label className="flex items-center gap-1.5 text-xs font-medium text-[var(--text-2)]">
                        <Lock className="h-3.5 w-3.5 text-[var(--text-3)]" />
                        <span>{t('publicSharePassword')}</span>
                      </label>
                      {hasPasswordActive && (
                        <div className="flex items-center gap-2">
                          <span className="rounded-full bg-[var(--primary-soft)] px-2 py-0.5 text-[11px] font-medium text-[var(--primary-text)]">
                            {t('publicSharePasswordSet')}
                          </span>
                          <button
                            type="button"
                            onClick={() => {
                              setClearPassword(true)
                              setPassword('')
                            }}
                            className="text-[11px] text-[var(--danger-text)] hover:underline"
                          >
                            {t('publicSharePasswordClear')}
                          </button>
                        </div>
                      )}
                    </div>
                    <input
                      type="password"
                      className="tb-input"
                      value={password}
                      onChange={(e) => {
                        setPassword(e.target.value)
                        if (e.target.value) setClearPassword(false)
                      }}
                      placeholder={
                        hasPasswordActive
                          ? '••••••••（输入新密码可修改）'
                          : t('publicSharePasswordPlaceholder')
                      }
                    />
                  </div>

                  {/* Allow Export Toggle */}
                  <div className="flex items-center justify-between gap-3 rounded-xl bg-[var(--fill-subtle)] px-3.5 py-2.5">
                    <span className="text-xs font-medium text-[var(--text)]">
                      {t('publicShareAllowExport')}
                    </span>
                    <button
                      type="button"
                      role="switch"
                      aria-checked={allowExport}
                      onClick={() => setAllowExport((v) => !v)}
                      className="tb-switch"
                    />
                  </div>
                </div>
              )}

              {/* Sub-tab 2: iframe Embed Code Generator */}
              {enabled && embedCode && publicSubTab === 'embed' && (
                <div className="space-y-3 rounded-xl border border-[var(--separator)] bg-[var(--block-2)] p-3.5">
                  <div className="space-y-1">
                    <div className="flex items-center gap-1.5 text-xs font-semibold text-[var(--text)]">
                      <Code2 className="h-3.5 w-3.5 text-[var(--primary-text)]" />
                      <span>{t('publicShareEmbedTitle')}</span>
                    </div>
                    <p className="text-[11px] leading-relaxed text-[var(--text-3)]">
                      {t('publicShareEmbedDesc')}
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-0.5 rounded-[12px] bg-[var(--fill)] p-0.5 text-[11px] select-none">
                      {(['auto', 'light', 'dark'] as const).map((mode) => (
                        <button
                          key={mode}
                          type="button"
                          onClick={() => setEmbedTheme(mode)}
                          className={`inline-flex h-[28px] items-center whitespace-nowrap rounded-[10px] px-2.5 transition ${
                            embedTheme === mode
                              ? 'bg-[var(--segment)] font-medium text-[var(--text)] shadow-[var(--segment-shadow)]'
                              : 'text-[var(--text-3)] hover:text-[var(--text)]'
                          }`}
                        >
                          {t(
                            mode === 'auto'
                              ? 'publicShareThemeAuto'
                              : mode === 'light'
                                ? 'publicShareThemeLight'
                                : 'publicShareThemeDark',
                          )}
                        </button>
                      ))}
                    </div>

                    <button
                      type="button"
                      onClick={() => setEmbedHideHeader((v) => !v)}
                      className={`whitespace-nowrap rounded-lg px-2.5 py-1 text-[11px] font-medium transition ${
                        embedHideHeader
                          ? 'bg-[var(--primary-soft)] text-[var(--primary-text)]'
                          : 'bg-[var(--fill)] text-[var(--text-2)] hover:bg-[var(--fill-hover)]'
                      }`}
                    >
                      {t('publicShareHideHeader')}
                    </button>
                  </div>

                  <textarea
                    readOnly
                    rows={3}
                    value={embedCode}
                    onFocus={(e) => e.currentTarget.select()}
                    className="tb-textarea !min-h-[76px] py-2 font-mono text-[11px] leading-relaxed"
                  />

                  <div className="flex justify-end">
                    <button
                      type="button"
                      onClick={() => void handleCopy('embed', embedCode)}
                      className="inline-flex h-9 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full bg-[var(--brand)] px-4 text-xs font-medium text-white tb-hover-primary md:h-8"
                    >
                      {copiedKey === 'embed' ? (
                        <Check className="h-3.5 w-3.5" />
                      ) : (
                        <Copy className="h-3.5 w-3.5" />
                      )}
                      <span>{t('publicShareCopyEmbed')}</span>
                    </button>
                  </div>
                </div>
              )}
            </div>
          )
        ) : (
          /* Tab 2: DooTask Group Summary Share */
          <div className="space-y-4">
            <div className="space-y-1.5">
              <label className="text-xs font-medium text-[var(--text-2)]">
                {t('shareSelectDialog')}
              </label>

              {hosted ? (
                <div className="flex min-h-10 w-full min-w-0 items-center justify-between gap-2 rounded-[10px] bg-[var(--fill)] px-2.5 py-1.5 md:min-h-8 md:rounded-lg md:py-1">
                  <div className="flex min-w-0 flex-1 items-center gap-1.5">
                    {dialogId ? (
                      <span className="inline-flex max-w-full items-center gap-1.5 rounded-full bg-[var(--block)] py-0.5 pl-1 pr-1.5 text-xs font-medium text-[var(--text)] shadow-xs">
                        {selectedDialog?.avatar && !groupAvatarFailed ? (
                          <img
                            src={selectedDialog.avatar}
                            alt={selectedGroupLabel}
                            onError={() => setGroupAvatarFailed(true)}
                            className="h-5 w-5 shrink-0 rounded-full object-cover"
                          />
                        ) : (
                          <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-[var(--primary-soft)] text-[var(--primary-text)]">
                            <Users className="h-3 w-3" />
                          </span>
                        )}
                        <span className="truncate">{selectedGroupLabel}</span>
                        <button
                          type="button"
                          onClick={() => setDialogId('')}
                          aria-label={t('reset')}
                          className="flex h-4 w-4 shrink-0 items-center justify-center rounded-full text-[var(--text-3)] transition hover:bg-[var(--fill-hover)] hover:text-[var(--text)]"
                        >
                          <X className="h-3 w-3" />
                        </button>
                      </span>
                    ) : (
                      <button
                        type="button"
                        onClick={() => void handlePickNativeGroup()}
                        className="min-w-0 flex-1 truncate text-left text-sm text-[var(--text-3)] md:text-[13px]"
                      >
                        {t('shareDialogPlaceholder')}
                      </button>
                    )}
                  </div>

                  <button
                    type="button"
                    onClick={() => void handlePickNativeGroup()}
                    className="inline-flex h-7 shrink-0 items-center gap-1 whitespace-nowrap rounded-lg bg-[var(--block)] px-2.5 text-xs font-medium text-[var(--text)] shadow-xs transition hover:bg-[var(--fill-hover)]"
                  >
                    <Users className="h-3.5 w-3.5 shrink-0 text-[var(--primary-text)]" />
                    <span>
                      {dialogId ? t('shareChangeGroup') : t('sharePickGroup')}
                    </span>
                  </button>
                </div>
              ) : loadingDialogs ? (
                <div className="flex min-h-10 items-center rounded-[10px] bg-[var(--fill)] px-3 text-xs text-[var(--text-3)] md:min-h-8 md:rounded-lg">
                  {t('loading')}
                </div>
              ) : dialogOptions.length === 0 ? (
                <div className="rounded-lg bg-[var(--fill-subtle)] px-3 py-2.5 text-xs text-[var(--text-3)]">
                  {t('shareNoDialogs')}
                </div>
              ) : (
                <AppSelect
                  value={dialogId}
                  onValueChange={setDialogId}
                  options={dialogOptions}
                  placeholder={t('shareDialogPlaceholder')}
                />
              )}
            </div>

            <div className="space-y-1.5">
              <label className="text-xs font-medium text-[var(--text-2)]">
                {t('shareSummaryText')}
              </label>
              <textarea
                className="tb-textarea py-2.5 leading-relaxed"
                rows={7}
                value={summary}
                onChange={(e) => setSummary(e.target.value)}
              />
            </div>
          </div>
        )}
      </div>
    </AnimatedModal>
  )
}
