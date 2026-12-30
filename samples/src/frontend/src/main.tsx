import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { Toaster } from 'sonner'
import { HostPlatformProvider } from '@/lib/dootask'
import { LocaleProvider } from '@/lib/i18n'
import { PublicConfirmationPage } from '@/pages/PublicConfirmationPage'
import { SamplesWorkbench } from '@/pages/SamplesWorkbench'
import './styles.css'

function detectPublicToken(): string | null {
  if (typeof window === 'undefined') return null
  const sp = new URLSearchParams(window.location.search)
  const qToken = sp.get('public_token')?.trim()
  if (qToken) return qToken
  const match = window.location.pathname.match(/\/confirm\/([^/?#]+)/)
  if (match && match[1]) return decodeURIComponent(match[1])
  return null
}

function RootApp() {
  const publicToken = detectPublicToken()
  if (publicToken) {
    return (
      <LocaleProvider>
        <PublicConfirmationPage token={publicToken} />
      </LocaleProvider>
    )
  }
  return (
    <LocaleProvider>
      <HostPlatformProvider>
        <SamplesWorkbench />
        <Toaster position="top-center" richColors />
      </HostPlatformProvider>
    </LocaleProvider>
  )
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <RootApp />
  </StrictMode>,
)
