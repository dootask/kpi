import { useEffect, useState } from "react";
import { useParams } from "react-router-dom";
import AssetInventoryPageClient from "@/components/assets/AssetInventoryPageClient";
import { usePermissions } from "@/components/providers/PermissionProvider";
import { useRefreshCounter } from "@/lib/compat/navigation";
import { getApiClient } from "@/lib/http/client";
import type { InventoryTask } from "@/lib/types/inventory";

export default function AssetInventoryPage() {
  const { locale = "en" } = useParams();
  const isChinese = locale === "zh";
  const { isAdmin, userReady } = usePermissions();
  const refreshTick = useRefreshCounter();
  const [tasks, setTasks] = useState<InventoryTask[]>([]);
  const [loaded, setLoaded] = useState(false);

  useEffect(() => {
    if (!userReady || !isAdmin) return;
    let cancelled = false;
    async function load() {
      try {
        const client = await getApiClient();
        const res = await client.get<{ data: InventoryTask[] }>(
          "/apps/asset-hub/api/assets/inventory-tasks",
          { headers: { "Cache-Control": "no-cache" } },
        );
        if (!cancelled) setTasks(res.data.data ?? []);
      } catch {
        if (!cancelled) setTasks([]);
      } finally {
        if (!cancelled) setLoaded(true);
      }
    }
    void load();
    return () => {
      cancelled = true;
    };
  }, [refreshTick, userReady, isAdmin]);

  if (!userReady) {
    return (
      <div className="p-12 text-center text-sm text-muted-foreground rounded-2xl bg-block">
        {isChinese ? "加载中..." : "Loading..."}
      </div>
    );
  }
  if (!isAdmin) {
    return (
      <div className="p-12 text-center text-sm text-muted-foreground rounded-2xl bg-block">
        {isChinese ? "仅系统管理员可访问资产盘点任务。" : "Admins only."}
      </div>
    );
  }
  if (!loaded) {
    return (
      <div className="p-12 text-center text-sm text-muted-foreground rounded-2xl bg-block">
        {isChinese ? "加载中..." : "Loading..."}
      </div>
    );
  }
  return <AssetInventoryPageClient locale={locale} tasks={tasks} />;
}
