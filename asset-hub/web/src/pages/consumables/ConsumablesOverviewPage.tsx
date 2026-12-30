import { useParams } from "react-router-dom";
import Link from "@/lib/compat/link";
import PageHeader from "@/components/layout/PageHeader";
import AdminOnly from "@/components/auth/AdminOnly";

export default function ConsumablesOverviewPage() {
  const { locale = "en" } = useParams();
  const isChinese = locale === "zh";
  const sections = [
    {
      href: `/${locale}/consumables/list`,
      titleZh: "耗材列表",
      titleEn: "Consumable List",
      descriptionZh: "管理在库耗材、库存状态与保管人。",
      descriptionEn: "Manage consumable stock, status, and keeper info.",
    },
    {
      href: `/${locale}/consumables/new`,
      titleZh: "新增耗材",
      titleEn: "New Consumable",
      descriptionZh: "手动创建单条耗材，完善库存、保管人和安全库存信息。",
      descriptionEn: "Create a single consumable with stock, keeper, and safety stock.",
    },
    {
      href: `/${locale}/consumables/operations`,
      titleZh: "操作审计 / 报表",
      titleEn: "Operation Audit & Reports",
      descriptionZh: "查看耗材采购、出入库、预留等操作明细并导出报表。",
      descriptionEn: "Review purchase/inbound/outbound logs and export audit reports.",
    },
    {
      href: `/${locale}/consumables/import-export`,
      titleZh: "导入 / 导出",
      titleEn: "Import / Export",
      descriptionZh: "批量导入或导出耗材数据，保持库存同步。",
      descriptionEn: "Import or export consumable data in bulk to keep stock aligned.",
    },
    {
      href: `/${locale}/consumables/inventory`,
      titleZh: "耗材盘点",
      titleEn: "Inventory",
      descriptionZh: "创建盘点任务、记录实盘数据并跟踪差异。",
      descriptionEn: "Create inventory tasks, record actual counts, and review variances.",
      adminOnly: true,
    },
    {
      href: `/${locale}/consumables/alerts`,
      titleZh: "低库存告警",
      titleEn: "Alerts",
      descriptionZh: "集中查看低库存/缺货提醒并标记为已处理。",
      descriptionEn: "Monitor low-stock or out-of-stock alerts and mark them resolved.",
    },
    {
      href: `/${locale}/consumables/settings`,
      titleZh: "耗材设置",
      titleEn: "Settings",
      descriptionZh: "定义耗材类别与字段，为后续流程做准备。",
      descriptionEn: "Define consumable categories and metadata for downstream workflows.",
      adminOnly: true,
    },
  ];

  return (
    <div className="space-y-6">
      <PageHeader
        locale={locale}
        items={[{ labelZh: "耗材管理", labelEn: "Consumables" }]}
        title={isChinese ? "耗材管理" : "Consumables"}
        description={
          isChinese
            ? "管理耗材库存、盘点任务、告警通知以及操作审计报表。"
            : "Manage consumable stock, inventory tasks, alerts, and audit reports."
        }
      />
      <section className="grid gap-4 md:grid-cols-2">
        {sections.map((section) => {
          const content = (
            <Link
              href={section.href}
              className="p-5 rounded-2xl bg-block transition-colors hover:bg-block-hover"
            >
              <h2 className="text-lg font-semibold">
                {isChinese ? section.titleZh : section.titleEn}
              </h2>
              <p className="mt-2 text-sm text-muted-foreground">
                {isChinese ? section.descriptionZh : section.descriptionEn}
              </p>
            </Link>
          );
          if (section.adminOnly) {
            return <AdminOnly key={section.href}>{content}</AdminOnly>;
          }
          return (
            <div key={section.href} className="contents">
              {content}
            </div>
          );
        })}
      </section>
    </div>
  );
}
