import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { Toaster } from 'sonner'
import App from './App'
import { HostProvider } from './lib/dootask'
import { I18nProvider } from './lib/i18n'
import './styles.css'

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <I18nProvider>
      <HostProvider>
        <App />
        <Toaster position="top-center" richColors />
      </HostProvider>
    </I18nProvider>
  </StrictMode>,
)
