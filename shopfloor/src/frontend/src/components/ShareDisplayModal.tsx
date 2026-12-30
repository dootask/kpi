import { useEffect, useState } from 'react'
import { Check, Code2, Copy, ExternalLink, Link2, ShieldOff } from 'lucide-react'
import QRCode from 'qrcode'
import { AppSelect } from '@/components/AppSelect'
import { CenteredModal, StatusBadge } from '@/components/CommonUI'
import {
  createScreenGrantApi,
  fetchScreenGrants,
  revokeScreenGrantApi,
} from '@/lib/api'
import { confirmAction, showToast } from '@/lib/dootask'
import { formatShortTime, useLocale, useT } from '@/lib/i18n'
import type { DepartmentLite, ScreenGrant } from '@/lib/types'

export function ShareDisplayModal({
  open,
  onClose,
  departments,
  canManage,
}: {
  open: boolean
  onClose: () => void
  departments: Array<DepartmentLite>
  canManage: boolean
}) {
  const t = useT()
  const locale = useLocale()
  const [tab, setTab] = useState<'link' | 'embed'>('link')
  const [grants, setGrants] = useState<Array<ScreenGrant>>([])
  const [siteName, setSiteName] = useState('')
  const [teamDeptId, setTeamDeptId] = useState('')
  const [stationCode, setStationCode] = useState('')
  const [passcode, setPasscode] = useState('')
  const [expiresAt, setExpiresAt] = useState('2027-12-31')
  const [createdToken, setCreatedToken] = useState('')
  const [embedTheme, setEmbedTheme] = useState<'light' | 'dark'>('light')
  const [hideHeader, setHideHeader] = useState(true)
  const [qrUrl, setQrUrl] = useState('')
  const [copied, setCopied] = useState<'link' | 'iframe' | null>(null)
  const [submitting, setSubmitting] = useState(false)

  useEffect(() => {
    if (!open) return
    fetchScreenGrants()
      .then(setGrants)
      .catch(() => {})
  }, [open])

  const activeToken = createdToken || 'demo-shopfloor-board-2026'
  const origin =
    typeof window !== 'undefined' ? window.location.origin : ''
  const shareUrl = `${origin}/apps/shopfloor/?board=${encodeURIComponent(activeToken)}&theme=${embedTheme}&lang=${locale}`
  const embedUrl = `${origin}/apps/shopfloor/?board=${encodeURIComponent(activeToken)}&embed=1${hideHeader ? '&hideHeader=1' : ''}&theme=${embedTheme}&lang=${locale}`
  const iframeSnippet = `<iframe src="${embedUrl}" style="width:100%;min-height:460px;border:0;background:transparent;color-scheme:${embedTheme}" loading="lazy" referrerpolicy="no-referrer"></iframe>`

  useEffect(() => {
    if (!open) return
    QRCode.toDataURL(shareUrl, { width: 180, margin: 1 })
      .then(setQrUrl)
      .catch(() => setQrUrl(''))
  }, [open, shareUrl])

  const copyText = async (kind: 'link' | 'iframe', val: string) => {
    try {
      await navigator.clipboard.writeText(val)
      setCopied(kind)
      window.setTimeout(() => setCopied(null), 1800)
      await showToast('success', t('已复制到剪贴板', 'Copied to clipboard'))
    } catch {
      await showToast('error', t('复制失败，请手动选中复制', 'Copy failed'))
    }
  }

  const handleCreate = async () => {
    setSubmitting(true)
    try {
      const deptObj = departments.find((d) => String(d.id) === teamDeptId)
      const res = await createScreenGrantApi({
        siteName: siteName.trim() || t('车间电子看板', 'Shop Floor Display'),
        teamDeptId: deptObj ? deptObj.id : 0,
        teamName: deptObj ? deptObj.name : t('全车间', 'All Teams'),
        stationCode: stationCode.trim(),
        expiresAt: expiresAt ? `${expiresAt}T23:59:59Z` : '',
        passcode: passcode.trim(),
      })
      setCreatedToken(res.token)
      setGrants((prev) => [res.grant, ...prev])
      setSiteName('')
      setPasscode('')
      await showToast(
        'success',
        t(
          '已签发新看板令牌（仅展示本次完整令牌，请妥善保存）',
          'Display token created (full token shown once)',
        ),
      )
    } catch (e) {
      await showToast('error', (e as Error).message)
    } finally {
      setSubmitting(false)
    }
  }

  const handleRevoke = async (g: ScreenGrant) => {
    const ok = await confirmAction({
      title: t('撤销看板授权', 'Revoke Display Grant'),
      content: t(
        `确认撤销「${g.siteName}」的只读大屏访问权？撤销后原链接与嵌入页面将立即失效。`,
        `Revoke read-only board access for "${g.siteName}"? Existing links and embeds will stop immediately.`,
      ),
      okType: 'danger',
    })
    if (!ok) return
    try {
      await revokeScreenGrantApi(g.id)
      setGrants((prev) =>
        prev.map((x) =>
          x.id === g.id ? { ...x, active: false, revokedAt: new Date().toISOString() } : x,
        ),
      )
      await showToast('success', t('已撤销看板授权', 'Grant revoked'))
    } catch (e) {
      await showToast('error', (e as Error).message)
    }
  }

  return (
    <CenteredModal
      open={open}
      onClose={onClose}
      title={t('车间只读看板分享与嵌入', 'Shop Floor Display & Embed')}
      subtitle={t(
        '按站点/班组授权只读投屏，严格隐藏人员姓名与客户信息',
        'Station-scoped read-only board; operator & customer info strictly hidden',
      )}
      maxWidthClass="max-w-xl"
    >
      <div className="space-y-4">
        {/* Dual-tab segmented bar */}
        <div className="inline-flex rounded-[12px] bg-[var(--fill)] p-0.5">
          <button
            type="button"
            onClick={() => setTab('link')}
            className={`inline-flex h-[28px] items-center gap-1.5 rounded-[10px] px-3 text-xs font-medium transition ${
              tab === 'link'
                ? 'bg-[var(--segment)] text-[var(--text)]'
                : 'text-[var(--text-2)] hover:text-[var(--text)]'
            }`}
            style={tab === 'link' ? { boxShadow: 'var(--segment-shadow)' } : undefined}
          >
            <Link2 className="h-3.5 w-3.5" />
            {t('链接与二维码', 'Link & QR')}
          </button>
          <button
            type="button"
            onClick={() => setTab('embed')}
            className={`inline-flex h-[28px] items-center gap-1.5 rounded-[10px] px-3 text-xs font-medium transition ${
              tab === 'embed'
                ? 'bg-[var(--segment)] text-[var(--text)]'
                : 'text-[var(--text-2)] hover:text-[var(--text)]'
            }`}
            style={tab === 'embed' ? { boxShadow: 'var(--segment-shadow)' } : undefined}
          >
            <Code2 className="h-3.5 w-3.5" />
            {t('嵌入网站', 'Embed Code')}
          </button>
        </div>

        {tab === 'link' ? (
          <div className="flex flex-col gap-4 sm:flex-row sm:items-center">
            {qrUrl ? (
              <div className="flex shrink-0 flex-col items-center rounded-xl bg-white p-2.5">
                <img
                  src={qrUrl}
                  alt="Display QR"
                  className="h-36 w-36 object-contain"
                />
                <span className="mt-1 text-[11px] text-[#646A73]">
                  {t('扫码打开只读看板', 'Scan for Display')}
                </span>
              </div>
            ) : null}
            <div className="min-w-0 flex-1 space-y-2.5">
              <div className="text-xs font-medium text-[var(--text-2)]">
                {t('看板只读链接', 'Read-Only Display URL')}
              </div>
              <div className="break-all rounded-lg bg-[var(--fill)] px-3 py-2 text-xs text-[var(--text)]">
                {shareUrl}
              </div>
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() => copyText('link', shareUrl)}
                  className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-[var(--brand)] px-3 text-xs font-medium text-white sf-hover-primary"
                >
                  {copied === 'link' ? (
                    <Check className="h-3.5 w-3.5" />
                  ) : (
                    <Copy className="h-3.5 w-3.5" />
                  )}
                  {t('复制链接', 'Copy Link')}
                </button>
                <a
                  href={shareUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-[var(--fill-button)] px-3 text-xs font-medium text-[var(--text)] sf-hover-fill"
                >
                  <ExternalLink className="h-3.5 w-3.5" />
                  {t('新窗口预览', 'Preview')}
                </a>
              </div>
            </div>
          </div>
        ) : (
          <div className="space-y-3">
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="mb-1 block text-xs font-medium text-[var(--text-2)]">
                  {t('嵌入主题', 'Theme')}
                </label>
                <AppSelect
                  value={embedTheme}
                  onValueChange={(v) =>
                    setEmbedTheme(v === 'dark' ? 'dark' : 'light')
                  }
                  options={[
                    { value: 'light', label: t('浅色 (light)', 'Light') },
                    { value: 'dark', label: t('深色 (dark)', 'Dark') },
                  ]}
                />
              </div>
              <div className="flex items-end">
                <label className="flex h-8 cursor-pointer items-center gap-2 text-xs text-[var(--text)]">
                  <input
                    type="checkbox"
                    checked={hideHeader}
                    onChange={(e) => setHideHeader(e.target.checked)}
                    className="h-4 w-4 accent-[var(--brand)]"
                  />
                  {t('隐藏看板顶栏 (hideHeader=1)', 'Hide header (hideHeader=1)')}
                </label>
              </div>
            </div>
            <pre className="overflow-x-auto rounded-lg bg-[var(--fill)] p-3 text-[11px] leading-relaxed text-[var(--text)]">
              {iframeSnippet}
            </pre>
            <button
              type="button"
              onClick={() => copyText('iframe', iframeSnippet)}
              className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-[var(--brand)] px-3 text-xs font-medium text-white sf-hover-primary"
            >
              {copied === 'iframe' ? (
                <Check className="h-3.5 w-3.5" />
              ) : (
                <Copy className="h-3.5 w-3.5" />
              )}
              {t('复制嵌入代码', 'Copy Embed HTML')}
            </button>
          </div>
        )}

        {canManage ? (
          <div className="space-y-3 border-t border-[var(--separator)] pt-4">
            <div className="text-xs font-semibold text-[var(--text)]">
              {t('签发新看板令牌', 'Issue New Display Token')}
            </div>
            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
              <input
                className="sf-input"
                placeholder={t('看板名称（如：二车间东侧大屏）', 'Display name')}
                value={siteName}
                onChange={(e) => setSiteName(e.target.value)}
              />
              <AppSelect
                value={teamDeptId}
                onValueChange={setTeamDeptId}
                placeholder={t('全部班组', 'All Teams')}
                options={[
                  { value: '', label: t('全车间（不限班组）', 'All Teams') },
                  ...departments.map((d) => ({
                    value: String(d.id),
                    label: d.name,
                  })),
                ]}
              />
              <input
                className="sf-input"
                placeholder={t('限定工位编码（可选，如 ST-CNC-01）', 'Station filter (optional)')}
                value={stationCode}
                onChange={(e) => setStationCode(e.target.value)}
              />
              <input
                className="sf-input"
                placeholder={t('访问口令（可选）', 'Passcode (optional)')}
                value={passcode}
                onChange={(e) => setPasscode(e.target.value)}
              />
              <div className="min-w-0">
                <input
                  type="date"
                  className="sf-input"
                  value={expiresAt}
                  onChange={(e) => setExpiresAt(e.target.value)}
                />
              </div>
              <button
                type="button"
                disabled={submitting}
                onClick={handleCreate}
                className="inline-flex h-10 md:h-8 items-center justify-center rounded-lg bg-[var(--brand)] px-4 text-xs font-medium text-white sf-hover-primary disabled:opacity-50"
              >
                {submitting
                  ? t('签发中...', 'Creating...')
                  : t('生成新授权链接', 'Generate Grant')}
              </button>
            </div>
          </div>
        ) : null}

        {grants.length > 0 ? (
          <div className="space-y-2 border-t border-[var(--separator)] pt-3">
            <div className="text-xs font-semibold text-[var(--text-2)]">
              {t('已签发看板授权', 'Issued Display Grants')}
            </div>
            <div className="divide-y divide-[var(--separator)] rounded-xl bg-[var(--block-2)]">
              {grants.map((g) => (
                <div
                  key={g.id}
                  className="flex items-center justify-between gap-2 px-3 py-2.5 text-xs"
                >
                  <div className="min-w-0">
                    <div className="flex items-center gap-2 font-medium text-[var(--text)]">
                      <span className="truncate">{g.siteName}</span>
                      <StatusBadge
                        status={g.active ? 'completed' : 'scrap'}
                        customLabel={
                          g.active
                            ? t('生效中', 'Active')
                            : t('已撤销', 'Revoked')
                        }
                      />
                    </div>
                    <div className="mt-0.5 text-[11px] text-[var(--text-3)]">
                      {g.teamName || t('全车间', 'All')} · {g.tokenPrefix}… ·{' '}
                      {formatShortTime(g.createdAt)}
                    </div>
                  </div>
                  {canManage && g.active ? (
                    <button
                      type="button"
                      onClick={() => handleRevoke(g)}
                      className="inline-flex h-7 shrink-0 items-center gap-1 rounded-lg bg-[var(--danger-soft)] px-2.5 text-xs font-medium text-[var(--danger-text)]"
                    >
                      <ShieldOff className="h-3.5 w-3.5" />
                      {t('撤销', 'Revoke')}
                    </button>
                  ) : null}
                </div>
              ))}
            </div>
          </div>
        ) : null}
      </div>
    </CenteredModal>
  )
}
