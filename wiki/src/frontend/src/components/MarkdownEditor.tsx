import { useEffect, useRef, useState } from 'react'
import {
  AlertTriangle,
  CheckSquare,
  ChevronDown,
  ChevronUp,
  Code2,
  Columns2,
  Eye,
  Heading2,
  Heading3,
  ImagePlus,
  Info,
  Lightbulb,
  Loader2,
  Minus,
  OctagonAlert,
  Pencil,
  Save,
  Send,
  SlidersHorizontal,
  Table2,
  UserCheck,
  X,
} from 'lucide-react'
import { AppSelect } from '@/components/AppSelect'
import { MarkdownView } from '@/components/MarkdownView'
import { UserAvatar } from '@/components/UserAvatar'
import { uploadWikiImage } from '@/lib/api'
import {
  fetchDooTaskUserProfiles,
  pickDooTaskUsers,
  showToast,
} from '@/lib/dootask'
import type { DocStatus, WikiDocDetail, WikiDocSummary } from '@/lib/types'

interface SlashItem {
  id: string
  label: string
  shortLabel: string
  hint: string
  snippet: string
  Icon: React.ComponentType<{ className?: string }>
}

const SLASH_COMMANDS: Array<SlashItem> = [
  {
    id: 'h2',
    label: '二级标题',
    shortLabel: 'H2',
    hint: '## 章节标题',
    snippet: '## 章节标题\n\n',
    Icon: Heading2,
  },
  {
    id: 'h3',
    label: '三级标题',
    shortLabel: 'H3',
    hint: '### 小节标题',
    snippet: '### 小节标题\n\n',
    Icon: Heading3,
  },
  {
    id: 'table',
    label: 'Markdown 表格',
    shortLabel: '表格',
    hint: '三列标准表格',
    snippet:
      '| 列名 A | 列名 B | 说明 |\n| --- | --- | --- |\n| 示例 1 | 内容 1 | 备注 |\n| 示例 2 | 内容 2 | 备注 |\n\n',
    Icon: Table2,
  },
  {
    id: 'checklist',
    label: '任务清单',
    shortLabel: '清单',
    hint: '- [ ] 待办事项',
    snippet: '- [ ] 待办事项 1\n- [ ] 待办事项 2\n- [x] 已完成事项\n\n',
    Icon: CheckSquare,
  },
  {
    id: 'callout-info',
    label: '提示块（Info）',
    shortLabel: '信息块',
    hint: '蓝色背景说明',
    snippet: ':::info\n在此输入补充信息说明。\n:::\n\n',
    Icon: Info,
  },
  {
    id: 'callout-tip',
    label: '技巧块（Tip）',
    shortLabel: '技巧块',
    hint: '主题绿最佳实践',
    snippet: ':::tip\n在此输入推荐做法与技巧。\n:::\n\n',
    Icon: Lightbulb,
  },
  {
    id: 'callout-warning',
    label: '注意块（Warning）',
    shortLabel: '注意块',
    hint: '琥珀色注意事项',
    snippet: ':::warning\n在此输入需要特别留意的变更影响。\n:::\n\n',
    Icon: AlertTriangle,
  },
  {
    id: 'callout-danger',
    label: '风险块（Danger）',
    shortLabel: '风险块',
    hint: '红色高危告警',
    snippet: ':::danger\n在此输入不可逆操作或封网红线提醒。\n:::\n\n',
    Icon: OctagonAlert,
  },
  {
    id: 'code',
    label: '代码块',
    shortLabel: '代码块',
    hint: '```bash',
    snippet: '```bash\n# 在此输入命令或代码片段\necho "hello wiki"\n```\n\n',
    Icon: Code2,
  },
  {
    id: 'hr',
    label: '分割线',
    shortLabel: '分割线',
    hint: '---',
    snippet: '\n---\n\n',
    Icon: Minus,
  },
]

type EditorPaneMode = 'edit' | 'split' | 'preview'

interface MarkdownEditorProps {
  doc: WikiDocDetail
  spaceDocs: Array<WikiDocSummary>
  saving: boolean
  onSave: (payload: {
    title: string
    slug: string
    summary: string
    contentMd: string
    status: DocStatus
    parentId: string | null
    requireAck: boolean
    reviewCycleDays: number
    reviewDueAt: string
    ownerUserId: number
    ownerName: string
    changeNote: string
  }) => Promise<void>
  onCancel: () => void
}

export function MarkdownEditor({
  doc,
  spaceDocs,
  saving,
  onSave,
  onCancel,
}: MarkdownEditorProps) {
  const [title, setTitle] = useState(doc.title)
  const [slug, setSlug] = useState(doc.slug)
  const [summary, setSummary] = useState(doc.summary)
  const [contentMd, setContentMd] = useState(doc.contentMd)
  const [status, setStatus] = useState<DocStatus>(doc.status)
  const [parentId, setParentId] = useState<string>(doc.parentId || '')
  const [requireAck, setRequireAck] = useState(doc.requireAck)
  const [reviewCycleDays, setReviewCycleDays] = useState(
    String(doc.reviewCycleDays || 0),
  )
  const [reviewDueAt, setReviewDueAt] = useState(
    doc.reviewDueAt ? doc.reviewDueAt.slice(0, 10) : '',
  )
  const [ownerUserId, setOwnerUserId] = useState(doc.ownerUserId)
  const [ownerName, setOwnerName] = useState(doc.ownerName)
  const [ownerAvatar, setOwnerAvatar] = useState('')
  const [changeNote, setChangeNote] = useState('')
  const [paneMode, setPaneMode] = useState<EditorPaneMode>('split')
  const [showMoreMeta, setShowMoreMeta] = useState(false)
  const [uploading, setUploading] = useState(false)

  // Slash command state
  const [slashOpen, setSlashOpen] = useState(false)
  const [slashStart, setSlashStart] = useState<number>(0)
  const [slashQuery, setSlashQuery] = useState('')
  const [slashIdx, setSlashIdx] = useState(0)

  const titleInputRef = useRef<HTMLInputElement | null>(null)
  const textareaRef = useRef<HTMLTextAreaElement | null>(null)
  const fileInputRef = useRef<HTMLInputElement | null>(null)

  // 补齐维护人头像与姓名
  useEffect(() => {
    if (!ownerUserId || ownerUserId <= 0) return
    let cancelled = false
    void fetchDooTaskUserProfiles([ownerUserId]).then((map) => {
      if (cancelled) return
      const info = map.get(ownerUserId)
      if (!info) return
      if (info.userimg) setOwnerAvatar((prev) => prev || info.userimg || '')
      if (info.nickname) setOwnerName((prev) => prev || info.nickname || '')
    })
    return () => {
      cancelled = true
    }
  }, [ownerUserId])

  // 进入编辑模式时仅在桌面非触屏端自动聚焦标题或正文输入区
  useEffect(() => {
    if (
      typeof window !== 'undefined' &&
      window.matchMedia('(pointer: coarse)').matches
    ) {
      return
    }
    const raf = window.requestAnimationFrame(() => {
      if (!doc.title || doc.title === '未命名文档') {
        titleInputRef.current?.focus()
        titleInputRef.current?.select()
      } else {
        textareaRef.current?.focus()
      }
    })
    return () => window.cancelAnimationFrame(raf)
  }, [doc.id, doc.title])

  const filteredSlash = SLASH_COMMANDS.filter((item) => {
    const q = slashQuery.trim().toLowerCase()
    if (!q) return true
    return (
      item.label.toLowerCase().includes(q) ||
      item.id.toLowerCase().includes(q) ||
      item.hint.toLowerCase().includes(q)
    )
  })

  const insertSnippet = (snippet: string, replaceFrom?: number) => {
    const el = textareaRef.current
    if (!el) {
      setContentMd((prev) => prev + snippet)
      return
    }
    const start = replaceFrom !== undefined ? replaceFrom : el.selectionStart
    const end = el.selectionEnd
    const next = contentMd.slice(0, start) + snippet + contentMd.slice(end)
    setContentMd(next)
    setSlashOpen(false)
    setSlashQuery('')
    requestAnimationFrame(() => {
      el.focus()
      const pos = start + snippet.length
      el.setSelectionRange(pos, pos)
    })
  }

  const handleTextareaChange = (val: string) => {
    setContentMd(val)
    const el = textareaRef.current
    if (!el) return
    const pos = el.selectionStart
    // Check if user typed `/` at start of line or after space
    const lineStart = val.lastIndexOf('\n', pos - 1) + 1
    const beforeCursor = val.slice(lineStart, pos)
    const slashMatch = /(?:^|\s)\/([a-zA-Z0-9_-]*)$/.exec(beforeCursor)
    if (slashMatch) {
      const tokenLen = slashMatch[1].length + 1 // including '/'
      setSlashOpen(true)
      setSlashStart(pos - tokenLen)
      setSlashQuery(slashMatch[1])
      setSlashIdx(0)
    } else if (slashOpen) {
      setSlashOpen(false)
    }
  }

  const handleTextareaKeyDown = (
    e: React.KeyboardEvent<HTMLTextAreaElement>,
  ) => {
    if (!slashOpen || filteredSlash.length === 0) return
    if (e.key === 'ArrowDown') {
      e.preventDefault()
      setSlashIdx((i) => (i + 1) % filteredSlash.length)
    } else if (e.key === 'ArrowUp') {
      e.preventDefault()
      setSlashIdx((i) => (i - 1 + filteredSlash.length) % filteredSlash.length)
    } else if (e.key === 'Enter' || e.key === 'Tab') {
      e.preventDefault()
      const item = filteredSlash[slashIdx] ?? filteredSlash[0]
      if (item) insertSnippet(item.snippet, slashStart)
    } else if (e.key === 'Escape') {
      e.preventDefault()
      setSlashOpen(false)
    }
  }

  const doUploadFile = async (file: File) => {
    setUploading(true)
    try {
      const res = await uploadWikiImage(file, {
        spaceId: doc.spaceId,
        docId: doc.id,
      })
      insertSnippet(`![${res.filename}](${res.url})\n`)
      await showToast('success', '截图已上传并插入文档')
    } catch (err) {
      await showToast('error', (err as Error).message || '图片上传失败')
    } finally {
      setUploading(false)
    }
  }

  const handlePaste = async (e: React.ClipboardEvent<HTMLTextAreaElement>) => {
    const items = Array.from(e.clipboardData?.items ?? [])
    const imgItem = items.find((it) => it.type.startsWith('image/'))
    if (!imgItem) return
    const file = imgItem.getAsFile()
    if (!file) return
    e.preventDefault()
    await doUploadFile(file)
  }

  const handlePickOwner = async () => {
    const picked = await pickDooTaskUsers({
      selected: ownerUserId > 0 ? [ownerUserId] : [],
      max: 1,
    })
    if (picked === 'cancelled') return
    if (picked && picked.length > 0) {
      setOwnerUserId(picked[0].userid)
      setOwnerName(picked[0].nickname)
      setOwnerAvatar(picked[0].avatar || '')
    } else if (picked === null) {
      await showToast('info', '请在工作台应用内使用选人组件指定维护人')
    }
  }

  const parentOptions = [
    { value: '', label: '根目录（无父文档）' },
    ...spaceDocs
      .filter((d) => d.id !== doc.id)
      .map((d) => ({ value: d.id, label: d.title })),
  ]

  const submitWithStatus = async (targetStatus: DocStatus) => {
    if (!title.trim()) {
      await showToast('warning', '请填写文档标题')
      return
    }
    await onSave({
      title: title.trim(),
      slug: slug.trim(),
      summary: summary.trim(),
      contentMd,
      status: targetStatus,
      parentId: parentId || null,
      requireAck,
      reviewCycleDays: Number(reviewCycleDays) || 0,
      reviewDueAt,
      ownerUserId,
      ownerName,
      changeNote:
        changeNote.trim() ||
        (targetStatus === 'published' ? '保存并发布文档' : '保存文档更新'),
    })
  }

  return (
    <div className="flex flex-col h-full min-h-0">
      {/* Top Action Bar */}
      <div className="flex flex-wrap items-center justify-between gap-2 px-4 md:px-6 py-3 border-b border-[var(--separator)] bg-[var(--block)] shrink-0">
        <div className="flex items-center gap-1 rounded-[12px] bg-[var(--fill)] p-0.5">
          {(
            [
              { id: 'edit', label: '纯编辑', Icon: Pencil },
              { id: 'split', label: '分栏预览', Icon: Columns2 },
              { id: 'preview', label: '纯预览', Icon: Eye },
            ] as const
          ).map(({ id, label, Icon }) => (
            <button
              key={id}
              type="button"
              onClick={() => setPaneMode(id)}
              className={`h-8 md:h-7 px-2.5 rounded-[10px] text-xs font-medium inline-flex items-center gap-1.5 transition-all whitespace-nowrap ${
                paneMode === id
                  ? 'bg-[var(--segment)] text-[var(--text)] shadow-[var(--segment-shadow)] font-semibold'
                  : 'text-[var(--text-2)] hover:text-[var(--text)]'
              }`}
            >
              <Icon className="w-3.5 h-3.5 shrink-0" />
              <span>{label}</span>
            </button>
          ))}
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          <input
            value={changeNote}
            onChange={(e) => setChangeNote(e.target.value)}
            placeholder="本次修改说明（选填，留存版本快照）"
            className="wiki-input !w-52 md:!w-64 pointer-fine:text-xs"
          />
          <button
            type="button"
            onClick={onCancel}
            disabled={saving}
            className="h-10 md:h-8 px-3 rounded-[10px] md:rounded-lg bg-[var(--fill-button)] text-[var(--text)] text-xs font-medium inline-flex items-center gap-1 whitespace-nowrap shrink-0 wiki-hover-fill"
          >
            <X className="w-3.5 h-3.5" />
            <span>取消</span>
          </button>
          <button
            type="button"
            onClick={() => submitWithStatus(status)}
            disabled={saving}
            className="h-10 md:h-8 px-3 rounded-[10px] md:rounded-lg bg-[var(--fill-button)] text-[var(--text)] text-xs font-medium inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 wiki-hover-fill"
          >
            <Save className="w-3.5 h-3.5" />
            <span>保存</span>
          </button>
          <button
            type="button"
            onClick={() => submitWithStatus('published')}
            disabled={saving}
            className="h-10 md:h-8 px-3.5 rounded-[10px] md:rounded-lg bg-[var(--brand)] text-white text-xs font-medium inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 wiki-hover-primary disabled:opacity-60"
          >
            {saving ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <Send className="w-3.5 h-3.5" />
            )}
            <span>保存并发布</span>
          </button>
        </div>
      </div>

      {/* Metadata Collapsible Strip */}
      <div className="px-4 md:px-6 py-3 bg-[var(--block-2)] border-b border-[var(--separator)] space-y-2.5 shrink-0">
        <div className="grid grid-cols-1 md:grid-cols-3 gap-2.5">
          <div className="md:col-span-2">
            <input
              ref={titleInputRef}
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="输入文档标题..."
              className="wiki-input !font-semibold !text-[15px]"
            />
          </div>
          <div>
            <input
              value={slug}
              onChange={(e) => setSlug(e.target.value)}
              placeholder="URL slug（如 quick-start）"
              className="wiki-input font-mono pointer-fine:text-xs"
            />
          </div>
        </div>

        <input
          value={summary}
          onChange={(e) => setSummary(e.target.value)}
          placeholder="一句话摘要（展示在搜索结果与目录卡片）"
          className="wiki-input pointer-fine:text-xs"
        />

        {/* 主属性行：清晰 3 列布局（文档状态 / 父级文档 / 维护人），绝不拥挤截断 */}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 items-end">
          <div className="min-w-0">
            <div className="text-[11px] text-[var(--text-3)] mb-1">文档状态</div>
            <AppSelect
              value={status}
              onValueChange={(v) => setStatus(v as DocStatus)}
              options={[
                { value: 'draft', label: '草稿（仅内部）' },
                { value: 'published', label: '已发布' },
                { value: 'needs_review', label: '待复核' },
              ]}
              aria-label="文档状态"
            />
          </div>
          <div className="min-w-0">
            <div className="text-[11px] text-[var(--text-3)] mb-1">父级文档</div>
            <AppSelect
              value={parentId}
              onValueChange={setParentId}
              options={parentOptions}
              aria-label="父级文档"
            />
          </div>
          <div className="min-w-0">
            <div className="text-[11px] text-[var(--text-3)] mb-1">文档维护人</div>
            <button
              type="button"
              onClick={handlePickOwner}
              className={`w-full h-8 pointer-coarse:h-10 rounded-lg pointer-coarse:rounded-[10px] bg-[var(--fill)] hover:bg-[var(--fill-hover)] text-[14px] pointer-coarse:text-[16px] text-[var(--text)] inline-flex items-center min-w-0 transition-colors ${
                ownerUserId > 0 ? 'pl-[10px] pr-3 gap-1.5' : 'px-3 gap-2'
              }`}
            >
              {ownerUserId > 0 ? (
                <>
                  <UserAvatar
                    userid={ownerUserId}
                    name={ownerName}
                    avatar={ownerAvatar}
                    size={20}
                  />
                  <span className="truncate flex-1 text-left">
                    {ownerName || `用户#${ownerUserId}`}
                  </span>
                </>
              ) : (
                <>
                  <UserCheck className="size-4 text-[var(--text-3)] shrink-0" />
                  <span className="truncate flex-1 text-left text-[var(--text-3)]">
                    指定维护人
                  </span>
                </>
              )}
            </button>
          </div>
        </div>

        {/* 可展开更多属性（保鲜复核周期 / 指定日期 / 必读签收） */}
        <div className="pt-0.5">
          <button
            type="button"
            onClick={() => setShowMoreMeta((v) => !v)}
            className="inline-flex items-center gap-1.5 text-xs text-[var(--text-2)] hover:text-[var(--text)] transition-colors"
          >
            <SlidersHorizontal className="w-3.5 h-3.5 text-[var(--text-3)]" />
            <span>更多属性（保鲜复核 / 必读签收）</span>
            {(Number(reviewCycleDays) > 0 || reviewDueAt || requireAck) && (
              <span className="px-1.5 py-0.5 rounded-full bg-[var(--primary-soft)] text-[var(--primary-text)] text-[10px] font-medium">
                {[
                  Number(reviewCycleDays) > 0 ? `${reviewCycleDays}天复核` : '',
                  reviewDueAt ? `到期 ${reviewDueAt}` : '',
                  requireAck ? '必读签收' : '',
                ]
                  .filter(Boolean)
                  .join(' · ')}
              </span>
            )}
            {showMoreMeta ? (
              <ChevronUp className="w-3.5 h-3.5" />
            ) : (
              <ChevronDown className="w-3.5 h-3.5" />
            )}
          </button>

          {showMoreMeta && (
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 items-end mt-2.5 pt-2.5 border-t border-[var(--separator)]">
              <div className="min-w-0">
                <div className="text-[11px] text-[var(--text-3)] mb-1">
                  保鲜复核周期
                </div>
                <AppSelect
                  value={reviewCycleDays}
                  onValueChange={setReviewCycleDays}
                  options={[
                    { value: '0', label: '不设保鲜期' },
                    { value: '30', label: '每 30 天复核' },
                    { value: '90', label: '每 90 天复核' },
                    { value: '180', label: '每 180 天复核' },
                    { value: '365', label: '每 365 天复核' },
                  ]}
                  aria-label="保鲜复核周期"
                />
              </div>
              <div className="min-w-0">
                <div className="text-[11px] text-[var(--text-3)] mb-1">
                  指定复核日期
                </div>
                <input
                  type="date"
                  value={reviewDueAt}
                  onChange={(e) => setReviewDueAt(e.target.value)}
                  className="wiki-input pointer-fine:text-xs"
                />
              </div>
              <div className="min-w-0 flex items-center justify-between gap-2 h-10 md:h-8 px-2.5 rounded-[10px] md:rounded-lg bg-[var(--fill)]">
                <span className="text-xs text-[var(--text)] whitespace-nowrap">
                  开启必读签收
                </span>
                <button
                  type="button"
                  role="switch"
                  aria-checked={requireAck}
                  onClick={() => setRequireAck((v) => !v)}
                  className="wiki-switch"
                />
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Formatting Toolbar: flex-wrap 保证所有快捷块（含风险块、代码块、上传图片）完整露出不被右侧裁切 */}
      {paneMode !== 'preview' && (
        <div className="flex flex-wrap items-center gap-1 px-4 md:px-6 py-2 border-b border-[var(--separator)] bg-[var(--block)] shrink-0">
          {SLASH_COMMANDS.map((cmd) => {
            const Icon = cmd.Icon
            return (
              <button
                key={cmd.id}
                type="button"
                onClick={() => insertSnippet(cmd.snippet)}
                className="h-7 px-2 rounded-md text-xs text-[var(--text-2)] hover:text-[var(--text)] hover:bg-[var(--fill)] inline-flex items-center gap-1 whitespace-nowrap shrink-0 transition-colors"
                title={cmd.label}
              >
                <Icon className="w-3.5 h-3.5 shrink-0" />
                <span>{cmd.shortLabel}</span>
              </button>
            )
          })}
          <div className="w-px h-4 bg-[var(--separator)] mx-1 shrink-0 hidden sm:block" />
          <input
            ref={fileInputRef}
            type="file"
            accept="image/jpeg,image/png,image/gif,image/webp"
            className="hidden"
            onChange={async (e) => {
              const f = e.target.files?.[0]
              if (f) await doUploadFile(f)
              e.target.value = ''
            }}
          />
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            disabled={uploading}
            className="h-7 px-2.5 rounded-md bg-[var(--primary-soft)] text-[var(--primary-text)] hover:bg-[var(--primary-soft-hover)] text-xs font-medium inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 transition-colors"
          >
            {uploading ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <ImagePlus className="w-3.5 h-3.5" />
            )}
            <span>上传图片</span>
          </button>
          <span className="ml-auto text-[11px] text-[var(--text-3)] whitespace-nowrap hidden xl:inline">
            输入 <code className="wiki-md-code">/</code> 唤起命令 · 支持 Ctrl+V 粘贴截图
          </span>
        </div>
      )}

      {/* Main Editor / Split / Preview Workspace */}
      <div
        className={`flex-1 min-h-0 grid ${
          paneMode === 'split' ? 'grid-cols-1 lg:grid-cols-2' : 'grid-cols-1'
        } divide-y lg:divide-y-0 lg:divide-x divide-[var(--separator)] overflow-hidden`}
      >
        {paneMode !== 'preview' && (
          <div className="relative flex flex-col min-h-0 h-full bg-[var(--block)]">
            <textarea
              ref={textareaRef}
              value={contentMd}
              onChange={(e) => handleTextareaChange(e.target.value)}
              onKeyDown={handleTextareaKeyDown}
              onPaste={handlePaste}
              placeholder="在此编写 Markdown 正文...\n\n• 行首输入 / 弹出快捷命令（标题 / 表格 / 任务清单 / 提示块 / 代码块）\n• 直接 Ctrl+V / Cmd+V 粘贴截图自动上传插图"
              className="flex-1 w-full h-full resize-none bg-transparent p-4 md:p-6 text-[14px] font-mono leading-relaxed text-[var(--text)] outline-none"
            />

            {/* Slash Command Floating Menu */}
            {slashOpen && filteredSlash.length > 0 && (
              <div
                className="absolute left-6 top-12 z-30 w-72 max-h-72 overflow-y-auto rounded-xl bg-[var(--overlay)] p-1.5 border border-[var(--separator)]"
                style={{ boxShadow: 'var(--overlay-shadow)' }}
              >
                <div className="px-2.5 py-1 text-[11px] font-medium text-[var(--text-3)] flex items-center justify-between">
                  <span>斜杠快捷命令</span>
                  <span>↑↓ 选择 · Enter 插入</span>
                </div>
                {filteredSlash.map((item, idx) => {
                  const Icon = item.Icon
                  const active = idx === slashIdx
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onMouseDown={(e) => {
                        e.preventDefault()
                        insertSnippet(item.snippet, slashStart)
                      }}
                      className={`w-full text-left flex items-center gap-2.5 px-2.5 py-2 rounded-lg text-xs transition-colors ${
                        active
                          ? 'bg-[var(--primary-soft)] text-[var(--primary-text)]'
                          : 'text-[var(--text)] hover:bg-[var(--fill)]'
                      }`}
                    >
                      <Icon className="w-4 h-4 shrink-0" />
                      <div className="min-w-0 flex-1">
                        <div className="font-medium truncate">{item.label}</div>
                        <div className="text-[11px] text-[var(--text-3)] truncate">
                          {item.hint}
                        </div>
                      </div>
                    </button>
                  )
                })}
              </div>
            )}
          </div>
        )}

        {paneMode !== 'edit' && (
          <div className="h-full overflow-y-auto p-4 md:p-6 bg-[var(--block)]">
            <h1 className="text-xl font-bold mb-1.5">{title || '未命名文档'}</h1>
            {summary && (
              <p className="text-sm text-[var(--text-2)] mb-4 pb-3 border-b border-[var(--separator)]">
                {summary}
              </p>
            )}
            <MarkdownView content={contentMd} />
          </div>
        )}
      </div>
    </div>
  )
}
