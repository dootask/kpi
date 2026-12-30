import { useEffect, useMemo, useState } from "react";
import { useParams } from "react-router-dom";
import Link from "@/lib/compat/link";
import { useSearchParams, useRefreshCounter } from "@/lib/compat/navigation";
import ConsumableFilters from "@/components/consumables/ConsumableFilters";
import ConsumableTable from "@/components/consumables/ConsumableTable";
import ListPagination from "@/components/layout/ListPagination";
import PageHeader from "@/components/layout/PageHeader";
import AdminOnly from "@/components/auth/AdminOnly";
import { getApiClient } from "@/lib/http/client";
import type {
  ConsumableCategory,
  ConsumableListResult,
  ConsumableStockStats,
} from "@/lib/types/consumable";
import type { Company } from "@/lib/types/system";

const EMPTY_RESULT: ConsumableListResult = {
  items: [],
  total: 0,
  page: 1,
  pageSize: 10,
};

export default function ConsumableListPage() {
  const { locale = "en" } = useParams();
  const isChinese = locale === "zh";
  const searchParams = useSearchParams();
  const refreshTick = useRefreshCounter();

  const [categories, setCategories] = useState<ConsumableCategory[]>([]);
  const [companies, setCompanies] = useState<Company[]>([]);
  const [result, setResult] = useState<ConsumableListResult>(EMPTY_RESULT);
  const [stockStats, setStockStats] = useState<ConsumableStockStats>({
    total: 0,
    inStock: 0,
    lowStock: 0,
    outOfStock: 0,
    reserved: 0,
    archived: 0,
  });
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let cancelled = false;
    async function loadDicts() {
      try {
        const client = await getApiClient();
        const [catRes, compRes] = await Promise.all([
          client.get<{ data: ConsumableCategory[] }>("/apps/asset-hub/api/consumables/categories"),
          client.get<{ data: Company[] }>("/apps/asset-hub/api/system/companies"),
        ]);
        if (!cancelled) {
          setCategories(catRes.data.data ?? []);
          setCompanies(compRes.data.data ?? []);
        }
      } catch {
        // ignore
      }
    }
    void loadDicts();
    return () => {
      cancelled = true;
    };
  }, []);

  const queryKey = searchParams.toString();

  useEffect(() => {
    let cancelled = false;
    async function loadList() {
      setLoading(true);
      try {
        const client = await getApiClient();
        const params = Object.fromEntries(new URLSearchParams(queryKey).entries());
        const res = await client.get<{
          data: ConsumableListResult;
          stats?: ConsumableStockStats;
        }>("/apps/asset-hub/api/consumables", {
          params,
          headers: { "Cache-Control": "no-cache" },
        });
        if (!cancelled) {
          setResult(res.data.data ?? EMPTY_RESULT);
          if (res.data.stats) setStockStats(res.data.stats);
        }
      } catch {
        if (!cancelled) setResult(EMPTY_RESULT);
      } finally {
        if (!cancelled) setLoading(false);
      }
    }
    void loadList();
    return () => {
      cancelled = true;
    };
  }, [queryKey, refreshTick]);

  const totalPages = Math.max(1, Math.ceil(result.total / result.pageSize));
  const buildPageLink = (target: number) => {
    const next = new URLSearchParams(queryKey);
    next.set("page", String(target));
    return `?${next.toString()}`;
  };

  const withLocale = (path: string) => `/${locale}${path}`;
  const lowStockTotal = stockStats.lowStock + stockStats.outOfStock;
  const companyLookup = useMemo(
    () => new Map(companies.map((c) => [c.code, c.name])),
    [companies],
  );
  const categoryLookup = useMemo(
    () => new Map(categories.map((c) => [c.code, isChinese ? c.labelZh : c.labelEn])),
    [categories, isChinese],
  );

  return (
    <div className="space-y-6">
      <PageHeader
        locale={locale}
        items={[
          { href: `/${locale}/consumables`, labelZh: "耗材管理", labelEn: "Consumables" },
          { labelZh: "耗材列表", labelEn: "Consumable List" },
        ]}
        title={isChinese ? "耗材列表" : "Consumable List"}
        description={
          isChinese
            ? "查看耗材库存、状态与安全库存情况。"
            : "Monitor consumable stock levels and status."
        }
        actions={
          <AdminOnly>
            <div className="flex flex-wrap items-center gap-2">
              <Link
                href={withLocale("/consumables/new")}
                className="inline-flex h-8 items-center justify-center whitespace-nowrap rounded-md px-4 text-sm font-medium transition-colors pointer-coarse:h-10 pointer-coarse:rounded-lg bg-primary text-primary-foreground hover:bg-brand-hover"
              >
                {isChinese ? "新增耗材" : "New Consumable"}
              </Link>
              <Link
                href={withLocale("/consumables/import-export")}
                className="inline-flex h-8 items-center justify-center whitespace-nowrap rounded-md px-4 text-sm font-medium transition-colors pointer-coarse:h-10 pointer-coarse:rounded-lg bg-fill-button text-foreground hover:bg-fill-button-hover"
              >
                {isChinese ? "导入 / 导出" : "Import / Export"}
              </Link>
              <Link
                href={withLocale("/consumables/settings")}
                className="inline-flex h-8 items-center justify-center whitespace-nowrap rounded-md px-4 text-sm font-medium transition-colors pointer-coarse:h-10 pointer-coarse:rounded-lg bg-fill-button text-foreground hover:bg-fill-button-hover"
              >
                {isChinese ? "类别管理" : "Categories"}
              </Link>
              <Link
                href={withLocale("/consumables/recycle-bin")}
                className="inline-flex h-8 items-center justify-center whitespace-nowrap rounded-md px-4 text-sm font-medium transition-colors pointer-coarse:h-10 pointer-coarse:rounded-lg bg-fill-button text-foreground hover:bg-fill-button-hover"
              >
                {isChinese ? "回收站" : "Recycle Bin"}
              </Link>
            </div>
          </AdminOnly>
        }
      />

      <ConsumableFilters locale={locale} categories={categories} companies={companies} />

      {lowStockTotal > 0 && (
        <div className="rounded-2xl bg-warning-soft px-4 py-4 text-sm text-warning-text">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <p className="text-base font-semibold">
                {isChinese ? "低库存预警" : "Low Stock Alert"}
              </p>
              <p>
                {isChinese
                  ? `有 ${lowStockTotal} 个耗材低于安全库存或缺货，请及时补货。`
                  : `${lowStockTotal} consumables are below safety stock or out of stock.`}
              </p>
            </div>
            <Link
              href={withLocale("/consumables/alerts")}
              className="inline-flex h-7 items-center justify-center rounded-full bg-fill-button px-4 text-xs font-medium text-warning-text transition-colors hover:bg-fill-button-hover pointer-coarse:h-9"
            >
              {isChinese ? "查看明细" : "View items"}
            </Link>
          </div>
        </div>
      )}

      {loading && result.items.length === 0 ? (
        <div className="p-12 text-center text-sm text-muted-foreground rounded-2xl bg-block">
          {isChinese ? "加载中..." : "Loading..."}
        </div>
      ) : (
        <ConsumableTable
          locale={locale}
          consumables={result.items}
          companyLookup={companyLookup}
          categoryLookup={categoryLookup}
        />
      )}

      {result.total > 0 && (
        <div className="flex flex-col gap-3 p-4 text-sm text-muted-foreground md:flex-row md:items-center md:justify-between rounded-2xl bg-block">
          <p className="shrink-0">
            {isChinese ? `共 ${result.total} 条记录` : `${result.total} records total`}
          </p>
          <ListPagination
            currentPage={result.page}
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
