import { useEffect, useState } from "react";
import { useParams } from "react-router-dom";
import AssetCategoriesClient from "./AssetCategoriesClient";
import { getApiClient } from "@/lib/http/client";
import type { AssetCategory } from "@/lib/types/asset-category";

export default function AssetCategoriesPage() {
  const { locale = "en" } = useParams();
  const isChinese = locale === "zh";
  const [categories, setCategories] = useState<AssetCategory[]>([]);
  const [loaded, setLoaded] = useState(false);

  useEffect(() => {
    let cancelled = false;
    async function load() {
      try {
        const client = await getApiClient();
        const res = await client.get<{ data: AssetCategory[] }>(
          "/apps/asset-hub/api/assets/categories",
          { headers: { "Cache-Control": "no-cache" } },
        );
        if (!cancelled) setCategories(res.data.data ?? []);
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
  return <AssetCategoriesClient initialCategories={categories} locale={locale} />;
}
