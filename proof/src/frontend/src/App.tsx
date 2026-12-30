import { Toaster } from 'sonner'
import { HostProvider, useHost } from '@/lib/dootask'
import { I18nProvider } from '@/lib/i18n'
import { PublicSharePage } from '@/pages/PublicSharePage'
import { WorkspacePage } from '@/pages/WorkspacePage'

function AppRouter() {
  const { theme } = useHost()
  const path = window.location.pathname
  const shareMatch = path.match(/\/share\/([^/]+)\/?$/)

  return (
    <>
      {shareMatch ? (
        <PublicSharePage token={decodeURIComponent(shareMatch[1])} />
      ) : (
        <WorkspacePage />
      )}
      <Toaster theme={theme} position="top-center" richColors />
    </>
  )
}

export function App() {
  return (
    <I18nProvider>
      <HostProvider>
        <AppRouter />
      </HostProvider>
    </I18nProvider>
  )
}

export default App
