import { useMemo, useState } from 'react'
import {
  AlertCircle,
  ArrowDown,
  ArrowUp,
  ChevronDown,
  ChevronRight,
  FilePlus2,
  FileText,
  Globe,
  Lock,
  Plus,
  Search,
  Share2,
  Trash2,
} from 'lucide-react'
import { AppSelect } from '@/components/AppSelect'
import type { WikiDocSummary, WikiSpace } from '@/lib/types'

interface TreeNode {
  doc: WikiDocSummary
  children: Array<TreeNode>
}

export function buildDocTree(docs: Array<WikiDocSummary>): Array<TreeNode> {
  const map = new Map<string, TreeNode>()
  for (const d of docs) {
    map.set(d.id, { doc: d, children: [] })
  }
  const roots: Array<TreeNode> = []
  for (const d of docs) {
    const node = map.get(d.id)!
    if (d.parentId && map.has(d.parentId)) {
      map.get(d.parentId)!.children.push(node)
    } else {
      roots.push(node)
    }
  }
  const sortNodes = (arr: Array<TreeNode>) => {
    arr.sort(
      (a, b) =>
        a.doc.sortOrder - b.doc.sortOrder ||
        a.doc.createdAt.localeCompare(b.doc.createdAt),
    )
    for (const n of arr) sortNodes(n.children)
  }
  sortNodes(roots)
  return roots
}

export function flattenTreeOrder(docs: Array<WikiDocSummary>): Array<WikiDocSummary> {
  const roots = buildDocTree(docs)
  const out: Array<WikiDocSummary> = []
  const walk = (nodes: Array<TreeNode>) => {
    for (const n of nodes) {
      out.push(n.doc)
      walk(n.children)
    }
  }
  walk(roots)
  return out
}

interface DocTreeSidebarProps {
  spaces: Array<WikiSpace>
  activeSpace: WikiSpace | null
  docs: Array<WikiDocSummary>
  activeDocId: string | null
  onSelectSpace: (spaceId: string) => void
  onSelectDoc: (docId: string) => void
  onCreateDoc: (parentId: string | null) => void
  onMoveDoc: (docId: string, direction: 'up' | 'down') => void
  onDeleteDoc: (doc: WikiDocSummary) => void
  onOpenShare: (space: WikiSpace) => void
}

export function DocTreeSidebar({
  spaces,
  activeSpace,
  docs,
  activeDocId,
  onSelectSpace,
  onSelectDoc,
  onCreateDoc,
  onMoveDoc,
  onDeleteDoc,
  onOpenShare,
}: DocTreeSidebarProps) {
  const [filter, setFilter] = useState('')
  const [collapsed, setCollapsed] = useState<Record<string, boolean>>({})

  const tree = useMemo(() => buildDocTree(docs), [docs])
  const filteredFlat = useMemo(() => {
    const q = filter.trim().toLowerCase()
    if (!q) return null
    return docs.filter(
      (d) =>
        d.title.toLowerCase().includes(q) ||
        d.slug.toLowerCase().includes(q) ||
        d.summary.toLowerCase().includes(q),
    )
  }, [docs, filter])

  const canWrite = Boolean(activeSpace?.canWrite)

  const toggleCollapse = (id: string) => {
    setCollapsed((prev) => ({ ...prev, [id]: !prev[id] }))
  }

  const renderNode = (
    node: TreeNode,
    depth: number,
    index: number,
    siblingCount: number,
  ) => {
    const { doc, children } = node
    const isActive = doc.id === activeDocId
    const isCollapsed = Boolean(collapsed[doc.id])
    const hasChildren = children.length > 0

    return (
      <div key={doc.id}>
        <div
          className={`group flex min-h-8 items-center gap-1 rounded-lg px-2 py-1 text-[13px] transition-colors cursor-pointer ${
            isActive
              ? 'bg-[var(--primary-soft)] text-[var(--primary-text)] font-medium'
              : 'text-[var(--text)] hover:bg-[var(--fill)]'
          }`}
          style={{ paddingLeft: `${8 + depth * 14}px` }}
          onClick={() => onSelectDoc(doc.id)}
        >
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation()
              if (hasChildren) toggleCollapse(doc.id)
            }}
            className={`w-4 h-4 flex items-center justify-center rounded shrink-0 text-[var(--text-3)] ${
              hasChildren ? 'hover:bg-[var(--fill-hover)]' : 'opacity-30 cursor-default'
            }`}
            aria-label={hasChildren ? '折叠/展开子文档' : undefined}
          >
            {hasChildren ? (
              isCollapsed ? (
                <ChevronRight className="w-3.5 h-3.5" />
              ) : (
                <ChevronDown className="w-3.5 h-3.5" />
              )
            ) : (
              <FileText className="w-3 h-3" />
            )}
          </button>

          <span className="truncate flex-1 min-w-0">{doc.title}</span>

          {doc.status === 'draft' && (
            <span className="text-[10px] px-1.5 py-0.5 rounded bg-[var(--fill)] text-[var(--text-3)] whitespace-nowrap shrink-0">
              草稿
            </span>
          )}
          {doc.isStale && (
            <span
              className="text-[var(--warning-text)] shrink-0"
              title="已过保鲜期，建议复核"
            >
              <AlertCircle className="w-3.5 h-3.5" />
            </span>
          )}

          {canWrite && (
            <div
              className="flex items-center gap-0.5 shrink-0 ml-0.5 opacity-0 invisible group-hover:opacity-100 group-hover:visible pointer-coarse:opacity-100 pointer-coarse:visible transition-opacity"
              onClick={(e) => e.stopPropagation()}
            >
              <button
                type="button"
                onClick={() => onCreateDoc(doc.id)}
                className="w-5 h-5 rounded flex items-center justify-center text-[var(--text-2)] hover:bg-[var(--fill-hover)] hover:text-[var(--text)]"
                title="新建子文档"
              >
                <Plus className="w-3 h-3" />
              </button>
              {index > 0 && (
                <button
                  type="button"
                  onClick={() => onMoveDoc(doc.id, 'up')}
                  className="w-5 h-5 rounded flex items-center justify-center text-[var(--text-2)] hover:bg-[var(--fill-hover)] hover:text-[var(--text)]"
                  title="上移"
                >
                  <ArrowUp className="w-3 h-3" />
                </button>
              )}
              {index < siblingCount - 1 && (
                <button
                  type="button"
                  onClick={() => onMoveDoc(doc.id, 'down')}
                  className="w-5 h-5 rounded flex items-center justify-center text-[var(--text-2)] hover:bg-[var(--fill-hover)] hover:text-[var(--text)]"
                  title="下移"
                >
                  <ArrowDown className="w-3 h-3" />
                </button>
              )}
              <button
                type="button"
                onClick={() => onDeleteDoc(doc)}
                className="w-5 h-5 rounded flex items-center justify-center text-[var(--text-3)] hover:bg-[var(--danger-soft)] hover:text-[var(--danger-text)]"
                title="删除文档"
              >
                <Trash2 className="w-3 h-3" />
              </button>
            </div>
          )}
        </div>

        {hasChildren && !isCollapsed && (
          <div>
            {children.map((child, ci) =>
              renderNode(child, depth + 1, ci, children.length),
            )}
          </div>
        )}
      </div>
    )
  }

  return (
    <div className="flex flex-col h-full min-h-0">
      {/* Space Switcher */}
      <div className="p-3 border-b border-[var(--separator)] space-y-2.5 shrink-0">
        <div className="flex items-center gap-1.5">
          <div className="flex-1 min-w-0">
            <AppSelect
              value={activeSpace?.id || ''}
              onValueChange={onSelectSpace}
              options={spaces.map((sp) => ({
                value: sp.id,
                label: sp.name,
                icon: sp.isPublic ? (
                  <Globe className="w-3.5 h-3.5 text-[var(--primary-text)]" />
                ) : (
                  <Lock className="w-3.5 h-3.5 text-[var(--text-3)]" />
                ),
              }))}
              placeholder="选择知识空间"
              aria-label="切换知识空间"
            />
          </div>
          {activeSpace?.isPublic && (
            <button
              type="button"
              onClick={() => onOpenShare(activeSpace)}
              className="h-10 w-10 md:h-8 md:w-8 rounded-[10px] md:rounded-lg bg-[var(--primary-soft)] text-[var(--primary-text)] hover:bg-[var(--primary-soft-hover)] flex items-center justify-center shrink-0 transition-colors"
              title="分享对外帮助中心与官网嵌入"
            >
              <Share2 className="w-3.5 h-3.5" />
            </button>
          )}
        </div>

        {activeSpace && (
          <div className="flex items-center justify-between gap-2 text-[11px] text-[var(--text-3)] px-0.5">
            <span className="inline-flex items-center gap-1 truncate">
              {activeSpace.isPublic ? (
                <>
                  <Globe className="w-3 h-3 text-[var(--primary-text)] shrink-0" />
                  <span className="text-[var(--primary-text)] font-medium truncate">
                    公开站 /p/{activeSpace.slug}
                  </span>
                </>
              ) : (
                <>
                  <Lock className="w-3 h-3 shrink-0" />
                  <span className="truncate">
                    {activeSpace.accessScope === 'restricted'
                      ? '指定成员/部门'
                      : activeSpace.accessScope === 'all_read'
                        ? '全员只读'
                        : '内部全员协作'}
                  </span>
                </>
              )}
            </span>
            <span className="whitespace-nowrap shrink-0">
              {docs.length} 篇
            </span>
          </div>
        )}

        <div className="relative">
          <Search className="w-3.5 h-3.5 text-[var(--text-3)] absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            value={filter}
            onChange={(e) => setFilter(e.target.value)}
            placeholder="筛选当前空间目录..."
            className="wiki-input with-icon pointer-fine:text-xs"
          />
        </div>
      </div>

      {/* Tree List */}
      <div className="flex-1 overflow-y-auto p-2 space-y-0.5">
        {filteredFlat ? (
          filteredFlat.length === 0 ? (
            <div className="py-8 text-center text-xs text-[var(--text-3)]">
              未找到匹配的目录项
            </div>
          ) : (
            filteredFlat.map((doc) => (
              <button
                key={doc.id}
                type="button"
                onClick={() => onSelectDoc(doc.id)}
                className={`w-full text-left flex items-center gap-2 rounded-lg px-2.5 py-1.5 text-[13px] transition-colors ${
                  doc.id === activeDocId
                    ? 'bg-[var(--primary-soft)] text-[var(--primary-text)] font-medium'
                    : 'text-[var(--text)] hover:bg-[var(--fill)]'
                }`}
              >
                <FileText className="w-3.5 h-3.5 shrink-0 text-[var(--text-3)]" />
                <span className="truncate flex-1">{doc.title}</span>
                {doc.status === 'draft' && (
                  <span className="text-[10px] px-1.5 py-0.5 rounded bg-[var(--fill)] text-[var(--text-3)] shrink-0">
                    草稿
                  </span>
                )}
              </button>
            ))
          )
        ) : tree.length === 0 ? (
          <div className="py-10 text-center space-y-2">
            <div className="text-xs text-[var(--text-3)]">当前空间还没有文档</div>
            {canWrite && (
              <button
                type="button"
                onClick={() => onCreateDoc(null)}
                className="h-8 px-3 rounded-lg bg-[var(--brand)] text-white text-xs font-medium inline-flex items-center gap-1.5 wiki-hover-primary"
              >
                <FilePlus2 className="w-3.5 h-3.5" />
                <span>新建首篇文档</span>
              </button>
            )}
          </div>
        ) : (
          tree.map((node, i) => renderNode(node, 0, i, tree.length))
        )}
      </div>

      {/* Bottom Quick Create */}
      {canWrite && (
        <div className="p-2.5 border-t border-[var(--separator)] shrink-0">
          <button
            type="button"
            onClick={() => onCreateDoc(null)}
            className="w-full h-9 md:h-8 rounded-lg bg-[var(--fill-button)] hover:bg-[var(--fill-button-hover)] text-[var(--text)] text-xs font-medium inline-flex items-center justify-center gap-1.5 transition-colors"
          >
            <FilePlus2 className="w-3.5 h-3.5 text-[var(--primary-text)]" />
            <span>新建文档（支持模板）</span>
          </button>
        </div>
      )}
    </div>
  )
}
