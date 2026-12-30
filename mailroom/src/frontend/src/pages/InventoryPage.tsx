import { useState } from 'react'
import {
  Camera,
  CheckCircle2,
  ClipboardCheck,
  Plus,
  RefreshCw,
  Shield,
  Trash2,
  Upload,
  Users,
} from 'lucide-react'
import { AppSelect } from '@/components/AppSelect'
import { BarcodeScannerModal } from '@/components/BarcodeScannerModal'
import { Drawer } from '@/components/Drawer'
import { apiFetch } from '@/lib/api'
import { confirmAction, pickUsersSafe, showToast } from '@/lib/dootask'
import { useT } from '@/lib/i18n'
import type {
  AuditLog,
  AuthUser,
  Depot,
  InventoryCount,
  InventoryCountItem,
  RoleBinding,
  Shelf,
} from '@/lib/types'

interface InventoryPageProps {
  me: AuthUser
  depots: Depot[]
  activeDepotId: number
  onDepotChange: (id: number) => void
  shelves: Shelf[]
  counts: InventoryCount[]
  roles: RoleBinding[]
  auditLogs: AuditLog[]
  onChanged: () => void
}

export function InventoryPage({
  me,
  depots,
  activeDepotId,
  onDepotChange,
  shelves,
  counts,
  roles,
  auditLogs,
  onChanged,
}: InventoryPageProps) {
  const t = useT()
  const [subTab, setSubTab] = useState<'counts' | 'shelves' | 'settings'>('counts')
  const [shiftName, setShiftName] = useState('晚班交接盘点')
  const [handoverNote, setHandoverNote] = useState('')
  const [starting, setStarting] = useState(false)

  // Active count detail drawer
  const [activeCount, setActiveCount] = useState<InventoryCount | null>(null)
  const [countItems, setCountItems] = useState<InventoryCountItem[]>([])
  const [scanCode, setScanCode] = useState('')
  const [scanShelf, setScanShelf] = useState('')
  const [scannerOpen, setScannerOpen] = useState(false)

  // Shelf CSV import drawer
  const [csvOpen, setCsvOpen] = useState(false)
  const [csvText, setCsvText] = useState(
    'code,zone,rack_type,capacity\nA-03,标准区,standard,60\nC-02,冷藏柜,cold,25',
  )
  const [newShelfCode, setNewShelfCode] = useState('')
  const [newShelfZone, setNewShelfZone] = useState('标准区')
  const [newShelfType, setNewShelfType] = useState('standard')

  // Role binding form (admin only)
  const [roleUserid, setRoleUserid] = useState(0)
  const [roleNickname, setRoleNickname] = useState('')
  const [roleType, setRoleType] = useState('clerk')
  const [roleDepotId, setRoleDepotId] = useState(String(activeDepotId || 1))

  // Depot rule edit
  const activeDepot = depots.find((d) => d.id === activeDepotId) ?? depots[0]
  const [retDays, setRetDays] = useState(String(activeDepot?.photo_retention_days ?? 7))
  const [maxFails, setMaxFails] = useState(String(activeDepot?.max_code_failures ?? 5))
  const [cooldownSec, setCooldownSec] = useState(String(activeDepot?.cooldown_seconds ?? 300))

  const depotShelves = shelves.filter((s) => s.depot_id === activeDepotId)

  async function openCountDetail(cid: string) {
    try {
      const res = await apiFetch<{ count: InventoryCount; items: InventoryCountItem[] }>(
        `/counts/${cid}`,
      )
      setActiveCount(res.count)
      setCountItems(res.items)
    } catch (e) {
      void showToast('error', e instanceof Error ? e.message : 'Error')
    }
  }

  async function handleStartCount() {
    setStarting(true)
    try {
      const res = await apiFetch<{ count: InventoryCount; items: InventoryCountItem[] }>(
        '/counts',
        {
          method: 'POST',
          body: JSON.stringify({
            depot_id: activeDepotId,
            shift_name: shiftName.trim() || '班次盘点交接',
            handover_note: handoverNote.trim(),
          }),
        },
      )
      void showToast(
        'success',
        t(`盘点任务 ${res.count.count_no} 已启动（应在 ${res.count.expected_total} 件）`, 'Inventory count started'),
      )
      setActiveCount(res.count)
      setCountItems(res.items)
      setHandoverNote('')
      onChanged()
    } catch (e) {
      void showToast('error', e instanceof Error ? e.message : 'Error')
    } finally {
      setStarting(false)
    }
  }

  async function handleScanCountItem(codeOverride?: string) {
    if (!activeCount) return
    const c = (codeOverride ?? scanCode).trim()
    if (!c) return
    try {
      const res = await apiFetch<{ count: InventoryCount; item: InventoryCountItem }>(
        `/counts/${activeCount.id}/scan`,
        {
          method: 'POST',
          body: JSON.stringify({ code: c, shelf_code: scanShelf.trim() }),
        },
      )
      setActiveCount(res.count)
      setScanCode('')
      await openCountDetail(activeCount.id)
      onChanged()
      void showToast('success', `${res.item.unit_code}: ${res.item.note}`)
    } catch (e) {
      void showToast('error', e instanceof Error ? e.message : 'Error')
    }
  }

  async function handleReconcile(finish: boolean) {
    if (!activeCount) return
    if (finish) {
      const ok = await confirmAction({
        title: t('完成盘点并自动校正差异', 'Complete Count & Auto-Reconcile'),
        content: t(
          '系统将先依据最新托管事件将盘点期间已被正常领走的包裹自动校正为「已领自动校正」，其余未扫项标为缺失待复核。确认完成盘点吗？',
          'Parcels picked during the count will be auto-reconciled based on custody events; remaining unscanned units will be marked missing.',
        ),
      })
      if (!ok) return
    }
    try {
      const res = await apiFetch<{ count: InventoryCount; items: InventoryCountItem[] }>(
        `/counts/${activeCount.id}/${finish ? 'complete' : 'reconcile'}`,
        { method: 'POST' },
      )
      setActiveCount(res.count)
      setCountItems(res.items)
      onChanged()
      void showToast(
        'success',
        t(
          `校正完成：实扫 ${res.count.scanned_total}，自动校正 ${res.count.auto_reconciled_total}，缺失 ${res.count.missing_total}`,
          `Scanned ${res.count.scanned_total}, auto-reconciled ${res.count.auto_reconciled_total}, missing ${res.count.missing_total}`,
        ),
      )
    } catch (e) {
      void showToast('error', e instanceof Error ? e.message : 'Error')
    }
  }

  async function handleAddShelf(e: React.FormEvent) {
    e.preventDefault()
    if (!newShelfCode.trim()) return
    try {
      await apiFetch('/shelves', {
        method: 'POST',
        body: JSON.stringify({
          depot_id: activeDepotId,
          code: newShelfCode.trim().toUpperCase(),
          zone: newShelfZone.trim() || '标准区',
          rack_type: newShelfType,
          capacity: 50,
        }),
      })
      void showToast('success', t('货架已保存', 'Shelf saved'))
      setNewShelfCode('')
      onChanged()
    } catch (e) {
      void showToast('error', e instanceof Error ? e.message : 'Error')
    }
  }

  async function handleImportCsv() {
    try {
      const res = await apiFetch<{ imported: number; skipped: number; errors: string[] }>(
        '/shelves/import-csv',
        {
          method: 'POST',
          body: JSON.stringify({ depot_id: activeDepotId, csv: csvText }),
        },
      )
      void showToast(
        'success',
        t(`导入成功 ${res.imported} 条，跳过 ${res.skipped} 条`, `Imported ${res.imported}, skipped ${res.skipped}`),
      )
      setCsvOpen(false)
      onChanged()
    } catch (e) {
      void showToast('error', e instanceof Error ? e.message : 'Error')
    }
  }

  async function handleAddRole() {
    let uid = roleUserid
    let name = roleNickname
    if (uid <= 0) {
      const res = await pickUsersSafe({ max: 1, title: t('选择授权成员', 'Select Member') })
      if (res.status === 'picked' && res.users.length > 0) {
        uid = res.users[0].userid
        name = res.users[0].nickname
      } else {
        void showToast('warning', t('请先选择成员或输入成员 ID', 'Select a member first'))
        return
      }
    }
    try {
      await apiFetch('/roles', {
        method: 'POST',
        body: JSON.stringify({
          userid: uid,
          nickname: name,
          role: roleType,
          depot_id: roleType === 'admin' || roleType === 'finance' ? 0 : Number(roleDepotId) || activeDepotId,
        }),
      })
      void showToast('success', t('角色权限已绑定', 'Role binding saved'))
      setRoleUserid(0)
      setRoleNickname('')
      onChanged()
    } catch (e) {
      void showToast('error', e instanceof Error ? e.message : 'Error')
    }
  }

  async function handleDeleteRole(id: number) {
    const ok = await confirmAction({
      title: t('移除角色绑定', 'Remove Role Binding'),
      content: t('移除后该成员将立即失去对应站点权限。确认移除？', 'Member will lose this role immediately.'),
      okType: 'danger',
    })
    if (!ok) return
    try {
      await apiFetch(`/roles/${id}`, { method: 'DELETE' })
      void showToast('success', t('已移除角色', 'Role removed'))
      onChanged()
    } catch (e) {
      void showToast('error', e instanceof Error ? e.message : 'Error')
    }
  }

  async function handleSaveDepotRules() {
    if (!activeDepot) return
    try {
      await apiFetch(`/depots/${activeDepot.id}`, {
        method: 'PUT',
        body: JSON.stringify({
          code: activeDepot.code,
          name: activeDepot.name,
          campus: activeDepot.campus,
          timezone: activeDepot.timezone,
          photo_retention_days: Number(retDays) || 7,
          remind_hours: activeDepot.remind_hours,
          max_code_failures: Number(maxFails) || 5,
          cooldown_seconds: Number(cooldownSec) || 300,
        }),
      })
      void showToast('success', t('站点风控与保留期规则已保存', 'Site rules updated'))
      onChanged()
    } catch (e) {
      void showToast('error', e instanceof Error ? e.message : 'Error')
    }
  }

  async function handleSyncOrg() {
    try {
      const r = await apiFetch<{ fetched_users: number; created: number; updated: number }>(
        '/org/sync',
        { method: 'POST' },
      )
      void showToast(
        'success',
        t(`已同步 ${r.fetched_users} 位组织成员（新增 ${r.created}，更新 ${r.updated}）`, `Synced ${r.fetched_users} members`),
      )
      onChanged()
    } catch (e) {
      void showToast('error', e instanceof Error ? e.message : 'Error')
    }
  }

  return (
    <div className="space-y-4">
      {/* Sub-navigation segmented bar */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="inline-flex rounded-[12px] bg-[var(--fill)] p-0.5">
          {[
            { id: 'counts' as const, label: t('班次盘点与交接', 'Shift Counts') },
            { id: 'shelves' as const, label: t('货架与 CSV 模板', 'Shelves & CSV') },
            ...(me.is_admin ? [{ id: 'settings' as const, label: t('站点规则与权限', 'Rules & Roles') }] : []),
          ].map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => setSubTab(item.id)}
              className={`inline-flex h-[28px] items-center rounded-[10px] px-3 text-xs font-medium transition-colors ${
                subTab === item.id
                  ? 'bg-[var(--segment)] text-[var(--text)]'
                  : 'text-[var(--text-2)] hover:text-[var(--text)]'
              }`}
              style={subTab === item.id ? { boxShadow: 'var(--segment-shadow)' } : undefined}
            >
              {item.label}
            </button>
          ))}
        </div>

        {depots.length > 1 && (
          <AppSelect
            variant="pill"
            value={String(activeDepotId)}
            onValueChange={(v) => onDepotChange(Number(v))}
            options={depots.map((d) => ({ value: String(d.id), label: d.name }))}
          />
        )}
      </div>

      {/* SubTab 1: Shift Counts & Auto-Reconciliation */}
      {subTab === 'counts' && (
        <div className="space-y-4">
          <div className="rounded-2xl bg-[var(--block)] p-4">
            <div className="mb-3 text-sm font-semibold">
              {t('发起班次盘点快照', 'Start Shift Inventory Count')}
            </div>
            <div className="grid grid-cols-1 gap-2.5 md:grid-cols-4">
              <input
                type="text"
                value={shiftName}
                onChange={(e) => setShiftName(e.target.value)}
                placeholder={t('班次名称（如 早班交接）', 'Shift name')}
                className="mr-input"
              />
              <input
                type="text"
                value={handoverNote}
                onChange={(e) => setHandoverNote(e.target.value)}
                placeholder={t('交接说明（选填）', 'Handover note')}
                className="mr-input md:col-span-2"
              />
              <button
                type="button"
                disabled={starting}
                onClick={handleStartCount}
                className="inline-flex h-10 md:h-8 pointer-coarse:h-10 items-center justify-center gap-1.5 rounded-[10px] md:rounded-lg bg-[var(--brand)] px-4 text-xs font-semibold text-white mr-hover-primary disabled:opacity-50"
              >
                <ClipboardCheck className="size-4" />
                <span>{t('开启盘点', 'Start Count')}</span>
              </button>
            </div>
          </div>

          <div className="rounded-2xl bg-[var(--block)] p-4">
            <h3 className="mb-3 text-xs font-semibold text-[var(--text-2)]">
              {t('盘点历史与进行中任务', 'Inventory Count Sessions')}
            </h3>
            {counts.length === 0 ? (
              <div className="py-10 text-center text-xs text-[var(--text-3)]">
                {t('暂无盘点记录，点击上方「开启盘点」生成在库快照', 'No counts yet')}
              </div>
            ) : (
              <div className="divide-y divide-[var(--separator)]">
                {counts.map((c) => (
                  <button
                    key={c.id}
                    type="button"
                    onClick={() => void openCountDetail(c.id)}
                    className="flex w-full flex-wrap items-center justify-between gap-2 py-3 text-left text-xs transition-colors mr-hover-block"
                  >
                    <div>
                      <div className="flex items-center gap-2">
                        <span className="font-mono font-semibold">{c.count_no}</span>
                        <span className="font-medium">{c.shift_name}</span>
                        <span
                          className={`rounded-full px-2 py-0.5 text-[11px] font-medium ${
                            c.status === 'in_progress'
                              ? 'bg-[var(--primary-soft)] text-[var(--primary-text)]'
                              : 'bg-[var(--fill)] text-[var(--text-2)]'
                          }`}
                        >
                          {c.status === 'in_progress' ? t('盘点中', 'In Progress') : t('已完成', 'Completed')}
                        </span>
                      </div>
                      <div className="mt-0.5 text-[11px] text-[var(--text-3)]">
                        {c.depot_name} · {c.started_by_name} · {c.started_at.replace('T', ' ').slice(0, 16)}
                      </div>
                    </div>
                    <div className="flex flex-wrap items-center gap-3 tabular-nums">
                      <span>{t(`应在 ${c.expected_total}`, `Exp ${c.expected_total}`)}</span>
                      <span className="text-[var(--primary-text)]">
                        {t(`实扫 ${c.scanned_total}`, `Scanned ${c.scanned_total}`)}
                      </span>
                      <span className="text-[var(--info-text)]">
                        {t(`已领校正 ${c.auto_reconciled_total}`, `Auto-Reconciled ${c.auto_reconciled_total}`)}
                      </span>
                      <span className={c.missing_total > 0 ? 'font-semibold text-[var(--danger-text)]' : ''}>
                        {t(`缺失 ${c.missing_total}`, `Missing ${c.missing_total}`)}
                      </span>
                    </div>
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* SubTab 2: Shelves Load & CSV Import */}
      {subTab === 'shelves' && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl bg-[var(--block)] p-4">
            <form className="flex flex-1 flex-wrap items-center gap-2" onSubmit={handleAddShelf}>
              <input
                type="text"
                value={newShelfCode}
                onChange={(e) => setNewShelfCode(e.target.value)}
                placeholder={t('货架编码，如 A-05', 'Shelf code, e.g. A-05')}
                className="mr-input w-36 font-mono uppercase"
              />
              <input
                type="text"
                value={newShelfZone}
                onChange={(e) => setNewShelfZone(e.target.value)}
                placeholder={t('区域', 'Zone')}
                className="mr-input w-28"
              />
              <div className="w-36">
                <AppSelect
                  value={newShelfType}
                  onValueChange={setNewShelfType}
                  options={[
                    { value: 'standard', label: t('标准货架', 'Standard') },
                    { value: 'cold', label: t('冷藏柜', 'Cold') },
                    { value: 'valuable', label: t('贵重柜', 'Valuable') },
                    { value: 'quarantine', label: t('异常隔离区', 'Quarantine') },
                  ]}
                />
              </div>
              <button
                type="submit"
                className="inline-flex h-10 md:h-8 pointer-coarse:h-10 items-center gap-1 rounded-[10px] md:rounded-lg bg-[var(--brand)] px-3 text-xs font-medium text-white mr-hover-primary"
              >
                <Plus className="size-3.5" />
                <span>{t('新增货架', 'Add Shelf')}</span>
              </button>
            </form>
            <button
              type="button"
              onClick={() => setCsvOpen(true)}
              className="inline-flex h-10 md:h-8 pointer-coarse:h-10 items-center gap-1.5 rounded-[10px] md:rounded-lg bg-[var(--fill-button)] px-3 text-xs font-medium mr-hover-fill"
            >
              <Upload className="size-3.5" />
              <span>{t('CSV 模板导入', 'Import CSV')}</span>
            </button>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
            {depotShelves.map((s) => {
              const pct = s.capacity > 0 ? Math.min(100, Math.round((s.occupied / s.capacity) * 100)) : 0
              return (
                <div key={s.id} className="rounded-2xl bg-[var(--block)] p-4">
                  <div className="flex items-center justify-between">
                    <span className="font-mono text-sm font-bold">{s.code}</span>
                    <span className="rounded-full bg-[var(--fill)] px-2 py-0.5 text-[11px] text-[var(--text-2)]">
                      {s.zone}
                    </span>
                  </div>
                  <div className="mt-2 flex items-baseline justify-between text-xs">
                    <span className="text-[var(--text-3)]">{s.rack_type}</span>
                    <span className="font-semibold tabular-nums">
                      {s.occupied} / {s.capacity}
                    </span>
                  </div>
                  <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-[var(--fill)]">
                    <div
                      className="h-full rounded-full bg-[var(--brand)]"
                      style={{ width: `${pct}%` }}
                    />
                  </div>
                </div>
              )
            })}
          </div>
        </div>
      )}

      {/* SubTab 3: Site Rules, Role Bindings & Audit Logs */}
      {subTab === 'settings' && me.is_admin && (
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
          {/* Site retention & cooldown rules */}
          <div className="space-y-3 rounded-2xl bg-[var(--block)] p-4">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2 text-sm font-semibold">
                <Shield className="size-4 text-[var(--primary-text)]" />
                <span>{t(`站点规则 · ${activeDepot?.name || ''}`, `Site Rules · ${activeDepot?.name || ''}`)}</span>
              </div>
              <button
                type="button"
                onClick={handleSyncOrg}
                className="inline-flex h-8 items-center gap-1 rounded-lg bg-[var(--fill-button)] px-2.5 text-xs font-medium mr-hover-fill"
              >
                <Users className="size-3.5" />
                <span>{t('同步组织成员', 'Sync Org')}</span>
              </button>
            </div>
            <div className="grid grid-cols-3 gap-2.5 text-xs">
              <div className="space-y-1">
                <label className="text-[var(--text-2)]">{t('照片保留天数', 'Photo Retention (d)')}</label>
                <input
                  type="number"
                  value={retDays}
                  onChange={(e) => setRetDays(e.target.value)}
                  className="mr-input tabular-nums"
                />
              </div>
              <div className="space-y-1">
                <label className="text-[var(--text-2)]">{t('短码错次上限', 'Max Code Fails')}</label>
                <input
                  type="number"
                  value={maxFails}
                  onChange={(e) => setMaxFails(e.target.value)}
                  className="mr-input tabular-nums"
                />
              </div>
              <div className="space-y-1">
                <label className="text-[var(--text-2)]">{t('冷却时长(秒)', 'Cooldown (sec)')}</label>
                <input
                  type="number"
                  value={cooldownSec}
                  onChange={(e) => setCooldownSec(e.target.value)}
                  className="mr-input tabular-nums"
                />
              </div>
            </div>
            <button
              type="button"
              onClick={handleSaveDepotRules}
              className="inline-flex h-8 items-center rounded-lg bg-[var(--brand)] px-3.5 text-xs font-medium text-white mr-hover-primary"
            >
              {t('保存站点规则', 'Save Rules')}
            </button>
          </div>

          {/* Role bindings */}
          <div className="space-y-3 rounded-2xl bg-[var(--block)] p-4">
            <div className="text-sm font-semibold">{t('角色与园区绑定（前台跨园区隔离）', 'Role & Site Bindings')}</div>
            <div className="flex flex-wrap items-center gap-2">
              <input
                type="number"
                value={roleUserid || ''}
                onChange={(e) => setRoleUserid(Number(e.target.value) || 0)}
                placeholder={t('成员ID或点选人', 'User ID')}
                className="mr-input w-28 tabular-nums"
              />
              <div className="w-28">
                <AppSelect
                  value={roleType}
                  onValueChange={setRoleType}
                  options={[
                    { value: 'clerk', label: t('站点前台', 'Clerk') },
                    { value: 'supervisor', label: t('站点主管', 'Supervisor') },
                    { value: 'finance', label: t('财务', 'Finance') },
                    { value: 'admin', label: t('管理员', 'Admin') },
                  ]}
                />
              </div>
              {(roleType === 'clerk' || roleType === 'supervisor') && (
                <div className="w-36">
                  <AppSelect
                    value={roleDepotId}
                    onValueChange={setRoleDepotId}
                    options={depots.map((d) => ({ value: String(d.id), label: d.name }))}
                  />
                </div>
              )}
              <button
                type="button"
                onClick={handleAddRole}
                className="inline-flex h-10 md:h-8 pointer-coarse:h-10 items-center rounded-[10px] md:rounded-lg bg-[var(--brand)] px-3 text-xs font-medium text-white mr-hover-primary"
              >
                {t('授权绑定', 'Assign')}
              </button>
            </div>
            <div className="divide-y divide-[var(--separator)] text-xs">
              {roles.map((r) => (
                <div key={r.id} className="flex items-center justify-between py-2">
                  <div>
                    <span className="font-medium">{r.nickname || `#${r.userid}`}</span>
                    <span className="ml-2 rounded bg-[var(--fill)] px-1.5 py-0.5 text-[11px]">
                      {r.role}
                    </span>
                    <span className="ml-2 text-[var(--text-3)]">{r.depot_name}</span>
                  </div>
                  <button
                    type="button"
                    onClick={() => void handleDeleteRole(r.id)}
                    className="inline-flex h-7 w-7 items-center justify-center rounded-lg text-[var(--danger-text)] hover:bg-[var(--danger-soft)]"
                  >
                    <Trash2 className="size-3.5" />
                  </button>
                </div>
              ))}
            </div>
          </div>

          {/* Audit Logs */}
          <div className="rounded-2xl bg-[var(--block)] p-4 lg:col-span-2">
            <h3 className="mb-2.5 text-xs font-semibold text-[var(--text-2)]">
              {t('关键操作审计日志', 'Audit Trail')}
            </h3>
            <div className="max-h-64 divide-y divide-[var(--separator)] overflow-y-auto text-xs">
              {auditLogs.slice(0, 30).map((log) => (
                <div key={log.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
                  <div>
                    <span className="font-medium">{log.actor_name}</span>
                    <span className="mx-1.5 font-mono text-[11px] text-[var(--primary-text)]">
                      {log.action}
                    </span>
                    <span className="text-[var(--text-2)]">{log.reason}</span>
                  </div>
                  <span className="tabular-nums text-[11px] text-[var(--text-3)]">
                    {log.created_at.replace('T', ' ').slice(0, 19)}
                  </span>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* Active Count Scanning & Auto-Reconcile Drawer */}
      <Drawer
        open={Boolean(activeCount)}
        onOpenChange={(v) => {
          if (!v) setActiveCount(null)
        }}
        title={activeCount ? `${activeCount.count_no} · ${activeCount.shift_name}` : ''}
        description={
          activeCount
            ? `${activeCount.depot_name} · 应在 ${activeCount.expected_total} / 实扫 ${activeCount.scanned_total} / 已领自动校正 ${activeCount.auto_reconciled_total} / 缺失 ${activeCount.missing_total}`
            : undefined
        }
        sizeClassName="md:max-w-[660px]"
        footer={
          activeCount?.status === 'in_progress' ? (
            <>
              <button
                type="button"
                onClick={() => void handleReconcile(false)}
                className="inline-flex h-10 md:h-8 pointer-coarse:h-10 items-center gap-1.5 rounded-[10px] md:rounded-lg bg-[var(--fill-button)] px-3 text-xs font-medium mr-hover-fill"
              >
                <RefreshCw className="size-3.5" />
                <span>{t('按取件事件校正', 'Auto-Reconcile')}</span>
              </button>
              <button
                type="button"
                onClick={() => void handleReconcile(true)}
                className="inline-flex h-10 md:h-8 pointer-coarse:h-10 items-center gap-1.5 rounded-[10px] md:rounded-lg bg-[var(--brand)] px-4 text-xs font-semibold text-white mr-hover-primary"
              >
                <CheckCircle2 className="size-3.5" />
                <span>{t('完成盘点交接', 'Complete Count')}</span>
              </button>
            </>
          ) : undefined
        }
      >
        {activeCount && (
          <div className="space-y-4">
            {activeCount.status === 'in_progress' && (
              <form
                className="flex flex-wrap items-center gap-2"
                onSubmit={(e) => {
                  e.preventDefault()
                  void handleScanCountItem()
                }}
              >
                <input
                  type="text"
                  value={scanCode}
                  onChange={(e) => setScanCode(e.target.value)}
                  placeholder={t('扫码子件号 / 运单号并回车', 'Scan unit code or tracking #')}
                  className="mr-input flex-1 font-mono"
                />
                <input
                  type="text"
                  value={scanShelf}
                  onChange={(e) => setScanShelf(e.target.value)}
                  placeholder={t('实扫货架(选填)', 'Shelf')}
                  className="mr-input w-28 font-mono uppercase"
                />
                <button
                  type="button"
                  onClick={() => setScannerOpen(true)}
                  className="inline-flex h-10 md:h-8 pointer-coarse:h-10 items-center rounded-[10px] md:rounded-lg bg-[var(--fill-button)] px-2.5"
                >
                  <Camera className="size-4" />
                </button>
                <button
                  type="submit"
                  className="inline-flex h-10 md:h-8 pointer-coarse:h-10 items-center rounded-[10px] md:rounded-lg bg-[var(--brand)] px-3.5 text-xs font-semibold text-white mr-hover-primary"
                >
                  {t('计入实扫', 'Scan')}
                </button>
              </form>
            )}

            <div className="divide-y divide-[var(--separator)] rounded-xl bg-[var(--fill-subtle)] text-xs">
              {countItems.map((it) => (
                <div key={it.id} className="flex items-center justify-between gap-2 px-3 py-2.5">
                  <div className="min-w-0">
                    <div className="truncate font-mono font-semibold">{it.unit_code || it.tracking_no}</div>
                    <div className="text-[11px] text-[var(--text-3)]">
                      {t('应放', 'Exp')}: {it.expected_shelf_code || '—'}
                      {it.scanned_shelf_code ? ` · 实扫: ${it.scanned_shelf_code}` : ''}
                      {it.note ? ` · ${it.note}` : ''}
                    </div>
                  </div>
                  <span
                    className={`shrink-0 rounded-full px-2 py-0.5 text-[11px] font-medium ${
                      it.result === 'matched'
                        ? 'bg-[var(--primary-soft)] text-[var(--primary-text)]'
                        : it.result === 'auto_reconciled'
                          ? 'bg-[var(--info-soft)] text-[var(--info-text)]'
                          : it.result === 'missing'
                            ? 'bg-[var(--danger-soft)] text-[var(--danger-text)]'
                            : 'bg-[var(--warning-soft)] text-[var(--warning-text)]'
                    }`}
                  >
                    {it.result === 'matched'
                      ? t('实扫一致', 'Matched')
                      : it.result === 'auto_reconciled'
                        ? t('已领自动校正', 'Auto-Reconciled')
                        : it.result === 'missing'
                          ? t('缺失待复核', 'Missing')
                          : it.result === 'misplaced'
                            ? t('货架错位', 'Misplaced')
                            : it.result === 'extra'
                              ? t('盘盈', 'Extra')
                              : t('待扫', 'Pending')}
                  </span>
                </div>
              ))}
            </div>
          </div>
        )}
      </Drawer>

      {/* Shelf CSV Import Drawer */}
      <Drawer
        open={csvOpen}
        onOpenChange={setCsvOpen}
        title={t('导入货架模板 CSV', 'Import Shelf Template CSV')}
        description={t('格式：code,zone,rack_type,capacity（支持 standard/cold/valuable/quarantine）', 'Columns: code,zone,rack_type,capacity')}
        sizeClassName="md:max-w-[480px]"
        footer={
          <>
            <button
              type="button"
              onClick={() => setCsvOpen(false)}
              className="inline-flex h-10 md:h-8 pointer-coarse:h-10 items-center rounded-[10px] md:rounded-lg bg-[var(--fill-button)] px-3.5 text-xs font-medium mr-hover-fill"
            >
              {t('取消', 'Cancel')}
            </button>
            <button
              type="button"
              onClick={handleImportCsv}
              className="inline-flex h-10 md:h-8 pointer-coarse:h-10 items-center rounded-[10px] md:rounded-lg bg-[var(--brand)] px-4 text-xs font-semibold text-white mr-hover-primary"
            >
              {t('提交导入', 'Import')}
            </button>
          </>
        }
      >
        <textarea
          value={csvText}
          onChange={(e) => setCsvText(e.target.value)}
          rows={10}
          className="mr-textarea font-mono text-xs"
        />
      </Drawer>

      <BarcodeScannerModal
        open={scannerOpen}
        onOpenChange={setScannerOpen}
        onDetected={(code) => void handleScanCountItem(code)}
        title={t('盘点扫码', 'Inventory Count Scan')}
      />
    </div>
  )
}
