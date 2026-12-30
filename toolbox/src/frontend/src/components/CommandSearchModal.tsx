import { useEffect, useMemo, useRef, useState } from 'react'
import { Bookmark, CornerDownLeft, Search, Star, Wand2, Workflow } from 'lucide-react'
import { Modal } from '@/components/Modal'
import { useI18n } from '@/lib/i18n'
import { TOOL_CATEGORIES, TOOLS } from '@/lib/tools-registry'
import type { PresetRecord, ToolId } from '@/lib/types'

export interface CommandSearchModalProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  favorites: Array<string>
  presets: Array<PresetRecord>
  onSelectTool: (toolId: ToolId) => void
  onApplyPreset: (preset: PresetRecord) => void
  onOpenPipeline: () => void
  onOpenSmartClipboard: () => void
}

export function CommandSearchModal({
  open,
  onOpenChange,
  favorites,
  presets,
  onSelectTool,
  onApplyPreset,
  onOpenPipeline,
  onOpenSmartClipboard,
}: CommandSearchModalProps) {
  const { locale, t } = useI18n()
  const [query, setQuery] = useState('')
  const [activeIndex, setActiveIndex] = useState(0)
  const inputRef = useRef<HTMLInputElement | null>(null)

  useEffect(() => {
    if (!open) return
    setQuery('')
    setActiveIndex(0)
    const id = window.setTimeout(() => inputRef.current?.focus(), 20)
    return () => window.clearTimeout(id)
  }, [open])

  const favSet = useMemo(() => new Set(favorites), [favorites])
  const catMap = useMemo(
    () =>
      Object.fromEntries(
        TOOL_CATEGORIES.map((c) => [c.id, locale === 'zh' ? c.nameZh : c.nameEn]),
      ),
    [locale],
  )

  const results = useMemo(() => {
    const q = query.trim().toLowerCase()
    const toolItems = TOOLS.filter((tool) => {
      if (!q) return true
      return (
        tool.nameZh.toLowerCase().includes(q) ||
        tool.nameEn.toLowerCase().includes(q) ||
        tool.descZh.toLowerCase().includes(q) ||
        tool.descEn.toLowerCase().includes(q) ||
        tool.id.toLowerCase().includes(q) ||
        tool.keywords.some((k) => k.toLowerCase().includes(q))
      )
    }).map((tool) => ({ kind: 'tool' as const, tool }))

    const presetItems = q
      ? presets
          .filter(
            (p) =>
              p.name.toLowerCase().includes(q) ||
              p.description.toLowerCase().includes(q) ||
              p.tags.some((tag) => tag.toLowerCase().includes(q)),
          )
          .slice(0, 8)
          .map((preset) => ({ kind: 'preset' as const, preset }))
      : []

    return [...toolItems, ...presetItems]
  }, [query, presets])

  useEffect(() => {
    setActiveIndex(0)
  }, [query])

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (results.length === 0) return
    if (e.key === 'ArrowDown') {
      e.preventDefault()
      setActiveIndex((prev) => (prev + 1) % results.length)
    } else if (e.key === 'ArrowUp') {
      e.preventDefault()
      setActiveIndex((prev) => (prev - 1 + results.length) % results.length)
    } else if (e.key === 'Enter') {
      e.preventDefault()
      const item = results[activeIndex]
      if (!item) return
      if (item.kind === 'tool') {
        onSelectTool(item.tool.id)
      } else {
        onApplyPreset(item.preset)
      }
      onOpenChange(false)
    }
  }

  return (
    <Modal
      open={open}
      onOpenChange={onOpenChange}
      hideHeader
      maxWidthClass="max-w-xl"
      zIndexClassName="z-[70]"
    >
      <div className="-mx-5 -my-4 flex max-h-[70vh] flex-col">
        <div className="flex shrink-0 items-center gap-2.5 border-b border-[var(--separator)] px-4 py-3">
          <Search className="h-4 w-4 shrink-0 text-[var(--text-3)]" />
          <input
            ref={inputRef}
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={handleKeyDown}
            placeholder={t(
              '搜索 28 款实用工具或预设（如 CSV、金额大写、脱敏、JSON、正则、管道）...',
              'Search 28 tools or presets (e.g. CSV, RMB, Mask, JSON, Regex, Pipeline)...',
            )}
            className="min-w-0 flex-1 bg-transparent text-[15px] md:text-[14px] text-[var(--text)] outline-none placeholder:text-[var(--text-3)]"
          />
          <kbd className="hidden rounded-md bg-[var(--fill)] px-1.5 py-0.5 text-[11px] font-medium text-[var(--text-3)] sm:inline-block">
            ESC
          </kbd>
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain p-2">
          {!query.trim() && (
            <div className="mb-2 grid grid-cols-2 gap-1.5 px-1">
              <button
                type="button"
                onClick={() => {
                  onOpenChange(false)
                  onOpenSmartClipboard()
                }}
                className="flex items-center gap-2 rounded-xl bg-[var(--primary-soft)] px-3 py-2 text-left text-xs font-medium text-[var(--primary-text)] transition-opacity hover:opacity-90"
              >
                <Wand2 className="h-3.5 w-3.5 shrink-0" />
                <span className="truncate">{t('智能识别剪贴板', 'Smart Clipboard')}</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  onOpenChange(false)
                  onOpenPipeline()
                }}
                className="flex items-center gap-2 rounded-xl bg-[var(--fill)] px-3 py-2 text-left text-xs font-medium text-[var(--text)] tb-hover-fill"
              >
                <Workflow className="h-3.5 w-3.5 shrink-0 text-[var(--primary-text)]" />
                <span className="truncate">{t('打开链式管道工作台', 'Open Pipeline')}</span>
              </button>
            </div>
          )}
          {results.length === 0 ? (
            <div className="py-10 text-center text-sm text-[var(--text-3)]">
              {t('未找到匹配的工具或预设', 'No matching tools or presets')}
            </div>
          ) : (
            <div className="space-y-0.5">
              {results.map((item, idx) => {
                const active = idx === activeIndex
                if (item.kind === 'tool') {
                  const Icon = item.tool.icon
                  return (
                    <button
                      key={`tool-${item.tool.id}`}
                      type="button"
                      onMouseEnter={() => setActiveIndex(idx)}
                      onClick={() => {
                        onSelectTool(item.tool.id)
                        onOpenChange(false)
                      }}
                      className={`flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-left transition-colors ${
                        active ? 'bg-[var(--primary-soft)]' : 'tb-hover-block'
                      }`}
                    >
                      <span
                        className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg"
                        style={{
                          backgroundColor: item.tool.accentBg,
                          color: item.tool.accentText,
                        }}
                      >
                        <Icon className="h-4 w-4" />
                      </span>
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-1.5">
                          <span className="truncate text-[13px] font-medium text-[var(--text)]">
                            {locale === 'zh'
                              ? item.tool.nameZh
                              : item.tool.nameEn}
                          </span>
                          {favSet.has(item.tool.id) && (
                            <Star className="h-3 w-3 shrink-0 fill-amber-400 text-amber-400" />
                          )}
                        </div>
                        <p className="truncate text-xs text-[var(--text-3)]">
                          {locale === 'zh'
                            ? item.tool.descZh
                            : item.tool.descEn}
                        </p>
                      </div>
                      <span className="shrink-0 rounded-full bg-[var(--fill)] px-2 py-0.5 text-[11px] text-[var(--text-2)]">
                        {catMap[item.tool.category]}
                      </span>
                    </button>
                  )
                }
                return (
                  <button
                    key={`preset-${item.preset.id}`}
                    type="button"
                    onMouseEnter={() => setActiveIndex(idx)}
                    onClick={() => {
                      onApplyPreset(item.preset)
                      onOpenChange(false)
                    }}
                    className={`flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-left transition-colors ${
                      active ? 'bg-[var(--primary-soft)]' : 'tb-hover-block'
                    }`}
                  >
                    <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-[var(--primary-soft)] text-[var(--primary-text)]">
                      <Bookmark className="h-4 w-4" />
                    </span>
                    <div className="min-w-0 flex-1">
                      <div className="truncate text-[13px] font-medium text-[var(--text)]">
                        {item.preset.name}
                      </div>
                      <p className="truncate text-xs text-[var(--text-3)]">
                        {item.preset.description || item.preset.toolId}
                      </p>
                    </div>
                    <span className="shrink-0 rounded-full bg-[var(--fill)] px-2 py-0.5 text-[11px] text-[var(--text-2)]">
                      {t('预设', 'Preset')}
                    </span>
                  </button>
                )
              })}
            </div>
          )}
        </div>

        <div className="flex shrink-0 items-center justify-between border-t border-[var(--separator)] px-4 py-2 text-[11px] text-[var(--text-3)]">
          <span>
            {t('共', 'Total')} {results.length} {t('项结果', 'results')}
          </span>
          <span className="inline-flex items-center gap-1">
            <CornerDownLeft className="h-3 w-3" />
            {t('回车打开', 'Enter to open')}
          </span>
        </div>
      </div>
    </Modal>
  )
}
