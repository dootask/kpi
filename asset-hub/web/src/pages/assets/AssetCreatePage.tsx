import { useEffect, useState } from "react";
import { useParams } from "react-router-dom";
import NewAssetForm from "@/components/assets/NewAssetForm";
import PageHeader from "@/components/layout/PageHeader";
import { getApiClient } from "@/lib/http/client";
import type { AssetCategory } from "@/lib/types/asset-category";
import type { Company } from "@/lib/types/system";

export default function AssetCreatePage() {
  const { locale = "en" } = useParams();
  const isChinese = locale === "zh";
  const [categories, setCategories] = useState<AssetCategory[]>([]);
  const [companies, setCompanies] = useState<Company[]>([]);
  const [loaded, setLoaded] = useState(false);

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
      } finally {
        if (!cancelled) setLoaded(true);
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
          { labelZh: "新增资产", labelEn: "Create Asset" },
        ]}
        title={isChinese ? "新增资产" : "Create Asset"}
        description={
          isChinese
            ? "填写资产基础信息，提交后将自动跳转到详情页。"
            : "Fill in the asset details. After submission you'll be redirected to the asset detail page."
        }
      />

      <section className="p-5 rounded-2xl bg-block">
        {loaded ? (
          <NewAssetForm locale={locale} categories={categories} companies={companies} />
        ) : (
          <p className="text-sm text-muted-foreground">{isChinese ? "加载中..." : "Loading..."}</p>
        )}
      </section>
    </div>
  );
}
