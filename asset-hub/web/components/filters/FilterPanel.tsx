"use client";

// 筛选区：电脑上一直展开；手机上默认收起成「筛选」按钮（标出已生效的条件数），点开才显示，列表不被挤到下面。
// 筛选生效（地址栏参数变了）后在手机上自动收起，直接看到结果。

import { useState, type ReactNode } from "react";
import { useSearchParams } from "@/lib/compat/navigation";
import { ChevronDown, SlidersHorizontal } from "lucide-react";
import { cn } from "@/lib/utils";

type Props = {
  locale: string;
  /** 计入「已生效」的地址栏参数名 */
  filterKeys: string[];
  children: ReactNode;
};

export default function FilterPanel({ locale, filterKeys, children }: Props) {
  const searchParams = useSearchParams();
  const query = searchParams.toString();
  // 记下展开时的参数，参数一变就算收起
  const [openedAt, setOpenedAt] = useState<string | null>(null);
  const open = openedAt === query;
  const activeCount = filterKeys.filter((key) => searchParams.getAll(key).some(Boolean)).length;

  return (
    <div>
      <button
        type="button"
        aria-expanded={open}
        onClick={() => setOpenedAt(open ? null : query)}
        className="inline-flex h-8 items-center gap-1.5 rounded-md bg-fill-button px-3 text-sm font-medium text-foreground transition-colors hover:bg-fill-button-hover md:hidden pointer-coarse:h-10 pointer-coarse:rounded-lg"
      >
        <SlidersHorizontal className="size-4" />
        {locale === "zh" ? "筛选" : "Filters"}
        {activeCount > 0 ? (
          <span className="min-w-5 rounded-full bg-primary px-1.5 text-center text-xs leading-5 text-primary-foreground">
            {activeCount}
          </span>
        ) : null}
        <ChevronDown className={cn("size-4 text-text-3 transition-transform", open && "rotate-180")} />
      </button>
      <div className={cn("rounded-2xl bg-block p-4 max-md:mt-2", !open && "max-md:hidden")}>{children}</div>
    </div>
  );
}
