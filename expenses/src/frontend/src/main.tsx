import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { Toaster } from 'sonner'
import { DooTaskProvider, useDooTask } from '@/lib/dootask'
import { LocaleProvider } from '@/lib/i18n'
import { ExpensesWorkbench } from '@/pages/ExpensesWorkbench'
import './styles.css'

function RootApp() {
  const { theme } = useDooTask()
  return (
    <>
      <ExpensesWorkbench />
      <Toaster
        position="top-center"
        richColors
        theme={theme}
        toastOptions={{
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
        <RootApp />
      </DooTaskProvider>
    </LocaleProvider>
  </StrictMode>,
)
