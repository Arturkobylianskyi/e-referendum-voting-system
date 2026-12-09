export const TITLE_MAX_CHARS = 200
export const QUESTION_MAX_CHARS = 255
export const ANSWER_MIN_COUNT = 2
export const ANSWER_MAX_COUNT = 20
export const ANSWER_MAX_CHARS = 80
export const ANSWER_MAX_UTF8_BYTES = 120

const utf8Encoder = new TextEncoder()

export function utf8ByteLength(str) {
  return utf8Encoder.encode(String(str || '')).length
}

export function validateCreateReferendum({ title, question, answers }) {
  const errors = {
    title: '',
    question: '',
    answersGeneral: '',
    answers: answers.map(() => ''),
  }

  const rawTitle = String(title ?? '')
  const trimmedTitle = rawTitle.trim()
  if (!trimmedTitle) {
    errors.title = 'Podaj tytuł referendum (od 1 do 200 znaków).'
  } else if (rawTitle.length > TITLE_MAX_CHARS) {
    errors.title = `Tytuł może mieć maksymalnie ${TITLE_MAX_CHARS} znaków.`
  }

  const rawQuestion = String(question ?? '')
  const trimmedQuestion = rawQuestion.trim()
  if (!trimmedQuestion) {
    errors.question = 'Podaj pytanie referendalne (od 1 do 255 znaków).'
  } else if (rawQuestion.length > QUESTION_MAX_CHARS) {
    errors.question = `Pytanie może mieć maksymalnie ${QUESTION_MAX_CHARS} znaków.`
  }

  if (answers.length < ANSWER_MIN_COUNT || answers.length > ANSWER_MAX_COUNT) {
    errors.answersGeneral = `Referendum musi zawierać od ${ANSWER_MIN_COUNT} do ${ANSWER_MAX_COUNT} wariantów odpowiedzi.`
  }

  const normalizedCounts = new Map()
  for (const ans of answers) {
    const norm = String(ans ?? '').trim().toLowerCase()
    if (norm) {
      normalizedCounts.set(norm, (normalizedCounts.get(norm) || 0) + 1)
    }
  }

  answers.forEach((rawAns, idx) => {
    const raw = String(rawAns ?? '')
    const trimmed = raw.trim()
    if (!trimmed) {
      errors.answers[idx] = 'Wpisz treść wariantu odpowiedzi.'
    } else if (raw.includes(':')) {
      errors.answers[idx] =
        'Znak dwukropka (:) jest zabroniony w treści wariantu odpowiedzi.'
    } else if (raw.length > ANSWER_MAX_CHARS) {
      errors.answers[idx] = `Wariant może mieć maksymalnie ${ANSWER_MAX_CHARS} znaków.`
    } else if (utf8ByteLength(trimmed) > ANSWER_MAX_UTF8_BYTES) {
      errors.answers[idx] = `Wariant przekracza limit ${ANSWER_MAX_UTF8_BYTES} bajtów UTF-8.`
    } else if ((normalizedCounts.get(trimmed.toLowerCase()) || 0) > 1) {
      errors.answers[idx] =
        'Warianty odpowiedzi muszą być unikalne - zmień lub usuń duplikat.'
    }
  })

  const hasErrors = Boolean(
    errors.title ||
      errors.question ||
      errors.answersGeneral ||
      errors.answers.some(Boolean),
  )

  return { valid: !hasErrors, errors }
}

// Maps Spring Boot 400 Validation failed `details` onto form field slots
export function mapServerValidationDetails(details, answerCount) {
  const mapped = {
    title: '',
    question: '',
    answersGeneral: '',
    answers: Array.from({ length: answerCount }, () => ''),
    unmapped: [],
  }
  if (!details || typeof details !== 'object') return mapped

  for (const [field, message] of Object.entries(details)) {
    const msg = String(message || 'Nieprawidłowa wartość')
    if (field === 'title') {
      mapped.title = msg
    } else if (field === 'question') {
      mapped.question = msg
    } else if (field === 'allowedAnswers') {
      mapped.answersGeneral = msg
    } else {
      const idxMatch = /^allowedAnswers\[(\d+)\]$/.exec(field)
      if (idxMatch) {
        const idx = Number(idxMatch[1])
        if (idx >= 0 && idx < answerCount) {
          mapped.answers[idx] = msg
          continue
        }
      }
      mapped.unmapped.push(`${field}: ${msg}`)
    }
  }
  return mapped
}
