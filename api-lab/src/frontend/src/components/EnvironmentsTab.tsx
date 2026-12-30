import { useEffect, useState } from 'react'
import {
  CheckCircle2,
  Edit3,
  Globe,
  Lock,
  Plus,
  ShieldAlert,
  ShieldCheck,
  Trash2,
} from 'lucide-react'
import { EnvFormDrawer } from '@/components/EnvFormDrawer'
import { api } from '@/lib/api'
import { confirmAction, notifyError, notifySuccess } from '@/lib/dootask'
import { useI18n } from '@/lib/i18n'
import { personalSecretVault } from '@/lib/secret-vault'
import type { EnvSchema } from '@/lib/types'

interface EnvironmentsTabProps {
  environments: EnvSchema[]
  activeEnvId: string
  isAdmin: boolean
  onSelectEnv: (id: string) => void
  onRefresh: () => void
}

export function EnvironmentsTab({
  environments,
  activeEnvId,
  isAdmin,
  onSelectEnv,
  onRefresh,
}: EnvironmentsTabProps) {
  const { locale, t } = useI18n()
  const [drawerOpen, setDrawerOpen] = useState(false)
  const [editingEnv, setEditingEnv] = useState<EnvSchema | null>(null)
  const [, setVaultTick] = useState(0)

  useEffect(() => {
    return personalSecretVault.subscribe(() => setVaultTick((v) => v + 1))
  }, [])

  const handleDelete = async (env: EnvSchema) => {
    const ok = await confirmAction({
      title: locale === 'zh' ? '删除环境配置' : 'Delete Environment',
      content:
        locale === 'zh'
          ? `确认删除环境「${env.name}」吗？该环境的内存个人密钥也将同步清空。`
          : `Delete environment "${env.name}"? In-memory personal secrets for this environment will also be cleared.`,
      confirmText: t('delete'),
      cancelText: t('cancel'),
      type: 'error',
    })
    if (!ok) return
    try {
      await api.deleteEnvironment(env.id)
      personalSecretVault.clearEnv(env.id)
      await notifySuccess(locale === 'zh' ? '环境已删除' : 'Environment deleted')
      onRefresh()
    } catch (err) {
      await notifyError(err instanceof Error ? err.message : String(err))
    }
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2 rounded-xl bg-[var(--block)] px-3.5 py-2 text-xs text-[var(--text-2)]">
          <ShieldCheck className="h-4 w-4 shrink-0 text-[var(--primary-text)]" />
          <span>{t('memoryOnlyNotice')}</span>
        </div>
        {isAdmin && (
          <button
            type="button"
            onClick={() => {
              setEditingEnv(null)
              setDrawerOpen(true)
            }}
            className="inline-flex h-8 pointer-coarse:h-10 shrink-0 items-center gap-1.5 rounded-lg bg-[var(--brand)] px-3.5 text-xs font-medium text-white hover:bg-[var(--brand-hover)]"
          >
            <Plus className="h-3.5 w-3.5" />
            {t('newEnv')}
          </button>
        )}
      </div>

      {/* Desktop Table */}
      <div className="hidden overflow-hidden rounded-2xl bg-[var(--block)] md:block">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead>
              <tr className="border-b border-[var(--separator)] text-[var(--text-3)]">
                <th className="py-3 pl-4 pr-3 font-medium whitespace-nowrap">
                  {locale === 'zh' ? '环境名称' : 'Environment'}
                </th>
                <th className="px-3 py-3 font-medium whitespace-nowrap">
                  {locale === 'zh' ? '批准的服务基址' : 'Approved Base URL'}
                </th>
                <th className="px-3 py-3 font-medium whitespace-nowrap">
                  {locale === 'zh' ? '发送模式' : 'Execution Mode'}
                </th>
                <th className="px-3 py-3 font-medium whitespace-nowrap">
                  {locale === 'zh' ? '公共变量 / 个人内存密值' : 'Public / Memory Secrets'}
                </th>
                <th className="py-3 pl-3 pr-4 text-right font-medium whitespace-nowrap">
                  {locale === 'zh' ? '操作' : 'Actions'}
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--separator)]">
              {environments.map((env) => {
                const isActive = env.id === activeEnvId
                const secretVars = (env.variables ?? []).filter((v) => v.isSecret)
                const publicVars = (env.variables ?? []).filter((v) => !v.isSecret)
                return (
                  <tr key={env.id} className="al-hover-block transition-colors">
                    <td className="py-3 pl-4 pr-3 whitespace-nowrap">
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => onSelectEnv(env.id)}
                          className={`inline-flex h-6 items-center gap-1 rounded-full px-2 text-[11px] font-medium ${
                            isActive
                              ? 'bg-[var(--primary-soft)] text-[var(--primary-text)]'
                              : 'bg-[var(--fill)] text-[var(--text-2)] hover:text-[var(--text)]'
                          }`}
                        >
                          {isActive && <CheckCircle2 className="h-3 w-3" />}
                          {env.name}
                        </button>
                        {env.isProduction && (
                          <span className="inline-flex items-center gap-0.5 rounded-full bg-[var(--danger-soft)] px-2 py-0.5 text-[10px] font-semibold text-[var(--danger-text)]">
                            <ShieldAlert className="h-3 w-3" />
                            {t('envBadgeProd')}
                          </span>
                        )}
                      </div>
                    </td>
                    <td className="px-3 py-3 font-mono text-[var(--text-2)] whitespace-nowrap">
                      <span className="inline-flex items-center gap-1.5">
                        <Globe className="h-3.5 w-3.5 text-[var(--text-3)]" />
                        {env.baseUrl}
                      </span>
                    </td>
                    <td className="px-3 py-3 whitespace-nowrap">
                      <span
                        className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[11px] font-medium ${
                          env.serverForwardEnabled
                            ? 'bg-[var(--info-soft)] text-[var(--info-text)]'
                            : 'bg-[var(--fill)] text-[var(--text-2)]'
                        }`}
                      >
                        {env.serverForwardEnabled
                          ? t('forwardEnabledBadge')
                          : t('forwardDisabledBadge')}
                      </span>
                    </td>
                    <td className="px-3 py-3">
                      <div className="space-y-1.5">
                        {publicVars.length > 0 && (
                          <div className="flex flex-wrap gap-1">
                            {publicVars.map((v) => (
                              <span
                                key={v.key}
                                className="rounded bg-[var(--fill)] px-1.5 py-0.5 font-mono text-[11px] text-[var(--text-2)]"
                              >
                                {v.key}={v.publicValue || '""'}
                              </span>
                            ))}
                          </div>
                        )}
                        {secretVars.map((sv) => {
                          const currentVal = personalSecretVault.get(env.id, sv.key)
                          return (
                            <div key={sv.key} className="flex items-center gap-1.5">
                              <Lock className="h-3 w-3 shrink-0 text-[var(--info-text)]" />
                              <span className="w-24 shrink-0 truncate font-mono text-[11px] text-[var(--text-2)]">
                                {sv.key}
                              </span>
                              <input
                                type="password"
                                autoComplete="off"
                                value={currentVal}
                                onChange={(e) =>
                                  personalSecretVault.set(env.id, sv.key, e.target.value)
                                }
                                placeholder={
                                  locale === 'zh' ? '仅内存值（不落库）' : 'Memory only'
                                }
                                className="al-input h-7 max-w-44 font-mono text-[11px]"
                              />
                            </div>
                          )
                        })}
                      </div>
                    </td>
                    <td className="py-3 pl-3 pr-4 text-right whitespace-nowrap">
                      <div className="inline-flex items-center gap-1">
                        {isAdmin && (
                          <>
                            <button
                              type="button"
                              onClick={() => {
                                setEditingEnv(env)
                                setDrawerOpen(true)
                              }}
                              className="inline-flex h-7 w-7 items-center justify-center rounded-lg text-[var(--text-2)] hover:bg-[var(--fill)] hover:text-[var(--text)]"
                              title={t('editEnv')}
                            >
                              <Edit3 className="h-3.5 w-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => void handleDelete(env)}
                              className="inline-flex h-7 w-7 items-center justify-center rounded-lg text-[var(--text-3)] hover:bg-[var(--danger-soft)] hover:text-[var(--danger-text)]"
                              title={t('delete')}
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          </>
                        )}
                      </div>
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      </div>

      {/* Mobile Cards */}
      <div className="space-y-3 md:hidden">
        {environments.map((env) => {
          const isActive = env.id === activeEnvId
          const secretVars = (env.variables ?? []).filter((v) => v.isSecret)
          return (
            <div key={env.id} className="space-y-3 rounded-2xl bg-[var(--block)] p-4">
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="text-sm font-semibold text-[var(--text)]">{env.name}</span>
                    {env.isProduction && (
                      <span className="rounded-full bg-[var(--danger-soft)] px-2 py-0.5 text-[10px] font-semibold text-[var(--danger-text)]">
                        {t('envBadgeProd')}
                      </span>
                    )}
                  </div>
                  <div className="mt-1 truncate font-mono text-xs text-[var(--text-3)]">
                    {env.baseUrl}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => onSelectEnv(env.id)}
                  className={`shrink-0 rounded-full px-2.5 py-1 text-xs font-medium ${
                    isActive
                      ? 'bg-[var(--primary-soft)] text-[var(--primary-text)]'
                      : 'bg-[var(--fill)] text-[var(--text-2)]'
                  }`}
                >
                  {isActive ? (locale === 'zh' ? '当前使用' : 'Active') : locale === 'zh' ? '切换' : 'Use'}
                </button>
              </div>

              <div className="flex flex-wrap items-center gap-2 text-[11px]">
                <span
                  className={`rounded-full px-2.5 py-0.5 font-medium ${
                    env.serverForwardEnabled
                      ? 'bg-[var(--info-soft)] text-[var(--info-text)]'
                      : 'bg-[var(--fill)] text-[var(--text-2)]'
                  }`}
                >
                  {env.serverForwardEnabled
                    ? t('forwardEnabledBadge')
                    : t('forwardDisabledBadge')}
                </span>
              </div>

              {secretVars.length > 0 && (
                <div className="space-y-2 border-t border-[var(--separator)] pt-2.5">
                  {secretVars.map((sv) => (
                    <div key={sv.key} className="space-y-1">
                      <label className="flex items-center gap-1 font-mono text-[11px] text-[var(--text-2)]">
                        <Lock className="h-3 w-3 text-[var(--info-text)]" />
                        {sv.key} ({locale === 'zh' ? '仅内存' : 'Memory'})
                      </label>
                      <input
                        type="password"
                        autoComplete="off"
                        value={personalSecretVault.get(env.id, sv.key)}
                        onChange={(e) =>
                          personalSecretVault.set(env.id, sv.key, e.target.value)
                        }
                        className="al-input font-mono"
                      />
                    </div>
                  ))}
                </div>
              )}

              {isAdmin && (
                <div className="flex items-center justify-end gap-2 border-t border-[var(--separator)] pt-2">
                  <button
                    type="button"
                    onClick={() => {
                      setEditingEnv(env)
                      setDrawerOpen(true)
                    }}
                    className="inline-flex h-8 items-center gap-1 rounded-lg bg-[var(--fill)] px-3 text-xs font-medium text-[var(--text-2)]"
                  >
                    <Edit3 className="h-3.5 w-3.5" />
                    {t('editEnv')}
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleDelete(env)}
                    className="inline-flex h-8 items-center gap-1 rounded-lg bg-[var(--danger-soft)] px-3 text-xs font-medium text-[var(--danger-text)]"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                    {t('delete')}
                  </button>
                </div>
              )}
            </div>
          )
        })}
      </div>

      <EnvFormDrawer
        open={drawerOpen}
        onOpenChange={setDrawerOpen}
        env={editingEnv}
        isAdmin={isAdmin}
        onSaved={onRefresh}
      />
    </div>
  )
}
