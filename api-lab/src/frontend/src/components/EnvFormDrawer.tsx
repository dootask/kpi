import { useEffect, useState } from 'react'
import { Lock, Plus, ShieldCheck, Trash2 } from 'lucide-react'
import { Drawer } from '@/components/ui/Drawer'
import { AppSelect } from '@/components/ui/AppSelect'
import { api } from '@/lib/api'
import { notifyError, notifySuccess } from '@/lib/dootask'
import { useI18n } from '@/lib/i18n'
import { useFrozenSnapshot } from '@/lib/use-animated-presence'
import type { EnvSchema, EnvVarDef } from '@/lib/types'

interface EnvFormDrawerProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  env: EnvSchema | null
  isAdmin: boolean
  onSaved: () => void
}

export function EnvFormDrawer({
  open,
  onOpenChange,
  env,
  isAdmin,
  onSaved,
}: EnvFormDrawerProps) {
  const { locale, t } = useI18n()
  const displayEnv = useFrozenSnapshot(env, open)
  const [envKey, setEnvKey] = useState('custom')
  const [name, setName] = useState('')
  const [baseUrl, setBaseUrl] = useState('')
  const [isProduction, setIsProduction] = useState(false)
  const [serverForwardEnabled, setServerForwardEnabled] = useState(false)
  const [forwardTimeoutMs, setForwardTimeoutMs] = useState(15000)
  const [description, setDescription] = useState('')
  const [variables, setVariables] = useState<EnvVarDef[]>([])
  const [saving, setSaving] = useState(false)

  useEffect(() => {
    if (!open) return
    if (env) {
      setEnvKey(env.envKey || 'custom')
      setName(env.name)
      setBaseUrl(env.baseUrl)
      setIsProduction(env.isProduction)
      setServerForwardEnabled(env.serverForwardEnabled)
      setForwardTimeoutMs(env.forwardTimeoutMs || 15000)
      setDescription(env.description || '')
      setVariables(env.variables?.length ? env.variables.map((v) => ({ ...v })) : [])
    } else {
      setEnvKey('custom')
      setName('')
      setBaseUrl('https://')
      setIsProduction(false)
      setServerForwardEnabled(false)
      setForwardTimeoutMs(15000)
      setDescription('')
      setVariables([
        { key: 'tenant_id', publicValue: '', isSecret: false, description: '' },
        { key: 'api_token', publicValue: '', isSecret: true, description: '' },
      ])
    }
  }, [open, env])

  const handleSave = async () => {
    if (!isAdmin) return
    if (!name.trim() || !baseUrl.trim()) {
      await notifyError(locale === 'zh' ? '请填写环境名称和受控基址 URL' : 'Environment name and Base URL are required')
      return
    }
    setSaving(true)
    try {
      const res = await api.saveEnvironment({
        id: env?.id,
        envKey,
        name: name.trim(),
        baseUrl: baseUrl.trim(),
        isProduction,
        serverForwardEnabled,
        forwardTimeoutMs: Math.min(Math.max(forwardTimeoutMs, 1000), 30000),
        description: description.trim(),
        variables: variables.filter((v) => v.key.trim() !== ''),
      })
      const extra =
        res.strippedFields.length > 0
          ? locale === 'zh'
            ? `（已自动拦截并清空 ${res.strippedFields.length} 个敏感字段取值）`
            : ` (${res.strippedFields.length} secret values stripped)`
          : ''
      await notifySuccess((locale === 'zh' ? '环境配置已保存' : 'Environment saved') + extra)
      onSaved()
      onOpenChange(false)
    } catch (err) {
      await notifyError(err instanceof Error ? err.message : String(err))
    } finally {
      setSaving(false)
    }
  }

  return (
    <Drawer
      open={open}
      onOpenChange={onOpenChange}
      title={displayEnv ? t('editEnv') : t('newEnv')}
      description={
        locale === 'zh'
          ? '环境模板仅保存公共默认值与敏感变量键名，绝不存储任何个人密值'
          : 'Stores public defaults and secret slot names only; personal secrets are never persisted'
      }
      sizeClassName="md:max-w-xl"
      footer={
        <>
          <button
            type="button"
            onClick={() => onOpenChange(false)}
            className="h-8 pointer-coarse:h-10 rounded-lg bg-[var(--fill)] px-3.5 text-xs font-medium text-[var(--text-2)] hover:bg-[var(--fill-hover)]"
          >
            {t('cancel')}
          </button>
          <button
            type="button"
            disabled={!isAdmin || saving}
            onClick={handleSave}
            className="h-8 pointer-coarse:h-10 rounded-lg bg-[var(--brand)] px-4 text-xs font-medium text-white hover:bg-[var(--brand-hover)] disabled:opacity-50"
          >
            {t('save')}
          </button>
        </>
      }
    >
      <div className="space-y-4">
        {!isAdmin && (
          <div className="rounded-xl bg-[var(--warning-soft)] p-3 text-xs text-[var(--warning-text)]">
            {t('adminOnlyHint')}
          </div>
        )}

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div>
            <label className="mb-1.5 block text-xs font-medium text-[var(--text-2)]">
              {locale === 'zh' ? '环境名称' : 'Environment Name'}
            </label>
            <input
              type="text"
              value={name}
              disabled={!isAdmin}
              onChange={(e) => setName(e.target.value)}
              placeholder={locale === 'zh' ? '如：预发环境 (Staging)' : 'e.g. Staging'}
              className="al-input"
            />
          </div>
          <div>
            <label className="mb-1.5 block text-xs font-medium text-[var(--text-2)]">
              {locale === 'zh' ? '环境级别' : 'Tier'}
            </label>
            <AppSelect
              value={envKey}
              disabled={!isAdmin}
              onValueChange={(v) => {
                setEnvKey(v)
                if (v === 'prod') setIsProduction(true)
              }}
              options={[
                { value: 'dev', label: 'dev' },
                { value: 'staging', label: 'staging' },
                { value: 'prod', label: 'prod (Production)' },
                { value: 'custom', label: 'custom' },
              ]}
            />
          </div>
        </div>

        <div>
          <label className="mb-1.5 block text-xs font-medium text-[var(--text-2)]">
            {locale === 'zh' ? '管理员批准的服务基址（Base URL）' : 'Approved Service Base URL'}
          </label>
          <input
            type="url"
            value={baseUrl}
            disabled={!isAdmin}
            onChange={(e) => setBaseUrl(e.target.value)}
            placeholder="https://api-staging.orders.example.internal"
            className="al-input font-mono"
          />
          <p className="mt-1 text-[11px] text-[var(--text-3)]">
            {locale === 'zh'
              ? '仅允许 http/https，严禁 @ userinfo 或云元数据地址（169.254.169.254）'
              : 'http/https only; userinfo (@) and metadata IPs (169.254.169.254) are blocked'}
          </p>
        </div>

        <div className="space-y-3 rounded-xl bg-[var(--block-2)] p-3.5">
          <label className="flex items-start gap-2.5 text-xs">
            <span className="flex h-5 items-center">
              <input
                type="checkbox"
                checked={isProduction}
                disabled={!isAdmin}
                onChange={(e) => setIsProduction(e.target.checked)}
                className="h-4 w-4 accent-[var(--brand)]"
              />
            </span>
            <span>
              <span className="font-medium text-[var(--text)]">
                {locale === 'zh' ? '标记为生产环境' : 'Mark as Production Environment'}
              </span>
              <span className="block text-[11px] text-[var(--text-3)]">
                {locale === 'zh'
                  ? '顶栏显示生产警示标签，POST/PUT/PATCH/DELETE 发送前强制弹窗确认'
                  : 'Displays production warning badge and requires explicit confirmation before write requests'}
              </span>
            </span>
          </label>

          <label className="flex items-start gap-2.5 text-xs">
            <span className="flex h-5 items-center">
              <input
                type="checkbox"
                checked={serverForwardEnabled}
                disabled={!isAdmin}
                onChange={(e) => setServerForwardEnabled(e.target.checked)}
                className="h-4 w-4 accent-[var(--brand)]"
              />
            </span>
            <span>
              <span className="flex items-center gap-1.5 font-medium text-[var(--text)]">
                <ShieldCheck className="h-3.5 w-3.5 text-[var(--primary-text)]" />
                {locale === 'zh'
                  ? '启用「白名单服务端安全转发」（默认关闭）'
                  : 'Enable Whitelist Server-Side Forward (Default Off)'}
              </span>
              <span className="block text-[11px] text-[var(--text-3)]">
                {locale === 'zh'
                  ? '仅当目标内网服务无法放行 CORS 时开启。转发严格锁定上方登记的基址 host/port，禁 3xx 重定向，限 2MB/30s，且授权头仅内存透传绝不落盘。'
                  : 'Enable only when upstream cannot configure CORS. Enforces exact host/port match, blocks 3xx redirects & SSRF, caps 2MB/30s, and never persists auth headers.'}
              </span>
            </span>
          </label>

          {serverForwardEnabled && (
            <div className="pl-6">
              <label className="mb-1 block text-[11px] font-medium text-[var(--text-2)]">
                {locale === 'zh' ? '转发超时上限（ms，最高 30000）' : 'Forward Timeout Cap (ms, max 30000)'}
              </label>
              <input
                type="number"
                min={1000}
                max={30000}
                value={forwardTimeoutMs}
                disabled={!isAdmin}
                onChange={(e) => setForwardTimeoutMs(Number(e.target.value) || 15000)}
                className="al-input max-w-44 tabular-nums"
              />
            </div>
          )}
        </div>

        <div>
          <label className="mb-1.5 block text-xs font-medium text-[var(--text-2)]">
            {locale === 'zh' ? '环境说明' : 'Description'}
          </label>
          <input
            type="text"
            value={description}
            disabled={!isAdmin}
            onChange={(e) => setDescription(e.target.value)}
            className="al-input"
          />
        </div>

        <div>
          <div className="mb-2 flex items-center justify-between">
            <span className="text-xs font-medium text-[var(--text-2)]">
              {locale === 'zh' ? '环境变量契约（公共值 & 敏感键声明）' : 'Variable Schema (Public Defaults & Secret Slots)'}
            </span>
            {isAdmin && (
              <button
                type="button"
                onClick={() =>
                  setVariables((prev) => [
                    ...prev,
                    { key: '', publicValue: '', isSecret: false, description: '' },
                  ])
                }
                className="inline-flex items-center gap-1 rounded-lg bg-[var(--fill)] px-2.5 py-1 text-[11px] font-medium text-[var(--text-2)] hover:text-[var(--text)]"
              >
                <Plus className="h-3.5 w-3.5" />
                {locale === 'zh' ? '添加变量' : 'Add Variable'}
              </button>
            )}
          </div>
          <div className="space-y-2">
            {variables.map((v, idx) => (
              <div
                key={idx}
                className="grid grid-cols-1 gap-2 rounded-xl bg-[var(--block-2)] p-2.5 sm:grid-cols-[1fr_1fr_auto_auto]"
              >
                <input
                  type="text"
                  value={v.key}
                  disabled={!isAdmin}
                  placeholder="variable_key"
                  onChange={(e) =>
                    setVariables((prev) =>
                      prev.map((it, i) => (i === idx ? { ...it, key: e.target.value } : it)),
                    )
                  }
                  className="al-input font-mono"
                />
                <input
                  type="text"
                  value={v.isSecret ? '' : v.publicValue}
                  disabled={!isAdmin || v.isSecret}
                  placeholder={
                    v.isSecret
                      ? locale === 'zh'
                        ? '敏感变量（仅个人内存）'
                        : 'Secret slot (memory only)'
                      : locale === 'zh'
                        ? '公共默认值'
                        : 'Public default'
                  }
                  onChange={(e) =>
                    setVariables((prev) =>
                      prev.map((it, i) => (i === idx ? { ...it, publicValue: e.target.value } : it)),
                    )
                  }
                  className="al-input font-mono disabled:opacity-60"
                />
                <label className="inline-flex h-8 items-center gap-1.5 px-1 text-[11px] text-[var(--text-2)]">
                  <input
                    type="checkbox"
                    checked={v.isSecret}
                    disabled={!isAdmin}
                    onChange={(e) =>
                      setVariables((prev) =>
                        prev.map((it, i) =>
                          i === idx
                            ? {
                                ...it,
                                isSecret: e.target.checked,
                                publicValue: e.target.checked ? '' : it.publicValue,
                              }
                            : it,
                        ),
                      )
                    }
                    className="h-3.5 w-3.5 accent-[var(--brand)]"
                  />
                  <Lock className="h-3 w-3" />
                  {locale === 'zh' ? '敏感' : 'Secret'}
                </label>
                {isAdmin && (
                  <button
                    type="button"
                    onClick={() => setVariables((prev) => prev.filter((_, i) => i !== idx))}
                    className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-[var(--text-3)] hover:bg-[var(--danger-soft)] hover:text-[var(--danger-text)]"
                    aria-label="Remove variable"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                )}
              </div>
            ))}
          </div>
        </div>
      </div>
    </Drawer>
  )
}
