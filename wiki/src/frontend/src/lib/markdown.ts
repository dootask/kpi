export interface TocItem {
  id: string
  level: number
  text: string
}

export type InlineToken =
  | { type: 'text'; text: string }
  | { type: 'bold'; children: Array<InlineToken> }
  | { type: 'italic'; children: Array<InlineToken> }
  | { type: 'strike'; children: Array<InlineToken> }
  | { type: 'code'; code: string }
  | { type: 'link'; label: string; href: string }
  | { type: 'image'; alt: string; src: string }

export type BlockNode =
  | { type: 'heading'; level: number; id: string; text: string; tokens: Array<InlineToken> }
  | { type: 'paragraph'; tokens: Array<InlineToken> }
  | { type: 'code'; lang: string; code: string }
  | { type: 'hr' }
  | { type: 'blockquote'; lines: Array<Array<InlineToken>> }
  | { type: 'callout'; kind: 'info' | 'tip' | 'warning' | 'danger'; title?: string; lines: Array<Array<InlineToken>> }
  | { type: 'list'; ordered: boolean; items: Array<{ checked?: boolean; tokens: Array<InlineToken> }> }
  | { type: 'table'; headers: Array<Array<InlineToken>>; rows: Array<Array<Array<InlineToken>>> }

/**
 * 严禁 javascript: / vbscript: / data:text/html / data:image/svg 等危险协议（防 XSS）。
 */
export function sanitizeUrl(raw: string, allowDataImage = false): string | null {
  const trimmed = raw.trim()
  if (!trimmed) return null
  // 去除控制字符和空白后再判断协议
  const normalized = trimmed.replace(/[\u0000-\u0020]+/g, '').toLowerCase()
  if (
    normalized.startsWith('javascript:') ||
    normalized.startsWith('vbscript:') ||
    normalized.startsWith('file:')
  ) {
    return null
  }
  if (normalized.startsWith('data:')) {
    if (
      allowDataImage &&
      (normalized.startsWith('data:image/png;') ||
        normalized.startsWith('data:image/jpeg;') ||
        normalized.startsWith('data:image/gif;') ||
        normalized.startsWith('data:image/webp;'))
    ) {
      return trimmed
    }
    return null
  }
  if (
    trimmed.startsWith('http://') ||
    trimmed.startsWith('https://') ||
    trimmed.startsWith('mailto:') ||
    trimmed.startsWith('/') ||
    trimmed.startsWith('#') ||
    trimmed.startsWith('./')
  ) {
    return trimmed
  }
  return null
}

function makeHeadingId(text: string, used: Map<string, number>): string {
  const base =
    text
      .trim()
      .toLowerCase()
      .replace(/[^\u4e00-\u9fffa-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '') || 'section'
  const count = used.get(base) ?? 0
  used.set(base, count + 1)
  return count === 0 ? `h-${base}` : `h-${base}-${count + 1}`
}

export function parseInline(text: string): Array<InlineToken> {
  const out: Array<InlineToken> = []
  let i = 0
  const len = text.length

  const pushText = (s: string) => {
    if (!s) return
    const last = out[out.length - 1]
    if (last && last.type === 'text') {
      last.text += s
    } else {
      out.push({ type: 'text', text: s })
    }
  }

  while (i < len) {
    // Inline code `...`
    if (text[i] === '`') {
      const end = text.indexOf('`', i + 1)
      if (end > i) {
        out.push({ type: 'code', code: text.slice(i + 1, end) })
        i = end + 1
        continue
      }
    }

    // Image ![alt](src)
    if (text[i] === '!' && text[i + 1] === '[') {
      const closeBracket = text.indexOf(']', i + 2)
      if (closeBracket > i && text[closeBracket + 1] === '(') {
        const closeParen = text.indexOf(')', closeBracket + 2)
        if (closeParen > closeBracket) {
          const alt = text.slice(i + 2, closeBracket)
          const rawSrc = text.slice(closeBracket + 2, closeParen)
          const safe = sanitizeUrl(rawSrc, true)
          if (safe) {
            out.push({ type: 'image', alt, src: safe })
          } else {
            pushText(`[已拦截不安全图片: ${alt}]`)
          }
          i = closeParen + 1
          continue
        }
      }
    }

    // Link [label](href)
    if (text[i] === '[') {
      const closeBracket = text.indexOf(']', i + 1)
      if (closeBracket > i && text[closeBracket + 1] === '(') {
        const closeParen = text.indexOf(')', closeBracket + 2)
        if (closeParen > closeBracket) {
          const label = text.slice(i + 1, closeBracket)
          const rawHref = text.slice(closeBracket + 2, closeParen)
          const safe = sanitizeUrl(rawHref, false)
          if (safe) {
            out.push({ type: 'link', label, href: safe })
          } else {
            pushText(label)
          }
          i = closeParen + 1
          continue
        }
      }
    }

    // Bold **...**
    if (text[i] === '*' && text[i + 1] === '*') {
      const end = text.indexOf('**', i + 2)
      if (end > i + 2) {
        out.push({ type: 'bold', children: parseInline(text.slice(i + 2, end)) })
        i = end + 2
        continue
      }
    }

    // Strikethrough ~~...~~
    if (text[i] === '~' && text[i + 1] === '~') {
      const end = text.indexOf('~~', i + 2)
      if (end > i + 2) {
        out.push({
          type: 'strike',
          children: parseInline(text.slice(i + 2, end)),
        })
        i = end + 2
        continue
      }
    }

    // Italic *...*
    if (text[i] === '*' && text[i + 1] !== '*' && text[i + 1] !== ' ') {
      const end = text.indexOf('*', i + 1)
      if (end > i + 1 && text[end - 1] !== ' ') {
        out.push({
          type: 'italic',
          children: parseInline(text.slice(i + 1, end)),
        })
        i = end + 1
        continue
      }
    }

    pushText(text[i])
    i += 1
  }

  return out
}

function splitTableRow(line: string): Array<string> {
  const trimmed = line.trim().replace(/^\|/, '').replace(/\|$/, '')
  return trimmed.split('|').map((c) => c.trim())
}

function isTableSeparator(line: string): boolean {
  const trimmed = line.trim()
  if (!trimmed.includes('|') || !trimmed.includes('-')) return false
  const cells = splitTableRow(trimmed)
  return cells.length > 0 && cells.every((c) => /^:?-{3,}:?$/.test(c))
}

export function parseMarkdown(md: string): {
  blocks: Array<BlockNode>
  toc: Array<TocItem>
} {
  const lines = md.replace(/\r\n?/g, '\n').split('\n')
  const blocks: Array<BlockNode> = []
  const toc: Array<TocItem> = []
  const usedIds = new Map<string, number>()

  let i = 0
  while (i < lines.length) {
    const line = lines[i]
    const trimmed = line.trim()

    if (!trimmed) {
      i += 1
      continue
    }

    // Fenced code block ```lang
    if (trimmed.startsWith('```')) {
      const lang = trimmed.slice(3).trim()
      const codeLines: Array<string> = []
      i += 1
      while (i < lines.length && !lines[i].trim().startsWith('```')) {
        codeLines.push(lines[i])
        i += 1
      }
      if (i < lines.length) i += 1
      blocks.push({ type: 'code', lang, code: codeLines.join('\n') })
      continue
    }

    // Callout block :::info|tip|warning|danger [optional title]
    const calloutMatch = /^:::(info|tip|warning|danger)(?:\s+(.*))?$/i.exec(
      trimmed,
    )
    if (calloutMatch) {
      const kind = calloutMatch[1].toLowerCase() as
        | 'info'
        | 'tip'
        | 'warning'
        | 'danger'
      const title = calloutMatch[2]?.trim() || undefined
      const bodyLines: Array<Array<InlineToken>> = []
      i += 1
      while (i < lines.length && lines[i].trim() !== ':::') {
        if (lines[i].trim()) {
          bodyLines.push(parseInline(lines[i]))
        }
        i += 1
      }
      if (i < lines.length) i += 1
      blocks.push({ type: 'callout', kind, title, lines: bodyLines })
      continue
    }

    // Horizontal rule --- / ***
    if (/^(-{3,}|\*{3,}|_{3,})$/.test(trimmed)) {
      blocks.push({ type: 'hr' })
      i += 1
      continue
    }

    // Heading #..####
    const headingMatch = /^(#{1,4})\s+(.*)$/.exec(trimmed)
    if (headingMatch) {
      const level = headingMatch[1].length
      const text = headingMatch[2].trim()
      const id = makeHeadingId(text, usedIds)
      if (level <= 3) {
        toc.push({ id, level, text })
      }
      blocks.push({
        type: 'heading',
        level,
        id,
        text,
        tokens: parseInline(text),
      })
      i += 1
      continue
    }

    // Table
    if (
      trimmed.includes('|') &&
      i + 1 < lines.length &&
      isTableSeparator(lines[i + 1])
    ) {
      const headerCells = splitTableRow(trimmed).map(parseInline)
      i += 2
      const rows: Array<Array<Array<InlineToken>>> = []
      while (i < lines.length && lines[i].trim().includes('|')) {
        rows.push(splitTableRow(lines[i]).map(parseInline))
        i += 1
      }
      blocks.push({ type: 'table', headers: headerCells, rows })
      continue
    }

    // Blockquote >
    if (trimmed.startsWith('>')) {
      const qLines: Array<Array<InlineToken>> = []
      while (i < lines.length && lines[i].trim().startsWith('>')) {
        qLines.push(parseInline(lines[i].trim().replace(/^>\s?/, '')))
        i += 1
      }
      blocks.push({ type: 'blockquote', lines: qLines })
      continue
    }

    // Unordered or task list - / *
    if (/^[-*+]\s+/.test(trimmed)) {
      const items: Array<{ checked?: boolean; tokens: Array<InlineToken> }> = []
      while (i < lines.length && /^[-*+]\s+/.test(lines[i].trim())) {
        const rawItem = lines[i].trim().replace(/^[-*+]\s+/, '')
        const taskMatch = /^\[([ xX])\]\s+(.*)$/.exec(rawItem)
        if (taskMatch) {
          items.push({
            checked: taskMatch[1].toLowerCase() === 'x',
            tokens: parseInline(taskMatch[2]),
          })
        } else {
          items.push({ tokens: parseInline(rawItem) })
        }
        i += 1
      }
      blocks.push({ type: 'list', ordered: false, items })
      continue
    }

    // Ordered list 1.
    if (/^\d+\.\s+/.test(trimmed)) {
      const items: Array<{ checked?: boolean; tokens: Array<InlineToken> }> = []
      while (i < lines.length && /^\d+\.\s+/.test(lines[i].trim())) {
        const rawItem = lines[i].trim().replace(/^\d+\.\s+/, '')
        items.push({ tokens: parseInline(rawItem) })
        i += 1
      }
      blocks.push({ type: 'list', ordered: true, items })
      continue
    }

    // Paragraph (consume consecutive plain text lines)
    const paraLines: Array<string> = []
    while (
      i < lines.length &&
      lines[i].trim() &&
      !lines[i].trim().startsWith('#') &&
      !lines[i].trim().startsWith('```') &&
      !lines[i].trim().startsWith(':::') &&
      !lines[i].trim().startsWith('>') &&
      !/^[-*+]\s+/.test(lines[i].trim()) &&
      !/^\d+\.\s+/.test(lines[i].trim()) &&
      !/^(-{3,}|\*{3,}|_{3,})$/.test(lines[i].trim()) &&
      !(
        lines[i].trim().includes('|') &&
        i + 1 < lines.length &&
        isTableSeparator(lines[i + 1])
      )
    ) {
      paraLines.push(lines[i])
      i += 1
    }
    blocks.push({
      type: 'paragraph',
      tokens: parseInline(paraLines.join('\n')),
    })
  }

  return { blocks, toc }
}
