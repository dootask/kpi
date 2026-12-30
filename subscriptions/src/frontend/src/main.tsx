import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { Toaster } from 'sonner'
import { DooTaskProvider, useDooTask } from '@/lib/dootask'
import { LocaleProvider } from '@/lib/i18n'
import { SubscriptionsWorkbench } from '@/pages/SubscriptionsWorkbench'
import './styles.css'

function AppRoot() {
  const { theme } = useDooTask()
  return (
    <>
      <SubscriptionsWorkbench />
      <Toaster
        theme={theme}
        position="top-center"
        offset={56}
        richColors
        closeButton={false}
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
