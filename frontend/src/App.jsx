import { Link, Route, Routes, useLocation } from 'react-router-dom'
import Layout from './components/Layout.jsx'
import AboutPage from './pages/AboutPage.jsx'
import AdminPage from './pages/AdminPage.jsx'
import AuthCallbackPage from './pages/AuthCallbackPage.jsx'
import CommissionPage from './pages/CommissionPage.jsx'
import HomePage from './pages/HomePage.jsx'
import ReferendumPage from './pages/ReferendumPage.jsx'
import VerifyPage from './pages/VerifyPage.jsx'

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

function VerifyRoute() {
  const { key } = useLocation()
  return <VerifyPage key={key} />
}

export default function App() {
  return (
    <Routes>
      <Route element={<Layout />}>
        <Route path="/" element={<HomePage />} />
        <Route path="/referendums/:id" element={<ReferendumPage />} />
        <Route path="/verify" element={<VerifyRoute />} />
        <Route path="/admin" element={<AdminPage />} />
        <Route path="/commission" element={<CommissionPage />} />
        <Route path="/about" element={<AboutPage />} />
        <Route path="/auth/callback" element={<AuthCallbackPage />} />
        <Route path="*" element={<NotFoundPage />} />
      </Route>
    </Routes>
  )
}
