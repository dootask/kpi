import { Toaster } from 'sonner'
import { HostProvider, useHost } from '@/lib/dootask'
import { PublicSchedulePage } from '@/pages/PublicSchedulePage'
import { WorkspacePage } from '@/pages/WorkspacePage'

function extractPublicShareToken(pathname: string): string | null {
  const m = pathname.match(/\/p\/([^/?#]+)/)
  if (!m || !m[1]) return null
  try {
    return decodeURIComponent(m[1])
  } catch {
    return m[1]
  }
}

function AppInner({ publicToken }: { publicToken: string | null }) {
  const { theme } = useHost()
  return (
    <>
      {publicToken ? (
        <PublicSchedulePage token={publicToken} />
      ) : (
        <WorkspacePage />
      )}
      <Toaster
        position="top-center"
        theme={theme}
        richColors
        toastOptions={{ duration: 2800 }}
      />
    </>
  )
}

export default function App() {
  const publicToken =
    typeof window !== 'undefined'
      ? extractPublicShareToken(window.location.pathname)
      : null
  return (
    <HostProvider skipHostConnect={Boolean(publicToken)}>
      <AppInner publicToken={publicToken} />
    </HostProvider>
  )
}
