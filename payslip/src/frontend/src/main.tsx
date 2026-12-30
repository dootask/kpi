import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './styles.css'
import { AppShell } from '#/components/app-shell'
import { PayslipPage } from '#/pages/payslip-page'

const rootEl = document.getElementById('root')
if (rootEl) {
  createRoot(rootEl).render(
    <StrictMode>
      <AppShell>
        <PayslipPage />
      </AppShell>
    </StrictMode>,
  )
}
