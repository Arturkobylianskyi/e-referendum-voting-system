const PENDING_BALLOT_PREFIX = 'eref_pending_ballot_v1_'

function storageKey(referendumId) {
  return `${PENDING_BALLOT_PREFIX}${referendumId}`
}

export function loadPendingBallot(referendumId, storage = globalThis.sessionStorage) {
  if (!storage || referendumId === undefined || referendumId === null) return null
  try {
    const raw = storage.getItem(storageKey(referendumId))
    if (!raw) return null
    const parsed = JSON.parse(raw)
    if (
      !parsed ||
      typeof parsed !== 'object' ||
      String(parsed.referendumId) !== String(referendumId) ||
      typeof parsed.vote !== 'string' ||
      typeof parsed.salt !== 'string' ||
      typeof parsed.commitmentDecimal !== 'string' ||
      typeof parsed.commitmentHex !== 'string' ||
      typeof parsed.cleanSignature !== 'string' ||
      typeof parsed.encryptedOpening !== 'string'
    ) {
      storage.removeItem(storageKey(referendumId))
      return null
    }
    return parsed
  } catch {
    try {
      storage.removeItem(storageKey(referendumId))
    } catch {
      // Ignore storage access errors
    }
    return null
  }
}

export function savePendingBallot(referendumId, ballot, storage = globalThis.sessionStorage) {
  if (!storage) return
  try {
    storage.setItem(storageKey(referendumId), JSON.stringify(ballot))
  } catch {
    // Ignore storage quota or privacy-mode errors
  }
}

export function clearPendingBallot(referendumId, storage = globalThis.sessionStorage) {
  if (!storage) return
  try {
    storage.removeItem(storageKey(referendumId))
  } catch {
    // Ignore storage access errors
  }
}

// Classifies backend 403 SecurityException messages from ElectionAdmin & VotingBlockchain
export function classifyBallotError(error) {
  const status = error?.status ?? 0
  const message = String(error?.message || '')
  const lower = message.toLowerCase()

  if (status === 401) return 'unauthorized'
  if (status === 403) {
    if (lower.includes('already received a blind signature')) return 'already_voted'
    if (lower.includes('polls are not open')) return 'polls_closed'
    if (lower.includes('already on the blockchain')) return 'already_submitted'
    return 'forbidden'
  }
  if (status === 409) return 'conflict'
  return 'other'
}

export function buildReceiptFilename(receipt) {
  return `potwierdzenie-referendum-${receipt.referendumId}-wpis-${receipt.blockIndex}.json`
}
