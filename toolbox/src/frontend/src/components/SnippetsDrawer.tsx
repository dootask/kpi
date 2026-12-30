import { useEffect, useMemo, useState } from 'react'
import {
  Clock,
  Copy,
  Eye,
  Flame,
  Globe,
  Lock,
  Plus,
  Search,
  Share2,
  Trash2,
} from 'lucide-react'
import { Drawer } from '@/components/Drawer'
import { AppSelect } from '@/components/AppSelect'
import { ShareSnippetModal, type ShareSnippetTarget } from '@/components/ShareSnippetModal'
import { useI18n } from '@/lib/i18n'
import {
  createSnippet,
  deleteSnippet,
  getSnippet,
  revealSnippet,
} from '@/lib/api'
import { confirmAction, copyToClipboard, showToast } from '@/lib/dootask'
import type { AuthUser, SnippetDetail, SnippetSummary } from '@/lib/types'

const LANGUAGES = [
  'plaintext',
  'json',
  'yaml',
  'sql',
  'typescript',
  'javascript',
  'html',
  'markdown',
  'css',
  'bash',
  'nginx',
  'diff',
  'python',
  'go',
]

export interface SnippetsDrawerProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  currentUser: AuthUser | null
  snippets: Array<SnippetSummary>
  draftCreate?: {
    title: string
    content: string
    language: string
    toolId?: string
  } | null
  onRefresh: () => Promise<void>
}

export function SnippetsDrawer({
  open,
  onOpenChange,
  currentUser,
  snippets,
  draftCreate,
  onRefresh,
}: SnippetsDrawerProps) {
  const { t } = useI18n()
  const [mode, setMode] = useState<'list' | 'create' | 'view'>('list')
  const [scope, setScope] = useState<'all' | 'mine' | 'team' | 'public'>('all')
  const [search, setSearch] = useState('')
  const [viewing, setViewing] = useState<SnippetDetail | null>(null)
  const [loadingDetail, setLoadingDetail] = useState(false)
  const [shareTarget, setShareTarget] = useState<ShareSnippetTarget | null>(null)

  // Create form state
  const [title, setTitle] = useState('')
  const [content, setContent] = useState('')
  const [language, setLanguage] = useState('plaintext')
  const [toolId, setToolId] = useState('')
  const [visibility, setVisibility] = useState<'team' | 'public'>('public')
  const [expiresIn, setExpiresIn] = useState<'1h' | '24h' | '7d' | '30d'>('24h')
  const [burnAfterRead, setBurnAfterRead] = useState(false)
  const [submitting, setSubmitting] = useState(false)

  useEffect(() => {
    if (!open) return
    if (draftCreate) {
      setMode('create')
      setTitle(draftCreate.title)
      setContent(draftCreate.content)
      setLanguage(
        LANGUAGES.includes(draftCreate.language)
          ? draftCreate.language
          : 'plaintext',
      )
      setToolId(draftCreate.toolId ?? '')
      setVisibility('public')
      setExpiresIn('24h')
      setBurnAfterRead(false)
    } else {
      setMode('list')
      setViewing(null)
    }
  }, [open, draftCreate])

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase()
    return snippets.filter((s) => {
      if (scope === 'mine' && currentUser && s.createdBy !== currentUser.userid) {
        return false
      }
      if (scope === 'team' && s.visibility !== 'team') return false
      if (scope === 'public' && s.visibility !== 'public') return false
      if (q) {
        return (
          s.title.toLowerCase().includes(q) ||
          s.language.toLowerCase().includes(q) ||
          s.createdByName.toLowerCase().includes(q) ||
          s.preview.toLowerCase().includes(q)
        )
      }
      return true
    })
  }, [snippets, scope, search, currentUser])

  const formatExpiry = (ts: number) => {
    const diff = ts - Date.now()
    if (diff <= 0) return t('已过期', 'Expired')
    const mins = Math.floor(diff / 60_000)
    if (mins < 60) return t(`${Math.max(1, mins)} 分钟后过期`, `${Math.max(1, mins)}m left`)
    const hours = Math.floor(mins / 60)
    if (hours < 48) return t(`${hours} 小时后过期`, `${hours}h left`)
    const days = Math.floor(hours / 24)
    return t(`${days} 天后过期`, `${days}d left`)
  }

  const handleOpenDetail = async (item: SnippetSummary) => {
    setLoadingDetail(true)
    setMode('view')
    try {
      const { snippet } = await getSnippet(item.id)
      setViewing(snippet)
    } catch (e) {
      void showToast('error', (e as Error).message || t('片段已失效', 'Snippet unavailable'))
      setMode('list')
      await onRefresh()
    } finally {
      setLoadingDetail(false)
    }
  }

  const handleReveal = async () => {
    if (!viewing?.id) return
    setLoadingDetail(true)
    try {
      const { snippet, burned } = await revealSnippet(viewing.id)
      setViewing(snippet)
      if (burned) {
        void showToast(
          'warning',
          t('已读取并销毁该阅后即焚片段', 'Revealed and permanently burned'),
        )
        await onRefresh()
      }
    } catch (e) {
      void showToast('error', (e as Error).message || t('读取失败', 'Reveal failed'))
      setMode('list')
      await onRefresh()
    } finally {
      setLoadingDetail(false)
    }
  }

  const handleCreate = async () => {
    if (!title.trim()) {
      void showToast('warning', t('请输入片段标题', 'Please enter a title'))
      return
    }
    if (!content.trim()) {
      void showToast('warning', t('请输入片段内容', 'Please enter content'))
      return
    }
    setSubmitting(true)
    try {
      const { snippet } = await createSnippet({
        title: title.trim(),
        content,
        language,
        toolId,
        visibility,
        expiresIn,
        burnAfterRead,
      })
      void showToast('success', t('分享片段已创建', 'Snippet created'))
      await onRefresh()
      setViewing(snippet)
      setMode('view')
      if (snippet.visibility === 'public') {
        setShareTarget({
          title: snippet.title,
          shareToken: snippet.shareToken,
          burnAfterRead: snippet.burnAfterRead,
        })
      }
    } catch (e) {
      void showToast('error', (e as Error).message || t('创建失败', 'Create failed'))
    } finally {
      setSubmitting(false)
    }
  }

  const handleDelete = async (id: string, name: string) => {
    const ok = await confirmAction({
      title: t('删除片段', 'Delete Snippet'),
      content: t(
        `确定撤销并删除片段「${name}」吗？公开链接将立即失效。`,
        `Revoke and delete "${name}"? Any shared link will stop working immediately.`,
      ),
      okType: 'danger',
    })
    if (!ok) return
    try {
      await deleteSnippet(id)
      void showToast('success', t('片段已删除', 'Snippet deleted'))
      if (viewing?.id === id) {
        setViewing(null)
        setMode('list')
      }
      await onRefresh()
    } catch (e) {
      void showToast('error', (e as Error).message || t('删除失败', 'Delete failed'))
    }
  }

  const canDelete = (createdBy?: number) => {
    if (!currentUser || !createdBy) return false
    return createdBy === currentUser.userid || currentUser.isAdmin
  }

  return (
    <>
      <Drawer
        open={open}
        onOpenChange={onOpenChange}
        title={
          mode === 'create'
            ? t('新建限时片段', 'New Expiring Snippet')
            : mode === 'view'
              ? viewing?.title || t('片段详情', 'Snippet Detail')
              : t('团队片段分享', 'Team & Public Snippets')
        }
        description={
          mode === 'list'
            ? t(
                '创建临时代码/文本片段，支持定时自动过期、阅后即焚与公开嵌入',
                'Share expiring code or text snippets with TTL, burn-after-read, and embeddable links',
              )
            : undefined
        }
        sizeClassName="md:max-w-[580px]"
        footer={
          mode === 'create' ? (
            <>
              <button
                type="button"
                onClick={() => setMode('list')}
                className="inline-flex h-10 md:h-8 shrink-0 items-center whitespace-nowrap rounded-lg bg-[var(--fill-button)] px-3.5 text-xs font-medium text-[var(--text)] tb-hover-fill"
              >
                {t('取消', 'Cancel')}
              </button>
              <button
                type="button"
                disabled={submitting}
                onClick={() => void handleCreate()}
                className="inline-flex h-10 md:h-8 shrink-0 items-center whitespace-nowrap rounded-lg bg-[var(--brand)] px-4 text-xs font-medium text-white tb-hover-primary disabled:opacity-50"
              >
                {submitting
                  ? t('创建中...', 'Creating...')
                  : t('创建片段', 'Create Snippet')}
              </button>
            </>
          ) : mode === 'view' ? (
            <>
              <button
                type="button"
                onClick={() => {
                  setViewing(null)
                  setMode('list')
                }}
                className="inline-flex h-10 md:h-8 shrink-0 items-center whitespace-nowrap rounded-lg bg-[var(--fill-button)] px-3.5 text-xs font-medium text-[var(--text)] tb-hover-fill"
              >
                {t('返回列表', 'Back')}
              </button>
              {viewing && !viewing.requiresReveal && (
                <button
                  type="button"
                  onClick={async () => {
                    const ok = await copyToClipboard(viewing.content)
                    if (ok) void showToast('success', t('已复制片段内容', 'Content copied'))
                  }}
                  className="inline-flex h-10 md:h-8 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg bg-[var(--fill-button)] px-3.5 text-xs font-medium text-[var(--text)] tb-hover-fill"
                >
                  <Copy className="h-3.5 w-3.5" />
                  <span>{t('复制内容', 'Copy')}</span>
                </button>
              )}
              {viewing?.visibility === 'public' && (
                <button
                  type="button"
                  onClick={() =>
                    setShareTarget({
                      title: viewing.title,
                      shareToken: viewing.shareToken,
                      burnAfterRead: viewing.burnAfterRead,
                    })
                  }
                  className="inline-flex h-10 md:h-8 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg bg-[var(--brand)] px-3.5 text-xs font-medium text-white tb-hover-primary"
                >
                  <Share2 className="h-3.5 w-3.5" />
                  <span>{t('公开链接与嵌入', 'Share & Embed')}</span>
                </button>
              )}
            </>
          ) : (
            <button
              type="button"
              onClick={() => {
                setTitle('')
                setContent('')
                setLanguage('plaintext')
                setToolId('')
                setVisibility('public')
                setExpiresIn('24h')
                setBurnAfterRead(false)
                setMode('create')
              }}
              className="inline-flex h-10 md:h-8 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg bg-[var(--brand)] px-3.5 text-xs font-medium text-white tb-hover-primary"
            >
              <Plus className="h-3.5 w-3.5" />
              <span>{t('新建片段', 'New Snippet')}</span>
            </button>
          )
        }
      >
        {mode === 'list' && (
          <div className="space-y-4">
            <div className="relative">
              <Search className="pointer-events-none absolute top-1/2 left-3 h-3.5 w-3.5 -translate-y-1/2 text-[var(--text-3)]" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder={t('搜索片段标题、语言或创建人...', 'Search snippets...')}
                className="tb-input pl-9"
              />
            </div>

            <div className="inline-flex rounded-[12px] bg-[var(--fill)] p-0.5">
              {(
                [
                  ['all', t('全部', 'All')],
                  ['public', t('公开链接', 'Public')],
                  ['team', t('仅团队', 'Team')],
                  ['mine', t('我创建的', 'Mine')],
                ] as const
              ).map(([val, label]) => (
                <button
                  key={val}
                  type="button"
                  onClick={() => setScope(val)}
                  className={`h-[28px] shrink-0 whitespace-nowrap rounded-[10px] px-3 text-xs font-medium transition-colors ${
                    scope === val
                      ? 'bg-[var(--segment)] text-[var(--text)]'
                      : 'text-[var(--text-2)] hover:text-[var(--text)]'
                  }`}
                  style={
                    scope === val
                      ? { boxShadow: 'var(--segment-shadow)' }
                      : undefined
                  }
                >
                  {label}
                </button>
              ))}
            </div>

            {filtered.length === 0 ? (
              <div className="flex flex-col items-center justify-center py-12 text-center">
                <Share2 className="mb-2 h-8 w-8 text-[var(--text-4)]" />
                <p className="text-sm text-[var(--text-2)]">
                  {t('暂无有效分享片段', 'No active snippets')}
                </p>
                <p className="mt-1 text-xs text-[var(--text-3)]">
                  {t(
                    '已过期或已阅后销毁的片段会自动清理',
                    'Expired or burned snippets are automatically purged',
                  )}
                </p>
              </div>
            ) : (
              <div className="divide-y divide-[var(--separator)]">
                {filtered.map((item) => (
                  <div
                    key={item.id}
                    className="flex flex-col gap-2 py-3.5 first:pt-1"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <button
                        type="button"
                        onClick={() => void handleOpenDetail(item)}
                        className="min-w-0 flex-1 text-left"
                      >
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="truncate text-sm font-medium text-[var(--text)] hover:text-[var(--primary-text)]">
                            {item.title}
                          </span>
                          <span className="rounded bg-[var(--fill)] px-1.5 py-0.5 font-mono text-[10px] uppercase text-[var(--text-2)]">
                            {item.language}
                          </span>
                          {item.burnAfterRead && (
                            <span className="inline-flex items-center gap-0.5 rounded-full bg-[var(--warning-soft)] px-2 py-0.5 text-[11px] font-medium text-[var(--warning-text)]">
                              <Flame className="h-2.5 w-2.5" />
                              {t('阅后即焚', 'Burn')}
                            </span>
                          )}
                        </div>
                        {!item.burnAfterRead && item.preview && (
                          <p className="mt-1 line-clamp-2 font-mono text-xs text-[var(--text-3)]">
                            {item.preview}
                          </p>
                        )}
                      </button>

                      <div className="flex shrink-0 items-center gap-1">
                        {item.visibility === 'public' && (
                          <button
                            type="button"
                            onClick={() =>
                              setShareTarget({
                                title: item.title,
                                shareToken: item.shareToken,
                                burnAfterRead: item.burnAfterRead,
                              })
                            }
                            className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-[var(--primary-text)] hover:bg-[var(--primary-soft)]"
                            title={t('复制链接/嵌入', 'Share & Embed')}
                          >
                            <Share2 className="h-3.5 w-3.5" />
                          </button>
                        )}
                        {canDelete(item.createdBy) && (
                          <button
                            type="button"
                            onClick={() => void handleDelete(item.id, item.title)}
                            className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-[var(--text-2)] hover:bg-[var(--danger-soft)] hover:text-[var(--danger-text)]"
                            title={t('删除', 'Delete')}
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        )}
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-[var(--text-3)]">
                      <span className="inline-flex items-center gap-1">
                        {item.visibility === 'public' ? (
                          <Globe className="h-3 w-3" />
                        ) : (
                          <Lock className="h-3 w-3" />
                        )}
                        {item.visibility === 'public'
                          ? t('公开只读', 'Public')
                          : t('仅团队', 'Team')}
                      </span>
                      <span className="inline-flex items-center gap-1">
                        <Clock className="h-3 w-3" />
                        {formatExpiry(item.expiresAt)}
                      </span>
                      <span className="inline-flex items-center gap-1 tabular-nums">
                        <Eye className="h-3 w-3" />
                        {item.viewCount}
                      </span>
                      {item.createdByName && <span>{item.createdByName}</span>}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {mode === 'create' && (
          <div className="space-y-4">
            <div>
              <label className="mb-1.5 block text-xs font-medium text-[var(--text-2)]">
                {t('片段标题', 'Title')} *
              </label>
              <input
                type="text"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder={t('例如：Nginx 反向代理配置示例', 'e.g. Nginx reverse proxy config')}
                className="tb-input"
              />
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              <div>
                <label className="mb-1.5 block text-xs font-medium text-[var(--text-2)]">
                  {t('语言标识', 'Language')}
                </label>
                <AppSelect
                  value={language}
                  onValueChange={setLanguage}
                  options={LANGUAGES.map((l) => ({ value: l, label: l }))}
                />
              </div>
              <div>
                <label className="mb-1.5 block text-xs font-medium text-[var(--text-2)]">
                  {t('访问权限', 'Access')}
                </label>
                <AppSelect
                  value={visibility}
                  onValueChange={(v) => setVisibility(v as 'team' | 'public')}
                  options={[
                    { value: 'public', label: t('公开免登录只读', 'Public Read-only') },
                    { value: 'team', label: t('仅团队内部可见', 'Team Internal') },
                  ]}
                />
              </div>
              <div>
                <label className="mb-1.5 block text-xs font-medium text-[var(--text-2)]">
                  {t('自动过期', 'Expires In')}
                </label>
                <AppSelect
                  value={expiresIn}
                  onValueChange={(v) =>
                    setExpiresIn(v as '1h' | '24h' | '7d' | '30d')
                  }
                  options={[
                    { value: '1h', label: t('1 小时', '1 Hour') },
                    { value: '24h', label: t('24 小时', '24 Hours') },
                    { value: '7d', label: t('7 天', '7 Days') },
                    { value: '30d', label: t('30 天', '30 Days') },
                  ]}
                />
              </div>
            </div>

            <label className="flex cursor-pointer items-start gap-2.5 rounded-xl bg-[var(--fill)] px-3.5 py-2.5 select-none">
              <span className="flex h-5 items-center">
                <input
                  type="checkbox"
                  checked={burnAfterRead}
                  onChange={(e) => setBurnAfterRead(e.target.checked)}
                  className="h-4 w-4 accent-[var(--brand)]"
                />
              </span>
              <span className="text-xs leading-5 text-[var(--text-2)]">
                <strong className="font-medium text-[var(--text)]">
                  {t('阅后即焚（单次查看后自动销毁）', 'Burn after reading')}
                </strong>
                <span className="block text-[11px] text-[var(--text-3)]">
                  {t(
                    '适合临时传输密钥、一次性配置或敏感调试日志',
                    'Ideal for temporary secrets, one-time credentials, or sensitive logs',
                  )}
                </span>
              </span>
            </label>

            <div>
              <label className="mb-1.5 block text-xs font-medium text-[var(--text-2)]">
                {t('代码 / 文本内容', 'Code / Text Content')} *
              </label>
              <textarea
                rows={11}
                value={content}
                onChange={(e) => setContent(e.target.value)}
                placeholder={t('在此粘贴代码或文本内容...', 'Paste code or text here...')}
                className="tb-textarea font-mono text-xs leading-relaxed"
              />
            </div>
          </div>
        )}

        {mode === 'view' && (
          <div className="space-y-4">
            {loadingDetail || !viewing ? (
              <div className="py-12 text-center text-sm text-[var(--text-3)]">
                {t('加载中...', 'Loading...')}
              </div>
            ) : (
              <>
                <div className="flex flex-wrap items-center gap-2 text-xs text-[var(--text-3)]">
                  <span className="rounded bg-[var(--fill)] px-2 py-0.5 font-mono text-[11px] uppercase text-[var(--text-2)]">
                    {viewing.language}
                  </span>
                  <span className="inline-flex items-center gap-1">
                    {viewing.visibility === 'public' ? (
                      <Globe className="h-3 w-3" />
                    ) : (
                      <Lock className="h-3 w-3" />
                    )}
                    {viewing.visibility === 'public'
                      ? t('公开只读', 'Public')
                      : t('仅团队', 'Team')}
                  </span>
                  <span className="inline-flex items-center gap-1">
                    <Clock className="h-3 w-3" />
                    {formatExpiry(viewing.expiresAt)}
                  </span>
                  <span className="inline-flex items-center gap-1 tabular-nums">
                    <Eye className="h-3 w-3" />
                    {viewing.viewCount}
                  </span>
                </div>

                {viewing.requiresReveal ? (
                  <div className="flex flex-col items-center gap-3 rounded-xl bg-[var(--warning-soft)] px-5 py-8 text-center">
                    <Flame className="h-8 w-8 text-[var(--warning-text)]" />
                    <div className="text-sm font-medium text-[var(--warning-text)]">
                      {t('该片段已开启阅后即焚', 'This snippet burns after reading')}
                    </div>
                    <p className="max-w-sm text-xs text-[var(--text-2)]">
                      {t(
                        '点击下方按钮后将立即展示内容，并从服务器永久销毁，无法再次访问。',
                        'Clicking Reveal will show the content once and permanently delete it from the server.',
                      )}
                    </p>
                    <button
                      type="button"
                      onClick={() => void handleReveal()}
                      className="inline-flex h-9 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg bg-[var(--brand)] px-4 text-xs font-medium text-white tb-hover-primary"
                    >
                      <Eye className="h-3.5 w-3.5" />
                      <span>{t('确认查看并销毁', 'Reveal & Burn')}</span>
                    </button>
                  </div>
                ) : (
                  <pre className="max-h-[55vh] overflow-auto rounded-xl bg-[var(--block-2)] p-4 font-mono text-xs leading-relaxed text-[var(--text)]">
                    <code>{viewing.content}</code>
                  </pre>
                )}
              </>
            )}
          </div>
        )}
      </Drawer>

      <ShareSnippetModal
        open={shareTarget !== null}
        onOpenChange={(v) => {
          if (!v) setShareTarget(null)
        }}
        target={shareTarget}
      />
    </>
  )
}
