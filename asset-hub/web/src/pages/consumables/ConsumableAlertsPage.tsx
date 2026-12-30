import { useEffect, useState } from "react";
import { useParams } from "react-router-dom";
import PageHeader from "@/components/layout/PageHeader";
import ConsumableAlertTable from "@/components/consumables/ConsumableAlertTable";
import { useRefreshCounter } from "@/lib/compat/navigation";
import { getApiClient } from "@/lib/http/client";
import type { ConsumableAlert } from "@/lib/types/consumable-alert";
import type { ConsumableCategory } from "@/lib/types/consumable";

export default function ConsumableAlertsPage() {
  const { locale = "en" } = useParams();
  const isChinese = locale === "zh";
  const refreshTick = useRefreshCounter();
  const [alerts, setAlerts] = useState<ConsumableAlert[]>([]);
  const [categories, setCategories] = useState<ConsumableCategory[]>([]);
  const [loaded, setLoaded] = useState(false);

  useEffect(() => {
    let cancelled = false;
    async function load() {
      try {
        const client = await getApiClient();
        const [alertRes, catRes] = await Promise.all([
          client.get<{ data: ConsumableAlert[] }>("/apps/asset-hub/api/consumables/alerts", {
            params: { status: "open" },
            headers: { "Cache-Control": "no-cache" },
          }),
          client.get<{ data: ConsumableCategory[] }>("/apps/asset-hub/api/consumables/categories"),
        ]);
        if (!cancelled) {
          setAlerts(alertRes.data.data ?? []);
          setCategories(catRes.data.data ?? []);
        }
      } catch {
        // ignore
      } finally {
        if (!cancelled) setLoaded(true);
      }
    }
    void load();
    return () => {
      cancelled = true;
    };
  }, [refreshTick]);

  return (
    <div className="space-y-6">
      <PageHeader
        locale={locale}
        items={[
          { href: `/${locale}/consumables`, labelZh: "耗材管理", labelEn: "Consumables" },
          { labelZh: "告警", labelEn: "Alerts" },
        ]}
        title={isChinese ? "耗材告警" : "Consumable Alerts"}
        description={
          isChinese
            ? "查看低库存、缺货提醒，并同步处理进度。"
            : "Track low-stock and out-of-stock notifications."
        }
        actions={
          <div className="px-4 py-2 text-xs text-muted-foreground rounded-2xl bg-block">
            {isChinese
              ? `已配置 ${categories.length} 个耗材类别`
              : `${categories.length} consumable categories configured`}
          </div>
        }
      />
      {loaded ? (
        <ConsumableAlertTable locale={locale} alerts={alerts} />
      ) : (
        <div className="p-12 text-center text-sm text-muted-foreground rounded-2xl bg-block">
          {isChinese ? "加载中..." : "Loading..."}
        </div>
      )}
    </div>
  );
}
