/**
 * 安全的轻量级 Markdown 转 HTML 渲染器：
 * - 严格转义所有原始 HTML 标签，杜绝 XSS；
 * - 仅允许 http://、https://、mailto: 协议链接；
 * - 支持标题、粗体、斜体、删除线、行内代码、代码块、引用、有序/无序列表、分割线与基础表格。
 */

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;')
}

function sanitizeUrl(raw: string): string | null {
  const trimmed = raw.trim()
  if (
    /^https?:\/\//i.test(trimmed) ||
    /^mailto:/i.test(trimmed) ||
    trimmed.startsWith('/')
  ) {
    return trimmed
  }
  return null
}

function renderInline(raw: string): string {
  const codePlaceholders: Array<string> = []
  let text = escapeHtml(raw).replace(/`([^`]+)`/g, (_m, code: string) => {
    const idx = codePlaceholders.length
    codePlaceholders.push(`<code class="ann-md-code">${code}</code>`)
    return `\u0000CODE${idx}\u0000`
  })

  text = text.replace(
    /\[([^\]]+)\]\(([^)\s]+)\)/g,
    (_m, label: string, url: string) => {
      const safe = sanitizeUrl(url.replace(/&amp;/g, '&'))
      if (!safe) return label
      return `<a href="${escapeHtml(safe)}" target="_blank" rel="noopener noreferrer" class="ann-md-link">${label}</a>`
    },
  )

  text = text.replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>')
  text = text.replace(/__([^_]+)__/g, '<strong>$1</strong>')
  text = text.replace(/(?<!\*)\*([^*]+)\*(?!\*)/g, '<em>$1</em>')
  text = text.replace(/~~([^~]+)~~/g, '<del>$1</del>')

  text = text.replace(/\u0000CODE(\d+)\u0000/g, (_m, idx: string) => {
    return codePlaceholders[Number(idx)] ?? ''
  })

  return text
}

export function renderMarkdownToSafeHtml(markdown: string): string {
  if (!markdown) return ''
  const lines = markdown.replace(/\r\n?/g, '\n').split('\n')
  const out: Array<string> = []

  let i = 0
  while (i < lines.length) {
    const line = lines[i]

    if (/^```/.test(line.trim())) {
      const codeLines: Array<string> = []
      i += 1
      while (i < lines.length && !/^```/.test(lines[i].trim())) {
        codeLines.push(lines[i])
        i += 1
      }
      if (i < lines.length) i += 1
      out.push(
        `<pre class="ann-md-pre"><code>${escapeHtml(codeLines.join('\n'))}</code></pre>`,
      )
      continue
    }

    if (!line.trim()) {
      i += 1
      continue
    }

    if (/^(-{3,}|\*{3,}|_{3,})$/.test(line.trim())) {
      out.push('<hr class="ann-md-hr" />')
      i += 1
      continue
    }

    const heading = /^(#{1,4})\s+(.+)$/.exec(line.trim())
    if (heading) {
      const level = heading[1].length
      out.push(
        `<h${level} class="ann-md-h${level}">${renderInline(heading[2])}</h${level}>`,
      )
      i += 1
      continue
    }

    if (/^>\s?/.test(line.trim())) {
      const quoteLines: Array<string> = []
      while (i < lines.length && /^>\s?/.test(lines[i].trim())) {
        quoteLines.push(lines[i].trim().replace(/^>\s?/, ''))
        i += 1
      }
      out.push(
        `<blockquote class="ann-md-quote">${quoteLines.map((l) => renderInline(l)).join('<br />')}</blockquote>`,
      )
      continue
    }

    if (
      line.includes('|') &&
      i + 1 < lines.length &&
      /^\s*\|?(\s*:?-+:?\s*\|)+\s*:?-+:?\s*\|?\s*$/.test(lines[i + 1])
    ) {
      const parseRow = (row: string) =>
        row
          .trim()
          .replace(/^\|/, '')
          .replace(/\|$/, '')
          .split('|')
          .map((c) => c.trim())
      const headers = parseRow(line)
      i += 2
      const bodyRows: Array<Array<string>> = []
      while (i < lines.length && lines[i].includes('|') && lines[i].trim()) {
        bodyRows.push(parseRow(lines[i]))
        i += 1
      }
      const thead = `<thead><tr>${headers.map((h) => `<th>${renderInline(h)}</th>`).join('')}</tr></thead>`
      const tbody = `<tbody>${bodyRows.map((r) => `<tr>${r.map((c) => `<td>${renderInline(c)}</td>`).join('')}</tr>`).join('')}</tbody>`
      out.push(
        `<div class="ann-md-table-wrap"><table class="ann-md-table">${thead}${tbody}</table></div>`,
      )
      continue
    }

    if (/^\s*[-*+]\s+/.test(line)) {
      const items: Array<string> = []
      while (i < lines.length && /^\s*[-*+]\s+/.test(lines[i])) {
        items.push(lines[i].replace(/^\s*[-*+]\s+/, ''))
        i += 1
      }
      out.push(
        `<ul class="ann-md-ul">${items.map((item) => `<li>${renderInline(item)}</li>`).join('')}</ul>`,
      )
      continue
    }

    if (/^\s*\d+\.\s+/.test(line)) {
      const items: Array<string> = []
      while (i < lines.length && /^\s*\d+\.\s+/.test(lines[i])) {
        items.push(lines[i].replace(/^\s*\d+\.\s+/, ''))
        i += 1
      }
      out.push(
        `<ol class="ann-md-ol">${items.map((item) => `<li>${renderInline(item)}</li>`).join('')}</ol>`,
      )
      continue
    }

    const paraLines: Array<string> = []
    while (
      i < lines.length &&
      lines[i].trim() &&
      !/^```/.test(lines[i].trim()) &&
      !/^(#{1,4})\s+/.test(lines[i].trim()) &&
      !/^>\s?/.test(lines[i].trim()) &&
      !/^\s*[-*+]\s+/.test(lines[i]) &&
      !/^\s*\d+\.\s+/.test(lines[i]) &&
      !/^(-{3,}|\*{3,}|_{3,})$/.test(lines[i].trim())
    ) {
      paraLines.push(lines[i])
      i += 1
    }
    out.push(
      `<p class="ann-md-p">${paraLines.map((l) => renderInline(l)).join('<br />')}</p>`,
    )
  }

  return out.join('\n')
}
