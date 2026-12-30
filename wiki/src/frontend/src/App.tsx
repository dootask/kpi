import {
  lazy,
  Suspense,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react'
import {
  Activity,
  AlertCircle,
  ArrowLeft,
  ArrowRight,
  BookOpen,
  CheckCircle2,
  ClipboardPlus,
  Download,
  FilePlus2,
  Globe,
  History,
  Layers,
  ListTree,
  Loader2,
  Menu,
  MessageSquare,
  Pencil,
  Printer,
  Search,
  Send,
  Share2,
  Trash2,
} from 'lucide-react'
import {
  DocTreeSidebar,
  flattenTreeOrder,
} from '@/components/DocTreeSidebar'
import { GlobalSearchModal } from '@/components/GlobalSearchModal'
import { MarkdownEditor } from '@/components/MarkdownEditor'
import { MarkdownView } from '@/components/MarkdownView'
import { SpaceEditorModal } from '@/components/SpaceEditorModal'
import { SpacesManageView } from '@/components/SpacesManageView'
import { TemplatePickerModal } from '@/components/TemplatePickerModal'
import { UserAvatar } from '@/components/UserAvatar'
import {
  ackDoc,
  confirmDocReview,
  createDoc,
  createExportShortLink,
  deleteDoc,
  deleteDocComment,
  deleteSpace,
  fetchDocDetail,
  fetchMe,
  fetchSpaceDocs,
  fetchSpaces,
  moveDoc,
  postDocComment,
  updateDoc,
} from '@/lib/api'
import { useBackLayer } from '@/lib/back-intercept'
import {
  confirmAction,
  createWikiTaskSafe,
  downloadDooTaskFile,
  fetchDooTaskUserProfiles,
  openUserCardSafe,
  showToast,
} from '@/lib/dootask'
import { buildPublicWikiUrl, parsePublicRoute } from '@/lib/embed'
import { useI18n } from '@/lib/i18n'
import { parseMarkdown } from '@/lib/markdown'
import type { DocTemplate } from '@/lib/templates'
import type {
  AuthUser,
  DocAck,
  DocComment,
  DocStatus,
  WikiDocDetail,
  WikiDocSummary,
  WikiSpace,
} from '@/lib/types'

// 4 层冷启动提速：公开帮助中心 / 版本 Diff 抽屉 / 分享嵌入弹窗 / 健康分析与 xlsx 导出全部动态懒加载
const PublicHelpCenter = lazy(() => import('@/components/PublicHelpCenter'))
const DiffVersionDrawer = lazy(() => import('@/components/DiffVersionDrawer'))
const ShareEmbedModal = lazy(() => import('@/components/ShareEmbedModal'))
const HealthFeedbackView = lazy(() => import('@/components/HealthFeedbackView'))

type MainTab = 'docs' | 'health' | 'spaces'

function utf8ToBase64(text: string): string {
  const bytes = new TextEncoder().encode(text)
  let bin = ''
  for (let i = 0; i < bytes.length; i++) {
    bin += String.fromCharCode(bytes[i])
  }
  return btoa(bin)
}

function InternalWikiApp() {
  const { t } = useI18n()
  const [activeTab, setActiveTab] = useState<MainTab>('docs')
  const [me, setMe] = useState<AuthUser | null>(null)
  const [spaces, setSpaces] = useState<Array<WikiSpace>>([])
  const [activeSpaceId, setActiveSpaceId] = useState<string>('')
  const [docs, setDocs] = useState<Array<WikiDocSummary>>([])
  const [activeDocId, setActiveDocId] = useState<string>('')
  const [activeDoc, setActiveDoc] = useState<WikiDocDetail | null>(null)
  const [acks, setAcks] = useState<Array<DocAck>>([])
  const [userAcked, setUserAcked] = useState(false)
  const [comments, setComments] = useState<Array<DocComment>>([])
  const [versionCount, setVersionCount] = useState(1)
  const [avatarMap, setAvatarMap] = useState<
    Record<number, { nickname?: string; userimg?: string }>
  >({})

  const [bootLoading, setBootLoading] = useState(true)
  const [bootError, setBootError] = useState('')
  const [docLoading, setDocLoading] = useState(false)
  const [editingMode, setEditingMode] = useState(false)
  const [savingDoc, setSavingDoc] = useState(false)

  // Comment input
  const [commentInput, setCommentInput] = useState('')
  const [postingComment, setPostingComment] = useState(false)

  // Modals & Drawers
  const [mobileTreeOpen, setMobileTreeOpen] = useState(false)
  const [searchOpen, setSearchOpen] = useState(false)
  const [diffOpen, setDiffOpen] = useState(false)
  const [shareSpace, setShareSpace] = useState<WikiSpace | null>(null)
  const [shareDocSlug, setShareDocSlug] = useState<string | undefined>(
    undefined,
  )
  const [spaceModalOpen, setSpaceModalOpen] = useState(false)
  const [editingSpace, setEditingSpace] = useState<WikiSpace | null>(null)
  const [templateModalOpen, setTemplateModalOpen] = useState(false)
  const [newDocParentId, setNewDocParentId] = useState<string | null>(null)
  const [creatingDoc, setCreatingDoc] = useState(false)
  const pendingEditDocIdRef = useRef<string | null>(null)

  useBackLayer(mobileTreeOpen, () => setMobileTreeOpen(false))

  const activeSpace = useMemo(
    () => spaces.find((s) => s.id === activeSpaceId) ?? null,
    [spaces, activeSpaceId],
  )

  const orderedDocs = useMemo(() => flattenTreeOrder(docs), [docs])
  const { prevDoc, nextDoc } = useMemo(() => {
    const idx = orderedDocs.findIndex((d) => d.id === activeDocId)
    if (idx < 0) return { prevDoc: null, nextDoc: null }
    return {
      prevDoc: idx > 0 ? orderedDocs[idx - 1] : null,
      nextDoc: idx + 1 < orderedDocs.length ? orderedDocs[idx + 1] : null,
    }
  }, [orderedDocs, activeDocId])

  const toc = useMemo(
    () => (activeDoc && !editingMode ? parseMarkdown(activeDoc.contentMd).toc : []),
    [activeDoc?.contentMd, editingMode],
  )

  const hydrateAvatars = useCallback(async (ids: Array<number>) => {
    const valid = ids.filter((id) => id > 0)
    if (valid.length === 0) return
    const map = await fetchDooTaskUserProfiles(valid)
    if (map.size === 0) return
    setAvatarMap((prev) => {
      const next = { ...prev }
      for (const [uid, info] of map.entries()) {
        next[uid] = { nickname: info.nickname, userimg: info.userimg }
      }
      return next
    })
  }, [])

  const loadSpacesList = useCallback(async (preferredSpaceId?: string) => {
    const res = await fetchSpaces()
    setSpaces(res.spaces)
    if (res.spaces.length > 0) {
      const target =
        preferredSpaceId && res.spaces.some((s) => s.id === preferredSpaceId)
          ? preferredSpaceId
          : res.spaces[0].id
      setActiveSpaceId((prev) =>
        prev && res.spaces.some((s) => s.id === prev) && !preferredSpaceId
          ? prev
          : target,
      )
    } else {
      setActiveSpaceId('')
      setDocs([])
      setActiveDoc(null)
    }
    return res.spaces
  }, [])

  // 首屏并行请求 /api/me 与 /api/spaces（共享 getAppTokenSafe 单飞缓存）；支持通过 ?space_id=&doc_id= 直达文档
  useEffect(() => {
    let cancelled = false
    const qs = new URLSearchParams(window.location.search)
    const initialSpaceId = qs.get('space_id')?.trim() || ''
    const initialDocId = qs.get('doc_id')?.trim() || ''
    setBootLoading(true)
    setBootError('')
    Promise.all([fetchMe(), fetchSpaces()])
      .then(([meRes, spRes]) => {
        if (cancelled) return
        setMe(meRes.user)
        setSpaces(spRes.spaces)
        if (spRes.spaces.length > 0) {
          const targetSpaceId =
            initialSpaceId && spRes.spaces.some((s) => s.id === initialSpaceId)
              ? initialSpaceId
              : spRes.spaces[0].id
          if (initialDocId) {
            setActiveDocId(initialDocId)
          }
          setActiveSpaceId(targetSpaceId)
        }
      })
      .catch((e) => {
        if (!cancelled) {
          setBootError((e as Error).message || '加载团队知识库失败，请检查身份鉴权')
        }
      })
      .finally(() => {
        if (!cancelled) setBootLoading(false)
      })
    return () => {
      cancelled = true
    }
  }, [])

  // Keyboard shortcut Cmd/Ctrl + K for global search
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault()
        setSearchOpen(true)
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  // Load docs when activeSpaceId changes
  useEffect(() => {
    if (!activeSpaceId) {
      setDocs([])
      setActiveDocId('')
      setActiveDoc(null)
      return
    }
    let cancelled = false
    fetchSpaceDocs(activeSpaceId)
      .then((res) => {
        if (cancelled) return
        setDocs(res.docs)
        const ordered = flattenTreeOrder(res.docs)
        setActiveDocId((prev) =>
          prev && res.docs.some((d) => d.id === prev)
            ? prev
            : ordered[0]?.id || '',
        )
      })
      .catch((e) => {
        if (!cancelled) {
          void showToast('error', (e as Error).message || '加载目录树失败')
        }
      })
    return () => {
      cancelled = true
    }
  }, [activeSpaceId])

  // Load full doc detail when activeDocId changes
  const refreshDocDetail = useCallback(
    async (docId: string) => {
      if (!docId) {
        setActiveDoc(null)
        return
      }
      setDocLoading(true)
      try {
        const res = await fetchDocDetail(docId)
        setActiveDoc(res.doc)
        setAcks(res.acks)
        setUserAcked(res.userAcked)
        setComments(res.comments)
        setVersionCount(res.versionCount)
        const uids = [
          res.doc.ownerUserId,
          res.doc.updatedBy,
          ...res.acks.map((a) => a.userId),
          ...res.comments.map((c) => c.userId),
        ]
        void hydrateAvatars(uids)
      } catch (e) {
        await showToast('error', (e as Error).message || '加载文档详情失败')
      } finally {
        setDocLoading(false)
      }
    },
    [hydrateAvatars],
  )

  useEffect(() => {
    if (!activeDocId) {
      setActiveDoc(null)
      return
    }
    if (pendingEditDocIdRef.current === activeDocId) {
      pendingEditDocIdRef.current = null
      setEditingMode(true)
      return
    }
    setEditingMode(false)
    void refreshDocDetail(activeDocId)
  }, [activeDocId, refreshDocDetail])

  const handleCreateDocFromTemplate = async (
    tpl: DocTemplate,
    customTitle: string,
  ) => {
    if (!activeSpaceId) return
    setCreatingDoc(true)
    try {
      const res = await createDoc(activeSpaceId, {
        title: customTitle,
        parentId: newDocParentId,
        summary: tpl.defaultSummary,
        contentMd: tpl.contentMd,
        status: 'draft',
        requireAck: Boolean(tpl.requireAck),
        reviewCycleDays: tpl.reviewCycleDays ?? 0,
        changeNote: `从模板「${tpl.name}」创建`,
      })
      setTemplateModalOpen(false)
      const listRes = await fetchSpaceDocs(activeSpaceId)
      setDocs(listRes.docs)
      pendingEditDocIdRef.current = res.doc.id
      setActiveDocId(res.doc.id)
      setActiveDoc(res.doc)
      setAcks([])
      setComments([])
      setVersionCount(1)
      setEditingMode(true)
      setActiveTab('docs')
      void loadSpacesList(activeSpaceId)
      await showToast('success', '文档已创建，已进入编辑模式')
    } catch (e) {
      await showToast('error', (e as Error).message || '创建文档失败')
    } finally {
      setCreatingDoc(false)
    }
  }

  const handleSaveDoc = async (payload: {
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
  }) => {
    if (!activeDoc) return
    setSavingDoc(true)
    try {
      const res = await updateDoc(activeDoc.id, payload)
      setActiveDoc(res.doc)
      setEditingMode(false)
      const listRes = await fetchSpaceDocs(res.doc.spaceId)
      setDocs(listRes.docs)
      void refreshDocDetail(res.doc.id)
      void loadSpacesList(res.doc.spaceId)
      await showToast(
        'success',
        payload.status === 'published' ? '文档已发布并留存版本快照' : '文档已保存',
      )
    } catch (e) {
      await showToast('error', (e as Error).message || '保存文档失败')
    } finally {
      setSavingDoc(false)
    }
  }

  const handleMoveDoc = async (docId: string, direction: 'up' | 'down') => {
    try {
      const res = await moveDoc(docId, { direction })
      setDocs(res.docs)
    } catch (e) {
      await showToast('error', (e as Error).message || '调整排序失败')
    }
  }

  const handleDeleteDoc = async (doc: WikiDocSummary) => {
    const ok = await confirmAction({
      title: `确认删除文档「${doc.title}」？`,
      content: '删除后该文档的历史版本与评论将一并移除，下级子文档会自动上移至父级目录。',
      okType: 'danger',
    })
    if (!ok) return
    try {
      await deleteDoc(doc.id)
      const listRes = await fetchSpaceDocs(doc.spaceId)
      setDocs(listRes.docs)
      if (activeDocId === doc.id) {
        const next = flattenTreeOrder(listRes.docs)[0]?.id || ''
        setActiveDocId(next)
      }
      void loadSpacesList(doc.spaceId)
      await showToast('success', '文档已删除')
    } catch (e) {
      await showToast('error', (e as Error).message || '删除文档失败')
    }
  }

  const handleConfirmReview = async () => {
    if (!activeDoc) return
    try {
      const res = await confirmDocReview(activeDoc.id)
      setActiveDoc(res.doc)
      const listRes = await fetchSpaceDocs(res.doc.spaceId)
      setDocs(listRes.docs)
      void loadSpacesList(res.doc.spaceId)
      await showToast('success', '已完成保鲜期复核，下次复核日期已自动顺延')
    } catch (e) {
      await showToast('error', (e as Error).message || '复核确认失败')
    }
  }

  const handleAck = async () => {
    if (!activeDoc) return
    try {
      const res = await ackDoc(activeDoc.id)
      setAcks(res.acks)
      setUserAcked(true)
      void hydrateAvatars(res.acks.map((a) => a.userId))
      await showToast('success', '已完成必读确认签收')
    } catch (e) {
      await showToast('error', (e as Error).message || '签收失败')
    }
  }

  const handlePostComment = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!activeDoc || !commentInput.trim()) return
    setPostingComment(true)
    try {
      const res = await postDocComment(activeDoc.id, commentInput.trim())
      setComments((prev) => [...prev, res.comment])
      setCommentInput('')
      void hydrateAvatars([res.comment.userId])
    } catch (err) {
      await showToast('error', (err as Error).message || '发表评论失败')
    } finally {
      setPostingComment(false)
    }
  }

  const handleDeleteComment = async (commentId: string) => {
    if (!activeDoc) return
    const ok = await confirmAction({
      title: '删除评论',
      content: '确定删除这条评论吗？删除后无法恢复。',
      okType: 'danger',
    })
    if (!ok) return
    try {
      await deleteDocComment(activeDoc.id, commentId)
      setComments((prev) => prev.filter((c) => c.id !== commentId))
      await showToast('success', '评论已删除')
    } catch (err) {
      await showToast('error', (err as Error).message || '删除评论失败')
    }
  }

  const handleExportMarkdown = async () => {
    if (!activeDoc) return
    const mdFull = `# ${activeDoc.title}\n\n${
      activeDoc.summary ? `> ${activeDoc.summary}\n\n` : ''
    }${activeDoc.contentMd}\n`
    const filename = `${activeDoc.slug || 'wiki-doc'}.md`
    try {
      const link = await createExportShortLink({
        filename,
        contentBase64: utf8ToBase64(mdFull),
        mime: 'text/markdown; charset=utf-8',
      })
      await downloadDooTaskFile(link.downloadUrl, filename)
      await showToast('success', `已导出 ${filename}`)
    } catch (err) {
      await showToast('error', (err as Error).message || '导出 Markdown 失败')
    }
  }

  const handleCreateTask = async () => {
    if (!activeDoc || !activeSpace) return
    const origin = window.location.origin
    const linkLine = activeSpace.isPublic
      ? `公开链接：${buildPublicWikiUrl(origin, activeSpace.slug, activeDoc.slug)}`
      : `所属空间：${activeSpace.name}（内部文档）`
    const content = [
      `知识库文档：《${activeDoc.title}》`,
      linkLine,
      activeDoc.summary ? `摘要：${activeDoc.summary}` : '',
      `当前版本：v${activeDoc.versionNum}（维护人：${activeDoc.ownerName || '未指定'}）`,
    ]
      .filter(Boolean)
      .join('\n')
    await createWikiTaskSafe({
      name: `跟进文档：《${activeDoc.title}》`,
      content,
      owner: activeDoc.ownerUserId > 0 ? [activeDoc.ownerUserId] : undefined,
    })
  }

  const handleDeleteSpace = async (space: WikiSpace) => {
    const ok = await confirmAction({
      title: `确认删除知识空间「${space.name}」？`,
      content: '该空间下的所有文档、历史版本、评论与访客反馈将被永久删除且不可恢复。',
      okType: 'danger',
    })
    if (!ok) return
    try {
      await deleteSpace(space.id)
      await loadSpacesList()
      await showToast('success', '知识空间已删除')
    } catch (e) {
      await showToast('error', (e as Error).message || '删除空间失败')
    }
  }

  const jumpToDoc = (spaceId: string, docId: string) => {
    setActiveTab('docs')
    if (spaceId !== activeSpaceId) {
      setActiveSpaceId(spaceId)
    }
    setActiveDocId(docId)
    setMobileTreeOpen(false)
  }

  const totalStaleCount = useMemo(
    () => spaces.reduce((acc, s) => acc + s.staleCount, 0),
    [spaces],
  )

  const tabs: Array<{
    id: MainTab
    label: string
    Icon: React.ComponentType<{ className?: string }>
    badge?: number
  }> = [
    { id: 'docs', label: t.tabDocs, Icon: BookOpen },
    {
      id: 'health',
      label: t.tabHealth,
      Icon: Activity,
      badge: totalStaleCount > 0 ? totalStaleCount : undefined,
    },
    { id: 'spaces', label: t.tabSpaces, Icon: Layers },
  ]

  return (
    <div className="min-h-screen flex flex-col bg-transparent">
      {/* 通透无底边顶栏 <header>（28×28 #84c56a 图标盒） */}
      <header className="wiki-app-header wiki-no-print">
        <div className="flex items-center gap-2.5 shrink-0">
          {activeTab === 'docs' && (
            <button
              type="button"
              onClick={() => setMobileTreeOpen(true)}
              className="md:hidden w-8 h-8 rounded-lg flex items-center justify-center text-[var(--text-2)] wiki-hover-fill shrink-0"
              aria-label="打开文档目录"
            >
              <Menu className="w-4 h-4" />
            </button>
          )}
          <div className="w-7 h-7 rounded-lg flex items-center justify-center text-white shrink-0 shadow-xs" style={{ backgroundColor: '#6E6AE8' }}>
            <BookOpen className="w-4 h-4" />
          </div>
          <span className="text-[15px] font-semibold tracking-tight whitespace-nowrap">
            {t.appName}
          </span>
        </div>

        {/* Desktop Primary Tabs */}
        <nav
          role="tablist"
          className="hidden md:flex items-center gap-0.5 rounded-[12px] bg-[var(--fill)] p-0.5 ml-2 shrink-0"
        >
          {tabs.map(({ id, label, Icon, badge }) => {
            const active = activeTab === id
            return (
              <button
                key={id}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => setActiveTab(id)}
                className={`h-7 px-3 rounded-[10px] text-xs font-medium inline-flex items-center gap-1.5 transition-all whitespace-nowrap ${
                  active
                    ? 'bg-[var(--segment)] text-[var(--text)] shadow-[var(--segment-shadow)] font-semibold'
                    : 'text-[var(--text-2)] hover:text-[var(--text)]'
                }`}
              >
                <Icon className="w-3.5 h-3.5 shrink-0" />
                <span>{label}</span>
                {badge !== undefined && (
                  <span className="inline-flex h-[18px] min-w-[18px] shrink-0 items-center justify-center rounded-full bg-[var(--warning-soft)] px-1 text-[11px] font-semibold leading-none tabular-nums text-[var(--warning-text)]">
                    <span>{badge}</span>
                  </span>
                )}
              </button>
            )
          })}
        </nav>

        <div className="flex-1 min-w-0" />

        {/* Global Full-Text Search Trigger */}
        <button
          type="button"
          onClick={() => setSearchOpen(true)}
          className="wiki-header-btn px-2.5 md:px-3 rounded-full bg-[var(--fill)] hover:bg-[var(--fill-hover)] text-xs text-[var(--text-2)] inline-flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0"
          title="全文检索（Ctrl/Cmd + K）"
        >
          <Search className="w-3.5 h-3.5 shrink-0" />
          <span className="hidden sm:inline">{t.searchShortcut}</span>
          <kbd className="hidden lg:inline text-[10px] px-1.5 py-0.5 rounded bg-[var(--block)] text-[var(--text-3)] font-mono">
            Ctrl K
          </kbd>
        </button>

        {/* Primary CTA */}
        {activeTab === 'spaces' ? (
          <button
            type="button"
            onClick={() => {
              setEditingSpace(null)
              setSpaceModalOpen(true)
            }}
            className="wiki-header-btn px-3 rounded-full bg-[var(--brand)] text-white text-xs font-medium inline-flex items-center gap-1.5 wiki-hover-primary whitespace-nowrap shrink-0"
          >
            <Layers className="w-3.5 h-3.5 shrink-0" />
            <span>{t.newSpace}</span>
          </button>
        ) : (
          activeSpace?.canWrite && (
            <button
              type="button"
              onClick={() => {
                setNewDocParentId(null)
                setTemplateModalOpen(true)
              }}
              className="wiki-header-btn px-3 rounded-full bg-[var(--brand)] text-white text-xs font-medium inline-flex items-center gap-1.5 wiki-hover-primary whitespace-nowrap shrink-0"
            >
              <FilePlus2 className="w-3.5 h-3.5 shrink-0" />
              <span className="hidden sm:inline">{t.newDoc}</span>
            </button>
          )
        )}
      </header>

      {/* 移动端一级页签（硬规范：shrink-0 bg-transparent px-4 pt-0 pb-3 md:hidden） */}
      <div className="shrink-0 bg-transparent px-4 pt-0 pb-3 md:hidden wiki-no-print">
        <div
          role="tablist"
          className="w-full grid grid-cols-3 gap-0.5 rounded-[12px] bg-[var(--fill)] p-0.5"
        >
          {tabs.map(({ id, label, Icon, badge }) => {
            const active = activeTab === id
            return (
              <button
                key={id}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => setActiveTab(id)}
                className={`h-[28px] min-w-0 px-2 rounded-[10px] text-xs font-medium inline-flex items-center justify-center gap-1 transition-all whitespace-nowrap ${
                  active
                    ? 'bg-[var(--segment)] text-[var(--text)] shadow-[var(--segment-shadow)] font-semibold'
                    : 'text-[var(--text-2)]'
                }`}
              >
                <Icon className="w-3.5 h-3.5 shrink-0" />
                <span className="truncate">{label}</span>
                {badge !== undefined && (
                  <span className="inline-flex h-[18px] min-w-[18px] shrink-0 items-center justify-center rounded-full bg-[var(--warning-soft)] px-1 text-[11px] font-semibold leading-none tabular-nums text-[var(--warning-text)]">
                    <span>{badge}</span>
                  </span>
                )}
              </button>
            )
          })}
        </div>
      </div>

      {/* 主内容区：桌面全宽 px-6（严禁 max-w-6xl mx-auto），header.bottom -> firstContent.top = 16px (md:pt-4) */}
      <main className="flex-1 min-h-0 w-full px-4 md:px-6 pt-0 md:pt-4 pb-[calc(20px+var(--safe-area-bottom,0px))] md:pb-[calc(24px+var(--safe-area-bottom,0px))] flex flex-col">
        {bootLoading ? (
          <div className="flex-1 rounded-2xl bg-[var(--block)] flex items-center justify-center gap-2 text-xs text-[var(--text-3)] min-h-[320px]">
            <Loader2 className="w-4 h-4 animate-spin" />
            <span>正在加载知识库工作区...</span>
          </div>
        ) : bootError ? (
          <div className="flex-1 rounded-2xl bg-[var(--block)] p-10 flex flex-col items-center justify-center text-center gap-2 min-h-[320px]">
            <AlertCircle className="w-8 h-8 text-[var(--danger-text)]" />
            <div className="text-sm font-semibold">{bootError}</div>
            <p className="text-xs text-[var(--text-3)]">
              请在工作台应用窗口中打开本插件，或刷新页面重试。
            </p>
          </div>
        ) : activeTab === 'spaces' ? (
          <SpacesManageView
            spaces={spaces}
            onOpenSpace={(sid) => {
              setActiveSpaceId(sid)
              setActiveTab('docs')
            }}
            onCreateSpace={() => {
              setEditingSpace(null)
              setSpaceModalOpen(true)
            }}
            onEditSpace={(sp) => {
              setEditingSpace(sp)
              setSpaceModalOpen(true)
            }}
            onDeleteSpace={handleDeleteSpace}
            onShareSpace={(sp) => {
              setShareSpace(sp)
              setShareDocSlug(undefined)
            }}
          />
        ) : activeTab === 'health' ? (
          <Suspense
            fallback={
              <div className="rounded-2xl bg-[var(--block)] p-12 flex items-center justify-center gap-2 text-xs text-[var(--text-3)]">
                <Loader2 className="w-4 h-4 animate-spin" />
                <span>加载健康分析模块...</span>
              </div>
            }
          >
            <HealthFeedbackView
              spaces={spaces}
              activeSpaceId={activeSpaceId}
              onSelectSpace={setActiveSpaceId}
              onOpenDoc={jumpToDoc}
              onRefreshSpaces={() => void loadSpacesList(activeSpaceId)}
            />
          </Suspense>
        ) : (
          /* Documents Tab: Sidebar Tree + Reader/Editor + Floating TOC */
          <div className="flex-1 min-h-0 flex gap-4 items-stretch">
            {/* Desktop Sidebar */}
            <aside className="hidden md:flex flex-col w-60 xl:w-68 shrink-0 rounded-2xl bg-[var(--block)] border border-[var(--separator)] overflow-hidden max-h-[calc(100vh-5.5rem)] sticky top-4 wiki-no-print">
              <DocTreeSidebar
                spaces={spaces}
                activeSpace={activeSpace}
                docs={docs}
                activeDocId={activeDocId}
                onSelectSpace={setActiveSpaceId}
                onSelectDoc={(id) => setActiveDocId(id)}
                onCreateDoc={(parentId) => {
                  setNewDocParentId(parentId)
                  setTemplateModalOpen(true)
                }}
                onMoveDoc={handleMoveDoc}
                onDeleteDoc={handleDeleteDoc}
                onOpenShare={(sp) => {
                  setShareSpace(sp)
                  setShareDocSlug(undefined)
                }}
              />
            </aside>

            {/* Mobile Tree Drawer */}
            {mobileTreeOpen && (
              <div
                className="fixed inset-0 z-50 bg-[var(--mask)] md:hidden flex wiki-no-print"
                onClick={() => setMobileTreeOpen(false)}
              >
                <div
                  className="w-76 max-w-[86vw] h-full bg-[var(--block)] flex flex-col overflow-hidden"
                  onClick={(e) => e.stopPropagation()}
                >
                  <div
                    className="flex items-center gap-2 px-3 pb-2.5 border-b border-[var(--separator)] shrink-0"
                    style={{ paddingTop: 'var(--capsule-top, 12px)' }}
                  >
                    <button
                      type="button"
                      onClick={() => setMobileTreeOpen(false)}
                      className="w-8 h-8 rounded-full bg-[var(--fill)] flex items-center justify-center text-[var(--text)] shrink-0"
                      aria-label="关闭"
                    >
                      <ArrowLeft className="w-4 h-4" />
                    </button>
                    <span className="text-[15px] font-semibold truncate">
                      空间与目录
                    </span>
                  </div>
                  <div className="flex-1 min-h-0">
                    <DocTreeSidebar
                      spaces={spaces}
                      activeSpace={activeSpace}
                      docs={docs}
                      activeDocId={activeDocId}
                      onSelectSpace={setActiveSpaceId}
                      onSelectDoc={(id) => {
                        setActiveDocId(id)
                        setMobileTreeOpen(false)
                      }}
                      onCreateDoc={(parentId) => {
                        setMobileTreeOpen(false)
                        setNewDocParentId(parentId)
                        setTemplateModalOpen(true)
                      }}
                      onMoveDoc={handleMoveDoc}
                      onDeleteDoc={handleDeleteDoc}
                      onOpenShare={(sp) => {
                        setMobileTreeOpen(false)
                        setShareSpace(sp)
                        setShareDocSlug(undefined)
                      }}
                    />
                  </div>
                </div>
              </div>
            )}

            {/* Center Document Panel */}
            <section className="flex-1 min-w-0 rounded-2xl bg-[var(--block)] border border-[var(--separator)] overflow-hidden flex flex-col wiki-print-article">
              {docLoading ? (
                <div className="flex-1 flex items-center justify-center gap-2 text-xs text-[var(--text-3)] min-h-[360px]">
                  <Loader2 className="w-4 h-4 animate-spin" />
                  <span>加载文档内容...</span>
                </div>
              ) : !activeDoc ? (
                <div className="flex-1 flex flex-col items-center justify-center p-10 text-center gap-3 min-h-[360px]">
                  <div className="w-12 h-12 rounded-2xl bg-[var(--primary-soft)] flex items-center justify-center">
                    <BookOpen className="w-6 h-6 text-[var(--primary-text)]" />
                  </div>
                  <div className="text-sm font-semibold">
                    {spaces.length === 0
                      ? '还没有知识空间'
                      : '选择左侧文档或新建一篇文档'}
                  </div>
                  {activeSpace?.canWrite && (
                    <button
                      type="button"
                      onClick={() => {
                        setNewDocParentId(null)
                        setTemplateModalOpen(true)
                      }}
                      className="h-9 px-4 rounded-xl bg-[var(--brand)] text-white text-xs font-medium inline-flex items-center gap-1.5 wiki-hover-primary"
                    >
                      <FilePlus2 className="w-3.5 h-3.5" />
                      <span>使用模板新建文档</span>
                    </button>
                  )}
                </div>
              ) : editingMode ? (
                <MarkdownEditor
                  key={`${activeDoc.id}-${activeDoc.versionNum}`}
                  doc={activeDoc}
                  spaceDocs={docs}
                  saving={savingDoc}
                  onSave={handleSaveDoc}
                  onCancel={() => setEditingMode(false)}
                />
              ) : (
                /* Reading Mode */
                <div className="p-5 md:p-8 space-y-6">
                  {/* Freshness Review Alert Banner */}
                  {activeDoc.isStale && (
                    <div className="rounded-xl bg-[var(--warning-soft)] border border-[var(--warning)]/30 px-4 py-3 flex flex-wrap items-center justify-between gap-2 wiki-no-print">
                      <div className="flex items-center gap-2 text-xs text-[var(--warning-text)] font-medium">
                        <AlertCircle className="w-4 h-4 shrink-0" />
                        <span>
                          本文档已超过保鲜复核期
                          {activeDoc.reviewDueAt
                            ? `（到期日 ${activeDoc.reviewDueAt.slice(0, 10)}）`
                            : ''}
                          ，建议维护人核对内容有效性。
                        </span>
                      </div>
                      {activeSpace?.canWrite && (
                        <button
                          type="button"
                          onClick={handleConfirmReview}
                          className="h-7 px-3 rounded-lg bg-[var(--block)] text-[var(--warning-text)] text-xs font-semibold hover:opacity-90 whitespace-nowrap shrink-0"
                        >
                          确认内容有效（顺延周期）
                        </button>
                      )}
                    </div>
                  )}

                  {/* Doc Header & Action Bar */}
                  <div className="space-y-3 pb-4 border-b border-[var(--separator)]">
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div className="min-w-0 flex-1 space-y-1.5">
                        <div className="flex flex-wrap items-center gap-2">
                          <h1 className="text-xl md:text-2xl font-bold tracking-tight">
                            {activeDoc.title}
                          </h1>
                          <span
                            className={`inline-flex h-5 items-center text-[11px] leading-none px-2 rounded-full font-medium whitespace-nowrap ${
                              activeDoc.status === 'published'
                                ? 'bg-[var(--primary-soft)] text-[var(--primary-text)]'
                                : activeDoc.status === 'needs_review'
                                  ? 'bg-[var(--warning-soft)] text-[var(--warning-text)]'
                                  : 'bg-[var(--fill)] text-[var(--text-2)]'
                            }`}
                          >
                            {activeDoc.status === 'published'
                              ? '已发布'
                              : activeDoc.status === 'needs_review'
                                ? '待复核'
                                : '草稿（公开站不可见）'}
                          </span>
                          <span className="inline-flex h-5 shrink-0 items-center justify-center text-[11px] leading-none tabular-nums px-2 rounded-full bg-[var(--fill)] text-[var(--text-2)] font-mono whitespace-nowrap">
                            <span>v{activeDoc.versionNum}</span>
                          </span>
                        </div>
                        {activeDoc.summary && (
                          <p className="text-sm text-[var(--text-2)] leading-relaxed">
                            {activeDoc.summary}
                          </p>
                        )}
                      </div>

                      {/* Document Actions */}
                      <div className="flex flex-wrap items-center gap-1.5 shrink-0 wiki-no-print">
                        {activeSpace?.canWrite && (
                          <button
                            type="button"
                            onClick={() => setEditingMode(true)}
                            className="h-9 md:h-8 px-3 rounded-[10px] md:rounded-lg bg-[var(--brand)] text-white text-xs font-medium inline-flex items-center gap-1.5 wiki-hover-primary whitespace-nowrap shrink-0"
                          >
                            <Pencil className="w-3.5 h-3.5" />
                            <span>编辑</span>
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => setDiffOpen(true)}
                          className="h-9 md:h-8 px-2.5 rounded-[10px] md:rounded-lg bg-[var(--fill-button)] text-xs font-medium inline-flex items-center gap-1.5 wiki-hover-fill whitespace-nowrap shrink-0"
                          title="查看历史版本与行级 Diff 回滚"
                        >
                          <History className="w-3.5 h-3.5" />
                          <span>历史 ({versionCount})</span>
                        </button>
                        {activeSpace?.isPublic &&
                          activeDoc.status === 'published' && (
                            <button
                              type="button"
                              onClick={() => {
                                setShareSpace(activeSpace)
                                setShareDocSlug(activeDoc.slug)
                              }}
                              className="h-9 md:h-8 px-2.5 rounded-[10px] md:rounded-lg bg-[var(--primary-soft)] text-[var(--primary-text)] text-xs font-medium inline-flex items-center gap-1.5 hover:bg-[var(--primary-soft-hover)] whitespace-nowrap shrink-0"
                            >
                              <Share2 className="w-3.5 h-3.5" />
                              <span>分享嵌入</span>
                            </button>
                          )}
                        <button
                          type="button"
                          onClick={handleCreateTask}
                          className="h-9 md:h-8 px-2.5 rounded-[10px] md:rounded-lg bg-[var(--fill-button)] text-xs font-medium inline-flex items-center gap-1.5 wiki-hover-fill whitespace-nowrap shrink-0"
                          title="将文档转为跟进任务"
                        >
                          <ClipboardPlus className="w-3.5 h-3.5" />
                          <span className="hidden sm:inline">转任务</span>
                        </button>
                        <button
                          type="button"
                          onClick={handleExportMarkdown}
                          className="h-9 w-9 md:h-8 md:w-8 rounded-[10px] md:rounded-lg bg-[var(--fill-button)] flex items-center justify-center wiki-hover-fill shrink-0"
                          title="导出 Markdown (.md)"
                        >
                          <Download className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => window.print()}
                          className="h-9 w-9 md:h-8 md:w-8 rounded-[10px] md:rounded-lg bg-[var(--fill-button)] flex items-center justify-center wiki-hover-fill shrink-0"
                          title="打印视图"
                        >
                          <Printer className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>

                    {/* Meta Strip */}
                    <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 text-xs text-[var(--text-3)]">
                      <button
                        type="button"
                        onClick={() => openUserCardSafe(activeDoc.ownerUserId)}
                        className="inline-flex items-center gap-1.5 hover:text-[var(--text)] whitespace-nowrap shrink-0"
                      >
                        <UserAvatar
                          userid={activeDoc.ownerUserId}
                          name={
                            avatarMap[activeDoc.ownerUserId]?.nickname ||
                            activeDoc.ownerName
                          }
                          avatar={avatarMap[activeDoc.ownerUserId]?.userimg}
                          size={18}
                        />
                        <span>
                          维护人：
                          {avatarMap[activeDoc.ownerUserId]?.nickname ||
                            activeDoc.ownerName ||
                            '未指定'}
                        </span>
                      </button>
                      <span>
                        更新于 {activeDoc.updatedAt.slice(0, 16).replace('T', ' ')}
                      </span>
                      <span>阅读 {activeDoc.viewCount} 次</span>
                      {activeDoc.reviewDueAt && (
                        <span>
                          下次复核：{activeDoc.reviewDueAt.slice(0, 10)}
                        </span>
                      )}
                      {activeSpace?.isPublic &&
                        activeDoc.status === 'published' && (
                          <span className="inline-flex items-center gap-1 text-[var(--primary-text)]">
                            <Globe className="w-3 h-3" />
                            对外公开可见
                          </span>
                        )}
                    </div>
                  </div>

                  {/* Safe Markdown Content */}
                  <MarkdownView content={activeDoc.contentMd} />

                  {/* Prev / Next Navigation */}
                  {(prevDoc || nextDoc) && (
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-4 border-t border-[var(--separator)] wiki-no-print">
                      {prevDoc ? (
                        <button
                          type="button"
                          onClick={() => setActiveDocId(prevDoc.id)}
                          className="text-left p-3.5 rounded-xl border border-[var(--separator)] hover:border-[var(--brand)] hover:bg-[var(--block-2)] transition-all"
                        >
                          <div className="text-[11px] text-[var(--text-3)] inline-flex items-center gap-1 mb-1">
                            <ArrowLeft className="w-3 h-3" />
                            上一篇
                          </div>
                          <div className="text-sm font-semibold truncate">
                            {prevDoc.title}
                          </div>
                        </button>
                      ) : (
                        <div />
                      )}
                      {nextDoc && (
                        <button
                          type="button"
                          onClick={() => setActiveDocId(nextDoc.id)}
                          className="text-right p-3.5 rounded-xl border border-[var(--separator)] hover:border-[var(--brand)] hover:bg-[var(--block-2)] transition-all"
                        >
                          <div className="text-[11px] text-[var(--text-3)] inline-flex items-center justify-end gap-1 mb-1">
                            下一篇
                            <ArrowRight className="w-3 h-3" />
                          </div>
                          <div className="text-sm font-semibold truncate">
                            {nextDoc.title}
                          </div>
                        </button>
                      )}
                    </div>
                  )}

                  {/* Read Acknowledgement Section */}
                  {(activeDoc.requireAck || acks.length > 0) && (
                    <div className="rounded-xl bg-[var(--block-2)] p-4 border border-[var(--separator)] space-y-3 wiki-no-print">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex items-center gap-2">
                          <CheckCircle2 className="w-4 h-4 text-[var(--primary-text)]" />
                          <span className="text-sm font-semibold">
                            必读已读确认名单（{acks.length} 人已签收）
                          </span>
                        </div>
                        <button
                          type="button"
                          disabled={userAcked}
                          onClick={handleAck}
                          className={`h-9 md:h-8 px-3.5 rounded-[10px] md:rounded-lg text-xs font-medium inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 transition-colors ${
                            userAcked
                              ? 'bg-[var(--primary-soft)] text-[var(--primary-text)]'
                              : 'bg-[var(--brand)] text-white wiki-hover-primary'
                          }`}
                        >
                          <CheckCircle2 className="w-3.5 h-3.5" />
                          <span>
                            {userAcked
                              ? `你已确认阅读 v${activeDoc.versionNum}`
                              : '我已阅读并确认'}
                          </span>
                        </button>
                      </div>

                      {acks.length > 0 && (
                        <div className="flex flex-wrap gap-2">
                          {acks.map((a) => (
                            <button
                              key={a.userId}
                              type="button"
                              onClick={() => openUserCardSafe(a.userId)}
                              className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-[var(--block)] border border-[var(--separator)] text-xs whitespace-nowrap shrink-0 hover:border-[var(--brand)] transition-colors"
                              title={`签收于 ${a.ackedAt.slice(0, 16).replace('T', ' ')} (v${a.ackedVersion})`}
                            >
                              <UserAvatar
                                userid={a.userId}
                                name={
                                  avatarMap[a.userId]?.nickname || a.userName
                                }
                                avatar={
                                  avatarMap[a.userId]?.userimg || a.userAvatar
                                }
                                size={18}
                              />
                              <span>
                                {avatarMap[a.userId]?.nickname || a.userName}
                              </span>
                              <span className="text-[10px] text-[var(--text-3)]">
                                v{a.ackedVersion}
                              </span>
                            </button>
                          ))}
                        </div>
                      )}
                    </div>
                  )}

                  {/* Internal Comments Thread */}
                  <div className="pt-4 border-t border-[var(--separator)] space-y-3 wiki-no-print">
                    <div className="flex items-center gap-1.5 text-sm font-semibold">
                      <MessageSquare className="w-4 h-4 text-[var(--text-2)]" />
                      <span>内部讨论评论（{comments.length}）</span>
                    </div>

                    {comments.length > 0 && (
                      <div className="space-y-2.5">
                        {comments.map((c) => (
                          <div
                            key={c.id}
                            className="p-3.5 rounded-xl bg-[var(--block-2)] space-y-1.5"
                          >
                            <div className="flex items-center justify-between gap-2">
                              <button
                                type="button"
                                onClick={() => openUserCardSafe(c.userId)}
                                className="inline-flex items-center gap-1.5 text-xs font-semibold whitespace-nowrap shrink-0"
                              >
                                <UserAvatar
                                  userid={c.userId}
                                  name={
                                    avatarMap[c.userId]?.nickname || c.userName
                                  }
                                  avatar={
                                    avatarMap[c.userId]?.userimg || c.userAvatar
                                  }
                                  size={20}
                                />
                                <span>
                                  {avatarMap[c.userId]?.nickname || c.userName}
                                </span>
                              </button>
                              <div className="flex items-center gap-2 text-[11px] text-[var(--text-3)]">
                                <span>
                                  {c.createdAt.slice(0, 16).replace('T', ' ')}
                                </span>
                                {(me?.isAdmin || me?.userid === c.userId) && (
                                  <button
                                    type="button"
                                    onClick={() => handleDeleteComment(c.id)}
                                    className="text-[var(--text-3)] hover:text-[var(--danger-text)]"
                                    title="删除评论"
                                  >
                                    <Trash2 className="w-3.5 h-3.5" />
                                  </button>
                                )}
                              </div>
                            </div>
                            <p className="text-xs text-[var(--text)] leading-relaxed whitespace-pre-wrap pl-6">
                              {c.content}
                            </p>
                          </div>
                        ))}
                      </div>
                    )}

                    <form
                      onSubmit={handlePostComment}
                      className="flex items-center gap-2"
                    >
                      <input
                        value={commentInput}
                        onChange={(e) => setCommentInput(e.target.value)}
                        placeholder="写下补充意见或协作讨论（仅内部可见，不会出现在对外帮助中心）..."
                        className="wiki-input flex-1 min-w-0 pointer-fine:text-xs"
                      />
                      <button
                        type="submit"
                        disabled={postingComment || !commentInput.trim()}
                        className="h-10 md:h-8 px-3.5 rounded-[10px] md:rounded-lg bg-[var(--brand)] text-white text-xs font-medium inline-flex items-center gap-1.5 wiki-hover-primary disabled:opacity-50 whitespace-nowrap shrink-0"
                      >
                        <Send className="w-3.5 h-3.5" />
                        <span>发送</span>
                      </button>
                    </form>
                  </div>
                </div>
              )}
            </section>

            {/* Right Floating TOC Outline (Desktop lg+，兼容 1440×900 DooTask 宿主 1185px iframe 视口) */}
            {!editingMode && toc.length > 0 && (
              <aside className="hidden lg:block w-48 xl:w-52 shrink-0 sticky top-4 rounded-2xl bg-[var(--block)] p-3.5 border border-[var(--separator)] max-h-[calc(100vh-5.5rem)] overflow-y-auto wiki-no-print">
                <div className="flex items-center gap-1.5 text-xs font-semibold text-[var(--text-2)] mb-2">
                  <ListTree className="w-3.5 h-3.5" />
                  <span>目录大纲</span>
                </div>
                <nav className="space-y-1">
                  {toc.map((item) => (
                    <a
                      key={item.id}
                      href={`#${item.id}`}
                      onClick={(e) => {
                        e.preventDefault()
                        document
                          .getElementById(item.id)
                          ?.scrollIntoView({ behavior: 'smooth', block: 'start' })
                      }}
                      style={{ paddingLeft: `${(item.level - 1) * 10}px` }}
                      className="block text-xs text-[var(--text-2)] hover:text-[var(--primary-text)] py-1 truncate transition-colors"
                    >
                      {item.text}
                    </a>
                  ))}
                </nav>
              </aside>
            )}
          </div>
        )}
      </main>

      {/* Modals & Lazy Drawers */}
      <TemplatePickerModal
        open={templateModalOpen}
        parentTitle={
          newDocParentId
            ? docs.find((d) => d.id === newDocParentId)?.title
            : undefined
        }
        creating={creatingDoc}
        onClose={() => setTemplateModalOpen(false)}
        onSelect={handleCreateDocFromTemplate}
      />

      <SpaceEditorModal
        open={spaceModalOpen}
        editingSpace={editingSpace}
        onClose={() => setSpaceModalOpen(false)}
        onSaved={(sp, isNew) => {
          void loadSpacesList(isNew ? sp.id : activeSpaceId)
          if (isNew) {
            setActiveSpaceId(sp.id)
            setActiveTab('docs')
          }
        }}
      />

      <GlobalSearchModal
        open={searchOpen}
        spaces={spaces}
        onClose={() => setSearchOpen(false)}
        onOpenDoc={jumpToDoc}
      />

      <Suspense fallback={null}>
        <DiffVersionDrawer
          open={diffOpen}
          doc={activeDoc}
          canWrite={Boolean(activeSpace?.canWrite)}
          onClose={() => setDiffOpen(false)}
          onRolledBack={(restored) => {
            setActiveDoc(restored)
            void refreshDocDetail(restored.id)
            void fetchSpaceDocs(restored.spaceId).then((r) => setDocs(r.docs))
          }}
        />
      </Suspense>

      <Suspense fallback={null}>
        <ShareEmbedModal
          open={Boolean(shareSpace)}
          space={shareSpace}
          docSlug={shareDocSlug}
          onClose={() => setShareSpace(null)}
        />
      </Suspense>
    </div>
  )
}

export function App() {
  const publicRoute = useMemo(
    () =>
      typeof window !== 'undefined'
        ? parsePublicRoute(window.location.pathname)
        : null,
    [],
  )

  if (publicRoute) {
    return (
      <Suspense fallback={null}>
        <PublicHelpCenter
          spaceSlug={publicRoute.spaceSlug}
          initialDocSlug={publicRoute.docSlug}
        />
      </Suspense>
    )
  }

  return <InternalWikiApp />
}
