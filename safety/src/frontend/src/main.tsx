import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { Toaster } from 'sonner'
import { DooTaskProvider, useDooTask } from '@/lib/dootask'
import { LocaleProvider } from '@/lib/i18n'
import SafetyWorkspace from '@/pages/SafetyWorkspace'
import './styles.css'

function AppRoot() {
  const { theme } = useDooTask()
  return (
    <>
      <SafetyWorkspace />
      <Toaster
        theme={theme}
        position="top-center"
        richColors
        toastOptions={{
          style: {
            marginTop: 'calc(var(--overlay-top, 0px) + 8px)',
          },
        }}
      />
    </>
  )
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <LocaleProvider>
      <DooTaskProvider>
        <AppRoot />
      </DooTaskProvider>
    </LocaleProvider>
  </StrictMode>,
)
