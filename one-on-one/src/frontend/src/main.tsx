import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { Toaster } from 'sonner'
import { HostProvider, useHost } from '@/lib/dootask'
import { LocaleProvider } from '@/lib/i18n'
import { OneOnOneWorkbench } from '@/pages/OneOnOneWorkbench'
import './styles.css'

function AppRoot() {
  const { theme } = useHost()
  return (
    <>
      <OneOnOneWorkbench />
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

const rootEl = document.getElementById('root')
if (rootEl) {
  createRoot(rootEl).render(
    <StrictMode>
      <LocaleProvider>
        <HostProvider>
          <AppRoot />
        </HostProvider>
      </LocaleProvider>
    </StrictMode>,
  )
}
