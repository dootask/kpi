import { useEffect, useMemo, useState } from 'react'
import { ArrowLeftRight, Plus, RefreshCw, ShieldAlert, ShieldCheck, Trash2 } from 'lucide-react'
import { AppSelect } from '@/components/AppSelect'
import {
  ActionBtn,
  CopyBtn,
  DownloadIconLabel,
  FileDropZone,
  SegmentedTabs,
  ToolBlock,
  formatBytes,
} from '@/tools/tool-ui'
import { downloadBlob, downloadTextFile, showToast } from '@/lib/dootask'
import { useI18n } from '@/lib/i18n'
import type { ToolRuntimeContext } from '@/lib/types'

// ---- Pure-TS MD5 implementation (RFC 1321) ----
function md5Bytes(input: Uint8Array): string {
  const s = [
    7, 12, 17, 22, 7, 12, 17, 22, 7, 12, 17, 22, 7, 12, 17, 22,
    5, 9, 14, 20, 5, 9, 14, 20, 5, 9, 14, 20, 5, 9, 14, 20,
    4, 11, 16, 23, 4, 11, 16, 23, 4, 11, 16, 23, 4, 11, 16, 23,
    6, 10, 15, 21, 6, 10, 15, 21, 6, 10, 15, 21, 6, 10, 15, 21,
  ]
  const K = new Uint32Array(64)
  for (let i = 0; i < 64; i++) K[i] = Math.floor(Math.abs(Math.sin(i + 1)) * 0x100000000) >>> 0

  const bitLen = input.length * 8
  const paddedLen = (((input.length + 8) >> 6) + 1) * 64
  const msg = new Uint8Array(paddedLen)
  msg.set(input)
  msg[input.length] = 0x80
  const dv = new DataView(msg.buffer)
  dv.setUint32(paddedLen - 8, bitLen >>> 0, true)
  dv.setUint32(paddedLen - 4, Math.floor(bitLen / 0x100000000) >>> 0, true)

  let a0 = 0x67452301
  let b0 = 0xefcdab89
  let c0 = 0x98badcfe
  let d0 = 0x10325476

  for (let off = 0; off < paddedLen; off += 64) {
    const M = new Uint32Array(16)
    for (let j = 0; j < 16; j++) M[j] = dv.getUint32(off + j * 4, true)
    let A = a0, B = b0, C = c0, D = d0
    for (let i = 0; i < 64; i++) {
      let F = 0, g = 0
      if (i < 16) {
        F = (B & C) | (~B & D)
        g = i
      } else if (i < 32) {
        F = (D & B) | (~D & C)
        g = (5 * i + 1) % 16
      } else if (i < 48) {
        F = B ^ C ^ D
        g = (3 * i + 5) % 16
      } else {
        F = C ^ (B | ~D)
        g = (7 * i) % 16
      }
      F = (F + A + K[i] + M[g]) >>> 0
      A = D
      D = C
      C = B
      B = (B + ((F << s[i]) | (F >>> (32 - s[i])))) >>> 0
    }
    a0 = (a0 + A) >>> 0
    b0 = (b0 + B) >>> 0
    c0 = (c0 + C) >>> 0
    d0 = (d0 + D) >>> 0
  }

  const out = new Uint8Array(16)
  const outDv = new DataView(out.buffer)
  outDv.setUint32(0, a0, true)
  outDv.setUint32(4, b0, true)
  outDv.setUint32(8, c0, true)
  outDv.setUint32(12, d0, true)
  return Array.from(out, (b) => b.toString(16).padStart(2, '0')).join('')
}

function bytesToHex(buf: ArrayBuffer): string {
  return Array.from(new Uint8Array(buf), (b) => b.toString(16).padStart(2, '0')).join('')
}

// ============================================================
// 14. JWT 解析与结构检视
// ============================================================
function decodeBase64UrlToUtf8(b64u: string): string {
  const b64 = b64u.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((b64u.length + 3) % 4)
  const bin = atob(b64)
  const bytes = Uint8Array.from(bin, (c) => c.charCodeAt(0))
  return new TextDecoder().decode(bytes)
}

function encodeBase64Url(str: string): string {
  const bytes = new TextEncoder().encode(str)
  let bin = ''
  bytes.forEach((b) => (bin += String.fromCharCode(b)))
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}

function createSampleJwt(): string {
  const now = Math.floor(Date.now() / 1000)
  const h = encodeBase64Url(JSON.stringify({ alg: 'HS256', typ: 'JWT' }))
  const p = encodeBase64Url(
    JSON.stringify({
      sub: '1024',
      name: 'Workspace Member',
      role: 'engineer',
      iat: now - 300,
      exp: now + 3600,
    }),
  )
  return `${h}.${p}.demo_signature_placeholder_not_verified`
}

export function JwtInspectorTool({ ctx }: { ctx: ToolRuntimeContext }) {
  const { t } = useI18n()
  const [token, setToken] = useState(() => createSampleJwt())

  useEffect(() => {
    ctx.registerPresetExtractor(() => ({ token }))
    return () => ctx.registerPresetExtractor(null)
  }, [ctx, token])

  useEffect(() => {
    if (!ctx.appliedPreset) return
    const p = ctx.appliedPreset.payload
    if (typeof p.token === 'string') setToken(p.token)
  }, [ctx.appliedPreset])

  const decoded = useMemo(() => {
    const raw = token.trim().replace(/^Bearer\s+/i, '')
    if (!raw) return null
    const parts = raw.split('.')
    if (parts.length < 2) {
      return { error: t('JWT 必须至少包含 Header.Payload 两段', 'JWT must contain at least Header.Payload') }
    }
    try {
      const header = JSON.parse(decodeBase64UrlToUtf8(parts[0])) as Record<string, unknown>
      const payload = JSON.parse(decodeBase64UrlToUtf8(parts[1])) as Record<string, unknown>
      const sig = parts[2] ?? ''
      const nowSec = Math.floor(Date.now() / 1000)
      const exp = typeof payload.exp === 'number' ? payload.exp : null
      const iat = typeof payload.iat === 'number' ? payload.iat : null
      const nbf = typeof payload.nbf === 'number' ? payload.nbf : null
      let status: 'valid' | 'expired' | 'not_yet' | 'no_exp' = 'no_exp'
      if (exp !== null && nowSec >= exp) status = 'expired'
      else if (nbf !== null && nowSec < nbf) status = 'not_yet'
      else if (exp !== null) status = 'valid'
      return { header, payload, sig, exp, iat, nbf, status, error: '' }
    } catch {
      return { error: t('Base64URL 或 JSON 解析失败，请检查令牌格式', 'Failed to decode Base64URL or JSON') }
    }
  }, [token, t])

  return (
    <div className="space-y-4">
      <ToolBlock
        title={t('JWT 令牌（纯本地解析，不发送网络）', 'JWT Token (Decoded Locally)')}
        extra={
          <ActionBtn onClick={() => setToken(createSampleJwt())}>
            <RefreshCw className="h-3.5 w-3.5" />
            <span>{t('生成示例 JWT', 'Sample JWT')}</span>
          </ActionBtn>
        }
      >
        <textarea
          rows={4}
          value={token}
          onChange={(e) => setToken(e.target.value)}
          placeholder="eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9..."
          className="tb-textarea font-mono text-xs break-all"
        />
        {decoded?.error && (
          <div className="mt-2 rounded-lg bg-[var(--danger-soft)] px-3 py-2 text-xs text-[var(--danger-text)]">
            {decoded.error}
          </div>
        )}
      </ToolBlock>

      {decoded && !decoded.error && decoded.payload && (
        <>
          <ToolBlock className="!py-3.5">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2">
                {decoded.status === 'expired' ? (
                  <span className="inline-flex items-center gap-1.5 rounded-full bg-[var(--danger-soft)] px-3 py-1 text-xs font-medium text-[var(--danger-text)]">
                    <ShieldAlert className="h-3.5 w-3.5" />
                    {t('已过期 (Expired)', 'Expired')}
                  </span>
                ) : decoded.status === 'valid' ? (
                  <span className="inline-flex items-center gap-1.5 rounded-full bg-[var(--primary-soft)] px-3 py-1 text-xs font-medium text-[var(--primary-text)]">
                    <ShieldCheck className="h-3.5 w-3.5" />
                    {t('有效期内', 'Active / Not Expired')}
                  </span>
                ) : (
                  <span className="inline-flex items-center gap-1.5 rounded-full bg-[var(--fill)] px-3 py-1 text-xs font-medium text-[var(--text-2)]">
                    {decoded.status === 'not_yet' ? t('尚未生效', 'Not Yet Valid') : t('未声明过期时间', 'No exp Claim')}
                  </span>
                )}
              </div>
              <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs tabular-nums text-[var(--text-2)]">
                {decoded.iat && <span>iat: {new Date(decoded.iat * 1000).toLocaleString()}</span>}
                {decoded.exp && <span>exp: {new Date(decoded.exp * 1000).toLocaleString()}</span>}
              </div>
            </div>
          </ToolBlock>

          <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
            <ToolBlock
              title="Header"
              extra={<CopyBtn text={JSON.stringify(decoded.header, null, 2)} />}
            >
              <pre className="max-h-72 overflow-auto rounded-xl bg-[var(--block-2)] p-3.5 font-mono text-xs text-[var(--text)]">
                {JSON.stringify(decoded.header, null, 2)}
              </pre>
            </ToolBlock>
            <ToolBlock
              title="Payload"
              extra={<CopyBtn text={JSON.stringify(decoded.payload, null, 2)} />}
            >
              <pre className="max-h-72 overflow-auto rounded-xl bg-[var(--block-2)] p-3.5 font-mono text-xs text-[var(--text)]">
                {JSON.stringify(decoded.payload, null, 2)}
              </pre>
            </ToolBlock>
          </div>
        </>
      )}
    </div>
  )
}

// ============================================================
// 15. Base64 文本与文件 DataURL 编解码
// ============================================================
export function Base64CodecTool({ ctx }: { ctx: ToolRuntimeContext }) {
  const { t } = useI18n()
  const [tab, setTab] = useState<'text' | 'file'>('text')
  const [mode, setMode] = useState<'encode' | 'decode'>('encode')
  const [urlSafe, setUrlSafe] = useState(false)
  const [textInput, setTextInput] = useState('Hello 实用工具箱! UTF-8 Base64')
  const [fileDataUrl, setFileDataUrl] = useState('')
  const [fileMeta, setFileMeta] = useState<{ name: string; size: number; type: string } | null>(null)
  const [decodeDataUrl, setDecodeDataUrl] = useState('')

  useEffect(() => {
    if (!ctx.appliedPreset) return
    const p = ctx.appliedPreset.payload
    if (typeof p.input === 'string') {
      setTab('text')
      setTextInput(p.input)
    }
    if (p.mode === 'encode' || p.mode === 'decode') setMode(p.mode)
  }, [ctx.appliedPreset])

  const textResult = useMemo(() => {
    if (!textInput) return { output: '', error: '' }
    try {
      if (mode === 'encode') {
        const bytes = new TextEncoder().encode(textInput)
        let bin = ''
        bytes.forEach((b) => (bin += String.fromCharCode(b)))
        let out = btoa(bin)
        if (urlSafe) out = out.replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
        return { output: out, error: '' }
      }
      const clean = textInput.trim().replace(/\s+/g, '')
      const b64 = clean.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((clean.length + 3) % 4)
      const bin = atob(b64)
      const bytes = Uint8Array.from(bin, (c) => c.charCodeAt(0))
      return { output: new TextDecoder().decode(bytes), error: '' }
    } catch {
      return { output: '', error: t('Base64 编码格式无效', 'Invalid Base64 input') }
    }
  }, [textInput, mode, urlSafe, t])

  const handleFile = (files: Array<File>) => {
    const f = files[0]
    if (!f) return
    const reader = new FileReader()
    reader.onload = () => {
      setFileDataUrl(String(reader.result || ''))
      setFileMeta({ name: f.name, size: f.size, type: f.type || 'application/octet-stream' })
    }
    reader.readAsDataURL(f)
  }

  const handleDownloadFromDataUrl = () => {
    try {
      const raw = decodeDataUrl.trim()
      const m = raw.match(/^data:([^;]+);base64,(.+)$/s)
      const mime = m ? m[1] : 'application/octet-stream'
      const b64 = (m ? m[2] : raw).replace(/\s+/g, '')
      const bin = atob(b64)
      const bytes = Uint8Array.from(bin, (c) => c.charCodeAt(0))
      const ext = mime.split('/')[1]?.split('+')[0] || 'bin'
      downloadBlob(new Blob([bytes], { type: mime }), `decoded.${ext}`)
    } catch {
      void showToast('error', t('DataURL / Base64 解码失败', 'Invalid DataURL or Base64'))
    }
  }

  return (
    <div className="space-y-4">
      <ToolBlock className="!py-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <SegmentedTabs
            value={tab}
            onChange={setTab}
            options={[
              { value: 'text', label: t('文本编解码', 'Text Codec') },
              { value: 'file', label: t('文件 ↔ DataURL', 'File ↔ DataURL') },
            ]}
          />
          {tab === 'text' && (
            <div className="flex flex-wrap items-center gap-2">
              <SegmentedTabs
                value={mode}
                onChange={setMode}
                options={[
                  { value: 'encode', label: t('编码', 'Encode') },
                  { value: 'decode', label: t('解码', 'Decode') },
                ]}
              />
              <label className="flex cursor-pointer items-center gap-1.5 text-xs text-[var(--text-2)]">
                <input
                  type="checkbox"
                  checked={urlSafe}
                  onChange={(e) => setUrlSafe(e.target.checked)}
                  className="accent-[var(--brand)]"
                />
                URL-Safe
              </label>
              <ActionBtn
                onClick={() => {
                  if (textResult.output) setTextInput(textResult.output)
                  setMode((m) => (m === 'encode' ? 'decode' : 'encode'))
                }}
              >
                <ArrowLeftRight className="h-3.5 w-3.5" />
                <span>{t('互换', 'Swap')}</span>
              </ActionBtn>
              <CopyBtn text={textResult.output} />
            </div>
          )}
        </div>
      </ToolBlock>

      {tab === 'text' ? (
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
          <ToolBlock title={mode === 'encode' ? t('明文 (UTF-8)', 'Plain Text') : 'Base64'}>
            <textarea
              rows={12}
              value={textInput}
              onChange={(e) => setTextInput(e.target.value)}
              className="tb-textarea font-mono text-xs"
            />
            {textResult.error && (
              <div className="mt-2 rounded-lg bg-[var(--danger-soft)] px-3 py-2 text-xs text-[var(--danger-text)]">
                {textResult.error}
              </div>
            )}
          </ToolBlock>
          <ToolBlock title={mode === 'encode' ? 'Base64' : t('解码结果', 'Decoded Text')}>
            <textarea
              readOnly
              rows={12}
              value={textResult.output}
              className="tb-textarea font-mono text-xs break-all"
            />
          </ToolBlock>
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
          <ToolBlock
            title={t('文件转 DataURL / Base64', 'File to DataURL')}
            extra={
              fileDataUrl && (
                <>
                  <CopyBtn text={fileDataUrl} label="DataURL" />
                  <CopyBtn
                    text={fileDataUrl.replace(/^data:[^;]+;base64,/, '')}
                    label="Base64"
                  />
                </>
              )
            }
          >
            <FileDropZone
              label={t('选择或拖入任意本地文件', 'Choose or drop any local file')}
              hint={fileMeta ? `${fileMeta.name} (${formatBytes(fileMeta.size)})` : t('图片、字体、图标等均可转换', 'Images, icons, fonts, etc.')}
              onFiles={handleFile}
            />
            {fileDataUrl && (
              <textarea
                readOnly
                rows={6}
                value={fileDataUrl}
                className="tb-textarea mt-3 font-mono text-xs break-all"
              />
            )}
          </ToolBlock>

          <ToolBlock
            title={t('DataURL / Base64 还原为文件', 'Decode DataURL to File')}
            extra={
              <ActionBtn
                variant="primary"
                disabled={!decodeDataUrl.trim()}
                onClick={handleDownloadFromDataUrl}
              >
                <DownloadIconLabel label={t('下载还原文件', 'Download File')} />
              </ActionBtn>
            }
          >
            <textarea
              rows={10}
              value={decodeDataUrl}
              onChange={(e) => setDecodeDataUrl(e.target.value)}
              placeholder="data:image/png;base64,iVBORw0KGgo..."
              className="tb-textarea font-mono text-xs break-all"
            />
            {decodeDataUrl.trim().startsWith('data:image/') && (
              <div className="mt-3 flex justify-center rounded-xl bg-[var(--block-2)] p-3">
                <img src={decodeDataUrl.trim()} alt="Preview" className="max-h-40 max-w-full rounded" />
              </div>
            )}
          </ToolBlock>
        </div>
      )}
    </div>
  )
}

// ============================================================
// 16. URL 编解码与 Query 参数拆解编辑
// ============================================================
interface QueryRow {
  id: string
  key: string
  value: string
}

export function UrlCodecTool({ ctx }: { ctx: ToolRuntimeContext }) {
  const { t } = useI18n()
  const [urlInput, setUrlInput] = useState(
    'https://api.example.com/v1/search?q=%E5%AE%9E%E7%94%A8%E5%B7%A5%E5%85%B7%E7%AE%B1&page=1&sort=updated_at',
  )
  const [codecMode, setCodecMode] = useState<'component' | 'uri'>('component')
  const [basePart, setBasePart] = useState('https://api.example.com/v1/search')
  const [rows, setRows] = useState<Array<QueryRow>>([
    { id: '1', key: 'q', value: '实用工具箱' },
    { id: '2', key: 'page', value: '1' },
    { id: '3', key: 'sort', value: 'updated_at' },
  ])

  const parseFromUrl = (raw: string) => {
    setUrlInput(raw)
    try {
      const u = new URL(raw)
      setBasePart(`${u.origin}${u.pathname}`)
      const next: Array<QueryRow> = []
      u.searchParams.forEach((v, k) => {
        next.push({ id: `${k}-${next.length}-${Math.random()}`, key: k, value: v })
      })
      setRows(next)
    } catch {
      const idx = raw.indexOf('?')
      if (idx >= 0) {
        setBasePart(raw.slice(0, idx))
        const sp = new URLSearchParams(raw.slice(idx + 1))
        const next: Array<QueryRow> = []
        sp.forEach((v, k) => {
          next.push({ id: `${k}-${next.length}-${Math.random()}`, key: k, value: v })
        })
        setRows(next)
      }
    }
  }

  const syncFromRows = (nextBase: string, nextRows: Array<QueryRow>) => {
    setBasePart(nextBase)
    setRows(nextRows)
    const sp = new URLSearchParams()
    nextRows.forEach((r) => {
      if (r.key.trim()) sp.append(r.key, r.value)
    })
    const qs = sp.toString()
    setUrlInput(qs ? `${nextBase}?${qs}` : nextBase)
  }

  useEffect(() => {
    if (!ctx.appliedPreset) return
    const p = ctx.appliedPreset.payload
    if (typeof p.url === 'string') parseFromUrl(p.url)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ctx.appliedPreset])

  const encoded = useMemo(() => {
    try {
      return codecMode === 'component'
        ? encodeURIComponent(urlInput)
        : encodeURI(urlInput)
    } catch {
      return ''
    }
  }, [urlInput, codecMode])

  const decoded = useMemo(() => {
    try {
      return codecMode === 'component'
        ? decodeURIComponent(urlInput)
        : decodeURI(urlInput)
    } catch {
      return ''
    }
  }, [urlInput, codecMode])

  return (
    <div className="space-y-4">
      <ToolBlock
        title={t('完整 URL / 待编解码文本', 'URL / Raw Text')}
        extra={
          <div className="flex items-center gap-1.5">
            <SegmentedTabs
              value={codecMode}
              onChange={setCodecMode}
              options={[
                { value: 'component', label: 'encodeURIComponent' },
                { value: 'uri', label: 'encodeURI' },
              ]}
            />
            <CopyBtn text={urlInput} />
          </div>
        }
      >
        <textarea
          rows={3}
          value={urlInput}
          onChange={(e) => parseFromUrl(e.target.value)}
          className="tb-textarea font-mono text-xs break-all"
        />
        <div className="mt-3 grid grid-cols-1 gap-3 md:grid-cols-2">
          <div className="rounded-xl bg-[var(--block-2)] p-3">
            <div className="mb-1.5 flex items-center justify-between">
              <span className="text-[11px] font-medium text-[var(--text-3)]">
                {t('编码结果 (Encoded)', 'Encoded')}
              </span>
              <CopyBtn text={encoded} label="" />
            </div>
            <div className="break-all font-mono text-xs text-[var(--text)]">{encoded || '—'}</div>
          </div>
          <div className="rounded-xl bg-[var(--block-2)] p-3">
            <div className="mb-1.5 flex items-center justify-between">
              <span className="text-[11px] font-medium text-[var(--text-3)]">
                {t('解码结果 (Decoded)', 'Decoded')}
              </span>
              <CopyBtn text={decoded} label="" />
            </div>
            <div className="break-all font-mono text-xs text-[var(--text)]">{decoded || '—'}</div>
          </div>
        </div>
      </ToolBlock>

      <ToolBlock
        title={t('Query 参数可视化编辑', 'Query Parameter Editor')}
        extra={
          <ActionBtn
            onClick={() =>
              syncFromRows(basePart, [
                ...rows,
                { id: String(Math.random()), key: '', value: '' },
              ])
            }
          >
            <Plus className="h-3.5 w-3.5" />
            <span>{t('添加参数', 'Add Param')}</span>
          </ActionBtn>
        }
      >
        <div className="mb-3">
          <label className="mb-1 block text-xs text-[var(--text-2)]">{t('基础路径', 'Base URL')}</label>
          <input
            type="text"
            value={basePart}
            onChange={(e) => syncFromRows(e.target.value, rows)}
            className="tb-input font-mono text-xs"
          />
        </div>
        <div className="space-y-2">
          {rows.map((row, idx) => (
            <div key={row.id} className="flex items-center gap-2">
              <input
                type="text"
                value={row.key}
                onChange={(e) => {
                  const next = rows.map((r, i) => (i === idx ? { ...r, key: e.target.value } : r))
                  syncFromRows(basePart, next)
                }}
                placeholder="key"
                className="tb-input flex-1 font-mono text-xs"
              />
              <input
                type="text"
                value={row.value}
                onChange={(e) => {
                  const next = rows.map((r, i) => (i === idx ? { ...r, value: e.target.value } : r))
                  syncFromRows(basePart, next)
                }}
                placeholder="value"
                className="tb-input flex-[2] font-mono text-xs"
              />
              <button
                type="button"
                onClick={() => syncFromRows(basePart, rows.filter((_, i) => i !== idx))}
                className="inline-flex h-10 md:h-8 w-8 shrink-0 items-center justify-center rounded-lg text-[var(--text-2)] hover:bg-[var(--danger-soft)] hover:text-[var(--danger-text)]"
              >
                <Trash2 className="h-3.5 w-3.5" />
              </button>
            </div>
          ))}
        </div>
      </ToolBlock>
    </div>
  )
}

// ============================================================
// 17. UUID / ULID / NanoID 批量生成与强密码生成器
// ============================================================
const CROCKFORD = '0123456789ABCDEFGHJKMNPQRSTVWXYZ'
const NANO_ALPHABET = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz_-'

function generateUlid(): string {
  let time = Date.now()
  let timeChars = ''
  for (let i = 0; i < 10; i++) {
    timeChars = CROCKFORD[time % 32] + timeChars
    time = Math.floor(time / 32)
  }
  const rand = new Uint8Array(16)
  crypto.getRandomValues(rand)
  let randChars = ''
  for (let i = 0; i < 16; i++) {
    randChars += CROCKFORD[rand[i] % 32]
  }
  return timeChars + randChars
}

function generateNanoId(len = 21): string {
  const bytes = new Uint8Array(len)
  crypto.getRandomValues(bytes)
  let out = ''
  for (let i = 0; i < len; i++) {
    out += NANO_ALPHABET[bytes[i] % NANO_ALPHABET.length]
  }
  return out
}

function generateUuidV4(): string {
  if (typeof crypto.randomUUID === 'function') return crypto.randomUUID()
  const b = new Uint8Array(16)
  crypto.getRandomValues(b)
  b[6] = (b[6] & 0x0f) | 0x40
  b[8] = (b[8] & 0x3f) | 0x80
  const hex = Array.from(b, (x) => x.toString(16).padStart(2, '0')).join('')
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`
}

export function IdPasswordGenTool() {
  const { t } = useI18n()
  const [tab, setTab] = useState<'id' | 'password'>('id')

  // ID state
  const [idKind, setIdKind] = useState<'uuid' | 'ulid' | 'nanoid'>('uuid')
  const [idCount, setIdCount] = useState(10)
  const [nanoLen, setNanoLen] = useState(21)
  const [ids, setIds] = useState<Array<string>>(() =>
    Array.from({ length: 10 }, () => generateUuidV4()),
  )

  // Password state
  const [pwLen, setPwLen] = useState(20)
  const [pwCount, setPwCount] = useState(5)
  const [useUpper, setUseUpper] = useState(true)
  const [useLower, setUseLower] = useState(true)
  const [useDigits, setUseDigits] = useState(true)
  const [useSymbols, setUseSymbols] = useState(true)
  const [excludeAmbiguous, setExcludeAmbiguous] = useState(true)
  const [passwords, setPasswords] = useState<Array<string>>([])

  const regenIds = (kind = idKind, count = idCount, nLen = nanoLen) => {
    const safeCount = Math.min(100, Math.max(1, count))
    const list = Array.from({ length: safeCount }, () =>
      kind === 'uuid'
        ? generateUuidV4()
        : kind === 'ulid'
          ? generateUlid()
          : generateNanoId(Math.min(64, Math.max(6, nLen))),
    )
    setIds(list)
  }

  const charset = useMemo(() => {
    let chars = ''
    if (useUpper) chars += 'ABCDEFGHIJKLMNOPQRSTUVWXYZ'
    if (useLower) chars += 'abcdefghijklmnopqrstuvwxyz'
    if (useDigits) chars += '0123456789'
    if (useSymbols) chars += '!@#$%^&*()-_=+[]{}|;:,.<>?'
    if (excludeAmbiguous) chars = chars.replace(/[Il1O0o]/g, '')
    return chars || 'abcdefghijklmnopqrstuvwxyz0123456789'
  }, [useUpper, useLower, useDigits, useSymbols, excludeAmbiguous])

  const entropyBits = useMemo(
    () => Math.round(pwLen * Math.log2(Math.max(2, charset.length))),
    [pwLen, charset],
  )

  const regenPasswords = () => {
    const list: Array<string> = []
    for (let k = 0; k < Math.min(50, Math.max(1, pwCount)); k++) {
      const rand = new Uint32Array(pwLen)
      crypto.getRandomValues(rand)
      let pw = ''
      for (let i = 0; i < pwLen; i++) {
        pw += charset[rand[i] % charset.length]
      }
      list.push(pw)
    }
    setPasswords(list)
  }

  useEffect(() => {
    regenPasswords()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pwLen, pwCount, charset])

  const strengthInfo =
    entropyBits >= 96
      ? { label: t('极强', 'Very Strong'), color: 'var(--brand)', pct: 100 }
      : entropyBits >= 64
        ? { label: t('强', 'Strong'), color: 'var(--brand)', pct: 75 }
        : entropyBits >= 44
          ? { label: t('中等', 'Moderate'), color: 'var(--warning)', pct: 50 }
          : { label: t('偏弱', 'Weak'), color: 'var(--danger)', pct: 25 }

  return (
    <div className="space-y-4">
      <ToolBlock className="!py-3">
        <SegmentedTabs
          value={tab}
          onChange={setTab}
          options={[
            { value: 'id', label: 'UUID / ULID / NanoID' },
            { value: 'password', label: t('随机强密码', 'Strong Password') },
          ]}
        />
      </ToolBlock>

      {tab === 'id' ? (
        <ToolBlock
          title={t('批量唯一标识符生成', 'Batch ID Generator')}
          extra={
            <>
              <ActionBtn variant="primary" onClick={() => regenIds()}>
                <RefreshCw className="h-3.5 w-3.5" />
                <span>{t('重新生成', 'Generate')}</span>
              </ActionBtn>
              <CopyBtn text={ids.join('\n')} label={t('复制全部', 'Copy All')} />
              <ActionBtn onClick={() => downloadTextFile(ids.join('\n'), `${idKind}-list.txt`)}>
                <DownloadIconLabel label="TXT" />
              </ActionBtn>
            </>
          }
        >
          <div className="mb-4 grid grid-cols-1 gap-3 sm:grid-cols-3">
            <div>
              <label className="mb-1.5 block text-xs text-[var(--text-2)]">{t('类型', 'Type')}</label>
              <AppSelect
                value={idKind}
                onValueChange={(v) => {
                  const k = v as 'uuid' | 'ulid' | 'nanoid'
                  setIdKind(k)
                  regenIds(k, idCount, nanoLen)
                }}
                options={[
                  { value: 'uuid', label: 'UUID v4' },
                  { value: 'ulid', label: 'ULID (时间有序)' },
                  { value: 'nanoid', label: 'NanoID' },
                ]}
              />
            </div>
            <div>
              <label className="mb-1.5 block text-xs text-[var(--text-2)]">{t('生成数量 (1-100)', 'Count (1-100)')}</label>
              <input
                type="number"
                min={1}
                max={100}
                value={idCount}
                onChange={(e) => {
                  const n = Math.min(100, Math.max(1, Number(e.target.value) || 1))
                  setIdCount(n)
                  regenIds(idKind, n, nanoLen)
                }}
                className="tb-input tabular-nums"
              />
            </div>
            {idKind === 'nanoid' && (
              <div>
                <label className="mb-1.5 block text-xs text-[var(--text-2)]">{t('NanoID 长度', 'NanoID Length')}</label>
                <input
                  type="number"
                  min={6}
                  max={64}
                  value={nanoLen}
                  onChange={(e) => {
                    const n = Math.min(64, Math.max(6, Number(e.target.value) || 21))
                    setNanoLen(n)
                    regenIds(idKind, idCount, n)
                  }}
                  className="tb-input tabular-nums"
                />
              </div>
            )}
          </div>

          <div className="max-h-80 overflow-auto rounded-xl bg-[var(--block-2)] divide-y divide-[var(--separator)]">
            {ids.map((id, i) => (
              <div key={`${id}-${i}`} className="flex items-center justify-between gap-2 px-3.5 py-2">
                <span className="truncate font-mono text-xs text-[var(--text)]">{id}</span>
                <CopyBtn text={id} label="" />
              </div>
            ))}
          </div>
        </ToolBlock>
      ) : (
        <ToolBlock
          title={t('密码策略与熵值评估', 'Password Policy & Entropy')}
          extra={
            <>
              <ActionBtn variant="primary" onClick={regenPasswords}>
                <RefreshCw className="h-3.5 w-3.5" />
                <span>{t('换一批', 'Regenerate')}</span>
              </ActionBtn>
              <CopyBtn text={passwords.join('\n')} label={t('复制全部', 'Copy All')} />
            </>
          }
        >
          <div className="space-y-4">
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div>
                <label className="mb-1.5 flex items-center justify-between text-xs text-[var(--text-2)]">
                  <span>{t('密码长度', 'Length')}</span>
                  <span className="font-mono font-semibold tabular-nums text-[var(--text)]">{pwLen}</span>
                </label>
                <input
                  type="range"
                  min={8}
                  max={64}
                  value={pwLen}
                  onChange={(e) => setPwLen(Number(e.target.value))}
                  className="w-full accent-[var(--brand)]"
                />
              </div>
              <div>
                <label className="mb-1.5 block text-xs text-[var(--text-2)]">{t('生成数量', 'Batch Count')}</label>
                <input
                  type="number"
                  min={1}
                  max={30}
                  value={pwCount}
                  onChange={(e) => setPwCount(Math.min(30, Math.max(1, Number(e.target.value) || 1)))}
                  className="tb-input tabular-nums"
                />
              </div>
            </div>

            <div className="flex flex-wrap gap-x-5 gap-y-2 text-xs text-[var(--text-2)]">
              {[
                ['A-Z', useUpper, setUseUpper],
                ['a-z', useLower, setUseLower],
                ['0-9', useDigits, setUseDigits],
                ['!@#$%', useSymbols, setUseSymbols],
                [t('排除易混淆字符 (I l 1 O 0)', 'Exclude Ambiguous (Il1O0)'), excludeAmbiguous, setExcludeAmbiguous],
              ].map(([label, val, setter]) => (
                <label key={String(label)} className="flex cursor-pointer items-center gap-1.5 select-none">
                  <input
                    type="checkbox"
                    checked={Boolean(val)}
                    onChange={(e) => (setter as (v: boolean) => void)(e.target.checked)}
                    className="accent-[var(--brand)]"
                  />
                  <span>{String(label)}</span>
                </label>
              ))}
            </div>

            <div className="rounded-xl bg-[var(--block-2)] p-3">
              <div className="mb-1.5 flex items-center justify-between text-xs">
                <span className="text-[var(--text-2)]">
                  {t('理论香农熵', 'Shannon Entropy')}:{' '}
                  <strong className="tabular-nums text-[var(--text)]">{entropyBits} bits</strong>
                </span>
                <span className="font-medium text-[var(--text)]">{strengthInfo.label}</span>
              </div>
              <div className="h-2 overflow-hidden rounded-full bg-[var(--fill)]">
                <div
                  className="h-full rounded-full transition-all duration-200"
                  style={{ width: `${strengthInfo.pct}%`, backgroundColor: strengthInfo.color }}
                />
              </div>
            </div>

            <div className="divide-y divide-[var(--separator)] rounded-xl bg-[var(--block-2)]">
              {passwords.map((pw, idx) => (
                <div key={idx} className="flex items-center justify-between gap-2 px-3.5 py-2.5">
                  <span className="break-all font-mono text-xs text-[var(--text)]">{pw}</span>
                  <CopyBtn text={pw} label="" />
                </div>
              ))}
            </div>
          </div>
        </ToolBlock>
      )}
    </div>
  )
}

// ============================================================
// 18. 哈希摘要计算 (SHA-1/256/384/512 + MD5 + HMAC)
// ============================================================
export function HashHmacTool() {
  const { t } = useI18n()
  const [inputMode, setInputMode] = useState<'text' | 'file'>('text')
  const [text, setText] = useState('Hello Toolbox!')
  const [fileBytes, setFileBytes] = useState<Uint8Array | null>(null)
  const [fileName, setFileName] = useState('')
  const [hmacKey, setHmacKey] = useState('')
  const [uppercase, setUppercase] = useState(false)
  const [digests, setDigests] = useState<Array<{ alg: string; value: string }>>([])

  useEffect(() => {
    let cancelled = false
    const compute = async () => {
      const data =
        inputMode === 'file'
          ? fileBytes ?? new Uint8Array(0)
          : new TextEncoder().encode(text)
      const dataBuf = data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength) as ArrayBuffer
      const rows: Array<{ alg: string; value: string }> = []

      if (hmacKey) {
        const keyBytes = new TextEncoder().encode(hmacKey)
        for (const alg of ['SHA-1', 'SHA-256', 'SHA-384', 'SHA-512'] as const) {
          const cryptoKey = await crypto.subtle.importKey(
            'raw',
            keyBytes,
            { name: 'HMAC', hash: alg },
            false,
            ['sign'],
          )
          const sig = await crypto.subtle.sign('HMAC', cryptoKey, dataBuf)
          const hex = bytesToHex(sig)
          rows.push({ alg: `HMAC-${alg}`, value: uppercase ? hex.toUpperCase() : hex })
        }
      } else {
        const md5 = md5Bytes(data)
        rows.push({ alg: 'MD5', value: uppercase ? md5.toUpperCase() : md5 })
        for (const alg of ['SHA-1', 'SHA-256', 'SHA-384', 'SHA-512'] as const) {
          const hash = await crypto.subtle.digest(alg, dataBuf)
          const hex = bytesToHex(hash)
          rows.push({ alg, value: uppercase ? hex.toUpperCase() : hex })
        }
      }

      if (!cancelled) setDigests(rows)
    }
    void compute()
    return () => {
      cancelled = true
    }
  }, [inputMode, text, fileBytes, hmacKey, uppercase])

  return (
    <div className="space-y-4">
      <ToolBlock
        title={t('输入源与 HMAC 密钥', 'Input & Optional HMAC Secret')}
        extra={
          <div className="flex items-center gap-2">
            <SegmentedTabs
              value={inputMode}
              onChange={setInputMode}
              options={[
                { value: 'text', label: t('文本', 'Text') },
                { value: 'file', label: t('本地文件', 'Local File') },
              ]}
            />
            <label className="flex cursor-pointer items-center gap-1.5 text-xs text-[var(--text-2)]">
              <input
                type="checkbox"
                checked={uppercase}
                onChange={(e) => setUppercase(e.target.checked)}
                className="accent-[var(--brand)]"
              />
              {t('大写输出', 'Uppercase')}
            </label>
          </div>
        }
      >
        <div className="space-y-3">
          {inputMode === 'text' ? (
            <textarea
              rows={5}
              value={text}
              onChange={(e) => setText(e.target.value)}
              placeholder={t('输入要计算摘要的文本...', 'Enter text to hash...')}
              className="tb-textarea font-mono text-xs"
            />
          ) : (
            <FileDropZone
              label={fileName ? `${fileName} (${formatBytes(fileBytes?.length ?? 0)})` : t('拖入本地文件计算校验和', 'Drop a local file to compute checksums')}
              hint={t('使用浏览器 Web Crypto API 本地计算，不上传文件', 'Computed locally with Web Crypto API')}
              onFiles={async (files) => {
                const f = files[0]
                if (!f) return
                const ab = await f.arrayBuffer()
                setFileBytes(new Uint8Array(ab))
                setFileName(f.name)
              }}
            />
          )}

          <div>
            <label className="mb-1.5 block text-xs text-[var(--text-2)]">
              {t('HMAC 密钥（留空计算普通哈希，填入自动切换 HMAC）', 'HMAC Secret Key (leave blank for standard hashes)')}
            </label>
            <input
              type="text"
              value={hmacKey}
              onChange={(e) => setHmacKey(e.target.value)}
              placeholder={t('可选：输入 HMAC 签名密钥...', 'Optional HMAC key...')}
              className="tb-input font-mono text-xs"
            />
          </div>
        </div>
      </ToolBlock>

      <ToolBlock title={t('摘要结果', 'Digest Outputs')}>
        <div className="divide-y divide-[var(--separator)] rounded-xl bg-[var(--block-2)]">
          {digests.map((row) => (
            <div key={row.alg} className="flex flex-col gap-1.5 px-4 py-3 sm:flex-row sm:items-center sm:justify-between">
              <div className="min-w-0 flex-1">
                <div className="text-[11px] font-semibold text-[var(--primary-text)]">{row.alg}</div>
                <div className="mt-0.5 break-all font-mono text-xs text-[var(--text)]">{row.value}</div>
              </div>
              <CopyBtn text={row.value} />
            </div>
          ))}
        </div>
      </ToolBlock>
    </div>
  )
}
