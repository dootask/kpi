import { useEffect, useState } from 'react'
import { createPortal } from 'react-dom'
import {
  BellRing,
  Building2,
  Lock,
  Plus,
  ShieldCheck,
  Trash2,
  UserPlus,
  Users,
  X,
} from 'lucide-react'
import { AppSelect } from '#/components/ui/AppSelect'
import { UserAvatar } from '#/components/UserAvatar'
import { RoleBadge } from '#/components/VaultBadges'
import {
  createVaultApi,
  deleteVaultApi,
  fetchDepartmentsApi,
  fetchVaultMembersApi,
  removeVaultMemberApi,
  sendTestNotifyApi,
  upsertVaultMemberApi,
} from '#/lib/api'
import { useBackLayer } from '#/lib/back-intercept'
import {
  confirmAction,
  fetchDooTaskUserProfiles,
  openUserCardSafe,
  pickDooTaskUsers,
  showToast,
} from '#/lib/dootask'
import { useLocale } from '#/lib/i18n'
import { useAnimatedPresence } from '#/lib/use-animated-presence'
import type {
  DepartmentLite,
  VaultItem,
  VaultMember,
  VaultRole,
} from '#/lib/types'

interface Props {
  vaults: Array<VaultItem>
  isGlobalAdmin: boolean
  botReady: boolean
  encryptionSource: 'env' | 'file'
  expiringBadgeCount: number
  onVaultsChanged: (next: Array<VaultItem>) => void
}

const VAULT_COLORS = ['#84C56A', '#2F7AE5', '#F5A524', '#F04A4A', '#8B5CF6']
const membersCache = new Map<string, Array<VaultMember>>()
let departmentsCache: Array<DepartmentLite> | null = null

export function VaultSettingsView({
  vaults,
  isGlobalAdmin,
  botReady,
  encryptionSource,
  expiringBadgeCount,
  onVaultsChanged,
}: Props) {
  const { t } = useLocale()
  const adminVaults = vaults.filter((v) => v.myRole === 'admin')
  const [selectedVaultId, setSelectedVaultId] = useState<string>(
    adminVaults[0]?.id ?? '',
  )
  const [members, setMembers] = useState<Array<VaultMember>>(
    () => (selectedVaultId ? membersCache.get(selectedVaultId) ?? [] : []),
  )
  const [loadingMembers, setLoadingMembers] = useState(
    () => Boolean(selectedVaultId) && !membersCache.has(selectedVaultId),
  )
  const [departments, setDepartments] = useState<Array<DepartmentLite>>(
    () => departmentsCache ?? [],
  )
  const [selectedDeptId, setSelectedDeptId] = useState<string>('')
  const [assignRole, setAssignRole] = useState<VaultRole>('viewer')
  const [userAvatars, setUserAvatars] = useState<Record<number, string>>({})

  // Create vault modal
  const [showCreateVault, setShowCreateVault] = useState(false)
  const { mounted: vaultModalMounted, state: vaultModalState } =
    useAnimatedPresence(showCreateVault, 180)
  const [newName, setNewName] = useState('')
  const [newDesc, setNewDesc] = useState('')
  const [newColor, setNewColor] = useState(VAULT_COLORS[0])
  const [creatingVault, setCreatingVault] = useState(false)

  useBackLayer(showCreateVault, () => setShowCreateVault(false))

  useEffect(() => {
    if (vaultModalMounted) return
    setNewName('')
    setNewDesc('')
  }, [vaultModalMounted])

  const [testingNotify, setTestingNotify] = useState(false)

  useEffect(() => {
    if (
      !selectedVaultId &&
      adminVaults.length > 0
    ) {
      setSelectedVaultId(adminVaults[0].id)
    }
  }, [adminVaults, selectedVaultId])

  useEffect(() => {
    if (adminVaults.length === 0) return
    void fetchDepartmentsApi()
      .then((res) => {
        departmentsCache = res.departments
        setDepartments(res.departments)
      })
      .catch(() => {})
  }, [adminVaults.length])

  useEffect(() => {
    if (!selectedVaultId) {
      setMembers([])
      setLoadingMembers(false)
      return
    }
    let cancelled = false
    const cached = membersCache.get(selectedVaultId)
    if (cached) {
      setMembers(cached)
      setLoadingMembers(false)
    } else {
      setLoadingMembers(true)
    }
    void fetchVaultMembersApi(selectedVaultId)
      .then((res) => {
        membersCache.set(selectedVaultId, res.members)
        if (!cancelled) setMembers(res.members)
      })
      .catch(() => {
        if (!cancelled && !cached) setMembers([])
      })
      .finally(() => {
        if (!cancelled) setLoadingMembers(false)
      })
    return () => {
      cancelled = true
    }
  }, [selectedVaultId])

  // 通过 DooTask fetchUsers 补全已授权成员的真实头像 userimg
  useEffect(() => {
    const userIds = members
      .filter((m) => m.targetType === 'user' && m.targetId > 0)
      .map((m) => m.targetId)
    if (userIds.length === 0) return
    let cancelled = false
    void fetchDooTaskUserProfiles(userIds).then((profiles) => {
      if (cancelled) return
      setUserAvatars((prev) => {
        const next = { ...prev }
        let changed = false
        for (const [idStr, profile] of Object.entries(profiles)) {
          const uid = Number(idStr)
          if (profile.userimg && next[uid] !== profile.userimg) {
            next[uid] = profile.userimg
            changed = true
          }
        }
        return changed ? next : prev
      })
    })
    return () => {
      cancelled = true
    }
  }, [members])

  const activeVault =
    adminVaults.find((v) => v.id === selectedVaultId) ?? null

  async function handleCreateVault(e: React.FormEvent) {
    e.preventDefault()
    if (!newName.trim() || creatingVault) return
    setCreatingVault(true)
    try {
      const res = await createVaultApi({
        name: newName.trim(),
        description: newDesc.trim(),
        color: newColor,
      })
      onVaultsChanged(res.vaults)
      setSelectedVaultId(res.vault.id)
      setShowCreateVault(false)
      await showToast('success', t('vaultCreated'))
    } catch (err) {
      await showToast('error', (err as Error).message)
    } finally {
      setCreatingVault(false)
    }
  }

  async function handleDeleteVault(vault: VaultItem) {
    const ok = await confirmAction({
      title: t('confirmDeleteVaultTitle'),
      content: t('confirmDeleteVaultBody', { name: vault.name }),
      okType: 'danger',
    })
    if (!ok) return
    try {
      const res = await deleteVaultApi(vault.id)
      onVaultsChanged(res.vaults)
      if (selectedVaultId === vault.id) {
        setSelectedVaultId(
          res.vaults.find((v) => v.myRole === 'admin')?.id ?? '',
        )
      }
      await showToast('success', t('vaultDeleted'))
    } catch (err) {
      await showToast('error', (err as Error).message)
    }
  }

  async function handlePickUsers() {
    if (!activeVault) return
    const picked = await pickDooTaskUsers({ max: 20 })
    if (picked === 'cancelled') return
    if (!picked) {
      await showToast(
        'info',
        '请在工作台应用内使用选人组件，或通过部门授权管理访问权限',
      )
      return
    }
    if (picked.length === 0) return

    try {
      let latestMembers = members
      for (const u of picked) {
        const res = await upsertVaultMemberApi(activeVault.id, {
          targetType: 'user',
          targetId: u.userid,
          targetName: u.nickname,
          targetAvatar: u.avatar,
          role: assignRole,
        })
        latestMembers = res.members
      }
      membersCache.set(activeVault.id, latestMembers)
      setMembers(latestMembers)
      await showToast('success', t('memberSaved'))
    } catch (err) {
      await showToast('error', (err as Error).message)
    }
  }

  async function handleAddDepartment() {
    if (!activeVault || !selectedDeptId) return
    const dept = departments.find((d) => String(d.id) === selectedDeptId)
    if (!dept) return
    try {
      const res = await upsertVaultMemberApi(activeVault.id, {
        targetType: 'department',
        targetId: dept.id,
        targetName: dept.name,
        role: assignRole,
      })
      membersCache.set(activeVault.id, res.members)
      setMembers(res.members)
      setSelectedDeptId('')
      await showToast('success', t('memberSaved'))
    } catch (err) {
      await showToast('error', (err as Error).message)
    }
  }

  async function handleChangeMemberRole(member: VaultMember, role: VaultRole) {
    if (!activeVault) return
    try {
      const res = await upsertVaultMemberApi(activeVault.id, {
        targetType: member.targetType,
        targetId: member.targetId,
        targetName: member.targetName,
        targetAvatar: member.targetAvatar,
        role,
      })
      setMembers(res.members)
      await showToast('success', t('memberSaved'))
    } catch (err) {
      await showToast('error', (err as Error).message)
    }
  }

  async function handleRemoveMember(member: VaultMember) {
    if (!activeVault) return
    const ok = await confirmAction({
      title: t('confirmRemoveMemberTitle'),
      content: t('confirmRemoveMemberBody', { name: member.targetName }),
      okType: 'danger',
    })
    if (!ok) return
    try {
      const res = await removeVaultMemberApi(activeVault.id, member.id)
      membersCache.set(activeVault.id, res.members)
      setMembers(res.members)
      await showToast('success', t('memberRemoved'))
    } catch (err) {
      await showToast('error', (err as Error).message)
    }
  }

  async function handleTestNotify() {
    if (testingNotify) return
    setTestingNotify(true)
    try {
      const res = await sendTestNotifyApi()
      if (res.sent) {
        await showToast('success', t('testNotifySent'))
      } else {
        await showToast('warning', t('testNotifyFailed'))
      }
    } catch (err) {
      await showToast('error', (err as Error).message)
    } finally {
      setTestingNotify(false)
    }
  }

  return (
    <div className="space-y-4">
      {/* 加密与提醒通道状态 */}
      <div className="rounded-xl bg-[var(--block)] p-4">
        <div className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
          <div className="space-y-1">
            <div className="flex items-center gap-2 text-sm font-semibold text-[var(--text)]">
              <ShieldCheck className="h-4 w-4 text-[var(--primary-text)]" />
              <span>{t('securityStatusTitle')}</span>
            </div>
            <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-[var(--text-2)]">
              <span className="inline-flex items-center gap-1">
                <Lock className="h-3.5 w-3.5 text-[var(--primary-text)]" />
                {t('encryptionReady')}
              </span>
              <span>
                {encryptionSource === 'env'
                  ? t('keySourceEnv')
                  : t('keySourceFile')}
              </span>
              <span>{botReady ? t('botReady') : t('botPending')}</span>
              <span className="text-[var(--warning-text)]">
                {t('expiringBadgeSummary', { n: expiringBadgeCount })}
              </span>
            </div>
          </div>
          <button
            type="button"
            onClick={() => void handleTestNotify()}
            disabled={testingNotify}
            className="inline-flex h-9 md:h-8 items-center justify-center gap-1.5 rounded-lg bg-[var(--primary-soft)] px-3.5 text-[13px] md:text-xs font-medium text-[var(--primary-text)] hover:bg-[var(--primary-soft-hover)] transition-colors whitespace-nowrap shrink-0"
          >
            <BellRing className="h-3.5 w-3.5 shrink-0" />
            <span>{t('testNotifyBtn')}</span>
          </button>
        </div>
      </div>

      {/* 多保险库列表 + 成员/部门权限管理 */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
        {/* 左侧：保险库清单 */}
        <div className="space-y-2.5 lg:col-span-5">
          <div className="flex items-center justify-between gap-2">
            <h3 className="text-sm font-semibold text-[var(--text)]">
              {t('vaultsManageTitle')}
            </h3>
            {isGlobalAdmin && (
              <button
                type="button"
                onClick={() => setShowCreateVault(true)}
                className="inline-flex h-9 md:h-8 items-center justify-center gap-1 rounded-full bg-primary px-3.5 text-[13px] font-medium text-primary-foreground vt-hover-primary transition-colors whitespace-nowrap shrink-0"
              >
                <Plus className="h-3.5 w-3.5 shrink-0" />
                <span>{t('newVaultBtn')}</span>
              </button>
            )}
          </div>

          <div className="space-y-2">
            {vaults.map((v) => {
              const selected = v.id === selectedVaultId
              const isAdmin = v.myRole === 'admin'
              return (
                <div
                  key={v.id}
                  onClick={() => {
                    if (isAdmin) setSelectedVaultId(v.id)
                  }}
                  className={`rounded-xl bg-[var(--block)] p-3.5 transition ${
                    isAdmin ? 'cursor-pointer' : ''
                  } ${
                    selected
                      ? 'ring-2 ring-[var(--brand)]'
                      : 'vt-card-hover'
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex items-center gap-2 min-w-0">
                      <span
                        className="h-2.5 w-2.5 rounded-full shrink-0"
                        style={{ backgroundColor: v.color }}
                      />
                      <span className="truncate text-sm font-semibold text-[var(--text)]">
                        {v.name}
                      </span>
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      <RoleBadge role={v.myRole} />
                      {isAdmin && (
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation()
                            void handleDeleteVault(v)
                          }}
                          className="rounded-md p-1 text-[var(--text-3)] hover:text-[var(--danger-text)]"
                          title={t('delete')}
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      )}
                    </div>
                  </div>
                  {v.description && (
                    <p className="mt-1 text-xs text-[var(--text-2)]">
                      {v.description}
                    </p>
                  )}
                  <div className="mt-2 flex items-center gap-3 text-[11px] text-[var(--text-3)]">
                    <span>{v.itemCount} 条凭据</span>
                    <span>{v.memberCount} 条授权</span>
                    {v.expiringCount > 0 && (
                      <span className="text-[var(--warning-text)]">
                        {v.expiringCount} 条到期预警
                      </span>
                    )}
                  </div>
                </div>
              )
            })}
          </div>
        </div>

        {/* 右侧：选中保险库的成员与部门权限配置 */}
        <div className="lg:col-span-7">
          {activeVault ? (
            <div className="rounded-xl bg-[var(--block)] p-4 space-y-4">
              <div className="flex items-center justify-between gap-2 border-b border-[var(--separator)] pb-3">
                <div className="flex items-center gap-2 min-w-0">
                  <Users className="h-4 w-4 text-[var(--primary-text)] shrink-0" />
                  <h4 className="truncate text-sm font-semibold text-[var(--text)]">
                    {activeVault.name} · {t('membersTitle')}
                  </h4>
                </div>
              </div>

              {/* 添加授权控件 */}
              <div className="rounded-lg bg-[var(--block-2)] p-3 space-y-2.5">
                <div className="flex items-center gap-2">
                  <span className="text-xs font-medium text-[var(--text-2)] whitespace-nowrap shrink-0">
                    {t('pickRoleLabel')}
                  </span>
                  <div className="min-w-[116px] flex-1 sm:flex-none sm:w-32">
                    <AppSelect
                      variant="field"
                      value={assignRole}
                      onValueChange={(v) => setAssignRole(v as VaultRole)}
                      options={[
                        { value: 'viewer', label: t('role_viewer') },
                        { value: 'editor', label: t('role_editor') },
                        { value: 'admin', label: t('role_admin') },
                      ]}
                    />
                  </div>
                  <button
                    type="button"
                    onClick={() => void handlePickUsers()}
                    className="inline-flex h-10 md:h-8 items-center justify-center gap-1.5 rounded-[10px] md:rounded-lg bg-[var(--brand)] px-3.5 text-sm md:text-[13px] font-medium text-white vt-hover-primary transition-colors whitespace-nowrap shrink-0"
                  >
                    <UserPlus className="h-3.5 w-3.5 shrink-0" />
                    <span>{t('addUsersBtn')}</span>
                  </button>
                </div>

                <div className="flex items-center gap-2">
                  <div className="min-w-0 flex-1">
                    <AppSelect
                      variant="field"
                      value={selectedDeptId}
                      onValueChange={setSelectedDeptId}
                      placeholder={t('deptSelectPlaceholder')}
                      disabled={departments.length === 0}
                      options={departments.map((d) => ({
                        value: String(d.id),
                        label: `${'— '.repeat(Math.min(d.level, 4))}${d.name} (${d.totalCount})`,
                      }))}
                    />
                  </div>
                  <button
                    type="button"
                    onClick={() => void handleAddDepartment()}
                    disabled={!selectedDeptId}
                    className="inline-flex h-10 md:h-8 items-center justify-center gap-1.5 rounded-[10px] md:rounded-lg bg-[var(--primary-soft)] px-3.5 text-sm md:text-[13px] font-medium text-[var(--primary-text)] hover:bg-[var(--primary-soft-hover)] disabled:bg-[var(--fill-button)] disabled:text-[var(--text-3)] disabled:opacity-70 transition-colors whitespace-nowrap shrink-0"
                  >
                    <Building2 className="h-3.5 w-3.5 shrink-0" />
                    <span>{t('addDeptBtn')}</span>
                  </button>
                </div>
              </div>

              {/* 授权清单 */}
              {loadingMembers ? (
                <div className="py-6 text-center text-xs text-[var(--text-3)]">
                  {t('loading')}
                </div>
              ) : members.length === 0 ? (
                <div className="py-6 text-center text-xs text-[var(--text-3)]">
                  {t('noMembersYet')}
                </div>
              ) : (
                <div className="divide-y divide-[var(--separator)]">
                  {members.map((m) => {
                    const resolvedAvatar =
                      m.targetType === 'user'
                        ? userAvatars[m.targetId] || m.targetAvatar
                        : ''
                    return (
                      <div
                        key={m.id}
                        className="flex items-center justify-between gap-2.5 py-2.5"
                      >
                        <div className="flex items-center gap-2.5 min-w-0">
                          {m.targetType === 'department' ? (
                            <span className="inline-flex h-8 w-8 items-center justify-center rounded-full bg-[var(--info-soft)] text-[var(--info-text)] shrink-0">
                              <Building2 className="h-4 w-4" />
                            </span>
                          ) : (
                            <button
                              type="button"
                              onClick={() => void openUserCardSafe(m.targetId)}
                              className="shrink-0 rounded-full focus:outline-none focus:ring-2 focus:ring-[var(--brand)]"
                              title={m.targetName}
                            >
                              <UserAvatar
                                name={m.targetName}
                                avatar={resolvedAvatar}
                                seed={m.targetId}
                                size="md"
                              />
                            </button>
                          )}
                          <div className="flex items-center gap-1.5 min-w-0">
                            {m.targetType === 'user' ? (
                              <button
                                type="button"
                                onClick={() =>
                                  void openUserCardSafe(m.targetId)
                                }
                                className="truncate text-sm font-medium text-[var(--text)] hover:text-[var(--primary-text)] text-left"
                              >
                                {m.targetName}
                              </button>
                            ) : (
                              <span className="truncate text-sm font-medium text-[var(--text)]">
                                {m.targetName}
                              </span>
                            )}
                            <span
                              className={`inline-flex items-center rounded-md px-1.5 py-0.5 text-[11px] font-medium whitespace-nowrap shrink-0 ${
                                m.targetType === 'department'
                                  ? 'bg-[var(--info-soft)] text-[var(--info-text)]'
                                  : 'bg-[var(--fill)] text-[var(--text-2)]'
                              }`}
                            >
                              {m.targetType === 'department'
                                ? t('memberTypeDept')
                                : t('memberTypeUser')}
                            </span>
                          </div>
                        </div>

                        <div className="flex items-center gap-1.5 shrink-0">
                          <AppSelect
                            variant="field"
                            value={m.role}
                            onValueChange={(v) =>
                              void handleChangeMemberRole(m, v as VaultRole)
                            }
                            options={[
                              { value: 'viewer', label: t('role_viewer') },
                              { value: 'editor', label: t('role_editor') },
                              { value: 'admin', label: t('role_admin') },
                            ]}
                            className="h-9 md:h-8 w-[104px] text-[13px] md:text-xs"
                          />
                          <button
                            type="button"
                            onClick={() => void handleRemoveMember(m)}
                            className="inline-flex h-9 w-9 md:h-8 md:w-8 items-center justify-center rounded-lg text-[var(--text-3)] hover:bg-[var(--danger-soft)] hover:text-[var(--danger-text)] transition-colors shrink-0"
                            title={t('delete')}
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      </div>
                    )
                  })}
                </div>
              )}
            </div>
          ) : (
            <div className="rounded-xl bg-[var(--block)] p-8 text-center text-xs text-[var(--text-3)]">
              仅保险库管理员可管理成员与部门授权
            </div>
          )}
        </div>
      </div>

      {/* 新建保险库居中弹窗（Portal 挂载 + 进出场平滑缩放过渡，避让胶囊与安全区） */}
      {vaultModalMounted &&
        isGlobalAdmin &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            data-state={vaultModalState}
            onClick={() => setShowCreateVault(false)}
            style={{
              paddingTop: 'calc(var(--overlay-top) + 12px)',
              paddingBottom: 'calc(var(--safe-area-bottom) + 12px)',
            }}
            className="vt-backdrop fixed inset-0 z-50 flex items-center justify-center bg-[var(--mask)] px-4"
          >
            <div
              role="dialog"
              aria-modal="true"
              data-state={vaultModalState}
              aria-label={t('newVaultBtn')}
              onClick={(e) => e.stopPropagation()}
              className="vt-modal-panel flex max-h-full w-full max-w-[440px] flex-col overflow-hidden rounded-2xl bg-[var(--block)] shadow-[var(--overlay-shadow)]"
            >
              <div className="flex shrink-0 items-center justify-between border-b border-[var(--separator)] px-4 py-3">
                <h3 className="text-[15px] font-semibold text-[var(--text)]">
                  {t('newVaultBtn')}
                </h3>
                <button
                  type="button"
                  onClick={() => setShowCreateVault(false)}
                  className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-[var(--text-2)] vt-hover-fill"
                  aria-label="Close"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
              <form
                onSubmit={(e) => void handleCreateVault(e)}
                className="flex min-h-0 flex-1 flex-col overflow-hidden"
              >
                <div className="min-h-0 flex-1 space-y-3 overflow-y-auto overscroll-contain p-4">
                  <label className="block space-y-1">
                    <span className="text-xs font-medium text-[var(--text-2)]">
                      {t('vaultNameLabel')} *
                    </span>
                    <input
                      type="text"
                      value={newName}
                      onChange={(e) => setNewName(e.target.value)}
                      placeholder={t('vaultNameLabel')}
                      className="vt-input"
                      required
                    />
                  </label>
                  <label className="block space-y-1">
                    <span className="text-xs font-medium text-[var(--text-2)]">
                      {t('vaultDescLabel')}
                    </span>
                    <input
                      type="text"
                      value={newDesc}
                      onChange={(e) => setNewDesc(e.target.value)}
                      placeholder={t('vaultDescLabel')}
                      className="vt-input"
                    />
                  </label>
                  <div className="space-y-1.5">
                    <span className="text-xs font-medium text-[var(--text-2)]">
                      {t('vaultColorLabel')}
                    </span>
                    <div className="flex items-center gap-2">
                      {VAULT_COLORS.map((c) => (
                        <button
                          key={c}
                          type="button"
                          onClick={() => setNewColor(c)}
                          className={`h-6 w-6 rounded-full border-2 transition-transform ${
                            newColor === c
                              ? 'scale-110 border-[var(--text)]'
                              : 'border-transparent'
                          }`}
                          style={{ backgroundColor: c }}
                        />
                      ))}
                    </div>
                  </div>
                </div>
                <div className="flex shrink-0 items-center justify-end gap-2 border-t border-[var(--separator)] px-4 py-3">
                  <button
                    type="button"
                    onClick={() => setShowCreateVault(false)}
                    className="inline-flex h-8 pointer-coarse:h-10 items-center justify-center rounded-lg bg-[var(--fill)] px-4 text-[13px] pointer-coarse:text-sm font-medium text-[var(--text)] vt-hover-fill whitespace-nowrap shrink-0"
                  >
                    {t('cancel')}
                  </button>
                  <button
                    type="submit"
                    disabled={creatingVault || !newName.trim()}
                    className="inline-flex h-8 pointer-coarse:h-10 items-center justify-center rounded-lg bg-[var(--brand)] px-4 text-[13px] pointer-coarse:text-sm font-medium text-white vt-hover-primary disabled:opacity-50 whitespace-nowrap shrink-0"
                  >
                    {t('create')}
                  </button>
                </div>
              </form>
            </div>
          </div>,
          document.body,
        )}
    </div>
  )
}
