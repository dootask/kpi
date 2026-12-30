import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { Toaster } from 'sonner'
import { DooTaskProvider, useDooTask } from '@/lib/dootask'
import { LocaleProvider } from '@/lib/i18n'
import { FleetWorkbench } from '@/pages/FleetWorkbench'
import './styles.css'

function AppRoot() {
  const { theme } = useDooTask()
  return (
    <>
      <FleetWorkbench />
      <Toaster
        theme={theme}
        position="top-center"
        richColors
        toastOptions={{
          duration: 2800,
          style: {
            marginTop: 'var(--overlay-top, 0px)',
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
