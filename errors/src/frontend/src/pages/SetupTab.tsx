import { useEffect, useState } from 'react'
import {
  Copy,
  Database,
  FileJson,
  Filter,
  KeyRound,
  Plus,
  Send,
  Settings2,
  ShieldAlert,
  Trash2,
} from 'lucide-react'
import { AppSelect } from '@/components/AppSelect'
import { Modal } from '@/components/Modal'
import { ProjectDrawer } from '@/components/ProjectDrawer'
import { BatchImportDrawer } from '@/components/ReleaseAndImportDrawers'
import { t, type Lang } from '@/lib/i18n'
import type { IgnoreRule, Project, QuotaStatus, Release } from '@/lib/types'
import {
  createIgnoreRule,
  deleteIgnoreRule,
  fetchIgnoreRules,
  fetchQuotaStatus,
  rotateProjectKey,
  runRetentionCleanup,
  sendSelfTestEvent,
  toggleIgnoreRule,
} from '@/lib/api'
import { confirmAction, showToast } from '@/lib/host'
import { formatCount, formatShortDateTime } from '@/lib/utils'

interface SetupTabProps {
  lang: Lang
  projects: Project[]
  selectedProjectId: string
  releases: Release[]
  onSelectProject: (id: string) => void
  onRefreshAll: () => void
  onOpenIssue: (id: string) => void
}

export function SetupTab({
  lang,
  projects,
  selectedProjectId,
  releases,
  onSelectProject,
  onRefreshAll,
  onOpenIssue,
}: SetupTabProps) {
  const activeProjectId = selectedProjectId || projects[0]?.id || ''
  const activeProject = projects.find((p) => p.id === activeProjectId) ?? null

  const [quota, setQuota] = useState<QuotaStatus | null>(null)
  const [rules, setRules] = useState<IgnoreRule[]>([])
  const [projectDrawerOpen, setProjectDrawerOpen] = useState(false)
  const [editingProj, setEditingProj] = useState<Project | null>(null)
  const [importOpen, setImportOpen] = useState(false)
  const [revealedKey, setRevealedKey] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  // New ignore rule form
  const [ruleName, setRuleName] = useState('')
  const [ruleField, setRuleField] = useState('message')
  const [rulePattern, setRulePattern] = useState('')

  const loadSetup = async () => {
    if (!activeProjectId) return
    try {
      const [q, r] = await Promise.all([
        fetchQuotaStatus(activeProjectId),
        fetchIgnoreRules(activeProjectId),
      ])
      setQuota(q)
      setRules(r)
    } catch {
      // ignore
    }
  }

  useEffect(() => {
    void loadSetup()
  }, [activeProjectId])

  const ingestUrl =
    typeof window !== 'undefined'
      ? `${window.location.origin}/apps/errors/ingest/v1/events`
      : '/apps/errors/ingest/v1/events'

  const sampleCurl = `curl -X POST "${ingestUrl}" \\
  -H "Content-Type: application/json" \\
  -H "X-Errors-Key: <YOUR_PROJECT_INGEST_KEY>" \\
  -d '{
    "event_id": "evt-unique-001",
    "environment": "production",
    "release": "${releases[0]?.version || 'v1.4.0'}",
    "error_type": "OrderConflictError",
    "error_code": "ERR_ORDER_409",
    "message": "ERR_ORDER_409: duplicate checkout lock",
    "user_id": "anon-user-key",
    "frames": [
      { "filename": "src/checkout/orderSubmit.ts", "function": "submitOrder", "line": 42, "column": 8, "in_app": true }
    ],
    "tags": { "service": "${activeProject?.slug || 'order-core'}", "module": "checkout" },
    "context": { "url_path": "/checkout/confirm", "http_method": "POST", "status_code": 409 }
  }'`

  const copyText = async (val: string) => {
    try {
      await navigator.clipboard.writeText(val)
      showToast('success', t(lang, 'copied'))
    } catch {
      showToast('info', val)
    }
  }

  const handleRotateKey = async () => {
    if (!activeProject) return
    const ok = await confirmAction({
      title: t(lang, 'rotateKey'),
      content:
        lang === 'zh'
          ? `确认轮换项目「${activeProject.name}」的上报密钥？旧密钥将立即失效。`
          : `Rotate ingest key for "${activeProject.name}"? The previous key will stop working immediately.`,
      confirmText: t(lang, 'confirm'),
      cancelText: t(lang, 'cancel'),
      danger: true,
    })
    if (!ok) return
    setBusy(true)
    try {
      const res = await rotateProjectKey(activeProject.id)
      setRevealedKey(res.ingestKey)
      onRefreshAll()
      await loadSetup()
    } catch (e) {
      showToast('error', e instanceof Error ? e.message : 'Rotate failed')
    } finally {
      setBusy(false)
    }
  }

  const handleSelfTest = async () => {
    if (!activeProject) return
    setBusy(true)
    try {
      const res = await sendSelfTestEvent({
        projectId: activeProject.id,
        environment: activeProject.environments[0] || 'production',
        release: releases[0]?.version || 'v1.4.0',
      })
      showToast(
        'success',
        lang === 'zh'
          ? `自检事件已入库脱敏（${res.shortCode}），已剥离测试敏感头`
          : `Self-test event ingested & redacted (${res.shortCode})`,
      )
      onRefreshAll()
      await loadSetup()
      if (res.issueId) onOpenIssue(res.issueId)
    } catch (e) {
      showToast('error', e instanceof Error ? e.message : 'Self-test failed')
    } finally {
      setBusy(false)
    }
  }

  const handleCleanup = async (purgeAllSamples: boolean) => {
    if (!activeProject) return
    const ok = await confirmAction({
      title: purgeAllSamples ? t(lang, 'purgeAllSamples') : t(lang, 'runRetentionCleanup'),
      content: purgeAllSamples
        ? lang === 'zh'
          ? '确认清空当前项目的全部已采样事件明细？小时趋势表与问题累计计数将完全保留。'
          : 'Purge all stored event samples for this project? Hourly trends and total issue counts remain completely intact.'
        : lang === 'zh'
          ? `确认按策略（样本 ${activeProject.sampleRetentionDays} 天 / 小时趋势 ${activeProject.hourlyRetentionDays} 天）执行留存清理？`
          : `Run retention cleanup (${activeProject.sampleRetentionDays}d samples / ${activeProject.hourlyRetentionDays}d hourly)?`,
      confirmText: t(lang, 'confirm'),
      cancelText: t(lang, 'cancel'),
      danger: purgeAllSamples,
    })
    if (!ok) return
    setBusy(true)
    try {
      const res = await runRetentionCleanup({
        projectId: activeProject.id,
        purgeAllSamples,
      })
      showToast(
        'success',
        lang === 'zh'
          ? `清理完成：删除 ${res.run.deletedSamples} 条样本，小时趋势完整保留`
          : `Cleanup complete: removed ${res.run.deletedSamples} samples; trends preserved`,
      )
      await loadSetup()
      onRefreshAll()
    } catch (e) {
      showToast('error', e instanceof Error ? e.message : 'Cleanup failed')
    } finally {
      setBusy(false)
    }
  }

  const handleAddRule = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!activeProject || !ruleName.trim() || !rulePattern.trim()) return
    try {
      await createIgnoreRule({
        projectId: activeProject.id,
        name: ruleName.trim(),
        matchField: ruleField,
        pattern: rulePattern.trim(),
      })
      setRuleName('')
      setRulePattern('')
      showToast('success', lang === 'zh' ? '忽略规则已添加' : 'Ignore rule added')
      await loadSetup()
    } catch (err) {
      showToast('error', err instanceof Error ? err.message : 'Create failed')
    }
  }

  return (
    <div className="space-y-4">
      {/* Top Project Bar */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          {projects.length > 0 && (
            <AppSelect
              variant="pill"
              value={activeProjectId}
              onValueChange={onSelectProject}
              options={projects.map((p) => ({ value: p.id, label: `${p.name} (${p.slug})` }))}
            />
          )}
          {activeProject && (
            <button
              type="button"
              onClick={() => {
                setEditingProj(activeProject)
                setProjectDrawerOpen(true)
              }}
              className="inline-flex h-8 pointer-coarse:h-10 items-center gap-1.5 rounded-lg bg-[var(--block)] px-3 text-xs font-medium text-[var(--text-2)] err-row-hover hover:text-[var(--text)]"
            >
              <Settings2 className="h-3.5 w-3.5" />
              <span>{t(lang, 'editProject')}</span>
            </button>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={!activeProject || busy}
            onClick={() => setImportOpen(true)}
            className="inline-flex h-8 pointer-coarse:h-10 items-center gap-1.5 rounded-lg bg-[var(--block)] px-3 text-xs font-medium text-[var(--text)] err-row-hover whitespace-nowrap"
          >
            <FileJson className="h-3.5 w-3.5" />
            <span>{t(lang, 'importBatch')}</span>
          </button>
          <button
            type="button"
            disabled={!activeProject || busy}
            onClick={() => void handleSelfTest()}
            className="inline-flex h-8 pointer-coarse:h-10 items-center gap-1.5 rounded-lg bg-[var(--block)] px-3 text-xs font-medium text-[var(--primary-text)] err-row-hover whitespace-nowrap"
          >
            <Send className="h-3.5 w-3.5" />
            <span>{t(lang, 'sendTestEvent')}</span>
          </button>
          <button
            type="button"
            onClick={() => {
              setEditingProj(null)
              setProjectDrawerOpen(true)
            }}
            className="inline-flex h-8 pointer-coarse:h-10 items-center gap-1.5 rounded-lg bg-[var(--brand)] px-3.5 text-xs font-medium text-white err-hover-primary whitespace-nowrap"
          >
            <Plus className="h-3.5 w-3.5" />
            <span>{t(lang, 'newProject')}</span>
          </button>
        </div>
      </div>

      {/* Quota & Retention Health Board */}
      {activeProject && quota && (
        <div className="rounded-2xl bg-[var(--block)] p-4 md:p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Database className="h-4 w-4 text-[var(--primary-text)]" />
              <h2 className="text-sm font-semibold text-[var(--text)]">
                {t(lang, 'quotaBoardTitle')}
              </h2>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                disabled={busy}
                onClick={() => void handleCleanup(false)}
                className="inline-flex h-8 pointer-coarse:h-10 items-center rounded-lg bg-[var(--fill-button)] px-3 text-xs font-medium text-[var(--text)] err-hover-button whitespace-nowrap"
              >
                {t(lang, 'runRetentionCleanup')}
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={() => void handleCleanup(true)}
                className="inline-flex h-8 pointer-coarse:h-10 items-center rounded-lg bg-[var(--danger-soft)] px-3 text-xs font-medium text-[var(--danger-text)] whitespace-nowrap"
              >
                {t(lang, 'purgeAllSamples')}
              </button>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 lg:grid-cols-6">
            <div className="rounded-xl bg-[var(--fill-subtle)] px-3 py-2.5">
              <div className="text-[11px] text-[var(--text-3)]">{t(lang, 'quotaAccepted')}</div>
              <div className="mt-1 text-base font-semibold text-[var(--text)] tabular-nums">
                {formatCount(quota.today.acceptedCount)}
                <span className="ml-1 text-[11px] font-normal text-[var(--text-3)]">
                  / {formatCount(activeProject.dailyQuota)}
                </span>
              </div>
            </div>
            <div className="rounded-xl bg-[var(--fill-subtle)] px-3 py-2.5">
              <div className="text-[11px] text-[var(--text-3)]">{t(lang, 'quotaSampled')}</div>
              <div className="mt-1 text-base font-semibold text-[var(--primary-text)] tabular-nums">
                {formatCount(quota.today.sampledCount)}
              </div>
            </div>
            <div className="rounded-xl bg-[var(--fill-subtle)] px-3 py-2.5">
              <div className="text-[11px] text-[var(--text-3)]">{t(lang, 'quotaDeduped')}</div>
              <div className="mt-1 text-base font-semibold text-[var(--text)] tabular-nums">
                {formatCount(quota.today.dedupedCount)}
              </div>
            </div>
            <div className="rounded-xl bg-[var(--fill-subtle)] px-3 py-2.5">
              <div className="text-[11px] text-[var(--text-3)]">{t(lang, 'quotaRejected')}</div>
              <div className="mt-1 text-base font-semibold text-[var(--danger-text)] tabular-nums">
                {formatCount(quota.today.rejectedCount)}
              </div>
            </div>
            <div className="rounded-xl bg-[var(--fill-subtle)] px-3 py-2.5">
              <div className="text-[11px] text-[var(--text-3)]">{t(lang, 'storedSamples')}</div>
              <div className="mt-1 text-base font-semibold text-[var(--text)] tabular-nums">
                {formatCount(quota.storedSamples)}
              </div>
            </div>
            <div className="rounded-xl bg-[var(--fill-subtle)] px-3 py-2.5">
              <div className="text-[11px] text-[var(--text-3)]">{t(lang, 'storedHourly')}</div>
              <div className="mt-1 text-base font-semibold text-[var(--text)] tabular-nums">
                {formatCount(quota.storedHourlyRows)}
              </div>
            </div>
          </div>

          <p className="text-xs text-[var(--text-3)]">{t(lang, 'retentionHint')}</p>

          {quota.recentCleanups.length > 0 && (
            <div className="space-y-1 border-t border-[var(--separator)] pt-3 text-xs text-[var(--text-3)]">
              {quota.recentCleanups.slice(0, 3).map((rr) => (
                <div key={rr.id} className="flex flex-wrap justify-between gap-2 tabular-nums">
                  <span>
                    {rr.actorName}: -{rr.deletedSamples} samples, -{rr.deletedHourly} hourly rows
                  </span>
                  <span>{formatShortDateTime(rr.createdAt)}</span>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Ingest Key & Lightweight Protocol Documentation */}
      {activeProject && (
        <div className="rounded-2xl bg-[var(--block)] p-4 md:p-5 space-y-3.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="text-sm font-semibold text-[var(--text)]">
                {t(lang, 'ingestContractTitle')}
              </h3>
              <p className="mt-0.5 text-xs text-[var(--text-3)]">
                {t(lang, 'ingestContractDesc')}
              </p>
            </div>
            <button
              type="button"
              disabled={busy}
              onClick={() => void handleRotateKey()}
              className="inline-flex h-8 pointer-coarse:h-10 items-center gap-1.5 rounded-lg bg-[var(--fill-button)] px-3 text-xs font-medium text-[var(--text)] err-hover-button whitespace-nowrap"
            >
              <KeyRound className="h-3.5 w-3.5" />
              <span>{t(lang, 'rotateKey')}</span>
            </button>
          </div>

          <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 text-xs">
            <div className="flex items-center justify-between gap-2 rounded-xl bg-[var(--fill-subtle)] px-3 py-2.5">
              <div className="min-w-0">
                <div className="text-[11px] text-[var(--text-3)]">Ingest Endpoint (POST)</div>
                <div className="truncate font-mono text-[var(--text)]">{ingestUrl}</div>
              </div>
              <button
                type="button"
                onClick={() => void copyText(ingestUrl)}
                className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-md text-[var(--text-2)] hover:bg-[var(--fill)]"
                aria-label={t(lang, 'copy')}
              >
                <Copy className="h-3.5 w-3.5" />
              </button>
            </div>
            <div className="flex items-center justify-between gap-2 rounded-xl bg-[var(--fill-subtle)] px-3 py-2.5">
              <div className="min-w-0">
                <div className="text-[11px] text-[var(--text-3)]">
                  Project Key Prefix (SHA-256 hashed in DB)
                </div>
                <div className="truncate font-mono text-[var(--text)]">
                  {activeProject.ingestKeyPrefix}
                </div>
              </div>
              <span className="shrink-0 rounded bg-[var(--primary-soft)] px-2 py-0.5 text-[11px] text-[var(--primary-text)]">
                ≤ 64 KB
              </span>
            </div>
          </div>

          <div className="relative">
            <pre className="overflow-x-auto rounded-xl bg-[var(--block-2)] p-3.5 font-mono text-xs leading-relaxed text-[var(--text-2)]">
              {sampleCurl}
            </pre>
            <button
              type="button"
              onClick={() => void copyText(sampleCurl)}
              className="absolute top-2.5 right-2.5 inline-flex h-7 items-center gap-1 rounded-lg bg-[var(--block)] px-2.5 text-[11px] font-medium text-[var(--text-2)] hover:text-[var(--text)]"
            >
              <Copy className="h-3 w-3" />
              <span>{t(lang, 'copy')}</span>
            </button>
          </div>
        </div>
      )}

      {/* Ignore Rules */}
      {activeProject && (
        <div className="rounded-2xl bg-[var(--block)] p-4 md:p-5 space-y-3.5">
          <div className="flex items-center gap-2">
            <Filter className="h-4 w-4 text-[var(--primary-text)]" />
            <h3 className="text-sm font-semibold text-[var(--text)]">
              {t(lang, 'ignoreRulesTitle')}
            </h3>
          </div>

          <form
            onSubmit={(e) => void handleAddRule(e)}
            className="grid grid-cols-1 gap-2 sm:grid-cols-12"
          >
            <input
              type="text"
              className="err-input sm:col-span-3"
              value={ruleName}
              onChange={(e) => setRuleName(e.target.value)}
              placeholder={lang === 'zh' ? '规则名称' : 'Rule name'}
            />
            <div className="sm:col-span-3">
              <AppSelect
                value={ruleField}
                onValueChange={setRuleField}
                options={[
                  { value: 'message', label: 'message' },
                  { value: 'error_type', label: 'error_type' },
                  { value: 'error_code', label: 'error_code' },
                  { value: 'culprit', label: 'culprit' },
                ]}
              />
            </div>
            <input
              type="text"
              className="err-input font-mono sm:col-span-4"
              value={rulePattern}
              onChange={(e) => setRulePattern(e.target.value)}
              placeholder="Regex e.g. ^ResizeObserver"
            />
            <button
              type="submit"
              className="inline-flex h-8 pointer-coarse:h-10 items-center justify-center rounded-lg bg-[var(--brand)] px-3 text-xs font-medium text-white err-hover-primary sm:col-span-2 whitespace-nowrap"
            >
              {t(lang, 'addIgnoreRule')}
            </button>
          </form>

          {rules.length === 0 ? (
            <p className="py-4 text-center text-xs text-[var(--text-3)]">
              {t(lang, 'noIgnoreRules')}
            </p>
          ) : (
            <div className="divide-y divide-[var(--separator)] rounded-xl bg-[var(--fill-subtle)]">
              {rules.map((r) => (
                <div
                  key={r.id}
                  className="flex flex-wrap items-center justify-between gap-2 px-3.5 py-2.5 text-xs"
                >
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2">
                      <span className="font-medium text-[var(--text)]">{r.name}</span>
                      <span className="rounded bg-[var(--fill)] px-1.5 py-0.5 font-mono text-[11px] text-[var(--text-2)]">
                        {r.matchField}
                      </span>
                    </div>
                    <div className="mt-0.5 truncate font-mono text-[11px] text-[var(--text-3)]">
                      /{r.pattern}/i · hits: {r.hitCount}
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={async () => {
                        await toggleIgnoreRule(r.id, !r.enabled)
                        await loadSetup()
                      }}
                      className={
                        r.enabled
                          ? 'rounded-full bg-[var(--primary-soft)] px-2.5 py-1 text-[11px] font-medium text-[var(--primary-text)]'
                          : 'rounded-full bg-[var(--fill)] px-2.5 py-1 text-[11px] text-[var(--text-3)]'
                      }
                    >
                      {r.enabled ? 'ON' : 'OFF'}
                    </button>
                    <button
                      type="button"
                      onClick={async () => {
                        await deleteIgnoreRule(r.id)
                        await loadSetup()
                      }}
                      className="inline-flex h-7 w-7 items-center justify-center rounded-md text-[var(--text-3)] hover:bg-[var(--danger-soft)] hover:text-[var(--danger-text)]"
                      aria-label={t(lang, 'delete')}
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      <ProjectDrawer
        open={projectDrawerOpen}
        editingProject={editingProj}
        lang={lang}
        onClose={() => setProjectDrawerOpen(false)}
        onSaved={(createdKey) => {
          onRefreshAll()
          void loadSetup()
          if (createdKey) setRevealedKey(createdKey)
        }}
      />

      <BatchImportDrawer
        open={importOpen}
        projectId={activeProjectId}
        defaultRelease={releases[0]?.version}
        lang={lang}
        onClose={() => setImportOpen(false)}
        onImported={() => {
          onRefreshAll()
          void loadSetup()
        }}
      />

      {/* One-time revealed ingest key modal (avoids --overlay-top) */}
      <Modal
        open={Boolean(revealedKey)}
        onOpenChange={(v) => {
          if (!v) setRevealedKey(null)
        }}
        title={t(lang, 'rotatedKeyTitle')}
        description={t(lang, 'rotatedKeyHint')}
        footer={
          <button
            type="button"
            onClick={() => setRevealedKey(null)}
            className="inline-flex h-8 pointer-coarse:h-10 items-center rounded-lg bg-[var(--brand)] px-4 text-xs font-medium text-white err-hover-primary"
          >
            {t(lang, 'close')}
          </button>
        }
      >
        <div className="space-y-3">
          <div className="flex items-start gap-2 rounded-xl bg-[var(--warning-soft)] p-3 text-xs text-[var(--warning-text)]">
            <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0" />
            <span>{t(lang, 'rotatedKeyHint')}</span>
          </div>
          <div className="flex items-center gap-2 rounded-xl bg-[var(--fill)] px-3 py-2.5">
            <code className="min-w-0 flex-1 break-all font-mono text-xs text-[var(--text)]">
              {revealedKey}
            </code>
            <button
              type="button"
              onClick={() => revealedKey && void copyText(revealedKey)}
              className="inline-flex h-8 shrink-0 items-center gap-1 rounded-lg bg-[var(--block)] px-2.5 text-xs font-medium text-[var(--text)]"
            >
              <Copy className="h-3.5 w-3.5" />
              <span>{t(lang, 'copy')}</span>
            </button>
          </div>
        </div>
      </Modal>
    </div>
  )
}
