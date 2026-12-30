import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { Toaster } from 'sonner'
import { HostPlatformProvider, useHostPlatform } from '@/lib/dootask'
import { I18nProvider } from '@/lib/i18n'
import { InsuranceWorkbench } from '@/pages/InsuranceWorkbench'
import './styles.css'

function AppRoot() {
  const { theme } = useHostPlatform()
  return (
    <>
      <InsuranceWorkbench />
      <Toaster position="top-center" theme={theme} richColors closeButton />
    </>
  )
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <I18nProvider>
      <HostPlatformProvider>
        <AppRoot />
      </HostPlatformProvider>
    </I18nProvider>
  </StrictMode>,
)
