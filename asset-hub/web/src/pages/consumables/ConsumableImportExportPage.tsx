import { useEffect, useState } from "react";
import { useParams } from "react-router-dom";
import ConsumableImportExportClient from "@/components/consumables/ConsumableImportExportClient";
import PageHeader from "@/components/layout/PageHeader";
import { getApiClient } from "@/lib/http/client";
import type { ConsumableCategory } from "@/lib/types/consumable";
import type { Company } from "@/lib/types/system";

export default function ConsumableImportExportPage() {
  const { locale = "en" } = useParams();
  const isChinese = locale === "zh";
  const [categories, setCategories] = useState<ConsumableCategory[]>([]);
  const [companies, setCompanies] = useState<Company[]>([]);

  useEffect(() => {
    let cancelled = false;
    async function load() {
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
          { href: `/${locale}/consumables`, labelZh: "耗材管理", labelEn: "Consumables" },
          { href: `/${locale}/consumables/list`, labelZh: "耗材列表", labelEn: "Consumable List" },
          { labelZh: "导入 / 导出", labelEn: "Import / Export" },
        ]}
        title={isChinese ? "耗材导入导出" : "Consumable Import / Export"}
        description={
          isChinese
            ? "批量下载或导入耗材库存数据。"
            : "Download or import consumable inventory data in bulk."
        }
      />
      <ConsumableImportExportClient locale={locale} categories={categories} companies={companies} />
    </div>
  );
}
