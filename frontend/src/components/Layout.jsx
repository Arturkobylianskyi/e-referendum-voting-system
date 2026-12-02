import { Link, NavLink, Outlet } from 'react-router-dom'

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

export default function Layout() {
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
            </ul>
          </nav>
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
