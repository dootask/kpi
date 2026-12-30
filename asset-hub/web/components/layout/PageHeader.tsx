import { type ReactNode } from "react";
import PageBreadcrumb, {
  type BreadcrumbItemConfig,
} from "@/components/layout/PageBreadcrumb";
import { MobileTitleRegister } from "@/components/layout/mobile-title";
import { cn } from "@/lib/utils";

type PageHeaderProps = {
  locale: string;
  items: BreadcrumbItemConfig[];
  title: ReactNode;
  description?: ReactNode;
  actions?: ReactNode;
  className?: string;
  actionsClassName?: string;
};

export default function PageHeader({
  locale,
  items,
  title,
  description,
  actions,
  className,
  actionsClassName,
}: PageHeaderProps) {
  // 手机上标题和返回在顶栏（AppShell），这里只留说明和按钮；上一级是面包屑里最后一个可点的（首页除外，首页从菜单去）
  const parentHref = items.filter((item) => item.href).at(-1)?.href;
  return (
    // 电脑上面包屑行和胶囊同一条中线、右边让开胶囊；标题行在胶囊下面，按钮靠右和正文对齐
    <header className={className}>
      <MobileTitleRegister
        title={typeof title === "string" ? title : undefined}
        backHref={parentHref === `/${locale}` ? undefined : parentHref}
      />
      <div className="flex items-center max-md:hidden md:h-[var(--capsule-height)] md:pr-[calc(var(--capsule-inset)-var(--capsule-right))]">
        <PageBreadcrumb locale={locale} items={items} />
      </div>
      <div className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
        <div>
          <h1 className="mt-2 text-2xl font-semibold tracking-tight max-md:hidden">{title}</h1>
          {description ? (
            <p className="text-sm text-text-2 md:mt-1">{description}</p>
          ) : null}
        </div>
        {actions ? (
          <div
            className={cn(
              "flex flex-wrap items-center gap-2 md:justify-end",
              actionsClassName,
            )}
          >
            {actions}
          </div>
        ) : null}
      </div>
    </header>
  );
}


