const SHARE_VALUE_MAX_LENGTH = 80
const HEX_PATTERN = /^[0-9a-fA-F]+$/

export function buildShareFilename(referendumId, shareIndex) {
  return `udzial-referendum-${referendumId}-czesc-${shareIndex}.json`
}

export function buildSharePayload(claimResponse) {
  return {
    referendumId: claimResponse.referendumId,
    shareIndex: claimResponse.shareIndex,
    shareValue: claimResponse.shareValue,
    tallyPublicKeyFingerprint: claimResponse.tallyPublicKeyFingerprint,
  }
}

export function normalizeShareHex(rawValue) {
  return String(rawValue ?? '')
    .trim()
    .replace(/^0x/i, '')
}

export function validateShareSubmission({ shareIndex, shareValue }) {
  const errors = { shareIndex: '', shareValue: '' }

  const rawIdx = String(shareIndex ?? '').trim()
  const parsedIdx = Number(rawIdx)
  if (!rawIdx || !Number.isInteger(parsedIdx) || parsedIdx < 1) {
    errors.shareIndex = 'Indeks udziału musi być liczbą całkowitą ≥ 1.'
  }

  const normalizedValue = normalizeShareHex(shareValue)
  if (!normalizedValue) {
    errors.shareValue = 'Podaj wartość udziału klucza (hex) lub wczytaj plik .json.'
  } else if (normalizedValue.length > SHARE_VALUE_MAX_LENGTH) {
    errors.shareValue = `Wartość udziału nie może przekraczać ${SHARE_VALUE_MAX_LENGTH} znaków.`
  } else if (!HEX_PATTERN.test(normalizedValue)) {
    errors.shareValue = 'Wartość udziału musi składać się wyłącznie ze znaków szesnastkowych (0–9, a–f).'
  }

  return {
    valid: !errors.shareIndex && !errors.shareValue,
    errors,
    normalized: {
      shareIndex: parsedIdx,
      shareValue: normalizedValue,
    },
  }
}

export function parseShareFileJson(rawText, expectedReferendumId) {
  const data = JSON.parse(String(rawText || ''))
  if (!data || typeof data !== 'object' || Array.isArray(data)) {
    throw new Error('Plik udziału musi zawierać obiekt JSON.')
  }

  const parsedIdx = Number(data.shareIndex)
  if (!Number.isInteger(parsedIdx) || parsedIdx < 1) {
    throw new Error('Brak poprawnego pola shareIndex (liczba całkowita ≥ 1) w pliku.')
  }

  const normalizedValue = normalizeShareHex(data.shareValue)
  if (
    !normalizedValue ||
    normalizedValue.length > SHARE_VALUE_MAX_LENGTH ||
    !HEX_PATTERN.test(normalizedValue)
  ) {
    throw new Error('Brak poprawnego szesnastkowego pola shareValue w pliku.')
  }

  const fileRefId =
    data.referendumId !== undefined &&
    data.referendumId !== null &&
    String(data.referendumId).trim() !== ''
      ? Number(data.referendumId)
      : null

  const normalizedRefId = Number.isFinite(fileRefId) ? fileRefId : null
  const referendumMismatch =
    normalizedRefId !== null &&
    expectedReferendumId !== undefined &&
    expectedReferendumId !== null &&
    String(normalizedRefId) !== String(expectedReferendumId)

  return {
    referendumId: normalizedRefId,
    shareIndex: parsedIdx,
    shareValue: normalizedValue,
    tallyPublicKeyFingerprint:
      typeof data.tallyPublicKeyFingerprint === 'string'
        ? data.tallyPublicKeyFingerprint
        : null,
    referendumMismatch,
  }
}

export function classifyCommissionError(error) {
  const status = error?.status ?? 0
  const lower = String(error?.message || '').toLowerCase()

  if (status === 401) return 'unauthorized'
  if (status === 403) {
    if (lower.includes('already claimed')) return 'already_claimed'
    if (lower.includes('does not hold a key share')) return 'not_holder'
    if (lower.includes('invalid key share')) return 'invalid_share'
    return 'forbidden'
  }
  if (status === 409) {
    if (lower.includes('already submitted')) return 'already_submitted'
    if (lower.includes('ceremony') || lower.includes('all key shares')) {
      return 'ceremony_complete'
    }
    if (lower.includes('while polls are closed')) return 'wrong_state'
    return 'conflict'
  }
  return 'other'
}
