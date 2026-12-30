import { useRef, useState } from 'react'
import { FileUp } from 'lucide-react'
import { cn } from '@/lib/utils'

interface DropZoneProps {
  accept: string
  multiple?: boolean
  title: string
  hint: string
  buttonLabel: string
  onFiles: (files: File[]) => void
  compact?: boolean
  className?: string
}

export function DropZone({
  accept,
  multiple = false,
  title,
  hint,
  buttonLabel,
  onFiles,
  compact = false,
  className,
}: DropZoneProps) {
  const inputRef = useRef<HTMLInputElement | null>(null)
  const [dragging, setDragging] = useState(false)

  const emitFiles = (list: FileList | null) => {
    if (!list || list.length === 0) return
    onFiles(Array.from(list))
  }

  return (
    <div
      role="button"
      tabIndex={0}
      onClick={() => inputRef.current?.click()}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault()
          inputRef.current?.click()
        }
      }}
      onDragOver={(e) => {
        e.preventDefault()
        setDragging(true)
      }}
      onDragLeave={() => setDragging(false)}
      onDrop={(e) => {
        e.preventDefault()
        setDragging(false)
        emitFiles(e.dataTransfer.files)
      }}
      className={cn(
        'pt-card-hover group relative flex cursor-pointer flex-col items-center justify-center rounded-2xl bg-[var(--block)] text-center transition-all select-none',
        compact ? 'px-5 py-7' : 'px-6 py-12 md:py-16',
        dragging && 'ring-2 ring-inset ring-[var(--brand)] bg-[var(--primary-soft)]',
        className,
      )}
    >
      <input
        ref={inputRef}
        type="file"
        accept={accept}
        multiple={multiple}
        className="hidden"
        onChange={(e) => {
          emitFiles(e.target.files)
          e.target.value = ''
        }}
      />
      <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-[var(--primary-soft)] text-[var(--primary-text)] transition-transform group-hover:scale-105">
        <FileUp className="h-6 w-6" />
      </div>
      <p className="mt-3.5 text-[15px] font-medium text-[var(--text)]">
        {title}
      </p>
      <p className="mt-1 max-w-md text-xs text-[var(--text-3)]">{hint}</p>
      <span className="pt-btn-primary mt-4 pointer-events-none">
        {buttonLabel}
      </span>
    </div>
  )
}
