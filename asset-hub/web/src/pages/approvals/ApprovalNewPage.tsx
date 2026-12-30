import { useEffect, useState } from "react";
import { useParams } from "react-router-dom";
import PageHeader from "@/components/layout/PageHeader";
import NewPurchaseForm from "@/components/approvals/NewPurchaseForm";
import { getApiClient } from "@/lib/http/client";
import type { AssetCategory } from "@/lib/types/asset-category";
import type { Company } from "@/lib/types/system";

export default function ApprovalNewPage() {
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
          { href: `/${locale}/approvals`, labelZh: "审批中心", labelEn: "Approvals" },
          { labelZh: "发起采购", labelEn: "New Purchase" },
        ]}
        title={isChinese ? "发起采购申请" : "New Purchase Request"}
        description={
          isChinese
            ? "发起采购审批时可选择：新增资产（审批通过后自动创建待入库资产）或关联到已有资产（不新增资产）。"
            : "You can choose to create a new asset (auto-created upon approval) or link an existing asset (no new asset record)."
        }
      />
      <section className="p-5 rounded-2xl bg-block">
        {loaded ? (
          <NewPurchaseForm locale={locale} categories={categories} companies={companies} />
        ) : (
          <p className="text-sm text-muted-foreground">{isChinese ? "加载中..." : "Loading..."}</p>
        )}
      </section>
    </div>
  );
}
