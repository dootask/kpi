import { useEffect, useState } from "react";
import { useParams } from "react-router-dom";
import AssetImportExportClient from "@/components/assets/AssetImportExportClient";
import PageHeader from "@/components/layout/PageHeader";
import { getApiClient } from "@/lib/http/client";
import type { AssetCategory } from "@/lib/types/asset-category";
import type { Company } from "@/lib/types/system";

export default function AssetImportExportPage() {
  const { locale = "en" } = useParams();
  const isChinese = locale === "zh";
  const [categories, setCategories] = useState<AssetCategory[]>([]);
  const [companies, setCompanies] = useState<Company[]>([]);

  useEffect(() => {
    let cancelled = false;
    async function load() {
      try {
        const client = await getApiClient();
        const [catRes, compRes] = await Promise.all([
          client.get<{ data: AssetCategory[] }>("/apps/asset-hub/api/assets/categories"),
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
          { href: `/${locale}/assets`, labelZh: "资产管理", labelEn: "Assets" },
          { href: `/${locale}/assets/list`, labelZh: "资产列表", labelEn: "Asset List" },
          { labelZh: "导入 / 导出", labelEn: "Import / Export" },
        ]}
        title={isChinese ? "资产导入导出" : "Asset Import / Export"}
        description={
          isChinese
            ? "统一管理资产 XLSX 导入与导出，批量维护资产数据。"
            : "Manage XLSX import and export to maintain asset records in bulk."
        }
      />
      <AssetImportExportClient locale={locale} categories={categories} companies={companies} />
    </div>
  );
}
