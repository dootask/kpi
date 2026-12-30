import { useEffect, useState } from 'react'
import { ShieldCheck, UserPlus, UserX } from 'lucide-react'
import { api } from '@/lib/api'
import { hostConfirm, hostSelectUsers, hostToast } from '@/lib/dootask'
import { useI18n } from '@/lib/i18n'
import type { AuditEventItem, RoleAssignment, SettingsResponse, SiteInfo } from '@/lib/types'
import { AppSelect } from './AppSelect'
import {
  FieldLabel,
  PrimaryButton,
  RightDrawer,
  SecondaryButton,
  StatusPill,
  roleLabel,
} from './CommonUI'

export default function RoleSettingsDrawer({
  open,
  sites,
  onClose,
  onChanged,
}: {
  open: boolean
  sites: SiteInfo[]
  onClose: () => void
  onChanged: () => void
}) {
  const { lang, t } = useI18n()
  const [subTab, setSubTab] = useState<'roles' | 'audit'>('roles')
  const [settings, setSettings] = useState<SettingsResponse | null>(null)
  const [events, setEvents] = useState<AuditEventItem[]>([])
  const [loading, setLoading] = useState(false)
  const [busy, setBusy] = useState(false)

  // Quick grant/delegate form
  const [siteId, setSiteId] = useState('site-hq')
  const [roleKey, setRoleKey] = useState('morning_baker')
  const [userId, setUserId] = useState('1004')
  const [userName, setUserName] = useState('马辰')
  const [validFrom, setValidFrom] = useState('2026-01-01')
  const [validTo, setValidTo] = useState('2027-12-31')
  const [isDelegate, setIsDelegate] = useState(true)

  async function loadAll() {
    setLoading(true)
    try {
      const [s, ev] = await Promise.all([
        api.getSettings().catch(() => null),
        api.listAuditEvents(40).catch(() => ({ items: [] })),
      ])
      if (s) setSettings(s)
      setEvents(ev.items)
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    if (open) {
      void loadAll()
    }
  }, [open])

  async function handlePickHostUser() {
    const picked = await hostSelectUsers({ max: 1 })
    if (picked && picked.length > 0) {
      setUserId(String(picked[0]))
      setUserName(`#${picked[0]}`)
    }
  }

  async function handleGrant() {
    const uid = Number(userId)
    if (!uid || uid <= 0) {
      await hostToast('warning', lang === 'zh' ? '请填写有效成员 ID' : 'Valid user ID required')
      return
    }
    setBusy(true)
    try {
      await api.updateRoleAssignments([
        {
          siteId,
          roleKey,
          userId: uid,
          userName: userName.trim() || `#${uid}`,
          validFrom,
          validTo,
          active: true,
          isDelegate,
        },
      ])
      await hostToast(
        'success',
        lang === 'zh'
          ? '岗位授权已更新，并已为生效版本自动生成待签收要求'
          : 'Role assignment saved & pending acks synced',
      )
      await loadAll()
      onChanged()
    } catch (e) {
      await hostToast('error', (e as Error).message)
    } finally {
      setBusy(false)
    }
  }

  async function handleToggleActive(ra: RoleAssignment) {
    const ok = await hostConfirm({
      title: ra.active
        ? lang === 'zh'
          ? '撤销岗位授权'
          : 'Revoke Role Assignment'
        : lang === 'zh'
          ? '恢复岗位授权'
          : 'Restore Role Assignment',
      content: ra.active
        ? lang === 'zh'
          ? `确定撤销 ${ra.userName} 在「${ra.siteName}」的「${roleLabel(ra.roleKey, lang)}」授权？撤权后即使已打开页面，提交或双签也将被服务端拒绝。`
          : `Revoke ${ra.userName}'s ${ra.roleKey} role? Any in-flight dual sign-off from an open tab will be rejected server-side.`
        : lang === 'zh'
          ? `恢复 ${ra.userName} 的「${roleLabel(ra.roleKey, lang)}」授权？`
          : `Restore ${ra.userName}'s ${ra.roleKey} role?`,
    })
    if (!ok) return
    setBusy(true)
    try {
      await api.updateRoleAssignments([
        {
          siteId: ra.siteId,
          roleKey: ra.roleKey,
          userId: ra.userId,
          userName: ra.userName,
          validFrom: ra.validFrom,
          validTo: ra.validTo,
          active: !ra.active,
          isDelegate: ra.isDelegate,
        },
      ])
      await hostToast(
        'success',
        ra.active
          ? lang === 'zh'
            ? '已撤销岗位授权'
            : 'Role revoked'
          : lang === 'zh'
            ? '已恢复岗位授权'
            : 'Role restored',
      )
      await loadAll()
      onChanged()
    } catch (e) {
      await hostToast('error', (e as Error).message)
    } finally {
      setBusy(false)
    }
  }

  const usedMb = settings
    ? (settings.storageUsedBytes / (1024 * 1024)).toFixed(2)
    : '0.00'

  return (
    <RightDrawer
      open={open}
      onClose={onClose}
      title={t('roleAssignmentsTitle')}
      subtitle={
        settings
          ? lang === 'zh'
            ? `附件配额 ${usedMb} MB / 2048 MB`
            : `Storage ${usedMb} MB / 2048 MB`
          : undefined
      }
      widthClass="md:w-[640px]"
    >
      <div className="mb-4 inline-flex rounded-[12px] bg-[var(--fill)] p-0.5">
        <button
          type="button"
          onClick={() => setSubTab('roles')}
          className={`h-[28px] rounded-[10px] px-3 text-xs font-medium transition-colors ${
            subTab === 'roles'
              ? 'bg-[var(--segment)] text-[var(--text)]'
              : 'text-[var(--text-2)]'
          }`}
          style={subTab === 'roles' ? { boxShadow: 'var(--segment-shadow)' } : undefined}
        >
          {lang === 'zh' ? '站点岗位授权' : 'Site Roles'}
        </button>
        <button
          type="button"
          onClick={() => setSubTab('audit')}
          className={`h-[28px] rounded-[10px] px-3 text-xs font-medium transition-colors ${
            subTab === 'audit'
              ? 'bg-[var(--segment)] text-[var(--text)]'
              : 'text-[var(--text-2)]'
          }`}
          style={subTab === 'audit' ? { boxShadow: 'var(--segment-shadow)' } : undefined}
        >
          {t('auditLogTitle')}
        </button>
      </div>

      {loading ? (
        <div className="py-12 text-center text-xs text-[var(--text-3)]">
          {t('loading')}
        </div>
      ) : subTab === 'roles' ? (
        <div className="space-y-5">
          {/* Grant / Delegate form */}
          <div className="rounded-xl bg-[var(--block-2)] p-4 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-1.5 text-xs font-semibold text-[var(--text)]">
                <UserPlus className="h-4 w-4 text-[var(--primary-text)]" />
                <span>
                  {lang === 'zh'
                    ? '新增 / 代岗授权（含有效期）'
                    : 'Grant / Delegate Role Assignment'}
                </span>
              </div>
              <SecondaryButton size="sm" onClick={handlePickHostUser}>
                {lang === 'zh' ? '从组织架构选择' : 'Pick Member'}
              </SecondaryButton>
            </div>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <FieldLabel>{lang === 'zh' ? '站点' : 'Site'}</FieldLabel>
                <AppSelect
                  value={siteId}
                  onValueChange={setSiteId}
                  options={sites.map((s) => ({ value: s.id, label: s.name }))}
                />
              </div>
              <div>
                <FieldLabel>{lang === 'zh' ? '岗位' : 'Role'}</FieldLabel>
                <AppSelect
                  value={roleKey}
                  onValueChange={setRoleKey}
                  options={[
                    { value: 'morning_baker', label: roleLabel('morning_baker', lang) },
                    { value: 'store_manager', label: roleLabel('store_manager', lang) },
                    { value: 'quality_reviewer', label: roleLabel('quality_reviewer', lang) },
                    { value: 'backup_baker', label: roleLabel('backup_baker', lang) },
                    { value: 'closing_lead', label: roleLabel('closing_lead', lang) },
                  ]}
                />
              </div>
              <div>
                <FieldLabel>{lang === 'zh' ? '成员 ID' : 'User ID'}</FieldLabel>
                <input
                  className="sop-input"
                  value={userId}
                  onChange={(e) => setUserId(e.target.value)}
                />
              </div>
              <div>
                <FieldLabel>{lang === 'zh' ? '姓名' : 'Name'}</FieldLabel>
                <input
                  className="sop-input"
                  value={userName}
                  onChange={(e) => setUserName(e.target.value)}
                />
              </div>
              <div className="min-w-0">
                <FieldLabel>{lang === 'zh' ? '有效期起' : 'Valid From'}</FieldLabel>
                <input
                  type="date"
                  className="sop-input"
                  value={validFrom}
                  onChange={(e) => setValidFrom(e.target.value)}
                />
              </div>
              <div className="min-w-0">
                <FieldLabel>{lang === 'zh' ? '有效期止' : 'Valid To'}</FieldLabel>
                <input
                  type="date"
                  className="sop-input"
                  value={validTo}
                  onChange={(e) => setValidTo(e.target.value)}
                />
              </div>
            </div>
            <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
              <label className="inline-flex cursor-pointer items-center gap-2 text-xs text-[var(--text-2)]">
                <input
                  type="checkbox"
                  className="h-4 w-4 accent-[var(--brand)]"
                  checked={isDelegate}
                  onChange={(e) => setIsDelegate(e.target.checked)}
                />
                <span>
                  {lang === 'zh' ? '标记为代岗授权' : 'Mark as Delegate Coverage'}
                </span>
              </label>
              <PrimaryButton size="sm" onClick={handleGrant} disabled={busy}>
                {lang === 'zh' ? '保存授权' : 'Save Assignment'}
              </PrimaryButton>
            </div>
          </div>

          {/* Existing role assignments */}
          <div className="space-y-2">
            {(settings?.roleAssignments || []).map((ra) => (
              <div
                key={ra.id}
                className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-[var(--block-2)] px-3.5 py-2.5"
              >
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-[13px] font-semibold text-[var(--text)]">
                      {ra.userName}
                    </span>
                    <StatusPill
                      label={roleLabel(ra.roleKey, lang)}
                      tone={ra.active ? 'info' : 'neutral'}
                    />
                    {ra.isDelegate ? (
                      <StatusPill
                        label={lang === 'zh' ? '代岗' : 'Delegate'}
                        tone="warning"
                      />
                    ) : null}
                    <StatusPill
                      label={
                        ra.active
                          ? lang === 'zh'
                            ? '有效'
                            : 'Active'
                          : lang === 'zh'
                            ? '已撤权'
                            : 'Revoked'
                      }
                      tone={ra.active ? 'success' : 'danger'}
                    />
                  </div>
                  <div className="mt-1 flex flex-wrap gap-x-3 gap-y-0.5 text-xs text-[var(--text-3)]">
                    <span>{ra.siteName}</span>
                    <span>
                      {ra.validFrom} ~ {ra.validTo}
                    </span>
                  </div>
                </div>
                <SecondaryButton
                  size="sm"
                  danger={ra.active}
                  disabled={busy}
                  onClick={() => handleToggleActive(ra)}
                >
                  {ra.active ? (
                    <>
                      <UserX className="h-3.5 w-3.5" />
                      <span>{lang === 'zh' ? '撤权' : 'Revoke'}</span>
                    </>
                  ) : (
                    <>
                      <ShieldCheck className="h-3.5 w-3.5" />
                      <span>{lang === 'zh' ? '恢复' : 'Restore'}</span>
                    </>
                  )}
                </SecondaryButton>
              </div>
            ))}
          </div>
        </div>
      ) : (
        <div className="space-y-2">
          {events.length === 0 ? (
            <div className="py-10 text-center text-xs text-[var(--text-3)]">
              {t('noData')}
            </div>
          ) : (
            events.map((ev) => (
              <div
                key={ev.id}
                className="rounded-xl bg-[var(--block-2)] px-3.5 py-2.5 text-xs"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2 font-medium text-[var(--text)]">
                    <span>{ev.actorName}</span>
                    <StatusPill label={ev.action} tone="info" />
                    <span className="text-[var(--text-3)]">
                      {ev.entityType} #{ev.entityId}
                    </span>
                  </div>
                  <span className="tabular-nums text-[var(--text-3)]">
                    {ev.createdAt.slice(0, 19).replace('T', ' ')}
                  </span>
                </div>
                {ev.reason ? (
                  <p className="mt-1 text-[var(--text-2)]">{ev.reason}</p>
                ) : null}
              </div>
            ))
          )}
        </div>
      )}
    </RightDrawer>
  )
}
