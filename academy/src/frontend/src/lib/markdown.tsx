import type { ReactNode } from 'react'

/**
 * 零依赖轻量安全 Markdown 渲染器（不注入 dangerouslySetInnerHTML，彻底免疫 XSS）：
 * 支持标题（# / ## / ###）、无序/有序列表、引用块（>）、行内加粗（**text**）与行内代码（`code`）。
 */
function renderInline(text: string): Array<ReactNode> {
  const nodes: Array<ReactNode> = []
  const regex = /(\*\*[^*]+\*\*|`[^`]+`)/g
  let lastIndex = 0
  let match: RegExpExecArray | null
  let k = 0
  while ((match = regex.exec(text)) !== null) {
    if (match.index > lastIndex) {
      nodes.push(text.slice(lastIndex, match.index))
    }
    const token = match[0]
    if (token.startsWith('**') && token.endsWith('**')) {
      nodes.push(
        <strong key={k++} className="font-semibold text-[var(--text)]">
          {token.slice(2, -2)}
        </strong>,
      )
    } else if (token.startsWith('`') && token.endsWith('`')) {
      nodes.push(
        <code
          key={k++}
          className="rounded bg-[var(--fill)] px-1.5 py-0.5 font-mono text-[12px] text-[var(--primary-text)]"
        >
          {token.slice(1, -1)}
        </code>,
      )
    }
    lastIndex = match.index + token.length
  }
  if (lastIndex < text.length) {
    nodes.push(text.slice(lastIndex))
  }
  return nodes
}

export function SafeMarkdown({ content }: { content: string }) {
  const lines = content.replace(/\r\n?/g, '\n').split('\n')
  const blocks: Array<ReactNode> = []
  let listItems: Array<string> = []
  let listType: 'ul' | 'ol' | null = null
  let key = 0

  const flushList = () => {
    if (listItems.length === 0) return
    if (listType === 'ol') {
      blocks.push(
        <ol
          key={key++}
          className="my-2 list-decimal space-y-1.5 pl-5 text-[14px] leading-relaxed text-[var(--text-2)]"
        >
          {listItems.map((it, idx) => (
            <li key={idx}>{renderInline(it)}</li>
          ))}
        </ol>,
      )
    } else {
      blocks.push(
        <ul
          key={key++}
          className="my-2 list-disc space-y-1.5 pl-5 text-[14px] leading-relaxed text-[var(--text-2)]"
        >
          {listItems.map((it, idx) => (
            <li key={idx}>{renderInline(it)}</li>
          ))}
        </ul>,
      )
    }
    listItems = []
    listType = null
  }

  for (const rawLine of lines) {
    const line = rawLine.trim()
    if (!line) {
      flushList()
      continue
    }
    if (line.startsWith('### ')) {
      flushList()
      blocks.push(
        <h3
          key={key++}
          className="mt-4 mb-1.5 text-[15px] font-semibold text-[var(--text)]"
        >
          {renderInline(line.slice(4))}
        </h3>,
      )
    } else if (line.startsWith('## ')) {
      flushList()
      blocks.push(
        <h2
          key={key++}
          className="mt-5 mb-2 text-[17px] font-semibold text-[var(--text)]"
        >
          {renderInline(line.slice(3))}
        </h2>,
      )
    } else if (line.startsWith('# ')) {
      flushList()
      blocks.push(
        <h1
          key={key++}
          className="mt-4 mb-2 text-[19px] font-bold text-[var(--text)]"
        >
          {renderInline(line.slice(2))}
        </h1>,
      )
    } else if (line.startsWith('> ')) {
      flushList()
      blocks.push(
        <blockquote
          key={key++}
          className="my-3 rounded-xl border-l-3 border-[var(--brand)] bg-[var(--primary-soft)] px-3.5 py-2.5 text-[13px] leading-relaxed text-[var(--text)]"
        >
          {renderInline(line.slice(2))}
        </blockquote>,
      )
    } else if (/^[-*]\s+/.test(line)) {
      if (listType === 'ol') flushList()
      listType = 'ul'
      listItems.push(line.replace(/^[-*]\s+/, ''))
    } else if (/^\d+\.\s+/.test(line)) {
      if (listType === 'ul') flushList()
      listType = 'ol'
      listItems.push(line.replace(/^\d+\.\s+/, ''))
    } else {
      flushList()
      blocks.push(
        <p
          key={key++}
          className="my-2 text-[14px] leading-7 text-[var(--text-2)]"
        >
          {renderInline(line)}
        </p>,
      )
    }
  }
  flushList()

  return <div className="space-y-1">{blocks}</div>
}
