import { useEffect, useState } from 'react'
import { RefreshCw, ShieldCheck, Trash2, UserPlus } from 'lucide-react'
import { api, ApiError } from '@/lib/api'
import { hostSelectUsers, hostToast } from '@/lib/dootask'
import { useI18n } from '@/lib/i18n'
import type {
  AuthUser,
  CoverageRuleRecord,
  OutboxRecord,
  RoleBindingRecord,
  RosterEventRecord,
  ShiftTemplateRecord,
  StoreRecord,
} from '@/lib/types'
import { AppSelect } from './AppSelect'
import {
  FieldLabel,
  PrimaryButton,
  RightDrawer,
  SecondaryButton,
  StatusPill,
} from './CommonUI'

export interface SettingsDrawerProps {
  open: boolean
  onClose: () => void
  user: AuthUser | null
  stores: StoreRecord[]
  templates: ShiftTemplateRecord[]
  rules: CoverageRuleRecord[]
  onRefresh: () => void
}

export default function SettingsDrawer({
  open,
  onClose,
  user,
  stores,
  templates,
  rules,
  onRefresh,
}: SettingsDrawerProps) {
  const { lang, t } = useI18n()
  const [subTab, setSubTab] = useState<'rules' | 'outbox' | 'roles' | 'audit'>(
    'rules',
  )
  const [outbox, setOutbox] = useState<OutboxRecord[]>([])
  const [audit, setAudit] = useState<RosterEventRecord[]>([])
  const [roles, setRoles] = useState<RoleBindingRecord[]>([])
  const [busy, setBusy] = useState(false)

  // Quick template create
  const [tplStore, setTplStore] = useState('')
  const [tplName, setTplName] = useState('')
  const [tplPos, setTplPos] = useState('收银')
  const [tplStart, setTplStart] = useState('09:00')
  const [tplEnd, setTplEnd] = useState('17:00')

  const loadOps = async () => {
    try {
      const [ob, au, rb] = await Promise.all([
        api.listOutbox().catch(() => ({ outbox: [] })),
        api.listAudit().catch(() => ({ events: [] })),
        api.listRoles().catch(() => ({ bindings: [] })),
      ])
      setOutbox(ob.outbox)
      setAudit(au.events)
      setRoles(rb.bindings)
    } catch {
      // ignore
    }
  }

  useEffect(() => {
    if (!open) return
    setTplStore(stores[0]?.id || 'store_thwxc')
    loadOps()
  }, [open, stores])

  const handleAddTemplate = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!tplName.trim()) return
    setBusy(true)
    try {
      await api.createTemplate({
        storeId: tplStore,
        name: tplName.trim(),
        position: tplPos,
        startTime: tplStart,
        endTime: tplEnd,
        breakMinutes: tplEnd <= tplStart ? 0 : 60,
      })
      setTplName('')
      await hostToast(
        'success',
        lang === 'en' ? 'Shift template added' : '班次模板已创建',
      )
      onRefresh()
    } catch (err) {
      await hostToast(
        'error',
        err instanceof ApiError ? err.message : String(err),
      )
    } finally {
      setBusy(false)
    }
  }

  const handleRetryOutbox = async (id: string) => {
    setBusy(true)
    try {
      const res = await api.retryOutbox(id)
      await hostToast(
        res.delivered ? 'success' : 'warning',
        res.delivered
          ? lang === 'en'
            ? 'Notification sent'
            : '通知重发成功'
          : res.record.lastError || '重试未送达',
      )
      await loadOps()
    } catch (err) {
      await hostToast(
        'error',
        err instanceof ApiError ? err.message : String(err),
      )
    } finally {
      setBusy(false)
    }
  }

  const handleGrantRole = async (role: string) => {
    const picked = await hostSelectUsers({ max: 1 })
    if (!picked || picked.length === 0) return
    setBusy(true)
    try {
      await api.upsertRole({
        userid: picked[0],
        role,
        storeId: tplStore || '',
      })
      await hostToast(
        'success',
        lang === 'en' ? 'Role granted' : '角色授权已保存',
      )
      await loadOps()
    } catch (err) {
      await hostToast(
        'error',
        err instanceof ApiError ? err.message : String(err),
      )
    } finally {
      setBusy(false)
    }
  }

  const handleRevokeRole = async (id: string) => {
    setBusy(true)
    try {
      await api.deleteRole(id)
      await hostToast('success', lang === 'en' ? 'Role revoked' : '授权已撤销')
      await loadOps()
    } catch (err) {
      await hostToast(
        'error',
        err instanceof ApiError ? err.message : String(err),
      )
    } finally {
      setBusy(false)
    }
  }

  return (
    <RightDrawer
      open={open}
      onClose={onClose}
      title={t('settings')}
      widthClass="md:w-[640px]"
      footer={<SecondaryButton onClick={onClose}>{t('btnClose')}</SecondaryButton>}
    >
      <div className="mb-4 inline-flex max-w-full overflow-x-auto rounded-[12px] bg-[var(--fill)] p-0.5 sh-no-scrollbar">
        {(
          [
            ['rules', lang === 'en' ? 'Templates & Rules' : '班次与覆盖规则'],
            ['outbox', lang === 'en' ? 'Outbox Queue' : '通知队列'],
            ['roles', lang === 'en' ? 'Roles' : '角色授权'],
            ['audit', lang === 'en' ? 'Audit Trail' : '审计日志'],
          ] as const
        ).map(([key, label]) => (
          <button
            key={key}
            type="button"
            onClick={() => setSubTab(key)}
            className={`h-[28px] shrink-0 rounded-[10px] px-3 text-xs font-medium transition-colors whitespace-nowrap ${
              subTab === key
                ? 'bg-[var(--segment)] text-[var(--text)]'
                : 'text-[var(--text-2)] hover:text-[var(--text)]'
            }`}
            style={
              subTab === key ? { boxShadow: 'var(--segment-shadow)' } : undefined
            }
          >
            {label}
          </button>
        ))}
      </div>

      {subTab === 'rules' ? (
        <div className="space-y-5">
          <div>
            <div className="mb-2 text-xs font-semibold text-[var(--text-2)]">
              {lang === 'en' ? 'Stores & Timezone Rules' : '门店营业与休息规则'}
            </div>
            <div className="divide-y divide-[var(--separator)] rounded-xl bg-[var(--block-2)]">
              {stores.map((s) => (
                <div
                  key={s.id}
                  className="flex flex-wrap items-center justify-between gap-2 px-3.5 py-2.5 text-xs"
                >
                  <div>
                    <span className="font-medium text-[var(--text)]">
                      {s.name}
                    </span>
                    <span className="ml-2 text-[var(--text-3)]">
                      {s.code} · {s.timezone} · {s.openTime}-{s.closeTime}
                    </span>
                  </div>
                  <span className="tabular-nums text-[var(--text-2)]">
                    {lang === 'en'
                      ? `Min Rest ${s.minRestHours}h · Max Shift ${s.maxConsecutiveHours}h`
                      : `最小休息 ${s.minRestHours}h · 最大连班 ${s.maxConsecutiveHours}h`}
                  </span>
                </div>
              ))}
            </div>
          </div>

          <div>
            <div className="mb-2 text-xs font-semibold text-[var(--text-2)]">
              {lang === 'en' ? 'Minimum Coverage Rules' : '岗位最小覆盖规则'}
            </div>
            <div className="divide-y divide-[var(--separator)] rounded-xl bg-[var(--block-2)]">
              {rules.map((r) => (
                <div
                  key={r.id}
                  className="flex items-center justify-between gap-2 px-3.5 py-2.5 text-xs"
                >
                  <div>
                    <span className="font-medium text-[var(--text)]">
                      {r.position}
                    </span>
                    <span className="ml-2 text-[var(--text-3)]">
                      {r.shiftTemplateName} · 周[{r.dayMask}]
                    </span>
                  </div>
                  <StatusPill
                    label={
                      lang === 'en'
                        ? `Req ${r.requiredCount}`
                        : `需 ${r.requiredCount} 人`
                    }
                    tone="info"
                  />
                </div>
              ))}
            </div>
          </div>

          <div>
            <div className="mb-2 text-xs font-semibold text-[var(--text-2)]">
              {lang === 'en' ? 'Shift Templates' : '班次模板'}
            </div>
            <div className="divide-y divide-[var(--separator)] rounded-xl bg-[var(--block-2)]">
              {templates.map((tpl) => (
                <div
                  key={tpl.id}
                  className="flex items-center justify-between gap-2 px-3.5 py-2.5 text-xs"
                >
                  <div className="flex items-center gap-2">
                    <span
                      className="h-2.5 w-2.5 rounded-full shrink-0"
                      style={{ backgroundColor: tpl.color }}
                    />
                    <span className="font-medium text-[var(--text)]">
                      {tpl.name}
                    </span>
                    <span className="text-[var(--text-3)]">
                      {tpl.position} · {tpl.startTime}-{tpl.endTime}
                    </span>
                  </div>
                  {tpl.crossesMidnight ? (
                    <StatusPill label={t('overnightTag')} tone="info" />
                  ) : null}
                </div>
              ))}
            </div>
          </div>

          {user?.canManage ? (
            <form
              onSubmit={handleAddTemplate}
              className="space-y-3 rounded-xl bg-[var(--block-2)] p-3.5"
            >
              <div className="text-xs font-semibold text-[var(--text)]">
                {lang === 'en' ? 'Add Shift Template' : '快速新增班次模板'}
              </div>
              <div className="grid grid-cols-2 gap-2.5">
                <div className="min-w-0">
                  <FieldLabel>{lang === 'en' ? 'Store' : '门店'}</FieldLabel>
                  <AppSelect
                    value={tplStore}
                    onValueChange={setTplStore}
                    options={stores.map((s) => ({
                      value: s.id,
                      label: s.name,
                    }))}
                  />
                </div>
                <div className="min-w-0">
                  <FieldLabel>{lang === 'en' ? 'Name' : '模板名称'}</FieldLabel>
                  <input
                    type="text"
                    className="sh-input"
                    value={tplName}
                    onChange={(e) => setTplName(e.target.value)}
                    placeholder={lang === 'en' ? 'Mid Shift' : '中班'}
                    required
                  />
                </div>
              </div>
              <div className="grid grid-cols-3 gap-2.5">
                <div className="min-w-0">
                  <FieldLabel>{lang === 'en' ? 'Position' : '岗位'}</FieldLabel>
                  <AppSelect
                    value={tplPos}
                    onValueChange={setTplPos}
                    options={[
                      { value: '收银', label: '收银' },
                      { value: '服务台', label: '服务台' },
                      { value: '夜班补货', label: '夜班补货' },
                    ]}
                  />
                </div>
                <div className="min-w-0">
                  <FieldLabel>{lang === 'en' ? 'Start' : '开始'}</FieldLabel>
                  <input
                    type="time"
                    className="sh-input"
                    value={tplStart}
                    onChange={(e) => setTplStart(e.target.value)}
                  />
                </div>
                <div className="min-w-0">
                  <FieldLabel>{lang === 'en' ? 'End' : '结束'}</FieldLabel>
                  <input
                    type="time"
                    className="sh-input"
                    value={tplEnd}
                    onChange={(e) => setTplEnd(e.target.value)}
                  />
                </div>
              </div>
              <PrimaryButton type="submit" size="sm" disabled={busy}>
                {lang === 'en' ? 'Add Template' : '保存模板'}
              </PrimaryButton>
            </form>
          ) : null}
        </div>
      ) : subTab === 'outbox' ? (
        <div className="space-y-2.5">
          {outbox.length === 0 ? (
            <div className="py-8 text-center text-xs text-[var(--text-3)]">
              {t('emptyList')}
            </div>
          ) : (
            outbox.map((item) => (
              <div
                key={item.id}
                className="rounded-xl bg-[var(--block-2)] p-3 text-xs"
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0 flex-1">
                    <div className="font-medium text-[var(--text)]">
                      {item.title}
                    </div>
                    <div className="mt-1 text-[var(--text-2)]">{item.body}</div>
                    <div className="mt-1 font-mono text-[11px] text-[var(--text-3)]">
                      key: {item.dedupeKey} · attempts: {item.attempts}
                    </div>
                    {item.lastError ? (
                      <div className="mt-1 text-[var(--danger-text)]">
                        {item.lastError}
                      </div>
                    ) : null}
                  </div>
                  <div className="flex shrink-0 flex-col items-end gap-1.5">
                    <StatusPill
                      label={item.status}
                      tone={
                        item.status === 'sent'
                          ? 'success'
                          : item.status === 'failed'
                            ? 'danger'
                            : 'warning'
                      }
                    />
                    {item.status !== 'sent' ? (
                      <SecondaryButton
                        size="sm"
                        disabled={busy}
                        onClick={() => handleRetryOutbox(item.id)}
                      >
                        <RefreshCw className="h-3 w-3" />
                        {t('btnRetry')}
                      </SecondaryButton>
                    ) : null}
                  </div>
                </div>
              </div>
            ))
          )}
        </div>
      ) : subTab === 'roles' ? (
        <div className="space-y-3">
          {user?.isAdmin ? (
            <div className="flex flex-wrap gap-2">
              <SecondaryButton
                size="sm"
                disabled={busy}
                onClick={() => handleGrantRole('manager')}
              >
                <UserPlus className="h-3.5 w-3.5" />
                {lang === 'en' ? 'Add Store Manager' : '授权门店经理'}
              </SecondaryButton>
              <SecondaryButton
                size="sm"
                disabled={busy}
                onClick={() => handleGrantRole('supervisor')}
              >
                <ShieldCheck className="h-3.5 w-3.5" />
                {lang === 'en' ? 'Add Supervisor' : '授权班组主管'}
              </SecondaryButton>
            </div>
          ) : null}
          {roles.length === 0 ? (
            <div className="py-6 text-center text-xs text-[var(--text-3)]">
              {lang === 'en'
                ? 'Using default workspace administrator permissions.'
                : '当前使用默认管理员及应用安装参数配置的角色授权。'}
            </div>
          ) : (
            <div className="divide-y divide-[var(--separator)] rounded-xl bg-[var(--block-2)]">
              {roles.map((r) => (
                <div
                  key={r.id}
                  className="flex items-center justify-between gap-2 px-3.5 py-2.5 text-xs"
                >
                  <div>
                    <span className="font-medium">UID #{r.userid}</span>
                    <span className="ml-2 text-[var(--text-3)]">
                      {r.role} {r.storeId ? `· ${r.storeId}` : '· 全部门店'}
                    </span>
                  </div>
                  {user?.isAdmin ? (
                    <button
                      type="button"
                      onClick={() => handleRevokeRole(r.id)}
                      className="text-[var(--danger-text)] hover:opacity-80"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  ) : null}
                </div>
              ))}
            </div>
          )}
        </div>
      ) : (
        <div className="divide-y divide-[var(--separator)]">
          {audit.map((ev) => (
            <div key={ev.id} className="py-2.5 text-xs">
              <div className="flex items-center justify-between gap-2">
                <span className="font-medium text-[var(--text)]">
                  {ev.actorName} · {ev.action}
                </span>
                <span className="tabular-nums text-[11px] text-[var(--text-3)]">
                  {ev.createdAt.replace('T', ' ').slice(0, 19)}
                </span>
              </div>
              <div className="mt-0.5 text-[var(--text-2)]">{ev.summary}</div>
            </div>
          ))}
        </div>
      )}
    </RightDrawer>
  )
}
