import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { Toaster } from 'sonner'
import { HostPlatformProvider, useHostPlatform } from '@/lib/dootask'
import { LocaleProvider } from '@/lib/i18n'
import FoodCostWorkbench from '@/pages/FoodCostWorkbench'
import '@/styles.css'

function AppRoot() {
  const { theme } = useHostPlatform()
  return (
    <>
      <FoodCostWorkbench />
      <Toaster theme={theme} position="top-center" richColors />
    </>
  )
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <LocaleProvider>
      <HostPlatformProvider>
        <AppRoot />
      </HostPlatformProvider>
    </LocaleProvider>
  </StrictMode>,
)
