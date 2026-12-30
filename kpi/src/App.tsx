import { Suspense, lazy } from "react"
import { BrowserRouter, Navigate, Route, Routes } from "react-router-dom"
import { AppProvider } from "@/lib/app-context"
import { AuthProvider } from "@/lib/auth-context"
import { ThemeProvider } from "@/lib/theme-context"
import { DootaskProvider } from "@/lib/dootask-context"
import { LayoutProvider } from "@/lib/layout-context"
import { UnreadProvider } from "@/lib/unread-context"
import { NotificationProvider } from "@/lib/notification-context"
import { LoadingInline } from "@/components/loading"

const DashboardPage = lazy(() => import("@/app/page"))
const EvaluationsPage = lazy(() => import("@/app/evaluations/page"))
const InvitationsPage = lazy(() => import("@/app/invitations/page"))
const StatisticsPage = lazy(() => import("@/app/statistics/page"))
const TemplatesPage = lazy(() => import("@/app/templates/page"))
const PerformanceRulesPage = lazy(() => import("@/app/performance-rules/page"))
const MigrationPage = lazy(() => import("@/app/migration/page"))
const BackupPage = lazy(() => import("@/app/backup/page"))
const HelpPage = lazy(() => import("@/app/help/page"))
const StatusPage = lazy(() => import("@/app/status/page"))

function resolveBasename(): string {
  const configured = (import.meta.env.VITE_BASE_PATH || "/apps/kpi").replace(/\/+$/, "")
  if (
    typeof window !== "undefined" &&
    configured &&
    (window.location.pathname === configured || window.location.pathname.startsWith(`${configured}/`))
  ) {
    return configured
  }
  return "/"
}

export default function App() {
  return (
    <BrowserRouter basename={resolveBasename()}>
      <ThemeProvider>
        <AppProvider>
          <DootaskProvider>
            <AuthProvider>
              <NotificationProvider>
                <UnreadProvider>
                  <LayoutProvider>
                    <Suspense fallback={<LoadingInline className="py-8" message="加载中..." />}>
                      <Routes>
                        <Route path="/" element={<DashboardPage />} />
                        <Route path="/evaluations" element={<EvaluationsPage />} />
                        <Route path="/invitations" element={<InvitationsPage />} />
                        <Route path="/statistics" element={<StatisticsPage />} />
                        <Route path="/templates" element={<TemplatesPage />} />
                        <Route path="/performance-rules" element={<PerformanceRulesPage />} />
                        <Route path="/migration" element={<MigrationPage />} />
                        <Route path="/backup" element={<BackupPage />} />
                        <Route path="/help" element={<HelpPage />} />
                        <Route path="/status" element={<StatusPage />} />
                        <Route path="*" element={<Navigate to="/" replace />} />
                      </Routes>
                    </Suspense>
                  </LayoutProvider>
                </UnreadProvider>
              </NotificationProvider>
            </AuthProvider>
          </DootaskProvider>
        </AppProvider>
      </ThemeProvider>
    </BrowserRouter>
  )
}
