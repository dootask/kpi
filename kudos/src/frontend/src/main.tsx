import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { Toaster } from 'sonner'
import { DooTaskProvider, useDooTask } from '@/lib/dootask'
import { KudosWorkbench } from '@/pages/KudosWorkbench'
import './styles.css'

function AppShell() {
  const { theme } = useDooTask()
  return (
    <>
      <KudosWorkbench />
      <Toaster
        position="top-center"
        theme={theme}
        richColors
        closeButton
        toastOptions={{
          style: {
            borderRadius: '12px',
            marginTop: 'var(--overlay-top, 0px)',
          },
        }}
      />
    </>
  )
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <DooTaskProvider>
      <AppShell />
    </DooTaskProvider>
  </StrictMode>,
)
