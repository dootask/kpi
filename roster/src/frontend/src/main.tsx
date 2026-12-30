import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { Toaster } from 'sonner'
import { DooTaskProvider, useDooTask } from '@/lib/dootask'
import { LocaleProvider } from '@/lib/i18n'
import { RosterWorkbench } from '@/pages/RosterWorkbench'
import '@/styles.css'

function AppRoot() {
  const { theme } = useDooTask()
  return (
    <>
      <RosterWorkbench />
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
