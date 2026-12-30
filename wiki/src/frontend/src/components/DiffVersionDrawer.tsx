import { useEffect, useMemo, useState } from 'react'
import { createPortal } from 'react-dom'
import { ArrowLeft, History, Loader2, RotateCcw, X } from 'lucide-react'
import { fetchDocVersions, rollbackDocVersion } from '@/lib/api'
import { useBackLayer } from '@/lib/back-intercept'
import { computeLineDiff } from '@/lib/diff'
import { confirmAction, showToast } from '@/lib/dootask'
import { holdDrawerCapsule } from '@/lib/host-layout'
import type { DocVersion, WikiDocDetail } from '@/lib/types'
import { useAnimatedPresence } from '@/lib/use-animated-presence'

interface DiffVersionDrawerProps {
  open: boolean
  doc: WikiDocDetail | null
  canWrite: boolean
  onClose: () => void
  onRolledBack: (doc: WikiDocDetail) => void
}

export default function DiffVersionDrawer({
  open,
  doc,
  canWrite,
  onClose,
  onRolledBack,
}: DiffVersionDrawerProps) {
  const [versions, setVersions] = useState<Array<DocVersion>>([])
  const [loading, setLoading] = useState(false)
  const [selectedId, setSelectedId] = useState<string>('')
  const [rollingBack, setRollingBack] = useState(false)
  const [frozenDoc, setFrozenDoc] = useState<WikiDocDetail | null>(doc)

  const { mounted, state: animState } = useAnimatedPresence(
    open && Boolean(doc),
    200,
  )

  useEffect(() => {
    if (open && doc) {
      setFrozenDoc(doc)
    }
  }, [open, doc])

  useBackLayer(open, onClose)

  useEffect(() => {
    if (!open) return
    return holdDrawerCapsule()
  }, [open])

  useEffect(() => {
    if (!open || !doc) return
    let cancelled = false
    setLoading(true)
    fetchDocVersions(doc.id)
      .then((res) => {
        if (cancelled) return
        setVersions(res.versions)
        // 默认选中上一版本便于立即看 Diff，若只有 1 个版本则选自身
        const defaultTarget = res.versions[1] ?? res.versions[0]
        setSelectedId(defaultTarget?.id ?? '')
      })
      .catch((e) => {
        if (!cancelled) {
          void showToast('error', (e as Error).message || '加载版本历史失败')
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false)
      })
    return () => {
      cancelled = true
    }
  }, [open, doc?.id])

  const activeDoc = open ? doc : frozenDoc
  const selectedVersion = useMemo(
    () => versions.find((v) => v.id === selectedId) ?? versions[0] ?? null,
    [versions, selectedId],
  )

  const diff = useMemo(() => {
    if (!activeDoc || !selectedVersion) return null
    return computeLineDiff(selectedVersion.contentMd, activeDoc.contentMd)
  }, [activeDoc, selectedVersion])

  if (!mounted || !activeDoc) return null

  const handleRollback = async (ver: DocVersion) => {
    const ok = await confirmAction({
      title: `确认回滚到 v${ver.versionNum}？`,
      content: `将把文档「${activeDoc.title}」恢复至 v${ver.versionNum}（${ver.authorName} · ${ver.createdAt.slice(0, 16).replace('T', ' ')}）的内容，并自动生成新的版本快照。`,
      okType: 'warning',
    })
    if (!ok) return
    setRollingBack(true)
    try {
      const res = await rollbackDocVersion(activeDoc.id, ver.id)
      await showToast('success', `已回滚至 v${ver.versionNum}（当前 v${res.doc.versionNum}）`)
      onRolledBack(res.doc)
      onClose()
    } catch (e) {
      await showToast('error', (e as Error).message || '回滚失败')
    } finally {
      setRollingBack(false)
    }
  }

  const drawerNode = (
    <div
      data-state={animState}
      className="wiki-backdrop fixed inset-0 z-50 flex justify-end"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        data-state={animState}
        className="wiki-drawer-panel w-full max-w-4xl h-full bg-[var(--block)] shadow-[var(--drawer-shadow)] flex flex-col overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="wiki-drawer-header border-b border-[var(--separator)]">
          <button
            type="button"
            onClick={onClose}
            className="w-8 h-8 rounded-full bg-[var(--fill)] flex items-center justify-center text-[var(--text)] wiki-hover-fill shrink-0"
            aria-label="关闭"
          >
            <ArrowLeft className="w-4 h-4 md:hidden" />
            <X className="hidden w-4 h-4 md:block" />
          </button>
          <History className="w-4 h-4 text-[var(--primary-text)] shrink-0" />
          <div className="min-w-0 flex-1">
            <h3 className="text-[15px] font-semibold truncate">
              版本历史与行级 Diff 对比
            </h3>
            <div className="text-[11px] text-[var(--text-3)] truncate">
              {activeDoc.title} · 当前版本 v{activeDoc.versionNum}
            </div>
          </div>
        </div>

        <div className="flex-1 min-h-0 grid grid-cols-1 md:grid-cols-12 overflow-hidden">
          {/* Left Timeline */}
          <div className="md:col-span-4 border-b md:border-b-0 md:border-r border-[var(--separator)] overflow-y-auto p-3 space-y-2 max-h-56 md:max-h-none">
            {loading ? (
              <div className="py-12 flex items-center justify-center gap-2 text-xs text-[var(--text-3)]">
                <Loader2 className="w-4 h-4 animate-spin" />
                <span>加载版本快照...</span>
              </div>
            ) : versions.length === 0 ? (
              <div className="py-12 text-center text-xs text-[var(--text-3)]">
                暂无历史快照
              </div>
            ) : (
              versions.map((ver) => {
                const isSelected = ver.id === selectedVersion?.id
                const isCurrent = ver.versionNum === activeDoc.versionNum
                return (
                  <button
                    key={ver.id}
                    type="button"
                    onClick={() => setSelectedId(ver.id)}
                    className={`w-full text-left p-3 rounded-xl border transition-all ${
                      isSelected
                        ? 'border-[var(--brand)] bg-[var(--primary-soft)]'
                        : 'border-transparent bg-[var(--block-2)] hover:bg-[var(--fill)]'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2 mb-1">
                      <span className="text-xs font-semibold">
                        v{ver.versionNum}
                        {isCurrent && (
                          <span className="ml-1.5 text-[10px] px-1.5 py-0.5 rounded-full bg-[var(--brand)] text-white font-medium">
                            当前
                          </span>
                        )}
                      </span>
                      <span className="text-[11px] text-[var(--text-3)] whitespace-nowrap">
                        {ver.createdAt.slice(0, 16).replace('T', ' ')}
                      </span>
                    </div>
                    <div className="text-xs text-[var(--text)] line-clamp-2">
                      {ver.changeNote || '保存更新'}
                    </div>
                    <div className="text-[11px] text-[var(--text-3)] mt-1">
                      作者：{ver.authorName || `用户#${ver.authorId}`}
                    </div>
                  </button>
                )
              })
            )}
          </div>

          {/* Right Red/Green Line-Level Diff */}
          <div className="md:col-span-8 flex flex-col min-h-0 overflow-hidden bg-[var(--block)]">
            {selectedVersion && diff ? (
              <>
                <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-2.5 border-b border-[var(--separator)] bg-[var(--block-2)] shrink-0">
                  <div className="flex items-center gap-2 text-xs min-w-0">
                    <span className="font-semibold">
                      对比 v{selectedVersion.versionNum} → 当前 v
                      {activeDoc.versionNum}
                    </span>
                    <span className="px-1.5 py-0.5 rounded bg-[var(--primary-soft)] text-[var(--primary-text)] font-mono text-[11px]">
                      +{diff.addedCount}
                    </span>
                    <span className="px-1.5 py-0.5 rounded bg-[var(--danger-soft)] text-[var(--danger-text)] font-mono text-[11px]">
                      -{diff.removedCount}
                    </span>
                  </div>
                  {canWrite &&
                    selectedVersion.versionNum !== activeDoc.versionNum && (
                      <button
                        type="button"
                        disabled={rollingBack}
                        onClick={() => handleRollback(selectedVersion)}
                        className="h-8 px-3 rounded-lg bg-[var(--brand)] text-white text-xs font-medium inline-flex items-center gap-1.5 wiki-hover-primary disabled:opacity-60 whitespace-nowrap shrink-0"
                      >
                        <RotateCcw className="w-3.5 h-3.5" />
                        <span>
                          {rollingBack
                            ? '回滚中...'
                            : `一键回滚至 v${selectedVersion.versionNum}`}
                        </span>
                      </button>
                    )}
                </div>

                <div className="flex-1 overflow-auto font-mono text-xs leading-6 wiki-safe-bottom">
                  {diff.lines.map((line, i) => (
                    <div
                      key={i}
                      className={`flex items-start px-3 border-b border-transparent ${
                        line.type === 'added'
                          ? 'bg-[var(--primary-soft)] text-[var(--primary-text)]'
                          : line.type === 'removed'
                            ? 'bg-[var(--danger-soft)] text-[var(--danger-text)]'
                            : 'text-[var(--text-2)]'
                      }`}
                    >
                      <span className="w-9 shrink-0 select-none text-right pr-2 opacity-55 text-[11px]">
                        {line.oldLine ?? ''}
                      </span>
                      <span className="w-9 shrink-0 select-none text-right pr-2 opacity-55 text-[11px]">
                        {line.newLine ?? ''}
                      </span>
                      <span className="w-4 shrink-0 select-none font-bold">
                        {line.type === 'added'
                          ? '+'
                          : line.type === 'removed'
                            ? '-'
                            : ' '}
                      </span>
                      <span className="flex-1 whitespace-pre-wrap break-all">
                        {line.text || ' '}
                      </span>
                    </div>
                  ))}
                </div>
              </>
            ) : (
              <div className="flex-1 flex items-center justify-center text-xs text-[var(--text-3)]">
                请选择左侧版本快照查看行级对比
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  )

  return typeof document !== 'undefined'
    ? createPortal(drawerNode, document.body)
    : drawerNode
}
