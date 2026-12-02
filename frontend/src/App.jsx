import { Link, Route, Routes, useParams } from 'react-router-dom'
import Layout from './components/Layout.jsx'

function StubPage({ title, description, badge, badgeVariant = 'pill--neutral' }) {
  return (
    <section className="stack">
      <div className="page-head">
        <div className="page-head__copy">
          {badge ? (
            <div className="row">
              <span className={`pill ${badgeVariant}`}>{badge}</span>
            </div>
          ) : null}
          <h1 className="page-title">{title}</h1>
          <p className="page-subtitle">{description}</p>
        </div>
      </div>
    </section>
  )
}

function ReferendumStub() {
  const { id } = useParams()
  return (
    <StubPage
      title={`Referendum #${id}`}
      description="Widok szczegółów referendum, głosowania i rejestru głosów."
    />
  )
}

function NotFoundPage() {
  return (
    <section className="card card--lg">
      <h1 className="page-title">Nie znaleziono strony</h1>
      <p className="page-subtitle">
        Podany adres nie odpowiada żadnej stronie w aplikacji e-Referendum.
      </p>
      <div className="row">
        <Link className="btn btn--secondary" to="/">
          Wróć do listy referendów
        </Link>
      </div>
    </section>
  )
}

export default function App() {
  return (
    <Routes>
      <Route element={<Layout />}>
        <Route
          path="/"
          element={
            <StubPage
              title="Referenda"
              description="Lista publicznych referendów oraz ich aktualny status."
            />
          }
        />
        <Route path="/referendums/:id" element={<ReferendumStub />} />
        <Route
          path="/verify"
          element={
            <StubPage
              title="Sprawdź swój głos"
              description="Weryfikacja obecności głosu w publicznym rejestrze kryptograficznym."
            />
          }
        />
        <Route
          path="/admin"
          element={
            <StubPage
              title="Panel administratora"
              description="Tworzenie referendów i zarządzanie cyklem głosowania."
              badge="ADMIN"
              badgeVariant="pill--admin"
            />
          }
        />
        <Route
          path="/commission"
          element={
            <StubPage
              title="Panel komisji"
              description="Ceremonia kluczy i progowe odszyfrowanie wyników."
              badge="COMMISSION"
              badgeVariant="pill--commission"
            />
          }
        />
        <Route
          path="/about"
          element={
            <StubPage
              title="O projekcie i nota akademicka"
              description="Dokumentacja architektury bezpieczeństwa i zestaw kont testowych."
            />
          }
        />
        <Route
          path="/auth/callback"
          element={
            <StubPage
              title="Kończenie logowania"
              description="Obsługa powrotu z dostawcy tożsamości Keycloak (OIDC + PKCE)."
            />
          }
        />
        <Route path="*" element={<NotFoundPage />} />
      </Route>
    </Routes>
  )
}
