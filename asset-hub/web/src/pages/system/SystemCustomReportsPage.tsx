import { useEffect, useState } from "react";
import { useParams } from "react-router-dom";
import CustomReportsClient from "@/components/system/CustomReportsClient";
import PageHeader from "@/components/layout/PageHeader";
import { getApiClient } from "@/lib/http/client";
import type { ReportView } from "@/lib/types/report";

export default function SystemCustomReportsPage() {
  const { locale = "en" } = useParams();
  const isChinese = locale === "zh";
  const [views, setViews] = useState<ReportView[]>([]);
  const [loaded, setLoaded] = useState(false);

  useEffect(() => {
    let cancelled = false;
    async function load() {
      try {
        const client = await getApiClient();
        const res = await client.get<{ data: ReportView[] }>(
          "/apps/asset-hub/api/system/report-views",
          { headers: { "Cache-Control": "no-cache" } },
        );
        if (!cancelled) setViews(res.data.data ?? []);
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
          { href: `/${locale}/system`, labelZh: "系统管理", labelEn: "System" },
          { href: `/${locale}/system/data/reports`, labelZh: "数据报表", labelEn: "Reports" },
          { labelZh: "自定义报表", labelEn: "Custom Reports" },
        ]}
        title={isChinese ? "自定义报表" : "Custom Reports"}
        description={
          isChinese
            ? "根据资产或审批数据生成个性化报表，并随时预览导出。"
            : "Build personalized asset or approval reports and preview them on demand."
        }
      />
      {loaded ? (
        <CustomReportsClient locale={locale} initialViews={views} />
      ) : (
        <div className="p-12 text-center text-sm text-muted-foreground rounded-2xl bg-block">
          {isChinese ? "加载中..." : "Loading..."}
        </div>
      )}
    </div>
  );
}
