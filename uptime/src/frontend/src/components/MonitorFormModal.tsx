import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { ArrowLeft, X } from 'lucide-react'
import { AppSelect } from '#/components/ui/AppSelect'
import { createMonitorApi, updateMonitorApi } from '#/lib/api'
import { useBackLayer } from '#/lib/back-intercept'
import { showToast } from '#/lib/dootask'
import { holdDrawerCapsule } from '#/lib/host-layout'
import { useLocale } from '#/lib/i18n'
import { useAnimatedPresence } from '#/lib/use-animated-presence'
import type {
  DnsRecordType,
  HttpMethod,
  Monitor,
  MonitorType,
} from '#/lib/types'

interface Props {
  open: boolean
  editing: Monitor | null
  existingGroups: Array<string>
  onClose: () => void
  onSaved: () => void
}

function serializeHeaders(headers: Record<string, string>): string {
  return Object.entries(headers)
    .map(([k, v]) => `${k}: ${v}`)
    .join('\n')
}

function parseHeadersText(raw: string): Record<string, string> {
  const out: Record<string, string> = {}
  for (const line of raw.split('\n')) {
    const idx = line.indexOf(':')
    if (idx <= 0) continue
    const k = line.slice(0, idx).trim()
    const v = line.slice(idx + 1).trim()
    if (k && v) out[k] = v
  }
  return out
}

export function MonitorFormModal({
  open,
  editing,
  existingGroups,
  onClose,
  onSaved,
}: Props) {
  const { t } = useLocale()
  const { rendered, state } = useAnimatedPresence(open, 200)
  useBackLayer(open, onClose)

  useEffect(() => {
    if (!open) return
    return holdDrawerCapsule()
  }, [open])

  const retainedEditingRef = useRef<Monitor | null>(editing)
  if (open) {
    retainedEditingRef.current = editing
  }
  const displayEditing = open ? editing : retainedEditingRef.current
  const defaultGroupRef = useRef(existingGroups[0] || '核心业务')
  defaultGroupRef.current = existingGroups[0] || '核心业务'

  const [name, setName] = useState('')
  const [groupName, setGroupName] = useState('核心业务')
  const [type, setType] = useState<MonitorType>('http')
  const [target, setTarget] = useState('')
  const [method, setMethod] = useState<HttpMethod>('GET')
  const [expectedStatus, setExpectedStatus] = useState('200')
  const [keyword, setKeyword] = useState('')
  const [headersText, setHeadersText] = useState('')
  const [dnsRecordType, setDnsRecordType] = useState<DnsRecordType>('A')
  const [dnsExpected, setDnsExpected] = useState('')
  const [intervalSec, setIntervalSec] = useState('60')
  const [timeoutMs, setTimeoutMs] = useState('5000')
  const [retryThreshold, setRetryThreshold] = useState('2')
  const [saving, setSaving] = useState(false)

  useEffect(() => {
    if (!open) return
    if (editing) {
      setName(editing.name)
      setGroupName(editing.groupName)
      setType(editing.type)
      setTarget(editing.target)
      setMethod(editing.method)
      setExpectedStatus(String(editing.expectedStatus))
      setKeyword(editing.keyword)
      setHeadersText(serializeHeaders(editing.headers))
      setDnsRecordType(editing.dnsRecordType)
      setDnsExpected(editing.dnsExpected)
      setIntervalSec(String(editing.intervalSec))
      setTimeoutMs(String(editing.timeoutMs))
      setRetryThreshold(String(editing.retryThreshold))
    } else {
      setName('')
      setGroupName(defaultGroupRef.current)
      setType('http')
      setTarget('')
      setMethod('GET')
      setExpectedStatus('200')
      setKeyword('')
      setHeadersText('')
      setDnsRecordType('A')
      setDnsExpected('')
      setIntervalSec('60')
      setTimeoutMs('5000')
      setRetryThreshold('2')
    }
  }, [open, editing])

  if (!rendered) return null

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault()
    if (!name.trim() || !target.trim()) {
      await showToast('warning', '请填写服务名称与探测目标')
      return
    }
    setSaving(true)
    try {
      const payload = {
        name: name.trim(),
        groupName: groupName.trim() || '核心业务',
        type,
        target: target.trim(),
        method,
        expectedStatus: Number(expectedStatus) || 200,
        keyword: keyword.trim(),
        headers: parseHeadersText(headersText),
        dnsRecordType,
        dnsExpected: dnsExpected.trim(),
        intervalSec: Number(intervalSec) || 60,
        timeoutMs: Number(timeoutMs) || 5000,
        retryThreshold: Number(retryThreshold) || 2,
      }
      if (editing) {
        await updateMonitorApi(editing.id, { ...payload, demoMode: false })
        await showToast('success', '监控项已更新')
      } else {
        await createMonitorApi(payload)
        await showToast('success', '监控项已创建')
      }
      onSaved()
      onClose()
    } catch (err) {
      await showToast('error', (err as Error).message)
    } finally {
      setSaving(false)
    }
  }

  const targetPlaceholder =
    type === 'http'
      ? 'https://api.example.com/health'
      : type === 'tcp'
        ? '10.0.0.12:3306'
        : type === 'dns'
          ? 'www.example.com'
          : 'cron-db-backup'

  const drawerNode = (
    <div className="fixed inset-0 z-50 flex justify-end">
      <div
        data-state={state}
        onClick={onClose}
        className="up-backdrop fixed inset-0 bg-[var(--mask)]"
      />
      <aside
        role="dialog"
        aria-modal="true"
        data-state={state}
        className="up-drawer-panel relative z-10 flex h-full w-full flex-col bg-[var(--block)] md:max-w-[560px]"
        style={{ boxShadow: 'var(--drawer-shadow)' }}
      >
        <div className="up-drawer-header border-b border-[var(--separator)]">
          <button
            type="button"
            onClick={onClose}
            className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-[var(--fill)] text-[var(--text)] up-hover-fill"
            aria-label={t('close')}
          >
            <ArrowLeft className="h-4 w-4 md:hidden" />
            <X className="hidden h-4 w-4 md:block" />
          </button>
          <h2 className="min-w-0 flex-1 truncate text-[15px] font-semibold text-[var(--text)]">
            {displayEditing ? '编辑监控项' : t('newMonitor')}
          </h2>
        </div>

        <form
          onSubmit={(e) => void handleSubmit(e)}
          className="flex min-h-0 flex-1 flex-col overflow-hidden"
        >
          <div className="min-h-0 flex-1 space-y-4 overflow-y-auto overscroll-contain px-4 py-4 md:px-5">
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div className="min-w-0 space-y-1">
                <label className="text-xs font-medium text-[var(--text-2)]">
                  服务名称 *
                </label>
                <input
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="如：官网入口 API"
                  className="up-input"
                  required
                />
              </div>
              <div className="min-w-0 space-y-1">
                <label className="text-xs font-medium text-[var(--text-2)]">
                  所属分组
                </label>
                <input
                  value={groupName}
                  onChange={(e) => setGroupName(e.target.value)}
                  placeholder="核心业务 / 基础设施"
                  className="up-input"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div className="min-w-0 space-y-1">
                <label className="text-xs font-medium text-[var(--text-2)]">
                  巡检类型
                </label>
                <AppSelect
                  value={type}
                  onValueChange={(v) => setType(v as MonitorType)}
                  options={[
                    { value: 'http', label: 'HTTP / HTTPS' },
                    { value: 'tcp', label: 'TCP 端口连通性' },
                    { value: 'dns', label: 'DNS 解析校验' },
                    { value: 'heartbeat', label: 'Heartbeat 心跳推入' },
                  ]}
                />
              </div>
              <div className="min-w-0 space-y-1">
                <label className="text-xs font-medium text-[var(--text-2)]">
                  {type === 'heartbeat' ? '任务标识 *' : '探测目标 *'}
                </label>
                <input
                  value={target}
                  onChange={(e) => setTarget(e.target.value)}
                  placeholder={targetPlaceholder}
                  className="up-input"
                  required
                />
              </div>
            </div>

            {type === 'http' && (
              <div className="space-y-3 rounded-xl bg-[var(--block-2)] p-3">
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                  <div className="min-w-0 space-y-1">
                    <label className="text-xs font-medium text-[var(--text-2)]">
                      请求方法
                    </label>
                    <AppSelect
                      value={method}
                      onValueChange={(v) => setMethod(v as HttpMethod)}
                      options={[
                        { value: 'GET', label: 'GET' },
                        { value: 'HEAD', label: 'HEAD' },
                        { value: 'POST', label: 'POST' },
                      ]}
                    />
                  </div>
                  <div className="min-w-0 space-y-1">
                    <label className="text-xs font-medium text-[var(--text-2)]">
                      期望状态码
                    </label>
                    <input
                      type="number"
                      min={100}
                      max={599}
                      value={expectedStatus}
                      onChange={(e) => setExpectedStatus(e.target.value)}
                      className="up-input"
                    />
                  </div>
                  <div className="min-w-0 space-y-1">
                    <label className="text-xs font-medium text-[var(--text-2)]">
                      响应关键字（可选）
                    </label>
                    <input
                      value={keyword}
                      onChange={(e) => setKeyword(e.target.value)}
                      placeholder='如 "ok"'
                      className="up-input"
                    />
                  </div>
                </div>
                <div className="space-y-1">
                  <label className="text-xs font-medium text-[var(--text-2)]">
                    自定义请求头（每行 Key: Value，可选）
                  </label>
                  <textarea
                    value={headersText}
                    onChange={(e) => setHeadersText(e.target.value)}
                    placeholder="X-Health-Key: secret"
                    className="up-textarea min-h-[60px]"
                  />
                </div>
              </div>
            )}

            {type === 'dns' && (
              <div className="grid grid-cols-1 gap-3 rounded-xl bg-[var(--block-2)] p-3 sm:grid-cols-2">
                <div className="min-w-0 space-y-1">
                  <label className="text-xs font-medium text-[var(--text-2)]">
                    记录类型
                  </label>
                  <AppSelect
                    value={dnsRecordType}
                    onValueChange={(v) => setDnsRecordType(v as DnsRecordType)}
                    options={[
                      { value: 'A', label: 'A (IPv4)' },
                      { value: 'AAAA', label: 'AAAA (IPv6)' },
                      { value: 'CNAME', label: 'CNAME' },
                      { value: 'TXT', label: 'TXT' },
                      { value: 'MX', label: 'MX' },
                    ]}
                  />
                </div>
                <div className="min-w-0 space-y-1">
                  <label className="text-xs font-medium text-[var(--text-2)]">
                    期望包含值（可选）
                  </label>
                  <input
                    value={dnsExpected}
                    onChange={(e) => setDnsExpected(e.target.value)}
                    placeholder="如 1.2.3.4"
                    className="up-input"
                  />
                </div>
              </div>
            )}

            {type === 'heartbeat' && (
              <div className="rounded-xl bg-[var(--primary-soft)] px-3 py-2.5 text-xs text-[var(--primary-text)]">
                保存后将生成专属免登录推入地址（<code>/apps/uptime/api/public/push/&lt;token&gt;</code>），定时脚本定期请求即可保活。
              </div>
            )}

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              <div className="min-w-0 space-y-1">
                <label className="text-xs font-medium text-[var(--text-2)]">
                  巡检间隔
                </label>
                <AppSelect
                  value={intervalSec}
                  onValueChange={setIntervalSec}
                  options={[
                    { value: '60', label: '60 秒' },
                    { value: '180', label: '180 秒' },
                    { value: '300', label: '300 秒' },
                    { value: '600', label: '600 秒' },
                  ]}
                />
              </div>
              <div className="min-w-0 space-y-1">
                <label className="text-xs font-medium text-[var(--text-2)]">
                  超时 (ms)
                </label>
                <input
                  type="number"
                  min={1000}
                  max={30000}
                  step={500}
                  value={timeoutMs}
                  onChange={(e) => setTimeoutMs(e.target.value)}
                  className="up-input"
                />
              </div>
              <div className="min-w-0 space-y-1">
                <label className="text-xs font-medium text-[var(--text-2)]">
                  连续失败阈值
                </label>
                <input
                  type="number"
                  min={1}
                  max={10}
                  value={retryThreshold}
                  onChange={(e) => setRetryThreshold(e.target.value)}
                  className="up-input"
                />
              </div>
            </div>
          </div>

          <div className="flex shrink-0 items-center justify-end gap-2 border-t border-[var(--separator)] px-4 pt-3 pb-[calc(20px+var(--safe-area-bottom,0px))] md:px-5">
            <button
              type="button"
              onClick={onClose}
              className="h-8 pointer-coarse:h-10 shrink-0 whitespace-nowrap rounded-full bg-[var(--fill-button)] px-4 text-[13px] pointer-coarse:text-sm font-medium text-[var(--text)] up-hover-fill"
            >
              {t('cancel')}
            </button>
            <button
              type="submit"
              disabled={saving}
              className="h-8 pointer-coarse:h-10 shrink-0 whitespace-nowrap rounded-full bg-primary px-4 text-[13px] pointer-coarse:text-sm font-medium text-primary-foreground up-hover-primary disabled:opacity-60"
            >
              {saving ? '保存中…' : t('save')}
            </button>
          </div>
        </form>
      </aside>
    </div>
  )

  return typeof document !== 'undefined'
    ? createPortal(drawerNode, document.body)
    : drawerNode
}
