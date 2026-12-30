import { useEffect, useState } from 'react'
import { AlertTriangle, Check, Copy, KeyRound, Plus, Trash2 } from 'lucide-react'
import { Drawer } from '@/components/ui/Drawer'
import { AppSelect } from '@/components/ui/AppSelect'
import { api } from '@/lib/api'
import { notifyError, notifySuccess } from '@/lib/dootask'
import { useI18n } from '@/lib/i18n'
import { useFrozenSnapshot } from '@/lib/use-animated-presence'
import type { MockRoute, MockScenario } from '@/lib/types'

interface MockFormDrawerProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  route: MockRoute | null
  canPublish: boolean
  onSaved: () => void
}

export function MockFormDrawer({
  open,
  onOpenChange,
  route,
  canPublish,
  onSaved,
}: MockFormDrawerProps) {
  const { locale, t } = useI18n()
  const displayRoute = useFrozenSnapshot(route, open)

  const [namespace, setNamespace] = useState('order-demo')
  const [name, setName] = useState('')
  const [method, setMethod] = useState('GET')
  const [pathTemplate, setPathTemplate] = useState('/orders/custom')
  const [status, setStatus] = useState<'draft' | 'active'>('active')
  const [rateLimitPerMin, setRateLimitPerMin] = useState(60)
  const [quotaDaily, setQuotaDaily] = useState(1000)
  const [expiresAt, setExpiresAt] = useState('')
  const [generateKey, setGenerateKey] = useState(false)
  const [generatedKey, setGeneratedKey] = useState('')
  const [copiedKey, setCopiedKey] = useState(false)

  // Initial or newly added scenario fields
  const [scenName, setScenName] = useState('默认正常响应')
  const [scenKey, setScenKey] = useState('default')
  const [scenCode, setScenCode] = useState(200)
  const [scenDelay, setScenDelay] = useState(0)
  const [scenBody, setScenBody] = useState('{\n  "code": 0,\n  "data": {}\n}')

  const [conflict, setConflict] = useState<{
    hasExactConflict: boolean
    warnings: string[]
    matchPriority: string
  } | null>(null)
  const [saving, setSaving] = useState(false)
  const [scenarios, setScenarios] = useState<MockScenario[]>([])

  useEffect(() => {
    if (!open) return
    setGeneratedKey('')
    setGenerateKey(false)
    setConflict(null)
    if (route) {
      setNamespace(route.namespace)
      setName(route.name)
      setMethod(route.method)
      setPathTemplate(route.pathTemplate)
      setStatus(route.status === 'active' ? 'active' : 'draft')
      setRateLimitPerMin(route.rateLimitPerMin || 60)
      setQuotaDaily(route.quotaDaily || 1000)
      setExpiresAt(route.expiresAt ? route.expiresAt.slice(0, 16) : '')
      setScenarios(route.scenarios ?? [])
    } else {
      setNamespace('order-demo')
      setName('')
      setMethod('GET')
      setPathTemplate('/orders/custom')
      setStatus(canPublish ? 'active' : 'draft')
      setRateLimitPerMin(60)
      setQuotaDaily(1000)
      setExpiresAt('')
      setScenarios([])
      setScenName(locale === 'zh' ? '默认响应' : 'Default')
      setScenKey('default')
      setScenCode(200)
      setScenDelay(0)
      setScenBody('{\n  "code": 0,\n  "data": {\n    "ok": true\n  }\n}')
    }
  }, [open, route, canPublish, locale])

  useEffect(() => {
    if (!open || !namespace.trim() || !pathTemplate.trim()) return
    const timer = setTimeout(() => {
      api
        .checkMockConflict({
          excludeId: route?.id,
          namespace: namespace.trim(),
          method,
          pathTemplate: pathTemplate.trim(),
        })
        .then(setConflict)
        .catch(() => setConflict(null))
    }, 250)
    return () => clearTimeout(timer)
  }, [open, namespace, method, pathTemplate, route?.id])

  const handleSave = async () => {
    if (!namespace.trim() || !pathTemplate.trim()) {
      await notifyError(locale === 'zh' ? '请填写命名空间与路径模板' : 'Namespace and path template are required')
      return
    }
    if (conflict?.hasExactConflict) {
      await notifyError(locale === 'zh' ? '存在完全冲突的 Mock 路由，请调整路径' : 'Exact route conflict detected')
      return
    }
    setSaving(true)
    try {
      const isoExpires = expiresAt ? new Date(expiresAt).toISOString() : ''
      if (route) {
        const res = await api.updateMock(route.id, {
          namespace: namespace.trim(),
          name: name.trim() || `${method} ${pathTemplate}`,
          method,
          pathTemplate: pathTemplate.trim(),
          rateLimitPerMin,
          quotaDaily,
          expiresAt: isoExpires,
          generateAccessKey: generateKey,
        })
        if (res.generatedAccessKey) {
          setGeneratedKey(res.generatedAccessKey)
          await notifySuccess(locale === 'zh' ? '已更新并生成新访问密钥（请立即复制）' : 'Updated with new access key')
          onSaved()
          return
        }
        await notifySuccess(locale === 'zh' ? 'Mock 路由已更新' : 'Mock route updated')
        onSaved()
        onOpenChange(false)
      } else {
        const res = await api.createMock({
          namespace: namespace.trim(),
          name: name.trim() || `${method} ${pathTemplate}`,
          method,
          pathTemplate: pathTemplate.trim(),
          status: canPublish ? status : 'draft',
          rateLimitPerMin,
          quotaDaily,
          expiresAt: isoExpires,
          generateAccessKey: generateKey,
          scenario: {
            name: scenName.trim() || 'Default',
            scenarioKey: scenKey.trim() || 'default',
            statusCode: scenCode,
            contentType: 'application/json',
            headers: [],
            body: scenBody,
            delayMs: Math.min(Math.max(scenDelay, 0), 3000),
            isDefault: true,
          },
        })
        if (res.generatedAccessKey) {
          setGeneratedKey(res.generatedAccessKey)
          await notifySuccess(locale === 'zh' ? 'Mock 已创建，请立即保存访问密钥' : 'Mock created; copy your one-time access key')
          onSaved()
          return
        }
        await notifySuccess(locale === 'zh' ? 'Mock 路由已创建' : 'Mock route created')
        onSaved()
        onOpenChange(false)
      }
    } catch (err) {
      await notifyError(err instanceof Error ? err.message : String(err))
    } finally {
      setSaving(false)
    }
  }

  const handleAddScenario = async () => {
    if (!route) return
    try {
      const saved = await api.saveScenario(route.id, {
        name: scenName.trim() || scenKey.trim() || 'Scenario',
        scenarioKey: scenKey.trim() || `scn-${scenarios.length + 1}`,
        statusCode: scenCode,
        contentType: 'application/json',
        headers: [],
        body: scenBody,
        delayMs: Math.min(Math.max(scenDelay, 0), 3000),
        isDefault: scenarios.length === 0,
      })
      setScenarios((prev) => [...prev, saved])
      setScenName('')
      setScenKey('')
      await notifySuccess(locale === 'zh' ? '命名场景已添加' : 'Scenario added')
      onSaved()
    } catch (err) {
      await notifyError(err instanceof Error ? err.message : String(err))
    }
  }

  const handleDeleteScenario = async (sid: string) => {
    try {
      await api.deleteScenario(sid)
      setScenarios((prev) => prev.filter((s) => s.id !== sid))
      onSaved()
    } catch (err) {
      await notifyError(err instanceof Error ? err.message : String(err))
    }
  }

  return (
    <Drawer
      open={open}
      onOpenChange={onOpenChange}
      title={
        displayRoute
          ? locale === 'zh'
            ? '配置静态 Mock 路由与场景'
            : 'Configure Static Mock & Scenarios'
          : t('createMock')
      }
      description={`/mock/${namespace || '...'}${pathTemplate.startsWith('/') ? pathTemplate : `/${pathTemplate}`}`}
      sizeClassName="md:max-w-2xl"
      footer={
        <>
          <button
            type="button"
            onClick={() => onOpenChange(false)}
            className="h-8 pointer-coarse:h-10 rounded-lg bg-[var(--fill)] px-3.5 text-xs font-medium text-[var(--text-2)] hover:bg-[var(--fill-hover)]"
          >
            {t('close')}
          </button>
          <button
            type="button"
            disabled={saving || Boolean(conflict?.hasExactConflict)}
            onClick={handleSave}
            className="h-8 pointer-coarse:h-10 rounded-lg bg-[var(--brand)] px-4 text-xs font-medium text-white hover:bg-[var(--brand-hover)] disabled:opacity-50"
          >
            {t('save')}
          </button>
        </>
      }
    >
      <div className="space-y-4">
        {generatedKey && (
          <div className="rounded-xl bg-[var(--primary-soft)] p-3 text-xs text-[var(--primary-text)]">
            <div className="mb-1 flex items-center gap-1.5 font-semibold">
              <KeyRound className="h-4 w-4" />
              {locale === 'zh'
                ? '一次性 Mock 访问密钥（仅存哈希，关闭后不可再次查看）'
                : 'One-Time Mock Access Key (stored hashed; copy now)'}
            </div>
            <div className="flex items-center gap-2">
              <code className="min-w-0 flex-1 truncate rounded bg-[var(--block)] px-2 py-1 font-mono text-[var(--text)]">
                {generatedKey}
              </code>
              <button
                type="button"
                onClick={() => {
                  void navigator.clipboard?.writeText(generatedKey)
                  setCopiedKey(true)
                  setTimeout(() => setCopiedKey(false), 1500)
                }}
                className="inline-flex h-7 items-center gap-1 rounded-md bg-[var(--brand)] px-2.5 text-[11px] font-medium text-white"
              >
                {copiedKey ? <Check className="h-3 w-3" /> : <Copy className="h-3 w-3" />}
                {copiedKey ? t('copied') : t('copy')}
              </button>
            </div>
          </div>
        )}

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          <div>
            <label className="mb-1.5 block text-xs font-medium text-[var(--text-2)]">
              {locale === 'zh' ? '命名空间' : 'Namespace'}
            </label>
            <input
              type="text"
              value={namespace}
              onChange={(e) => setNamespace(e.target.value.toLowerCase())}
              placeholder="order-demo"
              className="al-input font-mono"
            />
          </div>
          <div>
            <label className="mb-1.5 block text-xs font-medium text-[var(--text-2)]">
              {locale === 'zh' ? '方法' : 'Method'}
            </label>
            <AppSelect
              value={method}
              onValueChange={setMethod}
              options={['GET', 'POST', 'PUT', 'PATCH', 'DELETE'].map((m) => ({
                value: m,
                label: m,
              }))}
            />
          </div>
          <div>
            <label className="mb-1.5 block text-xs font-medium text-[var(--text-2)]">
              {locale === 'zh' ? '路由名称' : 'Route Name'}
            </label>
            <input
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder={locale === 'zh' ? '订单状态 Mock' : 'Order Status Mock'}
              className="al-input"
            />
          </div>
        </div>

        <div>
          <label className="mb-1.5 block text-xs font-medium text-[var(--text-2)]">
            {locale === 'zh' ? '路径模板（精确静态路径自动优先于 {param} 模板）' : 'Path Template (exact static always beats {param})'}
          </label>
          <input
            type="text"
            value={pathTemplate}
            onChange={(e) => setPathTemplate(e.target.value)}
            placeholder="/orders/{id}"
            className="al-input font-mono"
          />
          {conflict && (
            <div className="mt-1.5 space-y-1 text-[11px]">
              <span
                className={`inline-block rounded-full px-2 py-0.5 font-medium ${
                  conflict.matchPriority === 'exact_static'
                    ? 'bg-[var(--primary-soft)] text-[var(--primary-text)]'
                    : 'bg-[var(--info-soft)] text-[var(--info-text)]'
                }`}
              >
                {conflict.matchPriority === 'exact_static' ? t('priorityExact') : t('priorityParam')}
              </span>
              {conflict.warnings.map((w, idx) => (
                <div
                  key={idx}
                  className={`flex items-center gap-1.5 ${
                    conflict.hasExactConflict ? 'text-[var(--danger-text)]' : 'text-[var(--warning-text)]'
                  }`}
                >
                  <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
                  <span>{w}</span>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          <div>
            <label className="mb-1.5 block text-xs font-medium text-[var(--text-2)]">
              {locale === 'zh' ? '每分钟限速' : 'Rate Limit / min'}
            </label>
            <input
              type="number"
              min={1}
              max={1000}
              value={rateLimitPerMin}
              onChange={(e) => setRateLimitPerMin(Number(e.target.value) || 60)}
              className="al-input tabular-nums"
            />
          </div>
          <div>
            <label className="mb-1.5 block text-xs font-medium text-[var(--text-2)]">
              {locale === 'zh' ? '日调用配额告警线' : 'Daily Quota'}
            </label>
            <input
              type="number"
              min={10}
              value={quotaDaily}
              onChange={(e) => setQuotaDaily(Number(e.target.value) || 1000)}
              className="al-input tabular-nums"
            />
          </div>
          <div className="min-w-0">
            <label className="mb-1.5 block text-xs font-medium text-[var(--text-2)]">
              {locale === 'zh' ? '自动过期时间（可选）' : 'Expires At (Optional)'}
            </label>
            <input
              type="datetime-local"
              value={expiresAt}
              onChange={(e) => setExpiresAt(e.target.value)}
              className="al-input"
            />
          </div>
        </div>

        <label className="flex items-center gap-2 text-xs text-[var(--text-2)]">
          <input
            type="checkbox"
            checked={generateKey}
            onChange={(e) => setGenerateKey(e.target.checked)}
            className="h-4 w-4 accent-[var(--brand)]"
          />
          {locale === 'zh'
            ? '生成独立 Mock 访问密钥（调用方需带 X-Mock-Key 头，服务端仅存哈希）'
            : 'Generate independent Mock access key (requires X-Mock-Key header; stored hashed)'}
        </label>

        {route && scenarios.length > 0 && (
          <div className="space-y-2 border-t border-[var(--separator)] pt-3">
            <div className="text-xs font-semibold text-[var(--text)]">
              {locale === 'zh'
                ? '已配置命名场景（请求头 X-Mock-Scenario 切换）'
                : 'Configured Scenarios (switch via X-Mock-Scenario header)'}
            </div>
            {scenarios.map((sc) => (
              <div
                key={sc.id}
                className="flex items-center justify-between gap-2 rounded-xl bg-[var(--block-2)] px-3 py-2 text-xs"
              >
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2">
                    <span className="font-medium text-[var(--text)]">{sc.name}</span>
                    <code className="rounded bg-[var(--fill)] px-1.5 py-0.5 font-mono text-[11px] text-[var(--text-2)]">
                      {sc.scenarioKey}
                    </code>
                    <span className="rounded bg-[var(--primary-soft)] px-1.5 py-0.5 font-mono text-[10px] font-semibold text-[var(--primary-text)] tabular-nums">
                      {sc.statusCode}
                    </span>
                    {sc.delayMs > 0 && (
                      <span className="text-[11px] text-[var(--text-3)] tabular-nums">
                        {sc.delayMs}ms
                      </span>
                    )}
                    {sc.isDefault && (
                      <span className="rounded-full bg-[var(--info-soft)] px-1.5 py-0.5 text-[10px] text-[var(--info-text)]">
                        default
                      </span>
                    )}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => void handleDeleteScenario(sc.id)}
                  className="inline-flex h-7 w-7 items-center justify-center rounded-lg text-[var(--text-3)] hover:bg-[var(--danger-soft)] hover:text-[var(--danger-text)]"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              </div>
            ))}
          </div>
        )}

        <div className="space-y-3 border-t border-[var(--separator)] pt-3">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-[var(--text)]">
              {route
                ? locale === 'zh'
                  ? '新增命名场景'
                  : 'Add Named Scenario'
                : locale === 'zh'
                  ? '默认响应场景'
                  : 'Default Response Scenario'}
            </span>
            {route && (
              <button
                type="button"
                onClick={() => void handleAddScenario()}
                className="inline-flex items-center gap-1 rounded-lg bg-[var(--primary-soft)] px-2.5 py-1 text-[11px] font-medium text-[var(--primary-text)] hover:bg-[var(--primary-soft-hover)]"
              >
                <Plus className="h-3.5 w-3.5" />
                {locale === 'zh' ? '添加此场景' : 'Add Scenario'}
              </button>
            )}
          </div>
          <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
            <input
              type="text"
              value={scenName}
              onChange={(e) => setScenName(e.target.value)}
              placeholder={locale === 'zh' ? '场景名称' : 'Scenario Name'}
              className="al-input"
            />
            <input
              type="text"
              value={scenKey}
              onChange={(e) => setScenKey(e.target.value)}
              placeholder="scenario_key"
              className="al-input font-mono"
            />
            <input
              type="number"
              min={100}
              max={599}
              value={scenCode}
              onChange={(e) => setScenCode(Number(e.target.value) || 200)}
              placeholder="200"
              className="al-input tabular-nums"
            />
            <input
              type="number"
              min={0}
              max={3000}
              value={scenDelay}
              onChange={(e) => setScenDelay(Number(e.target.value) || 0)}
              placeholder="Delay ms (<=3000)"
              className="al-input tabular-nums"
            />
          </div>
          <textarea
            rows={7}
            value={scenBody}
            onChange={(e) => setScenBody(e.target.value)}
            className="al-textarea font-mono text-xs"
          />
        </div>
      </div>
    </Drawer>
  )
}
