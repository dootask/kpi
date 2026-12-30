import { type ClassValue, clsx } from 'clsx'
import { twMerge } from 'tailwind-merge'

export function cn(...inputs: ClassValue[]): string {
  return twMerge(clsx(inputs))
}

export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B'
  const units = ['B', 'KB', 'MB', 'GB']
  let idx = 0
  let value = bytes
  while (value >= 1024 && idx < units.length - 1) {
    value /= 1024
    idx += 1
  }
  const decimals = idx === 0 ? 0 : value >= 100 ? 0 : value >= 10 ? 1 : 2
  return `${value.toFixed(decimals)} ${units[idx]}`
}

export function formatDuration(ms: number): string {
  if (!Number.isFinite(ms) || ms < 0) return '0 ms'
  if (ms < 1000) return `${Math.round(ms)} ms`
  return `${(ms / 1000).toFixed(2)} s`
}

export function downloadBlob(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = filename
  a.style.display = 'none'
  document.body.appendChild(a)
  a.click()
  window.setTimeout(() => {
    document.body.removeChild(a)
    URL.revokeObjectURL(url)
  }, 1500)
}

export function stripPdfExt(name: string): string {
  return name.replace(/\.pdf$/i, '') || 'document'
}

export interface ParsedPageRanges {
  pages: number[] // 1-based page numbers in requested order
  error?: 'empty' | 'syntax' | 'out_of_range'
}

export function parsePageRanges(
  raw: string,
  totalPages: number,
): ParsedPageRanges {
  const normalized = raw.replace(/，/g, ',').replace(/～|~/g, '-').trim()
  if (!normalized) {
    return { pages: [], error: 'empty' }
  }
  const parts = normalized
    .split(',')
    .map((p) => p.trim())
    .filter(Boolean)
  if (parts.length === 0) {
    return { pages: [], error: 'empty' }
  }

  const result: number[] = []
  for (const part of parts) {
    if (/^\d+$/.test(part)) {
      const n = Number.parseInt(part, 10)
      if (n < 1 || n > totalPages) {
        return { pages: [], error: 'out_of_range' }
      }
      result.push(n)
      continue
    }
    const match = part.match(/^(\d+)\s*-\s*(\d+)$/)
    if (!match) {
      return { pages: [], error: 'syntax' }
    }
    const start = Number.parseInt(match[1], 10)
    const end = Number.parseInt(match[2], 10)
    if (start < 1 || end < 1 || start > totalPages || end > totalPages) {
      return { pages: [], error: 'out_of_range' }
    }
    if (start <= end) {
      for (let p = start; p <= end; p += 1) result.push(p)
    } else {
      for (let p = start; p >= end; p -= 1) result.push(p)
    }
  }
  return { pages: result }
}
