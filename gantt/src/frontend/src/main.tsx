import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { Toaster } from 'sonner'
import { DooTaskProvider, useDooTask } from '#/lib/dootask'
import { I18nProvider } from '#/lib/i18n'
import { GanttApp } from '#/pages/GanttApp'
import { PublicSharePage } from '#/pages/PublicSharePage'
import './styles.css'

function RootApp() {
  const { theme } = useDooTask()
  const sp = new URLSearchParams(window.location.search)
  const shareToken = sp.get('share')?.trim() || ''
  const embed = sp.get('embed') === '1'
  const hideHeader = sp.get('hideHeader') === '1'

  return (
    <>
      {shareToken ? (
        <PublicSharePage
          token={shareToken}
          embed={embed}
          hideHeader={hideHeader}
        />
      ) : (
        <GanttApp embed={embed} hideHeader={hideHeader} />
      )}
      <Toaster
        position="top-center"
        theme={theme}
        richColors
        closeButton
        toastOptions={{
          style: {
            fontSize: '13px',
            marginTop: 'var(--overlay-top, 0px)',
          },
        }}
      />
    </>
  )
}

const rootEl = document.getElementById('root')
if (rootEl) {
  createRoot(rootEl).render(
    <StrictMode>
      <I18nProvider>
        <DooTaskProvider>
          <RootApp />
        </DooTaskProvider>
      </I18nProvider>
    </StrictMode>,
  )
}
