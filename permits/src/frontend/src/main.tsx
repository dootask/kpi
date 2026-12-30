import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { Toaster } from 'sonner'
import { DooTaskProvider, useDooTask } from '@/lib/dootask'
import { LocaleProvider } from '@/lib/i18n'
import PermitsWorkbench from '@/pages/PermitsWorkbench'
import '@/styles.css'

function AppRoot() {
  const { theme } = useDooTask()
  return (
    <>
      <PermitsWorkbench />
      <Toaster theme={theme} position="top-center" richColors />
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
