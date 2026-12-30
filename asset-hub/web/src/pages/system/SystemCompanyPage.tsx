import { useEffect, useState } from "react";
import { useParams } from "react-router-dom";
import CompanyManagementClient from "./CompanyManagementClient";
import { getApiClient } from "@/lib/http/client";
import type { Company } from "@/lib/types/system";

export default function SystemCompanyPage() {
  const { locale = "en" } = useParams();
  const isChinese = locale === "zh";
  const [companies, setCompanies] = useState<Company[]>([]);
  const [loaded, setLoaded] = useState(false);

  useEffect(() => {
    let cancelled = false;
    async function load() {
      try {
        const client = await getApiClient();
        const res = await client.get<{ data: Company[] }>(
          "/apps/asset-hub/api/system/companies",
          { headers: { "Cache-Control": "no-cache" } },
        );
        if (!cancelled) setCompanies(res.data.data ?? []);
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

  if (!loaded) {
    return (
      <div className="p-12 text-center text-sm text-muted-foreground rounded-2xl bg-block">
        {isChinese ? "加载中..." : "Loading..."}
      </div>
    );
  }
  return <CompanyManagementClient locale={locale} initialCompanies={companies} />;
}
