import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { Toaster } from 'sonner'
import { DooTaskProvider, useDooTask } from '@/lib/dootask'
import { LocaleProvider } from '@/lib/i18n'
import { SiteLogWorkbench } from '@/pages/SiteLogWorkbench'
import '@/styles.css'

function RootApp() {
  const { hosted, theme } = useDooTask()
  return (
    <>
      <SiteLogWorkbench />
      {!hosted && <Toaster theme={theme} position="top-center" richColors />}
    </>
  )
}

const el = document.getElementById('root')
if (el) {
  createRoot(el).render(
    <StrictMode>
      <LocaleProvider>
        <DooTaskProvider>
          <RootApp />
        </DooTaskProvider>
      </LocaleProvider>
    </StrictMode>,
  )
}
