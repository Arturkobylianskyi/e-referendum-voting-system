import { useCallback, useEffect, useRef, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { getReferendumDetails, listReferendums } from '../api.js'
import { getStatusMeta } from '../statusMeta.js'
import { evaluateVerification, parseReceiptJson } from '../verifyVote.js'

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

function pickInitialReferendumId(list, queryId) {
  if (!Array.isArray(list) || list.length === 0) return ''
  if (queryId && list.some((r) => String(r.id) === String(queryId))) {
    return String(queryId)
  }
  const tallied = list.find((r) => r.status === 'TALLIED')
  return String((tallied || list[0]).id)
}

export default function VerifyPage() {
  const [searchParams] = useSearchParams()
  const initialQueryId = searchParams.get('id')

  const [referendums, setReferendums] = useState([])
  const [listState, setListState] = useState({ status: 'loading', error: null })
  const [reloadCount, setReloadCount] = useState(0)

  const [selectedId, setSelectedId] = useState('')
  const [commitment, setCommitment] = useState('')
  const [receiptMeta, setReceiptMeta] = useState({
    vote: '',
    salt: '',
    fileName: '',
  })
  const [checking, setChecking] = useState(false)
  const [result, setResult] = useState(null)
  const fileInputRef = useRef(null)

  useEffect(() => {
    const controller = new AbortController()

    listReferendums({ signal: controller.signal })
      .then((data) => {
        const items = Array.isArray(data) ? data : []
        setReferendums(items)
        setSelectedId((prev) =>
          prev && items.some((r) => String(r.id) === prev)
            ? prev
            : pickInitialReferendumId(items, initialQueryId),
        )
        setListState({ status: 'ready', error: null })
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
  }, [reloadCount, initialQueryId])

  const runVerification = useCallback(
    async ({ targetId, commitmentInput, vote, salt }) => {
      if (!targetId) {
        setResult({
          kind: 'warn',
          refId: null,
          blockIndex: null,
          chainWarning: false,
          title: 'Wybierz referendum',
          detail: 'Wybierz referendum z listy powyżej, aby sprawdzić swój głos.',
        })
        return
      }

      setChecking(true)
      try {
        const details = await getReferendumDetails(targetId)
        const outcome = await evaluateVerification({
          referendum: details,
          commitmentInput,
          receiptVote: vote,
          receiptSalt: salt,
        })
        setResult(outcome)
      } catch (err) {
        setResult({
          kind: 'err',
          refId: Number(targetId) || null,
          blockIndex: null,
          chainWarning: false,
          title: 'Nie udało się pobrać rejestru referendum',
          detail:
            err instanceof Error
              ? err.message
              : 'Sprawdź połączenie z serwerem i spróbuj ponownie.',
        })
      } finally {
        setChecking(false)
      }
    },
    [],
  )

  function handleSubmit(event) {
    event.preventDefault()
    runVerification({
      targetId: selectedId,
      commitmentInput: commitment,
      vote: receiptMeta.vote,
      salt: receiptMeta.salt,
    })
  }

  function handleCodeChange(event) {
    setCommitment(event.target.value)
    if (receiptMeta.vote || receiptMeta.salt || receiptMeta.fileName) {
      setReceiptMeta({ vote: '', salt: '', fileName: '' })
    }
  }

  function handleReferendumChange(event) {
    setSelectedId(event.target.value)
    setResult(null)
  }

  function handleFileChange(event) {
    const input = event.target
    const file = input.files?.[0]
    if (!file) return

    const reader = new FileReader()
    reader.onload = () => {
      try {
        const parsed = parseReceiptJson(reader.result)
        let targetId = selectedId

        if (parsed.referendumId !== null) {
          const matchingRef = referendums.find(
            (r) => String(r.id) === String(parsed.referendumId),
          )
          if (matchingRef) {
            targetId = String(matchingRef.id)
            setSelectedId(targetId)
          } else {
            setCommitment(parsed.commitmentHex)
            setReceiptMeta({
              vote: parsed.vote,
              salt: parsed.salt,
              fileName: file.name,
            })
            setResult({
              kind: 'warn',
              refId: null,
              blockIndex: null,
              chainWarning: false,
              title: 'Referendum z pliku nie istnieje na serwerze',
              detail:
                'Wczytany plik potwierdzenia dotyczy referendum, którego nie znaleziono na aktualnej liście.',
            })
            return
          }
        }

        setCommitment(parsed.commitmentHex)
        setReceiptMeta({
          vote: parsed.vote,
          salt: parsed.salt,
          fileName: file.name,
        })

        runVerification({
          targetId,
          commitmentInput: parsed.commitmentHex,
          vote: parsed.vote,
          salt: parsed.salt,
        })
      } catch (err) {
        setResult({
          kind: 'err',
          refId: Number(selectedId) || null,
          blockIndex: null,
          chainWarning: false,
          title: 'Nieprawidłowy plik potwierdzenia',
          detail:
            err instanceof Error
              ? err.message
              : 'Nie udało się odczytać pliku .json pobranego po głosowaniu.',
        })
      }
    }
    reader.onerror = () => {
      setResult({
        kind: 'err',
        refId: Number(selectedId) || null,
        blockIndex: null,
        chainWarning: false,
        title: 'Błąd odczytu pliku',
        detail: 'Nie udało się wczytać wybranego pliku z dysku.',
      })
    }
    reader.readAsText(file)
    input.value = ''
  }

  return (
    <div className="stack stack--lg verify-container">
      <header className="stack verify-header">
        <h1 className="page-title">Sprawdź swój głos</h1>
        {!result?.checked ? (
          <p className="page-subtitle">
            Wpisz kod potwierdzenia albo wczytaj plik{' '}
            <code className="mono">.json</code> pobrany po głosowaniu, aby
            sprawdzić, czy Twoja karta znajduje się w publicznym rejestrze i
            została prawidłowo policzona.
          </p>
        ) : null}
      </header>

      {listState.status === 'loading' ? (
        <section
          className="card card--lg"
          aria-busy="true"
          aria-label="Ładowanie listy referendów"
        >
          <div className="skeleton skeleton--title" />
          <div className="skeleton skeleton--text" />
          <div className="skeleton skeleton--btn" />
        </section>
      ) : listState.status === 'error' ? (
        <section className="card card--lg card--err" role="alert">
          <div className="callout callout--err callout--plain">
            <ErrorIcon />
            <div className="callout__body">
              <h2 className="callout__title">
                Nie udało się wczytać listy referendów
              </h2>
              <p className="callout__text">
                Serwer aplikacji jest chwilowo niedostępny (
                <code className="mono">{listState.error}</code>).
              </p>
            </div>
          </div>
          <div className="row">
            <button
              type="button"
              className="btn btn--primary"
              onClick={() => {
                setListState({ status: 'loading', error: null })
                setReloadCount((n) => n + 1)
              }}
            >
              Spróbuj ponownie
            </button>
            <Link to="/" className="btn btn--secondary">
              Wróć do listy referendów
            </Link>
          </div>
        </section>
      ) : referendums.length === 0 ? (
        <section className="card card--lg card--dashed card--align-start">
          <h2 className="card-title">Brak referendów do weryfikacji</h2>
          <p className="muted empty-copy">
            W systemie nie utworzono jeszcze żadnego referendum.
          </p>
          <Link to="/" className="btn btn--secondary">
            Wróć do listy referendów
          </Link>
        </section>
      ) : !result?.checked ? (
        <form className="card card--lg" onSubmit={handleSubmit}>
          <div className="field">
            <label className="field__label" htmlFor="verify-ref">
              Referendum
            </label>
            <p className="field__hint">
              Po wczytaniu pliku potwierdzenia (.json) właściwe referendum
              wybierze się automatycznie.
            </p>
            <select
              id="verify-ref"
              className="select"
              value={selectedId}
              onChange={handleReferendumChange}
            >
              {referendums.map((ref) => (
                <option key={ref.id} value={String(ref.id)}>
                  {ref.title} ({getStatusMeta(ref.status).label})
                </option>
              ))}
            </select>
          </div>

          <div className="field">
            <label className="field__label" htmlFor="verify-code">
              Kod potwierdzenia
            </label>
            <input
              id="verify-code"
              className="input input--mono"
              type="text"
              placeholder="Wklej kod potwierdzenia…"
              value={commitment}
              onChange={handleCodeChange}
              autoComplete="off"
              spellCheck={false}
            />
            {receiptMeta.fileName ? (
              <div className="row row--between">
                <span className="verify-file-badge">
                  Wczytany plik:{' '}
                  <strong className="mono">{receiptMeta.fileName}</strong>
                  {receiptMeta.vote && receiptMeta.salt
                    ? ' (pełna lokalna weryfikacja SHA-256)'
                    : ''}
                </span>
                <button
                  type="button"
                  className="btn btn--ghost btn--sm"
                  onClick={() =>
                    setReceiptMeta({ vote: '', salt: '', fileName: '' })
                  }
                >
                  Odłącz plik
                </button>
              </div>
            ) : null}
          </div>

          <div className="row">
            <button
              type="submit"
              className="btn btn--primary btn--lg"
              disabled={checking}
            >
              {checking ? 'Sprawdzanie…' : 'Sprawdź w rejestrze'}
            </button>
            <button
              type="button"
              className="btn btn--secondary btn--lg"
              disabled={checking}
              onClick={() => fileInputRef.current?.click()}
            >
              Wczytaj plik potwierdzenia (.json)
            </button>
            <input
              ref={fileInputRef}
              id="verify-file"
              type="file"
              accept=".json,application/json"
              hidden
              onChange={handleFileChange}
            />
          </div>
        </form>
      ) : null}

      <div aria-live="polite" className="stack">
        {result ? (
          <section className={`callout callout--${result.kind}`}>
            <div className="callout__body">
              <h2 className="callout__title">{result.title}</h2>
              <p className="callout__text">{result.detail}</p>
              {result.chainWarning ? (
                <p className="callout__text">
                  <strong>Uwaga:</strong> automatyczny audyt integralności
                  łańcucha dla tego referendum zgłosił naruszenie (
                  <code className="mono">chainValid = false</code>).
                </p>
              ) : null}
              {result.blockIndex !== null && result.refId !== null ? (
                <div className="verify-ledger-action">
                  <Link
                    className="btn btn--secondary btn--sm"
                    to={`/referendums/${result.refId}?tab=ledger&block=${result.blockIndex}`}
                  >
                    Zobacz swój wpis w rejestrze głosów →
                  </Link>
                </div>
              ) : null}
            </div>
          </section>
        ) : null}
      </div>
    </div>
  )
}
