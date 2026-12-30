import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { Toaster } from 'sonner'
import { DooTaskProvider, useDooTask } from '@/lib/dootask'
import { I18nProvider } from '@/lib/i18n'
import { SealsWorkbench } from '@/pages/SealsWorkbench'
import './styles.css'

function AppToaster() {
  const { theme } = useDooTask()
  return (
    <Toaster
      position="top-center"
      theme={theme}
      richColors
      closeButton
      toastOptions={{
        style: {
          marginTop: 'var(--overlay-top, 0px)',
        },
      }}
    />
  )
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <I18nProvider>
      <DooTaskProvider>
        <SealsWorkbench />
        <AppToaster />
      </DooTaskProvider>
    </I18nProvider>
  </StrictMode>,
)
