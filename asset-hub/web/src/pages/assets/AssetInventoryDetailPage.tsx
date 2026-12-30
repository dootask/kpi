import { useEffect, useState } from "react";
import { useParams } from "react-router-dom";
import Link from "@/lib/compat/link";
import DownloadLink from "@/components/common/DownloadLink";
import PageHeader from "@/components/layout/PageHeader";
import { getApiClient } from "@/lib/http/client";
import type { InventoryTask } from "@/lib/types/inventory";

export default function AssetInventoryDetailPage() {
  const { locale = "en", id = "" } = useParams();
  const isChinese = locale === "zh";
  const [task, setTask] = useState<InventoryTask | null>(null);
  const [loaded, setLoaded] = useState(false);

  useEffect(() => {
    let cancelled = false;
    async function load() {
      try {
        const client = await getApiClient();
        const res = await client.get<{ data: InventoryTask }>(
          `/apps/asset-hub/api/assets/inventory-tasks/${encodeURIComponent(id)}`,
          { headers: { "Cache-Control": "no-cache" } },
        );
        if (!cancelled) setTask(res.data.data ?? null);
      } catch {
        if (!cancelled) setTask(null);
      } finally {
        if (!cancelled) setLoaded(true);
      }
    }
    if (id) void load();
    return () => {
      cancelled = true;
    };
  }, [id]);

  if (!loaded) {
    return (
      <div className="p-12 text-center text-sm text-muted-foreground rounded-2xl bg-block">
        {isChinese ? "加载中..." : "Loading..."}
      </div>
    );
  }

  if (!task) {
    return (
      <div className="p-5 text-sm rounded-2xl bg-danger-soft text-danger-text">
        {isChinese ? "未找到对应的盘点任务。" : "Inventory task not found."}
      </div>
    );
  }

  const filters = task.filters ?? {};

  return (
    <div className="space-y-6">
      <PageHeader
        locale={locale}
        items={[
          { href: `/${locale}/assets`, labelZh: "资产管理", labelEn: "Assets" },
          { href: `/${locale}/assets/inventory`, labelZh: "盘点任务", labelEn: "Inventory" },
          { labelZh: task.name, labelEn: task.name },
        ]}
        title={task.name}
        description={task.id}
      />

      <div className="grid gap-4 md:grid-cols-2">
        <div className="p-4 rounded-2xl bg-block">
          <h2 className="text-lg font-semibold">{isChinese ? "基本信息" : "Overview"}</h2>
          <dl className="mt-3 space-y-2 text-sm text-muted-foreground">
            <div>
              <dt className="font-medium text-foreground">{isChinese ? "范围" : "Scope"}</dt>
              <dd>{task.scope ?? (isChinese ? "未指定" : "Not specified")}</dd>
            </div>
            <div>
              <dt className="font-medium text-foreground">{isChinese ? "负责人" : "Owner"}</dt>
              <dd>{task.owner ?? "-"}</dd>
            </div>
            <div>
              <dt className="font-medium text-foreground">{isChinese ? "状态" : "Status"}</dt>
              <dd>{task.status}</dd>
            </div>
            <div>
              <dt className="font-medium text-foreground">{isChinese ? "描述" : "Description"}</dt>
              <dd>{task.description ?? "-"}</dd>
            </div>
          </dl>
        </div>
        <div className="p-4 rounded-2xl bg-block">
          <h2 className="text-lg font-semibold">{isChinese ? "过滤条件" : "Filters"}</h2>
          <dl className="mt-3 space-y-2 text-sm text-muted-foreground">
            <div>
              <dt className="font-medium text-foreground">{isChinese ? "状态" : "Status"}</dt>
              <dd>
                {Array.isArray(filters.status) && filters.status.length
                  ? (filters.status as string[]).join(", ")
                  : isChinese
                    ? "全部"
                    : "All"}
              </dd>
            </div>
            <div>
              <dt className="font-medium text-foreground">{isChinese ? "类别" : "Category"}</dt>
              <dd>
                {typeof filters.category === "string" && filters.category.trim()
                  ? filters.category
                  : "-"}
              </dd>
            </div>
            <div>
              <dt className="font-medium text-foreground">{isChinese ? "关键词" : "Keyword"}</dt>
              <dd>
                {typeof filters.search === "string" && filters.search.trim()
                  ? filters.search
                  : "-"}
              </dd>
            </div>
          </dl>
          <div className="mt-4">
            <DownloadLink
              href={`/apps/asset-hub/api/assets/inventory-tasks/${task.id}/export`}
              className="inline-flex h-8 items-center justify-center whitespace-nowrap rounded-md px-4 text-sm font-medium transition-colors pointer-coarse:h-10 pointer-coarse:rounded-lg bg-fill-button text-foreground hover:bg-fill-button-hover"
            >
              {isChinese ? "导出资产清单" : "Export Assets"}
            </DownloadLink>
          </div>
        </div>
      </div>

      <Link
        href={`/${locale}/assets/inventory`}
        className="inline-flex text-sm text-muted-foreground hover:text-foreground"
      >
        {isChinese ? "返回任务列表" : "Back to task list"}
      </Link>
    </div>
  );
}
