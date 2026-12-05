import { useEffect, useMemo, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import {
  ANSWER_MAX_CHARS,
  ANSWER_MAX_COUNT,
  ANSWER_MIN_COUNT,
  mapServerValidationDetails,
  QUESTION_MAX_CHARS,
  TITLE_MAX_CHARS,
  validateCreateReferendum,
} from '../adminValidation.js'
import {
  ApiError,
  closeReferendum,
  createReferendum,
  listReferendums,
} from '../api.js'
import AccessDeniedCard from '../components/AccessDeniedCard.jsx'
import { getStatusMeta } from '../statusMeta.js'
import { useAuth } from '../useAuth.js'
import { useDialogLightDismiss } from '../useDialogLightDismiss.js'

function RemoveIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 16 16" fill="none" aria-hidden="true">
      <path
        d="M4 4l8 8M12 4l-8 8"
        stroke="currentColor"
        strokeWidth="1.8"
        strokeLinecap="round"
      />
    </svg>
  )
}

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

const INITIAL_ANSWERS = [
  { id: 1, value: 'Tak' },
  { id: 2, value: 'Nie' },
]

export default function AdminPage() {
  const { hasRole, isLoading: authLoading, getValidAccessToken } = useAuth()
  const isAdmin = hasRole('ADMIN')

  const nextAnswerIdRef = useRef(3)
  const [title, setTitle] = useState('')
  const [question, setQuestion] = useState('')
  const [answers, setAnswers] = useState(INITIAL_ANSWERS)

  const [touched, setTouched] = useState({
    title: false,
    question: false,
    answers: {},
  })
  const [submitted, setSubmitted] = useState(false)
  const [serverErrors, setServerErrors] = useState({
    title: '',
    question: '',
    answersGeneral: '',
    answers: [],
  })
  const [creating, setCreating] = useState(false)
  const [formKey, setFormKey] = useState(0)
  const [banner, setBanner] = useState(null)
  const [liveAnnouncement, setLiveAnnouncement] = useState('')

  const [referendums, setReferendums] = useState([])
  const [listState, setListState] = useState({ status: 'loading', error: null })
  const [reloadCount, setReloadCount] = useState(0)

  const [closeTarget, setCloseTarget] = useState(null)
  const [closingId, setClosingId] = useState(null)

  const titleInputRef = useRef(null)
  const questionInputRef = useRef(null)
  const answerInputRefs = useRef(new Map())
  const announceTimerRef = useRef(null)
  const closeDialogRef = useRef(null)

  useDialogLightDismiss(closeDialogRef, !authLoading && isAdmin)

  useEffect(() => {
    return () => {
      if (announceTimerRef.current) {
        window.clearTimeout(announceTimerRef.current)
      }
    }
  }, [])

  useEffect(() => {
    if (!isAdmin) return undefined
    const controller = new AbortController()

    listReferendums({ signal: controller.signal })
      .then((data) => {
        setReferendums(Array.isArray(data) ? data : [])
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
  }, [isAdmin, reloadCount])

  const answerValues = useMemo(() => answers.map((a) => a.value), [answers])

  const clientValidation = useMemo(
    () => validateCreateReferendum({ title, question, answers: answerValues }),
    [title, question, answerValues],
  )

  const titleError =
    serverErrors.title ||
    (submitted || touched.title ? clientValidation.errors.title : '')
  const questionError =
    serverErrors.question ||
    (submitted || touched.question ? clientValidation.errors.question : '')
  const answersGeneralError =
    serverErrors.answersGeneral ||
    (submitted ? clientValidation.errors.answersGeneral : '')
  const answerErrors = answers.map((item, idx) => {
    const serverMsg = serverErrors.answers[idx] || ''
    if (serverMsg) return serverMsg
    if (submitted || touched.answers[item.id]) {
      return clientValidation.errors.answers[idx] || ''
    }
    return ''
  })

  const statusCounts = useMemo(() => {
    let keyCeremony = 0
    let open = 0
    let finished = 0
    for (const ref of referendums) {
      if (ref.status === 'KEY_CEREMONY') keyCeremony += 1
      else if (ref.status === 'OPEN') open += 1
      else finished += 1
    }
    return { keyCeremony, open, finished }
  }, [referendums])

  if (authLoading) {
    return (
      <section className="stack" aria-busy="true" aria-label="Sprawdzanie uprawnień">
        <div className="skeleton skeleton--heading" />
        <div className="skeleton skeleton--card" />
      </section>
    )
  }

  if (!isAdmin) {
    return (
      <AccessDeniedCard
        title="Dostęp wyłącznie dla administratora"
        description="Panel tworzenia i zamykania referendów jest dostępny wyłącznie dla zalogowanego konta z rolą ADMIN."
        returnPath="/admin"
        loginLabel="Zaloguj się jako administrator"
      />
    )
  }

  function announceFieldError(label, errorText) {
    if (!errorText) return
    if (announceTimerRef.current) {
      window.clearTimeout(announceTimerRef.current)
    }
    setLiveAnnouncement('')
    announceTimerRef.current = window.setTimeout(() => {
      setLiveAnnouncement(`${label}: ${errorText}`)
    }, 400)
  }

  function handleTitleChange(event) {
    setTitle(event.target.value)
    if (serverErrors.title) {
      setServerErrors((prev) => ({ ...prev, title: '' }))
    }
  }

  function handleQuestionChange(event) {
    setQuestion(event.target.value)
    if (serverErrors.question) {
      setServerErrors((prev) => ({ ...prev, question: '' }))
    }
  }

  function handleAnswerChange(index, value) {
    setAnswers((prev) =>
      prev.map((item, i) => (i === index ? { ...item, value } : item)),
    )
    if (serverErrors.answers[index] || serverErrors.answersGeneral) {
      setServerErrors((prev) => ({
        ...prev,
        answersGeneral: '',
        answers: prev.answers.map((msg, i) => (i === index ? '' : msg)),
      }))
    }
  }

  function handleAddAnswer() {
    if (answers.length >= ANSWER_MAX_COUNT) return
    const newId = nextAnswerIdRef.current++
    setAnswers((prev) => [...prev, { id: newId, value: '' }])
    window.requestAnimationFrame(() => {
      answerInputRefs.current.get(newId)?.focus()
    })
  }

  function handleRemoveAnswer(index) {
    if (answers.length <= ANSWER_MIN_COUNT) return
    const removed = answers[index]
    setAnswers((prev) => prev.filter((_, i) => i !== index))
    setTouched((prev) => {
      const nextAnswers = { ...prev.answers }
      delete nextAnswers[removed.id]
      return { ...prev, answers: nextAnswers }
    })
    setServerErrors((prev) => ({
      ...prev,
      answersGeneral: '',
      answers: prev.answers.filter((_, i) => i !== index),
    }))
  }

  function focusFirstInvalid(errorsToCheck) {
    if (errorsToCheck.title) {
      titleInputRef.current?.focus()
      return
    }
    if (errorsToCheck.question) {
      questionInputRef.current?.focus()
      return
    }
    const firstBadIdx = errorsToCheck.answers.findIndex(Boolean)
    if (firstBadIdx !== -1 && answers[firstBadIdx]) {
      answerInputRefs.current.get(answers[firstBadIdx].id)?.focus()
    }
  }

  async function handleCreateSubmit(event) {
    event.preventDefault()
    setSubmitted(true)
    setBanner(null)

    const validation = validateCreateReferendum({
      title,
      question,
      answers: answerValues,
    })

    if (!validation.valid) {
      focusFirstInvalid(validation.errors)
      return
    }

    setCreating(true)
    setServerErrors({
      title: '',
      question: '',
      answersGeneral: '',
      answers: [],
    })

    try {
      const token = await getValidAccessToken()
      if (!token) {
        setBanner({
          kind: 'err',
          title: 'Sesja wygasła',
          text: 'Zaloguj się ponownie jako administrator, aby utworzyć referendum.',
          refId: null,
        })
        return
      }

      const created = await createReferendum(
        {
          title: title.trim(),
          question: question.trim(),
          allowedAnswers: answerValues.map((a) => a.trim()),
        },
        token,
      )

      setTitle('')
      setQuestion('')
      setAnswers([
        { id: nextAnswerIdRef.current++, value: 'Tak' },
        { id: nextAnswerIdRef.current++, value: 'Nie' },
      ])
      setTouched({ title: false, question: false, answers: {} })
      setSubmitted(false)
      setFormKey((k) => k + 1)
      setBanner({
        kind: 'ok',
        title: `Utworzono referendum #${created.id}`,
        text: `Referendum „${created.title}” znajduje się w stanie KEY_CEREMONY (W przygotowaniu) i oczekuje na pobranie ${created.tallySharesTotal} udziałów klucza przez członków komisji, zanim głosowanie zostanie otwarte.`,
        refId: created.id,
      })
      setReloadCount((n) => n + 1)
    } catch (err) {
      if (err instanceof ApiError && err.status === 400 && err.details) {
        const mapped = mapServerValidationDetails(err.details, answers.length)
        setServerErrors({
          title: mapped.title,
          question: mapped.question,
          answersGeneral: mapped.answersGeneral,
          answers: mapped.answers,
        })
        focusFirstInvalid(mapped)
        if (mapped.unmapped.length > 0) {
          setBanner({
            kind: 'err',
            title: 'Błąd walidacji formularza',
            text: mapped.unmapped.join('; '),
            refId: null,
          })
        }
      } else {
        setBanner({
          kind: 'err',
          title: 'Nie udało się utworzyć referendum',
          text:
            err instanceof Error
              ? err.message
              : 'Wystąpił błąd połączenia z serwerem.',
          refId: null,
        })
      }
    } finally {
      setCreating(false)
    }
  }

  function openCloseModal(ref) {
    setCloseTarget(ref)
    const dialog = closeDialogRef.current
    if (dialog && !dialog.open) {
      dialog.showModal()
    }
  }

  async function executeCloseReferendum(target) {
    setClosingId(target.id)
    setBanner(null)

    try {
      const token = await getValidAccessToken()
      if (!token) {
        setBanner({
          kind: 'err',
          title: 'Sesja wygasła',
          text: 'Zaloguj się ponownie jako administrator, aby zamknąć głosowanie.',
          refId: null,
        })
        return
      }

      const closed = await closeReferendum(target.id, token)
      setBanner({
        kind: 'ok',
        title: `Zamknięto głosowanie w referendum #${closed.id}`,
        text: `Referendum „${closed.title}” przeszło w stan CLOSED (Liczenie głosów). Urna jest zamrożona — wyniki zostaną odszyfrowane po dostarczeniu ${closed.tallyThreshold} z ${closed.tallySharesTotal} udziałów klucza przez komisję.`,
        refId: closed.id,
      })
      setReloadCount((n) => n + 1)
    } catch (err) {
      setBanner({
        kind: 'err',
        title: `Nie udało się zamknąć referendum #${target.id}`,
        text:
          err instanceof Error
            ? err.message
            : 'Wystąpił błąd podczas zamykania głosowania.',
        refId: null,
      })
      if (err instanceof ApiError && err.status === 409) {
        setReloadCount((n) => n + 1)
      }
    } finally {
      setClosingId(null)
    }
  }

  function handleCloseDialogClose() {
    const dialog = closeDialogRef.current
    if (!dialog) return
    const action = dialog.returnValue
    dialog.returnValue = ''
    const target = closeTarget
    setCloseTarget(null)
    if (action === 'confirm' && target) {
      executeCloseReferendum(target)
    }
  }

  return (
    <>
      <div aria-live="polite" className="visually-hidden">
        {liveAnnouncement}
      </div>

      <header className="page-head">
        <div className="page-head__copy">
          <span className="pill pill--admin page-head__pill">Administrator</span>
          <h1 className="page-title">Panel administratora</h1>
          <p className="page-subtitle">
            Twórz nowe referenda i zamykaj aktywne głosowania. Odszyfrowanie i
            policzenie głosów wymaga progowego udziału członków komisji.
          </p>
        </div>

        <div className="row ref-header__pills">
          <span className="pill pill--key-ceremony tabular">
            W przygotowaniu: {statusCounts.keyCeremony}
          </span>
          <span className="pill pill--open tabular">
            Otwarte: {statusCounts.open}
          </span>
          <span className="pill pill--neutral tabular">
            Zakończone: {statusCounts.finished}
          </span>
        </div>
      </header>

      {banner ? (
        <div
          className={`callout callout--${banner.kind}`}
          role={banner.kind === 'err' ? 'alert' : 'status'}
        >
          <div className="callout__body">
            <p className="callout__title">{banner.title}</p>
            <p className="callout__text">
              {banner.text}{' '}
              {banner.refId !== null ? (
                <Link to={`/referendums/${banner.refId}`}>
                  Przejdź do strony referendum →
                </Link>
              ) : null}
            </p>
          </div>
        </div>
      ) : null}

      <section aria-labelledby="create-heading" className="card card--lg">
        <h2 id="create-heading" className="section-title">
          Utwórz nowe referendum
        </h2>

        <form key={formKey} className="stack" noValidate onSubmit={handleCreateSubmit}>
          <div className="field">
            <div className="field__head">
              <label className="field__label" htmlFor="ref-title">
                Tytuł referendum
              </label>
              <span className="field__counter">
                {title.length} / {TITLE_MAX_CHARS}
              </span>
            </div>
            <p className="field__hint" id="title-hint">
              Pole wymagane, maksymalnie {TITLE_MAX_CHARS} znaków.
            </p>
            <input
              ref={titleInputRef}
              id="ref-title"
              name="title"
              type="text"
              className="input"
              required
              maxLength={TITLE_MAX_CHARS}
              placeholder="np. Budżet obywatelski 2027 – wybór projektu"
              value={title}
              aria-invalid={titleError ? 'true' : 'false'}
              aria-describedby={
                titleError ? 'title-hint title-error' : 'title-hint'
              }
              onChange={handleTitleChange}
              onBlur={() => {
                setTouched((prev) => ({ ...prev, title: true }))
                announceFieldError(
                  'Tytuł referendum',
                  clientValidation.errors.title,
                )
              }}
            />
            <div
              id="title-error"
              className={`error-msg${titleError ? ' error-msg--visible' : ''}`}
            >
              <span role="img" aria-label="Błąd">
                !
              </span>
              <span>{titleError}</span>
            </div>
          </div>

          <div className="field">
            <div className="field__head">
              <label className="field__label" htmlFor="ref-question">
                Pytanie referendalne
              </label>
              <span className="field__counter">
                {question.length} / {QUESTION_MAX_CHARS}
              </span>
            </div>
            <p className="field__hint" id="question-hint">
              Pole wymagane, maksymalnie {QUESTION_MAX_CHARS} znaków.
            </p>
            <textarea
              ref={questionInputRef}
              id="ref-question"
              name="question"
              className="textarea"
              rows={3}
              required
              maxLength={QUESTION_MAX_CHARS}
              placeholder="np. Który projekt powinien zostać zrealizowany w pierwszej kolejności?"
              value={question}
              aria-invalid={questionError ? 'true' : 'false'}
              aria-describedby={
                questionError ? 'question-hint question-error' : 'question-hint'
              }
              onChange={handleQuestionChange}
              onBlur={() => {
                setTouched((prev) => ({ ...prev, question: true }))
                announceFieldError(
                  'Pytanie referendalne',
                  clientValidation.errors.question,
                )
              }}
            />
            <div
              id="question-error"
              className={`error-msg${questionError ? ' error-msg--visible' : ''}`}
            >
              <span role="img" aria-label="Błąd">
                !
              </span>
              <span>{questionError}</span>
            </div>
          </div>

          <fieldset className="stack stack--sm vote-fieldset">
            <div className="field__head">
              <legend className="field__label">
                Warianty odpowiedzi ({answers.length} / {ANSWER_MAX_COUNT})
              </legend>
            </div>
            <p className="field__hint" id="answers-hint">
              Wymagane od {ANSWER_MIN_COUNT} do {ANSWER_MAX_COUNT} unikalnych
              wariantów (maks. {ANSWER_MAX_CHARS} znaków i 120 bajtów UTF-8
              każdy). Znak dwukropka (<code className="mono">:</code>) jest
              zabroniony.
            </p>

            {answersGeneralError ? (
              <div
                id="answers-general-error"
                className="error-msg error-msg--visible"
              >
                <span role="img" aria-label="Błąd">
                  !
                </span>
                <span>{answersGeneralError}</span>
              </div>
            ) : null}

            <div className="stack stack--sm">
              {answers.map((item, idx) => {
                const errText = answerErrors[idx]
                const errId = `ans-err-${item.id}`
                return (
                  <div key={item.id} className="stack answer-item">
                    <div className="answer-row">
                      <input
                        ref={(el) => {
                          if (el) answerInputRefs.current.set(item.id, el)
                          else answerInputRefs.current.delete(item.id)
                        }}
                        id={`ans-${item.id}`}
                        name={`answer-${idx}`}
                        type="text"
                        className={`input${answers.length > ANSWER_MIN_COUNT ? ' answer-row__input--removable' : ''}`}
                        required
                        maxLength={ANSWER_MAX_CHARS}
                        placeholder={`Wariant odpowiedzi ${idx + 1}`}
                        aria-label={`Wariant odpowiedzi ${idx + 1}`}
                        aria-invalid={errText ? 'true' : 'false'}
                        aria-describedby={
                          errText ? `answers-hint ${errId}` : 'answers-hint'
                        }
                        value={item.value}
                        onChange={(e) =>
                          handleAnswerChange(idx, e.target.value)
                        }
                        onBlur={() => {
                          setTouched((prev) => ({
                            ...prev,
                            answers: { ...prev.answers, [item.id]: true },
                          }))
                          announceFieldError(
                            `Wariant odpowiedzi ${idx + 1}`,
                            clientValidation.errors.answers[idx],
                          )
                        }}
                      />
                      {answers.length > ANSWER_MIN_COUNT ? (
                        <button
                          type="button"
                          className="answer-remove-btn"
                          aria-label={`Usuń wariant ${idx + 1}`}
                          onClick={() => handleRemoveAnswer(idx)}
                        >
                          <RemoveIcon />
                        </button>
                      ) : null}
                    </div>
                    <div
                      id={errId}
                      className={`error-msg${errText ? ' error-msg--visible' : ''}`}
                    >
                      <span role="img" aria-label="Błąd">
                        !
                      </span>
                      <span>{errText}</span>
                    </div>
                  </div>
                )
              })}
            </div>

            <div>
              <button
                type="button"
                className="btn btn--secondary btn--sm"
                disabled={answers.length >= ANSWER_MAX_COUNT}
                onClick={handleAddAnswer}
              >
                + Dodaj wariant odpowiedzi
              </button>
            </div>
          </fieldset>

          <div className="row row--between divider-top">
            <span className="subtle admin-form-note">
              Po utworzeniu referendum trafi do stanu{' '}
              <code className="mono">KEY_CEREMONY</code> i będzie oczekiwać na
              pobranie udziałów przez komisję.
            </span>
            <button
              type="submit"
              className="btn btn--primary btn--lg"
              disabled={creating}
            >
              {creating ? 'Tworzenie…' : 'Utwórz referendum'}
            </button>
          </div>
        </form>
      </section>

      <section aria-labelledby="admin-list-heading" className="stack">
        <h2 id="admin-list-heading" className="section-title">
          Wszystkie referenda
        </h2>

        {listState.status === 'loading' ? (
          <div
            className="card"
            aria-busy="true"
            aria-label="Ładowanie listy referendów"
          >
            <div className="skeleton skeleton--title" />
            <div className="skeleton skeleton--text" />
          </div>
        ) : listState.status === 'error' ? (
          <div className="card card--lg card--err" role="alert">
            <div className="callout callout--err callout--plain">
              <ErrorIcon />
              <div className="callout__body">
                <h3 className="callout__title">
                  Nie udało się wczytać listy referendów
                </h3>
                <p className="callout__text">{listState.error}</p>
              </div>
            </div>
            <div>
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
            </div>
          </div>
        ) : referendums.length === 0 ? (
          <div className="card card--dashed">
            <p className="muted empty-copy">
              Brak utworzonych referendów. Użyj formularza powyżej, aby utworzyć
              pierwsze głosowanie.
            </p>
          </div>
        ) : (
          <div
            className="table-wrapper"
            tabIndex={0}
            role="region"
            aria-labelledby="admin-table-caption"
          >
            <table className="data-table">
              <caption id="admin-table-caption">
                Zarządzanie referendami ({referendums.length}) — zamykanie
                głosowania dostępne wyłącznie dla statusu OPEN
              </caption>
              <thead>
                <tr>
                  <th scope="col">Referendum</th>
                  <th scope="col">Status</th>
                  <th scope="col">Warianty</th>
                  <th scope="col">Próg klucza</th>
                  <th scope="col">Akcje</th>
                </tr>
              </thead>
              <tbody>
                {referendums.map((ref) => {
                  const statusMeta = getStatusMeta(ref.status)
                  const isClosing = closingId === ref.id

                  return (
                    <tr key={ref.id}>
                      <th scope="row">
                        <div className="stack admin-table__title-cell">
                          <Link
                            to={`/referendums/${ref.id}`}
                            className="ref-card__title-link"
                          >
                            {ref.title}
                          </Link>
                          <span className="subtle mono admin-table__meta">
                            #{ref.id} · {ref.status}
                          </span>
                        </div>
                      </th>
                      <td data-label="Status">
                        <span className={`pill ${statusMeta.badgeClass}`}>
                          {statusMeta.showDot ? (
                            <span className="pill__dot" aria-hidden="true" />
                          ) : null}
                          {statusMeta.label}
                        </span>
                      </td>
                      <td data-label="Warianty" className="tabular">
                        {Array.isArray(ref.allowedAnswers)
                          ? ref.allowedAnswers.length
                          : 0}
                      </td>
                      <td data-label="Próg klucza" className="tabular">
                        {ref.tallyThreshold} z {ref.tallySharesTotal}
                      </td>
                      <td data-label="Akcje">
                        {ref.status === 'OPEN' ? (
                          <button
                            type="button"
                            className="btn btn--danger-outline btn--sm"
                            disabled={isClosing}
                            onClick={() => openCloseModal(ref)}
                          >
                            {isClosing ? 'Zamykanie…' : 'Zamknij głosowanie'}
                          </button>
                        ) : (
                          <span className="subtle">—</span>
                        )}
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {/* Close polls confirmation dialog */}
      <dialog
        ref={closeDialogRef}
        className="modal"
        closedby="any"
        aria-labelledby="close-ref-title"
        onClose={handleCloseDialogClose}
      >
        <div className="modal__header">
          <h1 id="close-ref-title" className="modal__title">
            Zamknąć głosowanie?
          </h1>
        </div>
        <div className="modal__body">
          <p className="muted note-inline">
            Zamierzasz zamknąć głosowanie w referendum:
          </p>
          <div className="card vote-confirm-box">
            <strong className="vote-confirm-box__choice">
              {closeTarget ? `#${closeTarget.id} · ${closeTarget.title}` : ''}
            </strong>
          </div>
          <div className="callout callout--warn">
            <WarnIcon />
            <div className="callout__body">
              <p className="callout__text">
                <strong>Operacja jest nieodwracalna.</strong> Urna zostanie
                zamrożona (<code className="mono">OPEN → CLOSED</code>), klucz
                podpisujący administratora zostanie trwale usunięty, a głosy
                pozostaną zaszyfrowane do momentu przekazania wymaganych
                udziałów klucza przez komisję.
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
          <button type="submit" value="confirm" className="btn btn--danger">
            Zamknij głosowanie
          </button>
        </form>
      </dialog>
    </>
  )
}
