"use client";

import { useRef } from "react";
import PageHeader from "@/components/layout/PageHeader";
import ConsumableCategoryTable, {
  type ConsumableCategoryTableHandle,
} from "@/components/consumables/ConsumableCategoryTable";
import type { ConsumableCategory } from "@/lib/types/consumable";

type Props = {
  locale: string;
  initialCategories: ConsumableCategory[];
};

export default function ConsumableCategoriesClient({
  locale,
  initialCategories,
}: Props) {
  const tableRef = useRef<ConsumableCategoryTableHandle>(null);
  const isChinese = locale === "zh";

  return (
    <div className="space-y-6">
      <PageHeader
        locale={locale}
        items={[
          {
            href: `/${locale}/consumables`,
            labelZh: "耗材管理",
            labelEn: "Consumables",
          },
          {
            labelZh: "耗材类别",
            labelEn: "Categories",
          },
        ]}
        title={isChinese ? "耗材类别管理" : "Consumable Categories"}
        description={
          isChinese
            ? "定义耗材类别与默认单位，便于录入与报表统计。"
            : "Define consumable categories and default units for reporting."
        }
        actions={
          <button
            type="button"
            onClick={() => tableRef.current?.openCreateDialog()}
            className="inline-flex h-8 items-center justify-center whitespace-nowrap rounded-md px-4 text-sm font-medium transition-colors pointer-coarse:h-10 pointer-coarse:rounded-lg bg-primary text-primary-foreground hover:bg-brand-hover"
          >
            {isChinese ? "新增类别" : "New Category"}
          </button>
        }
      />

      <ConsumableCategoryTable
        ref={tableRef}
        locale={locale}
        initialCategories={initialCategories}
      />
    </div>
  );
}

