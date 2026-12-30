"use client";

import { useRef } from "react";
import PageHeader from "@/components/layout/PageHeader";
import CompanyTable, {
  type CompanyTableHandle,
} from "@/components/system/CompanyTable";
import type { Company } from "@/lib/types/system";

type Props = {
  locale: string;
  initialCompanies: Company[];
};

export default function CompanyManagementClient({
  locale,
  initialCompanies,
}: Props) {
  const tableRef = useRef<CompanyTableHandle>(null);
  const isChinese = locale === "zh";

  return (
    <div className="space-y-6">
      <PageHeader
        locale={locale}
        items={[
          {
            href: `/${locale}/system`,
            labelZh: "系统管理",
            labelEn: "System",
          },
          {
            labelZh: "公司管理",
            labelEn: "Companies",
          },
        ]}
        title={isChinese ? "公司管理" : "Company Management"}
        description={
          isChinese
            ? "维护集团与分支机构信息，供资产归属与审批策略引用。"
            : "Maintain company and branch records for asset ownership and approvals."
        }
        actions={
          <button
            type="button"
            onClick={() => tableRef.current?.openCreateDialog()}
            className="inline-flex h-8 items-center justify-center whitespace-nowrap rounded-md px-4 text-sm font-medium transition-colors pointer-coarse:h-10 pointer-coarse:rounded-lg bg-primary text-primary-foreground hover:bg-brand-hover"
          >
            {isChinese ? "新增公司" : "New Company"}
          </button>
        }
      />

      <CompanyTable
        ref={tableRef}
        initialCompanies={initialCompanies}
        locale={locale}
      />
    </div>
  );
}

