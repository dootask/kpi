import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { Toaster } from 'sonner'
import { DooTaskProvider, useDooTask } from '@/lib/dootask'
import { LocaleProvider } from '@/lib/i18n'
import { OnboardingWorkbench } from '@/pages/OnboardingWorkbench'
import '@/styles.css'

function AppToaster() {
  const { theme } = useDooTask()
  return (
    <Toaster
      position="bottom-center"
      theme={theme}
      richColors
      toastOptions={{
        style: {
          marginBottom: 'var(--safe-bottom)',
        },
      }}
    />
  )
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <LocaleProvider>
      <DooTaskProvider>
        <OnboardingWorkbench />
        <AppToaster />
      </DooTaskProvider>
    </LocaleProvider>
  </StrictMode>,
)
