import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { FileText, Loader2, Search, X } from 'lucide-react'
import { AppSelect } from '@/components/AppSelect'
import { searchWiki } from '@/lib/api'
import { useBackLayer } from '@/lib/back-intercept'
import type { SearchHit, WikiSpace } from '@/lib/types'
import { useAnimatedPresence } from '@/lib/use-animated-presence'

interface GlobalSearchModalProps {
  open: boolean
  spaces: Array<WikiSpace>
  onClose: () => void
  onOpenDoc: (spaceId: string, docId: string) => void
}

function HighlightText({ text, query }: { text: string; query: string }) {
  const terms = query
    .trim()
    .split(/\s+/)
    .filter((t) => t.length > 0)
  if (terms.length === 0) return <>{text}</>
  const escaped = terms.map((t) => t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'))
  const re = new RegExp(`(${escaped.join('|')})`, 'gi')
  const parts = text.split(re)
  return (
    <>
      {parts.map((p, idx) =>
        terms.some((t) => t.toLowerCase() === p.toLowerCase()) ? (
          <mark
            key={idx}
            className="bg-[var(--primary-soft)] text-[var(--primary-text)] rounded px-0.5 font-medium"
          >
            {p}
          </mark>
        ) : (
          <span key={idx}>{p}</span>
        ),
      )}
    </>
  )
}

export function GlobalSearchModal({
  open,
  spaces,
  onClose,
  onOpenDoc,
}: GlobalSearchModalProps) {
  const [query, setQuery] = useState('')
  const [spaceId, setSpaceId] = useState('')
  const [loading, setLoading] = useState(false)
  const [engine, setEngine] = useState('')
  const [results, setResults] = useState<Array<SearchHit>>([])

  const { mounted, state: animState } = useAnimatedPresence(open, 180)
  useBackLayer(open, onClose)

  useEffect(() => {
    if (!open) return
    const q = query.trim()
    if (!q) {
      setResults([])
      return
    }
    let cancelled = false
    const timer = window.setTimeout(() => {
      setLoading(true)
      searchWiki(q, spaceId || undefined)
        .then((res) => {
          if (cancelled) return
          setResults(res.results)
          setEngine(res.engine)
        })
        .catch(() => {})
        .finally(() => {
          if (!cancelled) setLoading(false)
        })
    }, 180)
    return () => {
      cancelled = true
      window.clearTimeout(timer)
    }
  }, [open, query, spaceId])

  const searchInputRef = useRef<HTMLInputElement | null>(null)
  useEffect(() => {
    if (!open) return
    if (
      typeof window !== 'undefined' &&
      !window.matchMedia('(pointer: coarse)').matches
    ) {
      window.requestAnimationFrame(() => searchInputRef.current?.focus())
    }
  }, [open])

  if (!mounted) return null

  const modalNode = (
    <div
      data-state={animState}
      className="wiki-backdrop fixed inset-0 z-50 flex items-start justify-center px-4"
      style={{
        paddingTop: 'calc(var(--overlay-top) + 24px)',
        paddingBottom: 'calc(var(--safe-area-bottom) + 12px)',
      }}
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        data-state={animState}
        className="wiki-modal-panel w-full max-w-2xl max-h-full rounded-2xl bg-[var(--block)] shadow-[var(--overlay-shadow)] flex flex-col overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center gap-2 p-3.5 border-b border-[var(--separator)] shrink-0">
          <div className="relative flex-1 min-w-0">
            <Search className="w-4 h-4 text-[var(--text-3)] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              ref={searchInputRef}
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="全文检索标题、摘要与正文内容（按空间权限自动隔离）..."
              className="wiki-input with-icon"
            />
          </div>
          <div className="w-36 shrink-0">
            <AppSelect
              value={spaceId}
              onValueChange={setSpaceId}
              options={[
                { value: '', label: '全部有权空间' },
                ...spaces.map((sp) => ({ value: sp.id, label: sp.name })),
              ]}
              aria-label="限定知识空间"
            />
          </div>
          <button
            type="button"
            onClick={onClose}
            className="w-8 h-8 rounded-lg flex items-center justify-center text-[var(--text-2)] wiki-hover-fill shrink-0"
            aria-label="关闭"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-3 space-y-1.5">
          {!query.trim() ? (
            <div className="py-12 text-center text-xs text-[var(--text-3)]">
              输入关键词开始全局秒搜，例如：SOP、iframe、回滚、入职
            </div>
          ) : loading ? (
            <div className="py-12 flex items-center justify-center gap-2 text-xs text-[var(--text-3)]">
              <Loader2 className="w-4 h-4 animate-spin" />
              <span>全文检索中...</span>
            </div>
          ) : results.length === 0 ? (
            <div className="py-12 text-center text-xs text-[var(--text-3)]">
              未在有权限的知识空间中找到与「{query}」匹配的文档
            </div>
          ) : (
            results.map((hit) => (
              <button
                key={hit.docId}
                type="button"
                onClick={() => {
                  if (hit.spaceId) onOpenDoc(hit.spaceId, hit.docId)
                  onClose()
                }}
                className="w-full text-left p-3 rounded-xl hover:bg-[var(--fill)] transition-colors space-y-1"
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5 min-w-0">
                    <FileText className="w-3.5 h-3.5 text-[var(--primary-text)] shrink-0" />
                    <span className="text-[13.5px] font-semibold truncate">
                      <HighlightText text={hit.title} query={query} />
                    </span>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    {hit.spaceName && (
                      <span className="text-[11px] px-2 py-0.5 rounded-full bg-[var(--fill)] text-[var(--text-2)] whitespace-nowrap">
                        {hit.spaceName}
                      </span>
                    )}
                    {hit.status === 'draft' && (
                      <span className="text-[10px] px-1.5 py-0.5 rounded bg-[var(--warning-soft)] text-[var(--warning-text)] whitespace-nowrap">
                        草稿
                      </span>
                    )}
                  </div>
                </div>
                {hit.snippet && (
                  <p className="text-xs text-[var(--text-2)] line-clamp-2 leading-relaxed">
                    <HighlightText text={hit.snippet} query={query} />
                  </p>
                )}
              </button>
            ))
          )}
        </div>

        {engine && (
          <div className="px-4 py-2 border-t border-[var(--separator)] text-[11px] text-[var(--text-3)] flex items-center justify-between shrink-0">
            <span>共命中 {results.length} 篇文档</span>
            <span className="font-mono">Engine: {engine}</span>
          </div>
        )}
      </div>
    </div>
  )

  return typeof document !== 'undefined'
    ? createPortal(modalNode, document.body)
    : modalNode
}
