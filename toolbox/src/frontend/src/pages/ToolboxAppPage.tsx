import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { DropdownMenu } from 'radix-ui'
import {
  ArrowLeft,
  Bookmark,
  Clock,
  Flame,
  MoreHorizontal,
  Pin,
  PinOff,
  Save,
  Search,
  Share2,
  Star,
  Timer,
  Wand2,
  Workflow,
} from 'lucide-react'
import { overlayCollisionPadding } from '@/lib/host-layout'
import { BrandIcon } from '@/components/BrandIcon'
import { CommandSearchModal } from '@/components/CommandSearchModal'
import { PipelineWorkbench } from '@/components/PipelineWorkbench'
import { PresetsDrawer } from '@/components/PresetsDrawer'
import { SmartClipboardModal } from '@/components/SmartClipboardModal'
import { SnippetsDrawer } from '@/components/SnippetsDrawer'
import { ToolRenderer } from '@/tools/ToolRenderer'
import {
  fetchMe,
  fetchPopularTools,
  listPresets,
  listSnippets,
  recordRecentTool,
  recordToolUsage,
  updatePreferences,
} from '@/lib/api'
import { useBackLayer } from '@/lib/back-intercept'
import type { ClipboardMatch } from '@/lib/clipboard-detect'
import { showToast, useHost } from '@/lib/dootask'
import { useI18n } from '@/lib/i18n'
import { formatClock, useTimer } from '@/lib/timer-store'
import {
  TOOL_CATEGORIES,
  TOOLS,
  TOOLS_BY_ID,
  type ToolDefinition,
} from '@/lib/tools-registry'
import { useMediaQuery } from '@/lib/use-animated-presence'
import type {
  AuthUser,
  PresetRecord,
  SnippetSummary,
  ToolCategoryId,
  ToolId,
  ToolRuntimeContext,
  ToolUsageStat,
  UserPreferences,
} from '@/lib/types'

const LOCAL_PREF_KEY = 'toolbox_local_prefs_v1'

function loadLocalPrefs(): UserPreferences {
  try {
    const raw = localStorage.getItem(LOCAL_PREF_KEY)
    if (raw) {
      const p = JSON.parse(raw) as Partial<UserPreferences>
      return {
        favorites: Array.isArray(p.favorites) ? p.favorites : [],
        pinned: Array.isArray(p.pinned) ? p.pinned : [],
        recent: Array.isArray(p.recent) ? p.recent : [],
        updatedAt: Number(p.updatedAt) || 0,
      }
    }
  } catch {
    // ignore
  }
  return { favorites: [], pinned: [], recent: [], updatedAt: 0 }
}

function saveLocalPrefs(prefs: UserPreferences): void {
  try {
    localStorage.setItem(LOCAL_PREF_KEY, JSON.stringify(prefs))
  } catch {
    // ignore
  }
}

type CategoryFilter = 'all' | 'favorites' | ToolCategoryId

export function ToolboxAppPage() {
  const { locale, t } = useI18n()
  const { status: hostStatus } = useHost()
  const timer = useTimer()
  const isDesktop = useMediaQuery('(min-width: 768px)')

  const [currentUser, setCurrentUser] = useState<AuthUser | null>(null)
  const [backendReady, setBackendReady] = useState(false)
  const [prefs, setPrefs] = useState<UserPreferences>(() => loadLocalPrefs())
  const [presets, setPresets] = useState<Array<PresetRecord>>([])
  const [snippets, setSnippets] = useState<Array<SnippetSummary>>([])
  const [popularStats, setPopularStats] = useState<Array<ToolUsageStat>>([])

  const [activeCategory, setActiveCategory] = useState<CategoryFilter>('all')
  const [activeToolId, setActiveToolId] = useState<ToolId | null>(null)
  const [pipelineOpen, setPipelineOpen] = useState(false)
  const [searchOpen, setSearchOpen] = useState(false)
  const [smartClipOpen, setSmartClipOpen] = useState(false)
  const [presetsOpen, setPresetsOpen] = useState(false)
  const [snippetsOpen, setSnippetsOpen] = useState(false)
  const [presetDraft, setPresetDraft] = useState<{
    toolId: string
    payload: Record<string, unknown>
  } | null>(null)
  const [snippetDraft, setSnippetDraft] = useState<{
    title: string
    content: string
    language: string
    toolId?: string
  } | null>(null)
  const [appliedPreset, setAppliedPreset] = useState<{
    seq: number
    payload: Record<string, unknown>
  } | null>(null)
  const [appliedPipelinePreset, setAppliedPipelinePreset] = useState<{
    seq: number
    payload: Record<string, unknown>
  } | null>(null)

  const presetExtractorRef = useRef<(() => Record<string, unknown>) | null>(null)
  const snippetExtractorRef = useRef<
    (() => { title: string; content: string; language: string }) | null
  >(null)

  const inSubView = activeToolId !== null || pipelineOpen

  useBackLayer(
    inSubView,
    () => {
      setActiveToolId(null)
      setPipelineOpen(false)
    },
    { escape: false },
  )

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== '/' || e.metaKey || e.ctrlKey || e.altKey || e.defaultPrevented) {
        return
      }
      const el = document.activeElement as HTMLElement | null
      if (el) {
        const tag = el.tagName
        if (
          tag === 'INPUT' ||
          tag === 'TEXTAREA' ||
          tag === 'SELECT' ||
          el.isContentEditable ||
          el.closest('[contenteditable="true"]')
        ) {
          return
        }
      }
      if (document.querySelector('[role="dialog"][data-state="open"]')) {
        return
      }
      e.preventDefault()
      setSearchOpen(true)
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [])

  const refreshPresets = useCallback(async () => {
    try {
      const { items } = await listPresets()
      setPresets(items)
    } catch {
      // standalone
    }
  }, [])

  const refreshSnippets = useCallback(async () => {
    try {
      const { items } = await listSnippets()
      setSnippets(items)
    } catch {
      // standalone
    }
  }, [])

  const refreshPopular = useCallback(async () => {
    try {
      const { items } = await fetchPopularTools(8)
      setPopularStats(items)
    } catch {
      // standalone
    }
  }, [])

  useEffect(() => {
    if (hostStatus === 'loading') return
    let cancelled = false
    async function loadAll() {
      try {
        const me = await fetchMe()
        if (cancelled) return
        setCurrentUser(me.user)
        setPrefs(me.preferences)
        saveLocalPrefs(me.preferences)
        setBackendReady(true)
        const [pr, sn, pop] = await Promise.all([
          listPresets().catch(() => ({ items: [] })),
          listSnippets().catch(() => ({ items: [] })),
          fetchPopularTools(8).catch(() => ({ items: [] })),
        ])
        if (!cancelled) {
          setPresets(pr.items)
          setSnippets(sn.items)
          setPopularStats(pop.items)
        }
      } catch {
        if (!cancelled) setBackendReady(false)
      }
    }
    void loadAll()
    return () => {
      cancelled = true
    }
  }, [hostStatus])

  const persistPrefs = useCallback(
    async (next: UserPreferences) => {
      setPrefs(next)
      saveLocalPrefs(next)
      if (!backendReady) return
      try {
        const { preferences } = await updatePreferences({
          favorites: next.favorites,
          pinned: next.pinned,
          recent: next.recent,
        })
        setPrefs(preferences)
        saveLocalPrefs(preferences)
      } catch {
        // ignore
      }
    },
    [backendReady],
  )

  const handleOpenTool = useCallback(
    (toolId: ToolId, prefillPayload?: Record<string, unknown>) => {
      setPipelineOpen(false)
      setActiveToolId(toolId)
      setAppliedPreset(
        prefillPayload ? { seq: Date.now(), payload: prefillPayload } : null,
      )
      setPrefs((prev) => {
        const nextRecent = [toolId, ...prev.recent.filter((id) => id !== toolId)].slice(0, 12)
        const next = { ...prev, recent: nextRecent }
        saveLocalPrefs(next)
        return next
      })
      if (backendReady) {
        void recordRecentTool(toolId)
          .then(({ preferences }) => {
            setPrefs(preferences)
            saveLocalPrefs(preferences)
          })
          .catch(() => {})
        void recordToolUsage(toolId)
          .then(() => refreshPopular())
          .catch(() => {})
      }
    },
    [backendReady, refreshPopular],
  )

  const handleOpenPipeline = useCallback(() => {
    setActiveToolId(null)
    setPipelineOpen(true)
    if (backendReady) {
      void recordToolUsage('pipeline-workbench')
        .then(() => refreshPopular())
        .catch(() => {})
    }
  }, [backendReady, refreshPopular])

  const handleSmartClipboardJump = useCallback(
    (match: ClipboardMatch) => {
      handleOpenTool(match.toolId, match.payload)
      void showToast(
        'success',
        `${t('已识别并预填', 'Detected & prefilled')}: ${locale === 'zh' ? match.badgeZh : match.badgeEn}`,
      )
    },
    [handleOpenTool, locale, t],
  )

  const toggleFavorite = (toolId: ToolId) => {
    const exists = prefs.favorites.includes(toolId)
    const favorites = exists
      ? prefs.favorites.filter((id) => id !== toolId)
      : [toolId, ...prefs.favorites]
    void persistPrefs({ ...prefs, favorites })
    void showToast(
      'success',
      exists
        ? t('已取消收藏', 'Removed from favorites')
        : t('已加入收藏', 'Added to favorites'),
    )
  }

  const togglePin = (toolId: ToolId) => {
    const exists = prefs.pinned.includes(toolId)
    const pinned = exists
      ? prefs.pinned.filter((id) => id !== toolId)
      : [toolId, ...prefs.pinned]
    void persistPrefs({ ...prefs, pinned })
    void showToast(
      'success',
      exists ? t('已取消置顶', 'Unpinned tool') : t('已置顶到首页顶部', 'Pinned to top'),
    )
  }

  const handleApplyPreset = useCallback(
    (preset: PresetRecord) => {
      if (preset.toolId === 'pipeline-workbench') {
        setActiveToolId(null)
        setPipelineOpen(true)
        setAppliedPipelinePreset({ seq: Date.now(), payload: preset.payload })
        void showToast('success', `${t('已载入管道配方', 'Applied pipeline recipe')}: ${preset.name}`)
        return
      }
      const targetId = preset.toolId as ToolId
      if (!TOOLS_BY_ID[targetId]) return
      setPipelineOpen(false)
      setActiveToolId(targetId)
      setAppliedPreset({ seq: Date.now(), payload: preset.payload })
      void showToast('success', `${t('已载入预设', 'Applied preset')}: ${preset.name}`)
    },
    [t],
  )

  const toolCtx = useMemo<ToolRuntimeContext>(
    () => ({
      appliedPreset,
      registerPresetExtractor: (fn) => {
        presetExtractorRef.current = fn
      },
      registerSnippetExtractor: (fn) => {
        snippetExtractorRef.current = fn
      },
      openSavePreset: (payload) => {
        if (!activeToolId) return
        setPresetDraft({ toolId: activeToolId, payload })
        setPresetsOpen(true)
      },
      openCreateSnippet: (draft) => {
        setSnippetDraft({ ...draft, toolId: activeToolId ?? '' })
        setSnippetsOpen(true)
      },
    }),
    [appliedPreset, activeToolId],
  )

  const favSet = useMemo(() => new Set(prefs.favorites), [prefs.favorites])
  const pinSet = useMemo(() => new Set(prefs.pinned), [prefs.pinned])

  const visibleTools = useMemo(() => {
    const list = TOOLS.filter((tool) => {
      if (activeCategory === 'all') return true
      if (activeCategory === 'favorites') return favSet.has(tool.id)
      return tool.category === activeCategory
    })
    return [...list].sort((a, b) => {
      const pa = prefs.pinned.indexOf(a.id)
      const pb = prefs.pinned.indexOf(b.id)
      if (pa !== -1 && pb !== -1) return pa - pb
      if (pa !== -1) return -1
      if (pb !== -1) return 1
      return 0
    })
  }, [activeCategory, favSet, prefs.pinned])

  const recentTools = useMemo(
    () =>
      prefs.recent
        .map((id) => TOOLS_BY_ID[id as ToolId])
        .filter((item): item is ToolDefinition => Boolean(item))
        .slice(0, 6),
    [prefs.recent],
  )

  const popularItems = useMemo(
    () =>
      popularStats
        .map((st) => ({
          stat: st,
          tool: TOOLS_BY_ID[st.toolId as ToolId] ?? null,
        }))
        .filter((entry) => entry.tool !== null || entry.stat.toolId === 'pipeline-workbench')
        .slice(0, 6),
    [popularStats],
  )

  const activeTool = activeToolId ? TOOLS_BY_ID[activeToolId] : null
  const activePresetScopeId = pipelineOpen
    ? 'pipeline-workbench'
    : activeToolId

  const activeToolPresetsCount = useMemo(
    () =>
      activePresetScopeId
        ? presets.filter((p) => p.toolId === activePresetScopeId).length
        : presets.length,
    [presets, activePresetScopeId],
  )

  const categoryTabs: Array<{ id: CategoryFilter; label: string; count?: number }> = [
    { id: 'all', label: t('全部工具', 'All'), count: TOOLS.length },
    { id: 'favorites', label: t('收藏', 'Favorites'), count: prefs.favorites.length },
    ...TOOL_CATEGORIES.map((c) => ({
      id: c.id as CategoryFilter,
      label: locale === 'zh' ? c.nameZh : c.nameEn,
    })),
  ]

  return (
    <div className="flex h-full min-h-0 flex-col bg-transparent text-[var(--text)]">
      {/* 透明无底边顶栏，严格对齐胶囊中线；窄屏保障标题完整不截断 */}
      <header className="tb-header flex shrink-0 items-center justify-between gap-2">
        {activeTool ? (
          <div className="flex min-w-0 flex-1 items-center gap-2">
            <button
              type="button"
              onClick={() => setActiveToolId(null)}
              className="inline-flex h-[var(--capsule-height,30px)] shrink-0 items-center justify-center gap-1 whitespace-nowrap rounded-lg bg-[var(--fill)] px-2 md:px-2.5 text-xs font-medium text-[var(--text)] tb-hover-fill transition-colors"
              aria-label={t('返回', 'Back')}
            >
              <ArrowLeft className="h-3.5 w-3.5 shrink-0" />
              <span className="hidden sm:inline">{t('返回', 'Back')}</span>
            </button>
            <span
              className="hidden h-7 w-7 shrink-0 items-center justify-center rounded-lg sm:inline-flex"
              style={{
                backgroundColor: activeTool.accentBg,
                color: activeTool.accentText,
              }}
            >
              <activeTool.icon className="h-4 w-4" />
            </span>
            <h1 className="min-w-0 truncate text-[15px] font-semibold text-[var(--text)]">
              {locale === 'zh' ? activeTool.nameZh : activeTool.nameEn}
            </h1>
          </div>
        ) : pipelineOpen ? (
          <div className="flex min-w-0 flex-1 items-center gap-2">
            <button
              type="button"
              onClick={() => setPipelineOpen(false)}
              className="inline-flex h-[var(--capsule-height,30px)] shrink-0 items-center justify-center gap-1 whitespace-nowrap rounded-lg bg-[var(--fill)] px-2 md:px-2.5 text-xs font-medium text-[var(--text)] tb-hover-fill transition-colors"
              aria-label={t('返回', 'Back')}
            >
              <ArrowLeft className="h-3.5 w-3.5 shrink-0" />
              <span className="hidden sm:inline">{t('返回', 'Back')}</span>
            </button>
            <span className="hidden h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-[var(--primary-soft)] text-[var(--primary-text)] sm:inline-flex">
              <Workflow className="h-4 w-4" />
            </span>
            <h1 className="min-w-0 truncate text-[15px] font-semibold text-[var(--text)]">
              {t('链式管道工作台', 'Pipeline Workbench')}
            </h1>
          </div>
        ) : (
          <div className="flex shrink-0 items-center gap-2.5">
            <BrandIcon size={28} />
            <h1 className="whitespace-nowrap text-[15px] font-semibold text-[var(--text)]">
              {t('实用工具箱', 'Toolbox')}
            </h1>
          </div>
        )}

        <div className="flex shrink-0 items-center gap-1.5">
          {/* 后台运行中的番茄钟 / 会议倒计时悬浮徽标 */}
          {timer.running && activeToolId !== 'pomodoro-timer' && (
            <button
              type="button"
              onClick={() => handleOpenTool('pomodoro-timer')}
              className="inline-flex h-[var(--capsule-height,30px)] shrink-0 items-center gap-1 whitespace-nowrap rounded-lg bg-[var(--primary-soft)] px-2 font-mono text-xs font-semibold tabular-nums text-[var(--primary-text)] transition-opacity hover:opacity-90"
              title={t('点击返回倒计时控制台', 'Open Timer')}
            >
              <Timer className="h-3.5 w-3.5 shrink-0" />
              <span>{formatClock(timer.remainingSec)}</span>
            </button>
          )}

          {activeTool ? (
            isDesktop ? (
              <>
                <button
                  type="button"
                  onClick={() => toggleFavorite(activeTool.id)}
                  className="inline-flex h-[var(--capsule-height,30px)] w-[var(--capsule-height,30px)] shrink-0 items-center justify-center rounded-lg bg-[var(--fill)] text-[var(--text-2)] tb-hover-fill hover:text-[var(--text)]"
                  title={t('收藏工具', 'Favorite')}
                >
                  <Star
                    className={`h-3.5 w-3.5 ${
                      favSet.has(activeTool.id)
                        ? 'fill-amber-400 text-amber-400'
                        : ''
                    }`}
                  />
                </button>
                <button
                  type="button"
                  onClick={() => togglePin(activeTool.id)}
                  className="inline-flex h-[var(--capsule-height,30px)] w-[var(--capsule-height,30px)] shrink-0 items-center justify-center rounded-lg bg-[var(--fill)] text-[var(--text-2)] tb-hover-fill hover:text-[var(--text)]"
                  title={pinSet.has(activeTool.id) ? t('取消置顶', 'Unpin') : t('置顶工具', 'Pin')}
                >
                  {pinSet.has(activeTool.id) ? (
                    <PinOff className="h-3.5 w-3.5 text-[var(--primary-text)]" />
                  ) : (
                    <Pin className="h-3.5 w-3.5" />
                  )}
                </button>
                {activeTool.supportsPreset && (
                  <button
                    type="button"
                    onClick={() => {
                      const payload = presetExtractorRef.current?.() ?? {}
                      setPresetDraft({ toolId: activeTool.id, payload })
                      setPresetsOpen(true)
                    }}
                    className="inline-flex h-[var(--capsule-height,30px)] shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg bg-[var(--fill)] px-2.5 text-xs font-medium text-[var(--text)] tb-hover-fill"
                  >
                    <Save className="h-3.5 w-3.5 shrink-0" />
                    <span>{t('存为预设', 'Save Preset')}</span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => {
                    setPresetDraft(null)
                    setPresetsOpen(true)
                  }}
                  className="inline-flex h-[var(--capsule-height,30px)] shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg bg-[var(--fill)] px-2.5 text-xs font-medium text-[var(--text)] tb-hover-fill"
                >
                  <Bookmark className="h-3.5 w-3.5 shrink-0" />
                  <span>{t('预设', 'Presets')}</span>
                  {activeToolPresetsCount > 0 && (
                    <span className="inline-flex h-[18px] min-w-[18px] shrink-0 items-center justify-center rounded-full bg-[var(--primary-soft)] px-1 text-[11px] font-semibold leading-none tabular-nums text-[var(--primary-text)]">
                      <span>{activeToolPresetsCount}</span>
                    </span>
                  )}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    const extracted = snippetExtractorRef.current?.()
                    setSnippetDraft(
                      extracted
                        ? { ...extracted, toolId: activeTool.id }
                        : null,
                    )
                    setSnippetsOpen(true)
                  }}
                  className="inline-flex h-[var(--capsule-height,30px)] shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg bg-[var(--brand)] px-2.5 text-xs font-medium text-white tb-hover-primary"
                >
                  <Share2 className="h-3.5 w-3.5 shrink-0" />
                  <span>{t('片段', 'Snippets')}</span>
                </button>
              </>
            ) : (
              <DropdownMenu.Root>
                <DropdownMenu.Trigger asChild>
                  <button
                    type="button"
                    className="inline-flex h-[var(--capsule-height,30px)] w-[var(--capsule-height,30px)] shrink-0 items-center justify-center rounded-lg bg-[var(--fill)] text-[var(--text)] tb-hover-fill"
                    aria-label={t('更多操作', 'More actions')}
                  >
                    <MoreHorizontal className="h-4 w-4" />
                  </button>
                </DropdownMenu.Trigger>
                <DropdownMenu.Portal>
                  <DropdownMenu.Content
                    align="end"
                    sideOffset={6}
                    collisionPadding={overlayCollisionPadding()}
                    className="z-[90] min-w-48 max-w-60 rounded-xl bg-[var(--overlay)] p-1.5 text-[var(--text)] animate-in fade-in-0 zoom-in-95 duration-150"
                    style={{ boxShadow: 'var(--overlay-shadow)' }}
                  >
                    <DropdownMenu.Item
                      onSelect={() => toggleFavorite(activeTool.id)}
                      className="flex cursor-pointer items-center gap-2.5 rounded-lg px-2.5 py-2 pointer-coarse:py-2.5 text-xs outline-none data-[highlighted]:bg-[var(--fill-hover)]"
                    >
                      <Star
                        className={`h-4 w-4 shrink-0 ${
                          favSet.has(activeTool.id)
                            ? 'fill-amber-400 text-amber-400'
                            : 'text-[var(--text-2)]'
                        }`}
                      />
                      <span className="flex-1">
                        {favSet.has(activeTool.id)
                          ? t('取消收藏', 'Unfavorite')
                          : t('收藏此工具', 'Favorite')}
                      </span>
                    </DropdownMenu.Item>
                    <DropdownMenu.Item
                      onSelect={() => togglePin(activeTool.id)}
                      className="flex cursor-pointer items-center gap-2.5 rounded-lg px-2.5 py-2 pointer-coarse:py-2.5 text-xs outline-none data-[highlighted]:bg-[var(--fill-hover)]"
                    >
                      {pinSet.has(activeTool.id) ? (
                        <PinOff className="h-4 w-4 shrink-0 text-[var(--primary-text)]" />
                      ) : (
                        <Pin className="h-4 w-4 shrink-0 text-[var(--text-2)]" />
                      )}
                      <span className="flex-1">
                        {pinSet.has(activeTool.id)
                          ? t('取消置顶', 'Unpin')
                          : t('置顶到首页', 'Pin to Home')}
                      </span>
                    </DropdownMenu.Item>
                    <DropdownMenu.Separator className="mx-2 my-1 h-px bg-[var(--separator)]" />
                    {activeTool.supportsPreset && (
                      <DropdownMenu.Item
                        onSelect={() => {
                          const payload = presetExtractorRef.current?.() ?? {}
                          setPresetDraft({ toolId: activeTool.id, payload })
                          setPresetsOpen(true)
                        }}
                        className="flex cursor-pointer items-center gap-2.5 rounded-lg px-2.5 py-2 pointer-coarse:py-2.5 text-xs outline-none data-[highlighted]:bg-[var(--fill-hover)]"
                      >
                        <Save className="h-4 w-4 shrink-0 text-[var(--text-2)]" />
                        <span className="flex-1">{t('存为预设', 'Save Preset')}</span>
                      </DropdownMenu.Item>
                    )}
                    <DropdownMenu.Item
                      onSelect={() => {
                        setPresetDraft(null)
                        setPresetsOpen(true)
                      }}
                      className="flex cursor-pointer items-center gap-2.5 rounded-lg px-2.5 py-2 pointer-coarse:py-2.5 text-xs outline-none data-[highlighted]:bg-[var(--fill-hover)]"
                    >
                      <Bookmark className="h-4 w-4 shrink-0 text-[var(--text-2)]" />
                      <span className="flex-1">{t('自定义预设', 'Presets')}</span>
                      {activeToolPresetsCount > 0 && (
                        <span className="inline-flex h-[18px] min-w-[18px] shrink-0 items-center justify-center rounded-full bg-[var(--primary-soft)] px-1 text-[11px] font-semibold leading-none tabular-nums text-[var(--primary-text)]">
                          <span>{activeToolPresetsCount}</span>
                        </span>
                      )}
                    </DropdownMenu.Item>
                    <DropdownMenu.Item
                      onSelect={() => {
                        const extracted = snippetExtractorRef.current?.()
                        setSnippetDraft(
                          extracted
                            ? { ...extracted, toolId: activeTool.id }
                            : null,
                        )
                        setSnippetsOpen(true)
                      }}
                      className="flex cursor-pointer items-center gap-2.5 rounded-lg px-2.5 py-2 pointer-coarse:py-2.5 text-xs outline-none data-[highlighted]:bg-[var(--fill-hover)]"
                    >
                      <Share2 className="h-4 w-4 shrink-0 text-[var(--primary-text)]" />
                      <span className="flex-1">{t('分享片段', 'Snippets')}</span>
                    </DropdownMenu.Item>
                  </DropdownMenu.Content>
                </DropdownMenu.Portal>
              </DropdownMenu.Root>
            )
          ) : pipelineOpen ? (
            isDesktop ? (
              <>
                <button
                  type="button"
                  onClick={() => {
                    setPresetDraft(null)
                    setPresetsOpen(true)
                  }}
                  className="inline-flex h-[var(--capsule-height,30px)] shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg bg-[var(--fill)] px-2.5 text-xs font-medium text-[var(--text)] tb-hover-fill"
                >
                  <Bookmark className="h-3.5 w-3.5 shrink-0" />
                  <span>{t('配方预设', 'Recipes')}</span>
                  {activeToolPresetsCount > 0 && (
                    <span className="inline-flex h-[18px] min-w-[18px] shrink-0 items-center justify-center rounded-full bg-[var(--primary-soft)] px-1 text-[11px] font-semibold leading-none tabular-nums text-[var(--primary-text)]">
                      <span>{activeToolPresetsCount}</span>
                    </span>
                  )}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setSnippetDraft(null)
                    setSnippetsOpen(true)
                  }}
                  className="inline-flex h-[var(--capsule-height,30px)] shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg bg-[var(--brand)] px-2.5 text-xs font-medium text-white tb-hover-primary"
                >
                  <Share2 className="h-3.5 w-3.5 shrink-0" />
                  <span>{t('片段', 'Snippets')}</span>
                </button>
              </>
            ) : (
              <DropdownMenu.Root>
                <DropdownMenu.Trigger asChild>
                  <button
                    type="button"
                    className="inline-flex h-[var(--capsule-height,30px)] w-[var(--capsule-height,30px)] shrink-0 items-center justify-center rounded-lg bg-[var(--fill)] text-[var(--text)] tb-hover-fill"
                    aria-label={t('更多操作', 'More actions')}
                  >
                    <MoreHorizontal className="h-4 w-4" />
                  </button>
                </DropdownMenu.Trigger>
                <DropdownMenu.Portal>
                  <DropdownMenu.Content
                    align="end"
                    sideOffset={6}
                    collisionPadding={overlayCollisionPadding()}
                    className="z-[90] min-w-48 max-w-60 rounded-xl bg-[var(--overlay)] p-1.5 text-[var(--text)] animate-in fade-in-0 zoom-in-95 duration-150"
                    style={{ boxShadow: 'var(--overlay-shadow)' }}
                  >
                    <DropdownMenu.Item
                      onSelect={() => {
                        setPresetDraft(null)
                        setPresetsOpen(true)
                      }}
                      className="flex cursor-pointer items-center gap-2.5 rounded-lg px-2.5 py-2 pointer-coarse:py-2.5 text-xs outline-none data-[highlighted]:bg-[var(--fill-hover)]"
                    >
                      <Bookmark className="h-4 w-4 shrink-0 text-[var(--text-2)]" />
                      <span className="flex-1">{t('配方预设', 'Recipes')}</span>
                      {activeToolPresetsCount > 0 && (
                        <span className="inline-flex h-[18px] min-w-[18px] shrink-0 items-center justify-center rounded-full bg-[var(--primary-soft)] px-1 text-[11px] font-semibold leading-none tabular-nums text-[var(--primary-text)]">
                          <span>{activeToolPresetsCount}</span>
                        </span>
                      )}
                    </DropdownMenu.Item>
                    <DropdownMenu.Item
                      onSelect={() => {
                        setSnippetDraft(null)
                        setSnippetsOpen(true)
                      }}
                      className="flex cursor-pointer items-center gap-2.5 rounded-lg px-2.5 py-2 pointer-coarse:py-2.5 text-xs outline-none data-[highlighted]:bg-[var(--fill-hover)]"
                    >
                      <Share2 className="h-4 w-4 shrink-0 text-[var(--primary-text)]" />
                      <span className="flex-1">{t('团队片段', 'Snippets')}</span>
                    </DropdownMenu.Item>
                  </DropdownMenu.Content>
                </DropdownMenu.Portal>
              </DropdownMenu.Root>
            )
          ) : isDesktop ? (
            <>
              <button
                type="button"
                onClick={() => setSmartClipOpen(true)}
                className="inline-flex h-[var(--capsule-height,30px)] shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg bg-[var(--primary-soft)] px-2.5 text-xs font-medium text-[var(--primary-text)] transition-opacity hover:opacity-90"
                title={t('剪贴板智能识别直达', 'Smart Clipboard Detector')}
              >
                <Wand2 className="h-3.5 w-3.5 shrink-0" />
                <span className="hidden lg:inline">{t('智能识别', 'Smart Paste')}</span>
              </button>
              <button
                type="button"
                onClick={handleOpenPipeline}
                className="inline-flex h-[var(--capsule-height,30px)] shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg bg-[var(--fill)] px-2.5 text-xs font-medium text-[var(--text)] tb-hover-fill"
                title={t('链式管道工作台', 'Pipeline Workbench')}
              >
                <Workflow className="h-3.5 w-3.5 shrink-0" />
                <span>{t('管道', 'Pipeline')}</span>
              </button>
              <button
                type="button"
                onClick={() => setSearchOpen(true)}
                className="inline-flex h-[var(--capsule-height,30px)] shrink-0 items-center gap-2 whitespace-nowrap rounded-lg bg-[var(--fill)] px-2.5 text-xs text-[var(--text-2)] tb-hover-fill hover:text-[var(--text)]"
                title={t('快捷搜索 (按 / 键)', 'Quick Search (Press /)')}
              >
                <Search className="h-3.5 w-3.5 shrink-0" />
                <span>{t('搜索...', 'Search...')}</span>
                <kbd className="hidden rounded bg-[var(--block)] px-1.5 py-0.5 font-mono text-[10px] font-medium text-[var(--text-3)] lg:inline-block">
                  /
                </kbd>
              </button>
              <button
                type="button"
                onClick={() => {
                  setPresetDraft(null)
                  setPresetsOpen(true)
                }}
                className="inline-flex h-[var(--capsule-height,30px)] shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg bg-[var(--fill)] px-2.5 text-xs font-medium text-[var(--text)] tb-hover-fill"
              >
                <Bookmark className="h-3.5 w-3.5 shrink-0" />
                <span>{t('预设', 'Presets')}</span>
                {presets.length > 0 && (
                  <span className="inline-flex h-[18px] min-w-[18px] shrink-0 items-center justify-center rounded-full bg-[var(--primary-soft)] px-1 text-[11px] font-semibold leading-none tabular-nums text-[var(--primary-text)]">
                    <span>{presets.length}</span>
                  </span>
                )}
              </button>
              <button
                type="button"
                onClick={() => {
                  setSnippetDraft(null)
                  setSnippetsOpen(true)
                }}
                className="inline-flex h-[var(--capsule-height,30px)] shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg bg-[var(--brand)] px-2.5 text-xs font-medium text-white tb-hover-primary"
              >
                <Share2 className="h-3.5 w-3.5 shrink-0" />
                <span>{t('片段', 'Snippets')}</span>
                {snippets.length > 0 && (
                  <span className="inline-flex h-[18px] min-w-[18px] shrink-0 items-center justify-center rounded-full bg-white/25 px-1 text-[11px] font-semibold leading-none tabular-nums text-white">
                    <span>{snippets.length}</span>
                  </span>
                )}
              </button>
            </>
          ) : (
            /* 窄屏（<768px）顶栏右侧仅保留「搜索」+「更多」两个轻图标按钮，确保「实用工具箱」标题完整显示 */
            <>
              <button
                type="button"
                onClick={() => setSearchOpen(true)}
                className="inline-flex h-[var(--capsule-height,30px)] w-[var(--capsule-height,30px)] shrink-0 items-center justify-center rounded-lg bg-[var(--fill)] text-[var(--text-2)] tb-hover-fill hover:text-[var(--text)]"
                aria-label={t('搜索工具', 'Search tools')}
              >
                <Search className="h-4 w-4" />
              </button>
              <DropdownMenu.Root>
                <DropdownMenu.Trigger asChild>
                  <button
                    type="button"
                    className="inline-flex h-[var(--capsule-height,30px)] w-[var(--capsule-height,30px)] shrink-0 items-center justify-center rounded-lg bg-[var(--fill)] text-[var(--text)] tb-hover-fill"
                    aria-label={t('更多功能', 'More features')}
                  >
                    <MoreHorizontal className="h-4 w-4" />
                  </button>
                </DropdownMenu.Trigger>
                <DropdownMenu.Portal>
                  <DropdownMenu.Content
                    align="end"
                    sideOffset={6}
                    collisionPadding={overlayCollisionPadding()}
                    className="z-[90] min-w-52 max-w-60 rounded-xl bg-[var(--overlay)] p-1.5 text-[var(--text)] animate-in fade-in-0 zoom-in-95 duration-150"
                    style={{ boxShadow: 'var(--overlay-shadow)' }}
                  >
                    <DropdownMenu.Item
                      onSelect={() => setSmartClipOpen(true)}
                      className="flex cursor-pointer items-center gap-2.5 rounded-lg px-2.5 py-2 pointer-coarse:py-2.5 text-xs outline-none data-[highlighted]:bg-[var(--fill-hover)]"
                    >
                      <Wand2 className="h-4 w-4 shrink-0 text-[var(--primary-text)]" />
                      <span className="flex-1">{t('剪贴板智能识别', 'Smart Clipboard')}</span>
                    </DropdownMenu.Item>
                    <DropdownMenu.Item
                      onSelect={handleOpenPipeline}
                      className="flex cursor-pointer items-center gap-2.5 rounded-lg px-2.5 py-2 pointer-coarse:py-2.5 text-xs outline-none data-[highlighted]:bg-[var(--fill-hover)]"
                    >
                      <Workflow className="h-4 w-4 shrink-0 text-[var(--primary-text)]" />
                      <span className="flex-1">{t('链式管道工作台', 'Pipeline Workbench')}</span>
                    </DropdownMenu.Item>
                    <DropdownMenu.Separator className="mx-2 my-1 h-px bg-[var(--separator)]" />
                    <DropdownMenu.Item
                      onSelect={() => {
                        setPresetDraft(null)
                        setPresetsOpen(true)
                      }}
                      className="flex cursor-pointer items-center gap-2.5 rounded-lg px-2.5 py-2 pointer-coarse:py-2.5 text-xs outline-none data-[highlighted]:bg-[var(--fill-hover)]"
                    >
                      <Bookmark className="h-4 w-4 shrink-0 text-[var(--text-2)]" />
                      <span className="flex-1">{t('自定义预设', 'Custom Presets')}</span>
                      {presets.length > 0 && (
                        <span className="inline-flex h-[18px] min-w-[18px] shrink-0 items-center justify-center rounded-full bg-[var(--primary-soft)] px-1 text-[11px] font-semibold leading-none tabular-nums text-[var(--primary-text)]">
                          <span>{presets.length}</span>
                        </span>
                      )}
                    </DropdownMenu.Item>
                    <DropdownMenu.Item
                      onSelect={() => {
                        setSnippetDraft(null)
                        setSnippetsOpen(true)
                      }}
                      className="flex cursor-pointer items-center gap-2.5 rounded-lg px-2.5 py-2 pointer-coarse:py-2.5 text-xs outline-none data-[highlighted]:bg-[var(--fill-hover)]"
                    >
                      <Share2 className="h-4 w-4 shrink-0 text-[var(--primary-text)]" />
                      <span className="flex-1">{t('团队片段分享', 'Team Snippets')}</span>
                      {snippets.length > 0 && (
                        <span className="inline-flex h-[18px] min-w-[18px] shrink-0 items-center justify-center rounded-full bg-[var(--primary-soft)] px-1 text-[11px] font-semibold leading-none tabular-nums text-[var(--primary-text)]">
                          <span>{snippets.length}</span>
                        </span>
                      )}
                    </DropdownMenu.Item>
                  </DropdownMenu.Content>
                </DropdownMenu.Portal>
              </DropdownMenu.Root>
            </>
          )}
        </div>
      </header>

      {/* 移动端专属一级分类条（与桌面端互斥渲染，遵循 §6.1 严禁双导航） */}
      {!inSubView && !isDesktop && (
        <div className="tb-no-scrollbar flex shrink-0 items-center gap-1.5 overflow-x-auto bg-transparent px-4 pt-0 pb-3">
          {categoryTabs.map((tab) => {
            const active = activeCategory === tab.id
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActiveCategory(tab.id)}
                className={`inline-flex h-8 shrink-0 items-center gap-1.5 rounded-full px-3 text-xs font-medium whitespace-nowrap transition-colors ${
                  active
                    ? 'bg-[var(--brand)] text-white'
                    : 'bg-[var(--block)] text-[var(--text-2)]'
                }`}
              >
                <span className="leading-none">{tab.label}</span>
                {tab.count !== undefined && tab.count > 0 && (
                  <span
                    className={`inline-flex h-[18px] min-w-[18px] shrink-0 items-center justify-center rounded-full px-1 text-[11px] font-semibold leading-none tabular-nums ${
                      active
                        ? 'bg-white/25 text-white'
                        : 'bg-[var(--fill)] text-[var(--text-2)]'
                    }`}
                  >
                    <span>{tab.count}</span>
                  </span>
                )}
              </button>
            )
          })}
        </div>
      )}

      {/* 主内容区：桌面 px-6 pt-4（首块距顶栏严格 16px），移动 px-4 pt-0 */}
      <main className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 pt-0 pb-[calc(20px+var(--safe-area-bottom,0px))] md:px-6 md:pt-4 md:pb-[calc(24px+var(--safe-area-bottom,0px))]">
        {activeTool ? (
          <ToolRenderer toolId={activeTool.id} ctx={toolCtx} />
        ) : pipelineOpen ? (
          <PipelineWorkbench
            appliedPreset={appliedPipelinePreset}
            onSavePreset={(payload) => {
              setPresetDraft({ toolId: 'pipeline-workbench', payload })
              setPresetsOpen(true)
            }}
            onShareSnippet={(draft) => {
              setSnippetDraft({ ...draft, toolId: 'pipeline-workbench' })
              setSnippetsOpen(true)
            }}
          />
        ) : (
          <div className="space-y-4">
            {/* 桌面端分类过滤胶囊（与移动端分类条互斥） */}
            {isDesktop && (
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex flex-wrap items-center gap-1.5">
                  {categoryTabs.map((tab) => {
                    const active = activeCategory === tab.id
                    return (
                      <button
                        key={tab.id}
                        type="button"
                        onClick={() => setActiveCategory(tab.id)}
                        className={`inline-flex h-8 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full px-3 text-xs font-medium transition-colors ${
                          active
                            ? 'bg-[var(--brand)] text-white'
                            : 'bg-[var(--block)] text-[var(--text-2)] tb-card-hover hover:text-[var(--text)]'
                        }`}
                      >
                        <span className="leading-none">{tab.label}</span>
                        {tab.count !== undefined && tab.count > 0 && (
                          <span
                            className={`inline-flex h-[18px] min-w-[18px] shrink-0 items-center justify-center rounded-full px-1 text-[11px] font-semibold leading-none tabular-nums ${
                              active
                                ? 'bg-white/25 text-white'
                                : 'bg-[var(--fill)] text-[var(--text-2)]'
                            }`}
                          >
                            <span>{tab.count}</span>
                          </span>
                        )}
                      </button>
                    )
                  })}
                </div>
                <span className="text-xs text-[var(--text-3)]">
                  {t('28 款全员离线工具 · 零外网依赖', '28 Offline Utilities · Zero External CDN')}
                </span>
              </div>
            )}

            {/* 团队热门 Top 快捷芯片条 */}
            {activeCategory === 'all' && popularItems.length > 0 && (
              <div className="rounded-2xl bg-[var(--block)] px-4 py-3">
                <div className="mb-2 flex items-center gap-1.5 text-xs font-medium text-[var(--text-3)]">
                  <Flame className="h-3.5 w-3.5 text-[var(--warning-text)]" />
                  <span>{t('团队热门 Top', 'Team Popular Top')}</span>
                </div>
                <div className="flex flex-wrap gap-2">
                  {popularItems.map(({ stat, tool }, idx) => {
                    const isPipe = stat.toolId === 'pipeline-workbench'
                    const Icon = isPipe ? Workflow : tool!.icon
                    const label = isPipe
                      ? t('链式管道', 'Pipeline')
                      : locale === 'zh'
                        ? tool!.nameZh
                        : tool!.nameEn
                    const color = isPipe ? 'var(--primary-text)' : tool!.accentText
                    return (
                      <button
                        key={stat.toolId}
                        type="button"
                        onClick={() =>
                          isPipe ? handleOpenPipeline() : handleOpenTool(tool!.id)
                        }
                        className="inline-flex h-8 shrink-0 items-center gap-2 whitespace-nowrap rounded-xl bg-[var(--fill)] px-3 text-xs font-medium text-[var(--text)] tb-hover-fill transition-colors"
                      >
                        <span className="font-mono text-[11px] font-semibold tabular-nums text-[var(--text-3)]">
                          {idx + 1}
                        </span>
                        <Icon className="h-3.5 w-3.5 shrink-0" style={{ color }} />
                        <span>{label}</span>
                        <span className="inline-flex h-[18px] min-w-[18px] shrink-0 items-center justify-center rounded-full bg-[var(--primary-soft)] px-1 text-[11px] font-semibold leading-none tabular-nums text-[var(--primary-text)]">
                          <span>{stat.useCount}</span>
                        </span>
                      </button>
                    )
                  })}
                </div>
              </div>
            )}

            {/* 最近使用快捷条 */}
            {activeCategory === 'all' && recentTools.length > 0 && (
              <div className="rounded-2xl bg-[var(--block)] px-4 py-3">
                <div className="mb-2 flex items-center gap-1.5 text-xs font-medium text-[var(--text-3)]">
                  <Clock className="h-3.5 w-3.5" />
                  <span>{t('最近使用', 'Recently Used')}</span>
                </div>
                <div className="flex flex-wrap gap-2">
                  {recentTools.map((tool) => {
                    const Icon = tool.icon
                    return (
                      <button
                        key={tool.id}
                        type="button"
                        onClick={() => handleOpenTool(tool.id)}
                        className="inline-flex h-8 shrink-0 items-center gap-2 whitespace-nowrap rounded-xl bg-[var(--fill)] px-3 text-xs font-medium text-[var(--text)] tb-hover-fill transition-colors"
                      >
                        <Icon
                          className="h-3.5 w-3.5 shrink-0"
                          style={{ color: tool.accentText }}
                        />
                        <span>{locale === 'zh' ? tool.nameZh : tool.nameEn}</span>
                      </button>
                    )
                  })}
                </div>
              </div>
            )}

            {/* 工具卡片网格 */}
            {visibleTools.length === 0 ? (
              <div className="flex flex-col items-center justify-center rounded-2xl bg-[var(--block)] px-6 py-16 text-center">
                <Star className="mb-2.5 h-8 w-8 text-[var(--text-4)]" />
                <div className="text-sm font-medium text-[var(--text-2)]">
                  {t('暂无收藏工具', 'No favorite tools yet')}
                </div>
                <p className="mt-1 text-xs text-[var(--text-3)]">
                  {t(
                    '点击任意工具卡片右上角的星标即可加入收藏',
                    'Click the star on any tool card to add it to Favorites',
                  )}
                </p>
              </div>
            ) : (
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
                {visibleTools.map((tool) => {
                  const Icon = tool.icon
                  const isFav = favSet.has(tool.id)
                  const isPinned = pinSet.has(tool.id)
                  return (
                    <div
                      key={tool.id}
                      role="button"
                      tabIndex={0}
                      onClick={() => handleOpenTool(tool.id)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' || e.key === ' ') {
                          e.preventDefault()
                          handleOpenTool(tool.id)
                        }
                      }}
                      className="group tb-card-hover flex cursor-pointer flex-col justify-between rounded-2xl bg-[var(--block)] p-4 text-left"
                    >
                      <div>
                        <div className="flex items-start justify-between gap-2">
                          <span
                            className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl"
                            style={{
                              backgroundColor: tool.accentBg,
                              color: tool.accentText,
                            }}
                          >
                            <Icon className="h-5 w-5" />
                          </span>
                          <div className="flex items-center gap-0.5">
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation()
                                togglePin(tool.id)
                              }}
                              className={`inline-flex h-7 w-7 items-center justify-center rounded-lg transition-opacity ${
                                isPinned
                                  ? 'text-[var(--primary-text)] opacity-100'
                                  : 'text-[var(--text-3)] opacity-100 md:opacity-0 md:group-hover:opacity-100 tb-hover-fill hover:text-[var(--text)]'
                              }`}
                              title={isPinned ? t('取消置顶', 'Unpin') : t('置顶', 'Pin')}
                            >
                              <Pin className="h-3.5 w-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation()
                                toggleFavorite(tool.id)
                              }}
                              className={`inline-flex h-7 w-7 items-center justify-center rounded-lg transition-opacity ${
                                isFav
                                  ? 'text-amber-400 opacity-100'
                                  : 'text-[var(--text-3)] opacity-100 md:opacity-0 md:group-hover:opacity-100 tb-hover-fill hover:text-[var(--text)]'
                              }`}
                              title={isFav ? t('取消收藏', 'Unfavorite') : t('收藏', 'Favorite')}
                            >
                              <Star
                                className={`h-3.5 w-3.5 ${isFav ? 'fill-amber-400' : ''}`}
                              />
                            </button>
                          </div>
                        </div>

                        <h2 className="mt-3 truncate text-[14px] font-semibold text-[var(--text)]">
                          {locale === 'zh' ? tool.nameZh : tool.nameEn}
                        </h2>
                        <p className="mt-1 line-clamp-2 text-xs leading-relaxed text-[var(--text-2)]">
                          {locale === 'zh' ? tool.descZh : tool.descEn}
                        </p>
                      </div>

                      <div className="mt-3 flex items-center justify-between text-[11px] text-[var(--text-3)]">
                        <span>
                          {locale === 'zh'
                            ? TOOL_CATEGORIES.find((c) => c.id === tool.category)?.nameZh
                            : TOOL_CATEGORIES.find((c) => c.id === tool.category)?.nameEn}
                        </span>
                        {isPinned && (
                          <span className="rounded-full bg-[var(--primary-soft)] px-2 py-0.5 font-medium text-[var(--primary-text)]">
                            {t('已置顶', 'Pinned')}
                          </span>
                        )}
                      </div>
                    </div>
                  )
                })}
              </div>
            )}
          </div>
        )}
      </main>

      <CommandSearchModal
        open={searchOpen}
        onOpenChange={setSearchOpen}
        favorites={prefs.favorites}
        presets={presets}
        onSelectTool={(id) => handleOpenTool(id)}
        onApplyPreset={handleApplyPreset}
        onOpenPipeline={handleOpenPipeline}
        onOpenSmartClipboard={() => setSmartClipOpen(true)}
      />

      <SmartClipboardModal
        open={smartClipOpen}
        onOpenChange={setSmartClipOpen}
        onJump={handleSmartClipboardJump}
      />

      <PresetsDrawer
        open={presetsOpen}
        onOpenChange={(v) => {
          setPresetsOpen(v)
          if (!v) setPresetDraft(null)
        }}
        currentToolId={activePresetScopeId}
        currentUser={currentUser}
        presets={presets}
        draftCreate={presetDraft}
        onRefresh={refreshPresets}
        onApplyPreset={handleApplyPreset}
      />

      <SnippetsDrawer
        open={snippetsOpen}
        onOpenChange={(v) => {
          setSnippetsOpen(v)
          if (!v) setSnippetDraft(null)
        }}
        currentUser={currentUser}
        snippets={snippets}
        draftCreate={snippetDraft}
        onRefresh={refreshSnippets}
      />
    </div>
  )
}
