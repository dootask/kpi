import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import {
  AlertTriangle,
  Code2,
  Compass,
  FilePlus2,
  FileText,
  ShieldCheck,
  Sparkles,
  Users,
  X,
} from 'lucide-react'

function TemplateIcon({ id }: { id: string }) {
  const cls = 'w-4 h-4 text-[var(--primary-text)] shrink-0'
  switch (id) {
    case 'sop':
      return <ShieldCheck className={cls} />
    case 'meeting':
      return <Users className={cls} />
    case 'api':
      return <Code2 className={cls} />
    case 'onboarding':
      return <Compass className={cls} />
    case 'postmortem':
      return <AlertTriangle className={cls} />
    default:
      return <FileText className={cls} />
  }
}
import { useBackLayer } from '@/lib/back-intercept'
import { DOC_TEMPLATES, type DocTemplate } from '@/lib/templates'
import { useAnimatedPresence } from '@/lib/use-animated-presence'

interface TemplatePickerModalProps {
  open: boolean
  parentTitle?: string
  creating: boolean
  onClose: () => void
  onSelect: (template: DocTemplate, customTitle: string) => Promise<void>
}

export function TemplatePickerModal({
  open,
  parentTitle,
  creating,
  onClose,
  onSelect,
}: TemplatePickerModalProps) {
  const [selected, setSelected] = useState<DocTemplate>(DOC_TEMPLATES[0])
  const [title, setTitle] = useState('')
  const { mounted, state: animState } = useAnimatedPresence(open, 180)
  const retainedParentTitleRef = useRef<string | undefined>(parentTitle)
  if (open) {
    retainedParentTitleRef.current = parentTitle
  }
  const displayParentTitle = open ? parentTitle : retainedParentTitleRef.current

  const titleInputRef = useRef<HTMLInputElement | null>(null)
  useEffect(() => {
    if (!open) return
    if (
      typeof window !== 'undefined' &&
      !window.matchMedia('(pointer: coarse)').matches
    ) {
      window.requestAnimationFrame(() => titleInputRef.current?.focus())
    }
  }, [open])

  useEffect(() => {
    if (mounted) return
    setTitle('')
  }, [mounted])

  useBackLayer(open, onClose)

  if (!mounted) return null

  const handleConfirm = async () => {
    await onSelect(selected, title.trim() || selected.defaultTitle)
  }

  const modalNode = (
    <div
      data-state={animState}
      className="wiki-backdrop fixed inset-0 z-50 flex items-center justify-center px-4"
      style={{
        paddingTop: 'calc(var(--overlay-top) + 12px)',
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
        <div className="flex items-center justify-between gap-2 px-5 py-3.5 border-b border-[var(--separator)] shrink-0">
          <div className="flex items-center gap-2 min-w-0">
            <Sparkles className="w-4 h-4 text-[var(--primary-text)] shrink-0" />
            <h3 className="text-[15px] font-semibold truncate">
              {displayParentTitle
                ? `在「${displayParentTitle}」下新建子文档`
                : '新建文档 · 选择模板'}
            </h3>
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

        <div className="min-h-0 flex-1 p-5 overflow-y-auto overscroll-contain space-y-4">
          <div className="space-y-1.5">
            <label className="text-xs font-medium text-[var(--text-2)]">
              文档标题（选填，留空将使用模板默认标题）
            </label>
            <input
              ref={titleInputRef}
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder={selected.defaultTitle}
              className="wiki-input"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            {DOC_TEMPLATES.map((tpl) => {
              const active = tpl.id === selected.id
              return (
                <button
                  key={tpl.id}
                  type="button"
                  onClick={() => setSelected(tpl)}
                  className={`text-left p-3.5 rounded-xl border transition-all ${
                    active
                      ? 'border-[var(--brand)] bg-[var(--primary-soft)]'
                      : 'border-[var(--separator)] bg-[var(--block-2)] hover:bg-[var(--fill)]'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2 mb-1">
                    <span className="inline-flex items-center gap-1.5 text-[13.5px] font-semibold truncate">
                      <TemplateIcon id={tpl.id} />
                      <span className="truncate">{tpl.name}</span>
                    </span>
                    <span className="text-[10px] px-1.5 py-0.5 rounded-full bg-[var(--block)] text-[var(--primary-text)] font-medium whitespace-nowrap shrink-0">
                      {tpl.badge}
                    </span>
                  </div>
                  <p className="text-xs text-[var(--text-2)] leading-relaxed line-clamp-2">
                    {tpl.description}
                  </p>
                </button>
              )
            })}
          </div>
        </div>

        <div className="flex items-center justify-end gap-2 px-5 py-3.5 border-t border-[var(--separator)] shrink-0">
          <button
            type="button"
            onClick={onClose}
            className="h-8 pointer-coarse:h-10 px-3.5 rounded-lg pointer-coarse:rounded-[10px] bg-[var(--fill-button)] text-xs pointer-coarse:text-sm font-medium wiki-hover-fill whitespace-nowrap"
          >
            取消
          </button>
          <button
            type="button"
            disabled={creating}
            onClick={handleConfirm}
            className="h-8 pointer-coarse:h-10 px-4 rounded-lg pointer-coarse:rounded-[10px] bg-[var(--brand)] text-white text-xs pointer-coarse:text-sm font-medium inline-flex items-center gap-1.5 wiki-hover-primary disabled:opacity-60 whitespace-nowrap"
          >
            <FilePlus2 className="w-3.5 h-3.5" />
            <span>{creating ? '创建中...' : '套用并开始编写'}</span>
          </button>
        </div>
      </div>
    </div>
  )

  return typeof document !== 'undefined'
    ? createPortal(modalNode, document.body)
    : modalNode
}
