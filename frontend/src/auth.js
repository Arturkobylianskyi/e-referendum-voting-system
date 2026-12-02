export const KEYCLOAK_ISSUER =
  import.meta.env?.VITE_KEYCLOAK_ISSUER ||
  'http://localhost:8081/realms/ereferendum'
export const KEYCLOAK_CLIENT_ID =
  import.meta.env?.VITE_KEYCLOAK_CLIENT_ID || 'ereferendum-client'

const CALLBACK_PATH = '/auth/callback'
const SESSION_KEY = 'eref_oidc_session_v1'
const TX_KEY = 'eref_oidc_tx_v1'
const TOKEN_REFRESH_LEAD_SECONDS = 30

const ROLE_META = {
  ADMIN: {
    role: 'ADMIN',
    label: 'Administrator',
    badgeClass: 'pill--admin',
    avatarClass: 'user-avatar--admin',
  },
  COMMISSION: {
    role: 'COMMISSION',
    label: 'Komisja',
    badgeClass: 'pill--commission',
    avatarClass: 'user-avatar--commission',
  },
  VOTER: {
    role: 'VOTER',
    label: 'Wyborca',
    badgeClass: 'pill--ok',
    avatarClass: '',
  },
}

const FALLBACK_ROLE_META = {
  role: 'NONE',
  label: 'Bez roli',
  badgeClass: 'pill--neutral',
  avatarClass: 'user-avatar--warn',
}

export function base64UrlEncode(bytes) {
  let binary = ''
  for (let i = 0; i < bytes.length; i += 1) {
    binary += String.fromCharCode(bytes[i])
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}

export function base64UrlDecodeToString(input) {
  const normalized = String(input).replace(/-/g, '+').replace(/_/g, '/')
  const padLen = (4 - (normalized.length % 4)) % 4
  const binary = atob(normalized + '='.repeat(padLen))
  const bytes = new Uint8Array(binary.length)
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i)
  }
  return new TextDecoder().decode(bytes)
}

export function generateRandomUrlSafe(byteLength = 32) {
  const bytes = new Uint8Array(byteLength)
  globalThis.crypto.getRandomValues(bytes)
  return base64UrlEncode(bytes)
}

export async function computeCodeChallenge(codeVerifier) {
  const encoded = new TextEncoder().encode(codeVerifier)
  const digest = await globalThis.crypto.subtle.digest('SHA-256', encoded)
  return base64UrlEncode(new Uint8Array(digest))
}

export function decodeJwtPayload(token) {
  if (typeof token !== 'string') {
    throw new Error('Invalid JWT: token must be a string')
  }
  const parts = token.split('.')
  if (parts.length !== 3 || !parts[1]) {
    throw new Error('Invalid JWT: expected 3 dot-separated segments')
  }
  const json = base64UrlDecodeToString(parts[1])
  const payload = JSON.parse(json)
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
    throw new Error('Invalid JWT: payload must be a JSON object')
  }
  return payload
}

export function parseUserFromToken(accessToken) {
  const payload = decodeJwtPayload(accessToken)
  const rawRoles = payload.realm_access?.roles
  const roles = Array.isArray(rawRoles)
    ? rawRoles.filter((role) => typeof role === 'string')
    : []

  const username = payload.preferred_username || payload.sub || ''
  const fullName =
    payload.name ||
    [payload.given_name, payload.family_name].filter(Boolean).join(' ') ||
    username

  return {
    sub: typeof payload.sub === 'string' ? payload.sub : '',
    username,
    name: fullName,
    roles,
    exp: typeof payload.exp === 'number' ? payload.exp : 0,
  }
}

export function hasUserRole(user, role) {
  if (!user || !Array.isArray(user.roles) || !role) return false
  const normalized = String(role).replace(/^ROLE_/, '')
  return user.roles.includes(normalized)
}

export function getPrimaryRoleMeta(roles) {
  if (!Array.isArray(roles)) return FALLBACK_ROLE_META
  if (roles.includes('ADMIN')) return ROLE_META.ADMIN
  if (roles.includes('COMMISSION')) return ROLE_META.COMMISSION
  if (roles.includes('VOTER')) return ROLE_META.VOTER
  return FALLBACK_ROLE_META
}

export function getInitials(name) {
  const parts = String(name || 'U')
    .trim()
    .split(/\s+/)
    .filter(Boolean)
  return (parts.map((p) => p.charAt(0)).join('') || 'U')
    .slice(0, 2)
    .toUpperCase()
}

export function isTokenExpired(exp, leewaySeconds = 15, nowMs = Date.now()) {
  if (typeof exp !== 'number' || exp <= 0) return true
  return nowMs >= (exp - leewaySeconds) * 1000
}

export function sanitizeReturnTo(path) {
  if (typeof path !== 'string') return '/'
  const trimmed = path.trim()
  if (!trimmed.startsWith('/') || trimmed.startsWith('//')) return '/'
  if (trimmed.startsWith(CALLBACK_PATH)) return '/'
  return trimmed
}

export function buildAuthorizationUrl({ redirectUri, codeChallenge, state }) {
  const url = new URL(`${KEYCLOAK_ISSUER}/protocol/openid-connect/auth`)
  url.searchParams.set('client_id', KEYCLOAK_CLIENT_ID)
  url.searchParams.set('redirect_uri', redirectUri)
  url.searchParams.set('response_type', 'code')
  url.searchParams.set('scope', 'openid profile email')
  url.searchParams.set('code_challenge', codeChallenge)
  url.searchParams.set('code_challenge_method', 'S256')
  url.searchParams.set('state', state)
  return url.toString()
}

export function buildLogoutUrl({ idToken, postLogoutRedirectUri }) {
  const url = new URL(`${KEYCLOAK_ISSUER}/protocol/openid-connect/logout`)
  url.searchParams.set('client_id', KEYCLOAK_CLIENT_ID)
  url.searchParams.set('post_logout_redirect_uri', postLogoutRedirectUri)
  if (idToken) {
    url.searchParams.set('id_token_hint', idToken)
  }
  return url.toString()
}

function getRedirectUri() {
  return `${window.location.origin}${CALLBACK_PATH}`
}

function createSessionFromTokenResponse(data, fallbackRefreshToken = null) {
  if (!data?.access_token) {
    throw new Error('Keycloak response did not include an access_token')
  }
  const user = parseUserFromToken(data.access_token)
  return {
    accessToken: data.access_token,
    refreshToken: data.refresh_token || fallbackRefreshToken,
    idToken: data.id_token || null,
    user,
  }
}

export function saveStoredSession(session) {
  try {
    sessionStorage.setItem(SESSION_KEY, JSON.stringify(session))
  } catch {
    // Ignore storage quota or privacy-mode errors
  }
}

export function clearStoredSession() {
  try {
    sessionStorage.removeItem(SESSION_KEY)
    sessionStorage.removeItem(TX_KEY)
  } catch {
    // Ignore storage access errors
  }
}

export function loadStoredSession() {
  try {
    const raw = sessionStorage.getItem(SESSION_KEY)
    if (!raw) return null
    const parsed = JSON.parse(raw)
    if (!parsed?.accessToken) {
      sessionStorage.removeItem(SESSION_KEY)
      return null
    }
    const user = parseUserFromToken(parsed.accessToken)
    const session = {
      accessToken: parsed.accessToken,
      refreshToken: parsed.refreshToken || null,
      idToken: parsed.idToken || null,
      user,
    }
    if (isTokenExpired(user.exp, 0) && !session.refreshToken) {
      sessionStorage.removeItem(SESSION_KEY)
      return null
    }
    return session
  } catch {
    clearStoredSession()
    return null
  }
}

export async function startLogin(returnTo = '/') {
  const codeVerifier = generateRandomUrlSafe(32)
  const codeChallenge = await computeCodeChallenge(codeVerifier)
  const state = generateRandomUrlSafe(24)
  const safeReturnTo = sanitizeReturnTo(returnTo)

  sessionStorage.setItem(
    TX_KEY,
    JSON.stringify({ state, codeVerifier, returnTo: safeReturnTo }),
  )

  const authUrl = buildAuthorizationUrl({
    redirectUri: getRedirectUri(),
    codeChallenge,
    state,
  })
  window.location.assign(authUrl)
}

// Deduplicate single-use authorization code exchange across React StrictMode remounts
const callbackExchanges = new Map()

async function postTokenRequest(params) {
  const response = await fetch(`${KEYCLOAK_ISSUER}/protocol/openid-connect/token`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams(params),
  })

  const data = await response.json().catch(() => ({}))
  if (!response.ok) {
    const detail =
      data.error_description || data.error || `HTTP ${response.status}`
    throw new Error(`OIDC token request failed: ${detail}`)
  }
  return data
}

export function exchangeAuthorizationCode({ code, state }) {
  if (!code || !state) {
    return Promise.reject(
      new Error('Missing authorization code or state parameter'),
    )
  }

  const existing = callbackExchanges.get(code)
  if (existing) return existing

  const promise = (async () => {
    const rawTx = sessionStorage.getItem(TX_KEY)
    if (!rawTx) {
      throw new Error(
        'Missing OIDC PKCE state in sessionStorage (expired or opened in a different tab)',
      )
    }

    let tx
    try {
      tx = JSON.parse(rawTx)
    } catch {
      sessionStorage.removeItem(TX_KEY)
      throw new Error('Corrupted OIDC PKCE state in sessionStorage')
    }

    sessionStorage.removeItem(TX_KEY)

    if (!tx.state || tx.state !== state || !tx.codeVerifier) {
      throw new Error('OIDC state mismatch or missing PKCE code_verifier')
    }

    const tokenData = await postTokenRequest({
      grant_type: 'authorization_code',
      client_id: KEYCLOAK_CLIENT_ID,
      code,
      redirect_uri: getRedirectUri(),
      code_verifier: tx.codeVerifier,
    })

    const session = createSessionFromTokenResponse(tokenData)
    saveStoredSession(session)
    return {
      session,
      returnTo: sanitizeReturnTo(tx.returnTo),
    }
  })()

  callbackExchanges.set(code, promise)
  return promise
}

let inFlightRefresh = null

export function refreshSession(refreshToken) {
  if (!refreshToken) return Promise.resolve(null)
  if (inFlightRefresh) return inFlightRefresh

  inFlightRefresh = (async () => {
    try {
      const tokenData = await postTokenRequest({
        grant_type: 'refresh_token',
        client_id: KEYCLOAK_CLIENT_ID,
        refresh_token: refreshToken,
      })
      const session = createSessionFromTokenResponse(tokenData, refreshToken)
      saveStoredSession(session)
      return session
    } catch {
      clearStoredSession()
      return null
    } finally {
      inFlightRefresh = null
    }
  })()

  return inFlightRefresh
}

export function getRefreshDelayMs(exp, nowMs = Date.now()) {
  if (typeof exp !== 'number' || exp <= 0) return 0
  return Math.max(0, (exp - TOKEN_REFRESH_LEAD_SECONDS) * 1000 - nowMs)
}

export function logoutFromKeycloak(idToken) {
  clearStoredSession()
  const logoutUrl = buildLogoutUrl({
    idToken,
    postLogoutRedirectUri: `${window.location.origin}/`,
  })
  window.location.assign(logoutUrl)
}
