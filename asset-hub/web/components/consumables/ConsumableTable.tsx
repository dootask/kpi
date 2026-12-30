"use client";

import Link from "@/lib/compat/link";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Badge } from "@/components/ui/badge";
import type { Consumable } from "@/lib/types/consumable";
import { getConsumableStatusLabel } from "@/lib/types/consumable";
import { formatCentsToMoney } from "@/lib/utils/money";
import { stripDeletedSuffix } from "@/lib/utils/asset-number";

interface Props {
  consumables: Consumable[];
  locale: string;
  companyLookup?: Map<string, string>;
  categoryLookup?: Map<string, string>;
}

export default function ConsumableTable({
  consumables,
  locale,
  companyLookup,
  categoryLookup,
}: Props) {
  const isChinese = locale === "zh";

  if (consumables.length === 0) {
    return (
      <div className="p-12 text-center text-sm text-muted-foreground rounded-2xl bg-block">
        {isChinese ? "暂无耗材数据，请尝试调整筛选或新增记录。" : "No consumables match the filters. Try adjusting filters or create a new record."}
      </div>
    );
  }

  return (
    <>
      {/* 手机上是卡片列表，电脑上是表格 */}
      <ul className="space-y-2 md:hidden">
        {consumables.map((item) => (
          <li key={item.id}>
            <Link
              href={`/${locale}/consumables/${item.id}`}
              className="block rounded-2xl bg-block p-4 transition-colors hover:bg-block-hover"
            >
              <div className="flex items-start justify-between gap-3">
                <p className="line-clamp-2 font-medium wrap-break-word">{item.name}</p>
                <Badge variant="secondary" className="shrink-0">
                  {getConsumableStatusLabel(item.status, locale)}
                </Badge>
              </div>
              <p className="mt-1 text-xs text-text-3">
                {stripDeletedSuffix(item.consumableNo) || item.id} ·{" "}
                {item.category
                  ? categoryLookup?.get(item.category) ?? item.category
                  : isChinese
                    ? "未分类"
                    : "Uncategorized"}
                {item.specModel ? ` · ${item.specModel}` : ""}
              </p>
              <p className="mt-2 text-xs text-text-2">
                {item.quantity} {item.unit}
                {item.keeper ? ` · ${item.keeper}` : ""}
                {item.location ? ` · ${item.location}` : ""}
              </p>
            </Link>
          </li>
        ))}
      </ul>
      <section className="overflow-hidden rounded-2xl bg-block max-md:hidden">
        <Table className="text-sm">
          <TableHeader className="bg-muted/40">
            <TableRow className="text-xs uppercase tracking-wide text-muted-foreground">
              <TableHead className="px-4 py-3 w-[240px] md:w-[320px]">{isChinese ? "名称" : "Name"}</TableHead>
              <TableHead className="px-4 py-3">{isChinese ? "类别" : "Category"}</TableHead>
              <TableHead className="px-4 py-3">{isChinese ? "规格型号" : "Spec / Model"}</TableHead>
              <TableHead className="px-4 py-3">{isChinese ? "采购价格" : "Purchase Price"}</TableHead>
              <TableHead className="px-4 py-3">{isChinese ? "所属公司" : "Company"}</TableHead>
              <TableHead className="px-4 py-3">{isChinese ? "状态" : "Status"}</TableHead>
              <TableHead className="px-4 py-3">{isChinese ? "数量" : "Quantity"}</TableHead>
              <TableHead className="px-4 py-3">{isChinese ? "保管人" : "Keeper"}</TableHead>
              <TableHead className="px-4 py-3">{isChinese ? "位置" : "Location"}</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {consumables.map((item) => (
              <TableRow key={item.id}>
                <TableCell className="px-4 py-3 w-[240px] md:w-[320px]">
                  <Link href={`/${locale}/consumables/${item.id}`} className="font-medium text-primary hover:underline">
                    {item.name}
                  </Link>
                  <div className="text-xs text-muted-foreground">
                    {stripDeletedSuffix(item.consumableNo) || item.id}
                  </div>
                </TableCell>
                <TableCell className="px-4 py-3">
                  {item.category
                    ? categoryLookup?.get(item.category) ?? item.category
                    : isChinese
                      ? "未分类"
                      : "Uncategorized"}
                </TableCell>
                <TableCell className="px-4 py-3">
                  {item.specModel || (isChinese ? "未填写" : "-")}
                </TableCell>
                <TableCell className="px-4 py-3">
                  {item.purchasePriceCents !== undefined && item.purchasePriceCents !== null
                    ? `${formatCentsToMoney(item.purchasePriceCents)} ${item.purchaseCurrency ?? "CNY"}`
                    : isChinese
                      ? "未填写"
                      : "-"}
                </TableCell>
                <TableCell className="px-4 py-3">
                  {item.companyCode
                    ? companyLookup?.get(item.companyCode) ?? item.companyCode
                    : isChinese
                      ? "未指定"
                      : "Unassigned"}
                </TableCell>
                <TableCell className="px-4 py-3">
                  <Badge variant="secondary">
                    {getConsumableStatusLabel(item.status, locale)}
                  </Badge>
                </TableCell>
                <TableCell className="px-4 py-3">
                  {item.quantity} {item.unit}
                </TableCell>
                <TableCell className="px-4 py-3">{item.keeper}</TableCell>
                <TableCell className="px-4 py-3">{item.location}</TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </section>
    </>
  );
}
