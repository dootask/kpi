import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { Toaster } from 'sonner'
import { DooTaskProvider, useDooTask } from '@/lib/dootask'
import { LocaleProvider } from '@/lib/i18n'
import { ProcurementWorkbench } from '@/pages/ProcurementWorkbench'
import './styles.css'

function AppRoot() {
  const { theme } = useDooTask()
  return (
    <>
      <ProcurementWorkbench />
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
        <DooTaskProvider>
          <AppRoot />
        </DooTaskProvider>
      </LocaleProvider>
    </StrictMode>,
  )
}
