import { clsx, type ClassValue } from 'clsx'
import { twMerge } from 'tailwind-merge'

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs))
}

export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B'
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`
}

export function formatTimeShort(iso?: string): string {
  if (!iso) return '—'
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return iso
  return d.toLocaleString(undefined, {
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  })
}

export function methodBadgeClass(method: string): string {
  switch (method.toUpperCase()) {
    case 'GET':
      return 'bg-[var(--primary-soft)] text-[var(--primary-text)]'
    case 'POST':
      return 'bg-[var(--info-soft)] text-[var(--info-text)]'
    case 'PUT':
    case 'PATCH':
      return 'bg-[var(--warning-soft)] text-[var(--warning-text)]'
    case 'DELETE':
      return 'bg-[var(--danger-soft)] text-[var(--danger-text)]'
    default:
      return 'bg-[var(--fill)] text-[var(--text-2)]'
  }
}

export function isWriteMethod(method: string): boolean {
  const m = method.toUpperCase()
  return m === 'POST' || m === 'PUT' || m === 'PATCH' || m === 'DELETE'
}

export function statusCodeBadgeClass(code: number): string {
  if (code >= 200 && code < 300) return 'bg-[var(--primary-soft)] text-[var(--primary-text)]'
  if (code >= 300 && code < 400) return 'bg-[var(--info-soft)] text-[var(--info-text)]'
  if (code >= 400 && code < 500) return 'bg-[var(--warning-soft)] text-[var(--warning-text)]'
  if (code >= 500) return 'bg-[var(--danger-soft)] text-[var(--danger-text)]'
  return 'bg-[var(--fill)] text-[var(--text-2)]'
}
