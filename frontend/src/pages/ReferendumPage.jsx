import { useCallback, useEffect, useRef, useState } from 'react'
import { Link, useParams, useSearchParams } from 'react-router-dom'
import { ApiError, getReferendumDetails } from '../api.js'
import VotingSection from '../components/VotingSection.jsx'
import { getStatusMeta } from '../statusMeta.js'
import { useAuth } from '../useAuth.js'

function ChainOkIcon() {
  return (
    <svg width="14" height="14" viewBox="0 0 16 16" fill="none" aria-hidden="true">
      <path
        d="M3 8.5l3 3 7-7"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  )
}

function ChainErrIcon() {
  return (
    <svg width="14" height="14" viewBox="0 0 16 16" fill="none" aria-hidden="true">
      <circle cx="8" cy="8" r="6.5" stroke="currentColor" strokeWidth="1.6" />
      <path
        d="M8 4.8v3.8"
        stroke="currentColor"
        strokeWidth="1.6"
        strokeLinecap="round"
      />
      <circle cx="8" cy="11.2" r="0.9" fill="currentColor" />
    </svg>
  )
}

function ErrorIcon() {
  return (
    <svg
      className="callout__icon"
      width="24"
      height="24"
      viewBox="0 0 24 24"
      fill="none"
      aria-hidden="true"
    >
      <circle cx="12" cy="12" r="10" stroke="#9F1D14" strokeWidth="2" />
      <path d="M12 7v6" stroke="#9F1D14" strokeWidth="2" strokeLinecap="round" />
      <circle cx="12" cy="16.5" r="1.2" fill="#9F1D14" />
    </svg>
  )
}

function NonOpenSummary({ referendum, isCommission }) {
  if (referendum.status === 'KEY_CEREMONY') {
    return (
      <div className="card card--lg">
        <h2 className="section-title">Ceremonia kluczy w toku</h2>
        <p className="muted note-inline">
          Głosowanie zostanie otwarte automatycznie po pobraniu wszystkich
          udziałów klucza przez komisję ({referendum.claimedShares} z{' '}
          {referendum.tallySharesTotal}).
        </p>
        {isCommission ? (
          <div>
            <Link to="/commission" className="btn btn--primary">
              Przejdź do panelu komisji
            </Link>
          </div>
        ) : null}
      </div>
    )
  }

  if (referendum.status === 'CLOSED') {
    return (
      <div className="card card--lg">
        <h2 className="section-title">
          Głosowanie zamknięte — oczekiwanie na liczenie
        </h2>
        <p className="muted note-inline">
          Urna jest zamknięta. Wyniki zostaną odszyfrowane po dostarczeniu
          wymaganej liczby udziałów komisji ({referendum.submittedShares} z{' '}
          {referendum.tallyThreshold}).
        </p>
        {isCommission ? (
          <div>
            <Link to="/commission" className="btn btn--primary">
              Przejdź do panelu komisji
            </Link>
          </div>
        ) : null}
      </div>
    )
  }

  return (
    <div className="card card--lg">
      <div className="row row--between">
        <h2 className="section-title">Wyniki głosowania</h2>
        <Link to={`/verify?id=${referendum.id}`} className="btn btn--secondary btn--sm">
          Sprawdź swój głos →
        </Link>
      </div>
      <p className="muted note-inline">
        Głosowanie zostało zakończone i policzone (łączna liczba kart w
        rejestrze: {referendum.blocks?.length ?? 0}). Szczegółowy wykres wyników
        i panel audytu zostaną rozbudowane w kolejnym kroku.
      </p>
    </div>
  )
}

export default function ReferendumPage() {
  const { id } = useParams()
  const [searchParams] = useSearchParams()
  const { user, hasRole } = useAuth()
  const isCommission = hasRole('COMMISSION')

  const [referendum, setReferendum] = useState(null)
  const [loadState, setLoadState] = useState({
    status: 'loading',
    error: null,
    notFound: false,
  })
  const [reloadCount, setReloadCount] = useState(0)
  const [activeTab, setActiveTab] = useState(() =>
    searchParams.get('tab') === 'ledger' ? 'ledger' : 'main',
  )

  const mainTabRef = useRef(null)
  const ledgerTabRef = useRef(null)
  const mainPanelRef = useRef(null)
  const ledgerPanelRef = useRef(null)

  useEffect(() => {
    const controller = new AbortController()

    getReferendumDetails(id, { signal: controller.signal })
      .then((data) => {
        setReferendum(data)
        setLoadState({ status: 'ready', error: null, notFound: false })
      })
      .catch((err) => {
        if (controller.signal.aborted) return
        setLoadState({
          status: 'error',
          error:
            err instanceof Error
              ? err.message
              : 'Nie udało się pobrać danych referendum.',
          notFound: err instanceof ApiError && err.status === 404,
        })
      })

    return () => controller.abort()
  }, [id, reloadCount])

  const triggerReload = useCallback(() => {
    setReloadCount((n) => n + 1)
  }, [])

  // Sync hidden="until-found" on inactive tab panels for browser Find-in-Page support
  useEffect(() => {
    const panels = [
      { key: 'main', el: mainPanelRef.current },
      { key: 'ledger', el: ledgerPanelRef.current },
    ]
    const cleanups = []
    for (const { key, el } of panels) {
      if (!el) continue
      if (activeTab === key) {
        el.removeAttribute('hidden')
      } else {
        el.setAttribute('hidden', 'until-found')
      }
      const onBeforeMatch = () => setActiveTab(key)
      el.addEventListener('beforematch', onBeforeMatch)
      cleanups.push(() => el.removeEventListener('beforematch', onBeforeMatch))
    }
    return () => cleanups.forEach((fn) => fn())
  }, [activeTab, loadState.status])

  function selectTab(tabKey, moveFocus = false) {
    setActiveTab(tabKey)
    const targetRef = tabKey === 'ledger' ? ledgerTabRef : mainTabRef
    if (targetRef.current) {
      if (moveFocus) targetRef.current.focus()
      targetRef.current.scrollIntoView({ block: 'nearest', inline: 'nearest' })
    }
  }

  function handleTabKeyDown(event, currentKey) {
    const keys = ['main', 'ledger']
    const idx = keys.indexOf(currentKey)
    let nextIdx = null
    if (event.key === 'ArrowRight') nextIdx = (idx + 1) % keys.length
    else if (event.key === 'ArrowLeft')
      nextIdx = (idx - 1 + keys.length) % keys.length
    else if (event.key === 'Home') nextIdx = 0
    else if (event.key === 'End') nextIdx = keys.length - 1

    if (nextIdx !== null) {
      event.preventDefault()
      selectTab(keys[nextIdx], true)
    }
  }

  const isLoading =
    loadState.status === 'loading' ||
    (loadState.status === 'ready' &&
      referendum &&
      String(referendum.id) !== String(id))

  if (isLoading) {
    return (
      <section className="stack" aria-busy="true" aria-label="Ładowanie referendum">
        <div className="skeleton skeleton--pill" />
        <div className="skeleton skeleton--heading" />
        <div className="skeleton skeleton--text" />
        <div className="skeleton skeleton--card" />
      </section>
    )
  }

  if (loadState.status === 'error' || !referendum) {
    return (
      <section className="card card--lg card--err" role="alert">
        <div className="callout callout--err callout--plain">
          <ErrorIcon />
          <div className="callout__body">
            <h1 className="callout__title">
              {loadState.notFound
                ? `Nie znaleziono referendum #${id}`
                : 'Nie udało się wczytać szczegółów referendum'}
            </h1>
            <p className="callout__text">
              {loadState.notFound
                ? 'Referendum o podanym identyfikatorze nie istnieje.'
                : `Wystąpił błąd połączenia z serwerem (${loadState.error}).`}
            </p>
          </div>
        </div>
        <div className="row">
          {!loadState.notFound ? (
            <button
              type="button"
              className="btn btn--primary"
              onClick={() => {
                setLoadState({ status: 'loading', error: null, notFound: false })
                triggerReload()
              }}
            >
              Spróbuj ponownie
            </button>
          ) : null}
          <Link to="/" className="btn btn--secondary">
            Wróć do listy referendów
          </Link>
        </div>
      </section>
    )
  }

  const statusMeta = getStatusMeta(referendum.status)
  const blockCount = Array.isArray(referendum.blocks)
    ? referendum.blocks.length
    : 0
  const mainTabLabel = referendum.status === 'OPEN' ? 'Głosowanie' : 'Wyniki'

  return (
    <>
      <nav className="breadcrumb" aria-label="Ścieżka">
        <Link to="/">Referenda</Link>
        <span aria-hidden="true">/</span>
        <span>{referendum.title}</span>
      </nav>

      <header className="stack ref-header">
        <div className="row ref-header__pills">
          <span className={`pill ${statusMeta.badgeClass}`}>
            {statusMeta.showDot ? (
              <span className="pill__dot" aria-hidden="true" />
            ) : null}
            {statusMeta.label}
          </span>

          {referendum.chainValid ? (
            <span className="pill pill--ok">
              <ChainOkIcon />
              Rejestr zweryfikowany
            </span>
          ) : (
            <span className="pill pill--err">
              <ChainErrIcon />
              Naruszenie integralności rejestru
            </span>
          )}

          <span className="pill pill--neutral">
            Próg odszyfrowania: {referendum.tallyThreshold} z{' '}
            {referendum.tallySharesTotal}
          </span>
        </div>

        <h1 className="page-title">{referendum.title}</h1>
        <p className="page-subtitle">{referendum.question}</p>
      </header>

      {!referendum.chainValid ? (
        <div className="callout callout--err" role="alert">
          <div className="callout__body">
            <p className="callout__title">
              Wykryto naruszenie integralności publicznego rejestru głosów
            </p>
            <p className="callout__text">
              Automatyczny audyt kryptograficzny wykazał niespójność pomiędzy
              kolejnymi blokami rejestru. Wyników tego referendum nie należy
              uznawać za wiarygodne.
            </p>
          </div>
        </div>
      ) : null}

      <div className="tabs">
        <div
          className="tablist"
          role="tablist"
          aria-label="Sekcje referendum"
        >
          <button
            ref={mainTabRef}
            type="button"
            role="tab"
            id="tab-main"
            className="tab"
            aria-selected={activeTab === 'main'}
            tabIndex={activeTab === 'main' ? 0 : -1}
            onClick={() => selectTab('main')}
            onKeyDown={(e) => handleTabKeyDown(e, 'main')}
          >
            {mainTabLabel}
          </button>

          <button
            ref={ledgerTabRef}
            type="button"
            role="tab"
            id="tab-ledger"
            className="tab"
            aria-selected={activeTab === 'ledger'}
            tabIndex={activeTab === 'ledger' ? 0 : -1}
            onClick={() => selectTab('ledger')}
            onKeyDown={(e) => handleTabKeyDown(e, 'ledger')}
          >
            Rejestr głosów <span className="tab__count">{blockCount}</span>
          </button>
        </div>

        <div className="tabpanels">
          <div
            ref={mainPanelRef}
            role="tabpanel"
            aria-labelledby="tab-main"
            hidden={activeTab !== 'main'}
          >
            <div className="tabpanel__inner">
              {referendum.status === 'OPEN' ? (
                <VotingSection
                  key={`${referendum.id}-${user?.sub || 'guest'}`}
                  referendum={referendum}
                  onReferendumUpdated={triggerReload}
                />
              ) : (
                <NonOpenSummary
                  referendum={referendum}
                  isCommission={isCommission}
                />
              )}
            </div>
          </div>

          <div
            ref={ledgerPanelRef}
            role="tabpanel"
            aria-labelledby="tab-ledger"
            hidden={activeTab !== 'ledger'}
          >
            <div className="tabpanel__inner">
              <div className="card card--lg">
                <div className="row row--between">
                  <h2 className="section-title">Rejestr głosów</h2>
                  <Link
                    to={`/verify?id=${referendum.id}`}
                    className="btn btn--secondary btn--sm"
                  >
                    Sprawdź swój głos →
                  </Link>
                </div>
                <p className="muted note-inline">
                  Liczba zapisanych bloków w łańcuchu:{' '}
                  <strong>{blockCount}</strong> (indeksowane od{' '}
                  <code className="mono">#0</code>). Pełna tabela bloków i
                  klucze publiczne do audytu zostaną dodane w Kroku 6.
                </p>
              </div>
            </div>
          </div>
        </div>
      </div>
    </>
  )
}
