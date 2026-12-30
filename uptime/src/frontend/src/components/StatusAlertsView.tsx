import { useCallback, useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import {
  ArrowLeft,
  Bell,
  Check,
  Code2,
  Copy,
  ExternalLink,
  FileSpreadsheet,
  Globe,
  ImagePlus,
  Link2,
  Plus,
  Send,
  Share2,
  Trash2,
  Users,
  X,
} from 'lucide-react'
import { GroupChip, UserChip } from '#/components/UptimeBadges'
import { AppSelect } from '#/components/ui/AppSelect'
import {
  createStatusPageApi,
  deleteStatusPageApi,
  exportSlaReportApi,
  fetchSettings,
  fetchSlaExportData,
  fetchStatusPages,
  sendTestAlertApi,
  updateSettingsApi,
  updateStatusPageApi,
  uploadExportBase64Api,
  uploadLogoApi,
} from '#/lib/api'
import { buildSlaReportXlsxBase64 } from '#/lib/export'
import { useBackLayer } from '#/lib/back-intercept'
import { holdDrawerCapsule } from '#/lib/host-layout'
import {
  confirmAction,
  copyToClipboard,
  downloadDooTaskFile,
  fetchDooTaskUsersSafe,
  normalizeHostAvatar,
  pickDooTaskGroups,
  pickDooTaskUsers,
  showToast,
} from '#/lib/dootask'
import {
  buildEmbedIframeCode,
  buildPublicStatusUrl,
  type EmbedTheme,
} from '#/lib/embed'
import { useLocale } from '#/lib/i18n'
import { useAnimatedPresence } from '#/lib/use-animated-presence'
import type { AlertSettings, StatusPageConfig } from '#/lib/types'

interface Props {
  active?: boolean
  isAdmin: boolean
  availableGroups: Array<string>
}

function defaultRange() {
  const end = new Date()
  const start = new Date(end.getTime() - 29 * 86_400_000)
  return {
    startDate: start.toISOString().slice(0, 10),
    endDate: end.toISOString().slice(0, 10),
  }
}

export function StatusAlertsView({
  active = true,
  isAdmin,
  availableGroups,
}: Props) {
  const { t } = useLocale()
  const [pages, setPages] = useState<Array<StatusPageConfig>>([])
  const [settings, setSettings] = useState<AlertSettings | null>(null)
  const [loading, setLoading] = useState(true)
  const [hasLoaded, setHasLoaded] = useState(false)

  // Status page modals
  const [pageModalOpen, setPageModalOpen] = useState(false)
  const [editingPage, setEditingPage] = useState<StatusPageConfig | null>(null)
  const [sharingPage, setSharingPage] = useState<StatusPageConfig | null>(null)

  // Alert saving
  const [savingAlert, setSavingAlert] = useState(false)
  const [testingAlert, setTestingAlert] = useState(false)

  // SLA Export
  const range = defaultRange()
  const [startDate, setStartDate] = useState(range.startDate)
  const [endDate, setEndDate] = useState(range.endDate)
  const [exporting, setExporting] = useState(false)

  const loadAll = useCallback(async () => {
    setLoading(true)
    try {
      const [pRes, sRes] = await Promise.all([
        fetchStatusPages(),
        fetchSettings(),
      ])
      setPages(pRes.items ?? [])
      const loadedSettings = sRes.settings
      setSettings(loadedSettings)
      if (loadedSettings?.recipientUsers?.length) {
        const missingIds = loadedSettings.recipientUsers
          .filter(
            (u) =>
              !normalizeHostAvatar(u.avatar) ||
              !u.nickname ||
              u.nickname === `用户#${u.userid}`,
          )
          .map((u) => u.userid)
        if (missingIds.length > 0) {
          void fetchDooTaskUsersSafe(missingIds).then((profiles) => {
            if (!profiles || profiles.length === 0) return
            const byId = new Map(profiles.map((p) => [p.userid, p]))
            setSettings((prev) => {
              if (!prev) return prev
              return {
                ...prev,
                recipientUsers: prev.recipientUsers.map((u) => {
                  const p = byId.get(u.userid)
                  if (!p) return u
                  return {
                    ...u,
                    nickname:
                      !u.nickname || u.nickname === `用户#${u.userid}`
                        ? p.nickname
                        : u.nickname,
                    avatar: normalizeHostAvatar(u.avatar) || p.avatar,
                  }
                }),
              }
            })
          })
        }
      }
    } catch (err) {
      await showToast('error', (err as Error).message)
    } finally {
      setLoading(false)
      setHasLoaded(true)
    }
  }, [])

  useEffect(() => {
    if (!active) return
    void loadAll()
  }, [active, loadAll])

  async function handleDeletePage(page: StatusPageConfig) {
    const ok = await confirmAction({
      title: '删除公开状态页',
      content: `确定删除状态页「${page.title} (/s/${page.slug})」吗？`,
      okType: 'danger',
    })
    if (!ok) return
    try {
      await deleteStatusPageApi(page.id)
      await showToast('success', '状态页已删除')
      await loadAll()
    } catch (err) {
      await showToast('error', (err as Error).message)
    }
  }

  async function handlePickUsers() {
    if (!settings) return
    const res = await pickDooTaskUsers({
      selected: settings.recipientUsers.map((u) => u.userid),
    })
    if (res.status === 'unsupported') {
      await showToast('info', '请在工作台应用内使用选人组件')
      return
    }
    if (res.status === 'cancelled') return
    setSettings({ ...settings, recipientUsers: res.users })
  }

  async function handlePickGroups() {
    if (!settings) return
    const res = await pickDooTaskGroups({
      selected: settings.recipientGroups.map((g) => g.dialogId),
      existing: settings.recipientGroups,
    })
    if (res.status === 'unsupported') {
      await showToast('info', '请在工作台应用内使用选群组件')
      return
    }
    if (res.status === 'cancelled') return
    setSettings({ ...settings, recipientGroups: res.groups })
  }

  async function handleSaveSettings() {
    if (!settings) return
    setSavingAlert(true)
    try {
      const res = await updateSettingsApi(settings)
      setSettings(res.settings)
      await showToast('success', '告警策略已保存')
    } catch (err) {
      await showToast('error', (err as Error).message)
    } finally {
      setSavingAlert(false)
    }
  }

  async function handleTestAlert() {
    setTestingAlert(true)
    try {
      const res = await sendTestAlertApi()
      await showToast(res.sent ? 'success' : 'info', res.message)
    } catch (err) {
      await showToast('error', (err as Error).message)
    } finally {
      setTestingAlert(false)
    }
  }

  async function handleExport(format: 'xlsx' | 'csv') {
    setExporting(true)
    try {
      if (format === 'xlsx') {
        const data = await fetchSlaExportData({ startDate, endDate })
        const contentBase64 = await buildSlaReportXlsxBase64(
          data.summary ?? [],
          data.incidents ?? [],
        )
        const filename = `uptime-sla-${data.startDate}_${data.endDate}.xlsx`
        const res = await uploadExportBase64Api({
          filename,
          contentBase64,
          mime: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        })
        await downloadDooTaskFile(res.downloadUrl || res.url, res.filename)
        await showToast('success', `已生成 ${res.filename}`)
      } else {
        const res = await exportSlaReportApi({ startDate, endDate, format: 'csv' })
        await downloadDooTaskFile(res.downloadUrl, res.filename)
        await showToast('success', `已生成 ${res.filename}`)
      }
    } catch (err) {
      await showToast('error', (err as Error).message)
    } finally {
      setExporting(false)
    }
  }

  if (!hasLoaded && loading) {
    return (
      <div className="space-y-4">
        <div className="h-44 animate-pulse rounded-2xl bg-[var(--block)]" />
        <div className="h-44 animate-pulse rounded-2xl bg-[var(--block)]" />
      </div>
    )
  }

  return (
    <div className="space-y-4">
      {/* 1. 免登录公开状态页 */}
      <section className="space-y-3 rounded-2xl bg-[var(--block)] p-4 sm:p-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Globe className="h-4 w-4 text-[var(--brand)]" />
            <h2 className="text-sm font-semibold text-[var(--text)]">
              {t('statusPageSection')}
            </h2>
          </div>
          {isAdmin && (
            <button
              type="button"
              onClick={() => {
                setEditingPage(null)
                setPageModalOpen(true)
              }}
              className="inline-flex h-9 md:h-8 shrink-0 items-center gap-1 whitespace-nowrap rounded-full bg-primary px-3 text-xs font-medium text-primary-foreground up-hover-primary"
            >
              <Plus className="h-3.5 w-3.5 shrink-0" />
              {t('newStatusPage')}
            </button>
          )}
        </div>

        <div className="space-y-2.5">
          {pages.map((p) => (
            <div
              key={p.id}
              className="space-y-2.5 rounded-xl bg-[var(--block-2)] p-3.5"
            >
              <div className="flex flex-wrap items-start justify-between gap-2.5">
                <div className="flex min-w-0 flex-1 items-center gap-2.5">
                  {p.logoUrl ? (
                    <img
                      src={p.logoUrl}
                      alt={p.title}
                      className="h-9 w-9 shrink-0 rounded-lg bg-[var(--block)] object-contain p-1"
                    />
                  ) : (
                    <span className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-[var(--primary-soft)] text-[var(--primary-text)]">
                      <Globe className="h-4 w-4" />
                    </span>
                  )}
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="truncate text-sm font-semibold text-[var(--text)]">
                        {p.title}
                      </span>
                      <span
                        className={`rounded-full px-2 py-0.5 text-[10px] font-medium whitespace-nowrap ${
                          p.published
                            ? 'bg-[var(--primary-soft)] text-[var(--primary-text)]'
                            : 'bg-[var(--fill)] text-[var(--text-3)]'
                        }`}
                      >
                        {p.published ? '已发布' : '未发布'}
                      </span>
                    </div>
                    <div className="truncate font-mono text-[11px] text-[var(--text-3)]">
                      /apps/uptime/s/{p.slug}
                      {p.groups.length > 0
                        ? ` · 分组：${p.groups.join(' / ')}`
                        : ' · 展示全部分组'}
                    </div>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => setSharingPage(p)}
                    className="inline-flex h-8 shrink-0 items-center gap-1 whitespace-nowrap rounded-full bg-[var(--primary-soft)] px-3 text-xs font-medium text-[var(--primary-text)] hover:bg-[var(--primary-soft-hover)]"
                  >
                    <Share2 className="h-3 w-3 shrink-0" />
                    {t('shareAndEmbed')}
                  </button>
                  <a
                    href={`/apps/uptime/s/${encodeURIComponent(p.slug)}`}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex h-8 shrink-0 items-center gap-1 whitespace-nowrap rounded-full bg-[var(--fill-button)] px-2.5 text-xs font-medium text-[var(--text)] up-hover-fill"
                  >
                    <ExternalLink className="h-3 w-3 shrink-0" />
                    {t('openPublicPage')}
                  </a>
                  {isAdmin && (
                    <>
                      <button
                        type="button"
                        onClick={() => {
                          setEditingPage(p)
                          setPageModalOpen(true)
                        }}
                        className="inline-flex h-8 shrink-0 items-center whitespace-nowrap rounded-full bg-[var(--fill-button)] px-2.5 text-xs font-medium text-[var(--text)] up-hover-fill"
                      >
                        {t('edit')}
                      </button>
                      {p.slug !== 'main' && (
                        <button
                          type="button"
                          onClick={() => void handleDeletePage(p)}
                          className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-[var(--danger-soft)] text-[var(--danger-text)]"
                          aria-label={t('delete')}
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      )}
                    </>
                  )}
                </div>
              </div>
            </div>
          ))}
        </div>
      </section>

      {/* 2. DooTask 告警策略与 oncall 联动 */}
      {settings && (
        <section className="space-y-4 rounded-2xl bg-[var(--block)] p-4 sm:p-5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Bell className="h-4 w-4 text-[var(--brand)]" />
              <h2 className="text-sm font-semibold text-[var(--text)]">
                {t('alertPolicySection')}
              </h2>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                disabled={testingAlert}
                onClick={() => void handleTestAlert()}
                className="inline-flex h-9 md:h-8 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full bg-[var(--fill-button)] px-3.5 text-xs font-medium text-[var(--text)] up-hover-fill disabled:opacity-60"
              >
                <Send className="h-3.5 w-3.5 shrink-0" />
                {testingAlert ? '发送中…' : t('testAlertBtn')}
              </button>
              {isAdmin && (
                <button
                  type="button"
                  disabled={savingAlert}
                  onClick={() => void handleSaveSettings()}
                  className="inline-flex h-9 md:h-8 shrink-0 items-center whitespace-nowrap rounded-full bg-primary px-4 text-xs font-medium text-primary-foreground up-hover-primary disabled:opacity-60"
                >
                  {savingAlert ? '保存中…' : t('saveSettingsBtn')}
                </button>
              )}
            </div>
          </div>

          <div className="space-y-3">
            <div className="flex items-center justify-between gap-3 rounded-xl bg-[var(--block-2)] px-3.5 py-2.5">
              <span className="text-xs font-medium text-[var(--text)]">
                {t('alertEnabledLabel')}
              </span>
              <button
                type="button"
                role="switch"
                disabled={!isAdmin}
                aria-checked={settings.enabled}
                onClick={() =>
                  setSettings({ ...settings, enabled: !settings.enabled })
                }
                className="up-switch"
              />
            </div>

            <div className="flex items-center justify-between gap-3 rounded-xl bg-[var(--block-2)] px-3.5 py-2.5">
              <span className="text-xs font-medium text-[var(--text)]">
                {t('sslAlertEnabledLabel')}
              </span>
              <button
                type="button"
                role="switch"
                disabled={!isAdmin}
                aria-checked={settings.sslAlertEnabled}
                onClick={() =>
                  setSettings({
                    ...settings,
                    sslAlertEnabled: !settings.sslAlertEnabled,
                  })
                }
                className="up-switch"
              />
            </div>

            {/* 固定接收成员 */}
            <div className="space-y-2 rounded-xl bg-[var(--block-2)] p-3.5">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-medium text-[var(--text)]">
                  {t('recipientsLabel')}
                </span>
                {isAdmin && (
                  <button
                    type="button"
                    onClick={() => void handlePickUsers()}
                    className="inline-flex h-9 md:h-8 shrink-0 items-center gap-1 whitespace-nowrap rounded-full bg-[var(--fill-button)] px-3 text-xs font-medium text-[var(--text)] up-hover-fill"
                  >
                    <Users className="h-3.5 w-3.5 shrink-0" />
                    {t('pickMembers')}
                  </button>
                )}
              </div>
              <div className="flex min-h-10 md:min-h-8 flex-wrap items-center gap-1.5 rounded-[10px] md:rounded-lg bg-[var(--block)] px-2.5 py-1.5">
                {settings.recipientUsers.length === 0 ? (
                  <span className="text-xs text-[var(--text-3)]">
                    未指定时默认发送给已配置的巡检管理员
                  </span>
                ) : (
                  settings.recipientUsers.map((u) => (
                    <UserChip
                      key={u.userid}
                      user={u}
                      onRemove={
                        isAdmin
                          ? () =>
                              setSettings({
                                ...settings,
                                recipientUsers: settings.recipientUsers.filter(
                                  (item) => item.userid !== u.userid,
                                ),
                              })
                          : undefined
                      }
                    />
                  ))
                )}
              </div>
            </div>

            {/* 告警通知群组 */}
            <div className="space-y-2 rounded-xl bg-[var(--block-2)] p-3.5">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-medium text-[var(--text)]">
                  {t('recipientGroupsLabel')}
                </span>
                {isAdmin && (
                  <button
                    type="button"
                    onClick={() => void handlePickGroups()}
                    className="inline-flex h-9 md:h-8 shrink-0 items-center gap-1 whitespace-nowrap rounded-full bg-[var(--fill-button)] px-3 text-xs font-medium text-[var(--text)] up-hover-fill"
                  >
                    <Users className="h-3.5 w-3.5 shrink-0" />
                    {t('pickGroups')}
                  </button>
                )}
              </div>
              <div className="flex min-h-10 md:min-h-8 flex-wrap items-center gap-1.5 rounded-[10px] md:rounded-lg bg-[var(--block)] px-2.5 py-1.5">
                {settings.recipientGroups.length === 0 ? (
                  <span className="text-xs text-[var(--text-3)]">
                    暂未绑定告警群组，可点击「选择群组」推送至运维群
                  </span>
                ) : (
                  settings.recipientGroups.map((g) => (
                    <GroupChip
                      key={g.dialogId}
                      group={g}
                      onRemove={
                        isAdmin
                          ? () =>
                              setSettings({
                                ...settings,
                                recipientGroups:
                                  settings.recipientGroups.filter(
                                    (item) => item.dialogId !== g.dialogId,
                                  ),
                              })
                          : undefined
                      }
                    />
                  ))
                )}
              </div>
            </div>

            {/* 可选联动 oncall 插件 */}
            <div className="space-y-2.5 rounded-xl bg-[var(--block-2)] p-3.5">
              <div className="flex items-center justify-between gap-3">
                <div className="min-w-0">
                  <div className="text-xs font-medium text-[var(--text)]">
                    {t('oncallSectionLabel')}
                  </div>
                  <div className="text-[11px] text-[var(--text-3)]">
                    触发故障告警时自动读取 oncall 插件当前值班人并同步推送；未安装时自动降级。
                  </div>
                </div>
                <button
                  type="button"
                  role="switch"
                  disabled={!isAdmin}
                  aria-checked={settings.oncallEnabled}
                  onClick={() =>
                    setSettings({
                      ...settings,
                      oncallEnabled: !settings.oncallEnabled,
                    })
                  }
                  className="up-switch"
                />
              </div>
              {settings.oncallEnabled && (
                <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                  <div className="min-w-0 space-y-1">
                    <label className="text-[11px] text-[var(--text-2)]">
                      {t('oncallScheduleSlugLabel')}
                    </label>
                    <input
                      disabled={!isAdmin}
                      value={settings.oncallScheduleSlug}
                      onChange={(e) =>
                        setSettings({
                          ...settings,
                          oncallScheduleSlug: e.target.value,
                        })
                      }
                      placeholder="留空查全部，或填如 sre-core"
                      className="up-input"
                    />
                  </div>
                  <div className="min-w-0 space-y-1">
                    <label className="text-[11px] text-[var(--text-2)]">
                      oncall 只读接口地址
                    </label>
                    <input
                      disabled={!isAdmin}
                      value={settings.oncallBaseUrl}
                      onChange={(e) =>
                        setSettings({
                          ...settings,
                          oncallBaseUrl: e.target.value,
                        })
                      }
                      className="up-input"
                    />
                  </div>
                </div>
              )}
            </div>
          </div>
        </section>
      )}

      {/* 3. 月度 SLA 真 Excel 报表导出 */}
      <section className="min-w-0 space-y-3 rounded-2xl bg-[var(--block)] p-4 sm:p-5">
        <div className="flex items-center gap-2">
          <FileSpreadsheet className="h-4 w-4 text-[var(--brand)]" />
          <h2 className="text-sm font-semibold text-[var(--text)]">
            {t('slaExportSection')}
          </h2>
        </div>
        <p className="text-xs text-[var(--text-2)]">{t('slaExportDesc')}</p>
        <div className="grid grid-cols-1 gap-3 sm:flex sm:flex-wrap sm:items-end">
          <div className="min-w-0 w-full space-y-1 sm:w-44">
            <label className="block text-[11px] text-[var(--text-2)]">
              {t('exportStartDate')}
            </label>
            <input
              type="date"
              value={startDate}
              onChange={(e) => setStartDate(e.target.value)}
              className="up-input"
            />
          </div>
          <div className="min-w-0 w-full space-y-1 sm:w-44">
            <label className="block text-[11px] text-[var(--text-2)]">
              {t('exportEndDate')}
            </label>
            <input
              type="date"
              value={endDate}
              onChange={(e) => setEndDate(e.target.value)}
              className="up-input"
            />
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={exporting}
              onClick={() => void handleExport('xlsx')}
              className="inline-flex h-10 md:h-8 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full bg-primary px-4 text-sm md:text-[13px] font-medium text-primary-foreground up-hover-primary disabled:opacity-60"
            >
              <FileSpreadsheet className="h-3.5 w-3.5 shrink-0" />
              {exporting ? '生成中…' : t('exportXlsxBtn')}
            </button>
            <button
              type="button"
              disabled={exporting}
              onClick={() => void handleExport('csv')}
              className="inline-flex h-10 md:h-8 shrink-0 items-center whitespace-nowrap rounded-full bg-[var(--fill-button)] px-4 text-sm md:text-[13px] font-medium text-[var(--text)] up-hover-fill disabled:opacity-60"
            >
              {t('exportCsvBtn')}
            </button>
          </div>
        </div>
      </section>

      {/* 公开状态页分享与嵌入弹窗（分段双 Tab：链接与二维码 / 嵌入网站 iframe） */}
      <StatusPageShareModal
        page={sharingPage}
        onClose={() => setSharingPage(null)}
      />

      {/* 状态页配置弹窗 */}
      <StatusPageModal
        open={pageModalOpen}
        editing={editingPage}
        availableGroups={availableGroups}
        onClose={() => setPageModalOpen(false)}
        onSaved={() => void loadAll()}
      />
    </div>
  )
}

type ShareTab = 'link' | 'embed'

function StatusPageShareModal({
  page,
  onClose,
}: {
  page: StatusPageConfig | null
  onClose: () => void
}) {
  const { t } = useLocale()
  const open = Boolean(page)
  const { rendered, state } = useAnimatedPresence(open, 180)
  useBackLayer(open, onClose)

  const [cachedPage, setCachedPage] = useState<StatusPageConfig | null>(page)
  const [activeTab, setActiveTab] = useState<ShareTab>('link')
  const [hideHeader, setHideHeader] = useState(false)
  const [embedTheme, setEmbedTheme] = useState<EmbedTheme>('auto')
  const [embedLang, setEmbedLang] = useState<'' | 'zh' | 'en'>('')
  const [qrDataUrl, setQrDataUrl] = useState('')
  const [copiedKey, setCopiedKey] = useState<'link' | 'code' | null>(null)

  useEffect(() => {
    if (page) {
      setCachedPage(page)
      setActiveTab('link')
      setCopiedKey(null)
    }
  }, [page])

  const activePage = open ? (page ?? cachedPage) : cachedPage
  const origin =
    typeof window !== 'undefined' ? window.location.origin : 'https://example.com'
  const directUrl = activePage
    ? buildPublicStatusUrl(origin, activePage.slug)
    : ''
  const iframeCode = activePage
    ? buildEmbedIframeCode(origin, activePage.slug, {
        hideHeader,
        theme: embedTheme,
        lang: embedLang,
      })
    : ''

  // 退场期间冻结二维码内容，防止关闭动画抖动；按需动态加载 qrcode
  useEffect(() => {
    if (!open || !directUrl) return
    let cancelled = false
    void import('qrcode')
      .then((mod) => {
        const qr = mod.default ?? mod
        return qr.toDataURL(directUrl, { width: 176, margin: 1 })
      })
      .then((url) => {
        if (!cancelled) setQrDataUrl(url)
      })
      .catch(() => {})
    return () => {
      cancelled = true
    }
  }, [open, directUrl])

  if (!rendered || !activePage) return null

  async function handleCopy(text: string, key: 'link' | 'code') {
    const ok = await copyToClipboard(text)
    if (ok) {
      setCopiedKey(key)
      await showToast('success', t('copied'))
      window.setTimeout(() => setCopiedKey(null), 1800)
    } else {
      await showToast('info', text)
    }
  }

  const shareModalNode = (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center px-4"
      style={{
        paddingTop: 'calc(var(--overlay-top, 0px) + 12px)',
        paddingBottom: 'calc(var(--safe-area-bottom, 0px) + 12px)',
      }}
    >
      <div
        data-state={state}
        onClick={onClose}
        className="up-backdrop fixed inset-0 bg-[var(--mask)]"
      />
      <div
        role="dialog"
        aria-modal="true"
        data-state={state}
        className="up-modal-panel relative z-10 flex max-h-full w-full max-w-lg flex-col overflow-hidden rounded-2xl bg-[var(--block)]"
        style={{
          boxShadow: 'var(--overlay-shadow)',
        }}
      >
        <div className="flex shrink-0 items-center justify-between gap-2 border-b border-[var(--separator)] px-5 py-3.5">
          <div className="flex min-w-0 items-center gap-2">
            <Globe className="h-4 w-4 shrink-0 text-[var(--primary-text)]" />
            <h2 className="truncate text-[15px] font-semibold text-[var(--text)]">
              {t('shareModalTitle')}
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-[var(--text-2)] up-hover-fill"
            aria-label={t('close')}
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="min-h-0 flex-1 space-y-3.5 overflow-y-auto overscroll-contain p-4 sm:p-5">
          {!activePage.published && (
            <div className="rounded-xl bg-[var(--warning-soft)] px-3.5 py-2.5 text-xs text-[var(--warning-text)]">
              {t('shareUnpublishedHint')}
            </div>
          )}

          {/* 分段双 Tab：链接与二维码 / 嵌入网站 (iframe) */}
          <div
            role="tablist"
            className="grid grid-cols-2 gap-0.5 rounded-[12px] bg-[var(--fill)] p-0.5"
          >
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'link'}
              onClick={() => setActiveTab('link')}
              className={`inline-flex h-[28px] items-center justify-center gap-1.5 whitespace-nowrap rounded-[10px] px-3 text-xs font-medium transition-all ${
                activeTab === 'link'
                  ? 'bg-[var(--segment)] font-semibold text-[var(--text)] shadow-[var(--segment-shadow)]'
                  : 'text-[var(--text-2)] hover:text-[var(--text)]'
              }`}
            >
              <Link2 className="h-3.5 w-3.5 shrink-0" />
              <span className="truncate">{t('shareTabLink')}</span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'embed'}
              onClick={() => setActiveTab('embed')}
              className={`inline-flex h-[28px] items-center justify-center gap-1.5 whitespace-nowrap rounded-[10px] px-3 text-xs font-medium transition-all ${
                activeTab === 'embed'
                  ? 'bg-[var(--segment)] font-semibold text-[var(--text)] shadow-[var(--segment-shadow)]'
                  : 'text-[var(--text-2)] hover:text-[var(--text)]'
              }`}
            >
              <Code2 className="h-3.5 w-3.5 shrink-0" />
              <span className="truncate">{t('shareTabEmbed')}</span>
            </button>
          </div>

          {activeTab === 'link' ? (
            <div className="space-y-3.5">
              <div className="space-y-1.5">
                <label className="text-xs font-medium text-[var(--text-2)]">
                  {t('shareDirectLinkLabel')}
                </label>
                <div className="flex items-center gap-2">
                  <input
                    readOnly
                    value={directUrl}
                    className="up-input flex-1 min-w-0 font-mono text-xs"
                  />
                  <button
                    type="button"
                    onClick={() => void handleCopy(directUrl, 'link')}
                    className="inline-flex h-10 md:h-8 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-[10px] md:rounded-lg bg-primary px-3.5 text-xs font-medium text-primary-foreground up-hover-primary"
                  >
                    {copiedKey === 'link' ? (
                      <Check className="h-3.5 w-3.5 shrink-0" />
                    ) : (
                      <Copy className="h-3.5 w-3.5 shrink-0" />
                    )}
                    <span>{t('copyDirectLink')}</span>
                  </button>
                  <a
                    href={directUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex h-10 w-10 md:h-8 md:w-8 shrink-0 items-center justify-center rounded-[10px] md:rounded-lg bg-[var(--fill-button)] text-[var(--text)] up-hover-fill"
                    title={t('openPublicPage')}
                    aria-label={t('openPublicPage')}
                  >
                    <ExternalLink className="h-3.5 w-3.5" />
                  </a>
                </div>
              </div>

              <div className="flex items-center gap-3.5 rounded-xl bg-[var(--block-2)] p-3.5">
                <div className="flex h-28 w-28 shrink-0 items-center justify-center rounded-lg border border-[var(--separator)] bg-white p-1.5">
                  {qrDataUrl ? (
                    <img
                      src={qrDataUrl}
                      alt="Status Page QR Code"
                      className="h-full w-full object-contain"
                    />
                  ) : (
                    <div className="h-full w-full animate-pulse rounded bg-[var(--fill)]" />
                  )}
                </div>
                <div className="min-w-0 flex-1 space-y-1.5">
                  <div className="line-clamp-2 text-sm font-medium leading-snug text-[var(--text)]">
                    {activePage.title}
                  </div>
                  <div className="truncate font-mono text-[11px] text-[var(--text-3)]">
                    /apps/uptime/s/{activePage.slug}
                  </div>
                  <p className="text-xs leading-relaxed text-[var(--text-2)]">
                    {t('shareQrHint')}
                  </p>
                </div>
              </div>
            </div>
          ) : (
            <div className="space-y-3">
              <div className="flex items-center justify-between gap-3 rounded-xl bg-[var(--block-2)] px-3.5 py-2.5 text-xs">
                <span className="font-medium text-[var(--text)]">
                  {t('embedHideHeader')}
                </span>
                <button
                  type="button"
                  role="switch"
                  aria-checked={hideHeader}
                  onClick={() => setHideHeader((v) => !v)}
                  className="up-switch"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div className="min-w-0 space-y-1">
                  <label className="block text-xs text-[var(--text-2)]">
                    {t('embedTheme')}
                  </label>
                  <AppSelect
                    variant="field"
                    value={embedTheme}
                    onValueChange={(v) => setEmbedTheme(v as EmbedTheme)}
                    options={[
                      { value: 'auto', label: t('embedThemeAuto') },
                      { value: 'light', label: t('embedThemeLight') },
                      { value: 'dark', label: t('embedThemeDark') },
                    ]}
                    aria-label={t('embedTheme')}
                  />
                </div>
                <div className="min-w-0 space-y-1">
                  <label className="block text-xs text-[var(--text-2)]">
                    {t('embedLang')}
                  </label>
                  <AppSelect
                    variant="field"
                    value={embedLang}
                    onValueChange={(v) => setEmbedLang(v as '' | 'zh' | 'en')}
                    options={[
                      { value: '', label: t('embedLangAuto') },
                      { value: 'zh', label: '中文 (zh)' },
                      { value: 'en', label: 'English (en)' },
                    ]}
                    aria-label={t('embedLang')}
                  />
                </div>
              </div>

              <div className="space-y-1.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-medium text-[var(--text-2)]">
                    {t('embedCodeLabel')}
                  </span>
                  <button
                    type="button"
                    onClick={() => void handleCopy(iframeCode, 'code')}
                    className="inline-flex h-8 shrink-0 items-center gap-1 whitespace-nowrap rounded-lg bg-[var(--primary-soft)] px-2.5 text-xs font-medium text-[var(--primary-text)] hover:bg-[var(--primary-soft-hover)]"
                  >
                    {copiedKey === 'code' ? (
                      <Check className="h-3.5 w-3.5 shrink-0" />
                    ) : (
                      <Copy className="h-3.5 w-3.5 shrink-0" />
                    )}
                    <span>{t('copyEmbedCode')}</span>
                  </button>
                </div>
                <pre className="select-all overflow-x-auto whitespace-pre-wrap break-all rounded-xl bg-[var(--block-2)] p-3 font-mono text-[11px] leading-relaxed text-[var(--text-2)]">
                  {iframeCode}
                </pre>
                <p className="text-[11px] leading-relaxed text-[var(--text-3)]">
                  {t('embedResizeHint')}
                </p>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  )

  return typeof document !== 'undefined'
    ? createPortal(shareModalNode, document.body)
    : shareModalNode
}

function StatusPageModal({
  open,
  editing,
  availableGroups,
  onClose,
  onSaved,
}: {
  open: boolean
  editing: StatusPageConfig | null
  availableGroups: Array<string>
  onClose: () => void
  onSaved: () => void
}) {
  const { t } = useLocale()
  const { rendered, state } = useAnimatedPresence(open, 200)
  useBackLayer(open, onClose)

  useEffect(() => {
    if (!open) return
    return holdDrawerCapsule()
  }, [open])

  const retainedEditingRef = useRef<StatusPageConfig | null>(editing)
  if (open) {
    retainedEditingRef.current = editing
  }
  const displayEditing = open ? editing : retainedEditingRef.current

  const [slug, setSlug] = useState('')
  const [title, setTitle] = useState('')
  const [subtitle, setSubtitle] = useState('')
  const [logoFileId, setLogoFileId] = useState<string | null>(null)
  const [logoUrl, setLogoUrl] = useState('')
  const [groups, setGroups] = useState<Array<string>>([])
  const [showIncidents, setShowIncidents] = useState(true)
  const [published, setPublished] = useState(true)
  const [uploading, setUploading] = useState(false)
  const [saving, setSaving] = useState(false)

  useEffect(() => {
    if (!open) return
    if (editing) {
      setSlug(editing.slug)
      setTitle(editing.title)
      setSubtitle(editing.subtitle)
      setLogoFileId(editing.logoFileId)
      setLogoUrl(editing.logoUrl)
      setGroups(editing.groups)
      setShowIncidents(editing.showIncidents)
      setPublished(editing.published)
    } else {
      setSlug('')
      setTitle('')
      setSubtitle('')
      setLogoFileId(null)
      setLogoUrl('')
      setGroups([])
      setShowIncidents(true)
      setPublished(true)
    }
  }, [open, editing])

  if (!rendered) return null

  function toggleGroup(g: string) {
    setGroups((prev) =>
      prev.includes(g) ? prev.filter((x) => x !== g) : [...prev, g],
    )
  }

  async function handleLogoChange(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0]
    e.target.value = ''
    if (!file) return
    setUploading(true)
    try {
      const res = await uploadLogoApi(file)
      setLogoFileId(res.logo.id)
      setLogoUrl(res.logo.url)
      await showToast('success', '品牌 Logo 上传成功')
    } catch (err) {
      await showToast('error', (err as Error).message)
    } finally {
      setUploading(false)
    }
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault()
    if (!slug.trim() || !title.trim()) {
      await showToast('warning', '请填写路径标识与状态页标题')
      return
    }
    setSaving(true)
    try {
      const payload = {
        slug: slug.trim(),
        title: title.trim(),
        subtitle: subtitle.trim(),
        logoFileId,
        logoUrl,
        groups,
        showIncidents,
        published,
      }
      if (editing) {
        await updateStatusPageApi(editing.id, payload)
        await showToast('success', '状态页已更新')
      } else {
        await createStatusPageApi(payload)
        await showToast('success', '状态页已创建')
      }
      onSaved()
      onClose()
    } catch (err) {
      await showToast('error', (err as Error).message)
    } finally {
      setSaving(false)
    }
  }

  const drawerNode = (
    <div className="fixed inset-0 z-50 flex justify-end">
      <div
        data-state={state}
        onClick={onClose}
        className="up-backdrop fixed inset-0 bg-[var(--mask)]"
      />
      <aside
        role="dialog"
        aria-modal="true"
        data-state={state}
        className="up-drawer-panel relative z-10 flex h-full w-full flex-col bg-[var(--block)] md:max-w-[540px]"
        style={{ boxShadow: 'var(--drawer-shadow)' }}
      >
        <div className="up-drawer-header border-b border-[var(--separator)]">
          <button
            type="button"
            onClick={onClose}
            className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-[var(--fill)] text-[var(--text)] up-hover-fill"
            aria-label={t('close')}
          >
            <ArrowLeft className="h-4 w-4 md:hidden" />
            <X className="hidden h-4 w-4 md:block" />
          </button>
          <h2 className="min-w-0 flex-1 truncate text-[15px] font-semibold text-[var(--text)]">
            {displayEditing ? '编辑公开状态页' : t('newStatusPage')}
          </h2>
        </div>

        <form
          onSubmit={(e) => void handleSubmit(e)}
          className="flex min-h-0 flex-1 flex-col overflow-hidden"
        >
          <div className="min-h-0 flex-1 space-y-4 overflow-y-auto overscroll-contain px-4 py-4 md:px-5">
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div className="min-w-0 space-y-1">
                <label className="text-xs font-medium text-[var(--text-2)]">
                  路径标识 (slug) *
                </label>
                <input
                  value={slug}
                  onChange={(e) => setSlug(e.target.value)}
                  placeholder="main"
                  className="up-input"
                  required
                />
              </div>
              <div className="min-w-0 space-y-1">
                <label className="text-xs font-medium text-[var(--text-2)]">
                  状态页标题 *
                </label>
                <input
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  placeholder="企业核心服务状态页"
                  className="up-input"
                  required
                />
              </div>
            </div>

            <div className="space-y-1">
              <label className="text-xs font-medium text-[var(--text-2)]">
                副标题说明
              </label>
              <input
                value={subtitle}
                onChange={(e) => setSubtitle(e.target.value)}
                placeholder="实时公开核心服务运行状态与 90 天可用率"
                className="up-input"
              />
            </div>

            {/* 品牌 Logo 上传（严格 png/jpg/webp/gif） */}
            <div className="space-y-2 rounded-xl bg-[var(--block-2)] p-3">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2.5">
                  {logoUrl ? (
                    <img
                      src={logoUrl}
                      alt="Brand Logo"
                      className="h-10 w-10 rounded-lg bg-[var(--block)] object-contain p-1"
                    />
                  ) : (
                    <span className="inline-flex h-10 w-10 items-center justify-center rounded-lg bg-[var(--fill)] text-[var(--text-3)]">
                      <ImagePlus className="h-4 w-4" />
                    </span>
                  )}
                  <div>
                    <div className="text-xs font-medium text-[var(--text)]">
                      {t('uploadLogo')}
                    </div>
                    <div className="text-[11px] text-[var(--text-3)]">
                      {t('logoHint')}
                    </div>
                  </div>
                </div>
                <div className="flex shrink-0 items-center gap-1.5">
                  <label className="inline-flex h-8 shrink-0 cursor-pointer items-center whitespace-nowrap rounded-full bg-[var(--fill-button)] px-3 text-xs font-medium text-[var(--text)] up-hover-fill">
                    {uploading ? '上传中…' : '选择图片'}
                    <input
                      type="file"
                      accept="image/png,image/jpeg,image/webp,image/gif"
                      className="hidden"
                      disabled={uploading}
                      onChange={(e) => void handleLogoChange(e)}
                    />
                  </label>
                  {logoUrl && (
                    <button
                      type="button"
                      onClick={() => {
                        setLogoFileId(null)
                        setLogoUrl('')
                      }}
                      className="inline-flex h-8 shrink-0 items-center whitespace-nowrap rounded-full bg-[var(--danger-soft)] px-2.5 text-xs text-[var(--danger-text)]"
                    >
                      移除
                    </button>
                  )}
                </div>
              </div>
            </div>

            {/* 展示分组 */}
            <div className="space-y-1.5">
              <label className="text-xs font-medium text-[var(--text-2)]">
                展示监控分组（不勾选则展示全部分组）
              </label>
              <div className="flex flex-wrap gap-1.5">
                {availableGroups.map((g) => {
                  const active = groups.includes(g)
                  return (
                    <button
                      key={g}
                      type="button"
                      onClick={() => toggleGroup(g)}
                      className={`h-7 rounded-full px-3 text-xs font-medium transition ${
                        active
                          ? 'bg-[var(--primary-soft)] text-[var(--primary-text)] ring-1 ring-inset ring-[var(--brand)]'
                          : 'bg-[var(--fill)] text-[var(--text-2)]'
                      }`}
                    >
                      {g}
                    </button>
                  )
                })}
              </div>
            </div>

            <div className="flex items-center justify-between rounded-xl bg-[var(--block-2)] px-3.5 py-2.5 text-xs">
              <span>展示近期故障与维护时间线</span>
              <button
                type="button"
                role="switch"
                aria-checked={showIncidents}
                onClick={() => setShowIncidents((v) => !v)}
                className="up-switch"
              />
            </div>

            <div className="flex items-center justify-between rounded-xl bg-[var(--block-2)] px-3.5 py-2.5 text-xs">
              <span>公开访问（免登录）</span>
              <button
                type="button"
                role="switch"
                aria-checked={published}
                onClick={() => setPublished((v) => !v)}
                className="up-switch"
              />
            </div>
          </div>

          <div className="flex shrink-0 items-center justify-end gap-2 border-t border-[var(--separator)] px-4 pt-3 pb-[calc(20px+var(--safe-area-bottom,0px))] md:px-5">
            <button
              type="button"
              onClick={onClose}
              className="h-8 pointer-coarse:h-10 shrink-0 whitespace-nowrap rounded-full bg-[var(--fill-button)] px-4 text-[13px] pointer-coarse:text-sm font-medium text-[var(--text)] up-hover-fill"
            >
              {t('cancel')}
            </button>
            <button
              type="submit"
              disabled={saving}
              className="h-8 pointer-coarse:h-10 shrink-0 whitespace-nowrap rounded-full bg-primary px-4 text-[13px] pointer-coarse:text-sm font-medium text-primary-foreground up-hover-primary disabled:opacity-60"
            >
              {saving ? '保存中…' : t('save')}
            </button>
          </div>
        </form>
      </aside>
    </div>
  )

  return typeof document !== 'undefined'
    ? createPortal(drawerNode, document.body)
    : drawerNode
}
