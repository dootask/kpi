"use client";

import { useMemo, useState } from "react";
import { useRouter } from "@/lib/compat/navigation";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import type { ConsumableInventoryEntry } from "@/lib/types/consumable-inventory";
import { getApiClient } from "@/lib/http/client";

interface Props {
  taskId: string;
  locale: string;
  entries: ConsumableInventoryEntry[];
}

type DraftState = Record<
  string,
  {
    actualQuantity: string;
    actualReserved: string;
    note: string;
  }
>;

export default function ConsumableInventoryEntriesTable({
  taskId,
  locale,
  entries,
}: Props) {
  const isChinese = locale === "zh";
  const router = useRouter();
  const [savingId, setSavingId] = useState<string | null>(null);
  const [drafts, setDrafts] = useState<DraftState>(() =>
    entries.reduce<DraftState>((acc, entry) => {
      acc[entry.id] = {
        actualQuantity:
          entry.actualQuantity !== undefined && entry.actualQuantity !== null
            ? entry.actualQuantity.toString()
            : "",
        actualReserved:
          entry.actualReserved !== undefined && entry.actualReserved !== null
            ? entry.actualReserved.toString()
            : "",
        note: entry.note ?? "",
      };
      return acc;
    }, {}),
  );

  const varianceSummary = useMemo(() => {
    return entries.reduce(
      (acc, entry) => {
        acc.quantity += entry.varianceQuantity ?? 0;
        acc.reserved += entry.varianceReserved ?? 0;
        return acc;
      },
      { quantity: 0, reserved: 0 },
    );
  }, [entries]);

  const handleChange = (
    entryId: string,
    field: "actualQuantity" | "actualReserved" | "note",
    value: string,
  ) => {
    setDrafts((prev) => ({
      ...prev,
      [entryId]: {
        ...(prev[entryId] ?? { actualQuantity: "", actualReserved: "", note: "" }),
        [field]: value,
      },
    }));
  };

  const handleSave = async (entryId: string) => {
    const current = drafts[entryId] ?? {
      actualQuantity: "",
      actualReserved: "",
      note: "",
    };
    const body = {
      entries: [
        {
          id: entryId,
          actualQuantity: current.actualQuantity.trim()
            ? Number(current.actualQuantity)
            : null,
          actualReserved: current.actualReserved.trim()
            ? Number(current.actualReserved)
            : null,
          note: current.note.trim() || undefined,
        },
      ],
    };
    setSavingId(entryId);
    try {
      const client = await getApiClient();
      await client.put(
        `/apps/asset-hub/api/consumables/inventory/${taskId}`,
        body,
      );
      router.refresh();
    } catch (error) {
      console.error(error);
      // TODO: Toast system; fallback alert
      alert(
        error instanceof Error
          ? error.message
          : isChinese
            ? "保存失败，请稍后再试。"
            : "Failed to save entry.",
      );
    } finally {
      setSavingId(null);
    }
  };

  if (entries.length === 0) {
    return (
      <div className="p-12 text-center text-sm text-muted-foreground rounded-2xl bg-block">
        {isChinese
          ? "此次盘点暂无耗材条目。"
          : "No consumables were included in this task."}
      </div>
    );
  }

  const rowState = (entry: ConsumableInventoryEntry) => {
    const draft = drafts[entry.id] ?? { actualQuantity: "", actualReserved: "", note: "" };
    const varianceQuantity =
      draft.actualQuantity.trim().length > 0
        ? Number(draft.actualQuantity) - entry.expectedQuantity
        : entry.varianceQuantity ?? 0;
    const varianceReserved =
      draft.actualReserved.trim().length > 0
        ? Number(draft.actualReserved) - entry.expectedReserved
        : entry.varianceReserved ?? 0;
    return { draft, varianceQuantity, varianceReserved };
  };

  const signed = (value: number) => `${value > 0 ? "+" : ""}${value}`;

  const renderSaveButton = (entryId: string) => (
    <Button size="sm" onClick={() => handleSave(entryId)} disabled={savingId === entryId}>
      {savingId === entryId ? (isChinese ? "保存中..." : "Saving...") : isChinese ? "保存" : "Save"}
    </Button>
  );

  return (
    <div className="space-y-3">
      <div className="px-4 py-2 text-xs text-muted-foreground rounded-2xl bg-block">
        {isChinese
          ? `数量差异：${varianceSummary.quantity}，预留差异：${varianceSummary.reserved}`
          : `Quantity variance: ${varianceSummary.quantity}, reserved variance: ${varianceSummary.reserved}`}
      </div>
      {/* 手机上每个耗材一张卡片，电脑上是表格 */}
      <ul className="space-y-2 md:hidden">
        {entries.map((entry) => {
          const { draft, varianceQuantity, varianceReserved } = rowState(entry);
          return (
            <li key={entry.id} className="space-y-3 rounded-2xl bg-block p-4">
              <div>
                <p className="font-medium">{entry.consumableName}</p>
                <p className="mt-1 text-xs text-text-3">
                  {entry.category ?? "-"} · {isChinese ? "期望库存" : "Expected"} {entry.expectedQuantity} ·{" "}
                  {isChinese ? "期望预留" : "Reserved"} {entry.expectedReserved}
                </p>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <label className="flex flex-col gap-1.5 text-sm">
                  <span className="font-medium text-muted-foreground">{isChinese ? "实盘库存" : "Actual qty"}</span>
                  <Input
                    type="number"
                    inputMode="numeric"
                    value={draft.actualQuantity}
                    onChange={(event) => handleChange(entry.id, "actualQuantity", event.target.value)}
                    placeholder="-"
                  />
                </label>
                <label className="flex flex-col gap-1.5 text-sm">
                  <span className="font-medium text-muted-foreground">
                    {isChinese ? "实盘预留" : "Actual reserved"}
                  </span>
                  <Input
                    type="number"
                    inputMode="numeric"
                    value={draft.actualReserved}
                    onChange={(event) => handleChange(entry.id, "actualReserved", event.target.value)}
                    placeholder="-"
                  />
                </label>
              </div>
              <Textarea
                rows={2}
                value={draft.note}
                onChange={(event) => handleChange(entry.id, "note", event.target.value)}
                placeholder={isChinese ? "备注" : "Note"}
                className="min-h-9"
              />
              <div className="flex items-center justify-between gap-3">
                <span className="text-xs text-text-2">
                  {isChinese ? "差异" : "Variance"} {signed(varianceQuantity)} · {isChinese ? "预留" : "Reserved"}{" "}
                  {signed(varianceReserved)}
                </span>
                {renderSaveButton(entry.id)}
              </div>
            </li>
          );
        })}
      </ul>
      <div className="overflow-x-auto rounded-2xl bg-block max-md:hidden">
        <Table className="min-w-[800px] text-sm">
          <TableHeader>
            <TableRow>
              <TableHead>{isChinese ? "耗材" : "Consumable"}</TableHead>
              <TableHead>{isChinese ? "期望库存" : "Expected qty"}</TableHead>
              <TableHead>{isChinese ? "期望预留" : "Expected reserved"}</TableHead>
              <TableHead>{isChinese ? "实盘库存" : "Actual qty"}</TableHead>
              <TableHead>{isChinese ? "实盘预留" : "Actual reserved"}</TableHead>
              <TableHead>{isChinese ? "差异" : "Variance"}</TableHead>
              <TableHead className="w-48">{isChinese ? "备注" : "Note"}</TableHead>
              <TableHead>{isChinese ? "操作" : "Action"}</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {entries.map((entry) => {
              const { draft, varianceQuantity, varianceReserved } = rowState(entry);

              return (
                <TableRow key={entry.id}>
                  <TableCell>
                    <div className="font-medium text-foreground">
                      {entry.consumableName}
                    </div>
                    <div className="text-xs text-muted-foreground">
                      {entry.category ?? "-"}
                    </div>
                  </TableCell>
                  <TableCell>
                    {entry.expectedQuantity}
                  </TableCell>
                  <TableCell>{entry.expectedReserved}</TableCell>
                  <TableCell>
                    <Input
                      type="number"
                      value={draft.actualQuantity}
                      onChange={(event) =>
                        handleChange(entry.id, "actualQuantity", event.target.value)
                      }
                      placeholder="-"
                    />
                  </TableCell>
                  <TableCell>
                    <Input
                      type="number"
                      value={draft.actualReserved}
                      onChange={(event) =>
                        handleChange(entry.id, "actualReserved", event.target.value)
                      }
                      placeholder="-"
                    />
                  </TableCell>
                  <TableCell>
                    <div className="text-sm">{signed(varianceQuantity)}</div>
                    <div className="text-xs text-muted-foreground">
                      {isChinese ? "预留" : "Reserved"}: {signed(varianceReserved)}
                    </div>
                  </TableCell>
                  <TableCell>
                    <Textarea
                      rows={2}
                      value={draft.note}
                      onChange={(event) =>
                        handleChange(entry.id, "note", event.target.value)
                      }
                      placeholder={isChinese ? "备注" : "Note"}
                      className="min-h-9"
                    />
                  </TableCell>
                  <TableCell>
                    {renderSaveButton(entry.id)}
                  </TableCell>
                </TableRow>
              );
            })}
          </TableBody>
        </Table>
      </div>
    </div>
  );
}
