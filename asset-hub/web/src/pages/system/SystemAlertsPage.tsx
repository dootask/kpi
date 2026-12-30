import { useEffect, useState } from "react";
import { useParams } from "react-router-dom";
import PageHeader from "@/components/layout/PageHeader";
import AlertSettingsForm from "@/components/system/AlertSettingsForm";
import { getApiClient } from "@/lib/http/client";
import type { AlertSettings } from "@/lib/types/system";

export default function SystemAlertsPage() {
  const { locale = "en" } = useParams();
  const isChinese = locale === "zh";
  const [settings, setSettings] = useState<AlertSettings | null>(null);

  useEffect(() => {
    let cancelled = false;
    async function load() {
      try {
        const client = await getApiClient();
        const res = await client.get<{ data: AlertSettings }>(
          "/apps/asset-hub/api/system/settings/alerts",
          { headers: { "Cache-Control": "no-cache" } },
        );
        if (!cancelled) setSettings(res.data.data);
      } catch {
        if (!cancelled) setSettings({ alertsEnabled: true, pushEnabled: true });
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
          { labelZh: "告警配置", labelEn: "Alert Settings" },
        ]}
        title={isChinese ? "告警配置" : "Alert Settings"}
        description={
          isChinese
            ? "控制是否启用低库存告警以及是否推送到待办。"
            : "Control whether low stock alerts are enabled and whether they push into todos."
        }
      />
      {settings ? (
        <AlertSettingsForm locale={locale} initialSettings={settings} />
      ) : (
        <div className="p-12 text-center text-sm text-muted-foreground rounded-2xl bg-block">
          {isChinese ? "加载中..." : "Loading..."}
        </div>
      )}
    </div>
  );
}
