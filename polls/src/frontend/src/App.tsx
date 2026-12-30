import { useMemo } from 'react'
import { Toaster } from 'sonner'
import { HostProvider, useHost } from '@/lib/dootask'
import { PollsWorkspacePage } from '@/pages/PollsWorkspacePage'
import { PublicPollPage } from '@/pages/PublicPollPage'

function extractPublicToken(pathname: string): string | null {
  const m = pathname.match(/^(?:\/apps\/polls)?\/p\/([^/?#]+)\/?$/)
  if (!m) return null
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
        <PublicPollPage token={publicToken} />
      ) : (
        <PollsWorkspacePage />
      )}
      <Toaster
        position="top-center"
        theme={theme}
        richColors
        toastOptions={{
          style: {
            marginTop: 'var(--overlay-top, 0px)',
          },
        }}
      />
    </>
  )
}

export function App() {
  const publicToken = useMemo(() => {
    if (typeof window === 'undefined') return null
    return extractPublicToken(window.location.pathname)
  }, [])

  return (
    <HostProvider skipHost={Boolean(publicToken)}>
      <AppInner publicToken={publicToken} />
    </HostProvider>
  )
}
