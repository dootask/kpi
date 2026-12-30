import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { Toaster } from 'sonner'
import { App } from '@/App'
import { DooTaskProvider, useDooTask } from '@/lib/dootask'
import { parsePublicRoute } from '@/lib/embed'
import './styles.css'

const isPublicPage =
  typeof window !== 'undefined' &&
  parsePublicRoute(window.location.pathname) !== null

function AppToaster() {
  const { hosted, theme } = useDooTask()
  if (hosted) return null
  return <Toaster position="top-center" theme={theme} richColors closeButton />
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <DooTaskProvider skipHost={isPublicPage}>
      <App />
      <AppToaster />
    </DooTaskProvider>
  </StrictMode>,
)
