import { useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { getVoterAuthorizationStatus, listReferendums } from '../api.js'
import { getStatusMeta } from '../statusMeta.js'
import { useAuth } from '../useAuth.js'

const SKELETON_ITEMS = [1, 2, 3]
const FILTER_OPTIONS = [
  { key: 'ALL', label: 'Wszystkie' },
  { key: 'OPEN', label: 'Aktywne' },
  { key: 'FINISHED', label: 'Zakończone' },
]
const STATUS_SORT_ORDER = {
  OPEN: 0,
  CLOSED: 1,
  TALLIED: 2,
}

function PlusIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 16 16" fill="none" aria-hidden="true">
      <path
        d="M8 3v10M3 8h10"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
      />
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
      <path
        d="M12 7v6"
        stroke="#9F1D14"
        strokeWidth="2"
        strokeLinecap="round"
      />
      <circle cx="12" cy="16.5" r="1.2" fill="#9F1D14" />
    </svg>
  )
}

function getCardCta(referendum, isCommission) {
  switch (referendum.status) {
    case 'OPEN':
      return {
        to: `/referendums/${referendum.id}`,
        label: 'Głosuj',
        variant: 'btn--primary',
      }
    case 'CLOSED':
      return isCommission
        ? {
            to: '/commission',
            label: 'Przejdź do liczenia',
            variant: 'btn--primary',
          }
        : {
            to: `/referendums/${referendum.id}`,
            label: 'Szczegóły i rejestr',
            variant: 'btn--secondary',
          }
    case 'TALLIED':
      return {
        to: `/referendums/${referendum.id}`,
        label: 'Wyniki i audyt',
        variant: 'btn--secondary',
      }
    default:
      return {
        to: `/referendums/${referendum.id}`,
        label: 'Otwórz',
        variant: 'btn--secondary',
      }
  }
}

export default function HomePage() {
  const { isAuthenticated, hasRole, getValidAccessToken, user } = useAuth()
  const isAdmin = hasRole('ADMIN')
  const isCommission = hasRole('COMMISSION')
  const isVoter = hasRole('VOTER')

  const [referendums, setReferendums] = useState([])
  const [votedIds, setVotedIds] = useState(() => new Set())
  const [loadState, setLoadState] = useState({ status: 'loading', error: null })
  const [reloadCount, setReloadCount] = useState(0)

  const [statusFilter, setStatusFilter] = useState('ALL')
  const [query, setQuery] = useState('')

  useEffect(() => {
    const controller = new AbortController()

    listReferendums({ signal: controller.signal })
      .then((data) => {
        setReferendums(Array.isArray(data) ? data : [])
        setLoadState({ status: 'ready', error: null })
      })
      .catch((err) => {
        if (controller.signal.aborted) return
        setLoadState({
          status: 'error',
          error:
            err instanceof Error
              ? err.message
              : 'Serwer aplikacji jest chwilowo niedostępny.',
        })
      })

    return () => controller.abort()
  }, [reloadCount])

  // Public list hides internal KEY_CEREMONY setup and sorts OPEN referendums first
  const publicReferendums = useMemo(() => {
    return referendums
      .filter((ref) => ref.status !== 'KEY_CEREMONY')
      .sort((a, b) => {
        const orderA = STATUS_SORT_ORDER[a.status] ?? 99
        const orderB = STATUS_SORT_ORDER[b.status] ?? 99
        if (orderA !== orderB) return orderA - orderB
        return Number(a.id) - Number(b.id)
      })
  }, [referendums])

  // Check which OPEN referendums the signed-in voter has already authorized
  useEffect(() => {
    if (!isAuthenticated || !isVoter) return undefined

    const openRefs = publicReferendums.filter((ref) => ref.status === 'OPEN')
    if (openRefs.length === 0) return undefined

    const controller = new AbortController()
    let active = true

    getValidAccessToken()
      .then(async (token) => {
        if (!active || !token) return
        const checks = await Promise.allSettled(
          openRefs.map((ref) =>
            getVoterAuthorizationStatus(ref.id, token, {
              signal: controller.signal,
            }).then((res) => ({ id: ref.id, authorized: Boolean(res?.authorized) })),
          ),
        )
        if (!active || controller.signal.aborted) return

        const nextVoted = new Set()
        for (const check of checks) {
          if (check.status === 'fulfilled' && check.value.authorized) {
            nextVoted.add(check.value.id)
          }
        }
        setVotedIds(nextVoted)
      })
      .catch(() => {
        // Non-blocking: voting page still enforces authorization status
      })

    return () => {
      active = false
      controller.abort()
    }
  }, [isAuthenticated, isVoter, user?.sub, publicReferendums, getValidAccessToken])

  const effectiveVotedIds = isAuthenticated && isVoter ? votedIds : null

  const counts = useMemo(() => {
    let open = 0
    let finished = 0
    for (const ref of publicReferendums) {
      if (ref.status === 'OPEN') open += 1
      else if (ref.status === 'CLOSED' || ref.status === 'TALLIED') finished += 1
    }
    return {
      ALL: publicReferendums.length,
      OPEN: open,
      FINISHED: finished,
    }
  }, [publicReferendums])

  const trimmedQuery = query.trim().toLowerCase()
  const hasActiveFilters = statusFilter !== 'ALL' || trimmedQuery.length > 0

  const filtered = useMemo(() => {
    return publicReferendums.filter((ref) => {
      if (statusFilter === 'OPEN' && ref.status !== 'OPEN') {
        return false
      }
      if (
        statusFilter === 'FINISHED' &&
        ref.status !== 'CLOSED' &&
        ref.status !== 'TALLIED'
      ) {
        return false
      }
      if (trimmedQuery) {
        const hay = `${ref.title ?? ''} ${ref.question ?? ''}`.toLowerCase()
        if (!hay.includes(trimmedQuery)) return false
      }
      return true
    })
  }, [publicReferendums, statusFilter, trimmedQuery])

  function handleRetry() {
    setLoadState({ status: 'loading', error: null })
    setReloadCount((n) => n + 1)
  }

  function resetFilters() {
    setStatusFilter('ALL')
    setQuery('')
  }

  return (
    <>
      <section className="page-head">
        <div className="page-head__copy">
          <h1 className="page-title">Referenda</h1>
          <p className="page-subtitle">
            Przeglądaj referenda, wyszukuj po tytule lub pytaniu i filtruj
            według aktualnego etapu głosowania.
          </p>
        </div>

        {isAdmin || isCommission ? (
          <div className="row">
            {isCommission ? (
              <Link
                to="/commission"
                className={`btn btn--lg ${isAdmin ? 'btn--secondary' : 'btn--primary'}`}
              >
                Zadania komisji
              </Link>
            ) : null}
            {isAdmin ? (
              <Link to="/admin" className="btn btn--primary btn--lg">
                <PlusIcon />
                Utwórz referendum
              </Link>
            ) : null}
          </div>
        ) : null}
      </section>

      <search aria-label="Wyszukiwanie i filtrowanie referendów" className="stack">
        <div className="search-controls search-controls--two">
          <div>
            <label className="visually-hidden" htmlFor="referendum-search">
              Szukaj po tytule lub pytaniu
            </label>
            <input
              id="referendum-search"
              className="input"
              type="search"
              placeholder="Szukaj po tytule lub pytaniu…"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
          </div>

          <div
            className="segmented"
            role="group"
            aria-label="Filtr statusu referendów"
          >
            {FILTER_OPTIONS.map((opt) => (
              <button
                key={opt.key}
                type="button"
                className="segmented__btn"
                aria-pressed={statusFilter === opt.key}
                onClick={() => setStatusFilter(opt.key)}
              >
                {opt.label}{' '}
                <span className="segmented__count">
                  {counts[opt.key] ?? 0}
                </span>
              </button>
            ))}
          </div>
        </div>
      </search>

      <section className="stack" aria-live="polite">
        {loadState.status === 'loading' ? (
          <div
            className="ref-list"
            aria-busy="true"
            aria-label="Ładowanie listy referendów"
          >
            {SKELETON_ITEMS.map((item) => (
              <article key={item} className="card ref-card">
                <div className="ref-card__layout">
                  <div className="ref-card__main">
                    <div className="skeleton skeleton--pill" />
                    <div className="skeleton skeleton--title" />
                    <div className="skeleton skeleton--text" />
                    <div className="row">
                      <div className="skeleton skeleton--meta" />
                    </div>
                  </div>
                  <div className="ref-card__footer">
                    <div className="skeleton skeleton--btn" />
                  </div>
                </div>
              </article>
            ))}
          </div>
        ) : loadState.status === 'error' ? (
          <div className="card card--lg card--err" role="alert">
            <div className="callout callout--err callout--plain">
              <ErrorIcon />
              <div className="callout__body">
                <h2 className="callout__title">
                  Nie udało się wczytać listy referendów
                </h2>
                <p className="callout__text">
                  Serwer aplikacji jest chwilowo niedostępny lub zwrócił błąd (
                  <code className="mono">{loadState.error}</code>). Sprawdź
                  połączenie i spróbuj ponownie.
                </p>
              </div>
            </div>
            <div className="row">
              <button
                type="button"
                className="btn btn--primary"
                onClick={handleRetry}
              >
                Spróbuj ponownie
              </button>
              <Link to="/about" className="btn btn--secondary">
                O projekcie
              </Link>
            </div>
          </div>
        ) : (
          <>
            <div className="row row--between">
              <span className="results-meta__text">
                Wyświetlono <strong>{filtered.length}</strong> z{' '}
                {publicReferendums.length} referendów
              </span>
              {hasActiveFilters ? (
                <button
                  type="button"
                  className="btn btn--ghost btn--sm btn--ghost-accent"
                  onClick={resetFilters}
                >
                  Wyczyść filtry
                </button>
              ) : null}
            </div>

            {filtered.length === 0 ? (
              <div className="card card--lg card--dashed card--align-start">
                <h2 className="card-title">
                  {hasActiveFilters
                    ? 'Brak referendów dla wybranych filtrów'
                    : 'Nie utworzono jeszcze żadnych referendów'}
                </h2>
                <p className="muted empty-copy">
                  {hasActiveFilters
                    ? 'Wyczyść wyszukiwanie lub wybierz inny status, aby zobaczyć wszystkie referenda.'
                    : 'Administrator nie opublikował jeszcze żadnego referendum.'}
                </p>
                <div className="row">
                  {hasActiveFilters ? (
                    <button
                      type="button"
                      className="btn btn--secondary"
                      onClick={resetFilters}
                    >
                      Wyczyść filtry
                    </button>
                  ) : null}
                  {isAdmin ? (
                    <Link to="/admin" className="btn btn--primary">
                      Utwórz referendum
                    </Link>
                  ) : null}
                </div>
              </div>
            ) : (
              <div className="ref-list">
                {filtered.map((ref) => {
                  const statusMeta = getStatusMeta(ref.status)
                  const cta = getCardCta(ref, isCommission)
                  const answerCount = Array.isArray(ref.allowedAnswers)
                    ? ref.allowedAnswers.length
                    : 0
                  const isInactive = ref.status !== 'OPEN'
                  const hasAlreadyVoted =
                    ref.status === 'OPEN' && Boolean(effectiveVotedIds?.has(ref.id))

                  return (
                    <article
                      key={ref.id}
                      className={`card ref-card${isInactive ? ' ref-card--inactive' : ''}`}
                    >
                      <div className="ref-card__layout">
                        <div className="ref-card__main">
                          <div className="ref-card__head">
                            <span className={`pill ${statusMeta.badgeClass}`}>
                              {statusMeta.showDot ? (
                                <span
                                  className="pill__dot"
                                  aria-hidden="true"
                                />
                              ) : null}
                              {statusMeta.label}
                            </span>
                          </div>

                          <h2 className="card-title">
                            <Link
                              to={`/referendums/${ref.id}`}
                              className="ref-card__title-link"
                            >
                              {ref.title}
                            </Link>
                          </h2>

                          <p className="muted ref-card__question">
                            {ref.question}
                          </p>

                          <div className="ref-card__meta">
                            <span className="tabular">
                              Warianty odpowiedzi:{' '}
                              <strong>{answerCount}</strong>
                            </span>
                          </div>
                        </div>

                        <footer className="ref-card__footer">
                          {hasAlreadyVoted ? (
                            <button
                              type="button"
                              className="btn btn--voted"
                              disabled
                              aria-label={`Głosuj - ${ref.title} (już zagłosowano)`}
                            >
                              Głosuj
                            </button>
                          ) : (
                            <Link
                              to={cta.to}
                              className={`btn ${cta.variant}`}
                            >
                              {cta.label}
                              <span className="visually-hidden">
                                {' '}
                                - {ref.title}
                              </span>
                            </Link>
                          )}
                        </footer>
                      </div>
                    </article>
                  )
                })}
              </div>
            )}
          </>
        )}
      </section>
    </>
  )
}
