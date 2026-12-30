"use client";

import Link from "@/lib/compat/link";
import { useCallback, useEffect, useMemo, useState } from "react";
import { ASSET_STATUS_LABELS, getAssetStatusLabel } from "@/lib/types/asset";
import type { AssetCategory } from "@/lib/types/asset-category";
import { APPROVAL_TYPES } from "@/lib/types/approval";
import { getApiClient } from "@/lib/http/client";
import { normalizeLocale } from "@/lib/i18n";
import { getOperationTypeLabel } from "@/lib/types/operation";
import type { ConsumableCategory } from "@/lib/types/consumable";
import {
  CONSUMABLE_STATUS_LABELS,
  getConsumableStatusLabel,
} from "@/lib/types/consumable";
import { getConsumableOperationTypeLabel } from "@/lib/types/consumable-operation";
import { downloadWithDooTask } from "@/lib/utils/download";

interface Props {
  locale: string;
  assetCategories: AssetCategory[];
  consumableCategories: ConsumableCategory[];
  summary?: {
    assetsByStatus: { label: string; count: number }[];
    assetsByCategory: { label: string; count: number }[];
    approvalsByStatus: { label: string; count: number }[];
    approvalsByType: { label: string; count: number }[];
    approvalsRecent30d: { label: string; count: number }[];
    operationsByType: { label: string; count: number }[];
    consumablesByStatus: { label: string; count: number }[];
    consumablesByCategory: { label: string; count: number }[];
    consumableOperationsByType: { label: string; count: number }[];
  };
}

const EMPTY_SUMMARY = {
  assetsByStatus: [] as Array<{ label: string; count: number }>,
  assetsByCategory: [] as Array<{ label: string; count: number }>,
  approvalsByStatus: [] as Array<{ label: string; count: number }>,
  approvalsByType: [] as Array<{ label: string; count: number }>,
  approvalsRecent30d: [] as Array<{ label: string; count: number }>,
  operationsByType: [] as Array<{ label: string; count: number }>,
  consumablesByStatus: [] as Array<{ label: string; count: number }>,
  consumablesByCategory: [] as Array<{ label: string; count: number }>,
  consumableOperationsByType: [] as Array<{ label: string; count: number }>,
};

const APPROVAL_STATUS_LABELS: Record<
  string,
  { zh: string; en: string }
> = {
  pending: { zh: "待审批", en: "Pending" },
  approved: { zh: "已通过", en: "Approved" },
  rejected: { zh: "已驳回", en: "Rejected" },
  cancelled: { zh: "已撤销", en: "Cancelled" },
};

export default function ReportsClient({
  locale,
  assetCategories,
  consumableCategories,
  summary,
}: Props) {
  const normalizedLocale = normalizeLocale(locale);
  const isChinese = normalizedLocale === "zh";
  const [data, setData] = useState(summary ?? EMPTY_SUMMARY);

  const categoryLabelMap = useMemo(() => {
    const map: Record<string, { zh: string; en: string }> = {};
    assetCategories.forEach((category) => {
      map[category.code] = { zh: category.labelZh, en: category.labelEn };
    });
    return map;
  }, [assetCategories]);
  const consumableCategoryLabelMap = useMemo(() => {
    const map: Record<string, { zh: string; en: string }> = {};
    consumableCategories.forEach((category) => {
      map[category.code] = { zh: category.labelZh, en: category.labelEn };
    });
    return map;
  }, [consumableCategories]);
  const approvalTypeLabelMap = useMemo(() => {
    const map: Record<string, { zh: string; en: string }> = {};
    APPROVAL_TYPES.forEach((type) => {
      map[type.value] = { zh: type.labelZh, en: type.labelEn };
    });
    return map;
  }, []);

  useEffect(() => {
    let cancelled = false;
    async function loadSummary() {
      try {
        const client = await getApiClient();
        const response = await client.get<{ data: Props["summary"] }>(
          "/apps/asset-hub/api/reports/summary",
          { headers: { "Cache-Control": "no-cache" } },
        );
        if (!cancelled && response.data?.data) {
          setData(response.data.data);
        }
      } catch {
        if (!cancelled) {
          setData(EMPTY_SUMMARY);
        }
      }
    }
    loadSummary();
    return () => {
      cancelled = true;
    };
  }, []);

  const handleDownloadAssets = () =>
    downloadWithDooTask("/apps/asset-hub/api/assets/export");
  const handleDownloadAssetOperations = () =>
    downloadWithDooTask("/apps/asset-hub/api/assets/operations/export");
  const handleDownloadApprovals = () =>
    downloadWithDooTask("/apps/asset-hub/api/approvals/export");
  const handleDownloadConsumables = () =>
    downloadWithDooTask("/apps/asset-hub/api/consumables/export");
  const handleDownloadConsumableOperations = () =>
    downloadWithDooTask("/apps/asset-hub/api/consumables/operations/export");

  const getApprovalStatusLabel = useCallback(
    (status: string) =>
      APPROVAL_STATUS_LABELS[status]?.[normalizedLocale] ?? status,
    [normalizedLocale],
  );

  const getAssetStatusLabelSafe = useCallback(
    (status: string) =>
      status in ASSET_STATUS_LABELS
        ? getAssetStatusLabel(status as keyof typeof ASSET_STATUS_LABELS, locale)
        : status,
    [locale],
  );

  const getConsumableStatusLabelSafe = useCallback(
    (status: string) =>
      status in CONSUMABLE_STATUS_LABELS
        ? getConsumableStatusLabel(
            status as keyof typeof CONSUMABLE_STATUS_LABELS,
            locale,
          )
        : status,
    [locale],
  );

  const tiles = useMemo(
    () => [
      {
        titleZh: "资产状态",
        titleEn: "Assets by Status",
        data: data.assetsByStatus.map((entry) => ({
          label: getAssetStatusLabelSafe(entry.label),
          count: entry.count,
        })),
        link: `/${locale}/assets/list`,
      },
      {
        titleZh: "耗材状态",
        titleEn: "Consumables by Status",
        data: data.consumablesByStatus.map((entry) => ({
          label: getConsumableStatusLabelSafe(entry.label),
          count: entry.count,
        })),
        link: `/${locale}/consumables/list`,
      },
      {
        titleZh: "资产类别",
        titleEn: "Assets by Category",
        data: data.assetsByCategory.slice(0, 8).map((entry) => ({
          label: categoryLabelMap[entry.label]?.[normalizedLocale] ?? entry.label,
          count: entry.count,
        })),
        link: `/${locale}/assets/categories`,
      },
      {
        titleZh: "耗材类别",
        titleEn: "Consumables by Category",
        data: data.consumablesByCategory.slice(0, 8).map((entry) => ({
          label:
            consumableCategoryLabelMap[entry.label]?.[normalizedLocale] ?? entry.label,
          count: entry.count,
        })),
        link: `/${locale}/consumables/settings`,
      },
      {
        titleZh: "审批状态",
        titleEn: "Approvals by Status",
        data: data.approvalsByStatus.map((entry) => ({
          label: getApprovalStatusLabel(entry.label),
          count: entry.count,
        })),
        link: `/${locale}/approvals`,
      },
      {
        titleZh: "审批类型",
        titleEn: "Approvals by Type",
        data: data.approvalsByType.map((entry) => ({
          label:
            approvalTypeLabelMap[entry.label]?.[normalizedLocale] ?? entry.label,
          count: entry.count,
        })),
        link: `/${locale}/approvals`,
      },
      {
        titleZh: "资产操作类型（30 天）",
        titleEn: "Asset Operations (30d)",
        data: data.operationsByType.map((entry) => ({
          label: getOperationTypeLabel(entry.label, locale),
          count: entry.count,
        })),
        link: `/${locale}/assets/list`,
      },
      {
        titleZh: "耗材操作类型（30 天）",
        titleEn: "Consumable Operations (30d)",
        data: data.consumableOperationsByType.map((entry) => ({
          label: getConsumableOperationTypeLabel(entry.label, locale),
          count: entry.count,
        })),
        link: `/${locale}/consumables`,
      },
      {
        titleZh: "审批结果（30 天）",
        titleEn: "Approval outcomes (30d)",
        data: data.approvalsRecent30d.map((entry) => ({
          label: getApprovalStatusLabel(entry.label),
          count: entry.count,
        })),
        link: `/${locale}/approvals`,
      },
    ],
    [
      approvalTypeLabelMap,
      categoryLabelMap,
      consumableCategoryLabelMap,
      data,
      getAssetStatusLabelSafe,
      getApprovalStatusLabel,
      getConsumableStatusLabelSafe,
      locale,
      normalizedLocale,
    ],
  );

  return (
    <>
      <section className="grid gap-4 lg:grid-cols-2">
        {tiles.map((tile) => (
          <div key={tile.titleEn} className="p-5 rounded-2xl bg-block">
            <div className="flex items-center justify-between gap-3">
              <div>
                <h2 className="text-lg font-semibold">
                  {isChinese ? tile.titleZh : tile.titleEn}
                </h2>
                <p className="text-sm text-muted-foreground">
                  {isChinese ? "按最新数据统计" : "Latest counts"}
                </p>
              </div>
              <Link
                href={tile.link}
                className="inline-flex h-7 items-center justify-center whitespace-nowrap rounded-md bg-fill-button px-3 text-xs font-medium text-foreground transition-colors hover:bg-fill-button-hover pointer-coarse:h-9"
              >
                {isChinese ? "查看详情" : "View details"}
              </Link>
            </div>
            <ul className="mt-4 space-y-2 text-sm">
              {tile.data.length === 0 ? (
                <li className="p-4 text-center text-xs text-muted-foreground rounded-xl bg-fill">
                  {isChinese ? "暂无数据" : "No data yet"}
                </li>
              ) : (
                tile.data.map((entry) => (
                  <li
                    key={`${tile.titleEn}-${entry.label}`}
                    className="flex items-center justify-between px-4 py-2 rounded-xl bg-fill"
                  >
                    <span className="font-medium">{entry.label || "-"}</span>
                    <span className="text-muted-foreground">{entry.count}</span>
                  </li>
                ))
              )}
            </ul>
          </div>
        ))}
      </section>

      <section className="p-5 rounded-2xl bg-block">
        <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
          <div>
            <h2 className="text-lg font-semibold">
              {isChinese ? "导出报表" : "Export Reports"}
            </h2>
            <p className="text-sm text-muted-foreground">
              {isChinese
                ? "下载最新的资产、耗材与审批 XLSX，后续将支持自定义模板。"
                : "Download the latest asset, consumable, and approval XLSX exports. Custom templates coming soon."}
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={handleDownloadAssets}
              className="inline-flex h-8 items-center justify-center whitespace-nowrap rounded-md px-4 text-sm font-medium transition-colors pointer-coarse:h-10 pointer-coarse:rounded-lg bg-fill-button text-foreground hover:bg-fill-button-hover"
            >
              {isChinese ? "资产 XLSX" : "Assets XLSX"}
            </button>
            <button
              type="button"
              onClick={handleDownloadAssetOperations}
              className="inline-flex h-8 items-center justify-center whitespace-nowrap rounded-md px-4 text-sm font-medium transition-colors pointer-coarse:h-10 pointer-coarse:rounded-lg bg-fill-button text-foreground hover:bg-fill-button-hover"
            >
              {isChinese ? "资产操作 XLSX" : "Asset Ops XLSX"}
            </button>
            <button
              type="button"
              onClick={handleDownloadConsumables}
              className="inline-flex h-8 items-center justify-center whitespace-nowrap rounded-md px-4 text-sm font-medium transition-colors pointer-coarse:h-10 pointer-coarse:rounded-lg bg-fill-button text-foreground hover:bg-fill-button-hover"
            >
              {isChinese ? "耗材 XLSX" : "Consumables XLSX"}
            </button>
            <button
              type="button"
              onClick={handleDownloadConsumableOperations}
              className="inline-flex h-8 items-center justify-center whitespace-nowrap rounded-md px-4 text-sm font-medium transition-colors pointer-coarse:h-10 pointer-coarse:rounded-lg bg-fill-button text-foreground hover:bg-fill-button-hover"
            >
              {isChinese ? "耗材操作 XLSX" : "Consumable Ops XLSX"}
            </button>
            <button
              type="button"
              onClick={handleDownloadApprovals}
              className="inline-flex h-8 items-center justify-center whitespace-nowrap rounded-md px-4 text-sm font-medium transition-colors pointer-coarse:h-10 pointer-coarse:rounded-lg bg-fill-button text-foreground hover:bg-fill-button-hover"
            >
              {isChinese ? "审批 XLSX" : "Approvals XLSX"}
            </button>
          </div>
        </div>
      </section>
    </>
  );
}
