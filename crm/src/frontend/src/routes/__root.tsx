import { Outlet, createRootRoute } from '@tanstack/react-router'
import { AppShell } from '#/components/app-shell'
import { KeepAliveViews } from '#/components/keep-alive'

export const Route = createRootRoute({
  component: RootLayout,
})

function RootLayout() {
  return (
    <AppShell>
      <KeepAliveViews />
      <Outlet />
    </AppShell>
  )
}
