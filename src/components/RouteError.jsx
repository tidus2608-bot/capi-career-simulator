import React from 'react'
import { isRouteErrorResponse, useRouteError } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import Button from './Button.jsx'
import NotFound from './scenes/NotFound.jsx'

/** Router-level errorElement: friendly page instead of the developer error screen. */
export default function RouteError() {
  const error = useRouteError()
  const { t } = useTranslation()

  if (isRouteErrorResponse(error) && error.status === 404) return <NotFound />

  console.error('Route error:', error)
  return (
    <main className="error-boundary-shell">
      <div className="error-boundary-card">
        <div className="mono error-boundary-fault">{t('error_boundary.system_fault')}</div>
        <h1 className="error-boundary-title">{t('error_boundary.title')}</h1>
        <p className="error-boundary-body">{t('error_boundary.body')}</p>
        <div className="error-boundary-actions">
          <Button
            variant="solid"
            active
            onClick={() => window.location.reload()}
            className="error-boundary-btn"
          >
            {t('error_boundary.btn_restart')}
          </Button>
        </div>
      </div>
    </main>
  )
}
