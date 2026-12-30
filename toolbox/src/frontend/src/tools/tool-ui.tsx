import { useRef } from 'react'
import { Check, Copy, Download, Upload } from 'lucide-react'
import { copyToClipboard, showToast } from '@/lib/dootask'
import { useI18n } from '@/lib/i18n'

export function ToolBlock({
  title,
  extra,
  children,
  className = '',
}: {
  title?: React.ReactNode
  extra?: React.ReactNode
  children: React.ReactNode
  className?: string
}) {
  return (
    <section
      className={`rounded-2xl bg-[var(--block)] p-4 md:p-5 ${className}`}
    >
      {(title || extra) && (
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          {title && (
            <h3 className="text-[13px] font-semibold text-[var(--text)]">
              {title}
            </h3>
          )}
          {extra && <div className="flex flex-wrap items-center gap-1.5">{extra}</div>}
        </div>
      )}
      {children}
    </section>
  )
}

export function SegmentedTabs<T extends string>({
  value,
  onChange,
  options,
  className = '',
}: {
  value: T
  onChange: (v: T) => void
  options: Array<{ value: T; label: string }>
  className?: string
}) {
  return (
    <div
      className={`inline-flex rounded-[12px] bg-[var(--fill)] p-0.5 ${className}`}
    >
      {options.map((opt) => (
        <button
          key={opt.value}
          type="button"
          onClick={() => onChange(opt.value)}
          className={`inline-flex h-[28px] shrink-0 items-center justify-center rounded-[10px] px-3 text-xs font-medium whitespace-nowrap transition-colors ${
            value === opt.value
              ? 'bg-[var(--segment)] text-[var(--text)]'
              : 'text-[var(--text-2)] hover:text-[var(--text)]'
          }`}
          style={
            value === opt.value
              ? { boxShadow: 'var(--segment-shadow)' }
              : undefined
          }
        >
          {opt.label}
        </button>
      ))}
    </div>
  )
}

export function CopyBtn({
  text,
  label,
  copied,
  onCopied,
}: {
  text: string
  label?: string
  copied?: boolean
  onCopied?: () => void
}) {
  const { t } = useI18n()
  const displayLabel = label ?? t('复制', 'Copy')
  return (
    <button
      type="button"
      disabled={!text}
      onClick={async () => {
        const ok = await copyToClipboard(text)
        if (ok) {
          onCopied?.()
          void showToast('success', t('已复制', 'Copied'))
        }
      }}
      className="inline-flex h-8 shrink-0 items-center justify-center gap-1.5 whitespace-nowrap rounded-lg bg-[var(--fill-button)] px-2.5 text-xs font-medium text-[var(--text)] tb-hover-fill transition-colors disabled:opacity-40"
      aria-label={displayLabel || t('复制', 'Copy')}
    >
      {copied ? (
        <Check className="h-3.5 w-3.5 shrink-0 text-[var(--primary-text)]" />
      ) : (
        <Copy className="h-3.5 w-3.5 shrink-0" />
      )}
      {displayLabel !== '' && <span>{displayLabel}</span>}
    </button>
  )
}

export function ActionBtn({
  onClick,
  children,
  variant = 'secondary',
  disabled = false,
  className = '',
}: {
  onClick: () => void
  children: React.ReactNode
  variant?: 'primary' | 'secondary' | 'ghost'
  disabled?: boolean
  className?: string
}) {
  const base =
    variant === 'primary'
      ? 'bg-[var(--brand)] text-white tb-hover-primary'
      : variant === 'ghost'
        ? 'bg-transparent text-[var(--text-2)] tb-hover-fill hover:text-[var(--text)]'
        : 'bg-[var(--fill-button)] text-[var(--text)] tb-hover-fill'
  return (
    <button
      type="button"
      disabled={disabled}
      onClick={onClick}
      className={`inline-flex h-10 md:h-8 pointer-coarse:h-10 shrink-0 items-center justify-center gap-1.5 whitespace-nowrap rounded-lg px-3 text-xs font-medium transition-colors disabled:opacity-45 ${base} ${className}`}
    >
      {children}
    </button>
  )
}

export function FileDropZone({
  accept,
  multiple = false,
  label,
  hint,
  onFiles,
}: {
  accept?: string
  multiple?: boolean
  label: string
  hint?: string
  onFiles: (files: Array<File>) => void
}) {
  const inputRef = useRef<HTMLInputElement | null>(null)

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
        e.stopPropagation()
      }}
      onDrop={(e) => {
        e.preventDefault()
        e.stopPropagation()
        const files = Array.from(e.dataTransfer.files || [])
        if (files.length > 0) onFiles(files)
      }}
      className="flex cursor-pointer flex-col items-center justify-center gap-2 rounded-xl border border-dashed border-[var(--fill-strong)] bg-[var(--block-2)] px-4 py-8 text-center transition-colors hover:border-[var(--brand)] hover:bg-[var(--primary-soft)]"
    >
      <input
        ref={inputRef}
        type="file"
        accept={accept}
        multiple={multiple}
        className="hidden"
        onChange={(e) => {
          const files = Array.from(e.target.files || [])
          if (files.length > 0) onFiles(files)
          e.target.value = ''
        }}
      />
      <Upload className="h-6 w-6 text-[var(--primary-text)]" />
      <span className="text-sm font-medium text-[var(--text)]">{label}</span>
      {hint && <span className="text-xs text-[var(--text-3)]">{hint}</span>}
    </div>
  )
}

export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes < 0) return '0 B'
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`
}

export function DownloadIconLabel({ label }: { label: string }) {
  return (
    <>
      <Download className="h-3.5 w-3.5" />
      <span>{label}</span>
    </>
  )
}
