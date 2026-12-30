import { useEffect, useState } from "react";
import { useParams } from "react-router-dom";
import PageHeader from "@/components/layout/PageHeader";
import OperationTemplateList from "@/components/system/OperationTemplateList";
import { getApiClient } from "@/lib/http/client";
import type { OperationTemplate } from "@/lib/types/operation-template";
import type { ActionConfig } from "@/lib/types/action-config";
import type { OperationStats } from "@/lib/types/operation";

export default function SystemOperationPage() {
  const { locale = "en" } = useParams();
  const isChinese = locale === "zh";
  const [templates, setTemplates] = useState<OperationTemplate[]>([]);
  const [actionConfigs, setActionConfigs] = useState<ActionConfig[]>([]);
  const [stats, setStats] = useState<OperationStats[]>([]);
  const [loaded, setLoaded] = useState(false);

  useEffect(() => {
    let cancelled = false;
    async function load() {
      try {
        const client = await getApiClient();
        const [tplRes, cfgRes] = await Promise.all([
          client.get<{ data: OperationTemplate[]; stats?: OperationStats[] }>(
            "/apps/asset-hub/api/config/operations",
            { params: { includeStats: "1" }, headers: { "Cache-Control": "no-cache" } },
          ),
          client.get<{ data: ActionConfig[] }>("/apps/asset-hub/api/config/approvals"),
        ]);
        if (!cancelled) {
          setTemplates(tplRes.data.data ?? []);
          setStats(tplRes.data.stats ?? []);
          setActionConfigs(cfgRes.data.data ?? []);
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
          { href: `/${locale}/system`, labelZh: "系统管理", labelEn: "System" },
          { labelZh: "操作管理", labelEn: "Operation Management" },
        ]}
        title={isChinese ? "操作配置" : "Operation Templates"}
        description={
          isChinese
            ? "为采购、入库、领用等流程定义字段、附件要求和说明，以便前端表单与审批引用。"
            : "Define fields, attachment requirements, and descriptions for purchase, inbound, receive, and other operations."
        }
      />
      {loaded ? (
        <OperationTemplateList
          templates={templates}
          locale={locale}
          actionConfigs={actionConfigs}
          stats={stats}
        />
      ) : (
        <div className="p-12 text-center text-sm text-muted-foreground rounded-2xl bg-block">
          {isChinese ? "加载中..." : "Loading..."}
        </div>
      )}
    </div>
  );
}
