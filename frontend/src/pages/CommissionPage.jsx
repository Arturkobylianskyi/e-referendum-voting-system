import { useCallback, useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import {
  claimKeyShare,
  getReferendumDetails,
  listReferendums,
  submitKeyShare,
} from '../api.js'
import {
  buildShareFilename,
  buildSharePayload,
  classifyCommissionError,
  parseShareFileJson,
  validateShareSubmission,
} from '../commissionShare.js'
import AccessDeniedCard from '../components/AccessDeniedCard.jsx'
import { getStatusMeta } from '../statusMeta.js'
import { useAuth } from '../useAuth.js'

function WarnIcon() {
  return (
    <svg
      className="callout__icon"
      width="20"
      height="20"
      viewBox="0 0 20 20"
      fill="none"
      aria-hidden="true"
    >
      <circle cx="10" cy="10" r="8.5" stroke="#9A3412" strokeWidth="1.8" />
      <path d="M10 6v5" stroke="#9A3412" strokeWidth="1.8" strokeLinecap="round" />
      <circle cx="10" cy="14" r="1" fill="#9A3412" />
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

function DownloadIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 18 18" fill="none" aria-hidden="true">
      <path
        d="M9 3v8m0 0l-3.5-3.5M9 11l3.5-3.5M3 14.5h12"
        stroke="currentColor"
        strokeWidth="1.8"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  )
}

function CopyIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 18 18" fill="none" aria-hidden="true">
      <rect
        x="6"
        y="6"
        width="9"
        height="9"
        rx="1.5"
        stroke="currentColor"
        strokeWidth="1.6"
      />
      <path
        d="M12 6V4.5A1.5 1.5 0 0010.5 3h-6A1.5 1.5 0 003 4.5v6A1.5 1.5 0 004.5 12H6"
        stroke="currentColor"
        strokeWidth="1.6"
      />
    </svg>
  )
}

function ClaimedShareBox({ entry, onDismiss, onMarkDownloaded }) {
  const { claim, title, downloaded } = entry
  const [copyMessage, setCopyMessage] = useState('')
  const filename = buildShareFilename(claim.referendumId, claim.shareIndex)

  function handleDownload() {
    const payload = buildSharePayload(claim)
    const blob = new Blob([JSON.stringify(payload, null, 2)], {
      type: 'application/json',
    })
    const url = URL.createObjectURL(blob)
    const link = document.createElement('a')
    link.href = url
    link.download = filename
    document.body.appendChild(link)
    link.click()
    link.remove()
    window.setTimeout(() => URL.revokeObjectURL(url), 1000)
    onMarkDownloaded(claim.referendumId)
  }

  async function handleCopyShareValue() {
    try {
      await navigator.clipboard.writeText(claim.shareValue)
      setCopyMessage('Skopiowano wartość udziału (shareValue) do schowka.')
    } catch {
      setCopyMessage('Zaznacz i skopiuj wartość udziału ręcznie z ramki poniżej.')
    }
  }

  return (
    <section
      className="card card--lg share-claim-card"
      aria-label={`Pobrany udział klucza dla referendum #${claim.referendumId}`}
    >
      <div className="row row--between">
        <div className="stack stack--sm">
          <div className="row ref-header__pills">
            <span className="pill pill--ok">
              Pobrano udział #{claim.shareIndex}
            </span>
            <span className="pill pill--neutral tabular">
              Pobrane udziały: {claim.claimedShares} z {claim.totalShares}
            </span>
          </div>
          <h2 className="section-title">
            Udział klucza dla referendum #{claim.referendumId} — {title}
          </h2>
        </div>

        {downloaded ? (
          <button
            type="button"
            className="btn btn--ghost btn--sm"
            onClick={() => onDismiss(claim.referendumId)}
          >
            Ukryj kartę
          </button>
        ) : null}
      </div>

      <div className="callout callout--warn" role="alert">
        <WarnIcon />
        <div className="callout__body">
          <p className="callout__title">
            Zapisz swój udział teraz — serwer już go trwale usunął
          </p>
          <p className="callout__text">
            Serwer wykasował wartość tego udziału z bazy danych w momencie
            pobrania. Ponowne jego uzyskanie jest niemożliwe.
          </p>
          <ul className="share-warning-list">
            <li>
              Zapisz plik <code className="mono">{filename}</code> w bezpiecznym
              miejscu (najlepiej na nośniku offline).
            </li>
            <li>
              Nie udostępniaj tego pliku innym członkom komisji ani osobom
              trzecim.
            </li>
          </ul>
        </div>
      </div>

      {claim.status === 'OPEN' ? (
        <div className="callout callout--ok" role="status">
          <div className="callout__body">
            <p className="callout__title">
              Ceremonia kluczy zakończona — głosowanie zostało otwarte
            </p>
            <p className="callout__text">
              Wszyscy członkowie komisji pobrali swoje udziały (
              {claim.claimedShares} z {claim.totalShares}). Referendum przeszło
              w stan <code className="mono">OPEN</code>.{' '}
              <Link to={`/referendums/${claim.referendumId}`}>
                Przejdź do strony referendum →
              </Link>
            </p>
          </div>
        </div>
      ) : null}

      <div className="row">
        <button
          type="button"
          className={`btn btn--lg ${downloaded ? 'btn--secondary' : 'btn--primary'}`}
          onClick={handleDownload}
        >
          <DownloadIcon />
          {downloaded
            ? `Pobierz ponownie (${filename})`
            : `Pobierz plik udziału (${filename})`}
        </button>
        <button
          type="button"
          className="btn btn--secondary"
          onClick={handleCopyShareValue}
        >
          <CopyIcon />
          Kopiuj shareValue
        </button>
      </div>

      {copyMessage ? (
        <p role="status" className="receipt-status">
          {copyMessage}
        </p>
      ) : null}

      <div className="kpi-grid">
        <div className="kpi-box kpi-box--compact">
          <span className="kpi-box__label">shareIndex</span>
          <span className="kpi-box__value">#{claim.shareIndex}</span>
        </div>
        <div className="kpi-box kpi-box--compact">
          <span className="kpi-box__label">ID referendum</span>
          <span className="kpi-box__value">#{claim.referendumId}</span>
        </div>
      </div>

      <div className="stack stack--sm">
        <span className="field__label">shareValue (hex)</span>
        <p className="code-box code-box--dashed">{claim.shareValue}</p>
      </div>

      <div className="stack stack--sm">
        <span className="field__label">
          tallyPublicKeyFingerprint (SHA-256)
        </span>
        <p className="code-box">{claim.tallyPublicKeyFingerprint}</p>
      </div>
    </section>
  )
}

function SubmitShareCard({
  referendum,
  progress,
  getValidAccessToken,
  onSubmitted,
}) {
  const [shareIndex, setShareIndex] = useState('')
  const [shareValue, setShareValue] = useState('')
  const [fileName, setFileName] = useState('')
  const [mismatchWarning, setMismatchWarning] = useState('')
  const [fieldErrors, setFieldErrors] = useState({
    shareIndex: '',
    shareValue: '',
  })
  const [submitting, setSubmitting] = useState(false)
  const [feedback, setFeedback] = useState(null)

  const submittedCount = progress?.submittedShares ?? 0
  const threshold = referendum.tallyThreshold
  const pct = threshold > 0 ? Math.min(100, (submittedCount / threshold) * 100) : 0

  function handleFileChange(event) {
    const file = event.target.files?.[0]
    event.target.value = ''
    if (!file) return

    const reader = new FileReader()
    reader.onload = () => {
      try {
        const parsed = parseShareFileJson(reader.result, referendum.id)
        setShareIndex(String(parsed.shareIndex))
        setShareValue(parsed.shareValue)
        setFileName(file.name)
        setFieldErrors({ shareIndex: '', shareValue: '' })
        setFeedback(null)

        if (parsed.referendumMismatch) {
          setMismatchWarning(
            `Uwaga: wczytany plik dotyczy referendum #${parsed.referendumId}, a formularz dotyczy referendum #${referendum.id}. Upewnij się, że wybrałeś właściwy plik.`,
          )
        } else {
          setMismatchWarning('')
        }
      } catch (err) {
        setFileName('')
        setMismatchWarning('')
        setFeedback({
          kind: 'err',
          title: 'Nieprawidłowy plik udziału',
          text:
            err instanceof Error
              ? err.message
              : 'Nie udało się odczytać pliku .json z udziałem klucza.',
        })
      }
    }
    reader.onerror = () => {
      setFeedback({
        kind: 'err',
        title: 'Błąd odczytu pliku',
        text: 'Nie udało się odczytać wybranego pliku z dysku.',
      })
    }
    reader.readAsText(file)
  }

  async function handleSubmit(event) {
    event.preventDefault()
    setFeedback(null)

    const validation = validateShareSubmission({ shareIndex, shareValue })
    if (!validation.valid) {
      setFieldErrors(validation.errors)
      return
    }
    setFieldErrors({ shareIndex: '', shareValue: '' })
    setSubmitting(true)

    try {
      const token = await getValidAccessToken()
      if (!token) {
        setFeedback({
          kind: 'err',
          title: 'Sesja wygasła',
          text: 'Zaloguj się ponownie jako członek komisji, aby przekazać udział.',
        })
        return
      }

      const response = await submitKeyShare(
        referendum.id,
        validation.normalized,
        token,
      )
      setShareIndex('')
      setShareValue('')
      setFileName('')
      setMismatchWarning('')

      if (!response.tallied) {
        setFeedback({
          kind: 'ok',
          title: 'Twój udział został zweryfikowany i przyjęty',
          text: `Przekazano ${response.submittedShares} z ${response.threshold} wymaganych udziałów. Wyniki zostaną odszyfrowane automatycznie po osiągnięciu progu.`,
        })
      }
      onSubmitted(referendum, response)
    } catch (err) {
      const kind = classifyCommissionError(err)
      if (kind === 'already_submitted') {
        setFeedback({
          kind: 'info',
          title: 'Twój udział został już przekazany',
          text: 'Dla tego referendum wysłałeś już wcześniej swój zweryfikowany udział klucza.',
        })
      } else if (kind === 'not_holder') {
        setFeedback({
          kind: 'err',
          title: 'Brak przypisanego udziału (403)',
          text: 'Twoje konto komisji nie pobierało udziału klucza podczas ceremonii dla tego referendum.',
        })
      } else if (kind === 'invalid_share') {
        setFeedback({
          kind: 'err',
          title: 'Nieprawidłowy udział klucza (403)',
          text: 'Indeks lub wartość udziału nie zgadzają się z zapisanym skrótem SHA-256. Sprawdź, czy wczytano właściwy plik .json.',
        })
      } else if (kind === 'wrong_state') {
        setFeedback({
          kind: 'info',
          title: 'Liczenie zostało już zakończone',
          text: 'To referendum nie znajduje się już w stanie oczekiwania na udziały.',
        })
        onSubmitted(referendum, null)
      } else if (kind === 'unauthorized') {
        setFeedback({
          kind: 'err',
          title: 'Sesja wygasła',
          text: 'Zaloguj się ponownie jako członek komisji.',
        })
      } else {
        setFeedback({
          kind: 'err',
          title: 'Nie udało się przekazać udziału',
          text:
            err instanceof Error
              ? err.message
              : 'Wystąpił błąd połączenia z serwerem.',
        })
      }
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <article className="card card--lg commission-card--actionable">
      <div className="row row--between">
        <div className="row ref-header__pills">
          <span className="pill pill--closed">Liczenie głosów</span>
          <span className="mono ref-card__id">#{referendum.id}</span>
          {progress ? (
            <span className="pill pill--neutral tabular">
              Kart w urnie: {progress.ballotCount}
            </span>
          ) : null}
        </div>
        <span className="pill pill--commission tabular">
          Wgrane udziały: {progress ? submittedCount : '…'} z {threshold}
        </span>
      </div>

      <div className="stack stack--sm">
        <h3 className="card-title">
          <Link
            to={`/referendums/${referendum.id}`}
            className="ref-card__title-link"
          >
            {referendum.title}
          </Link>
        </h3>
        <p className="muted note-inline">{referendum.question}</p>
      </div>

      <div
        className="share-progress-bar"
        role="progressbar"
        aria-label={`Postęp wgranych udziałów dla referendum #${referendum.id}`}
        aria-valuenow={submittedCount}
        aria-valuemin={0}
        aria-valuemax={threshold}
      >
        <div
          className="share-progress-bar__fill"
          style={{ '--bar-width': `${pct.toFixed(1)}%` }}
        />
      </div>

      {mismatchWarning ? (
        <div className="callout callout--warn" role="alert">
          <WarnIcon />
          <div className="callout__body">
            <p className="callout__title">Niezgodny numer referendum w pliku</p>
            <p className="callout__text">{mismatchWarning}</p>
          </div>
        </div>
      ) : null}

      {feedback ? (
        <div
          className={`callout callout--${feedback.kind}`}
          role={feedback.kind === 'err' ? 'alert' : 'status'}
        >
          <div className="callout__body">
            <p className="callout__title">{feedback.title}</p>
            <p className="callout__text">{feedback.text}</p>
          </div>
        </div>
      ) : null}

      <form className="stack" noValidate onSubmit={handleSubmit}>
        <label className="share-dropzone" htmlFor={`share-file-${referendum.id}`}>
          <span className="share-dropzone__title">
            {fileName
              ? `Wczytany plik: ${fileName}`
              : 'Wybierz plik udziału klucza (.json)'}
          </span>
          <span className="share-dropzone__hint">
            Plik automatycznie uzupełni pola shareIndex oraz shareValue poniżej.
          </span>
          <input
            id={`share-file-${referendum.id}`}
            type="file"
            accept=".json,application/json"
            className="visually-hidden"
            onChange={handleFileChange}
          />
        </label>

        <div className="commission-share-grid">
          <div className="field">
            <label
              className="field__label"
              htmlFor={`share-index-${referendum.id}`}
            >
              Indeks udziału
            </label>
            <input
              id={`share-index-${referendum.id}`}
              type="number"
              min={1}
              step={1}
              className="input input--mono"
              placeholder="np. 1"
              value={shareIndex}
              aria-invalid={fieldErrors.shareIndex ? 'true' : 'false'}
              aria-describedby={
                fieldErrors.shareIndex
                  ? `share-index-err-${referendum.id}`
                  : undefined
              }
              onChange={(e) => {
                setShareIndex(e.target.value)
                if (fieldErrors.shareIndex) {
                  setFieldErrors((prev) => ({ ...prev, shareIndex: '' }))
                }
              }}
            />
            <div
              id={`share-index-err-${referendum.id}`}
              className={`error-msg${fieldErrors.shareIndex ? ' error-msg--visible' : ''}`}
            >
              <span role="img" aria-label="Błąd">
                !
              </span>
              <span>{fieldErrors.shareIndex}</span>
            </div>
          </div>

          <div className="field">
            <label
              className="field__label"
              htmlFor={`share-value-${referendum.id}`}
            >
              Wartość udziału (hex)
            </label>
            <input
              id={`share-value-${referendum.id}`}
              type="text"
              className="input input--mono"
              maxLength={82}
              placeholder="Wklej wartość hex lub wczytaj plik .json…"
              autoComplete="off"
              spellCheck={false}
              value={shareValue}
              aria-invalid={fieldErrors.shareValue ? 'true' : 'false'}
              aria-describedby={
                fieldErrors.shareValue
                  ? `share-value-err-${referendum.id}`
                  : undefined
              }
              onChange={(e) => {
                setShareValue(e.target.value)
                if (fieldErrors.shareValue) {
                  setFieldErrors((prev) => ({ ...prev, shareValue: '' }))
                }
              }}
            />
            <div
              id={`share-value-err-${referendum.id}`}
              className={`error-msg${fieldErrors.shareValue ? ' error-msg--visible' : ''}`}
            >
              <span role="img" aria-label="Błąd">
                !
              </span>
              <span>{fieldErrors.shareValue}</span>
            </div>
          </div>
        </div>

        <div className="row row--between">
          <Link
            to={`/referendums/${referendum.id}`}
            className="btn btn--secondary btn--sm"
          >
            Szczegóły referendum
          </Link>
          <button
            type="submit"
            className="btn btn--primary"
            disabled={submitting}
          >
            {submitting ? 'Przekazywanie…' : 'Przekaż udział do liczenia'}
          </button>
        </div>
      </form>
    </article>
  )
}

export default function CommissionPage() {
  const { hasRole, isLoading: authLoading, getValidAccessToken } = useAuth()
  const isCommission = hasRole('COMMISSION')

  const [referendums, setReferendums] = useState([])
  const [progressById, setProgressById] = useState({})
  const [listState, setListState] = useState({ status: 'loading', error: null })
  const [reloadCount, setReloadCount] = useState(0)

  const [claimingId, setClaimingId] = useState(null)
  const [claimFeedbackById, setClaimFeedbackById] = useState({})
  const [claimedShares, setClaimedShares] = useState([])
  const [talliedAnnouncements, setTalliedAnnouncements] = useState([])

  useEffect(() => {
    if (!isCommission) return undefined
    const controller = new AbortController()

    listReferendums({ signal: controller.signal })
      .then(async (data) => {
        const items = Array.isArray(data) ? data : []
        setReferendums(items)
        setListState({ status: 'ready', error: null })

        // Load exact claimedShares / submittedShares for actionable commission tasks
        const actionable = items.filter(
          (r) => r.status === 'KEY_CEREMONY' || r.status === 'CLOSED',
        )
        if (actionable.length === 0) return

        const results = await Promise.allSettled(
          actionable.map((ref) =>
            getReferendumDetails(ref.id, { signal: controller.signal }),
          ),
        )
        if (controller.signal.aborted) return

        const nextProgress = {}
        results.forEach((res) => {
          if (res.status === 'fulfilled' && res.value) {
            nextProgress[res.value.id] = {
              claimedShares: res.value.claimedShares,
              submittedShares: res.value.submittedShares,
              ballotCount: Array.isArray(res.value.blocks)
                ? res.value.blocks.length
                : 0,
            }
          }
        })
        setProgressById(nextProgress)
      })
      .catch((err) => {
        if (controller.signal.aborted) return
        setListState({
          status: 'error',
          error:
            err instanceof Error
              ? err.message
              : 'Serwer aplikacji jest chwilowo niedostępny.',
        })
      })

    return () => controller.abort()
  }, [isCommission, reloadCount])

  const grouped = useMemo(() => {
    const keyCeremony = []
    const closed = []
    const reference = []
    for (const ref of referendums) {
      if (ref.status === 'KEY_CEREMONY') keyCeremony.push(ref)
      else if (ref.status === 'CLOSED') closed.push(ref)
      else reference.push(ref)
    }
    return { keyCeremony, closed, reference }
  }, [referendums])

  const triggerReload = useCallback(() => {
    setReloadCount((n) => n + 1)
  }, [])

  if (authLoading) {
    return (
      <section className="stack" aria-busy="true" aria-label="Sprawdzanie uprawnień">
        <div className="skeleton skeleton--heading" />
        <div className="skeleton skeleton--card" />
      </section>
    )
  }

  if (!isCommission) {
    return (
      <AccessDeniedCard
        title="Dostęp wyłącznie dla członków komisji"
        description="Panel ceremonii kluczy i progowego odszyfrowania wyników jest dostępny wyłącznie dla zalogowanego konta z rolą COMMISSION."
        returnPath="/commission"
        loginLabel="Zaloguj się jako członek komisji"
      />
    )
  }

  async function handleClaimShare(referendum) {
    setClaimingId(referendum.id)
    setClaimFeedbackById((prev) => ({ ...prev, [referendum.id]: null }))

    try {
      const token = await getValidAccessToken()
      if (!token) {
        setClaimFeedbackById((prev) => ({
          ...prev,
          [referendum.id]: {
            kind: 'err',
            title: 'Sesja wygasła',
            text: 'Zaloguj się ponownie jako członek komisji, aby pobrać udział.',
          },
        }))
        return
      }

      const claim = await claimKeyShare(referendum.id, token)
      setClaimedShares((prev) => [
        { claim, title: referendum.title, downloaded: false },
        ...prev.filter((item) => item.claim.referendumId !== claim.referendumId),
      ])
      triggerReload()
    } catch (err) {
      const kind = classifyCommissionError(err)
      if (kind === 'already_claimed') {
        setClaimFeedbackById((prev) => ({
          ...prev,
          [referendum.id]: {
            kind: 'info',
            title: 'Twój udział został już pobrany',
            text: 'Twoje konto odebrało już swój jednorazowy udział dla tego referendum. Ze względów bezpieczeństwa serwer nie przechowuje kopii.',
          },
        }))
      } else if (kind === 'ceremony_complete') {
        setClaimFeedbackById((prev) => ({
          ...prev,
          [referendum.id]: {
            kind: 'info',
            title: 'Ceremonia kluczy jest już zakończona',
            text: 'Wszystkie udziały dla tego referendum zostały już pobrane przez członków komisji.',
          },
        }))
        triggerReload()
      } else if (kind === 'unauthorized') {
        setClaimFeedbackById((prev) => ({
          ...prev,
          [referendum.id]: {
            kind: 'err',
            title: 'Sesja wygasła',
            text: 'Zaloguj się ponownie jako członek komisji.',
          },
        }))
      } else {
        setClaimFeedbackById((prev) => ({
          ...prev,
          [referendum.id]: {
            kind: 'err',
            title: 'Nie udało się pobrać udziału',
            text:
              err instanceof Error
                ? err.message
                : 'Wystąpił błąd połączenia z serwerem.',
          },
        }))
      }
    } finally {
      setClaimingId(null)
    }
  }

  function handleMarkDownloaded(referendumId) {
    setClaimedShares((prev) =>
      prev.map((item) =>
        item.claim.referendumId === referendumId
          ? { ...item, downloaded: true }
          : item,
      ),
    )
  }

  function handleDismissClaimed(referendumId) {
    setClaimedShares((prev) =>
      prev.filter((item) => item.claim.referendumId !== referendumId),
    )
  }

  function handleShareSubmitted(referendum, response) {
    if (response?.tallied) {
      setTalliedAnnouncements((prev) => [
        {
          id: referendum.id,
          title: referendum.title,
          submittedShares: response.submittedShares,
          threshold: response.threshold,
        },
        ...prev.filter((item) => item.id !== referendum.id),
      ])
    }
    triggerReload()
  }

  return (
    <>
      <header className="page-head">
        <div className="page-head__copy">
          <span className="pill pill--commission page-head__pill">
            Komisja wyborcza
          </span>
          <h1 className="page-title">Panel komisji</h1>
          <p className="page-subtitle">
            Odbieraj jednorazowe udziały klucza szyfrującego przed otwarciem
            głosowania i przekazuj je po zamknięciu urny, aby progowo
            odszyfrować wyniki.
          </p>
        </div>

        <div className="row ref-header__pills">
          <span className="pill pill--key-ceremony tabular">
            Do pobrania: {grouped.keyCeremony.length}
          </span>
          <span className="pill pill--closed tabular">
            Do policzenia: {grouped.closed.length}
          </span>
          <span className="pill pill--neutral tabular">
            Pozostałe: {grouped.reference.length}
          </span>
        </div>
      </header>

      {talliedAnnouncements.map((item) => (
        <section
          key={item.id}
          className="callout callout--ok"
          role="status"
        >
          <div className="callout__body">
            <h2 className="callout__title">
              Wyniki referendum #{item.id} zostały odszyfrowane i opublikowane
            </h2>
            <p className="callout__text">
              Osiągnięto wymagany próg udziałów komisji ({item.submittedShares}{' '}
              z {item.threshold}) dla referendum „{item.title}”. Wszystkie karty
              zostały odszyfrowane i policzone.
            </p>
            <div className="verify-ledger-action">
              <Link
                to={`/referendums/${item.id}`}
                className="btn btn--primary btn--sm"
              >
                Zobacz wyniki referendum →
              </Link>
            </div>
          </div>
        </section>
      ))}

      {claimedShares.map((entry) => (
        <ClaimedShareBox
          key={entry.claim.referendumId}
          entry={entry}
          onMarkDownloaded={handleMarkDownloaded}
          onDismiss={handleDismissClaimed}
        />
      ))}

      {listState.status === 'loading' ? (
        <section
          className="stack"
          aria-busy="true"
          aria-label="Ładowanie zadań komisji"
        >
          <div className="skeleton skeleton--card" />
        </section>
      ) : listState.status === 'error' ? (
        <section className="card card--lg card--err" role="alert">
          <div className="callout callout--err callout--plain">
            <ErrorIcon />
            <div className="callout__body">
              <h2 className="callout__title">
                Nie udało się wczytać zadań komisji
              </h2>
              <p className="callout__text">{listState.error}</p>
            </div>
          </div>
          <div>
            <button
              type="button"
              className="btn btn--primary"
              onClick={() => {
                setListState({ status: 'loading', error: null })
                triggerReload()
              }}
            >
              Spróbuj ponownie
            </button>
          </div>
        </section>
      ) : (
        <>
          <section aria-labelledby="ceremony-heading" className="stack">
            <h2 id="ceremony-heading" className="section-title section-heading--with-count">
              Do pobrania{' '}
              <span className="tab__count">{grouped.keyCeremony.length}</span>
            </h2>

            {grouped.keyCeremony.length === 0 ? (
              <div className="card card--dashed">
                <p className="muted empty-copy">
                  Brak referendów oczekujących na pobranie udziałów klucza.
                </p>
              </div>
            ) : (
              <div className="stack">
                {grouped.keyCeremony.map((ref) => {
                  const prog = progressById[ref.id]
                  const claimed = prog?.claimedShares ?? 0
                  const total = ref.tallySharesTotal
                  const pct = total > 0 ? Math.min(100, (claimed / total) * 100) : 0
                  const fb = claimFeedbackById[ref.id]

                  return (
                    <article
                      key={ref.id}
                      className="card card--lg commission-card--actionable"
                    >
                      <div className="row row--between">
                        <div className="row ref-header__pills">
                          <span className="pill pill--key-ceremony">
                            W przygotowaniu
                          </span>
                          <span className="mono ref-card__id">#{ref.id}</span>
                          <span className="pill pill--neutral tabular">
                            Próg: {ref.tallyThreshold} z {total}
                          </span>
                        </div>
                        <span className="pill pill--commission tabular">
                          Pobrane udziały: {prog ? claimed : '…'} z {total}
                        </span>
                      </div>

                      <div className="stack stack--sm">
                        <h3 className="card-title">
                          <Link
                            to={`/referendums/${ref.id}`}
                            className="ref-card__title-link"
                          >
                            {ref.title}
                          </Link>
                        </h3>
                        <p className="muted note-inline">{ref.question}</p>
                      </div>

                      <div
                        className="share-progress-bar"
                        role="progressbar"
                        aria-label={`Postęp ceremonii kluczy dla referendum #${ref.id}`}
                        aria-valuenow={claimed}
                        aria-valuemin={0}
                        aria-valuemax={total}
                      >
                        <div
                          className="share-progress-bar__fill"
                          style={{ '--bar-width': `${pct.toFixed(1)}%` }}
                        />
                      </div>

                      {fb ? (
                        <div
                          className={`callout callout--${fb.kind}`}
                          role={fb.kind === 'err' ? 'alert' : 'status'}
                        >
                          <div className="callout__body">
                            <p className="callout__title">{fb.title}</p>
                            <p className="callout__text">{fb.text}</p>
                          </div>
                        </div>
                      ) : null}

                      <div className="row row--between">
                        <span className="subtle admin-form-note">
                          Udział jest wydawany jednorazowo i natychmiast
                          usuwany z bazy serwera.
                        </span>
                        <button
                          type="button"
                          className="btn btn--primary"
                          disabled={claimingId === ref.id}
                          onClick={() => handleClaimShare(ref)}
                        >
                          {claimingId === ref.id
                            ? 'Pobieranie udziału…'
                            : 'Pobierz swój udział klucza'}
                        </button>
                      </div>
                    </article>
                  )
                })}
              </div>
            )}
          </section>

          <section aria-labelledby="tally-heading" className="stack">
            <h2 id="tally-heading" className="section-title section-heading--with-count">
              Do policzenia{' '}
              <span className="tab__count">{grouped.closed.length}</span>
            </h2>

            {grouped.closed.length === 0 ? (
              <div className="card card--dashed">
                <p className="muted empty-copy">
                  Brak zamkniętych referendów oczekujących na przekazanie
                  udziałów do liczenia.
                </p>
              </div>
            ) : (
              <div className="stack">
                {grouped.closed.map((ref) => (
                  <SubmitShareCard
                    key={ref.id}
                    referendum={ref}
                    progress={progressById[ref.id]}
                    getValidAccessToken={getValidAccessToken}
                    onSubmitted={handleShareSubmitted}
                  />
                ))}
              </div>
            )}
          </section>

          <section aria-labelledby="reference-heading" className="stack">
            <h2 id="reference-heading" className="section-title section-heading--with-count">
              Pozostałe{' '}
              <span className="tab__count">{grouped.reference.length}</span>
            </h2>

            {grouped.reference.length === 0 ? (
              <div className="card card--dashed">
                <p className="muted empty-copy">
                  Brak innych otwartych lub policzonych referendów.
                </p>
              </div>
            ) : (
              <div className="ref-list">
                {grouped.reference.map((ref) => {
                  const statusMeta = getStatusMeta(ref.status)
                  return (
                    <article key={ref.id} className="card ref-card">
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
                            <span className="mono ref-card__id">#{ref.id}</span>
                          </div>
                          <h3 className="card-title">
                            <Link
                              to={`/referendums/${ref.id}`}
                              className="ref-card__title-link"
                            >
                              {ref.title}
                            </Link>
                          </h3>
                          <p className="muted ref-card__question">
                            {ref.status === 'OPEN'
                              ? 'Głosowanie w toku — brak zadań komisji do zamknięcia urny.'
                              : 'Głosy zostały odszyfrowane i policzone — zadania komisji zakończone.'}
                          </p>
                        </div>
                        <footer className="ref-card__footer">
                          <Link
                            to={`/referendums/${ref.id}`}
                            className="btn btn--secondary"
                          >
                            {ref.status === 'TALLIED'
                              ? 'Wyniki i audyt'
                              : 'Otwórz referendum'}
                          </Link>
                        </footer>
                      </div>
                    </article>
                  )
                })}
              </div>
            )}
          </section>
        </>
      )}
    </>
  )
}
