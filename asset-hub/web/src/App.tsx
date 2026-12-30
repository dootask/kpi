import { useEffect } from "react";
import { Navigate, Outlet, Route, Routes, useNavigate, useParams, useSearchParams } from "react-router-dom";
import AppShell from "@/components/layout/AppShell";
import { ThemeSync } from "@/components/providers/ThemeSync";
import { PermissionProvider } from "@/components/providers/PermissionProvider";
import { I18nProvider } from "@/lib/compat/i18n";
import { isSupportedLocale, normalizeLocale } from "@/lib/i18n";

import DashboardPage from "./pages/DashboardPage";
import HelpCenterPage from "./pages/HelpCenterPage";

import AssetsOverviewPage from "./pages/assets/AssetsOverviewPage";
import AssetListPage from "./pages/assets/AssetListPage";
import AssetCreatePage from "./pages/assets/AssetCreatePage";
import AssetDetailPage from "./pages/assets/AssetDetailPage";
import AssetCategoriesPage from "./pages/assets/AssetCategoriesPage";
import AssetImportExportPage from "./pages/assets/AssetImportExportPage";
import AssetInventoryPage from "./pages/assets/AssetInventoryPage";
import AssetInventoryDetailPage from "./pages/assets/AssetInventoryDetailPage";
import AssetRecycleBinPage from "./pages/assets/AssetRecycleBinPage";

import ApprovalsPage from "./pages/approvals/ApprovalsPage";
import ApprovalNewPage from "./pages/approvals/ApprovalNewPage";
import ApprovalDetailPage from "./pages/approvals/ApprovalDetailPage";

import ConsumablesOverviewPage from "./pages/consumables/ConsumablesOverviewPage";
import ConsumableListPage from "./pages/consumables/ConsumableListPage";
import ConsumableCreatePage from "./pages/consumables/ConsumableCreatePage";
import ConsumableDetailPage from "./pages/consumables/ConsumableDetailPage";
import ConsumableAlertsPage from "./pages/consumables/ConsumableAlertsPage";
import ConsumableImportExportPage from "./pages/consumables/ConsumableImportExportPage";
import ConsumableInventoryPage from "./pages/consumables/ConsumableInventoryPage";
import ConsumableInventoryDetailPage from "./pages/consumables/ConsumableInventoryDetailPage";
import ConsumableOperationsPage from "./pages/consumables/ConsumableOperationsPage";
import ConsumableRecycleBinPage from "./pages/consumables/ConsumableRecycleBinPage";
import ConsumableSettingsPage from "./pages/consumables/ConsumableSettingsPage";

import SystemLayout from "./pages/system/SystemLayout";
import SystemOverviewPage from "./pages/system/SystemOverviewPage";
import SystemAlertsPage from "./pages/system/SystemAlertsPage";
import SystemApprovalConfigPage from "./pages/system/SystemApprovalConfigPage";
import SystemBackupPage from "./pages/system/SystemBackupPage";
import SystemCompanyPage from "./pages/system/SystemCompanyPage";
import SystemCustomReportsPage from "./pages/system/SystemCustomReportsPage";
import SystemReportsPage from "./pages/system/SystemReportsPage";
import SystemOperationPage from "./pages/system/SystemOperationPage";
import SystemRolePage from "./pages/system/SystemRolePage";
import SystemUpgradePage from "./pages/system/SystemUpgradePage";

function RootRedirect() {
  const [searchParams] = useSearchParams();
  const lang = normalizeLocale(searchParams.get("lang"));
  const nextParams = new URLSearchParams(searchParams);
  nextParams.delete("lang");
  const qs = nextParams.toString();
  return <Navigate to={`/${lang}${qs ? `?${qs}` : ""}`} replace />;
}

function resolveDeepLinkTarget(locale: string, searchParams: URLSearchParams): string | null {
  const assetId = (searchParams.get("asset") || searchParams.get("asset_id") || "").trim();
  if (assetId) {
    const next = new URLSearchParams(searchParams);
    next.delete("asset");
    next.delete("asset_id");
    const qs = next.toString();
    return `/${locale}/assets/${encodeURIComponent(assetId)}${qs ? `?${qs}` : ""}`;
  }
  const approvalId = (searchParams.get("approval") || searchParams.get("approval_id") || "").trim();
  if (approvalId) {
    const next = new URLSearchParams(searchParams);
    next.delete("approval");
    next.delete("approval_id");
    const qs = next.toString();
    return `/${locale}/approvals/${encodeURIComponent(approvalId)}${qs ? `?${qs}` : ""}`;
  }
  const consumableId = (searchParams.get("consumable") || searchParams.get("consumable_id") || "").trim();
  if (consumableId) {
    const next = new URLSearchParams(searchParams);
    next.delete("consumable");
    next.delete("consumable_id");
    const qs = next.toString();
    return `/${locale}/consumables/${encodeURIComponent(consumableId)}${qs ? `?${qs}` : ""}`;
  }
  return null;
}

function LocaleLayout() {
  const { locale: rawLocale = "en" } = useParams();
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();
  const normalized = normalizeLocale(rawLocale);

  useEffect(() => {
    document.title =
      normalized === "zh"
        ? "Asset Hub 资产管理"
        : "Asset Hub - Asset Management";
  }, [normalized]);

  useEffect(() => {
    if (!isSupportedLocale(rawLocale)) return;
    const target = resolveDeepLinkTarget(normalized, searchParams);
    if (target) {
      navigate(target, { replace: true });
    }
  }, [navigate, normalized, rawLocale, searchParams]);

  if (!isSupportedLocale(rawLocale)) {
    const qs = searchParams.toString();
    return <Navigate to={`/${normalized}${qs ? `?${qs}` : ""}`} replace />;
  }

  return (
    <I18nProvider locale={normalized}>
      <ThemeSync />
      <PermissionProvider>
        <AppShell locale={normalized}>
          <Outlet />
        </AppShell>
      </PermissionProvider>
    </I18nProvider>
  );
}

function LocaleIndexRoute() {
  const { locale = "en" } = useParams();
  const [searchParams] = useSearchParams();
  const target = resolveDeepLinkTarget(locale, searchParams);
  if (target) {
    return <Navigate to={target} replace />;
  }
  return <DashboardPage />;
}

export default function App() {
  return (
    <Routes>
      <Route path="/" element={<RootRedirect />} />
      <Route path="/:locale" element={<LocaleLayout />}>
        <Route index element={<LocaleIndexRoute />} />
        <Route path="help" element={<HelpCenterPage />} />

        <Route path="assets" element={<AssetsOverviewPage />} />
        <Route path="assets/list" element={<AssetListPage />} />
        <Route path="assets/new" element={<AssetCreatePage />} />
        <Route path="assets/categories" element={<AssetCategoriesPage />} />
        <Route path="assets/import-export" element={<AssetImportExportPage />} />
        <Route path="assets/inventory" element={<AssetInventoryPage />} />
        <Route path="assets/inventory/:id" element={<AssetInventoryDetailPage />} />
        <Route path="assets/recycle-bin" element={<AssetRecycleBinPage />} />
        <Route path="assets/:id" element={<AssetDetailPage />} />

        <Route path="approvals" element={<ApprovalsPage />} />
        <Route path="approvals/new" element={<ApprovalNewPage />} />
        <Route path="approvals/:id" element={<ApprovalDetailPage />} />

        <Route path="consumables" element={<ConsumablesOverviewPage />} />
        <Route path="consumables/list" element={<ConsumableListPage />} />
        <Route path="consumables/new" element={<ConsumableCreatePage />} />
        <Route path="consumables/alerts" element={<ConsumableAlertsPage />} />
        <Route path="consumables/import-export" element={<ConsumableImportExportPage />} />
        <Route path="consumables/inventory" element={<ConsumableInventoryPage />} />
        <Route path="consumables/inventory/:id" element={<ConsumableInventoryDetailPage />} />
        <Route path="consumables/operations" element={<ConsumableOperationsPage />} />
        <Route path="consumables/recycle-bin" element={<ConsumableRecycleBinPage />} />
        <Route path="consumables/settings" element={<ConsumableSettingsPage />} />
        <Route path="consumables/:id" element={<ConsumableDetailPage />} />

        <Route path="system" element={<SystemLayout />}>
          <Route index element={<SystemOverviewPage />} />
          <Route path="alerts" element={<SystemAlertsPage />} />
          <Route path="approval" element={<SystemApprovalConfigPage />} />
          <Route path="backup" element={<SystemBackupPage />} />
          <Route path="company" element={<SystemCompanyPage />} />
          <Route path="data/custom-reports" element={<SystemCustomReportsPage />} />
          <Route path="data/reports" element={<SystemReportsPage />} />
          <Route path="operation" element={<SystemOperationPage />} />
          <Route path="role" element={<SystemRolePage />} />
          <Route path="upgrade" element={<SystemUpgradePage />} />
        </Route>

        <Route path="*" element={<Navigate to="." replace />} />
      </Route>
      <Route path="*" element={<RootRedirect />} />
    </Routes>
  );
}
