import { useEffect, useState } from "react";
import { useParams } from "react-router-dom";
import PageHeader from "@/components/layout/PageHeader";
import ReportsClient from "./ReportsClient";
import { getApiClient } from "@/lib/http/client";
import type { AssetCategory } from "@/lib/types/asset-category";
import type { ConsumableCategory } from "@/lib/types/consumable";

export default function SystemReportsPage() {
  const { locale = "en" } = useParams();
  const isChinese = locale === "zh";
  const [assetCategories, setAssetCategories] = useState<AssetCategory[]>([]);
  const [consumableCategories, setConsumableCategories] = useState<ConsumableCategory[]>([]);

  useEffect(() => {
    let cancelled = false;
    async function load() {
      try {
        const client = await getApiClient();
        const [aRes, cRes] = await Promise.all([
          client.get<{ data: AssetCategory[] }>("/apps/asset-hub/api/assets/categories"),
          client.get<{ data: ConsumableCategory[] }>("/apps/asset-hub/api/consumables/categories"),
        ]);
        if (!cancelled) {
          setAssetCategories(aRes.data.data ?? []);
          setConsumableCategories(cRes.data.data ?? []);
        }
      } catch {
        // ignore
      }
    }
    void load();
    return () => {
      cancelled = true;
    };
  }, []);

  return (
    <div className="space-y-6">
      <PageHeader
        locale={locale}
        items={[
          { href: `/${locale}/system`, labelZh: "系统管理", labelEn: "System" },
          { labelZh: "数据报表", labelEn: "Data Reports" },
        ]}
        title={isChinese ? "数据与报表" : "Data & Reports"}
        description={
          isChinese
            ? "查看资产业务的聚合指标，并下载 XLSX 报表。"
            : "Review aggregated metrics for asset operations and download XLSX reports."
        }
      />
      <ReportsClient
        locale={locale}
        assetCategories={assetCategories}
        consumableCategories={consumableCategories}
      />
    </div>
  );
}
