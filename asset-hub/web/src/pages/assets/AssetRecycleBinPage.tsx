import Link from "@/lib/compat/link";
import { useEffect, useMemo, useState } from "react";
import { useParams } from "react-router-dom";
import { useSearchParams } from "@/lib/compat/navigation";
import AssetFilters from "@/components/assets/AssetFilters";
import ListPagination from "@/components/layout/ListPagination";
import PageHeader from "@/components/layout/PageHeader";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { type Asset, getAssetStatusLabel } from "@/lib/types/asset";
import type { AssetCategory } from "@/lib/types/asset-category";
import type { Company } from "@/lib/types/system";
import { getApiClient } from "@/lib/http/client";
import AdminOnly from "@/components/auth/AdminOnly";
import { usePermissions } from "@/components/providers/PermissionProvider";
import { extractApiErrorMessage } from "@/lib/utils/api-error";
import { formatCentsToMoney } from "@/lib/utils/money";
import AssetDeleteRestoreActions from "@/components/assets/AssetDeleteRestoreActions";
import { stripDeletedSuffix } from "@/lib/utils/asset-number";

type SearchParams = Record<string, string | string[] | undefined>;

function buildSearchParams(searchParams: URLSearchParams): SearchParams {
  const result: Record<string, string | string[]> = {};
  for (const [key, value] of searchParams.entries()) {
    if (result[key]) {
      const existing = result[key];
      result[key] = Array.isArray(existing) ? [...existing, value] : [existing, value];
    } else {
      result[key] = value;
    }
  }
  return result;
}

export default function AssetRecycleBinPage() {
  const { locale = "en" } = useParams();
  const isChinese = locale === "zh";
  const { isAdmin, userReady } = usePermissions();
  const searchParams = useSearchParams();
  const [categories, setCategories] = useState<AssetCategory[]>([]);
  const [companies, setCompanies] = useState<Company[]>([]);
  const [assets, setAssets] = useState<Asset[]>([]);
  const [meta, setMeta] = useState({ total: 0, page: 1, pageSize: 10 });
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [refreshKey, setRefreshKey] = useState(0);

  const resolvedSearchParams = useMemo(
    () => buildSearchParams(searchParams ?? new URLSearchParams()),
    [searchParams],
  );

  const companyMap = useMemo(
    () => new Map(companies.map((company) => [company.code, company.name])),
    [companies],
  );

  const categoryMap = useMemo(
    () =>
      new Map(
        categories.map((category) => [
          category.code,
          isChinese ? category.labelZh : category.labelEn,
        ]),
      ),
    [categories, isChinese],
  );

  useEffect(() => {
    if (!userReady || !isAdmin) return;
    let cancelled = false;
    async function loadDictionaries() {
      try {
        const client = await getApiClient();
        const [categoryResp, companyResp] = await Promise.all([
          client.get<{ data: AssetCategory[] }>("/apps/asset-hub/api/assets/categories"),
          client.get<{ data: Company[] }>("/apps/asset-hub/api/system/companies"),
        ]);
        if (!cancelled) {
          setCategories(categoryResp.data.data);
          setCompanies(companyResp.data.data);
        }
      } catch {
        if (!cancelled) {
          setCategories([]);
          setCompanies([]);
        }
      }
    }
    loadDictionaries();
    return () => {
      cancelled = true;
    };
  }, [userReady, isAdmin]);

  useEffect(() => {
    if (!userReady || !isAdmin) return;
    let cancelled = false;
    async function loadAssets() {
      setLoading(true);
      setErrorMessage(null);
      try {
        const qs = new URLSearchParams();
        const allowList = ["search", "status", "category", "company", "page", "pageSize"];
        allowList.forEach((key) => {
          const value = resolvedSearchParams[key];
          if (Array.isArray(value)) {
            value.forEach((entry) => entry && qs.append(key, entry));
          } else if (typeof value === "string" && value) {
            qs.set(key, value);
          }
        });

        const client = await getApiClient();
        const response = await client.get<{
          data: Asset[];
          meta: { total: number; page: number; pageSize: number };
        }>("/apps/asset-hub/api/assets/deleted", {
          params: Object.fromEntries(qs.entries()),
          headers: { "Cache-Control": "no-cache" },
        });

        if (!cancelled) {
          setAssets(response.data.data);
          setMeta(response.data.meta);
        }
      } catch (err) {
        if (!cancelled) {
          const message = extractApiErrorMessage(
            err,
            isChinese ? "已删除资产加载失败" : "Failed to load deleted assets.",
          );
          setErrorMessage(message);
          setAssets([]);
          setMeta({ total: 0, page: 1, pageSize: 10 });
        }
      } finally {
        if (!cancelled) {
          setLoading(false);
        }
      }
    }
    loadAssets();
    return () => {
      cancelled = true;
    };
  }, [resolvedSearchParams, isChinese, refreshKey, userReady, isAdmin]);

  const buildQueryParams = () => {
    const params = new URLSearchParams();
    Object.entries(resolvedSearchParams).forEach(([key, value]) => {
      if (Array.isArray(value)) {
        value.forEach((entry) => entry && params.append(key, entry));
      } else if (typeof value === "string" && value) {
        params.set(key, value);
      }
    });
    return params;
  };

  const totalPages = Math.max(1, Math.ceil(meta.total / meta.pageSize));

  const buildPageLink = (page: number) => {
    const params = buildQueryParams();
    params.set("page", page.toString());
    return `?${params.toString()}`;
  };

  const withLocale = (path: string) => `/${locale}${path}`;

  return (
    <AdminOnly
      fallback={
        <div className="p-12 text-center text-sm text-muted-foreground rounded-2xl bg-block">
          {isChinese ? "仅系统管理员可访问回收站。" : "Admins only."}
        </div>
      }
    >
      <div className="space-y-6">
        <PageHeader
          locale={locale}
          items={[
            {
              href: `/${locale}/assets`,
              labelZh: "资产管理",
              labelEn: "Assets",
            },
            {
              href: `/${locale}/assets/list`,
              labelZh: "资产列表",
              labelEn: "Asset List",
            },
            {
              labelZh: "回收站",
              labelEn: "Recycle Bin",
            },
          ]}
          title={isChinese ? "资产回收站" : "Asset Recycle Bin"}
          description={
            isChinese
              ? "仅展示已删除资产，可在此恢复。"
              : "Review deleted assets and restore them here."
          }
          actions={
            <Link
              href={withLocale("/assets/list")}
              className="inline-flex h-8 items-center justify-center whitespace-nowrap rounded-md px-4 text-sm font-medium transition-colors pointer-coarse:h-10 pointer-coarse:rounded-lg bg-fill-button text-foreground hover:bg-fill-button-hover"
            >
              {isChinese ? "返回列表" : "Back to list"}
            </Link>
          }
        />

        <AssetFilters locale={locale} categories={categories} companies={companies} />

        {errorMessage ? (
          <div className="p-12 text-center text-sm rounded-2xl bg-danger-soft text-danger-text">
            {errorMessage}
          </div>
        ) : loading ? (
          <div className="p-12 text-center text-sm text-muted-foreground rounded-2xl bg-block">
            {isChinese ? "加载中..." : "Loading..."}
          </div>
        ) : assets.length === 0 ? (
          <div className="p-12 text-center text-sm text-muted-foreground rounded-2xl bg-block">
            {isChinese
              ? "回收站暂无资产。"
              : "No deleted assets in the recycle bin."}
          </div>
        ) : (
          <>
            {/* 手机上是卡片列表，电脑上是表格 */}
            <ul className="space-y-2 md:hidden">
              {assets.map((asset) => (
                <li key={asset.id} className="rounded-2xl bg-block p-4">
                  <div className="flex items-start justify-between gap-3">
                    <Link
                      href={withLocale(`/assets/${asset.id}`)}
                      className="line-clamp-2 font-medium wrap-break-word hover:underline"
                    >
                      {asset.name}
                    </Link>
                    <span className="shrink-0 rounded-full bg-fill px-2 py-0.5 text-xs font-medium">
                      {getAssetStatusLabel(asset.status, locale)}
                    </span>
                  </div>
                  <p className="mt-1 text-xs text-text-3">
                    {stripDeletedSuffix(asset.assetNo) || asset.id} ·{" "}
                    {categoryMap.get(asset.category) ?? asset.category}
                  </p>
                  <p className="mt-2 text-xs text-text-2">
                    {isChinese ? "删除于 " : "Deleted "}
                    {asset.deletedAt
                      ? new Date(asset.deletedAt).toLocaleString(locale === "zh" ? "zh-CN" : "en-US")
                      : "-"}
                    {asset.deleteReason ? ` · ${asset.deleteReason}` : ""}
                  </p>
                  <div className="mt-3 flex justify-end">
                    <AssetDeleteRestoreActions
                      assetId={asset.id}
                      locale={locale}
                      isDeleted
                      redirectOnDelete={false}
                      onActionComplete={() => setRefreshKey((key) => key + 1)}
                    />
                  </div>
                </li>
              ))}
            </ul>
            <section className="overflow-hidden rounded-2xl bg-block max-md:hidden">
              <Table className="text-sm">
                <TableHeader className="bg-muted/50">
                  <TableRow className="text-left text-xs uppercase tracking-wide text-muted-foreground hover:bg-transparent">
                    <TableHead className="px-4 py-3 w-[220px]">
                      {isChinese ? "资产名称" : "Asset"}
                    </TableHead>
                    <TableHead className="px-4 py-3">{isChinese ? "类别" : "Category"}</TableHead>
                    <TableHead className="px-4 py-3">{isChinese ? "采购价格" : "Purchase Price"}</TableHead>
                    <TableHead className="px-4 py-3">{isChinese ? "所属公司" : "Company"}</TableHead>
                    <TableHead className="px-4 py-3">{isChinese ? "状态" : "Status"}</TableHead>
                    <TableHead className="px-4 py-3">{isChinese ? "删除时间" : "Deleted At"}</TableHead>
                    <TableHead className="px-4 py-3">{isChinese ? "删除原因" : "Reason"}</TableHead>
                    <TableHead className="px-4 py-3 text-right">
                      {isChinese ? "操作" : "Actions"}
                    </TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {assets.map((asset) => (
                    <TableRow key={asset.id}>
                      <TableCell className="px-4 py-3 whitespace-normal w-[220px]">
                        <Link
                          href={withLocale(`/assets/${asset.id}`)}
                          className="font-medium text-primary hover:underline line-clamp-2 wrap-break-word"
                          title={asset.name}
                        >
                          {asset.name}
                        </Link>
                        <div className="text-xs text-muted-foreground">
                          {stripDeletedSuffix(asset.assetNo) || asset.id}
                        </div>
                      </TableCell>
                      <TableCell className="px-4 py-3">
                        {categoryMap.get(asset.category) ?? asset.category}
                      </TableCell>
                      <TableCell className="px-4 py-3">
                        {asset.purchasePriceCents !== undefined &&
                        asset.purchasePriceCents !== null
                          ? `${formatCentsToMoney(asset.purchasePriceCents)} ${asset.purchaseCurrency ?? "CNY"}`
                          : "-"}
                      </TableCell>
                      <TableCell className="px-4 py-3">
                        {asset.companyCode
                          ? companyMap.get(asset.companyCode) ?? asset.companyCode
                          : isChinese
                            ? "未指定"
                            : "Unassigned"}
                      </TableCell>
                      <TableCell className="px-4 py-3">
                        <span className="rounded-full bg-muted px-2 py-1 text-xs font-medium">
                          {getAssetStatusLabel(asset.status, locale)}
                        </span>
                      </TableCell>
                      <TableCell className="px-4 py-3">
                        {asset.deletedAt
                          ? new Date(asset.deletedAt).toLocaleString(
                              locale === "zh" ? "zh-CN" : "en-US",
                            )
                          : "-"}
                      </TableCell>
                      <TableCell className="px-4 py-3">
                        <span className="line-clamp-2 text-sm text-muted-foreground">
                          {asset.deleteReason || "-"}
                        </span>
                      </TableCell>
                      <TableCell className="px-4 py-3 text-right">
                        <AssetDeleteRestoreActions
                          assetId={asset.id}
                          locale={locale}
                          isDeleted
                          redirectOnDelete={false}
                          onActionComplete={() => setRefreshKey((key) => key + 1)}
                        />
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </section>
          </>
        )}

        {assets.length > 0 && !errorMessage && (
          <div className="flex flex-col gap-3 p-4 text-sm text-muted-foreground md:flex-row md:items-center md:justify-between rounded-2xl bg-block">
            <p className="shrink-0">
              {isChinese ? `共 ${meta.total} 条记录` : `${meta.total} records total`}
            </p>
            <ListPagination
              currentPage={meta.page}
              totalPages={totalPages}
              getHref={buildPageLink}
            />
          </div>
        )}
      </div>
    </AdminOnly>
  );
}
