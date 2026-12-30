import { useEffect, useState } from 'react'
import {
  Download,
  FileText,
  Plus,
  Shield,
  Sparkles,
  Trash2,
  UserPlus,
} from 'lucide-react'
import { Drawer } from '@/components/Drawer'
import { AppSelect } from '@/components/AppSelect'
import { useI18n, payerTypeText } from '@/lib/i18n'
import type {
  AuditLogRecord,
  DepartmentLite,
  RoleBinding,
  SettlementSummary,
  SiteRecord,
  SubsidyPolicyRecord,
  VendorRecord,
} from '@/lib/types'
import { api, downloadCsvWithAuth } from '@/lib/api'
import { confirmAction, pickHostUsers, showToast } from '@/lib/dootask'
import { formatDateTimeShort, formatYuan } from '@/lib/utils'

export interface SettlementPageProps {
  sites: SiteRecord[]
  selectedSiteId: string
  onSelectSite: (siteId: string) => void
  today: string
  isAdmin: boolean
}

export function SettlementPage({
  sites,
  selectedSiteId,
  onSelectSite,
  today,
  isAdmin,
}: SettlementPageProps) {
  const { isZh } = useI18n()
  const [fromDate, setFromDate] = useState(`${today.slice(0, 7)}-01`)
  const [toDate, setToDate] = useState(today)
  const [dim, setDim] = useState<'vendor' | 'employee'>('vendor')
  const [summary, setSummary] = useState<SettlementSummary | null>(null)
  const [policies, setPolicies] = useState<SubsidyPolicyRecord[]>([])
  const [roles, setRoles] = useState<RoleBinding[]>([])
  const [vendors, setVendors] = useState<VendorRecord[]>([])
  const [depts, setDepts] = useState<DepartmentLite[]>([])
  const [audits, setAudits] = useState<AuditLogRecord[]>([])
  const [showAudit, setShowAudit] = useState(false)
  const [loading, setLoading] = useState(true)

  // Subsidy policy drawer
  const [polDrawerOpen, setPolDrawerOpen] = useState(false)
  const [polForm, setPolForm] = useState({
    name: '',
    scopeType: 'global',
    scopeId: '',
    scopeName: '全员默认',
    periodType: 'per_meal',
    amountYuan: '20.00',
    mealTypes: ['lunch', 'dinner'],
    effectiveFrom: today,
  })

  // Role drawer
  const [roleDrawerOpen, setRoleDrawerOpen] = useState(false)
  const [roleForm, setRoleForm] = useState({
    userid: 0,
    userName: '',
    role: 'site_admin',
    scopeType: 'site',
    scopeId: selectedSiteId,
    scopeName: '',
  })

  const loadData = async () => {
    try {
      const [sumRes, polRes, vndRes, deptRes] = await Promise.all([
        api.getSettlementSummary({ siteId: selectedSiteId, fromDate, toDate }),
        api.listSubsidyPolicies(),
        api.listVendors(),
        api.getDepartments().catch(() => ({ departments: [] })),
      ])
      setSummary(sumRes)
      setPolicies(polRes.policies)
      setVendors(vndRes.vendors)
      setDepts(deptRes.departments)
      if (isAdmin) {
        const [rRes, aRes] = await Promise.all([
          api.listRoles().catch(() => ({ roles: [] })),
          api.listAuditLogs().catch(() => ({ logs: [] })),
        ])
        setRoles(rRes.roles)
        setAudits(aRes.logs)
      }
    } catch (err) {
      await showToast('error', err instanceof Error ? err.message : '加载结算数据失败')
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    void loadData()
  }, [selectedSiteId, fromDate, toDate])

  return (
    <div className="space-y-4">
      {/* Filter & Actions Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <AppSelect
            variant="pill"
            value={selectedSiteId}
            onValueChange={onSelectSite}
            options={[
              { value: '', label: isZh ? '全部园区' : 'All Sites' },
              ...sites.map((s) => ({ value: s.id, label: s.name })),
            ]}
            className="max-w-[180px]"
          />
          <div className="w-36 min-w-0">
            <input
              type="date"
              value={fromDate}
              onChange={(e) => setFromDate(e.target.value)}
              className="ln-input"
            />
          </div>
          <span className="text-xs text-[var(--text-3)]">—</span>
          <div className="w-36 min-w-0">
            <input
              type="date"
              value={toDate}
              onChange={(e) => setToDate(e.target.value)}
              className="ln-input"
            />
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setPolDrawerOpen(true)}
            className="inline-flex h-8 pointer-coarse:h-10 items-center gap-1.5 rounded-lg bg-[var(--block)] px-3 text-xs font-medium text-[var(--text)] ln-card-hover"
          >
            <Sparkles className="h-3.5 w-3.5 text-[var(--primary-text)]" />
            <span>{isZh ? '餐补规则' : 'Subsidy Rules'}</span>
          </button>
          {isAdmin && (
            <button
              type="button"
              onClick={() => setRoleDrawerOpen(true)}
              className="inline-flex h-8 pointer-coarse:h-10 items-center gap-1.5 rounded-lg bg-[var(--block)] px-3 text-xs font-medium text-[var(--text)] ln-card-hover"
            >
              <Shield className="h-3.5 w-3.5 text-[var(--info-text)]" />
              <span>{isZh ? '角色权限' : 'Roles'}</span>
            </button>
          )}
          <button
            type="button"
            onClick={() =>
              void downloadCsvWithAuth(
                `/api/settlement/export-csv?dimension=${dim}&siteId=${encodeURIComponent(selectedSiteId)}&fromDate=${fromDate}&toDate=${toDate}`,
                `lunch-settlement-${dim}-${fromDate}-${toDate}.csv`,
              )
            }
            className="inline-flex h-8 pointer-coarse:h-10 items-center gap-1.5 rounded-lg bg-[var(--brand)] px-3.5 text-xs font-medium text-white ln-hover-primary"
          >
            <Download className="h-3.5 w-3.5" />
            <span>{isZh ? '导出月表 CSV' : 'Export CSV'}</span>
          </button>
        </div>
      </div>

      {/* KPI Cards */}
      {summary && (
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          <div className="rounded-2xl bg-[var(--block)] p-4">
            <div className="text-xs text-[var(--text-3)]">{isZh ? '实订 / 实领份数' : 'Ordered / Picked'}</div>
            <div className="mt-1 text-xl font-bold text-[var(--text)] tabular-nums">
              {summary.kpi.orderedQty} / {summary.kpi.pickedQty}
            </div>
          </div>
          <div className="rounded-2xl bg-[var(--block)] p-4">
            <div className="text-xs text-[var(--text-3)]">{isZh ? '未领浪费率' : 'Waste Rate'}</div>
            <div className="mt-1 text-xl font-bold text-[var(--warning-text)] tabular-nums">
              {summary.kpi.orderedQty > 0 ? `${summary.kpi.wasteRatePct}%` : '—'}
            </div>
          </div>
          <div className="rounded-2xl bg-[var(--block)] p-4">
            <div className="text-xs text-[var(--text-3)]">{isZh ? '企业补贴汇总' : 'Total Subsidy'}</div>
            <div className="mt-1 text-xl font-bold text-[var(--primary-text)] tabular-nums">
              {formatYuan(summary.kpi.subsidyCents)}
            </div>
          </div>
          <div className="rounded-2xl bg-[var(--block)] p-4">
            <div className="text-xs text-[var(--text-3)]">{isZh ? '结算总额 / 个人自付' : 'Total / Self-pay'}</div>
            <div className="mt-1 text-xl font-bold text-[var(--text)] tabular-nums">
              {formatYuan(summary.kpi.totalCents)}
              <span className="ml-1.5 text-xs font-normal text-[var(--text-3)]">
                ({formatYuan(summary.kpi.selfPayCents)})
              </span>
            </div>
          </div>
        </div>
      )}

      {/* Segmented dimension switcher */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="inline-flex rounded-[12px] bg-[var(--fill)] p-0.5">
          <button
            type="button"
            onClick={() => setDim('vendor')}
            className={`inline-flex h-[28px] items-center rounded-[10px] px-3 text-xs font-medium transition-colors ${
              dim === 'vendor'
                ? 'bg-[var(--segment)] text-[var(--text)] shadow-[var(--segment-shadow)]'
                : 'text-[var(--text-2)] hover:text-[var(--text)]'
            }`}
          >
            {isZh ? '按供应商结算' : 'By Vendor'}
          </button>
          <button
            type="button"
            onClick={() => setDim('employee')}
            className={`inline-flex h-[28px] items-center rounded-[10px] px-3 text-xs font-medium transition-colors ${
              dim === 'employee'
                ? 'bg-[var(--segment)] text-[var(--text)] shadow-[var(--segment-shadow)]'
                : 'text-[var(--text-2)] hover:text-[var(--text)]'
            }`}
          >
            {isZh ? '按人员/部门账单' : 'By Employee'}
          </button>
        </div>

        <div className="flex items-center gap-3 text-[11px] text-[var(--text-3)]">
          <span>{isZh ? '统计口径：已排除退单与停餐冲回，锁单未领计入结算' : 'Excludes cancelled & halted orders'}</span>
          {isAdmin && (
            <button
              type="button"
              onClick={() => setShowAudit((v) => !v)}
              className="inline-flex items-center gap-1 font-medium text-[var(--primary-text)] hover:underline"
            >
              <FileText className="h-3 w-3" />
              <span>{isZh ? '审计流水' : 'Audit Logs'}</span>
            </button>
          )}
        </div>
      </div>

      {/* Main Settlement Table / Cards */}
      {loading || !summary ? (
        <div className="h-48 animate-pulse rounded-2xl bg-[var(--block)]" />
      ) : dim === 'vendor' ? (
        <>
          <div className="hidden overflow-hidden rounded-2xl bg-[var(--block)] md:block">
            <table className="w-full border-collapse text-left text-xs">
              <thead>
                <tr className="border-b border-[var(--separator)] text-[var(--text-3)]">
                  <th className="py-3 pl-4 pr-3 font-medium whitespace-nowrap">{isZh ? '供应商' : 'Vendor'}</th>
                  <th className="px-3 py-3 text-right font-medium whitespace-nowrap">{isZh ? '实订' : 'Ordered'}</th>
                  <th className="px-3 py-3 text-right font-medium whitespace-nowrap">{isZh ? '实领' : 'Picked'}</th>
                  <th className="px-3 py-3 text-right font-medium whitespace-nowrap">{isZh ? '未领' : 'Unclaimed'}</th>
                  <th className="px-3 py-3 text-right font-medium whitespace-nowrap">{isZh ? '浪费率' : 'Waste %'}</th>
                  <th className="px-3 py-3 text-right font-medium whitespace-nowrap">{isZh ? '企业补贴' : 'Subsidy'}</th>
                  <th className="py-3 pl-3 pr-4 text-right font-medium whitespace-nowrap">{isZh ? '应结总额' : 'Total'}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--separator)]">
                {summary.byVendor.map((v) => (
                  <tr key={v.vendorId} className="ln-row-hover">
                    <td className="py-3 pl-4 pr-3 font-medium text-[var(--text)]">{v.vendorName}</td>
                    <td className="px-3 py-3 text-right tabular-nums">{v.orderedQty}</td>
                    <td className="px-3 py-3 text-right tabular-nums text-[var(--primary-text)]">{v.pickedQty}</td>
                    <td className="px-3 py-3 text-right tabular-nums">{v.unclaimedQty}</td>
                    <td className="px-3 py-3 text-right tabular-nums">{v.orderedQty > 0 ? `${v.wasteRatePct}%` : '—'}</td>
                    <td className="px-3 py-3 text-right tabular-nums">{formatYuan(v.subsidyCents)}</td>
                    <td className="py-3 pl-3 pr-4 text-right font-semibold tabular-nums">{formatYuan(v.totalCents)}</td>
                  </tr>
                ))}
                {summary.byVendor.length === 0 && (
                  <tr>
                    <td colSpan={7} className="py-10 text-center text-[var(--text-3)]">
                      {isZh ? '所选周期暂无结算数据' : 'No data in selected range'}
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
          <div className="space-y-2.5 md:hidden">
            {summary.byVendor.map((v) => (
              <div key={v.vendorId} className="space-y-2 rounded-2xl bg-[var(--block)] p-4 text-xs">
                <div className="flex justify-between font-semibold text-sm">
                  <span>{v.vendorName}</span>
                  <span className="tabular-nums">{formatYuan(v.totalCents)}</span>
                </div>
                <div className="flex flex-wrap gap-x-4 gap-y-1 text-[var(--text-2)] tabular-nums">
                  <span>实订 {v.orderedQty}</span>
                  <span>实领 {v.pickedQty}</span>
                  <span>浪费率 {v.wasteRatePct}%</span>
                  <span className="text-[var(--primary-text)]">补贴 {formatYuan(v.subsidyCents)}</span>
                </div>
              </div>
            ))}
          </div>
        </>
      ) : (
        <>
          <div className="hidden overflow-hidden rounded-2xl bg-[var(--block)] md:block">
            <table className="w-full border-collapse text-left text-xs">
              <thead>
                <tr className="border-b border-[var(--separator)] text-[var(--text-3)]">
                  <th className="py-3 pl-4 pr-3 font-medium whitespace-nowrap">{isZh ? '姓名 / 访客' : 'Person'}</th>
                  <th className="px-3 py-3 font-medium whitespace-nowrap">{isZh ? '部门 / 归属' : 'Dept / Payer'}</th>
                  <th className="px-3 py-3 text-right font-medium whitespace-nowrap">{isZh ? '实订 / 实领' : 'Ordered / Picked'}</th>
                  <th className="px-3 py-3 text-right font-medium whitespace-nowrap">{isZh ? '补贴额' : 'Subsidy'}</th>
                  <th className="px-3 py-3 text-right font-medium whitespace-nowrap">{isZh ? '自付记账' : 'Self-pay'}</th>
                  <th className="py-3 pl-3 pr-4 text-right font-medium whitespace-nowrap">{isZh ? '总额' : 'Total'}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--separator)]">
                {summary.byEmployee.map((e, i) => (
                  <tr key={`${e.userid}-${i}`} className="ln-row-hover">
                    <td className="py-3 pl-4 pr-3 font-medium text-[var(--text)]">{e.name}</td>
                    <td className="px-3 py-3 text-[var(--text-2)]">
                      {e.deptName || '—'} · {payerTypeText(e.payerType, isZh)}
                    </td>
                    <td className="px-3 py-3 text-right tabular-nums">
                      {e.orderedQty} / {e.pickedQty}
                    </td>
                    <td className="px-3 py-3 text-right tabular-nums text-[var(--primary-text)]">
                      {formatYuan(e.subsidyCents)}
                    </td>
                    <td className="px-3 py-3 text-right tabular-nums">{formatYuan(e.selfPayCents)}</td>
                    <td className="py-3 pl-3 pr-4 text-right font-semibold tabular-nums">
                      {formatYuan(e.totalCents)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="space-y-2.5 md:hidden">
            {summary.byEmployee.map((e, i) => (
              <div key={`${e.userid}-${i}`} className="space-y-1.5 rounded-2xl bg-[var(--block)] p-4 text-xs">
                <div className="flex justify-between font-semibold text-sm">
                  <span>{e.name}</span>
                  <span className="tabular-nums">{formatYuan(e.totalCents)}</span>
                </div>
                <div className="text-[var(--text-3)]">
                  {e.deptName || '—'} · {payerTypeText(e.payerType, isZh)}
                </div>
                <div className="flex flex-wrap gap-x-4 gap-y-1 tabular-nums text-[var(--text-2)]">
                  <span>订 {e.orderedQty} / 领 {e.pickedQty}</span>
                  <span className="text-[var(--primary-text)]">补贴 {formatYuan(e.subsidyCents)}</span>
                  <span>自付 {formatYuan(e.selfPayCents)}</span>
                </div>
              </div>
            ))}
          </div>
        </>
      )}

      {showAudit && (
        <div className="rounded-2xl bg-[var(--block)] p-4">
          <h3 className="mb-3 text-sm font-semibold text-[var(--text)]">
            {isZh ? '最近审计追踪日志' : 'Recent Audit Trail'}
          </h3>
          <div className="divide-y divide-[var(--separator)] text-xs">
            {audits.slice(0, 20).map((a) => (
              <div key={a.id} className="flex items-center justify-between gap-3 py-2">
                <div className="min-w-0">
                  <span className="font-medium text-[var(--text)]">{a.actorName || `#${a.actorUserid}`}</span>
                  <span className="mx-1.5 font-mono text-[var(--primary-text)]">{a.action}</span>
                  <span className="text-[var(--text-2)]">{a.reason}</span>
                </div>
                <span className="shrink-0 text-[11px] text-[var(--text-3)] tabular-nums">
                  {formatDateTimeShort(a.createdAt)}
                </span>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Subsidy Policy Manager Drawer */}
      <Drawer
        open={polDrawerOpen}
        onOpenChange={setPolDrawerOpen}
        title={isZh ? '餐补额度规则管理' : 'Subsidy Policy Manager'}
        description={isZh ? '优先级：个人 > 部门 > 园区 > 全员默认；整数分精确记账' : 'Priority: User > Dept > Site > Global'}
      >
        <div className="space-y-5">
          <div className="space-y-3 rounded-xl bg-[var(--block-2)] p-4">
            <div className="text-xs font-semibold text-[var(--text)]">{isZh ? '新增餐补规则' : 'Add Policy'}</div>
            <input
              type="text"
              value={polForm.name}
              onChange={(e) => setPolForm({ ...polForm, name: e.target.value })}
              placeholder={isZh ? '规则名称（如：研发部午餐补贴）' : 'Policy name'}
              className="ln-input"
            />
            <div className="grid grid-cols-2 gap-3">
              <AppSelect
                value={polForm.scopeType}
                onValueChange={(v) => setPolForm({ ...polForm, scopeType: v, scopeId: '', scopeName: '' })}
                options={[
                  { value: 'global', label: isZh ? '全员默认' : 'Global' },
                  { value: 'site', label: isZh ? '按园区' : 'By Site' },
                  { value: 'department', label: isZh ? '按部门' : 'By Department' },
                  { value: 'user', label: isZh ? '按个人例外' : 'By User' },
                ]}
              />
              <AppSelect
                value={polForm.periodType}
                onValueChange={(v) => setPolForm({ ...polForm, periodType: v })}
                options={[
                  { value: 'per_meal', label: isZh ? '每餐额度' : 'Per Meal' },
                  { value: 'daily', label: isZh ? '每日合并额度' : 'Daily Limit' },
                ]}
              />
            </div>

            {polForm.scopeType === 'site' && (
              <AppSelect
                value={polForm.scopeId}
                onValueChange={(v) => {
                  const s = sites.find((x) => x.id === v)
                  setPolForm({ ...polForm, scopeId: v, scopeName: s?.name || v })
                }}
                options={sites.map((s) => ({ value: s.id, label: s.name }))}
                placeholder={isZh ? '选择园区' : 'Select site'}
              />
            )}

            {polForm.scopeType === 'department' && (
              depts.length > 0 ? (
                <AppSelect
                  value={polForm.scopeId}
                  onValueChange={(v) => {
                    const d = depts.find((x) => String(x.id) === v)
                    setPolForm({ ...polForm, scopeId: v, scopeName: d?.name || v })
                  }}
                  options={depts.map((d) => ({ value: String(d.id), label: d.name }))}
                  placeholder={isZh ? '选择组织部门' : 'Select department'}
                />
              ) : (
                <input
                  type="text"
                  value={polForm.scopeName}
                  onChange={(e) => setPolForm({ ...polForm, scopeId: e.target.value, scopeName: e.target.value })}
                  placeholder={isZh ? '部门标识/名称' : 'Department'}
                  className="ln-input"
                />
              )
            )}

            {polForm.scopeType === 'user' && (
              <button
                type="button"
                onClick={async () => {
                  const res = await pickHostUsers({ max: 1 })
                  if (res.status === 'picked' && res.users[0]) {
                    setPolForm({
                      ...polForm,
                      scopeId: String(res.users[0].userid),
                      scopeName: res.users[0].nickname,
                    })
                  }
                }}
                className="inline-flex h-8 pointer-coarse:h-10 items-center gap-1.5 rounded-lg bg-[var(--fill-button)] px-3 text-xs font-medium text-[var(--text)]"
              >
                <UserPlus className="h-3.5 w-3.5" />
                <span>{polForm.scopeName || (isZh ? '选择成员' : 'Pick Member')}</span>
              </button>
            )}

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="mb-1 block text-xs text-[var(--text-3)]">{isZh ? '额度（元）' : 'Amount (CNY)'}</label>
                <input
                  type="number"
                  step="1"
                  value={polForm.amountYuan}
                  onChange={(e) => setPolForm({ ...polForm, amountYuan: e.target.value })}
                  className="ln-input"
                />
              </div>
              <div className="min-w-0">
                <label className="mb-1 block text-xs text-[var(--text-3)]">{isZh ? '生效日期' : 'Effective From'}</label>
                <input
                  type="date"
                  value={polForm.effectiveFrom}
                  onChange={(e) => setPolForm({ ...polForm, effectiveFrom: e.target.value })}
                  className="ln-input"
                />
              </div>
            </div>

            <button
              type="button"
              onClick={async () => {
                if (!polForm.name.trim()) return
                try {
                  await api.saveSubsidyPolicy({
                    name: polForm.name.trim(),
                    scopeType: polForm.scopeType,
                    scopeId: polForm.scopeId,
                    scopeName: polForm.scopeName || (isZh ? '全员默认' : 'Global'),
                    periodType: polForm.periodType,
                    mealTypes: polForm.mealTypes,
                    amountCents: Math.round((parseFloat(polForm.amountYuan) || 0) * 100),
                    effectiveFrom: polForm.effectiveFrom,
                    active: true,
                  })
                  await showToast('success', isZh ? '餐补规则已保存' : 'Saved')
                  setPolForm((f) => ({ ...f, name: '' }))
                  await loadData()
                } catch (err) {
                  await showToast('error', err instanceof Error ? err.message : '保存失败')
                }
              }}
              className="inline-flex h-8 pointer-coarse:h-10 items-center gap-1.5 rounded-lg bg-[var(--brand)] px-4 text-xs font-medium text-white ln-hover-primary"
            >
              <Plus className="h-3.5 w-3.5" />
              <span>{isZh ? '添加规则' : 'Add Rule'}</span>
            </button>
          </div>

          <div className="space-y-2">
            {policies.map((p) => (
              <div
                key={p.id}
                className="flex items-center justify-between gap-2 rounded-xl bg-[var(--block-2)] px-3.5 py-2.5 text-xs"
              >
                <div className="min-w-0">
                  <div className="font-medium text-[var(--text)]">{p.name}</div>
                  <div className="text-[11px] text-[var(--text-3)]">
                    {p.scopeType} ({p.scopeName || '全局'}) ·{' '}
                    {p.periodType === 'daily' ? '每日' : '每餐'} · 生效 {p.effectiveFrom}
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  <span className="font-semibold text-[var(--primary-text)] tabular-nums">
                    {formatYuan(p.amountCents)}
                  </span>
                  <button
                    type="button"
                    onClick={async () => {
                      const ok = await confirmAction({
                        title: isZh ? '删除该餐补规则？' : 'Delete policy?',
                        content: p.name,
                        okType: 'danger',
                      })
                      if (!ok) return
                      await api.deleteSubsidyPolicy(p.id)
                      await loadData()
                    }}
                    className="inline-flex h-7 w-7 items-center justify-center rounded-lg text-[var(--danger-text)] hover:bg-[var(--danger-soft)]"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      </Drawer>

      {/* Role Binding Drawer */}
      <Drawer
        open={roleDrawerOpen}
        onOpenChange={setRoleDrawerOpen}
        title={isZh ? '角色与范围授权' : 'Role & Scope Bindings'}
        description={isZh ? '支持管理员、站点行政、供餐方、取餐员、部门代订员、财务角色叠加' : 'Scoped role assignments'}
      >
        <div className="space-y-4">
          <div className="space-y-3 rounded-xl bg-[var(--block-2)] p-4">
            <button
              type="button"
              onClick={async () => {
                const res = await pickHostUsers({ max: 1 })
                if (res.status === 'picked' && res.users[0]) {
                  setRoleForm({
                    ...roleForm,
                    userid: res.users[0].userid,
                    userName: res.users[0].nickname,
                  })
                }
              }}
              className="inline-flex h-8 pointer-coarse:h-10 items-center gap-1.5 rounded-lg bg-[var(--fill-button)] px-3 text-xs font-medium text-[var(--text)]"
            >
              <UserPlus className="h-3.5 w-3.5" />
              <span>{roleForm.userName || (isZh ? '选择授权成员' : 'Pick Member')}</span>
            </button>
            <div className="grid grid-cols-2 gap-3">
              <AppSelect
                value={roleForm.role}
                onValueChange={(v) => setRoleForm({ ...roleForm, role: v })}
                options={[
                  { value: 'site_admin', label: isZh ? '站点行政' : 'Site Admin' },
                  { value: 'pickup_staff', label: isZh ? '取餐核销员' : 'Pickup Staff' },
                  { value: 'vendor', label: isZh ? '供餐方' : 'Vendor' },
                  { value: 'dept_agent', label: isZh ? '部门代订员' : 'Dept Agent' },
                  { value: 'finance', label: isZh ? '财务结算' : 'Finance' },
                  { value: 'admin', label: isZh ? '全局管理员' : 'Admin' },
                ]}
              />
              {roleForm.role === 'vendor' ? (
                <AppSelect
                  value={roleForm.scopeId}
                  onValueChange={(v) => {
                    const vn = vendors.find((x) => x.id === v)
                    setRoleForm({ ...roleForm, scopeType: 'vendor', scopeId: v, scopeName: vn?.name || v })
                  }}
                  options={vendors.map((v) => ({ value: v.id, label: v.name }))}
                  placeholder={isZh ? '绑定供应商' : 'Vendor'}
                />
              ) : (
                <AppSelect
                  value={roleForm.scopeId}
                  onValueChange={(v) => {
                    const st = sites.find((x) => x.id === v)
                    setRoleForm({ ...roleForm, scopeType: v ? 'site' : 'global', scopeId: v, scopeName: st?.name || '全局' })
                  }}
                  options={[
                    { value: '', label: isZh ? '全部范围' : 'Global' },
                    ...sites.map((s) => ({ value: s.id, label: s.name })),
                  ]}
                />
              )}
            </div>
            <button
              type="button"
              onClick={async () => {
                if (!roleForm.userid) {
                  await showToast('warning', isZh ? '请先选择成员' : 'Select a member')
                  return
                }
                await api.saveRole(roleForm)
                await showToast('success', isZh ? '角色已授予' : 'Role assigned')
                await loadData()
              }}
              className="inline-flex h-8 pointer-coarse:h-10 items-center rounded-lg bg-[var(--brand)] px-4 text-xs font-medium text-white ln-hover-primary"
            >
              {isZh ? '添加授权' : 'Assign Role'}
            </button>
          </div>

          <div className="space-y-2">
            {roles.map((r) => (
              <div
                key={r.id}
                className="flex items-center justify-between rounded-xl bg-[var(--block-2)] px-3.5 py-2.5 text-xs"
              >
                <div>
                  <span className="font-medium text-[var(--text)]">{r.userName || `#${r.userid}`}</span>
                  <span className="ml-2 rounded-full bg-[var(--primary-soft)] px-2 py-0.5 text-[11px] text-[var(--primary-text)]">
                    {r.role}
                  </span>
                  <span className="ml-1.5 text-[var(--text-3)]">{r.scopeName || r.scopeId || '全局'}</span>
                </div>
                <button
                  type="button"
                  onClick={async () => {
                    await api.deleteRole(r.id)
                    await loadData()
                  }}
                  className="inline-flex h-7 w-7 items-center justify-center rounded-lg text-[var(--danger-text)] hover:bg-[var(--danger-soft)]"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              </div>
            ))}
          </div>
        </div>
      </Drawer>
    </div>
  )
}
