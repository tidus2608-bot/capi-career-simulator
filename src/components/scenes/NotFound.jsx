import React from 'react'
import { useTranslation } from 'react-i18next'
import Button from '../Button.jsx'

/**
 * Shown for unknown URLs (catch-all route) and, via RouteError, for routing
 * errors, so visitors never see React Router's developer error page.
 */
export default function NotFound() {
  const { t } = useTranslation()
  return (
    <main className="error-boundary-shell">
      <div className="error-boundary-card">
        <div className="mono error-boundary-fault">{t('not_found.code')}</div>
        <h1 className="error-boundary-title">{t('not_found.title')}</h1>
        <p className="error-boundary-body">{t('not_found.body')}</p>
        <div className="error-boundary-actions">
          <Button
            variant="solid"
            active
            onClick={() => {
              window.location.href = '/'
            }}
            className="error-boundary-btn"
          >
            {t('not_found.btn_home')}
          </Button>
        </div>
      </div>
    </main>
  )
}
