import { Toaster } from 'sonner'
import { HostProvider, useHost } from '@/lib/dootask'
import { MainWorkspace } from '@/pages/MainWorkspace'
import { PublicPortalPage } from '@/pages/PublicPortalPage'

function resolveRoute():
  | { kind: 'portal'; inviteToken?: string }
  | { kind: 'workspace' } {
  if (typeof window === 'undefined') return { kind: 'workspace' }
  let path = window.location.pathname
  if (path.startsWith('/apps/returns')) {
    path = path.slice('/apps/returns'.length) || '/'
  }
  path = path.replace(/\/+$/, '') || '/'
  if (path === '/portal') {
    return { kind: 'portal' }
  }
  const invPrefix = '/portal/invite/'
  if (path.startsWith(invPrefix)) {
    const token = decodeURIComponent(path.slice(invPrefix.length)).trim()
    return { kind: 'portal', inviteToken: token || undefined }
  }
  return { kind: 'workspace' }
}

function AppInner() {
  const { theme } = useHost()
  const route = resolveRoute()

  return (
    <>
      {route.kind === 'portal' ? (
        <PublicPortalPage inviteToken={route.inviteToken} />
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
  const isPublic = route.kind === 'portal'
  return (
    <HostProvider publicMode={isPublic}>
      <AppInner />
    </HostProvider>
  )
}
