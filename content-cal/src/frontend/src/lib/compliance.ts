import type {
  ChannelRecord,
  ComplianceMatch,
  SensitiveWordRecord,
} from '@/lib/types'

export interface HighlightSegment {
  text: string
  word?: SensitiveWordRecord
}

function escapeRegExp(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

export function scanLocalCompliance(
  title: string,
  summary: string,
  body: string,
  words: Array<SensitiveWordRecord>,
): {
  passed: boolean
  highCount: number
  mediumCount: number
  matches: Array<ComplianceMatch>
} {
  const matches: Array<ComplianceMatch> = []
  let highCount = 0
  let mediumCount = 0

  for (const w of words) {
    const clean = w.word.trim()
    if (!clean) continue
    const re = new RegExp(escapeRegExp(clean), 'gi')
    const cTitle = (title.match(re) ?? []).length
    const cSummary = (summary.match(re) ?? []).length
    const cBody = (body.match(re) ?? []).length
    const total = cTitle + cSummary + cBody
    if (total > 0) {
      const fields: Array<'title' | 'summary' | 'body'> = []
      if (cTitle > 0) fields.push('title')
      if (cSummary > 0) fields.push('summary')
      if (cBody > 0) fields.push('body')
      if (w.severity === 'high') highCount += total
      else mediumCount += total
      matches.push({
        wordId: w.id,
        word: w.word,
        severity: w.severity,
        category: w.category,
        suggestion: w.suggestion,
        count: total,
        fields,
      })
    }
  }

  matches.sort((a, b) => {
    if (a.severity !== b.severity) return a.severity === 'high' ? -1 : 1
    return b.count - a.count
  })

  return {
    passed: highCount === 0,
    highCount,
    mediumCount,
    matches,
  }
}

export function segmentTextBySensitiveWords(
  text: string,
  words: Array<SensitiveWordRecord>,
): Array<HighlightSegment> {
  if (!text) return []
  const valid = words
    .filter((w) => w.word.trim().length > 0)
    .slice()
    .sort((a, b) => b.word.length - a.word.length)
  if (valid.length === 0) return [{ text }]

  const pattern = new RegExp(
    `(${valid.map((w) => escapeRegExp(w.word.trim())).join('|')})`,
    'gi',
  )
  const wordByLower = new Map<string, SensitiveWordRecord>()
  for (const w of valid) {
    wordByLower.set(w.word.trim().toLowerCase(), w)
  }

  const parts = text.split(pattern)
  const segments: Array<HighlightSegment> = []
  for (const part of parts) {
    if (!part) continue
    const hit = wordByLower.get(part.toLowerCase())
    if (hit) {
      segments.push({ text: part, word: hit })
    } else {
      segments.push({ text: part })
    }
  }
  return segments
}

export function replaceSensitiveTerm(
  text: string,
  word: string,
  replacement: string,
): string {
  if (!text || !word.trim()) return text
  const re = new RegExp(escapeRegExp(word.trim()), 'gi')
  return text.replace(re, replacement)
}

export interface CopyLengthAnalysis {
  titleLen: number
  bodyCharsNoSpace: number
  cnChars: number
  readMinutes: number
  speakSeconds: number
  hasVideoChannel: boolean
  hasXhsChannel: boolean
  hasWechatChannel: boolean
  hasBlogChannel: boolean
  xhsTitleOver: boolean
  xhsBodyOver: boolean
}

export function analyzeCopyLength(
  title: string,
  body: string,
  selectedChannelIds: Array<string>,
  channels: Array<ChannelRecord>,
): CopyLengthAnalysis {
  const titleLen = title.trim().length
  const bodyNoSpace = body.replace(/\s+/g, '')
  const bodyCharsNoSpace = bodyNoSpace.length
  const cnMatches = body.match(/[\u4e00-\u9fff]/g)
  const cnChars = cnMatches ? cnMatches.length : 0
  const readMinutes = Math.max(1, Math.ceil(bodyCharsNoSpace / 400))
  // Spoken video script pace ~270 chars/min = 4.5 chars/sec
  const speakSeconds = Math.round((bodyCharsNoSpace / 270) * 60)

  const selectedTypes = new Set<string>()
  for (const cid of selectedChannelIds) {
    const ch = channels.find((c) => c.id === cid)
    if (ch) selectedTypes.add(ch.platformType)
  }

  const hasXhsChannel = selectedTypes.has('xiaohongshu')
  const hasVideoChannel =
    selectedTypes.has('douyin') ||
    selectedTypes.has('video_account') ||
    selectedTypes.has('bilibili')
  const hasWechatChannel = selectedTypes.has('wechat_mp')
  const hasBlogChannel = selectedTypes.has('blog')

  return {
    titleLen,
    bodyCharsNoSpace,
    cnChars,
    readMinutes,
    speakSeconds,
    hasVideoChannel,
    hasXhsChannel,
    hasWechatChannel,
    hasBlogChannel,
    xhsTitleOver: hasXhsChannel && titleLen > 20,
    xhsBodyOver: hasXhsChannel && bodyCharsNoSpace > 1000,
  }
}
