import { useEffect, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import {
  authorizeBallot,
  getReferendumDetails,
  getReferendumKeys,
  getVoterAuthorizationStatus,
  submitBallot,
} from '../api.js'
import { getPrimaryRoleMeta } from '../auth.js'
import {
  buildReceiptFilename,
  classifyBallotError,
  clearPendingBallot,
  loadPendingBallot,
  savePendingBallot,
} from '../ballotStorage.js'
import {
  blind,
  computeCommitment,
  encryptOpening,
  generateBlindFactor,
  generateSalt,
  normalizeHex,
  unblind,
  verifySignature,
} from '../crypto.js'
import { useAuth } from '../useAuth.js'
import { useDialogLightDismiss } from '../useDialogLightDismiss.js'

const FOO_STEPS = [
  {
    no: 1,
    title: '1. Szyfrowanie karty w przeglądarce',
    meta: 'Twój wybór jest lokalnie zabezpieczany (RSA-OAEP) i otrzymuje zobowiązanie SHA-256',
  },
  {
    no: 2,
    title: '2. Przygotowanie anonimowego podpisu',
    meta: 'Zobowiązanie przechodzi przez FDH (MGF1-SHA256) i zostaje zaślepione losowym czynnikiem b',
  },
  {
    no: 3,
    title: '3. Potwierdzenie prawa do głosowania',
    meta: 'Serwer weryfikuje JWT, wydaje jednorazowy ślepy podpis, a przeglądarka zdejmuje zaślepienie',
  },
  {
    no: 4,
    title: '4. Anonimowe wysłanie karty do urny',
    meta: 'Odślepiona karta trafia do publicznego rejestru bez nagłówka Authorization',
  },
]

function WarnIcon({ size = 20 }) {
  return (
    <svg
      className="callout__icon"
      width={size}
      height={size}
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
      width="20"
      height="20"
      viewBox="0 0 20 20"
      fill="none"
      aria-hidden="true"
    >
      <circle cx="10" cy="10" r="8.5" stroke="#9F1D14" strokeWidth="1.8" />
      <path d="M10 6v5" stroke="#9F1D14" strokeWidth="1.8" strokeLinecap="round" />
      <circle cx="10" cy="14" r="1" fill="#9F1D14" />
    </svg>
  )
}

function StepDoneIcon() {
  return (
    <svg width="20" height="20" viewBox="0 0 22 22" fill="none" aria-hidden="true">
      <circle cx="11" cy="11" r="10" fill="#DDF3EE" />
      <path
        d="M6.5 11.5l3 3 6-6.5"
        stroke="#0B5E57"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  )
}

function ReceiptCheckIcon() {
  return (
    <svg width="36" height="36" viewBox="0 0 48 48" fill="none" aria-hidden="true">
      <circle cx="24" cy="24" r="23" fill="#DDF3EE" />
      <path
        d="M14.5 24.5l6.5 6.5 13-14"
        stroke="#0B5E57"
        strokeWidth="3.2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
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

function CryptoDetailsDisclosure({ referendumId, lastCrypto }) {
  return (
    <details className="disclosure">
      <summary>Szczegóły techniczne (protokół ślepych podpisów FOO)</summary>
      <div className="disclosure__body">
        <p className="muted note-inline">
          Przeglądarka generuje losową sól (<code className="mono">salt</code>),
          oblicza zobowiązanie{' '}
          <code className="mono">commitmentX = SHA-256(głos:salt)</code>,
          szyfruje otwarcie kluczem <code className="mono">tallyPublicKey</code>{' '}
          (RSA-OAEP SHA-256), nakłada Full-Domain Hash (
          <code className="mono">MGF1-SHA256</code>) z czynnikiem zaślepiającym{' '}
          <code className="mono">b</code> i rozdziela wysyłkę na dwa niezależne
          żądania HTTP:
        </p>
        <div className="row ref-header__pills">
          <span className="pill pill--open mono pill--endpoint">
            1. POST /api/referendums/{referendumId}/authorize · z Authorization:
            Bearer &lt;JWT&gt;
          </span>
          <span className="pill pill--ok mono pill--endpoint">
            2. POST /api/referendums/{referendumId}/ballots · bez Authorization
            (credentials: omit)
          </span>
        </div>

        {lastCrypto.blindedMessage ? (
          <div className="stack stack--sm">
            <span className="field__label">
              blindedMessage (wysłane w kroku 3)
            </span>
            <p className="code-box">{lastCrypto.blindedMessage}</p>
          </div>
        ) : null}

        {lastCrypto.cleanSignature ? (
          <div className="stack stack--sm">
            <span className="field__label">
              cleanSignature (odślepiony podpis wysłany anonimowo w kroku 4)
            </span>
            <p className="code-box">{lastCrypto.cleanSignature}</p>
          </div>
        ) : null}
      </div>
    </details>
  )
}

export default function VotingSection({ referendum, onReferendumUpdated }) {
  const { user, isAuthenticated, hasRole, login, getValidAccessToken } = useAuth()
  const isVoter = hasRole('VOTER')
  const roleMeta = user ? getPrimaryRoleMeta(user.roles) : null

  const [selectedAnswer, setSelectedAnswer] = useState('')
  const [votingStep, setVotingStep] = useState(0) // 0 idle, 1..4 active
  const [alreadyVoted, setAlreadyVoted] = useState(false)
  const [checkingAuthStatus, setCheckingAuthStatus] = useState(
    () => isAuthenticated && isVoter,
  )
  const [voteError, setVoteError] = useState(null)
  const [pendingBallot, setPendingBallot] = useState(() =>
    loadPendingBallot(referendum.id),
  )
  const [confirmDiscardPending, setConfirmDiscardPending] = useState(false)
  const [lastCrypto, setLastCrypto] = useState({
    blindedMessage: null,
    cleanSignature: null,
  })
  const [tabReceipt, setTabReceipt] = useState(null)
  const [copyStatus, setCopyStatus] = useState({ copied: false, message: '' })

  const confirmDialogRef = useRef(null)
  const receiptDialogRef = useRef(null)
  const isSubmittingRef = useRef(false)

  useDialogLightDismiss(confirmDialogRef)
  useDialogLightDismiss(receiptDialogRef)

  function openReceiptModal(receipt) {
    setTabReceipt(receipt)
    setCopyStatus({ copied: false, message: '' })
    const dialog = receiptDialogRef.current
    if (dialog && !dialog.open) {
      dialog.showModal()
    }
  }

  useEffect(() => {
    if (!isAuthenticated || !isVoter) return undefined

    const controller = new AbortController()
    let active = true

    getValidAccessToken()
      .then((token) => {
        if (!active || !token) return null
        return getVoterAuthorizationStatus(referendum.id, token, {
          signal: controller.signal,
        })
      })
      .then((res) => {
        if (!active) return
        if (res?.authorized) {
          setAlreadyVoted(true)
        }
        setCheckingAuthStatus(false)
      })
      .catch(() => {
        if (!active || controller.signal.aborted) return
        setCheckingAuthStatus(false)
      })

    return () => {
      active = false
      controller.abort()
    }
  }, [isAuthenticated, isVoter, referendum.id, getValidAccessToken])

  useEffect(() => {
    const confirmDlg = confirmDialogRef.current
    const receiptDlg = receiptDialogRef.current
    return () => {
      if (confirmDlg?.open) confirmDlg.close()
      if (receiptDlg?.open) receiptDlg.close()
    }
  }, [])

  async function finalizeReceipt(ballot, blockIndex) {
    clearPendingBallot(referendum.id)
    setPendingBallot(null)
    setConfirmDiscardPending(false)
    setVotingStep(0)
    setSelectedAnswer('')
    setAlreadyVoted(true)
    setVoteError(null)

    const receipt = {
      referendumId: referendum.id,
      blockIndex,
      commitmentHex: ballot.commitmentHex,
      salt: ballot.salt,
      vote: ballot.vote,
    }
    openReceiptModal(receipt)
    onReferendumUpdated()
  }

  async function submitSignedBallot(ballot) {
    setVotingStep(4)
    try {
      const { blockIndex } = await submitBallot(referendum.id, {
        commitmentX: ballot.commitmentDecimal,
        cleanSignature: ballot.cleanSignature,
        encryptedOpening: ballot.encryptedOpening,
      })
      await finalizeReceipt(ballot, blockIndex)
    } catch (err) {
      const kind = classifyBallotError(err)

      // Handle response drop where the server already committed this ballot to the chain
      if (kind === 'already_submitted') {
        try {
          const latest = await getReferendumDetails(referendum.id)
          const targetHex = normalizeHex(ballot.commitmentHex)
          const match = (latest.blocks || []).find(
            (b) => normalizeHex(b.commitmentHex) === targetHex,
          )
          if (match) {
            await finalizeReceipt(ballot, match.index)
            return
          }
        } catch {
          // Fall through to showing error if recovery lookup fails
        }
      }

      setVotingStep(0)
      if (kind === 'polls_closed') {
        setVoteError(
          'Głosowanie zostało zamknięte zanim karta dotarła do urny. Nie można już jej zapisać.',
        )
        onReferendumUpdated()
      } else {
        setVoteError(
          `Karta została już podpisana w kroku 3 i zapisana w pamięci przeglądarki, ale anonimowa wysyłka nie powiodła się (${err instanceof Error ? err.message : 'błąd sieci'}). Użyj przycisku „Dokończ wysłanie karty” powyżej.`,
        )
      }
    }
  }

  async function executeFooVoting(vote) {
    if (isSubmittingRef.current) return
    isSubmittingRef.current = true
    setVoteError(null)
    setVotingStep(1)

    try {
      // Step 1: fetch fresh keys & encrypt vote opening locally
      const freshKeys = await getReferendumKeys(referendum.id)
      if (!freshKeys.pollsOpen || freshKeys.status !== 'OPEN') {
        setVotingStep(0)
        setVoteError('Głosowanie w tym referendum zostało już zamknięte.')
        onReferendumUpdated()
        return
      }
      if (
        !Array.isArray(freshKeys.allowedAnswers) ||
        !freshKeys.allowedAnswers.includes(vote)
      ) {
        setVotingStep(0)
        setVoteError('Wybrana odpowiedź nie znajduje się na liście dozwolonych wariantów.')
        onReferendumUpdated()
        return
      }

      const salt = generateSalt()
      const { commitmentX, commitmentDecimal, commitmentHex } =
        await computeCommitment(vote, salt)
      const encryptedOpening = await encryptOpening(
        vote,
        salt,
        freshKeys.tallyPublicKey,
      )

      // Step 2: FDH + RSA blinding factor b
      setVotingStep(2)
      const modulusN = BigInt(freshKeys.adminModulusN)
      const pubExponentE = BigInt(freshKeys.adminPublicExponentE)
      const blindingFactorB = generateBlindFactor(modulusN)
      const blindedBigInt = await blind(
        commitmentX,
        blindingFactorB,
        pubExponentE,
        modulusN,
      )
      const blindedMessage = blindedBigInt.toString(10)
      setLastCrypto({ blindedMessage, cleanSignature: null })

      // Step 3: Authenticated POST /authorize + unblind + verify + persist pendingBallot
      setVotingStep(3)
      const token = await getValidAccessToken()
      if (!token) {
        setVotingStep(0)
        setVoteError(
          'Twoja sesja wygasła. Zaloguj się ponownie przez Keycloak, aby oddać głos.',
        )
        return
      }

      const { blindSignature } = await authorizeBallot(
        referendum.id,
        { blindedMessage },
        token,
      )
      const cleanSigBigInt = unblind(
        BigInt(blindSignature),
        blindingFactorB,
        modulusN,
      )
      const signatureValid = await verifySignature(
        commitmentX,
        cleanSigBigInt,
        pubExponentE,
        modulusN,
      )
      if (!signatureValid) {
        throw new Error(
          'Lokalna weryfikacja odślepionego podpisu RSA nie powiodła się.',
        )
      }

      const cleanSignature = cleanSigBigInt.toString(10)
      setLastCrypto({ blindedMessage, cleanSignature })

      const pending = {
        referendumId: referendum.id,
        vote,
        salt,
        commitmentDecimal,
        commitmentHex,
        cleanSignature,
        encryptedOpening,
      }
      savePendingBallot(referendum.id, pending)
      setPendingBallot(pending)

      // Step 4: Strictly anonymous POST /ballots without Authorization header
      await submitSignedBallot(pending)
    } catch (err) {
      setVotingStep(0)
      const kind = classifyBallotError(err)
      if (kind === 'already_voted') {
        setAlreadyVoted(true)
        setVoteError(null)
      } else if (kind === 'polls_closed') {
        setVoteError('Głosowanie w tym referendum zostało już zamknięte.')
        onReferendumUpdated()
      } else if (kind === 'unauthorized') {
        setVoteError(
          'Sesja uwierzytelniania wygasła. Zaloguj się ponownie, aby oddać głos.',
        )
      } else if (kind === 'forbidden') {
        setVoteError(
          `Serwer odrzucił autoryzację głosu (403): ${err instanceof Error ? err.message : 'brak uprawnień'}.`,
        )
      } else {
        setVoteError(
          `Nie udało się wysłać głosu: ${err instanceof Error ? err.message : 'błąd połączenia'}.`,
        )
      }
    } finally {
      isSubmittingRef.current = false
    }
  }

  async function handleResumePending() {
    if (!pendingBallot || isSubmittingRef.current) return
    isSubmittingRef.current = true
    setVoteError(null)
    setConfirmDiscardPending(false)
    setLastCrypto((prev) => ({
      ...prev,
      cleanSignature: pendingBallot.cleanSignature,
    }))
    try {
      await submitSignedBallot(pendingBallot)
    } finally {
      isSubmittingRef.current = false
    }
  }

  function handleDiscardPending() {
    clearPendingBallot(referendum.id)
    setPendingBallot(null)
    setConfirmDiscardPending(false)
  }

  function handleVoteFormSubmit(event) {
    event.preventDefault()
    if (!selectedAnswer || votingStep > 0) return
    const dialog = confirmDialogRef.current
    if (dialog && !dialog.open) {
      dialog.showModal()
    }
  }

  function handleConfirmDialogClose() {
    const dialog = confirmDialogRef.current
    if (!dialog) return
    const action = dialog.returnValue
    dialog.returnValue = ''
    if (action === 'confirm' && selectedAnswer) {
      executeFooVoting(selectedAnswer)
    }
  }

  function handleReceiptDialogClose() {
    const dialog = receiptDialogRef.current
    if (dialog) dialog.returnValue = ''
  }

  function handleDownloadReceipt() {
    if (!tabReceipt) return
    const blob = new Blob([JSON.stringify(tabReceipt, null, 2)], {
      type: 'application/json',
    })
    const url = URL.createObjectURL(blob)
    const link = document.createElement('a')
    link.href = url
    link.download = buildReceiptFilename(tabReceipt)
    document.body.appendChild(link)
    link.click()
    link.remove()
    window.setTimeout(() => URL.revokeObjectURL(url), 1000)
  }

  async function handleCopyCommitment() {
    if (!tabReceipt) return
    try {
      await navigator.clipboard.writeText(tabReceipt.commitmentHex)
      setCopyStatus({
        copied: true,
        message: 'Kod potwierdzenia skopiowano do schowka.',
      })
    } catch {
      setCopyStatus({
        copied: false,
        message: 'Zaznacz i skopiuj kod ręcznie z ramki powyżej.',
      })
    }
  }

  const returnPath = `/referendums/${referendum.id}`

  return (
    <>
      {pendingBallot && votingStep === 0 ? (
        <div className="callout callout--warn" role="alert">
          <WarnIcon size={22} />
          <div className="callout__body">
            <h3 className="callout__title">
              Nie udało się dokończyć wysłania głosu
            </h3>
            <p className="callout__text">
              Twoja karta dla odpowiedzi{' '}
              <strong>„{pendingBallot.vote}”</strong> została już zatwierdzona
              ślepym podpisem, ale połączenie zostało przerwane przed jej
              zapisaniem w urnie. Dokończ anonimową wysyłkę teraz, aby nie
              utracić głosu.
            </p>
            <div className="row recovery-actions">
              <button
                type="button"
                className="btn btn--primary btn--sm"
                onClick={handleResumePending}
              >
                Dokończ wysłanie karty
              </button>
              {!confirmDiscardPending ? (
                <button
                  type="button"
                  className="btn btn--secondary btn--sm"
                  onClick={() => setConfirmDiscardPending(true)}
                >
                  Odrzuć zapisaną kartę
                </button>
              ) : (
                <>
                  <button
                    type="button"
                    className="btn btn--danger btn--sm"
                    onClick={handleDiscardPending}
                  >
                    Potwierdź odrzucenie (głos przepadnie)
                  </button>
                  <button
                    type="button"
                    className="btn btn--ghost btn--sm"
                    onClick={() => setConfirmDiscardPending(false)}
                  >
                    Anuluj
                  </button>
                </>
              )}
            </div>
          </div>
        </div>
      ) : null}

      {voteError ? (
        <div className="callout callout--err" role="alert">
          <ErrorIcon />
          <div className="callout__body">
            <p className="callout__title">Błąd podczas głosowania</p>
            <p className="callout__text">{voteError}</p>
          </div>
        </div>
      ) : null}

      {votingStep >= 1 && votingStep <= 4 ? (
        <div className="card card--lg">
          <div className="stack stack--sm">
            <h2 className="section-title">Wysyłanie głosu…</h2>
            <p className="muted note-inline">
              Nie zamykaj tej karty przeglądarki, dopóki nie pojawi się
              potwierdzenie przyjęcia głosu.
            </p>
          </div>

          <ol
            className="foo-steps"
            aria-live="polite"
            aria-label="Postęp wysyłania głosu"
          >
            {FOO_STEPS.map((step) => {
              const done = votingStep > step.no
              const active = votingStep === step.no
              const cls = done
                ? 'foo-step foo-step--done'
                : active
                  ? 'foo-step foo-step--active'
                  : 'foo-step'
              return (
                <li key={step.no} className={cls}>
                  <span className="foo-step__icon">
                    {done ? (
                      <StepDoneIcon />
                    ) : active ? (
                      <span className="spinner" aria-hidden="true" />
                    ) : (
                      <span className="foo-step__num">{step.no}</span>
                    )}
                  </span>
                  <div className="foo-step__body">
                    <span className="foo-step__title">{step.title}</span>
                    <span className="foo-step__meta">{step.meta}</span>
                  </div>
                </li>
              )
            })}
          </ol>

          <CryptoDetailsDisclosure
            referendumId={referendum.id}
            lastCrypto={lastCrypto}
          />
        </div>
      ) : !isAuthenticated ? (
        <div className="card card--lg">
          <div className="stack stack--sm">
            <h2 className="section-title">Oddaj głos</h2>
            <p className="muted note-inline">
              Zaloguj się kontem wyborcy przez Keycloak, aby oddać anonimowy
              głos w tym referendum.
            </p>
          </div>
          <div>
            <button
              type="button"
              className="btn btn--primary btn--lg"
              onClick={() => login(returnPath)}
            >
              Zaloguj się, aby zagłosować
            </button>
          </div>
          <CryptoDetailsDisclosure
            referendumId={referendum.id}
            lastCrypto={lastCrypto}
          />
        </div>
      ) : !isVoter ? (
        <div className="card card--lg">
          <div className="row row--between">
            <h2 className="section-title">Oddaj głos</h2>
            {roleMeta ? (
              <span className={`pill ${roleMeta.badgeClass}`}>
                {roleMeta.label}
              </span>
            ) : null}
          </div>
          <div className="callout callout--neutral">
            <div className="callout__body">
              <p className="callout__title">To konto nie ma prawa głosu</p>
              <p className="callout__text">
                {hasRole('ADMIN')
                  ? 'Jesteś zalogowany jako administrator. Konto administratora tworzy i zamyka referenda, ale nie posiada roli VOTER.'
                  : hasRole('COMMISSION')
                    ? 'Jesteś zalogowany jako członek komisji. Konto komisji obsługuje udziały klucza deszyfrującego, ale nie posiada roli VOTER.'
                    : 'To konto nie posiada roli VOTER i nie może oddać głosu w tym referendum.'}
              </p>
            </div>
          </div>
        </div>
      ) : checkingAuthStatus ? (
        <div
          className="card card--lg"
          aria-busy="true"
          aria-label="Sprawdzanie uprawnień do głosowania"
        >
          <div className="skeleton skeleton--title" />
          <div className="skeleton skeleton--text" />
          <div className="skeleton skeleton--btn" />
        </div>
      ) : alreadyVoted ? (
        <div className="card card--lg">
          <h2 className="section-title">Głosowanie</h2>
          <div className="callout callout--info">
            <div className="callout__body">
              <p className="callout__title">Twój głos został już oddany</p>
              <p className="callout__text">
                W tym referendum można zagłosować tylko raz. Twój głos został
                zapisany anonimowo — możesz zweryfikować swoje potwierdzenie na
                stronie „Sprawdź swój głos”.
              </p>
            </div>
          </div>
          <div className="row">
            <Link
              to={`/verify?id=${referendum.id}`}
              className="btn btn--primary"
            >
              Sprawdź swój głos
            </Link>
            {tabReceipt ? (
              <button
                type="button"
                className="btn btn--secondary"
                onClick={() => openReceiptModal(tabReceipt)}
              >
                Pokaż potwierdzenie z tej sesji
              </button>
            ) : null}
          </div>
          <CryptoDetailsDisclosure
            referendumId={referendum.id}
            lastCrypto={lastCrypto}
          />
        </div>
      ) : (
        <div className="card card--lg">
          <div className="row row--between">
            <h2 className="section-title">Oddaj głos</h2>
            <span className="pill pill--ok">Uprawniony wyborca</span>
          </div>

          <form className="stack" onSubmit={handleVoteFormSubmit}>
            <fieldset className="stack stack--sm vote-fieldset">
              <legend className="field__label vote-fieldset__legend">
                Wybierz jedną odpowiedź:
              </legend>
              <div className="radio-list">
                {(referendum.allowedAnswers || []).map((answer, idx) => (
                  <label key={answer} className="radio-card" htmlFor={`opt-${idx}`}>
                    <input
                      id={`opt-${idx}`}
                      type="radio"
                      name="vote-option"
                      value={answer}
                      checked={selectedAnswer === answer}
                      onChange={() => setSelectedAnswer(answer)}
                    />
                    <span>{answer}</span>
                  </label>
                ))}
              </div>
            </fieldset>

            <div className="row row--between">
              <span className="subtle note-inline">
                Twoja karta jest szyfrowana w przeglądarce i nie jest powiązana
                z Twoim kontem.
              </span>
              <button
                type="submit"
                className="btn btn--primary btn--lg"
                disabled={!selectedAnswer || Boolean(pendingBallot)}
              >
                Zagłosuj
              </button>
            </div>
          </form>

          <CryptoDetailsDisclosure
            referendumId={referendum.id}
            lastCrypto={lastCrypto}
          />
        </div>
      )}

      {/* Confirmation dialog */}
      <dialog
        ref={confirmDialogRef}
        className="modal"
        closedby="any"
        aria-labelledby="confirm-vote-title"
        onClose={handleConfirmDialogClose}
      >
        <div className="modal__header">
          <h1 id="confirm-vote-title" className="modal__title">
            Potwierdź swój wybór
          </h1>
        </div>
        <div className="modal__body">
          <p className="muted note-inline">
            Wybrany wariant odpowiedzi w referendum:
          </p>
          <div className="card vote-confirm-box">
            <strong className="vote-confirm-box__choice">
              {selectedAnswer}
            </strong>
          </div>
          <div className="callout callout--warn">
            <WarnIcon />
            <div className="callout__body">
              <p className="callout__text">
                <strong>
                  Głos jest ostateczny i nie może zostać zmieniony ani wycofany.
                </strong>{' '}
                Po potwierdzeniu karta zostanie zaszyfrowana w przeglądarce i
                wysłana anonimowo do urny.
              </p>
            </div>
          </div>
        </div>
        <form method="dialog" className="modal__actions">
          <button
            type="submit"
            value="cancel"
            className="btn btn--secondary"
            autoFocus
          >
            Anuluj
          </button>
          <button type="submit" value="confirm" className="btn btn--primary">
            Potwierdzam i głosuję
          </button>
        </form>
      </dialog>

      {/* Receipt dialog */}
      <dialog
        ref={receiptDialogRef}
        className="modal modal--wide"
        closedby="any"
        aria-labelledby="receipt-title"
        onClose={handleReceiptDialogClose}
      >
        <div className="modal__header">
          <div className="row modal__head-group">
            <ReceiptCheckIcon />
            <div className="stack modal__head-copy">
              <h1 id="receipt-title" className="modal__title">
                Twój głos został przyjęty
              </h1>
              <span className="subtle modal__subtitle">
                Zapisz potwierdzenie przed zamknięciem tej strony.
              </span>
            </div>
          </div>
          <form method="dialog">
            <button
              type="submit"
              value="close"
              className="btn btn--ghost btn--sm"
              aria-label="Zamknij potwierdzenie"
            >
              Zamknij
            </button>
          </form>
        </div>

        <div className="modal__body">
          <div className="card receipt-choice-box">
            <span className="subtle receipt-choice-box__label">
              Twój wybór (widoczny wyłącznie lokalnie w tej przeglądarce)
            </span>
            <strong className="receipt-choice-box__value">
              {tabReceipt?.vote ?? '—'}
            </strong>
          </div>

          <div className="stack stack--sm">
            <span className="field__label">Kod potwierdzenia</span>
            <p className="code-box code-box--dashed">
              {tabReceipt?.commitmentHex ?? '—'}
            </p>
          </div>

          <div className="row">
            <button
              type="button"
              className="btn btn--primary"
              onClick={handleDownloadReceipt}
            >
              <DownloadIcon />
              Pobierz plik potwierdzenia (.json)
            </button>
            <button
              type="button"
              className="btn btn--secondary"
              onClick={handleCopyCommitment}
            >
              <CopyIcon />
              <span>{copyStatus.copied ? 'Skopiowano' : 'Kopiuj kod'}</span>
            </button>
          </div>

          <p role="status" className="receipt-status">
            {copyStatus.message}
          </p>

          <div className="callout callout--warn">
            <WarnIcon />
            <div className="callout__body">
              <p className="callout__text">
                <strong>Zachowaj plik potwierdzenia (.json)</strong> — pozwoli
                Ci sprawdzić w zakładce{' '}
                <Link
                  to={`/verify?id=${tabReceipt?.referendumId ?? referendum.id}`}
                  onClick={() => receiptDialogRef.current?.close()}
                >
                  Sprawdź swój głos
                </Link>
                , czy Twoja karta została prawidłowo policzona.{' '}
                <strong>Nie udostępniaj go innym osobom</strong>, ponieważ
                zawiera poufny klucz (<code className="mono">salt</code>)
                pozwalający odczytać Twój wybór.
              </p>
            </div>
          </div>

          <details className="disclosure">
            <summary>Szczegóły techniczne pokwitowania (dla audytu)</summary>
            <div className="disclosure__body">
              <div className="kpi-grid">
                <div className="kpi-box kpi-box--compact">
                  <span className="kpi-box__label">ID referendum</span>
                  <span className="kpi-box__value">
                    {tabReceipt?.referendumId ?? '—'}
                  </span>
                </div>
                <div className="kpi-box kpi-box--compact">
                  <span className="kpi-box__label">Indeks bloku</span>
                  <span className="kpi-box__value">
                    {tabReceipt !== null ? `#${tabReceipt.blockIndex}` : '—'}
                  </span>
                </div>
              </div>
              <div className="stack stack--sm">
                <span className="field__label">
                  salt (istnieje wyłącznie w pamięci tej karty przeglądarki)
                </span>
                <p className="code-box">{tabReceipt?.salt ?? '—'}</p>
              </div>
              <span className="subtle mono receipt-meta-http">
                HTTP 201 Created · POST /api/referendums/
                {tabReceipt?.referendumId ?? referendum.id}/ballots
              </span>
            </div>
          </details>
        </div>

        <form method="dialog" className="modal__actions">
          <button
            type="submit"
            value="close"
            className="btn btn--secondary"
            autoFocus
          >
            Wróć do strony referendum
          </button>
        </form>
      </dialog>
    </>
  )
}
