import { useEffect, useRef, useState } from 'react'
import {
  AlertTriangle,
  Download,
  Lock,
  ShieldAlert,
  ShieldCheck,
} from 'lucide-react'
import { StatusBadge } from '@/components/StatusBadge'
import { api, triggerBlobDownload } from '@/lib/api'
import { isEmbedMode, isHideHeaderMode, useEmbedResize } from '@/lib/embed'
import type { PublicBrandPortal, PublicPortalItem } from '@/lib/types'

export function PublicPortalPage({ token }: { token: string }) {
  const rootRef = useRef<HTMLDivElement | null>(null)
  useEmbedResize(rootRef)

  const embed = isEmbedMode()
  const hideHeader = isHideHeaderMode()

  const [portal, setPortal] = useState<PublicBrandPortal | null>(null)
  const [sessionToken, setSessionToken] = useState('')
  const [password, setPassword] = useState('')
  const [purpose, setPurpose] = useState('partner_distribution')
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [busyItem, setBusyItem] = useState('')
  const [toastMsg, setToastMsg] = useState('')

  const loadPortal = async (sess = sessionToken) => {
    setLoading(true)
    setError('')
    try {
      const data = await api.getPublicPortal(token, sess)
      setPortal(data)
    } catch (err) {
      setError((err as Error).message)
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    void loadPortal('')
  }, [token])

  const handleUnlock = async (e: React.FormEvent) => {
    e.preventDefault()
    setError('')
    try {
      const res = await api.publicUnlockOrDownload(token, { password })
      if (res.kind === 'json' && res.data.session_token) {
        setSessionToken(res.data.session_token)
        await loadPortal(res.data.session_token)
      }
    } catch (err) {
      setError((err as Error).message)
    }
  }

  const handleDownload = async (item: PublicPortalItem) => {
    setBusyItem(item.asset_version_id)
    setToastMsg('')
    try {
      const reqKey = `portal_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`
      const res = await api.publicUnlockOrDownload(token, {
        session_token: sessionToken,
        request_key: reqKey,
        asset_version_id: item.asset_version_id,
        preset_id: item.preset_id || '',
        purpose,
      })
      if (res.kind === 'file') {
        triggerBlobDownload(res.blob, res.fileName)
        setToastMsg(`已开始下载 ${res.fileName}`)
        await loadPortal(res.sessionToken || sessionToken)
      }
    } catch (err) {
      setToastMsg((err as Error).message)
    } finally {
      setBusyItem('')
    }
  }

  return (
    <div
      ref={rootRef}
      className={`min-h-full w-full ${embed ? 'bg-transparent p-2' : 'bg-[var(--canvas)] px-4 py-6 sm:px-6'}`}
    >
      <div className="mx-auto max-w-4xl space-y-4">
        {!hideHeader && (
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2.5">
              <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-[#2563EB] text-white font-bold text-xs">
                B
              </div>
              <div>
                <h1 className="text-base font-semibold text-[var(--text)]">
                  {portal?.title || '品牌素材外发门户'}
                </h1>
                {portal && (
                  <p className="text-xs text-[var(--text-3)]">
                    {portal.brand_title} · {portal.collection_code}{' '}
                    {portal.collection_title}
                  </p>
                )}
              </div>
            </div>
            {portal && (
              <div className="text-xs text-[var(--text-2)] tabular-nums">
                有效期至 {portal.expires_at.slice(0, 10)} ·{' '}
                {portal.max_downloads > 0
                  ? `剩余 ${portal.remaining_downloads} / ${portal.max_downloads} 次`
                  : '不限次'}
              </div>
            )}
          </div>
        )}

        {loading && !portal ? (
          <div className="h-48 rounded-2xl bg-[var(--block)] animate-pulse" />
        ) : error && !portal ? (
          <div className="rounded-2xl bg-[var(--block)] p-8 text-center space-y-2">
            <AlertTriangle className="mx-auto h-8 w-8 text-[var(--warning-text)]" />
            <div className="text-sm font-semibold text-[var(--text)]">
              无法访问该品牌外链
            </div>
            <p className="text-xs text-[var(--text-2)]">{error}</p>
          </div>
        ) : portal && !portal.unlocked ? (
          <form
            onSubmit={handleUnlock}
            className="mx-auto max-w-md rounded-2xl bg-[var(--block)] p-6 space-y-4"
          >
            <div className="flex items-center gap-2 text-sm font-semibold text-[var(--text)]">
              <Lock className="h-4 w-4 text-[var(--primary-text)]" />
              <span>该品牌分发包已启用口令保护</span>
            </div>
            <input
              type="password"
              className="dam-input"
              placeholder="请输入访问口令"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              required
            />
            {error && (
              <p className="text-xs text-[var(--danger-text)]">{error}</p>
            )}
            <button
              type="submit"
              className="w-full h-10 md:h-9 rounded-lg bg-[var(--brand)] text-xs font-medium text-white dam-hover-primary"
            >
              验证口令并进入门户
            </button>
          </form>
        ) : portal ? (
          <div className="space-y-4">
            {toastMsg && (
              <div className="rounded-xl bg-[var(--info-soft)] px-4 py-2.5 text-xs text-[var(--info-text)]">
                {toastMsg}
              </div>
            )}

            <div className="rounded-2xl bg-[var(--block)] p-4 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                <div className="flex items-center gap-1.5 font-medium text-[var(--text)]">
                  <ShieldCheck className="h-4 w-4 text-[var(--primary-text)]" />
                  <span>
                    授权范围：地域 {portal.territory} · 媒介 {portal.media_channel}
                  </span>
                </div>
                <select
                  value={purpose}
                  onChange={(e) => setPurpose(e.target.value)}
                  className="dam-input w-auto"
                >
                  <option value="partner_distribution">经销商渠道推广</option>
                  <option value="marketing_digital">数字媒体传播</option>
                  <option value="print_collateral">门店印刷陈列</option>
                </select>
              </div>

              <div className="divide-y divide-[var(--separator)]">
                {portal.items.map((it) => (
                  <div
                    key={it.asset_version_id}
                    className="flex flex-wrap items-center justify-between gap-3 py-3.5"
                  >
                    <div className="min-w-0 space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-sm font-semibold text-[var(--text)]">
                          {it.asset_title}
                        </span>
                        <span className="rounded bg-[var(--fill)] px-1.5 py-0.5 text-[11px] font-mono text-[var(--text-2)]">
                          {it.asset_code} v{it.version_no}
                        </span>
                        <StatusBadge
                          status={it.downloadable ? 'verified' : 'revoked'}
                          label={it.downloadable ? '可下载' : '已阻断'}
                        />
                      </div>
                      <div className="text-xs text-[var(--text-3)]">
                        规格：{it.preset_title || (it.include_original ? '受控原件' : '默认')}
                        {it.width && it.height ? ` · ${it.width}×${it.height}px` : ''}
                        {it.file_format ? ` · ${it.file_format.toUpperCase()}` : ''}
                      </div>
                      {!it.downloadable && it.block_reasons && (
                        <p className="text-xs text-[var(--danger-text)]">
                          {it.block_reasons.join('；')}
                        </p>
                      )}
                      {it.replacement_hint && (
                        <p className="text-xs text-[var(--warning-text)]">
                          {it.replacement_hint}
                        </p>
                      )}
                    </div>
                    <button
                      type="button"
                      disabled={
                        !it.downloadable || busyItem === it.asset_version_id
                      }
                      onClick={() => handleDownload(it)}
                      className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-[var(--brand)] px-3.5 text-xs font-medium text-white dam-hover-primary disabled:opacity-40"
                    >
                      <Download className="h-3.5 w-3.5" />
                      <span>
                        {busyItem === it.asset_version_id ? '核验中…' : '下载'}
                      </span>
                    </button>
                  </div>
                ))}
              </div>
            </div>

            <div className="flex items-start gap-2 rounded-xl bg-[var(--warning-soft)] p-3.5 text-xs text-[var(--warning-text)]">
              <ShieldAlert className="h-4 w-4 shrink-0 mt-0.5" />
              <span>{portal.offline_notice}</span>
            </div>
          </div>
        ) : null}
      </div>
    </div>
  )
}
