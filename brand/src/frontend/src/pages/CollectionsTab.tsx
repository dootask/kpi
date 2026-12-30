import { useState } from 'react'
import {
  CheckCircle2,
  ExternalLink,
  FolderKanban,
  Link2,
  Lock,
  Plus,
  Share2,
  ShieldAlert,
  Trash2,
  XCircle,
} from 'lucide-react'
import { StatusBadge } from '@/components/StatusBadge'
import { api } from '@/lib/api'
import { confirmAction, showToast } from '@/lib/dootask'
import { useI18n } from '@/lib/i18n'
import type { Collection, ShareGrant, SharePreviewResult } from '@/lib/types'

export function CollectionsTab({
  collections,
  shares,
  onOpenNewCollection,
  onOpenShareModal,
  onRefresh,
}: {
  collections: Collection[]
  shares: ShareGrant[]
  onOpenNewCollection: () => void
  onOpenShareModal: (share: ShareGrant) => void
  onRefresh: () => void
}) {
  const { t } = useI18n()
  const [previews, setPreviews] = useState<Record<string, SharePreviewResult>>({})
  const [creatingFor, setCreatingFor] = useState<string | null>(null)
  const [shareTitle, setShareTitle] = useState('')
  const [sharePassword, setSharePassword] = useState('')
  const [shareExpires, setShareExpires] = useState('2027-03-31')
  const [shareMaxDl, setShareMaxDl] = useState('10')
  const [allowOriginal, setAllowOriginal] = useState(true)
  const [busyId, setBusyId] = useState('')

  const handlePreviewShare = async (c: Collection) => {
    setBusyId(c.id)
    try {
      const res = await api.previewShare(c.id, {
        purpose: 'partner_distribution',
        territory: 'CN',
        media_channel: 'digital',
        allow_original: allowOriginal,
      })
      setPreviews((prev) => ({ ...prev, [c.id]: res }))
    } catch (err) {
      await showToast('error', (err as Error).message)
    } finally {
      setBusyId('')
    }
  }

  const handleCreateShare = async (c: Collection) => {
    setBusyId(c.id)
    try {
      const created = await api.createShare(c.id, {
        title: shareTitle.trim() || `${c.title} 外发门户`,
        purpose: 'partner_distribution',
        territory: 'CN',
        media_channel: 'digital',
        allow_original: allowOriginal,
        password: sharePassword.trim(),
        expires_at: shareExpires,
        max_downloads: Number(shareMaxDl) || 0,
      })
      await showToast('success', '安全外链门户已生成')
      setCreatingFor(null)
      setShareTitle('')
      setSharePassword('')
      onRefresh()
      onOpenShareModal(created)
    } catch (err) {
      await showToast('error', (err as Error).message)
    } finally {
      setBusyId('')
    }
  }

  const handleRevokeShare = async (sg: ShareGrant) => {
    const ok = await confirmAction({
      title: `立即撤销外链「${sg.title}」？`,
      content:
        '撤销对下次请求即时生效并清空短会话；已离线下载的副本无法远程收回，请向外部伙伴同步通知。',
      okType: 'danger',
    })
    if (!ok) return
    setBusyId(sg.id)
    try {
      await api.revokeShare(sg.id, '管理员主动撤销外链')
      await showToast('warning', '外链已立即撤销')
      onRefresh()
    } catch (err) {
      await showToast('error', (err as Error).message)
    } finally {
      setBusyId('')
    }
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="text-sm font-semibold text-[var(--text)]">
            活动分发精选集与受控外链门户
          </h2>
          <p className="text-xs text-[var(--text-3)]">
            外发前逐项核验版权、字体外发限制与版本状态；每次下载实时重验版权并事务预留次数
          </p>
        </div>
        <button
          type="button"
          onClick={onOpenNewCollection}
          className="inline-flex h-10 md:h-8 items-center gap-1.5 rounded-lg bg-[var(--brand)] px-3.5 text-xs font-medium text-white dam-hover-primary"
        >
          <Plus className="h-3.5 w-3.5" />
          <span>{t('newCollection')}</span>
        </button>
      </div>

      {/* Collections Grid */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        {collections.map((c) => {
          const prev = previews[c.id]
          const isCreating = creatingFor === c.id
          return (
            <div
              key={c.id}
              className="rounded-2xl bg-[var(--block)] p-4 space-y-3"
            >
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5 text-[11px] font-mono text-[var(--text-3)]">
                    <FolderKanban className="h-3.5 w-3.5 text-[var(--primary-text)]" />
                    <span>{c.code}</span>
                    {c.campaign_name && <span>· {c.campaign_name}</span>}
                  </div>
                  <h3 className="mt-0.5 text-sm font-semibold text-[var(--text)]">
                    {c.title}
                  </h3>
                  {c.description && (
                    <p className="mt-1 text-xs text-[var(--text-2)]">
                      {c.description}
                    </p>
                  )}
                </div>
                <span className="shrink-0 rounded-full bg-[var(--fill)] px-2.5 py-0.5 text-[11px] font-medium text-[var(--text-2)] tabular-nums">
                  {c.items.length} 项素材 · {c.active_shares} 活跃外链
                </span>
              </div>

              {/* Items inside collection */}
              <div className="space-y-1.5">
                {c.items.map((it) => (
                  <div
                    key={it.id}
                    className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-[var(--block-2)] px-3 py-2 text-xs"
                  >
                    <div className="min-w-0">
                      <span className="font-medium text-[var(--text)]">
                        {it.asset_code} · {it.asset_title}
                      </span>
                      <span className="ml-1.5 rounded bg-[var(--fill)] px-1.5 py-0.5 text-[10px] font-medium tabular-nums">
                        v{it.version_no}
                      </span>
                    </div>
                    <div className="flex items-center gap-1.5">
                      <span className="text-[11px] text-[var(--text-3)]">
                        {it.preset_title || (it.include_original ? '受控原件' : '默认')}
                      </span>
                      <StatusBadge status={it.license_status || 'verified'} />
                    </div>
                  </div>
                ))}
              </div>

              {/* Eligibility Preview */}
              {prev && (
                <div
                  className={`rounded-xl p-3 text-xs space-y-1.5 ${
                    prev.can_share
                      ? 'bg-[var(--primary-soft)] text-[var(--primary-text)]'
                      : 'bg-[var(--danger-soft)] text-[var(--danger-text)]'
                  }`}
                >
                  <div className="font-semibold flex items-center gap-1.5">
                    {prev.can_share ? (
                      <CheckCircle2 className="h-4 w-4" />
                    ) : (
                      <XCircle className="h-4 w-4" />
                    )}
                    <span>
                      {prev.can_share
                        ? `全部 ${prev.eligible_count} 项通过外发版权预检`
                        : `${prev.blocked_count} 项被阻断，禁止混入外链包`}
                    </span>
                  </div>
                  {prev.items.map((it) => (
                    <div key={it.asset_version_id} className="text-[11px]">
                      • {it.asset_code} v{it.version_no}：
                      {it.eligible
                        ? `放行（匹配许可 ${it.matched_license}）`
                        : `阻断 — ${it.block_reasons.join('；')}`}
                    </div>
                  ))}
                </div>
              )}

              {/* Quick Create Share Form */}
              {isCreating && (
                <div className="rounded-xl bg-[var(--block-2)] p-3.5 space-y-3">
                  <div className="text-xs font-semibold text-[var(--text)]">
                    配置受控外链参数（默认高熵令牌摘要，永不入日志）
                  </div>
                  <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                    <input
                      className="dam-input"
                      placeholder="外链门户名称（选填）"
                      value={shareTitle}
                      onChange={(e) => setShareTitle(e.target.value)}
                    />
                    <input
                      type="password"
                      className="dam-input"
                      placeholder="可选访问口令（留空免口令）"
                      value={sharePassword}
                      onChange={(e) => setSharePassword(e.target.value)}
                    />
                    <div className="min-w-0">
                      <input
                        type="date"
                        className="dam-input"
                        value={shareExpires}
                        onChange={(e) => setShareExpires(e.target.value)}
                      />
                    </div>
                    <input
                      type="number"
                      min={0}
                      className="dam-input tabular-nums"
                      placeholder="最大下载次数（0=不限）"
                      value={shareMaxDl}
                      onChange={(e) => setShareMaxDl(e.target.value)}
                    />
                  </div>
                  <label className="flex items-center gap-2 text-xs text-[var(--text-2)] cursor-pointer">
                    <input
                      type="checkbox"
                      className="accent-[var(--brand)] h-4 w-4"
                      checked={allowOriginal}
                      onChange={(e) => setAllowOriginal(e.target.checked)}
                    />
                    <span>允许下载受控原件（含 Logo 矢量/PSD 原件）</span>
                  </label>
                  <div className="flex justify-end gap-2">
                    <button
                      type="button"
                      onClick={() => setCreatingFor(null)}
                      className="h-8 rounded-lg bg-[var(--fill-button)] px-3 text-xs text-[var(--text)]"
                    >
                      取消
                    </button>
                    <button
                      type="button"
                      disabled={busyId === c.id}
                      onClick={() => handleCreateShare(c)}
                      className="h-8 rounded-lg bg-[var(--brand)] px-3.5 text-xs font-medium text-white dam-hover-primary disabled:opacity-50"
                    >
                      确认生成安全外链
                    </button>
                  </div>
                </div>
              )}

              {/* Footer Actions */}
              <div className="flex flex-wrap items-center justify-end gap-2 pt-1 border-t border-[var(--separator)]">
                <button
                  type="button"
                  disabled={busyId === c.id}
                  onClick={() => handlePreviewShare(c)}
                  className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-[var(--fill-button)] px-3 text-xs font-medium text-[var(--text)] dam-hover-fill"
                >
                  <ShieldAlert className="h-3.5 w-3.5" />
                  <span>{t('previewShare')}</span>
                </button>
                <button
                  type="button"
                  onClick={() => setCreatingFor(isCreating ? null : c.id)}
                  className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-[var(--brand)] px-3 text-xs font-medium text-white dam-hover-primary"
                >
                  <Share2 className="h-3.5 w-3.5" />
                  <span>{t('createShare')}</span>
                </button>
              </div>
            </div>
          )
        })}
      </div>

      {/* Share Grants Table/List */}
      <div className="rounded-2xl bg-[var(--block)] overflow-hidden">
        <div className="px-4 py-3.5 border-b border-[var(--separator)]">
          <h3 className="text-sm font-semibold text-[var(--text)]">
            已签发外部品牌门户外链
          </h3>
        </div>
        <div className="divide-y divide-[var(--separator)]">
          {shares.length === 0 ? (
            <div className="p-6 text-center text-xs text-[var(--text-3)]">
              暂无已签发外链
            </div>
          ) : (
            shares.map((sg) => (
              <div
                key={sg.id}
                className="flex flex-wrap items-center justify-between gap-3 px-4 py-3.5"
              >
                <div className="min-w-0 space-y-0.5">
                  <div className="flex flex-wrap items-center gap-2">
                    <Link2 className="h-3.5 w-3.5 text-[var(--primary-text)]" />
                    <span className="text-sm font-medium text-[var(--text)]">
                      {sg.title}
                    </span>
                    <StatusBadge status={sg.status} />
                    {sg.has_password && (
                      <span className="inline-flex items-center gap-0.5 rounded bg-[var(--fill)] px-1.5 py-0.5 text-[10px] text-[var(--text-2)]">
                        <Lock className="h-2.5 w-2.5" />
                        口令保护
                      </span>
                    )}
                  </div>
                  <div className="text-xs text-[var(--text-3)] tabular-nums">
                    精选集：{sg.collection_code} {sg.collection_title} · 到期：
                    {sg.expires_at.slice(0, 10)} · 已下载 {sg.completed_downloads}
                    {sg.max_downloads > 0 ? ` / ${sg.max_downloads}` : '（不限次）'}
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  {sg.public_path && sg.status === 'active' && (
                    <button
                      type="button"
                      onClick={() => onOpenShareModal(sg)}
                      className="inline-flex h-8 items-center gap-1 rounded-lg bg-[var(--primary-soft)] px-3 text-xs font-medium text-[var(--primary-text)]"
                    >
                      <ExternalLink className="h-3.5 w-3.5" />
                      <span>分享 / 嵌入</span>
                    </button>
                  )}
                  {sg.status === 'active' && (
                    <button
                      type="button"
                      disabled={busyId === sg.id}
                      onClick={() => handleRevokeShare(sg)}
                      className="inline-flex h-8 items-center gap-1 rounded-lg bg-[var(--danger-soft)] px-3 text-xs font-medium text-[var(--danger-text)]"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                      <span>{t('revokeShare')}</span>
                    </button>
                  )}
                </div>
              </div>
            ))
          )}
        </div>
      </div>
    </div>
  )
}
