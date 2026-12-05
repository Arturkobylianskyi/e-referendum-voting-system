import { Link } from 'react-router-dom'
import { getPrimaryRoleMeta } from '../auth.js'
import { useAuth } from '../useAuth.js'

function ForbiddenIcon() {
  return (
    <svg width="44" height="44" viewBox="0 0 40 40" fill="none" aria-hidden="true">
      <circle cx="20" cy="20" r="19" fill="#FBE3E1" />
      <circle cx="20" cy="20" r="9" stroke="#9F1D14" strokeWidth="2.2" />
      <path
        d="M13.6 26.4l12.8-12.8"
        stroke="#9F1D14"
        strokeWidth="2.2"
        strokeLinecap="round"
      />
    </svg>
  )
}

export default function AccessDeniedCard({
  title,
  description,
  returnPath,
  loginLabel = 'Zaloguj się',
}) {
  const { user, isAuthenticated, login } = useAuth()
  const roleMeta = user ? getPrimaryRoleMeta(user.roles) : null

  return (
    <section className="card card--lg card--err access-denied-card">
      <ForbiddenIcon />
      <div className="row ref-header__pills">
        <span className="pill pill--err">Brak uprawnień (403)</span>
        <span
          className={`pill ${roleMeta ? roleMeta.badgeClass : 'pill--neutral'}`}
        >
          Aktualna rola: {roleMeta ? roleMeta.label : 'Gość'}
        </span>
      </div>
      <h1 className="page-title access-denied-card__title">{title}</h1>
      <p className="muted access-denied-card__text">{description}</p>
      <div className="row access-denied-card__actions">
        <Link to="/" className="btn btn--secondary">
          Wróć do listy referendów
        </Link>
        {!isAuthenticated ? (
          <button
            type="button"
            className="btn btn--primary"
            onClick={() => login(returnPath)}
          >
            {loginLabel}
          </button>
        ) : null}
      </div>
    </section>
  )
}
