import { useEffect, useState } from "react";
import { useParams } from "react-router-dom";
import PageHeader from "@/components/layout/PageHeader";
import ConsumableOperationForm from "@/components/consumables/ConsumableOperationForm";
import ConsumableOperationTimeline from "@/components/consumables/ConsumableOperationTimeline";
import EditConsumableDialog from "@/components/consumables/EditConsumableDialog";
import ConsumableDeleteRestoreActions from "@/components/consumables/ConsumableDeleteRestoreActions";
import AdminOnly from "@/components/auth/AdminOnly";
import { useRefreshCounter } from "@/lib/compat/navigation";
import { getApiClient } from "@/lib/http/client";
import {
  type Consumable,
  type ConsumableCategory,
  getConsumableStatusLabel,
} from "@/lib/types/consumable";
import type { ConsumableOperation } from "@/lib/types/consumable-operation";
import type { ApprovalRequest } from "@/lib/types/approval";
import type { Company } from "@/lib/types/system";
import { formatCentsToMoney } from "@/lib/utils/money";
import { stripDeletedSuffix } from "@/lib/utils/asset-number";

export default function ConsumableDetailPage() {
  const { locale = "en", id = "" } = useParams();
  const isChinese = locale === "zh";
  const refreshTick = useRefreshCounter();

  const [consumable, setConsumable] = useState<Consumable | null>(null);
  const [notFound, setNotFound] = useState(false);
  const [loading, setLoading] = useState(true);
  const [operations, setOperations] = useState<ConsumableOperation[]>([]);
  const [approvals, setApprovals] = useState<ApprovalRequest[]>([]);
  const [categories, setCategories] = useState<ConsumableCategory[]>([]);
  const [companies, setCompanies] = useState<Company[]>([]);

  useEffect(() => {
    let cancelled = false;
    async function load() {
      setLoading(true);
      setNotFound(false);
      try {
        const client = await getApiClient();
        const [itemRes, catRes, compRes, apvRes] = await Promise.allSettled([
          client.get<{ data: Consumable }>(`/apps/asset-hub/api/consumables/${encodeURIComponent(id)}`, {
            params: { includeDeleted: "1" },
            headers: { "Cache-Control": "no-cache" },
          }),
          client.get<{ data: ConsumableCategory[] }>("/apps/asset-hub/api/consumables/categories"),
          client.get<{ data: Company[] }>("/apps/asset-hub/api/system/companies"),
          client.get<{ data: ApprovalRequest[] }>("/apps/asset-hub/api/approvals", {
            params: { consumableId: id, pageSize: 50 },
            headers: { "Cache-Control": "no-cache" },
          }),
        ]);
        if (cancelled) return;
        if (itemRes.status !== "fulfilled" || !itemRes.value.data?.data) {
          setNotFound(true);
          setConsumable(null);
          return;
        }
        const loaded = itemRes.value.data.data;
        setConsumable(loaded);
        if (catRes.status === "fulfilled") setCategories(catRes.value.data.data ?? []);
        if (compRes.status === "fulfilled") setCompanies(compRes.value.data.data ?? []);
        if (apvRes.status === "fulfilled") setApprovals(apvRes.value.data.data ?? []);

        if (!loaded.deletedAt) {
          try {
            const opsRes = await client.get<{ data: ConsumableOperation[] }>(
              `/apps/asset-hub/api/consumables/${encodeURIComponent(loaded.id)}/operations`,
              { headers: { "Cache-Control": "no-cache" } },
            );
            if (!cancelled) setOperations(opsRes.data.data ?? []);
          } catch {
            if (!cancelled) setOperations([]);
          }
        } else {
          setOperations([]);
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    }
    if (id) void load();
    return () => {
      cancelled = true;
    };
  }, [id, refreshTick]);

  if (loading && !consumable) {
    return (
      <div className="p-12 text-center text-sm text-muted-foreground rounded-2xl bg-block">
        {isChinese ? "加载中..." : "Loading..."}
      </div>
    );
  }

  if (notFound || !consumable) {
    return (
      <div className="p-5 text-sm rounded-2xl bg-danger-soft text-danger-text">
        {isChinese ? "耗材不存在或已被删除。" : "Consumable not found."}
      </div>
    );
  }

  const isDeleted = Boolean(consumable.deletedAt);
  const companyName =
    consumable.companyCode &&
    companies.find((company) => company.code === consumable.companyCode)?.name;
  const displayCompany =
    companyName ?? consumable.companyCode ?? (isChinese ? "未指定" : "Unassigned");
  const categoryLabel =
    categories.find((category) => category.code === consumable.category)?.[
      isChinese ? "labelZh" : "labelEn"
    ] ?? consumable.category;

  return (
    <div className="space-y-6">
      <PageHeader
        locale={locale}
        items={[
          { href: `/${locale}/consumables/list`, labelZh: "耗材列表", labelEn: "Consumables" },
          { labelZh: consumable.name, labelEn: consumable.name },
        ]}
        title={consumable.name}
        description={stripDeletedSuffix(consumable.consumableNo) || consumable.id}
        actions={
          <AdminOnly>
            <ConsumableDeleteRestoreActions
              consumableId={consumable.id}
              locale={locale}
              isDeleted={isDeleted}
            />
          </AdminOnly>
        }
      />
      {isDeleted ? (
        <section className="p-4 text-sm rounded-2xl bg-danger-soft text-danger-text">
          {isChinese
            ? "该耗材已被删除，可通过右上角按钮恢复。"
            : "This consumable has been deleted. Restore it from the action button above."}
        </section>
      ) : null}
      <section className="p-5 text-sm rounded-2xl bg-block">
        <div className="mb-4 flex items-center justify-between gap-3">
          <h2 className="text-base font-semibold">{isChinese ? "基础信息" : "Basic Info"}</h2>
          <AdminOnly>
            {!isDeleted ? (
              <EditConsumableDialog
                consumable={consumable}
                categories={categories}
                companies={companies}
                locale={locale}
              />
            ) : null}
          </AdminOnly>
        </div>
        <dl className="grid gap-4 md:grid-cols-2">
          <div>
            <dt className="font-medium text-muted-foreground">{isChinese ? "耗材编号" : "Consumable No."}</dt>
            <dd className="text-foreground">{stripDeletedSuffix(consumable.consumableNo) || consumable.id}</dd>
          </div>
          <div>
            <dt className="font-medium text-muted-foreground">{isChinese ? "状态" : "Status"}</dt>
            <dd className="text-foreground">{getConsumableStatusLabel(consumable.status, locale)}</dd>
          </div>
          <div>
            <dt className="font-medium text-muted-foreground">{isChinese ? "类别" : "Category"}</dt>
            <dd className="text-foreground">{categoryLabel}</dd>
          </div>
          <div>
            <dt className="font-medium text-muted-foreground">{isChinese ? "所属公司" : "Company"}</dt>
            <dd className="text-foreground">{displayCompany}</dd>
          </div>
          <div>
            <dt className="font-medium text-muted-foreground">{isChinese ? "库存" : "Quantity"}</dt>
            <dd className="text-foreground">
              {consumable.quantity} {consumable.unit}
            </dd>
          </div>
          <div>
            <dt className="font-medium text-muted-foreground">{isChinese ? "规格型号" : "Spec / Model"}</dt>
            <dd className="text-foreground">{consumable.specModel ?? "-"}</dd>
          </div>
          <div>
            <dt className="font-medium text-muted-foreground">{isChinese ? "采购价格" : "Purchase Price"}</dt>
            <dd className="text-foreground">
              {consumable.purchasePriceCents !== undefined && consumable.purchasePriceCents !== null
                ? `${formatCentsToMoney(consumable.purchasePriceCents)} ${consumable.purchaseCurrency ?? "CNY"}`
                : "-"}
            </dd>
          </div>
          <div>
            <dt className="font-medium text-muted-foreground">{isChinese ? "安全库存" : "Safety stock"}</dt>
            <dd className="text-foreground">
              {consumable.safetyStock} {consumable.unit}
            </dd>
          </div>
          <div>
            <dt className="font-medium text-muted-foreground">{isChinese ? "保管人" : "Keeper"}</dt>
            <dd className="text-foreground">{consumable.keeper}</dd>
          </div>
          <div>
            <dt className="font-medium text-muted-foreground">{isChinese ? "存放位置" : "Location"}</dt>
            <dd className="text-foreground">{consumable.location}</dd>
          </div>
        </dl>
        {consumable.description && (
          <div className="mt-4">
            <dt className="font-medium text-muted-foreground">{isChinese ? "描述" : "Description"}</dt>
            <dd className="text-foreground">{consumable.description}</dd>
          </div>
        )}
      </section>
      <div className="grid gap-6 lg:grid-cols-[2fr,1fr]">
        <section>
          <div className="mb-4">
            <h2 className="text-base font-semibold">{isChinese ? "操作时间线" : "Operation Timeline"}</h2>
            <p className="text-sm text-muted-foreground">
              {isChinese
                ? "记录所有与该耗材相关的出入库、预留以及处理动作。"
                : "Track every inbound, outbound, reservation, or adjustment linked to this consumable."}
            </p>
          </div>
          <ConsumableOperationTimeline
            operations={operations}
            unit={consumable.unit}
            approvalsByOperation={approvals.reduce(
              (acc, approval) => {
                if (approval.consumableOperationId) {
                  acc[approval.consumableOperationId] = approval;
                }
                return acc;
              },
              {} as Record<string, ApprovalRequest>,
            )}
            locale={locale}
          />
        </section>
        <section className="p-4 rounded-2xl bg-block">
          <h2 className="text-base font-semibold">
            {isChinese ? "记录操作 / 发起审批" : "Log Operation / Start Approval"}
          </h2>
          <p className="mb-4 text-sm text-muted-foreground">
            {isChinese
              ? "无需审批的操作将直接入账；需要审批的操作会生成待审批记录，审批通过后自动更新库存。"
              : "Operations that do not require approval post immediately; those requiring approval will create a pending request and update stock after approval."}
          </p>
          {!isDeleted ? (
            <ConsumableOperationForm
              consumableId={consumable.id}
              consumableName={consumable.name}
              locale={locale}
              unit={consumable.unit}
            />
          ) : null}
        </section>
      </div>
    </div>
  );
}
