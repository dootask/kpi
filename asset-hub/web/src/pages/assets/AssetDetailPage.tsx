import { useEffect, useState } from "react";
import { useParams } from "react-router-dom";
import Link from "@/lib/compat/link";
import { useRefreshCounter } from "@/lib/compat/navigation";
import OperationTimeline from "@/components/assets/OperationTimeline";
import OperationFormDialog from "@/components/assets/OperationFormDialog";
import ApprovalRequestForm from "@/components/approvals/ApprovalRequestForm";
import ApprovalStatusBadge from "@/components/approvals/ApprovalStatusBadge";
import DisposeAssetButton from "@/components/assets/DisposeAssetButton";
import EditAssetDialog from "@/components/assets/EditAssetDialog";
import AssetDeleteRestoreActions from "@/components/assets/AssetDeleteRestoreActions";
import PageHeader from "@/components/layout/PageHeader";
import AdminOnly from "@/components/auth/AdminOnly";
import { getApiClient } from "@/lib/http/client";
import { type Asset, getAssetStatusLabel } from "@/lib/types/asset";
import type { AssetCategory } from "@/lib/types/asset-category";
import type { AssetOperation } from "@/lib/types/operation";
import type { ApprovalRequest } from "@/lib/types/approval";
import type { OperationTemplate } from "@/lib/types/operation-template";
import type { Company } from "@/lib/types/system";
import { formatCentsToMoney } from "@/lib/utils/money";
import { stripDeletedSuffix } from "@/lib/utils/asset-number";

export default function AssetDetailPage() {
  const { locale = "en", id = "" } = useParams();
  const isChinese = locale === "zh";
  const refreshTick = useRefreshCounter();

  const [asset, setAsset] = useState<Asset | null>(null);
  const [notFound, setNotFound] = useState(false);
  const [loading, setLoading] = useState(true);
  const [operations, setOperations] = useState<AssetOperation[]>([]);
  const [approvals, setApprovals] = useState<ApprovalRequest[]>([]);
  const [categories, setCategories] = useState<AssetCategory[]>([]);
  const [operationTemplates, setOperationTemplates] = useState<OperationTemplate[]>([]);
  const [companies, setCompanies] = useState<Company[]>([]);

  useEffect(() => {
    let cancelled = false;
    async function load() {
      setLoading(true);
      setNotFound(false);
      try {
        const client = await getApiClient();
        const [assetRes, catRes, tplRes, compRes, apvRes] = await Promise.allSettled([
          client.get<{ data: Asset }>(`/apps/asset-hub/api/assets/${encodeURIComponent(id)}`, {
            params: { includeDeleted: "1" },
            headers: { "Cache-Control": "no-cache" },
          }),
          client.get<{ data: AssetCategory[] }>("/apps/asset-hub/api/assets/categories"),
          client.get<{ data: OperationTemplate[] }>("/apps/asset-hub/api/config/operations"),
          client.get<{ data: Company[] }>("/apps/asset-hub/api/system/companies"),
          client.get<{ data: ApprovalRequest[] }>("/apps/asset-hub/api/approvals", {
            params: { assetId: id, pageSize: 5 },
            headers: { "Cache-Control": "no-cache" },
          }),
        ]);
        if (cancelled) return;
        if (assetRes.status !== "fulfilled" || !assetRes.value.data?.data) {
          setNotFound(true);
          setAsset(null);
          return;
        }
        const loadedAsset = assetRes.value.data.data;
        setAsset(loadedAsset);
        if (catRes.status === "fulfilled") setCategories(catRes.value.data.data ?? []);
        if (tplRes.status === "fulfilled") setOperationTemplates(tplRes.value.data.data ?? []);
        if (compRes.status === "fulfilled") setCompanies(compRes.value.data.data ?? []);
        if (apvRes.status === "fulfilled") setApprovals(apvRes.value.data.data ?? []);

        if (!loadedAsset.deletedAt) {
          try {
            const opsRes = await client.get<{ data: AssetOperation[] }>(
              `/apps/asset-hub/api/assets/${encodeURIComponent(loadedAsset.id)}/operations`,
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

  if (loading && !asset) {
    return (
      <div className="p-12 text-center text-sm text-muted-foreground rounded-2xl bg-block">
        {isChinese ? "加载中..." : "Loading..."}
      </div>
    );
  }

  if (notFound || !asset) {
    return (
      <div className="p-5 text-sm rounded-2xl bg-danger-soft text-danger-text">
        {isChinese ? "资产不存在或已被删除。" : "Asset not found."}
      </div>
    );
  }

  const isDeleted = Boolean(asset.deletedAt);
  const categoryLabel =
    categories.find((category) => category.code === asset.category)?.[
      isChinese ? "labelZh" : "labelEn"
    ] ?? asset.category;
  const companyName =
    asset.companyCode &&
    companies.find((company) => company.code === asset.companyCode)?.name;
  const displayCompany =
    companyName ?? asset.companyCode ?? (isChinese ? "未指定" : "Unassigned");

  return (
    <div className="space-y-6">
      <PageHeader
        locale={locale}
        items={[
          { href: `/${locale}/assets`, labelZh: "资产管理", labelEn: "Assets" },
          { href: `/${locale}/assets/list`, labelZh: "资产列表", labelEn: "Asset List" },
          { labelZh: "资产详情", labelEn: "Asset Detail" },
        ]}
        title={asset.name}
        description={stripDeletedSuffix(asset.assetNo) || asset.id}
        actions={
          <AdminOnly>
            <div className="flex flex-wrap items-center gap-2">
              {!isDeleted ? <DisposeAssetButton assetId={asset.id} locale={locale} /> : null}
              <AssetDeleteRestoreActions assetId={asset.id} locale={locale} isDeleted={isDeleted} />
            </div>
          </AdminOnly>
        }
      />

      {isDeleted ? (
        <section className="p-4 text-sm rounded-2xl bg-danger-soft text-danger-text">
          {isChinese
            ? "该资产已被删除，可通过右上角按钮恢复。"
            : "This asset has been deleted. Restore it from the action button above."}
        </section>
      ) : null}

      <section className="p-5 rounded-2xl bg-block">
        <div className="flex items-center justify-between gap-3">
          <h2 className="text-lg font-semibold">{isChinese ? "基础信息" : "Basic Info"}</h2>
          <AdminOnly>
            {!isDeleted ? (
              <EditAssetDialog
                asset={asset}
                locale={locale}
                categories={categories}
                companies={companies}
              />
            ) : null}
          </AdminOnly>
        </div>
        <dl className="mt-4 grid gap-4 sm:grid-cols-2">
          <div>
            <dt className="text-xs text-muted-foreground">{isChinese ? "资产编号" : "Asset No."}</dt>
            <dd className="text-sm font-medium">{stripDeletedSuffix(asset.assetNo) || asset.id}</dd>
          </div>
          <div>
            <dt className="text-xs text-muted-foreground">{isChinese ? "类别" : "Category"}</dt>
            <dd className="text-sm font-medium">{categoryLabel}</dd>
          </div>
          <div>
            <dt className="text-xs text-muted-foreground">{isChinese ? "规格型号" : "Spec / Model"}</dt>
            <dd className="text-sm font-medium">{asset.specModel || "-"}</dd>
          </div>
          <div>
            <dt className="text-xs text-muted-foreground">{isChinese ? "状态" : "Status"}</dt>
            <dd className="text-sm font-medium">{getAssetStatusLabel(asset.status, locale)}</dd>
          </div>
          <div>
            <dt className="text-xs text-muted-foreground">{isChinese ? "所属公司" : "Company"}</dt>
            <dd className="text-sm font-medium">{displayCompany}</dd>
          </div>
          <div>
            <dt className="text-xs text-muted-foreground">{isChinese ? "使用人 / 部门" : "Owner / Dept"}</dt>
            <dd className="text-sm font-medium">{asset.owner}</dd>
          </div>
          <div>
            <dt className="text-xs text-muted-foreground">{isChinese ? "位置" : "Location"}</dt>
            <dd className="text-sm font-medium">{asset.location}</dd>
          </div>
          <div>
            <dt className="text-xs text-muted-foreground">{isChinese ? "采购价格" : "Purchase Price"}</dt>
            <dd className="text-sm font-medium">
              {asset.purchasePriceCents !== undefined && asset.purchasePriceCents !== null
                ? `${formatCentsToMoney(asset.purchasePriceCents)} ${asset.purchaseCurrency ?? "CNY"}`
                : "-"}
            </dd>
          </div>
          <div>
            <dt className="text-xs text-muted-foreground">{isChinese ? "购入日期" : "Purchase Date"}</dt>
            <dd className="text-sm font-medium">{asset.purchaseDate}</dd>
          </div>
          <div>
            <dt className="text-xs text-muted-foreground">{isChinese ? "过期时间" : "Expires At"}</dt>
            <dd className="text-sm font-medium">{asset.expiresAt || "-"}</dd>
          </div>
          <div className="sm:col-span-2">
            <dt className="text-xs text-muted-foreground">{isChinese ? "备注" : "Note"}</dt>
            <dd className="text-sm font-medium whitespace-pre-wrap wrap-break-word">{asset.note || "-"}</dd>
          </div>
        </dl>
      </section>

      <section>
        <div className="space-y-4">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <h2 className="text-lg font-semibold">{isChinese ? "操作记录" : "Operations"}</h2>
              <p className="text-sm text-muted-foreground">
                {isChinese
                  ? "展示资产的关键操作，方便追溯来源与责任人。"
                  : "Track every operation for audit and accountability."}
              </p>
            </div>
            <div className="w-full sm:w-auto">
              <AdminOnly>
                {!isDeleted ? (
                  <OperationFormDialog assetId={asset.id} locale={locale} templates={operationTemplates} />
                ) : null}
              </AdminOnly>
            </div>
          </div>
          <div className="mt-2">
            <OperationTimeline operations={operations} locale={locale} />
          </div>
        </div>
      </section>

      <section className="p-5 rounded-2xl bg-block">
        <div className="flex flex-col gap-2">
          <div>
            <h2 className="text-lg font-semibold">{isChinese ? "审批请求" : "Approvals"}</h2>
            <p className="text-sm text-muted-foreground">
              {isChinese
                ? "查看与该资产相关的审批进度，或直接在此发起新的审批。"
                : "Check approval progress for this asset or create a new one."}
            </p>
          </div>
          {approvals.length === 0 ? (
            <p className="p-4 text-sm text-muted-foreground rounded-xl bg-fill">
              {isChinese ? "暂无审批记录。" : "No approvals yet."}
            </p>
          ) : (
            <ul className="space-y-3">
              {approvals.map((approval) => (
                <li key={approval.id} className="p-3 text-sm rounded-xl bg-fill">
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <p className="font-medium text-foreground">{approval.title}</p>
                      <p className="text-xs text-muted-foreground">
                        #{approval.id} · {isChinese ? "申请人" : "Applicant"}{" "}
                        {approval.applicantName ?? approval.applicantId}
                      </p>
                    </div>
                    <ApprovalStatusBadge status={approval.status} locale={locale} className="shrink-0" />
                  </div>
                  <div className="mt-2 flex items-center justify-between text-xs text-muted-foreground">
                    <span>
                      {isChinese ? "更新于" : "Updated"} {new Date(approval.updatedAt).toLocaleString()}
                    </span>
                    <Link href={`/${locale}/approvals/${approval.id}`} className="text-primary hover:underline">
                      {isChinese ? "查看详情" : "View details"}
                    </Link>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </div>

        <div className="mt-6">
          {!isDeleted ? (
            <ApprovalRequestForm
              assetId={asset.id}
              assetName={asset.name}
              locale={locale}
              operationTemplates={operationTemplates}
            />
          ) : (
            <p className="p-4 text-sm text-muted-foreground rounded-xl bg-fill">
              {isChinese
                ? "该资产已删除，无法发起新的审批。"
                : "This asset is deleted and cannot start new approvals."}
            </p>
          )}
        </div>
      </section>
    </div>
  );
}
