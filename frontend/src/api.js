const API_BASE = '/api/referendums'

export class ApiError extends Error {
  constructor(status, message, details = null) {
    super(message)
    this.name = 'ApiError'
    this.status = status
    this.details = details
  }
}

async function parseResponseBody(response) {
  const text = await response.text()
  if (!text) return null
  try {
    return JSON.parse(text)
  } catch {
    return null
  }
}

function toApiError(response, payload) {
  const message =
    (payload && typeof payload.error === 'string' && payload.error.trim()) ||
    response.statusText ||
    `HTTP ${response.status}`
  const details =
    payload &&
    payload.details &&
    typeof payload.details === 'object' &&
    !Array.isArray(payload.details)
      ? payload.details
      : null
  return new ApiError(response.status, message, details)
}

async function request(
  path,
  { method = 'GET', body, accessToken, signal, anonymous = false, requireAuth = false } = {},
) {
  if (requireAuth && !accessToken) {
    throw new ApiError(401, 'Brak aktywnej sesji użytkownika.')
  }

  const headers = { Accept: 'application/json' }
  if (body !== undefined) {
    headers['Content-Type'] = 'application/json'
  }
  if (!anonymous && accessToken) {
    headers.Authorization = `Bearer ${accessToken}`
  }

  const init = {
    method,
    headers,
    signal,
    ...(anonymous ? { credentials: 'omit' } : {}),
    ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
  }

  const response = await fetch(`${API_BASE}${path}`, init)
  const payload = await parseResponseBody(response)

  if (!response.ok) {
    throw toApiError(response, payload)
  }
  return payload
}

function encodeId(id) {
  return encodeURIComponent(String(id))
}

// 1. GET /api/referendums (Public)
export function listReferendums({ signal } = {}) {
  return request('', { signal })
}

// 2. GET /api/referendums/{id}/keys (Public, lightweight)
export function getReferendumKeys(id, { signal } = {}) {
  return request(`/${encodeId(id)}/keys`, { signal })
}

// 3. GET /api/referendums/{id} (Public, full details + audit)
export function getReferendumDetails(id, { signal } = {}) {
  return request(`/${encodeId(id)}`, { signal })
}

// 4. POST /api/referendums (ROLE_ADMIN)
export function createReferendum({ title, question, allowedAnswers }, accessToken) {
  return request('', {
    method: 'POST',
    body: { title, question, allowedAnswers },
    accessToken,
    requireAuth: true,
  })
}

// 5. POST /api/referendums/{id}/shares/claim (ROLE_COMMISSION)
export function claimKeyShare(id, accessToken) {
  return request(`/${encodeId(id)}/shares/claim`, {
    method: 'POST',
    accessToken,
    requireAuth: true,
  })
}

// 5b. GET /api/referendums/{id}/shares/status (ROLE_COMMISSION)
export function getKeyShareStatus(id, accessToken, { signal } = {}) {
  return request(`/${encodeId(id)}/shares/status`, {
    accessToken,
    requireAuth: true,
    signal,
  })
}

// 6a. GET /api/referendums/{id}/authorization (ROLE_VOTER)
export function getVoterAuthorizationStatus(id, accessToken, { signal } = {}) {
  return request(`/${encodeId(id)}/authorization`, {
    accessToken,
    requireAuth: true,
    signal,
  })
}

// 6. POST /api/referendums/{id}/authorize (ROLE_VOTER)
export function authorizeBallot(id, { blindedMessage }, accessToken) {
  return request(`/${encodeId(id)}/authorize`, {
    method: 'POST',
    body: { blindedMessage },
    accessToken,
    requireAuth: true,
  })
}

// 7. POST /api/referendums/{id}/ballots (Public / strictly anonymous - never sends Authorization or cookies)
export function submitBallot(id, { commitmentX, cleanSignature, encryptedOpening }) {
  return request(`/${encodeId(id)}/ballots`, {
    method: 'POST',
    body: { commitmentX, cleanSignature, encryptedOpening },
    anonymous: true,
  })
}

// 8. POST /api/referendums/{id}/close (ROLE_ADMIN)
export function closeReferendum(id, accessToken) {
  return request(`/${encodeId(id)}/close`, {
    method: 'POST',
    accessToken,
    requireAuth: true,
  })
}

// 9. POST /api/referendums/{id}/shares/submit (ROLE_COMMISSION)
export function submitKeyShare(id, { shareIndex, shareValue }, accessToken) {
  return request(`/${encodeId(id)}/shares/submit`, {
    method: 'POST',
    body: { shareIndex, shareValue },
    accessToken,
    requireAuth: true,
  })
}
