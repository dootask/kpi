import { Toaster } from 'sonner'
import { HostProvider, useHost } from '@/lib/dootask'
import { MainWorkspace } from '@/pages/MainWorkspace'
import { PublicKioskPage } from '@/pages/PublicKioskPage'
import { PublicPassPage } from '@/pages/PublicPassPage'
import { PublicRegisterPage } from '@/pages/PublicRegisterPage'

function resolveRoute():
  | { kind: 'public-register' }
  | { kind: 'public-kiosk' }
  | { kind: 'public-pass'; token: string }
  | { kind: 'workspace' } {
  if (typeof window === 'undefined') return { kind: 'workspace' }
  let path = window.location.pathname
  if (path.startsWith('/apps/visitors')) {
    path = path.slice('/apps/visitors'.length) || '/'
  }
  path = path.replace(/\/+$/, '') || '/'
  if (path === '/public/register') {
    return { kind: 'public-register' }
  }
  if (path === '/public/kiosk') {
    return { kind: 'public-kiosk' }
  }
  const passPrefix = '/public/pass/'
  if (path.startsWith(passPrefix)) {
    const token = decodeURIComponent(path.slice(passPrefix.length)).trim()
    if (token) return { kind: 'public-pass', token }
  }
  return { kind: 'workspace' }
}

function AppInner() {
  const { theme } = useHost()
  const route = resolveRoute()

  return (
    <>
      {route.kind === 'public-register' ? (
        <PublicRegisterPage />
      ) : route.kind === 'public-kiosk' ? (
        <PublicKioskPage />
      ) : route.kind === 'public-pass' ? (
        <PublicPassPage token={route.token} />
      ) : (
        <MainWorkspace />
      )}
      <Toaster
        position="top-center"
        theme={theme}
        richColors
        toastOptions={{
          style: {
            borderRadius: '12px',
          },
        }}
      />
    </>
  )
}

export function App() {
  const route = resolveRoute()
  const isPublic = route.kind !== 'workspace'
  return (
    <HostProvider publicMode={isPublic}>
      <AppInner />
    </HostProvider>
  )
}
