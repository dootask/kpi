"use client";

import { useState, useTransition } from "react";
import Link from "@/lib/compat/link";
import { AlertTriangle } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import type { ConsumableAlert } from "@/lib/types/consumable-alert";
import { getApiClient } from "@/lib/http/client";

interface Props {
  locale: string;
  alerts: ConsumableAlert[];
}

export default function ConsumableAlertTable({ locale, alerts }: Props) {
  const isChinese = locale === "zh";
  const [pendingId, setPendingId] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();

  const resolveAlert = (alertId: string) => {
    setPendingId(alertId);
    startTransition(() => {
      void (async () => {
        try {
          const client = await getApiClient();
          await client.patch(
            `/apps/asset-hub/api/consumables/alerts/${alertId}`,
            { status: "resolved" },
          );
          window.location.reload();
        } catch (error) {
          alert(
            error instanceof Error
              ? error.message
              : isChinese
                ? "操作失败，请稍后再试。"
                : "Failed to resolve alert.",
          );
        } finally {
          setPendingId(null);
        }
      })();
    });
  };

  if (alerts.length === 0) {
    return (
      <div className="p-12 text-center text-sm text-muted-foreground rounded-2xl bg-block">
        {isChinese ? "暂无告警。" : "No alerts."}
      </div>
    );
  }

  const levelLabel = (level: string) =>
    level === "out-of-stock" ? (isChinese ? "缺货" : "Out of stock") : isChinese ? "低库存" : "Low stock";

  const renderResolveButton = (alertId: string) => (
    <Button
      size="sm"
      variant="outline"
      onClick={() => resolveAlert(alertId)}
      disabled={isPending && pendingId === alertId}
    >
      {isPending && pendingId === alertId
        ? isChinese
          ? "处理中..."
          : "Resolving..."
        : isChinese
          ? "标记处理"
          : "Mark resolved"}
    </Button>
  );

  return (
    <>
      {/* 手机上是卡片列表，电脑上是表格 */}
      <ul className="space-y-2 md:hidden">
        {alerts.map((alert) => (
          <li key={alert.id} className="rounded-2xl bg-block p-4">
            <div className="flex items-start justify-between gap-3">
              <Link
                href={`/${locale}/consumables/${alert.consumableId}`}
                className="line-clamp-2 font-medium wrap-break-word hover:underline"
              >
                {alert.consumableName}
              </Link>
              <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-danger-soft px-2 py-0.5 text-xs font-medium text-danger-text">
                <AlertTriangle className="size-3" />
                {levelLabel(alert.level)}
              </span>
            </div>
            <p className="mt-1 text-xs text-text-3">
              {isChinese ? "库存" : "Qty"} {alert.quantity} · {isChinese ? "预留" : "Reserved"} {alert.reservedQuantity}
              {alert.keeper ? ` · ${alert.keeper}` : ""}
            </p>
            {alert.message ? <p className="mt-2 text-sm text-text-2">{alert.message}</p> : null}
            <div className="mt-3 flex items-center justify-between gap-3">
              <span className="text-xs text-text-3">
                {new Date(alert.createdAt).toLocaleString(locale === "zh" ? "zh-CN" : "en-US")}
              </span>
              {renderResolveButton(alert.id)}
            </div>
          </li>
        ))}
      </ul>
      <div className="overflow-x-auto rounded-2xl bg-block max-md:hidden">
        <Table className="text-sm">
          <TableHeader>
            <TableRow>
              <TableHead>{isChinese ? "告警" : "Alert"}</TableHead>
              <TableHead>{isChinese ? "耗材" : "Consumable"}</TableHead>
              <TableHead>{isChinese ? "数量" : "Quantity"}</TableHead>
              <TableHead>{isChinese ? "时间" : "Timestamp"}</TableHead>
              <TableHead>{isChinese ? "操作" : "Actions"}</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {alerts.map((alert) => (
              <TableRow key={alert.id}>
                <TableCell>
                  <div className="flex items-center gap-2 text-destructive">
                    <AlertTriangle className="h-4 w-4" />
                    <span className="font-medium">{levelLabel(alert.level)}</span>
                  </div>
                  <p className="text-xs text-muted-foreground">{alert.message}</p>
                </TableCell>
                <TableCell>
                  <Link
                    href={`/${locale}/consumables/${alert.consumableId}`}
                    className="font-medium text-primary hover:underline"
                  >
                    {alert.consumableName}
                  </Link>
                  <p className="text-xs text-muted-foreground">
                    {alert.keeper ?? "-"}
                  </p>
                </TableCell>
                <TableCell>
                  <div className="text-sm">
                    {isChinese ? "库存" : "Qty"}: {alert.quantity}
                  </div>
                  <div className="text-xs text-muted-foreground">
                    {isChinese ? "预留" : "Reserved"}: {alert.reservedQuantity}
                  </div>
                </TableCell>
                <TableCell>
                  <p className="text-xs text-muted-foreground">
                    {new Date(alert.createdAt).toLocaleString(
                      locale === "zh" ? "zh-CN" : "en-US",
                    )}
                  </p>
                </TableCell>
                <TableCell>
                  {renderResolveButton(alert.id)}
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>
    </>
  );
}
