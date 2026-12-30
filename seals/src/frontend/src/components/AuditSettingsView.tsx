import { useCallback, useEffect, useState } from 'react'
import {
  BellRing,
  Download,
  History,
  Radar,
  Search,
  Send,
  Settings2,
  ShieldCheck,
  UserPlus,
  Users,
  X,
} from 'lucide-react'
import { AppSelect } from '@/components/AppSelect'
import { UsageNoBadge, UserChip } from '@/components/SealBadges'
import {
  fetchAuditLogs,
  fetchSettings,
  scanOverdueApi,
  testAlertApi,
  updateSettingsApi,
} from '@/lib/api'
import { formatDateTimeShort } from '@/lib/domain'
import { pickDooTaskGroups, pickDooTaskUsers, showToast } from '@/lib/dootask'
import { useLocale } from '@/lib/i18n'
import type { AlertSettings, AuditLogRecord, MeResponse } from '@/lib/types'

const AUDIT_ACTIONS = [
  'all',
  'request_created',
  'request_approved',
  'request_rejected',
  'stamped',
  'checked_out',
  'returned',
  'proof_uploaded',
  'archived',
  'overdue_alert',
  'seal_created',
  'seal_updated',
  'seal_disabled',
  'seal_enabled',
]

export function AuditSettingsView({
  me,
  refreshKey,
  exporting,
  onExportXlsx,
  onSelectRequest,
  onMutated,
}: {
  me: MeResponse | null
  refreshKey: number
  exporting: boolean
  onExportXlsx: () => void
  onSelectRequest: (id: string) => void
  onMutated: () => void
}) {
  const { t } = useLocale()
  const [subTab, setSubTab] = useState<'audit' | 'settings'>('audit')

  // Audit logs state
  const [logs, setLogs] = useState<Array<AuditLogRecord>>([])
  const [actionFilter, setActionFilter] = useState('all')
  const [keyword, setKeyword] = useState('')
  const [loadedLogs, setLoadedLogs] = useState(false)

  // Settings state
  const [settings, setSettings] = useState<AlertSettings | null>(
    me?.settings ?? null,
  )
  const [manualDialogId, setManualDialogId] = useState('')
  const [savingSettings, setSavingSettings] = useState(false)
  const [testingAlert, setTestingAlert] = useState(false)
  const [scanning, setScanning] = useState(false)

  const loadLogs = useCallback(async () => {
    try {
      const res = await fetchAuditLogs({ action: actionFilter, keyword })
      setLogs(res.items ?? [])
      setLoadedLogs(true)
    } catch (err) {
      setLoadedLogs(true)
      await showToast('error', (err as Error).message)
    }
  }, [actionFilter, keyword])

  useEffect(() => {
    void loadLogs()
  }, [loadLogs, refreshKey])

  useEffect(() => {
    void fetchSettings()
      .then((res) => {
        setSettings(res.settings)
        setManualDialogId(
          res.settings.defaultAlertDialogId > 0
            ? String(res.settings.defaultAlertDialogId)
            : '',
        )
      })
      .catch(() => {})
  }, [refreshKey])

  async function handlePickGroup() {
    const existing =
      settings && settings.defaultAlertDialogId > 0
        ? [
            {
              dialogId: settings.defaultAlertDialogId,
              name: settings.defaultAlertDialogName,
            },
          ]
        : []
    const res = await pickDooTaskGroups({
      selected:
        settings && settings.defaultAlertDialogId > 0
          ? [settings.defaultAlertDialogId]
          : [],
      existing,
    })
    if (res.status === 'picked' && res.groups.length > 0) {
      const g = res.groups[0]
      setSettings((prev) =>
        prev
          ? {
              ...prev,
              defaultAlertDialogId: g.dialogId,
              defaultAlertDialogName: g.name,
            }
          : prev,
      )
      setManualDialogId(String(g.dialogId))
    } else if (res.status === 'unsupported') {
      await showToast('info', '请在工作台内选群，或直接输入群会话 ID')
    }
  }

  async function handlePickLegalApprover() {
    const picked = await pickDooTaskUsers({
      selected:
        settings && settings.defaultLegalApproverId > 0
          ? [settings.defaultLegalApproverId]
          : [],
      max: 1,
    })
    if (picked.status === 'picked' && picked.users.length > 0) {
      const u = picked.users[0]
      setSettings((prev) =>
        prev
          ? {
              ...prev,
              defaultLegalApproverId: u.userid,
              defaultLegalApproverName: u.nickname,
              defaultLegalApproverAvatar: u.avatar ?? '',
            }
          : prev,
      )
    } else if (picked.status === 'unsupported') {
      await showToast('info', '请在工作台内使用组织通讯录选人')
    }
  }

  async function handleSaveSettings() {
    if (!settings) return
    setSavingSettings(true)
    try {
      const parsedId = Number(manualDialogId.trim()) || 0
      const res = await updateSettingsApi({
        ...settings,
        defaultAlertDialogId: parsedId,
        defaultAlertDialogName:
          parsedId > 0
            ? settings.defaultAlertDialogName || `法务行政告警群 #${parsedId}`
            : '',
      })
      setSettings(res.settings)
      onMutated()
      await showToast('success', '内控告警与审批配置已保存')
    } catch (err) {
      await showToast('error', (err as Error).message)
    } finally {
      setSavingSettings(false)
    }
  }

  async function handleTestAlert() {
    setTestingAlert(true)
    try {
      const res = await testAlertApi()
      await showToast(res.sent ? 'success' : 'info', res.message)
    } catch (err) {
      await showToast('error', (err as Error).message)
    } finally {
      setTestingAlert(false)
    }
  }

  async function handleScanOverdue() {
    setScanning(true)
    try {
      const res = await scanOverdueApi()
      await showToast(
        'success',
        `扫描完成：${res.result.scannedOutings} 笔外带，${res.result.overdueOutings} 枚超期，发送 ${res.result.alertsSent} 条告警`,
      )
      onMutated()
      await loadLogs()
    } catch (err) {
      await showToast('error', (err as Error).message)
    } finally {
      setScanning(false)
    }
  }

  const isAdmin = me?.isAdmin ?? false

  return (
    <div className="space-y-4">
      {/* Sub-navigation + Export */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="inline-flex items-center gap-0.5 rounded-[12px] bg-[var(--fill)] p-0.5 select-none">
          <button
            type="button"
            onClick={() => setSubTab('audit')}
            className={`inline-flex h-[28px] items-center gap-1.5 rounded-[10px] px-3 text-xs transition ${
              subTab === 'audit'
                ? 'bg-[var(--segment)] font-semibold text-foreground shadow-[var(--segment-shadow)]'
                : 'font-medium text-muted-foreground hover:text-foreground'
            }`}
          >
            <History className="h-3.5 w-3.5" />
            <span className="leading-none">{t('auditLogTab')}</span>
          </button>
          <button
            type="button"
            onClick={() => setSubTab('settings')}
            className={`inline-flex h-[28px] items-center gap-1.5 rounded-[10px] px-3 text-xs transition ${
              subTab === 'settings'
                ? 'bg-[var(--segment)] font-semibold text-foreground shadow-[var(--segment-shadow)]'
                : 'font-medium text-muted-foreground hover:text-foreground'
            }`}
          >
            <Settings2 className="h-3.5 w-3.5" />
            <span className="leading-none">{t('settingsTab')}</span>
          </button>
        </div>

        <button
          type="button"
          disabled={exporting}
          onClick={onExportXlsx}
          className="inline-flex h-8 shrink-0 items-center gap-1.5 rounded-full bg-[var(--block)] px-3.5 text-xs font-medium text-[var(--text)] sl-hover-block disabled:opacity-50"
        >
          <Download className="h-3.5 w-3.5 text-[var(--primary-text)]" />
          <span>{exporting ? t('exporting') : '导出双表台账 (.xlsx)'}</span>
        </button>
      </div>

      {subTab === 'audit' ? (
        <div className="space-y-3">
          {/* Filter Bar */}
          <div className="flex flex-wrap items-center gap-2">
            <div className="relative min-w-[200px] flex-1">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[var(--text-3)]" />
              <input
                type="text"
                value={keyword}
                onChange={(e) => setKeyword(e.target.value)}
                placeholder="搜索操作人、用印编号、印章或详情..."
                className="sl-input with-icon bg-[var(--block)]"
              />
              {keyword && (
                <button
                  type="button"
                  onClick={() => setKeyword('')}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[var(--text-3)] hover:text-[var(--text)]"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              )}
            </div>

            <AppSelect
              variant="pill"
              value={actionFilter}
              onValueChange={setActionFilter}
              options={AUDIT_ACTIONS.map((a) => ({
                value: a,
                label: t(`action_${a}`),
              }))}
            />
          </div>

          {/* Audit Timeline */}
          {!loadedLogs ? (
            <div className="space-y-2 rounded-2xl bg-[var(--block)] p-4">
              <div className="h-12 animate-pulse rounded-xl bg-[var(--fill)]" />
              <div className="h-12 animate-pulse rounded-xl bg-[var(--fill)]" />
            </div>
          ) : logs.length === 0 ? (
            <div className="rounded-2xl bg-[var(--block)] px-6 py-12 text-center">
              <ShieldCheck className="mx-auto h-9 w-9 text-[var(--text-4)]" />
              <div className="mt-2 text-sm font-semibold text-[var(--text-2)]">
                {t('emptyAudit')}
              </div>
            </div>
          ) : (
            <div className="overflow-hidden rounded-2xl bg-[var(--block)]">
              <div className="divide-y divide-[var(--separator)]">
                {logs.map((log) => (
                  <div
                    key={log.id}
                    onClick={() => {
                      if (log.requestId) onSelectRequest(log.requestId)
                    }}
                    className={`flex flex-col gap-1.5 px-4 py-3 text-xs transition sm:flex-row sm:items-center sm:justify-between ${
                      log.requestId
                        ? 'cursor-pointer hover:bg-[var(--block-hover)]'
                        : ''
                    }`}
                  >
                    <div className="min-w-0 flex-1 space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="inline-flex rounded-md bg-[var(--fill)] px-2 py-0.5 text-[11px] font-semibold text-[var(--text)]">
                          {t(`action_${log.action}`)}
                        </span>
                        {log.usageNo && <UsageNoBadge usageNo={log.usageNo} />}
                        {log.sealName && (
                          <span className="truncate text-[11px] text-[var(--text-3)]">
                            {log.sealName}
                          </span>
                        )}
                      </div>
                      <div className="text-[var(--text-2)]">{log.detail}</div>
                    </div>

                    <div className="flex shrink-0 items-center justify-between gap-3 sm:flex-col sm:items-end">
                      <UserChip
                        userid={log.actorId}
                        name={log.actorName}
                        avatar={log.actorAvatar}
                        size="xs"
                      />
                      <span className="font-mono text-[11px] text-[var(--text-3)]">
                        {formatDateTimeShort(log.createdAt)}
                      </span>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
          {/* Overdue Alert Settings Card */}
          <div className="rounded-2xl bg-[var(--block)] p-5">
            <div className="flex items-center gap-2 text-sm font-semibold text-[var(--text)]">
              <BellRing className="h-4 w-4 text-[var(--primary-text)]" />
              <span>外带超期未还告警配置</span>
            </div>
            <p className="mt-1 text-xs text-[var(--text-3)]">
              后台每 5 分钟自动扫描超过预计归还时间的外带印章，自动标红并按日去重推送催还通知。
            </p>

            {settings && (
              <div className="mt-4 space-y-4">
                <div>
                  <label className="mb-1.5 block text-xs font-medium text-[var(--text-2)]">
                    法务行政告警群（群会话）
                  </label>
                  <div className="flex items-center gap-2">
                    <input
                      type="text"
                      disabled={!isAdmin}
                      value={manualDialogId}
                      onChange={(e) => setManualDialogId(e.target.value)}
                      placeholder="群会话 ID（可点右侧按钮选群）"
                      className="sl-input font-mono"
                    />
                    <button
                      type="button"
                      disabled={!isAdmin}
                      onClick={() => void handlePickGroup()}
                      className="inline-flex h-10 md:h-8 shrink-0 items-center gap-1 rounded-lg bg-[var(--fill-button)] px-3 text-xs font-medium text-[var(--text)] sl-hover-fill disabled:opacity-50"
                    >
                      <Users className="h-3.5 w-3.5 text-[var(--primary-text)]" />
                      <span>选择群组</span>
                    </button>
                  </div>
                  {settings.defaultAlertDialogName && (
                    <div className="mt-1 text-[11px] text-[var(--primary-text)]">
                      当前配置：{settings.defaultAlertDialogName}
                    </div>
                  )}
                </div>

                <div className="space-y-3 rounded-xl bg-[var(--fill-subtle)] p-3.5">
                  <div className="flex items-center justify-between gap-3">
                    <div>
                      <div className="text-xs font-medium text-[var(--text)]">
                        启用外带超期自动告警
                      </div>
                      <div className="text-[11px] text-[var(--text-3)]">
                        关闭后仅在页面标红，不自动推送消息
                      </div>
                    </div>
                    <button
                      type="button"
                      role="switch"
                      disabled={!isAdmin}
                      aria-checked={settings.overdueAlertEnabled}
                      onClick={() =>
                        setSettings((p) =>
                          p
                            ? {
                                ...p,
                                overdueAlertEnabled: !p.overdueAlertEnabled,
                              }
                            : p,
                        )
                      }
                      className="sl-switch disabled:opacity-50"
                    />
                  </div>
                  <div className="h-px bg-[var(--separator)]" />
                  <div className="flex items-center justify-between gap-3">
                    <span className="text-xs text-[var(--text)]">
                      推送至法务行政告警群
                    </span>
                    <button
                      type="button"
                      role="switch"
                      disabled={!isAdmin}
                      aria-checked={settings.notifyGroupOnOverdue}
                      onClick={() =>
                        setSettings((p) =>
                          p
                            ? {
                                ...p,
                                notifyGroupOnOverdue: !p.notifyGroupOnOverdue,
                              }
                            : p,
                        )
                      }
                      className="sl-switch disabled:opacity-50"
                    />
                  </div>
                  <div className="flex items-center justify-between gap-3">
                    <span className="text-xs text-[var(--text)]">
                      同时私信提醒印章保管人
                    </span>
                    <button
                      type="button"
                      role="switch"
                      disabled={!isAdmin}
                      aria-checked={settings.notifyKeeperOnOverdue}
                      onClick={() =>
                        setSettings((p) =>
                          p
                            ? {
                                ...p,
                                notifyKeeperOnOverdue: !p.notifyKeeperOnOverdue,
                              }
                            : p,
                        )
                      }
                      className="sl-switch disabled:opacity-50"
                    />
                  </div>
                  <div className="flex items-center justify-between gap-3">
                    <span className="text-xs text-[var(--text)]">
                      同时私信催促借用人归还
                    </span>
                    <button
                      type="button"
                      role="switch"
                      disabled={!isAdmin}
                      aria-checked={settings.notifyBorrowerOnOverdue}
                      onClick={() =>
                        setSettings((p) =>
                          p
                            ? {
                                ...p,
                                notifyBorrowerOnOverdue:
                                  !p.notifyBorrowerOnOverdue,
                              }
                            : p,
                        )
                      }
                      className="sl-switch disabled:opacity-50"
                    />
                  </div>
                </div>

                <div>
                  <label className="mb-1.5 block text-xs font-medium text-[var(--text-2)]">
                    默认法务终审人（新建用印自动预填）
                  </label>
                  <div className="flex items-center justify-between gap-2 rounded-xl bg-[var(--fill)] px-3 py-2">
                    {settings.defaultLegalApproverId > 0 ? (
                      <UserChip
                        userid={settings.defaultLegalApproverId}
                        name={settings.defaultLegalApproverName}
                        avatar={settings.defaultLegalApproverAvatar}
                      />
                    ) : (
                      <span className="text-xs text-[var(--text-3)]">
                        未设置（默认由印章保管人审批）
                      </span>
                    )}
                    <button
                      type="button"
                      disabled={!isAdmin}
                      onClick={() => void handlePickLegalApprover()}
                      className="inline-flex h-7 shrink-0 items-center gap-1 rounded-full bg-[var(--block)] px-2.5 text-xs font-medium text-[var(--text)] sl-hover-block disabled:opacity-50"
                    >
                      <UserPlus className="h-3.5 w-3.5 text-[var(--primary-text)]" />
                      <span>选人</span>
                    </button>
                  </div>
                </div>

                {isAdmin && (
                  <div className="flex flex-wrap items-center gap-2 pt-1">
                    <button
                      type="button"
                      disabled={savingSettings}
                      onClick={() => void handleSaveSettings()}
                      className="inline-flex h-8 items-center rounded-full bg-primary px-4 text-xs font-medium text-primary-foreground sl-hover-primary disabled:opacity-50"
                    >
                      {savingSettings ? '保存中...' : '保存内控配置'}
                    </button>
                    <button
                      type="button"
                      disabled={testingAlert}
                      onClick={() => void handleTestAlert()}
                      className="inline-flex h-8 items-center gap-1.5 rounded-full bg-[var(--fill-button)] px-3.5 text-xs font-medium text-[var(--text)] sl-hover-fill disabled:opacity-50"
                    >
                      <Send className="h-3.5 w-3.5 text-[var(--primary-text)]" />
                      <span>{testingAlert ? '发送中...' : '测试告警通道'}</span>
                    </button>
                    <button
                      type="button"
                      disabled={scanning}
                      onClick={() => void handleScanOverdue()}
                      className="inline-flex h-8 items-center gap-1.5 rounded-full bg-[var(--fill-button)] px-3.5 text-xs font-medium text-[var(--text)] sl-hover-fill disabled:opacity-50"
                    >
                      <Radar className="h-3.5 w-3.5 text-[var(--warning-text)]" />
                      <span>{scanning ? t('scanning') : t('scanOverdue')}</span>
                    </button>
                  </div>
                )}
              </div>
            )}
          </div>

          {/* Compliance Governance Summary Card */}
          <div className="rounded-2xl bg-[var(--block)] p-5">
            <div className="flex items-center gap-2 text-sm font-semibold text-[var(--text)]">
              <ShieldCheck className="h-4 w-4 text-[var(--primary-text)]" />
              <span>企业印章内控红线机制</span>
            </div>
            <div className="mt-3 space-y-2.5 text-xs text-[var(--text-2)]">
              <div className="rounded-xl bg-[var(--fill-subtle)] p-3">
                <div className="font-semibold text-[var(--text)]">
                  1. 外带借出事务互斥锁（SEAL_CHECKED_OUT）
                </div>
                <p className="mt-1 leading-relaxed text-[var(--text-3)]">
                  同一枚实体印章外带借出且未完成「验章归还」前，后端在数据库事务锁内严格拦截任何并发外带借出申请或借出执行。
                </p>
              </div>
              <div className="rounded-xl bg-[var(--fill-subtle)] p-3">
                <div className="font-semibold text-[var(--text)]">
                  2. 强制盖章留底扫描件归档门禁（PROOF_REQUIRED）
                </div>
                <p className="mt-1 leading-relaxed text-[var(--text-3)]">
                  对开启强制留底的印章，必须上传盖章后照片（JPG/PNG/WebP）或 PDF 扫描件方可标记「已用印归档」，杜绝用印无据可查。
                </p>
              </div>
              <div className="rounded-xl bg-[var(--fill-subtle)] p-3">
                <div className="font-semibold text-[var(--text)]">
                  3. 全年连续防伪用印编号 + 不可篡改审计存证
                </div>
                <p className="mt-1 leading-relaxed text-[var(--text-3)]">
                  每次确认盖章或确认借出均原子分配全年连续唯一编号（如 SEAL-2026-0001），审批、盖章、外带、验还与归档全程记入只追加审计日志。
                </p>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
