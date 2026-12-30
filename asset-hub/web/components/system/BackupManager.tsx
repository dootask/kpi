"use client";

import { useMemo, useState, useTransition } from "react";
import { confirmDialog } from "@/lib/dootask";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { useAppFeedback } from "@/components/providers/feedback-provider";
import { getApiClient } from "@/lib/http/client";
import { extractApiErrorMessage } from "@/lib/utils/api-error";
import type { BackupRecord } from "@/lib/types/backup";
import { downloadWithDooTask } from "@/lib/utils/download";

interface Props {
  locale: string;
  dbPath: string;
  initialBackups: BackupRecord[];
}

function formatSize(bytes: number) {
  if (bytes < 1024) return `${bytes} B`;
  const units = ["KB", "MB", "GB", "TB"];
  let size = bytes / 1024;
  let unitIndex = 0;
  while (size >= 1024 && unitIndex < units.length - 1) {
    size /= 1024;
    unitIndex += 1;
  }
  return `${size.toFixed(1)} ${units[unitIndex]}`;
}

function formatDate(value: string, locale: string) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return date.toLocaleString(locale === "zh" ? "zh-CN" : "en-US", {
    year: "numeric",
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

export default function BackupManager({ locale, initialBackups }: Props) {
  const isChinese = locale === "zh";
  const feedback = useAppFeedback();
  const [backups, setBackups] = useState<BackupRecord[]>(initialBackups);
  const [note, setNote] = useState("");
  const [pending, startTransition] = useTransition();

  const sortedBackups = useMemo(
    () =>
      backups.slice().sort(
        (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime(),
      ),
    [backups],
  );

  const refresh = async () => {
    const client = await getApiClient();
    const { data } = await client.get<{ data: BackupRecord[] }>(
      "/apps/asset-hub/api/system/backups",
    );
    setBackups(data.data);
  };

  const handleCreate = () => {
    startTransition(async () => {
      try {
        const client = await getApiClient();
        const { data } = await client.post<{ data: BackupRecord }>(
          "/apps/asset-hub/api/system/backups",
          { note: note.trim() || undefined },
        );
        setBackups((prev) => [data.data, ...prev]);
        setNote("");
        feedback.success(isChinese ? "备份已创建。" : "Backup created.");
      } catch (error) {
        const message = extractApiErrorMessage(
          error,
          isChinese ? "备份失败，请稍后重试。" : "Failed to create backup.",
        );
        feedback.error(message, { blocking: true });
      }
    });
  };

  const handleRestore = (backup: BackupRecord) => {
    startTransition(async () => {
      try {
        const client = await getApiClient();
        await client.post(
          `/apps/asset-hub/api/system/backups/${encodeURIComponent(backup.id)}/restore`,
        );
        feedback.error(
          isChinese ? "还原完成，请刷新页面查看最新数据。" : "Restore completed. Refresh to see latest data.",
          {
            blocking: true,
            variant: "info",
            acknowledgeLabel: isChinese ? "好的" : "Got it",
          },
        );
      } catch (error) {
        const message = extractApiErrorMessage(
          error,
          isChinese ? "还原失败，请稍后重试。" : "Restore failed. Please try again.",
        );
        feedback.error(message, { blocking: true });
      }
    });
  };

  const handleDelete = (backup: BackupRecord) => {
    startTransition(async () => {
      try {
        const client = await getApiClient();
        await client.delete(
          `/apps/asset-hub/api/system/backups/${encodeURIComponent(backup.id)}`,
        );
        setBackups((prev) => prev.filter((item) => item.id !== backup.id));
        feedback.success(isChinese ? "已删除备份。" : "Backup deleted.");
      } catch (error) {
        const message = extractApiErrorMessage(
          error,
          isChinese ? "删除失败，请稍后重试。" : "Failed to delete backup.",
        );
        feedback.error(message);
      }
    });
  };

  const handleDownload = (backup: BackupRecord) => {
    const url = `/apps/asset-hub/api/system/backups/${encodeURIComponent(backup.id)}/download`;
    downloadWithDooTask(url);
  };

  const hasBackups = sortedBackups.length > 0;

  const renderActions = (backup: BackupRecord) => (
    <div className="flex items-center justify-end gap-2">
      <Button
        variant="outline"
        size="sm"
        onClick={() => handleDownload(backup)}
        disabled={pending}
      >
        {isChinese ? "下载" : "Download"}
      </Button>
      <Button
        variant="secondary"
        size="sm"
        disabled={pending}
        onClick={async () => {
          const ok = await confirmDialog({
            title: isChinese ? "确认还原备份" : "Restore backup?",
            content: isChinese
              ? `确定要从备份「${backup.filename}」还原吗？当前数据将被覆盖，请在业务低峰执行。`
              : `Restore from backup "${backup.filename}"? This will overwrite current data. Proceed during maintenance window.`,
            okText: isChinese ? "确认还原" : "Restore",
            cancelText: isChinese ? "取消" : "Cancel",
            okType: "warning",
          });
          if (ok) handleRestore(backup);
        }}
      >
        {isChinese ? "还原" : "Restore"}
      </Button>
      <Button
        variant="ghost"
        size="sm"
        className="text-danger-text hover:text-danger-text"
        disabled={pending}
        onClick={async () => {
          const ok = await confirmDialog({
            title: isChinese ? "确认删除备份" : "Delete backup?",
            content: isChinese
              ? `确定要删除备份「${backup.filename}」吗？操作不可撤销。`
              : `Delete backup "${backup.filename}"? This cannot be undone.`,
            okText: isChinese ? "确认删除" : "Delete",
            cancelText: isChinese ? "取消" : "Cancel",
            okType: "danger",
          });
          if (ok) handleDelete(backup);
        }}
      >
        {isChinese ? "删除" : "Delete"}
      </Button>
    </div>
  );

  return (
    <div className="space-y-6">
      <div className="space-y-3 rounded-2xl bg-warning-soft p-4 text-sm text-warning-text">
        <p className="font-semibold">
          {isChinese ? "高风险操作提示" : "High-risk operation notice"}
        </p>
        <ul className="list-disc space-y-1 pl-5">
          <li>
            {isChinese
              ? "还原会覆盖当前数据库，请在维护窗口执行并提前通知使用者。"
              : "Restore overwrites the current database; run during maintenance windows and notify users."}
          </li>
          <li>
            {isChinese
              ? "下载的备份文件包含所有数据，请妥善存储。"
              : "Downloaded backups contain all data; store them securely."}
          </li>
        </ul>
      </div>

      <div className="space-y-3 p-4 rounded-2xl bg-block">
        <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
          <div className="flex flex-1 flex-col gap-2 lg:flex-row lg:items-center">
            <Input
              className="lg:max-w-md"
              placeholder={
                isChinese ? "可选备注，例如“导入前备份”" : "Optional note, e.g. \"pre-import backup\""
              }
              value={note}
              onChange={(event) => setNote(event.target.value)}
              disabled={pending}
            />
          </div>
          <div className="flex items-center gap-2">
            <Button variant="outline" onClick={refresh} disabled={pending}>
              {isChinese ? "刷新" : "Refresh"}
            </Button>
            <Button onClick={handleCreate} disabled={pending}>
              {pending
                ? isChinese
                  ? "执行中..."
                  : "Working..."
                : isChinese
                  ? "立即备份"
                  : "Create backup"}
            </Button>
          </div>
        </div>
      </div>

      <section>
        <h2 className="text-base font-semibold">{isChinese ? "备份列表" : "Backup list"}</h2>
        <p className="mt-1 text-sm text-text-2">
          {isChinese
            ? "包含手动创建和自动生成的备份（如还原前的安全副本）。"
            : "Includes manual backups and auto safety snapshots created before restores."}
        </p>

        {hasBackups ? (
          <>
            {/* 手机上是卡片列表，电脑上是表格 */}
            <ul className="mt-3 space-y-2 md:hidden">
              {sortedBackups.map((backup) => (
                <li key={backup.id} className="rounded-2xl bg-block p-4">
                  <p className="font-mono text-xs break-all">{backup.filename}</p>
                  <p className="mt-1 text-xs text-text-3">
                    {formatDate(backup.createdAt, locale)} · {formatSize(backup.size)}
                  </p>
                  {backup.note ? <p className="mt-2 text-sm text-text-2">{backup.note}</p> : null}
                  <div className="mt-3">{renderActions(backup)}</div>
                </li>
              ))}
            </ul>
            <div className="mt-3 overflow-hidden rounded-2xl bg-block max-md:hidden">
              <Table className="text-sm">
                <TableHeader className="bg-muted/30">
                  <TableRow className="text-xs uppercase tracking-wide text-muted-foreground">
                    <TableHead className="px-4 py-3">
                      {isChinese ? "文件名" : "Filename"}
                    </TableHead>
                    <TableHead className="px-4 py-3">
                      {isChinese ? "创建时间" : "Created"}
                    </TableHead>
                    <TableHead className="px-4 py-3">
                      {isChinese ? "大小" : "Size"}
                    </TableHead>
                    <TableHead className="px-4 py-3">
                      {isChinese ? "备注" : "Note"}
                    </TableHead>
                    <TableHead className="px-4 py-3 text-right">
                      {isChinese ? "操作" : "Actions"}
                    </TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {sortedBackups.map((backup) => (
                    <TableRow key={backup.id}>
                      <TableCell className="px-4 py-3">
                        <div className="font-mono text-xs md:text-sm">
                          {backup.filename}
                        </div>
                      </TableCell>
                      <TableCell className="px-4 py-3 text-muted-foreground">
                        {formatDate(backup.createdAt, locale)}
                      </TableCell>
                      <TableCell className="px-4 py-3 text-muted-foreground">
                        {formatSize(backup.size)}
                      </TableCell>
                      <TableCell className="px-4 py-3 max-w-[280px] truncate text-muted-foreground">
                        {backup.note ?? "—"}
                      </TableCell>
                      <TableCell className="px-4 py-3 text-right">
                        {renderActions(backup)}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          </>
        ) : (
          <div className="mt-3 p-12 text-center text-sm text-muted-foreground rounded-2xl bg-block">
            {isChinese ? "暂无备份" : "No backups yet"}
          </div>
        )}
      </section>
    </div>
  );
}
