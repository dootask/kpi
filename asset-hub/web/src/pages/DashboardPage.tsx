import { useEffect, useMemo, useState } from "react";
import { useParams } from "react-router-dom";
import Link from "@/lib/compat/link";
import { useSearchParams, useRefreshCounter } from "@/lib/compat/navigation";
import type { DashboardOverview } from "@/lib/types/report";
import { type AssetStatus, getAssetStatusLabel } from "@/lib/types/asset";
import { getOperationTypeLabel } from "@/lib/types/operation";
import RangeFilter from "@/components/dashboard/RangeFilter";
import ApprovalStatusBadge from "@/components/approvals/ApprovalStatusBadge";
import type { ApprovalStatus } from "@/lib/types/approval";
import { getApiClient } from "@/lib/http/client";
import AdminOnly from "@/components/auth/AdminOnly";
import { usePermissions } from "@/components/providers/PermissionProvider";
import type { AssetCategory } from "@/lib/types/asset-category";
import type { InventoryTask } from "@/lib/types/inventory";

const RANGE_OPTIONS = [7, 14, 30] as const;

const EMPTY_SUMMARY = {
  assets: 0,
  companies: 0,
  roles: 0,
  consumables: 0,
  lowStockConsumables: 0,
};

const EMPTY_OVERVIEW: DashboardOverview = {
  stats: {
    total: 0,
    inUse: 0,
    idle: 0,
    maintenance: 0,
    retired: 0,
    pendingApprovals: 0,
  },
  assetsByStatus: [],
  assetsByCategory: [],
  approvalsByStatus: [],
  approvalsTrend: [],
  operationsByType: [],
  operationsTrend: [],
  pendingApprovals: 0,
};

export default function DashboardPage() {
  const { locale = "en" } = useParams();
  const isChinese = locale === "zh";
  const searchParams = useSearchParams();
  const refreshTick = useRefreshCounter();
  const { isAdmin } = usePermissions();

  const rangeParam = searchParams.get("range") ?? searchParams.get("days");
  const parsedRange = Number(rangeParam);
  const range = RANGE_OPTIONS.includes(parsedRange as (typeof RANGE_OPTIONS)[number])
    ? parsedRange
    : 14;

  const [summary, setSummary] = useState(EMPTY_SUMMARY);
  const [overview, setOverview] = useState<DashboardOverview>(EMPTY_OVERVIEW);
  const [categories, setCategories] = useState<AssetCategory[]>([]);
  const [inventoryTasks, setInventoryTasks] = useState<InventoryTask[]>([]);

  useEffect(() => {
    let cancelled = false;
    async function loadData() {
      try {
        const client = await getApiClient();
        const [overviewRes, categoriesRes, summaryRes, inventoryRes] =
          await Promise.allSettled([
            client.get<{ data: DashboardOverview }>("/apps/asset-hub/api/reports/overview", {
              params: { days: range },
              headers: { "Cache-Control": "no-cache" },
            }),
            client.get<{ data: AssetCategory[] }>("/apps/asset-hub/api/assets/categories"),
            isAdmin
              ? client.get<{
                  data: {
                    assets: number;
                    companies: number;
                    roles: number;
                    consumables?: number;
                    lowStockConsumables?: number;
                  };
                }>("/apps/asset-hub/api/system/config", { headers: { "Cache-Control": "no-cache" } })
              : Promise.resolve(null),
            isAdmin
              ? client.get<{ data: InventoryTask[] }>("/apps/asset-hub/api/assets/inventory-tasks")
              : Promise.resolve(null),
          ]);
        if (cancelled) return;
        if (overviewRes.status === "fulfilled") {
          setOverview(overviewRes.value.data.data ?? EMPTY_OVERVIEW);
        }
        if (categoriesRes.status === "fulfilled") {
          setCategories(categoriesRes.value.data.data ?? []);
        }
        if (summaryRes.status === "fulfilled" && summaryRes.value) {
          const d = summaryRes.value.data.data;
          setSummary({
            assets: d.assets,
            companies: d.companies,
            roles: d.roles,
            consumables: d.consumables ?? 0,
            lowStockConsumables: d.lowStockConsumables ?? 0,
          });
        }
        if (inventoryRes.status === "fulfilled" && inventoryRes.value) {
          setInventoryTasks(inventoryRes.value.data.data ?? []);
        }
      } catch {
        if (!cancelled) {
          setSummary(EMPTY_SUMMARY);
          setOverview(EMPTY_OVERVIEW);
          setCategories([]);
          setInventoryTasks([]);
        }
      }
    }
    void loadData();
    return () => {
      cancelled = true;
    };
  }, [range, isAdmin, refreshTick]);

  const categoryMap = useMemo(
    () =>
      new Map(
        categories.map((category) => [
          category.code,
          locale === "zh" ? category.labelZh : category.labelEn,
        ]),
      ),
    [categories, locale],
  );
  const recentOperations = overview.operationsTrend.reduce(
    (sum, item) => sum + item.count,
    0,
  );
  const inventoryCount = inventoryTasks.length;

  const withLocale = (path: string) => `/${locale}${path}`;

  const highlightStats = [
    {
      key: "assets-total",
      label: isChinese ? "资产总数" : "Total Assets",
      value: overview.stats.total,
      href: "/assets/list",
    },
    {
      key: "assets-in-use",
      label: isChinese ? "使用中资产" : "Assets In Use",
      value: overview.stats.inUse,
      href: "/assets/list?status=in-use",
    },
    {
      key: "pending-approvals",
      label: isChinese ? "待审批" : "Pending Approvals",
      value: overview.stats.pendingApprovals,
      href: "/approvals?role=my-tasks",
    },
    {
      key: "low-stock-consumables",
      label: isChinese ? "低库存耗材" : "Low-stock Consumables",
      value: summary.lowStockConsumables ?? 0,
      href: "/consumables/alerts",
    },
  ];

  const supportingStats = [
    {
      key: "assets-idle",
      label: isChinese ? "闲置资产" : "Idle Assets",
      value: overview.stats.idle,
      adminOnly: false,
      href: "/assets/list?status=idle",
    },
    {
      key: "operations-range",
      label: isChinese ? `${range} 天操作` : `Ops (${range}d)`,
      value: recentOperations,
      href: "/system/operation",
      adminOnly: true,
    },
    {
      key: "companies",
      label: isChinese ? "公司数量" : "Companies",
      value: summary.companies,
      href: "/system/company",
      adminOnly: true,
    },
    {
      key: "roles",
      label: isChinese ? "角色数量" : "Roles",
      value: summary.roles,
      href: "/system/role",
      adminOnly: true,
    },
    {
      key: "consumables",
      label: isChinese ? "耗材记录" : "Consumables",
      value: summary.consumables ?? 0,
      href: "/consumables/list",
      adminOnly: false,
    },
    {
      key: "inventory-tasks",
      label: isChinese ? "盘点任务" : "Inventory Tasks",
      value: inventoryCount,
      href: "/assets/inventory",
      adminOnly: true,
    },
  ];

  const shortcuts = [
    { label: isChinese ? "资产列表" : "Asset List", href: "/assets/list", adminOnly: false },
    { label: isChinese ? "新增资产" : "New Asset", href: "/assets/new", adminOnly: true },
    { label: isChinese ? "系统管理" : "System", href: "/system", adminOnly: true },
    { label: isChinese ? "审批中心" : "Approvals", href: "/approvals", adminOnly: false },
    { label: isChinese ? "资产盘点" : "Inventory", href: "/assets/inventory", adminOnly: true },
    { label: isChinese ? "耗材管理" : "Consumables", href: "/consumables", adminOnly: false },
    { label: isChinese ? "版本信息" : "Version Info", href: "/system/upgrade", adminOnly: true },
    { label: isChinese ? "帮助中心" : "Help Center", href: "/help", adminOnly: false },
  ];

  const assetStatusDistribution = overview.assetsByStatus.map((item) => ({
    ...item,
    label: getAssetStatusLabel(item.label as AssetStatus, locale),
  }));

  const assetCategoryDistribution = overview.assetsByCategory.map((item) => ({
    ...item,
    label: categoryMap.get(item.label) ?? item.label,
  }));

  const operationsByType = overview.operationsByType.map((item) => ({
    ...item,
    label: getOperationTypeLabel(item.label, locale),
  }));

  const renderDistribution = (items: Array<{ label: string; count: number }>) => {
    const total = items.reduce((sum, item) => sum + item.count, 0);
    if (total === 0) {
      return (
        <p className="text-sm text-muted-foreground">
          {isChinese ? "暂无数据" : "No data"}
        </p>
      );
    }
    return (
      <ul className="space-y-4">
        {items.map((item) => {
          const percent = Math.round((item.count / total) * 100);
          return (
            <li key={item.label}>
              <div className="flex items-center justify-between text-sm">
                <span className="font-medium">{item.label}</span>
                <span className="text-muted-foreground">
                  {item.count} · {percent}%
                </span>
              </div>
              <div className="mt-1.5 h-2 rounded-full bg-muted">
                <div
                  className="h-2 rounded-full bg-primary"
                  style={{ width: `${percent}%` }}
                />
              </div>
            </li>
          );
        })}
      </ul>
    );
  };

  const renderTrend = (items: Array<{ date: string; count: number }>, emptyLabel: string) => {
    if (items.length === 0) {
      return <p className="text-sm text-muted-foreground">{emptyLabel}</p>;
    }
    return (
      <div className="grid gap-3 lg:grid-cols-2">
        {items.map((item) => (
          <div key={item.date} className="rounded-xl bg-fill p-3 text-sm">
            <p className="text-xs text-muted-foreground">{item.date}</p>
            <p className="text-lg font-semibold">{item.count}</p>
          </div>
        ))}
      </div>
    );
  };

  return (
    <div className="space-y-6">
      <header className="flex items-center justify-between gap-3 md:mb-[30px] md:h-[var(--capsule-height)] md:pr-[calc(var(--capsule-inset)-var(--capsule-right))]">
        <h1 className="text-xl font-semibold max-md:hidden">
          {isChinese ? "资产全生命周期管理" : "Asset Lifecycle Overview"}
        </h1>
        <RangeFilter locale={locale} value={range} />
      </header>
      <section data-testid="dashboard-hero">
        <div className="grid gap-4 grid-cols-2 lg:grid-cols-4" data-testid="dashboard-stats">
          {highlightStats.map((card) => (
            <Link
              key={card.key}
              href={withLocale(card.href)}
              className="rounded-2xl bg-block px-4 py-5 text-center transition-colors hover:bg-block-hover"
            >
              <p className="text-sm text-muted-foreground">{card.label}</p>
              <p className="text-3xl font-semibold">{card.value}</p>
            </Link>
          ))}
        </div>
        <div className="mt-8">
          <h2 className="text-base font-semibold">
            {isChinese ? "系统概览" : "System Snapshot"}
          </h2>
          <p className="mt-1 text-sm text-text-2">
            {isChinese
              ? "辅助指标帮助你快速判断后续需要处理的模块。"
              : "Secondary indicators hint at the next module to visit."}
          </p>
          <div className="mt-3 grid grid-cols-2 gap-3 lg:grid-cols-3">
            {supportingStats.map((card) => {
              const wrappedContent = (
                <Link
                  key={card.key}
                  href={withLocale(card.href)}
                  className="rounded-2xl bg-block px-4 py-3 text-left text-sm transition-colors hover:bg-block-hover"
                >
                  <p className="text-xs text-text-2">{card.label}</p>
                  <p className="text-xl font-semibold">{card.value}</p>
                </Link>
              );
              if (card.adminOnly) {
                return <AdminOnly key={card.key}>{wrappedContent}</AdminOnly>;
              }
              return wrappedContent;
            })}
          </div>
        </div>
      </section>

      <section data-testid="dashboard-shortcuts">
        <div className="flex flex-col gap-2 lg:flex-row lg:items-center lg:justify-between">
          <div>
            <h2 className="text-base font-semibold">
              {isChinese ? "快捷入口" : "Shortcuts"}
            </h2>
            <p className="mt-1 text-sm text-text-2">
              {isChinese ? "一步直达高频功能。" : "Jump straight into frequent flows."}
            </p>
          </div>
        </div>
        <div className="mt-3 flex flex-wrap gap-2">
          {shortcuts.map((item) => {
            const link = (
              <Link
                key={item.href}
                href={withLocale(item.href)}
                className="inline-flex h-8 items-center justify-center whitespace-nowrap rounded-md px-4 text-sm font-medium transition-colors pointer-coarse:h-10 pointer-coarse:rounded-lg bg-fill-button text-foreground hover:bg-fill-button-hover"
              >
                {item.label}
              </Link>
            );
            if (item.adminOnly) {
              return <AdminOnly key={item.href}>{link}</AdminOnly>;
            }
            return link;
          })}
        </div>
      </section>

      <section data-testid="dashboard-distribution">
        <h2 className="text-base font-semibold">
          {isChinese ? "资产分布" : "Asset Distribution"}
        </h2>
        <div className="mt-3 grid gap-3 lg:grid-cols-2">
          <div className="rounded-2xl bg-block p-5">
            <h3 className="text-sm font-medium text-text-2">
              {isChinese ? "按状态" : "By Status"}
            </h3>
            <div className="mt-3">{renderDistribution(assetStatusDistribution)}</div>
          </div>
          <div className="rounded-2xl bg-block p-5">
            <h3 className="text-sm font-medium text-text-2">
              {isChinese ? "按类别（前 5）" : "Top Categories"}
            </h3>
            <div className="mt-3">{renderDistribution(assetCategoryDistribution)}</div>
          </div>
        </div>
      </section>

      <section>
        <div className="flex flex-col gap-2">
          <h2 className="text-base font-semibold">
            {isChinese ? "运营洞察" : "Operational Insights"}
          </h2>
          <p className="text-sm text-muted-foreground">
            {isChinese
              ? `结合审批与操作趋势，了解近 ${range} 天的资产流转。`
              : `Review approvals and operations from the last ${range} days.`}
          </p>
        </div>
        <div className="mt-3 grid gap-3 lg:grid-cols-2">
          <div className="space-y-4 rounded-2xl bg-block p-5">
            <div className="flex items-center justify-between gap-3">
              <div>
                <h3 className="text-base font-semibold">
                  {isChinese ? "审批中心" : "Approvals"}
                </h3>
                <p className="text-xs text-muted-foreground">
                  {isChinese ? "状态与趋势" : "Status & trend"}
                </p>
              </div>
              <Link
                href={withLocale("/approvals")}
                className="inline-flex h-7 items-center justify-center whitespace-nowrap rounded-md bg-fill-button px-3 text-xs font-medium text-foreground transition-colors hover:bg-fill-button-hover pointer-coarse:h-9"
              >
                {isChinese ? "查看" : "Open"}
              </Link>
            </div>
            <div>
              <p className="text-xs uppercase text-muted-foreground">
                {isChinese ? "状态概览" : "Status Overview"}
              </p>
              {overview.approvalsByStatus.length === 0 ? (
                <p className="mt-3 text-sm text-muted-foreground">
                  {isChinese ? "暂无审批记录" : "No approvals yet"}
                </p>
              ) : (
                <ul className="mt-3 space-y-3">
                  {overview.approvalsByStatus.map((item) => (
                    <li
                      key={item.label}
                      className="flex items-center justify-between rounded-xl bg-fill px-3 py-2 text-sm"
                    >
                      <ApprovalStatusBadge status={item.label as ApprovalStatus} locale={locale} />
                      <span className="text-muted-foreground">{item.count}</span>
                    </li>
                  ))}
                </ul>
              )}
            </div>
            <div>
              <p className="text-xs uppercase text-muted-foreground">
                {isChinese ? "趋势" : "Trend"}
              </p>
              <div className="mt-3">
                {renderTrend(
                  overview.approvalsTrend,
                  isChinese ? "暂无审批记录" : "No approvals yet",
                )}
              </div>
            </div>
          </div>

          <div className="space-y-4 rounded-2xl bg-block p-5">
            <div className="flex items-center justify-between gap-3">
              <div>
                <h3 className="text-base font-semibold">
                  {isChinese ? "操作动态" : "Operations"}
                </h3>
                <p className="text-xs text-muted-foreground">
                  {isChinese ? "类型与趋势" : "Types & trend"}
                </p>
              </div>
              <Link
                href={withLocale("/assets/list")}
                className="inline-flex h-7 items-center justify-center whitespace-nowrap rounded-md bg-fill-button px-3 text-xs font-medium text-foreground transition-colors hover:bg-fill-button-hover pointer-coarse:h-9"
              >
                {isChinese ? "资产列表" : "Assets"}
              </Link>
            </div>
            <div>
              <p className="text-xs uppercase text-muted-foreground">
                {isChinese ? "按类型" : "By Type"}
              </p>
              {operationsByType.length === 0 ? (
                <p className="mt-3 text-sm text-muted-foreground">
                  {isChinese ? "暂无操作记录" : "No operations recorded"}
                </p>
              ) : (
                <div className="mt-3 grid gap-3 sm:grid-cols-2">
                  {operationsByType.map((item) => (
                    <div key={item.label} className="rounded-xl bg-fill p-3 text-center">
                      <p className="text-xs uppercase text-muted-foreground">{item.label}</p>
                      <p className="mt-2 text-2xl font-semibold">{item.count}</p>
                    </div>
                  ))}
                </div>
              )}
            </div>
            <div>
              <p className="text-xs uppercase text-muted-foreground">
                {isChinese ? "趋势" : "Trend"}
              </p>
              <div className="mt-3">
                {renderTrend(
                  overview.operationsTrend,
                  isChinese ? "暂无操作记录" : "No operations yet",
                )}
              </div>
            </div>
          </div>
        </div>
      </section>
    </div>
  );
}
