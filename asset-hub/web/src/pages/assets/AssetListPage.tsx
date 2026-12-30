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
import { extractApiErrorMessage } from "@/lib/utils/api-error";
import { formatCentsToMoney } from "@/lib/utils/money";
import { stripDeletedSuffix } from "@/lib/utils/asset-number";

type SearchParams = Record<string, string | string[] | undefined>;

function normalizeParam(value?: string | string[]) {
  if (!value) return undefined;
  return Array.isArray(value) ? value[0] : value;
}

function parseStatuses(value?: string | string[]) {
  const raw = Array.isArray(value) ? value : value?.split(",");
  if (!raw) return [];
  return raw.filter(Boolean);
}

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

export default function AssetListPage() {
  const { locale = "en" } = useParams();
  const isChinese = locale === "zh";
  const searchParams = useSearchParams();
  const [categories, setCategories] = useState<AssetCategory[]>([]);
  const [companies, setCompanies] = useState<Company[]>([]);
  const [assets, setAssets] = useState<Asset[]>([]);
  const [meta, setMeta] = useState({ total: 0, page: 1, pageSize: 10 });
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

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
  }, []);

  useEffect(() => {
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
        }>("/apps/asset-hub/api/assets", {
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
            isChinese ? "资产列表加载失败" : "Failed to load asset list.",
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
  }, [resolvedSearchParams, isChinese]);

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
            labelZh: "资产列表",
            labelEn: "Asset List",
          },
        ]}
        title={isChinese ? "资产列表" : "Asset List"}
        description={
          isChinese
            ? "支持关键词、公司、状态与类别筛选，可随时新增资产记录。"
            : "Filter by keyword, company, status, or category and create new assets anytime."
        }
        actions={
          <AdminOnly>
            <div className="flex flex-wrap items-center gap-2">
              <Link
                href={withLocale("/assets/new")}
                className="inline-flex h-8 items-center justify-center whitespace-nowrap rounded-md px-4 text-sm font-medium transition-colors pointer-coarse:h-10 pointer-coarse:rounded-lg bg-primary text-primary-foreground hover:bg-brand-hover"
              >
                {isChinese ? "新增资产" : "New Asset"}
              </Link>
              <Link
                href={withLocale("/assets/import-export")}
                className="inline-flex h-8 items-center justify-center whitespace-nowrap rounded-md px-4 text-sm font-medium transition-colors pointer-coarse:h-10 pointer-coarse:rounded-lg bg-fill-button text-foreground hover:bg-fill-button-hover"
              >
                {isChinese ? "导入 / 导出" : "Import / Export"}
              </Link>
              <Link
                href={withLocale("/assets/categories")}
                className="inline-flex h-8 items-center justify-center whitespace-nowrap rounded-md px-4 text-sm font-medium transition-colors pointer-coarse:h-10 pointer-coarse:rounded-lg bg-fill-button text-foreground hover:bg-fill-button-hover"
              >
                {isChinese ? "分类管理" : "Manage Categories"}
              </Link>
              <Link
                href={withLocale("/assets/recycle-bin")}
                className="inline-flex h-8 items-center justify-center whitespace-nowrap rounded-md px-4 text-sm font-medium transition-colors pointer-coarse:h-10 pointer-coarse:rounded-lg bg-fill-button text-foreground hover:bg-fill-button-hover"
              >
                {isChinese ? "回收站" : "Recycle Bin"}
              </Link>
            </div>
          </AdminOnly>
        }
      />

      <AssetFilters
        locale={locale}
        initialSearch={normalizeParam(resolvedSearchParams.search)}
        initialCategory={normalizeParam(resolvedSearchParams.category)}
        initialStatus={parseStatuses(resolvedSearchParams.status)}
        categories={categories}
        initialCompany={normalizeParam(resolvedSearchParams.company)}
        companies={companies}
      />

      {errorMessage ? (
        <div className="p-5 text-sm rounded-2xl bg-danger-soft text-danger-text">
          {errorMessage}
        </div>
      ) : loading ? (
        <div className="p-12 text-center text-sm text-muted-foreground rounded-2xl bg-block">
          {isChinese ? "加载中..." : "Loading..."}
        </div>
      ) : assets.length === 0 ? (
        <div className="p-12 text-center text-sm text-muted-foreground rounded-2xl bg-block">
          {isChinese
            ? "暂时没有符合条件的资产数据，请调整筛选条件或新增资产。"
            : "No assets match the filters. Adjust filters or add a new asset."}
        </div>
      ) : (
        <>
          {/* 手机上是卡片列表，电脑上是表格 */}
          <ul className="space-y-2 md:hidden">
            {assets.map((asset) => (
              <li key={asset.id}>
                <Link
                  href={withLocale(`/assets/${asset.id}`)}
                  className="block rounded-2xl bg-block p-4 transition-colors hover:bg-block-hover"
                >
                  <div className="flex items-start justify-between gap-3">
                    <p className="line-clamp-2 font-medium wrap-break-word">{asset.name}</p>
                    <span className="shrink-0 rounded-full bg-fill px-2 py-0.5 text-xs font-medium">
                      {getAssetStatusLabel(asset.status, locale)}
                    </span>
                  </div>
                  <p className="mt-1 text-xs text-text-3">
                    {stripDeletedSuffix(asset.assetNo) || asset.id} ·{" "}
                    {categoryMap.get(asset.category) ?? asset.category}
                    {asset.specModel ? ` · ${asset.specModel}` : ""}
                  </p>
                  <p className="mt-2 text-xs text-text-2">
                    {asset.owner || (isChinese ? "未分配" : "Unassigned")} ·{" "}
                    {asset.location || (isChinese ? "未设置位置" : "No location")}
                  </p>
                </Link>
              </li>
            ))}
          </ul>
          <section className="overflow-hidden rounded-2xl bg-block max-md:hidden">
            <Table className="text-sm">
              <TableHeader className="bg-muted/50">
                <TableRow className="text-left text-xs uppercase tracking-wide text-muted-foreground hover:bg-transparent">
                  <TableHead className="px-4 py-3 w-[240px] md:w-[320px]">
                    {isChinese ? "资产名称" : "Asset"}
                  </TableHead>
                  <TableHead className="px-4 py-3">{isChinese ? "类别" : "Category"}</TableHead>
                  <TableHead className="px-4 py-3">{isChinese ? "规格型号" : "Spec / Model"}</TableHead>
                  <TableHead className="px-4 py-3">{isChinese ? "采购价格" : "Purchase Price"}</TableHead>
                  <TableHead className="px-4 py-3">{isChinese ? "所属公司" : "Company"}</TableHead>
                  <TableHead className="px-4 py-3">{isChinese ? "状态" : "Status"}</TableHead>
                  <TableHead className="px-4 py-3">
                    {isChinese ? "使用人 / 部门" : "Owner / Dept"}
                  </TableHead>
                  <TableHead className="px-4 py-3">{isChinese ? "位置" : "Location"}</TableHead>
                  <TableHead className="px-4 py-3">
                    {isChinese ? "购入日期" : "Purchase Date"}
                  </TableHead>
                  <TableHead className="px-4 py-3">
                    {isChinese ? "过期时间" : "Expires At"}
                  </TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {assets.map((asset) => (
                  <TableRow key={asset.id}>
                    <TableCell className="px-4 py-3 whitespace-normal w-[240px] md:w-[320px]">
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
                      <span className="text-sm text-foreground">
                        {asset.specModel || "-"}
                      </span>
                    </TableCell>
                    <TableCell className="px-4 py-3">
                      <span className="text-sm text-foreground">
                        {asset.purchasePriceCents !== undefined &&
                        asset.purchasePriceCents !== null
                          ? `${formatCentsToMoney(asset.purchasePriceCents)} ${asset.purchaseCurrency ?? "CNY"}`
                          : "-"}
                      </span>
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
                      <span className="text-sm text-foreground">
                        {asset.owner || (isChinese ? "未分配" : "Unassigned")}
                      </span>
                    </TableCell>
                    <TableCell className="px-4 py-3">
                      <span className="text-sm text-foreground">
                        {asset.location || (isChinese ? "未设置" : "Not set")}
                      </span>
                    </TableCell>
                    <TableCell className="px-4 py-3">
                      <span className="text-sm text-foreground">
                        {asset.purchaseDate
                          ? new Date(asset.purchaseDate).toLocaleDateString(
                              locale === "zh" ? "zh-CN" : "en-US",
                            )
                          : "-"}
                      </span>
                    </TableCell>
                    <TableCell className="px-4 py-3">
                      <span className="text-sm text-foreground">
                        {asset.expiresAt
                          ? new Date(asset.expiresAt).toLocaleDateString(
                              locale === "zh" ? "zh-CN" : "en-US",
                            )
                          : "-"}
                      </span>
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
            locale={locale}
            className="md:justify-end"
          />
        </div>
      )}
    </div>
  );
}
