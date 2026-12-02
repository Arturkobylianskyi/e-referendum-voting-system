import { useEffect, useState } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'
import { exchangeAuthorizationCode } from '../auth.js'
import { useAuth } from '../useAuth.js'

export default function AuthCallbackPage() {
  const [searchParams] = useSearchParams()
  const navigate = useNavigate()
  const { completeLogin, login } = useAuth()

  const code = searchParams.get('code')
  const state = searchParams.get('state')
  const oidcError = searchParams.get('error')
  const oidcErrorDescription = searchParams.get('error_description')

  const paramError = oidcError
    ? `${oidcError}${oidcErrorDescription ? `: ${oidcErrorDescription}` : ''}`
    : !code || !state
      ? 'Missing authorization code or state parameter in callback URL.'
      : null

  const [exchangeError, setExchangeError] = useState(null)

  useEffect(() => {
    if (paramError) return undefined

    let cancelled = false

    exchangeAuthorizationCode({ code, state })
      .then(({ session, returnTo }) => {
        if (cancelled) return
        completeLogin(session)
        navigate(returnTo, { replace: true })
      })
      .catch((err) => {
        if (cancelled) return
        setExchangeError(
          err instanceof Error ? err.message : 'OIDC PKCE token exchange failed',
        )
      })

    return () => {
      cancelled = true
    }
  }, [code, state, paramError, completeLogin, navigate])

  const errorDetail = paramError || exchangeError

  if (errorDetail) {
    return (
      <section className="card card--lg card--err auth-callback" role="alert">
        <svg
          width="44"
          height="44"
          viewBox="0 0 40 40"
          fill="none"
          aria-hidden="true"
        >
          <circle cx="20" cy="20" r="19" fill="#FBE3E1" />
          <path
            d="M20 12v10"
            stroke="#9F1D14"
            strokeWidth="2.6"
            strokeLinecap="round"
          />
          <circle cx="20" cy="27.5" r="1.7" fill="#9F1D14" />
        </svg>

        <div className="stack stack--sm">
          <h1 className="page-title auth-callback__title">
            Nie udało się zakończyć logowania
          </h1>
          <p className="muted auth-callback__text">
            Sesja logowania wygasła, została przerwana lub serwer Keycloak jest
            niedostępny. Spróbuj zalogować się ponownie.
          </p>
        </div>

        <div className="row">
          <button
            type="button"
            className="btn btn--primary"
            onClick={() => login('/')}
          >
            Spróbuj ponownie
          </button>
          <Link to="/" className="btn btn--secondary">
            Na stronę główną
          </Link>
        </div>

        <details className="disclosure">
          <summary>Szczegóły techniczne</summary>
          <div className="disclosure__body">
            <p className="muted mono auth-callback__detail">{errorDetail}</p>
          </div>
        </details>
      </section>
    )
  }

  return (
    <section
      className="card card--lg auth-callback"
      aria-live="polite"
      aria-busy="true"
    >
      <div className="row">
        <span className="spinner spinner--lg" aria-hidden="true" />
        <div className="stack stack--sm">
          <h1 className="page-title auth-callback__title">
            Kończenie logowania przez Keycloak…
          </h1>
          <p className="muted auth-callback__text">
            Trwa weryfikacja sesji i przekierowanie na poprzednią stronę.
          </p>
        </div>
      </div>

      <details className="disclosure">
        <summary>Szczegóły techniczne (OIDC + PKCE)</summary>
        <div className="disclosure__body">
          <p className="muted auth-callback__detail">
            Wymiana jednorazowego kodu autoryzacyjnego (
            <code className="mono">code</code> +{' '}
            <code className="mono">code_verifier</code>) na token JWT w Keycloak
            (<code className="mono">S256</code>).
          </p>
        </div>
      </details>
    </section>
  )
}
