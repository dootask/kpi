import { useEffect, useState } from "react";
import { useParams } from "react-router-dom";
import Link from "@/lib/compat/link";
import { useRefreshCounter } from "@/lib/compat/navigation";
import PageHeader from "@/components/layout/PageHeader";
import ConsumableInventoryEntriesTable from "@/components/consumables/ConsumableInventoryEntriesTable";
import ConsumableInventoryStatusControls from "@/components/consumables/ConsumableInventoryStatusControls";
import AdminOnly from "@/components/auth/AdminOnly";
import { getApiClient } from "@/lib/http/client";
import type { ConsumableInventoryTaskDetail } from "@/lib/types/consumable-inventory";

export default function ConsumableInventoryDetailPage() {
  const { locale = "en", id = "" } = useParams();
  const isChinese = locale === "zh";
  const refreshTick = useRefreshCounter();
  const [task, setTask] = useState<ConsumableInventoryTaskDetail | null>(null);
  const [loaded, setLoaded] = useState(false);

  useEffect(() => {
    let cancelled = false;
    async function load() {
      try {
        const client = await getApiClient();
        const res = await client.get<{ data: ConsumableInventoryTaskDetail }>(
          `/apps/asset-hub/api/consumables/inventory/${encodeURIComponent(id)}`,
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
  }, [id, refreshTick]);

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
        {isChinese ? "盘点任务不存在。" : "Inventory task not found."}
      </div>
    );
  }

  const filterTags: string[] = [];
  if (Array.isArray(task.filters?.categories) && task.filters?.categories.length) {
    filterTags.push(
      `${isChinese ? "类别" : "Categories"}: ${(task.filters?.categories as string[]).join(", ")}`,
    );
  }
  if (typeof task.filters?.keeper === "string") {
    filterTags.push(`${isChinese ? "保管人" : "Keeper"}: ${task.filters?.keeper as string}`);
  }

  return (
    <div className="space-y-6">
      <PageHeader
        locale={locale}
        items={[
          { href: `/${locale}/consumables`, labelZh: "耗材管理", labelEn: "Consumables" },
          { href: `/${locale}/consumables/inventory`, labelZh: "盘点", labelEn: "Inventory" },
          { labelZh: task.name, labelEn: task.name },
        ]}
        title={task.name}
        description={
          <>
            <span className="font-mono">{task.id}</span>
            {task.description ? (
              <>
                <span className="mx-2 text-muted-foreground/60">·</span>
                {task.description}
              </>
            ) : null}
          </>
        }
        actions={
          <AdminOnly>
            <ConsumableInventoryStatusControls
              taskId={task.id}
              status={task.status}
              locale={locale}
            />
          </AdminOnly>
        }
      />

      <section className="p-4 rounded-2xl bg-block">
        <dl className="grid gap-4 md:grid-cols-2 xl:grid-cols-4">
          <div>
            <dt className="text-xs font-medium uppercase text-muted-foreground">
              {isChinese ? "状态" : "Status"}
            </dt>
            <dd className="text-base font-semibold text-foreground">
              {task.status === "draft"
                ? isChinese
                  ? "草稿"
                  : "Draft"
                : task.status === "in-progress"
                  ? isChinese
                    ? "进行中"
                    : "In progress"
                  : isChinese
                    ? "已完成"
                    : "Completed"}
            </dd>
          </div>
          <div>
            <dt className="text-xs font-medium uppercase text-muted-foreground">
              {isChinese ? "负责人" : "Owner"}
            </dt>
            <dd className="text-base font-semibold text-foreground">{task.owner ?? "-"}</dd>
          </div>
          <div>
            <dt className="text-xs font-medium uppercase text-muted-foreground">
              {isChinese ? "创建时间" : "Created at"}
            </dt>
            <dd className="text-base font-semibold text-foreground">
              {new Date(task.createdAt).toLocaleString(locale === "zh" ? "zh-CN" : "en-US")}
            </dd>
          </div>
          <div>
            <dt className="text-xs font-medium uppercase text-muted-foreground">
              {isChinese ? "范围" : "Scope"}
            </dt>
            <dd className="text-base font-semibold text-foreground">
              {filterTags.length
                ? filterTags.join(" · ")
                : isChinese
                  ? "全部耗材"
                  : "All consumables"}
            </dd>
          </div>
        </dl>
      </section>

      <section className="space-y-4">
        <div className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
          <div>
            <h2 className="text-lg font-semibold">
              {isChinese ? "盘点记录" : "Inventory entries"}
            </h2>
            <p className="text-sm text-muted-foreground">
              {isChinese
                ? "填入实盘数据，系统会自动计算差异。"
                : "Fill actual counts to compute variances automatically."}
            </p>
          </div>
          <div className="flex gap-3 text-sm text-muted-foreground">
            <span>{isChinese ? "总条目" : "Total"} · {task.stats.totalEntries}</span>
            <span>{isChinese ? "已提交" : "Recorded"} · {task.stats.recordedEntries}</span>
            <span>{isChinese ? "存在差异" : "Variances"} · {task.stats.varianceEntries}</span>
          </div>
        </div>
        <AdminOnly
          fallback={
            <div className="p-4 text-sm text-muted-foreground rounded-xl bg-fill">
              {isChinese
                ? "只有系统管理员可以查看与填写盘点条目。"
                : "Only administrators can view and record inventory entries."}
            </div>
          }
        >
          <ConsumableInventoryEntriesTable
            key={`${task.id}-${refreshTick}`}
            taskId={task.id}
            locale={locale}
            entries={task.entries}
          />
        </AdminOnly>
        <div className="text-xs text-muted-foreground">
          {isChinese ? (
            <>
              盘点前可在{" "}
              <Link href={`/${locale}/consumables/list`} className="underline underline-offset-4">
                耗材列表
              </Link>{" "}
              中导出当前库存作为纸质清单。
            </>
          ) : (
            <>
              Need a printable sheet? Use the{" "}
              <Link href={`/${locale}/consumables/list`} className="underline underline-offset-4">
                consumables list
              </Link>{" "}
              export before executing the task.
            </>
          )}
        </div>
      </section>
    </div>
  );
}
