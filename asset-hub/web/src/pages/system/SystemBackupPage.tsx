import { useEffect, useState } from "react";
import { useParams } from "react-router-dom";
import PageHeader from "@/components/layout/PageHeader";
import BackupManager from "@/components/system/BackupManager";
import { getApiClient } from "@/lib/http/client";
import type { BackupRecord } from "@/lib/types/backup";

export default function SystemBackupPage() {
  const { locale = "en" } = useParams();
  const isChinese = locale === "zh";
  const [backups, setBackups] = useState<BackupRecord[]>([]);
  const [dbPath, setDbPath] = useState("/app/data/asset-hub.db");
  const [loaded, setLoaded] = useState(false);

  useEffect(() => {
    let cancelled = false;
    async function load() {
      try {
        const client = await getApiClient();
        const res = await client.get<{ data: BackupRecord[]; dbPath?: string }>(
          "/apps/asset-hub/api/system/backups",
          { headers: { "Cache-Control": "no-cache" } },
        );
        if (!cancelled) {
          setBackups(res.data.data ?? []);
          if (res.data.dbPath) setDbPath(res.data.dbPath);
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
          { labelZh: "备份与还原", labelEn: "Backup & Restore" },
        ]}
        title={isChinese ? "数据库备份与还原" : "Database Backup & Restore"}
        description={
          isChinese
            ? "创建数据库备份、下载存档，或从历史备份还原。仅系统管理员可用。"
            : "Create, download, and restore database snapshots. Admin-only."
        }
      />
      {loaded ? (
        <BackupManager locale={locale} dbPath={dbPath} initialBackups={backups} />
      ) : (
        <div className="p-12 text-center text-sm text-muted-foreground rounded-2xl bg-block">
          {isChinese ? "加载中..." : "Loading..."}
        </div>
      )}
    </div>
  );
}
