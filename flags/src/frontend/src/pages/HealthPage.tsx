import { useEffect, useState } from 'react'
import {
  Activity,
  AlertCircle,
  CheckSquare,
  Copy,
  KeyRound,
  Plus,
  Trash2,
} from 'lucide-react'
import { AppSelect } from '@/components/AppSelect'
import { StatusBadge } from '@/components/StatusBadge'
import { api, ApiError } from '@/lib/api'
import {
  confirmAction,
  copyToClipboard,
  openHostAddTask,
  showToast,
} from '@/lib/dootask'
import { useT } from '@/lib/i18n'
import type {
  ClientFreshness,
  ClientToken,
  EnvKey,
  FlagHitStat,
  FlagRecord,
} from '@/lib/types'

interface HealthPageProps {
  envKey: EnvKey
  flags: FlagRecord[]
  refreshTick: number
}

export function HealthPage({ envKey, flags, refreshTick }: HealthPageProps) {
  const t = useT()
  const [tokens, setTokens] = useState<ClientToken[]>([])
  const [clients, setClients] = useState<ClientFreshness[]>([])
  const [hitStats, setHitStats] = useState<FlagHitStat[]>([])
  const [cleanupFlags, setCleanupFlags] = useState<FlagRecord[]>([])
  const [newName, setNewName] = useState('')
  const [newScope, setNewScope] = useState<'server_snapshot' | 'client_eval'>(
    'server_snapshot',
  )
  const [allowedFlagsText, setAllowedFlagsText] = useState('')
  const [createdToken, setCreatedToken] = useState<string | null>(null)
  const [codeLang, setCodeLang] = useState<'go' | 'ts'>('go')

  const loadData = async () => {
    try {
      const [tkRes, freshRes] = await Promise.all([
        api.listClientTokens(envKey),
        api.getClientFreshness(envKey),
      ])
      setTokens(tkRes.tokens ?? [])
      setClients(freshRes.clients ?? [])
      setHitStats(freshRes.hitStats ?? [])
      setCleanupFlags(freshRes.cleanupFlags ?? [])
    } catch {
      // ignore transient error
    }
  }

  useEffect(() => {
    void loadData()
  }, [envKey, refreshTick])

  const handleCreateToken = async () => {
    if (!newName.trim()) return
    try {
      const allowed = allowedFlagsText
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean)
      const res = await api.createClientToken({
        envKey,
        name: newName.trim(),
        scope: newScope,
        allowedFlags: newScope === 'client_eval' ? allowed : [],
      })
      setCreatedToken(res.token.plainToken ?? null)
      setNewName('')
      setAllowedFlagsText('')
      void showToast('success', 'SDK token created')
      void loadData()
    } catch (err) {
      void showToast(
        'error',
        err instanceof ApiError ? err.message : String(err),
      )
    }
  }

  const handleRevoke = async (tk: ClientToken) => {
    const ok = await confirmAction({
      title: 'Revoke SDK Token',
      content: `Revoke "${tk.name}" (${tk.tokenPrefix})? Connected services will lose access immediately.`,
      okType: 'danger',
    })
    if (!ok) return
    try {
      await api.revokeClientToken(tk.id)
      void showToast('info', 'Token revoked')
      void loadData()
    } catch (err) {
      void showToast('error', String(err))
    }
  }

  const handleCleanupTask = async (f: FlagRecord) => {
    const status = await openHostAddTask({
      name: `[清理到期灰度开关] ${f.name} (${f.key})`,
      content: [
        `开关键名：${f.key}`,
        `环境：${envKey}（当前版本 rev #${f.envState.currentRevision}）`,
        `计划清理日期：${f.cleanupDate || '已过期'}`,
        `请移除业务代码中的开关判断并归档开关配置。`,
      ].join('\n'),
      owner: f.ownerUserid ? [f.ownerUserid] : undefined,
    })
    if (status === 'unsupported') {
      void showToast('info', '请在工作台宿主内创建清理任务')
    }
  }

  const origin = typeof window !== 'undefined' ? window.location.origin : ''
  const goSnippet = `// Go SDK Consumer (30s ETag/304 poll + 5m offline hard-expiry fallback)
client := sdkclient.New(sdkclient.Config{
    Endpoint:     "${origin}/apps/flags/api/sdk/v1/snapshot",
    Token:        os.Getenv("FLAGS_ENV_TOKEN"), // flg_${envKey}_...
    PollInterval: 30 * time.Second,
    HardExpiry:   5 * time.Minute,
})
_, _ = client.Refresh(ctx) // Sends If-None-Match -> 304 Not Modified
enabled, reason := client.EvaluateBool("checkout_new_ui", eval.SubjectContext{
    SubjectKey: userID,
    Attributes: map[string]any{"region": "cn", "plan": "pro"},
}, false)`

  const tsSnippet = `// TypeScript Client Eval (permitted flags only, zero raw PII logged)
const res = await fetch("${origin}/apps/flags/api/sdk/v1/eval", {
  method: "POST",
  headers: {
    "Content-Type": "application/json",
    "X-Flags-Token": import.meta.env.VITE_FLAGS_CLIENT_TOKEN, // flg_${envKey}_...
  },
  body: JSON.stringify({
    subjectKey: anonymousUserId,
    attributes: { region: "cn", plan: "pro" },
    flagKeys: [${flags
      .slice(0, 2)
      .map((f) => `"${f.key}"`)
      .join(', ')}],
  }),
});
// Recommended poll: 30s; if offline > 5 minutes, fall back to safe default value.`

  return (
    <div className="space-y-4">
      {/* Row 1: Client Freshness & Cleanup Due */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <section className="rounded-2xl bg-[var(--block)] p-4 space-y-3">
          <div className="flex items-center gap-2 text-sm font-semibold">
            <Activity className="size-4 text-[var(--primary-text)]" />
            <span>{t('freshnessTitle')}</span>
          </div>
          {clients.length === 0 ? (
            <div className="py-6 text-center text-xs text-[var(--text-3)]">
              {t('empty')}
            </div>
          ) : (
            <div className="space-y-2">
              {clients.map((c) => {
                const hitRate =
                  c.totalPulls24h > 0
                    ? Math.round((c.notModified24h / c.totalPulls24h) * 100)
                    : 0
                return (
                  <div
                    key={c.tokenId}
                    className="flex items-center justify-between gap-3 rounded-xl bg-[var(--block-2)] px-3 py-2.5"
                  >
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <span className="truncate text-xs font-semibold">
                          {c.name}
                        </span>
                        <StatusBadge
                          status={
                            c.health === 'healthy'
                              ? 'active'
                              : c.health === 'stale'
                                ? 'pending_review'
                                : 'paused'
                          }
                        />
                      </div>
                      <div className="mt-0.5 text-[11px] text-[var(--text-3)] font-mono tabular-nums">
                        ETag: {c.lastEtag || '—'} · 24h: {c.totalPulls24h} pulls (
                        {hitRate}% 304)
                      </div>
                    </div>
                    <span className="shrink-0 font-mono text-[11px] text-[var(--text-2)] tabular-nums">
                      {c.ageSeconds >= 0 ? `${c.ageSeconds}s` : 'never'}
                    </span>
                  </div>
                )
              })}
            </div>
          )}
        </section>

        <section className="rounded-2xl bg-[var(--block)] p-4 space-y-3">
          <div className="flex items-center gap-2 text-sm font-semibold">
            <AlertCircle className="size-4 text-[var(--warning-text)]" />
            <span>{t('cleanupListTitle')}</span>
          </div>
          {cleanupFlags.length === 0 ? (
            <div className="py-6 text-center text-xs text-[var(--text-3)]">
              {t('empty')}
            </div>
          ) : (
            <div className="space-y-2">
              {cleanupFlags.map((f) => (
                <div
                  key={f.key}
                  className="flex items-center justify-between gap-2 rounded-xl bg-[var(--block-2)] px-3 py-2.5"
                >
                  <div className="min-w-0">
                    <div className="truncate text-xs font-semibold">{f.name}</div>
                    <div className="font-mono text-[11px] text-[var(--warning-text)] tabular-nums">
                      {f.key} · {f.cleanupDate}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => void handleCleanupTask(f)}
                    className="inline-flex h-7 shrink-0 items-center gap-1 rounded-lg bg-[var(--primary-soft)] px-2.5 text-[11px] font-medium text-[var(--primary-text)]"
                  >
                    <CheckSquare className="size-3.5" />
                    {t('cleanupTask')}
                  </button>
                </div>
              ))}
            </div>
          )}
        </section>
      </div>

      {/* Row 2: Anonymous Hit Distribution */}
      <section className="rounded-2xl bg-[var(--block)] p-4 space-y-3">
        <div className="text-sm font-semibold">{t('hitDistTitle')}</div>
        <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
          {hitStats.map((hs) => (
            <div
              key={hs.flagKey}
              className="rounded-xl bg-[var(--block-2)] p-3 space-y-2"
            >
              <div className="flex items-center justify-between gap-2">
                <div className="min-w-0">
                  <div className="truncate text-xs font-semibold">
                    {hs.flagName}
                  </div>
                  <div className="font-mono text-[11px] text-[var(--text-3)]">
                    {hs.flagKey}
                  </div>
                </div>
                {hs.staleAlert ? (
                  <span className="shrink-0 rounded-full bg-[var(--warning-soft)] px-2 py-0.5 text-[11px] font-medium text-[var(--warning-text)]">
                    {t('staleBadge')}
                  </span>
                ) : (
                  <span className="shrink-0 font-mono text-xs font-semibold tabular-nums text-[var(--text)]">
                    {hs.totalHits.toLocaleString()} hits
                  </span>
                )}
              </div>
              {hs.totalHits > 0 && (
                <div className="space-y-1">
                  {Object.entries(hs.variants).map(([vk, cnt]) => {
                    const pct = Math.round((cnt / hs.totalHits) * 100)
                    return (
                      <div key={vk} className="space-y-0.5">
                        <div className="flex justify-between text-[11px] font-mono tabular-nums">
                          <span className="text-[var(--text-2)]">{vk}</span>
                          <span>
                            {cnt.toLocaleString()} ({pct}%)
                          </span>
                        </div>
                        <div className="h-1.5 overflow-hidden rounded-full bg-[var(--fill)]">
                          <div
                            className="h-full rounded-full bg-[var(--brand)]"
                            style={{ width: `${pct}%` }}
                          />
                        </div>
                      </div>
                    )
                  })}
                </div>
              )}
            </div>
          ))}
        </div>
      </section>

      {/* Row 3: SDK Access Tokens */}
      <section className="rounded-2xl bg-[var(--block)] p-4 space-y-3">
        <div className="flex items-center gap-2 text-sm font-semibold">
          <KeyRound className="size-4 text-[var(--primary-text)]" />
          <span>{t('sdkTokensTitle')}</span>
        </div>

        {createdToken && (
          <div className="rounded-xl bg-[var(--primary-soft)] p-3 space-y-1.5">
            <div className="text-xs font-medium text-[var(--primary-text)]">
              {t('tokenOnceBanner')}
            </div>
            <div className="flex items-center gap-2">
              <code className="min-w-0 flex-1 overflow-x-auto rounded-lg bg-[var(--block)] px-2.5 py-1.5 font-mono text-xs text-[var(--text)]">
                {createdToken}
              </code>
              <button
                type="button"
                onClick={async () => {
                  await copyToClipboard(createdToken)
                  void showToast('success', t('copied'))
                }}
                className="inline-flex h-8 shrink-0 items-center gap-1 rounded-lg bg-[var(--brand)] px-3 text-xs font-medium text-white"
              >
                <Copy className="size-3.5" />
                {t('copyCode')}
              </button>
            </div>
          </div>
        )}

        <div className="grid grid-cols-1 gap-2 md:grid-cols-12">
          <input
            className="ff-input md:col-span-4"
            value={newName}
            onChange={(e) => setNewName(e.target.value)}
            placeholder={t('tokenName')}
          />
          <div className="md:col-span-4">
            <AppSelect
              value={newScope}
              onValueChange={(v) =>
                setNewScope(
                  v === 'client_eval' ? 'client_eval' : 'server_snapshot',
                )
              }
              options={[
                { value: 'server_snapshot', label: t('scopeServer') },
                { value: 'client_eval', label: t('scopeClient') },
              ]}
            />
          </div>
          {newScope === 'client_eval' ? (
            <input
              className="ff-input font-mono text-xs md:col-span-2"
              value={allowedFlagsText}
              onChange={(e) => setAllowedFlagsText(e.target.value)}
              placeholder="flag_a, flag_b"
            />
          ) : (
            <div className="hidden md:block md:col-span-2" />
          )}
          <button
            type="button"
            onClick={() => void handleCreateToken()}
            disabled={!newName.trim()}
            className="inline-flex h-8 pointer-coarse:h-10 items-center justify-center gap-1 rounded-lg bg-[var(--brand)] px-3 text-xs font-medium text-white ff-hover-primary disabled:opacity-50 md:col-span-2"
          >
            <Plus className="size-3.5" />
            {t('createToken')}
          </button>
        </div>

        <div className="space-y-1.5">
          {tokens.map((tk) => (
            <div
              key={tk.id}
              className="flex items-center justify-between gap-2 rounded-xl bg-[var(--block-2)] px-3 py-2"
            >
              <div className="min-w-0">
                <div className="flex items-center gap-2 text-xs font-medium">
                  <span className="truncate">{tk.name}</span>
                  <span className="font-mono text-[11px] text-[var(--text-3)]">
                    {tk.tokenPrefix}
                  </span>
                  {tk.revokedAt && <StatusBadge status="rejected" />}
                </div>
                <div className="text-[11px] text-[var(--text-3)]">
                  {tk.scope}
                  {tk.allowedFlags?.length > 0
                    ? ` · allowed: ${tk.allowedFlags.join(', ')}`
                    : ''}
                </div>
              </div>
              {!tk.revokedAt && (
                <button
                  type="button"
                  onClick={() => void handleRevoke(tk)}
                  className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-lg text-[var(--text-3)] hover:bg-[var(--danger-soft)] hover:text-[var(--danger-text)]"
                >
                  <Trash2 className="size-3.5" />
                </button>
              )}
            </div>
          ))}
        </div>
      </section>

      {/* Row 4: SDK Consumption Snippets */}
      <section className="rounded-2xl bg-[var(--block)] p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="text-sm font-semibold">{t('sdkGuideTitle')}</div>
          <div className="flex items-center gap-2">
            <div className="inline-flex rounded-[12px] bg-[var(--fill)] p-0.5">
              {(['go', 'ts'] as const).map((lang) => (
                <button
                  key={lang}
                  type="button"
                  onClick={() => setCodeLang(lang)}
                  className={`h-[28px] rounded-[10px] px-3 text-xs font-medium ${
                    codeLang === lang
                      ? 'bg-[var(--segment)] text-[var(--text)]'
                      : 'text-[var(--text-2)]'
                  }`}
                >
                  {lang === 'go' ? 'Go SDK' : 'TypeScript'}
                </button>
              ))}
            </div>
            <button
              type="button"
              onClick={async () => {
                await copyToClipboard(codeLang === 'go' ? goSnippet : tsSnippet)
                void showToast('success', t('copied'))
              }}
              className="inline-flex h-8 items-center gap-1 rounded-lg bg-[var(--fill-button)] px-2.5 text-xs font-medium text-[var(--text)] ff-hover-button"
            >
              <Copy className="size-3.5" />
              {t('copyCode')}
            </button>
          </div>
        </div>
        <pre className="overflow-x-auto rounded-xl bg-[var(--block-2)] p-3.5 font-mono text-xs leading-relaxed text-[var(--text)]">
          {codeLang === 'go' ? goSnippet : tsSnippet}
        </pre>
      </section>
    </div>
  )
}
