import { clsx, type ClassValue } from 'clsx'
import { twMerge } from 'tailwind-merge'

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs))
}

export function extractHostname(rawUrl: string): string {
  try {
    const u = new URL(rawUrl)
    return u.hostname.replace(/^www\./i, '')
  } catch {
    return rawUrl
  }
}

export function formatRelativeTime(iso: string, locale: 'zh' | 'en'): string {
  if (!iso) return ''
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return ''
  const diffSec = Math.floor((Date.now() - d.getTime()) / 1000)
  if (diffSec < 60) return locale === 'en' ? 'Just now' : '刚刚'
  const diffMin = Math.floor(diffSec / 60)
  if (diffMin < 60)
    return locale === 'en' ? `${diffMin}m ago` : `${diffMin} 分钟前`
  const diffHour = Math.floor(diffMin / 60)
  if (diffHour < 24)
    return locale === 'en' ? `${diffHour}h ago` : `${diffHour} 小时前`
  const diffDay = Math.floor(diffHour / 24)
  if (diffDay < 30)
    return locale === 'en' ? `${diffDay}d ago` : `${diffDay} 天前`
  return d.toLocaleDateString(locale === 'en' ? 'en-US' : 'zh-CN', {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
  })
}

export function getAccentClasses(color: string): {
  bgSoft: string
  text: string
  dot: string
} {
  switch (color) {
    case 'info':
      return {
        bgSoft: 'bg-[var(--info-soft)]',
        text: 'text-[var(--info-text)]',
        dot: 'bg-[var(--info)]',
      }
    case 'warning':
      return {
        bgSoft: 'bg-[var(--warning-soft)]',
        text: 'text-[var(--warning-text)]',
        dot: 'bg-[var(--warning)]',
      }
    case 'danger':
      return {
        bgSoft: 'bg-[var(--danger-soft)]',
        text: 'text-[var(--danger-text)]',
        dot: 'bg-[var(--danger)]',
      }
    case 'violet':
      return {
        bgSoft: 'bg-[var(--violet-soft)]',
        text: 'text-[var(--violet-text)]',
        dot: 'bg-[var(--violet)]',
      }
    case 'cyan':
      return {
        bgSoft: 'bg-[var(--cyan-soft)]',
        text: 'text-[var(--cyan-text)]',
        dot: 'bg-[var(--cyan)]',
      }
    default:
      return {
        bgSoft: 'bg-[var(--primary-soft)]',
        text: 'text-[var(--primary-text)]',
        dot: 'bg-[var(--brand)]',
      }
  }
}
