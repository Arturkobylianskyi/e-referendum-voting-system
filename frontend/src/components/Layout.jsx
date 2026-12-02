import { useRef } from 'react'
import { Link, NavLink, Outlet, useLocation } from 'react-router-dom'
import { getInitials, getPrimaryRoleMeta } from '../auth.js'
import { useAuth } from '../useAuth.js'

const SUPPORTS_NATIVE_POPOVER =
  typeof HTMLElement !== 'undefined' &&
  Object.hasOwn(HTMLElement.prototype, 'popover')

function BrandLogo() {
  return (
    <svg
      width="28"
      height="28"
      viewBox="0 0 14 14"
      fill="none"
      shapeRendering="crispEdges"
      aria-hidden="true"
    >
      <path d="M2 2h7v3h3v7h-1v1H2v-1H1V3h1V2Z" fill="#1D4ED8" />
      <path
        d="M8 6h2v1H9v1H8v1H7v1H6v1H5v-1H4V9H3V7h1v1h1v1h1V8h1V7h1V6Z"
        fill="#FFFFFF"
      />
      <rect x="10" y="2" width="2" height="2" fill="#15171C" />
      <rect x="12" y="0" width="2" height="2" fill="#1D4ED8" />
    </svg>
  )
}

function ChevronDownIcon({ className }) {
  return (
    <svg
      width="14"
      height="14"
      viewBox="0 0 16 16"
      fill="none"
      aria-hidden="true"
      className={className}
    >
      <path
        d="M4 6l4 4 4-4"
        stroke="currentColor"
        strokeWidth="1.8"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  )
}

function toggleFallbackPopover(ref, action = 'toggle') {
  const el = ref.current
  if (!el || SUPPORTS_NATIVE_POPOVER) return
  if (action === 'hide') el.classList.remove(':popover-open')
  else el.classList.toggle(':popover-open')
}

function closePopover(ref) {
  const el = ref.current
  if (!el) return
  if (SUPPORTS_NATIVE_POPOVER && typeof el.hidePopover === 'function') {
    try {
      el.hidePopover()
    } catch {
      // Popover already closed
    }
  } else {
    el.classList.remove(':popover-open')
  }
}

export default function Layout() {
  const { user, isAuthenticated, isLoading, hasRole, login, logout } = useAuth()
  const location = useLocation()
  const userMenuPopoverRef = useRef(null)

  const isAdmin = hasRole('ADMIN')
  const isCommission = hasRole('COMMISSION')
  const roleMeta = user ? getPrimaryRoleMeta(user.roles) : null
  const currentPath = `${location.pathname}${location.search}${location.hash}`

  return (
    <>
      <div
        className="academic-bar"
        role="region"
        aria-label="Informacja o prototypie akademickim"
      >
        <div className="academic-bar__inner">
          <p className="academic-bar__text">
            <span className="academic-bar__dot" aria-hidden="true" />
            <span>
              <strong>Prototyp akademicki (praca dyplomowa)</strong> — nie jest
              oficjalnym państwowym serwisem głosowania online i nie gromadzi
              prawdziwych danych osobowych.
            </span>
          </p>
          <NavLink className="academic-bar__link" to="/about">
            O projekcie
          </NavLink>
        </div>
      </div>

      <header className="site-header">
        <div className="site-header__inner">
          <Link className="brand" to="/">
            <BrandLogo />
            <span className="brand__name">e-Referendum</span>
            <span className="brand__badge">DEMO</span>
          </Link>

          <nav className="site-nav" aria-label="Nawigacja główna">
            <ul className="site-nav__list">
              <li>
                <NavLink className="site-nav__link" to="/" end>
                  Referenda
                </NavLink>
              </li>
              <li>
                <NavLink className="site-nav__link" to="/verify">
                  Sprawdź swój głos
                </NavLink>
              </li>
              {isCommission ? (
                <li>
                  <NavLink className="site-nav__link" to="/commission">
                    Panel komisji
                  </NavLink>
                </li>
              ) : null}
              {isAdmin ? (
                <li>
                  <NavLink className="site-nav__link" to="/admin">
                    Panel administratora
                  </NavLink>
                </li>
              ) : null}
            </ul>
          </nav>

          <div className="header-auth">
            {isAuthenticated && user && roleMeta ? (
              <>
                <button
                  type="button"
                  className="user-menu-btn popover-trigger"
                  popoverTarget="user-menu-popover"
                  onClick={() => toggleFallbackPopover(userMenuPopoverRef)}
                >
                  <span
                    className={`user-avatar${roleMeta.avatarClass ? ` ${roleMeta.avatarClass}` : ''}`}
                    aria-hidden="true"
                  >
                    {getInitials(user.name)}
                  </span>
                  <span className="user-login">{user.username}</span>
                  <span className="visually-hidden">
                    {' '}
                    — menu konta ({roleMeta.label})
                  </span>
                  <ChevronDownIcon className="user-menu__chevron" />
                </button>

                <div
                  id="user-menu-popover"
                  ref={userMenuPopoverRef}
                  popover="auto"
                  className="accounts-popover user-menu-popover"
                >
                  <div className="stack stack--sm">
                    <strong className="user-menu__name">{user.name}</strong>
                    <div className="row">
                      <span className="mono subtle user-menu__username">
                        {user.username}
                      </span>
                      <span
                        className={`pill ${roleMeta.badgeClass} user-menu__pill`}
                      >
                        {roleMeta.label}
                      </span>
                    </div>
                  </div>
                  <div className="divider-top user-menu__actions">
                    <button
                      type="button"
                      className="btn btn--secondary btn--sm btn--full"
                      onClick={() => {
                        closePopover(userMenuPopoverRef)
                        logout()
                      }}
                    >
                      Wyloguj się
                    </button>
                  </div>
                </div>
              </>
            ) : (
              <button
                type="button"
                className="btn btn--primary btn--header-login"
                disabled={isLoading}
                onClick={() => login(currentPath)}
              >
                {isLoading ? 'Sprawdzanie sesji…' : 'Zaloguj się'}
              </button>
            )}
          </div>
        </div>
      </header>

      <main className="page-main">
        <Outlet />
      </main>

      <footer className="site-footer">
        <div className="site-footer__inner">
          <div className="site-footer__top">
            <div className="site-footer__brand">
              <Link className="brand brand--compact" to="/">
                <BrandLogo />
                <span className="brand__name">e-Referendum</span>
                <span className="brand__badge">DEMO</span>
              </Link>
              <p className="site-footer__desc">
                Prototyp akademicki systemu anonimowego głosowania z publiczną
                weryfikacją rejestru głosów.
              </p>
            </div>

            <div className="site-footer__cols">
              <div className="site-footer__col">
                <h2 className="site-footer__heading">Serwis</h2>
                <ul className="site-footer__list">
                  <li>
                    <Link to="/">Referenda</Link>
                  </li>
                  <li>
                    <Link to="/verify">Sprawdź swój głos</Link>
                  </li>
                  {isCommission ? (
                    <li>
                      <Link to="/commission">Panel komisji</Link>
                    </li>
                  ) : null}
                  {isAdmin ? (
                    <li>
                      <Link to="/admin">Panel administratora</Link>
                    </li>
                  ) : null}
                </ul>
              </div>
              <div className="site-footer__col">
                <h2 className="site-footer__heading">Projekt</h2>
                <ul className="site-footer__list">
                  <li>
                    <Link to="/about">O projekcie</Link>
                  </li>
                  <li>
                    <Link to="/about#arch-heading">
                      Architektura bezpieczeństwa
                    </Link>
                  </li>
                  <li>
                    <Link to="/about#konta-testowe">Konta testowe</Link>
                  </li>
                </ul>
              </div>
            </div>
          </div>

          <div className="site-footer__bottom">
            <span>
              © 2026 e-Referendum · Prototyp pracy dyplomowej (nie zbiera
              prawdziwych danych osobowych)
            </span>
            <span className="mono">
              Protokół FOO · OIDC + PKCE · Rejestr kryptograficzny
            </span>
          </div>
        </div>
      </footer>
    </>
  )
}
