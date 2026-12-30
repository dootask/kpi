import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { Toaster } from 'sonner'
import { HostProvider, useHost } from '@/lib/dootask'
import { I18nProvider } from '@/lib/i18n'
import { TimerProvider } from '@/lib/timer-store'
import { PublicSnippetPage } from '@/pages/PublicSnippetPage'
import { ToolboxAppPage } from '@/pages/ToolboxAppPage'
import './styles.css'

function extractPublicSnippetToken(pathname: string): string | null {
  const m = pathname.match(/(?:^|\/apps\/toolbox)\/s\/([^/?#]+)/)
  return m ? decodeURIComponent(m[1]) : null
}

function StandaloneToaster() {
  const { hosted, theme } = useHost()
  if (hosted) return null
  return <Toaster position="top-center" theme={theme} richColors />
}

function App() {
  const publicToken = extractPublicSnippetToken(window.location.pathname)
  if (publicToken) {
    return (
      <HostProvider skipHost>
        <I18nProvider>
          <PublicSnippetPage token={publicToken} />
          <StandaloneToaster />
        </I18nProvider>
      </HostProvider>
    )
  }
  return (
    <HostProvider>
      <I18nProvider>
        <TimerProvider>
          <ToolboxAppPage />
          <StandaloneToaster />
        </TimerProvider>
      </I18nProvider>
    </HostProvider>
  )
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
)
