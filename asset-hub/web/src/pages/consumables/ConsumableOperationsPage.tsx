import { useEffect, useMemo, useState } from "react";
import { useParams } from "react-router-dom";
import Link from "@/lib/compat/link";
import { useSearchParams, useRefreshCounter } from "@/lib/compat/navigation";
import ConsumableOperationFilters from "@/components/consumables/ConsumableOperationFilters";
import PageHeader from "@/components/layout/PageHeader";
import ListPagination from "@/components/layout/ListPagination";
import DownloadLink from "@/components/common/DownloadLink";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { Badge } from "@/components/ui/badge";
import { CONSUMABLE_OPERATION_STATUS_LABELS } from "@/lib/constants/consumable-operation-status";
import { buildConsumableOperationQuery } from "@/lib/utils/consumable-operation-query";
import {
  CONSUMABLE_OPERATION_TYPE_LABELS,
  type ConsumableOperationAuditEntry,
  type ConsumableOperationAuditSummary,
} from "@/lib/types/consumable-operation";
import { getApiClient } from "@/lib/http/client";

const EMPTY_SUMMARY: ConsumableOperationAuditSummary = {
  totalOperations: 0,
  pendingOperations: 0,
  inboundQuantity: 0,
  outboundQuantity: 0,
  netQuantity: 0,
};

function formatDelta(value: number) {
  if (value === 0) return "0";
  return value > 0 ? `+${value}` : value.toString();
}

function formatDate(value: string, locale: string) {
  return new Date(value).toLocaleString(locale === "zh" ? "zh-CN" : "en-US");
}

export default function ConsumableOperationsPage() {
  const { locale = "en" } = useParams();
  const isChinese = locale === "zh";
  const searchParams = useSearchParams();
  const refreshTick = useRefreshCounter();
  const queryKey = searchParams.toString();

  const [items, setItems] = useState<ConsumableOperationAuditEntry[]>([]);
  const [meta, setMeta] = useState({ total: 0, page: 1, pageSize: 20 });
  const [summary, setSummary] = useState<ConsumableOperationAuditSummary>(EMPTY_SUMMARY);
  const [loading, setLoading] = useState(true);

  const query = useMemo(
    () => buildConsumableOperationQuery(new URLSearchParams(queryKey)),
    [queryKey],
  );

  useEffect(() => {
    let cancelled = false;
    async function load() {
      setLoading(true);
      try {
        const client = await getApiClient();
        const url = `/apps/asset-hub/api/consumables/operations${queryKey ? `?${queryKey}` : ""}`;
        const res = await client.get<{
          data: ConsumableOperationAuditEntry[];
          meta: { total: number; page: number; pageSize: number };
          summary: ConsumableOperationAuditSummary;
        }>(url, { headers: { "Cache-Control": "no-cache" } });
        if (!cancelled) {
          setItems(res.data.data ?? []);
          setMeta(res.data.meta ?? { total: 0, page: 1, pageSize: 20 });
          setSummary(res.data.summary ?? EMPTY_SUMMARY);
        }
      } catch {
        if (!cancelled) {
          setItems([]);
          setSummary(EMPTY_SUMMARY);
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    }
    void load();
    return () => {
      cancelled = true;
    };
  }, [queryKey, refreshTick]);

  const exportHref = `/apps/asset-hub/api/consumables/operations/export${queryKey ? `?${queryKey}` : ""}`;
  const totalPages = Math.max(1, Math.ceil(meta.total / Math.max(meta.pageSize, 1)));
  const getPageHref = (page: number) => {
    const next = new URLSearchParams(queryKey);
    next.set("page", page.toString());
    return `?${next.toString()}`;
  };

  const summaryCards = [
    { key: "total", value: summary.totalOperations, labelZh: "记录总数", labelEn: "Total Records" },
    { key: "pending", value: summary.pendingOperations, labelZh: "待处理", labelEn: "Pending" },
    { key: "inbound", value: summary.inboundQuantity, labelZh: "入库数量", labelEn: "Inbound Qty" },
    { key: "outbound", value: summary.outboundQuantity, labelZh: "出库数量", labelEn: "Outbound Qty" },
    { key: "net", value: summary.netQuantity, labelZh: "净变化", labelEn: "Net Delta" },
  ];

  const filterInitialValues = {
    keyword: query.keyword,
    keeper: query.keeper,
    actor: query.actor,
    consumableId: query.consumableId,
    dateFrom: query.dateFrom,
    dateTo: query.dateTo,
    types: query.types ?? [],
    statuses: query.statuses ?? [],
  };
  const statusLabels = CONSUMABLE_OPERATION_STATUS_LABELS;

  return (
    <div className="space-y-6">
      <PageHeader
        locale={locale}
        items={[
          { href: `/${locale}/consumables`, labelZh: "耗材管理", labelEn: "Consumables" },
          { labelZh: "操作审计", labelEn: "Operation Audit" },
        ]}
        title={isChinese ? "耗材操作审计" : "Consumable Operation Audit"}
        description={
          isChinese
            ? "追踪采购、入库、出库、预留等操作，可按条件筛选并导出 XLSX 报表。"
            : "Track purchase, inbound, outbound, and reservation logs with filters and XLSX export."
        }
        actions={
          <DownloadLink
            href={exportHref}
            className="inline-flex h-8 items-center justify-center whitespace-nowrap rounded-md px-4 text-sm font-medium transition-colors pointer-coarse:h-10 pointer-coarse:rounded-lg bg-fill-button text-foreground hover:bg-fill-button-hover"
          >
            {isChinese ? "导出 XLSX" : "Export XLSX"}
          </DownloadLink>
        }
      />

      <section className="grid grid-cols-2 gap-3 md:grid-cols-3 lg:grid-cols-5">
        {summaryCards.map((card) => (
          <div key={card.key} className="px-4 py-3 rounded-2xl bg-block">
            <p className="text-xs text-text-2">{isChinese ? card.labelZh : card.labelEn}</p>
            <p className="mt-2 text-2xl font-semibold">{card.value.toLocaleString()}</p>
          </div>
        ))}
      </section>

      <ConsumableOperationFilters locale={locale} initialValues={filterInitialValues} />

      {loading && items.length === 0 ? (
        <div className="p-12 text-center text-sm text-muted-foreground rounded-2xl bg-block">
          {isChinese ? "加载中..." : "Loading..."}
        </div>
      ) : items.length === 0 ? (
        <div className="p-12 text-center text-sm text-muted-foreground rounded-2xl bg-block">
          {isChinese
            ? "暂无符合条件的操作记录，请调整筛选条件。"
            : "No operations match the current filters."}
        </div>
      ) : (
        <>
          <ul className="space-y-2 md:hidden">
            {items.map((entry) => (
              <li key={entry.id} className="rounded-2xl bg-block p-4">
                <div className="flex items-start justify-between gap-3">
                  <Link
                    href={`/${locale}/consumables/${entry.consumableId}`}
                    className="line-clamp-2 font-medium wrap-break-word hover:underline"
                  >
                    {entry.consumableName}
                  </Link>
                  <Badge variant={statusLabels[entry.status].variant} className="shrink-0">
                    {isChinese ? statusLabels[entry.status].zh : statusLabels[entry.status].en}
                  </Badge>
                </div>
                <p className="mt-1 text-xs text-text-3">
                  {isChinese
                    ? CONSUMABLE_OPERATION_TYPE_LABELS[entry.type].zh
                    : CONSUMABLE_OPERATION_TYPE_LABELS[entry.type].en}{" "}
                  {formatDelta(entry.quantityDelta)} · {isChinese ? "预留" : "Reserved"}{" "}
                  {formatDelta(entry.reservedDelta)}
                </p>
                {entry.description ? <p className="mt-2 text-sm wrap-break-word">{entry.description}</p> : null}
                <p className="mt-2 text-xs text-text-2">
                  {entry.actor}
                  {entry.keeper ? ` · ${entry.keeper}` : ""} · {formatDate(entry.createdAt, locale)}
                </p>
              </li>
            ))}
          </ul>
          <section className="rounded-2xl bg-block p-5 max-md:hidden">
            <div className="overflow-x-auto">
              <Table className="text-sm">
                <TableHeader>
                  <TableRow>
                    <TableHead>{isChinese ? "耗材 / 操作" : "Consumable / Operation"}</TableHead>
                    <TableHead>{isChinese ? "操作者" : "Actor"}</TableHead>
                    <TableHead>{isChinese ? "数量变化" : "Quantity Delta"}</TableHead>
                    <TableHead>{isChinese ? "状态" : "Status"}</TableHead>
                    <TableHead>{isChinese ? "时间" : "Timestamp"}</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {items.map((entry) => (
                    <TableRow key={entry.id}>
                      <TableCell className="space-y-1">
                        <div className="flex items-center gap-2">
                          <Badge variant="outline">
                            {isChinese
                              ? CONSUMABLE_OPERATION_TYPE_LABELS[entry.type].zh
                              : CONSUMABLE_OPERATION_TYPE_LABELS[entry.type].en}
                          </Badge>
                          <Link
                            href={`/${locale}/consumables/${entry.consumableId}`}
                            className="font-medium text-primary hover:underline"
                          >
                            {entry.consumableName}
                          </Link>
                        </div>
                        <p className="text-xs text-muted-foreground">
                          {entry.description || (isChinese ? "无描述" : "No description")}
                        </p>
                        <p className="text-xs text-muted-foreground">
                          ID: <span className="font-mono">{entry.id}</span>
                        </p>
                      </TableCell>
                      <TableCell>
                        <p className="font-medium">{entry.actor}</p>
                        <p className="text-xs text-muted-foreground">{entry.keeper ?? "-"}</p>
                      </TableCell>
                      <TableCell>
                        <p className="font-medium text-foreground">{formatDelta(entry.quantityDelta)}</p>
                        <p className="text-xs text-muted-foreground">
                          {isChinese ? "预留" : "Reserved"}: {formatDelta(entry.reservedDelta)}
                        </p>
                      </TableCell>
                      <TableCell>
                        <Badge variant={statusLabels[entry.status].variant}>
                          {isChinese ? statusLabels[entry.status].zh : statusLabels[entry.status].en}
                        </Badge>
                      </TableCell>
                      <TableCell className="text-xs text-muted-foreground">
                        {formatDate(entry.createdAt, locale)}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          </section>
        </>
      )}

      {meta.total > 0 && (
        <div className="flex flex-col gap-3 p-4 text-sm text-muted-foreground md:flex-row md:items-center md:justify-between rounded-2xl bg-block">
          <p className="shrink-0">
            {isChinese ? `共 ${meta.total} 条记录` : `${meta.total} records total`}
          </p>
          <ListPagination
            currentPage={meta.page}
            totalPages={totalPages}
            getHref={getPageHref}
            locale={locale}
            className="md:justify-end"
          />
        </div>
      )}
    </div>
  );
}
