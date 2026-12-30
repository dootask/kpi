import { useEffect, useState } from "react";
import { useParams } from "react-router-dom";
import NewConsumableForm from "@/components/consumables/NewConsumableForm";
import PageHeader from "@/components/layout/PageHeader";
import { getApiClient } from "@/lib/http/client";
import type { ConsumableCategory } from "@/lib/types/consumable";
import type { Company } from "@/lib/types/system";

export default function ConsumableCreatePage() {
  const { locale = "en" } = useParams();
  const isChinese = locale === "zh";
  const [categories, setCategories] = useState<ConsumableCategory[]>([]);
  const [companies, setCompanies] = useState<Company[]>([]);
  const [loaded, setLoaded] = useState(false);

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
          { href: `/${locale}/consumables`, labelZh: "耗材管理", labelEn: "Consumables" },
          { href: `/${locale}/consumables/list`, labelZh: "耗材列表", labelEn: "Consumable List" },
          { labelZh: "新增耗材", labelEn: "Create Consumable" },
        ]}
        title={isChinese ? "新增耗材" : "Create Consumable"}
        description={
          isChinese
            ? "填写耗材基础信息，提交后将自动跳转到详情页。"
            : "Fill in consumable details. After submission you'll be redirected to its detail page."
        }
      />
      <section className="p-5 rounded-2xl bg-block">
        {loaded ? (
          <NewConsumableForm locale={locale} categories={categories} companies={companies} />
        ) : (
          <p className="text-sm text-muted-foreground">{isChinese ? "加载中..." : "Loading..."}</p>
        )}
      </section>
    </div>
  );
}
