import { Fragment, useMemo, useState } from 'react'
import {
  AlertTriangle,
  Check,
  Copy,
  Info,
  Lightbulb,
  OctagonAlert,
} from 'lucide-react'
import { copyToClipboard } from '@/lib/dootask'
import {
  parseMarkdown,
  type BlockNode,
  type InlineToken,
} from '@/lib/markdown'

function renderInline(tokens: Array<InlineToken>, keyPrefix: string): React.ReactNode {
  return tokens.map((tok, idx) => {
    const key = `${keyPrefix}-${idx}`
    switch (tok.type) {
      case 'text':
        return <Fragment key={key}>{tok.text}</Fragment>
      case 'bold':
        return (
          <strong key={key} className="font-semibold">
            {renderInline(tok.children, key)}
          </strong>
        )
      case 'italic':
        return <em key={key}>{renderInline(tok.children, key)}</em>
      case 'strike':
        return (
          <del key={key} className="text-[var(--text-3)]">
            {renderInline(tok.children, key)}
          </del>
        )
      case 'code':
        return (
          <code key={key} className="wiki-md-code">
            {tok.code}
          </code>
        )
      case 'link': {
        const isExternal =
          tok.href.startsWith('http://') || tok.href.startsWith('https://')
        return (
          <a
            key={key}
            href={tok.href}
            className="wiki-md-link"
            target={isExternal ? '_blank' : undefined}
            rel={isExternal ? 'noopener noreferrer nofollow' : undefined}
          >
            {tok.label}
          </a>
        )
      }
      case 'image':
        return (
          <img
            key={key}
            src={tok.src}
            alt={tok.alt}
            loading="lazy"
            className="wiki-md-img"
          />
        )
    }
  })
}

function CodeBlock({ lang, code }: { lang: string; code: string }) {
  const [copied, setCopied] = useState(false)
  const handleCopy = async () => {
    const ok = await copyToClipboard(code)
    if (ok) {
      setCopied(true)
      setTimeout(() => setCopied(false), 1600)
    }
  }
  return (
    <div className="relative group my-3">
      <div className="absolute right-2.5 top-2 flex items-center gap-1.5 opacity-80 group-hover:opacity-100 transition-opacity wiki-no-print">
        {lang && (
          <span className="text-[11px] font-mono text-[var(--text-3)] px-1.5 py-0.5 rounded bg-[var(--fill)]">
            {lang}
          </span>
        )}
        <button
          type="button"
          onClick={handleCopy}
          className="h-6 px-2 rounded-md bg-[var(--block)] border border-[var(--separator)] text-[11px] text-[var(--text-2)] hover:text-[var(--text)] inline-flex items-center gap-1"
          title="复制代码"
        >
          {copied ? (
            <Check className="w-3 h-3 text-[var(--primary-text)]" />
          ) : (
            <Copy className="w-3 h-3" />
          )}
          <span>{copied ? '已复制' : '复制'}</span>
        </button>
      </div>
      <pre className="wiki-md-pre">
        <code>{code}</code>
      </pre>
    </div>
  )
}

const CALLOUT_META = {
  info: { label: '信息', Icon: Info, color: 'text-[var(--info-text)]' },
  tip: { label: '提示', Icon: Lightbulb, color: 'text-[var(--primary-text)]' },
  warning: {
    label: '注意',
    Icon: AlertTriangle,
    color: 'text-[var(--warning-text)]',
  },
  danger: {
    label: '风险告警',
    Icon: OctagonAlert,
    color: 'text-[var(--danger-text)]',
  },
} as const

function renderBlock(block: BlockNode, idx: number): React.ReactNode {
  const key = `blk-${idx}`
  switch (block.type) {
    case 'heading': {
      const content = renderInline(block.tokens, key)
      if (block.level === 1) {
        return (
          <h1 key={key} id={block.id} className="wiki-md-h1">
            {content}
          </h1>
        )
      }
      if (block.level === 2) {
        return (
          <h2 key={key} id={block.id} className="wiki-md-h2">
            {content}
          </h2>
        )
      }
      if (block.level === 3) {
        return (
          <h3 key={key} id={block.id} className="wiki-md-h3">
            {content}
          </h3>
        )
      }
      return (
        <h4 key={key} id={block.id} className="wiki-md-h4">
          {content}
        </h4>
      )
    }
    case 'paragraph':
      return (
        <p key={key} className="wiki-md-p whitespace-pre-wrap">
          {renderInline(block.tokens, key)}
        </p>
      )
    case 'code':
      return <CodeBlock key={key} lang={block.lang} code={block.code} />
    case 'hr':
      return <hr key={key} className="wiki-md-hr" />
    case 'blockquote':
      return (
        <blockquote key={key} className="wiki-md-quote space-y-1">
          {block.lines.map((line, li) => (
            <div key={`${key}-q-${li}`}>
              {renderInline(line, `${key}-q-${li}`)}
            </div>
          ))}
        </blockquote>
      )
    case 'callout': {
      const meta = CALLOUT_META[block.kind]
      const Icon = meta.Icon
      return (
        <div key={key} className="wiki-md-callout" data-kind={block.kind}>
          <div
            className={`flex items-center gap-1.5 text-xs font-semibold mb-1 ${meta.color}`}
          >
            <Icon className="w-3.5 h-3.5 shrink-0" />
            <span>{block.title || meta.label}</span>
          </div>
          <div className="space-y-1 text-[13.5px] leading-relaxed">
            {block.lines.map((line, li) => (
              <div key={`${key}-c-${li}`}>
                {renderInline(line, `${key}-c-${li}`)}
              </div>
            ))}
          </div>
        </div>
      )
    }
    case 'list': {
      const ListTag = block.ordered ? 'ol' : 'ul'
      return (
        <ListTag
          key={key}
          className={block.ordered ? 'wiki-md-ol' : 'wiki-md-ul'}
        >
          {block.items.map((item, ii) =>
            item.checked !== undefined ? (
              <li key={`${key}-li-${ii}`} className="wiki-md-task">
                <span
                  aria-hidden="true"
                  className={`mt-1 w-4 h-4 rounded flex items-center justify-center shrink-0 border ${
                    item.checked
                      ? 'bg-[var(--brand)] border-[var(--brand)] text-white'
                      : 'border-[var(--fill-strong)] bg-[var(--block)]'
                  }`}
                >
                  {item.checked && <Check className="w-3 h-3 stroke-[2.5]" />}
                </span>
                <span
                  className={
                    item.checked ? 'line-through text-[var(--text-3)]' : ''
                  }
                >
                  {renderInline(item.tokens, `${key}-li-${ii}`)}
                </span>
              </li>
            ) : (
              <li key={`${key}-li-${ii}`}>
                {renderInline(item.tokens, `${key}-li-${ii}`)}
              </li>
            ),
          )}
        </ListTag>
      )
    }
    case 'table':
      return (
        <div key={key} className="wiki-md-table-wrap">
          <table className="wiki-md-table">
            <thead>
              <tr>
                {block.headers.map((h, hi) => (
                  <th key={`${key}-th-${hi}`}>
                    {renderInline(h, `${key}-th-${hi}`)}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {block.rows.map((row, ri) => (
                <tr key={`${key}-tr-${ri}`}>
                  {row.map((cell, ci) => (
                    <td key={`${key}-td-${ri}-${ci}`}>
                      {renderInline(cell, `${key}-td-${ri}-${ci}`)}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )
  }
}

export function MarkdownView({
  content,
  className = '',
}: {
  content: string
  className?: string
}) {
  const { blocks } = useMemo(() => parseMarkdown(content || ''), [content])

  if (!content.trim()) {
    return (
      <div className="py-10 text-center text-sm text-[var(--text-3)]">
        暂无正文内容
      </div>
    )
  }

  return (
    <div className={`wiki-md ${className}`}>
      {blocks.map((blk, i) => renderBlock(blk, i))}
    </div>
  )
}
