import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import {
  base64UrlEncode,
  buildAuthorizationUrl,
  buildLogoutUrl,
  computeCodeChallenge,
  decodeJwtPayload,
  generateRandomUrlSafe,
  getPrimaryRoleMeta,
  hasUserRole,
  isTokenExpired,
  parseUserFromToken,
  sanitizeReturnTo,
} from './auth.js'

function makeFakeJwt(payload) {
  const encodeJson = (obj) =>
    base64UrlEncode(new TextEncoder().encode(JSON.stringify(obj)))
  return `${encodeJson({ alg: 'RS256', typ: 'JWT' })}.${encodeJson(payload)}.signature`
}

describe('PKCE helpers', () => {
  it('generates RFC 7636 URL-safe random strings of expected length', () => {
    const v1 = generateRandomUrlSafe(32)
    const v2 = generateRandomUrlSafe(32)

    assert.equal(v1.length, 43)
    assert.match(v1, /^[A-Za-z0-9_-]+$/)
    assert.notEqual(v1, v2)
  })

  it('computes S256 code_challenge matching RFC 7636 Appendix B test vector', async () => {
    const verifier = 'dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk'
    const challenge = await computeCodeChallenge(verifier)

    assert.equal(challenge, 'E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM')
  })
})

describe('JWT decoding and role parsing', () => {
  it('parses sub, username, UTF-8 name, realm_access roles, and exp', () => {
    const token = makeFakeJwt({
      sub: 'u-123',
      preferred_username: 'commission1',
      name: 'Łukasz Żółć',
      realm_access: { roles: ['default-roles-ereferendum', 'COMMISSION'] },
      exp: 1900000000,
    })

    const user = parseUserFromToken(token)
    assert.deepEqual(user, {
      sub: 'u-123',
      username: 'commission1',
      name: 'Łukasz Żółć',
      roles: ['default-roles-ereferendum', 'COMMISSION'],
      exp: 1900000000,
    })

    assert.equal(hasUserRole(user, 'COMMISSION'), true)
    assert.equal(hasUserRole(user, 'ROLE_COMMISSION'), true)
    assert.equal(hasUserRole(user, 'ADMIN'), false)
    assert.equal(getPrimaryRoleMeta(user.roles).role, 'COMMISSION')
  })

  it('handles missing realm_access and falls back cleanly', () => {
    const token = makeFakeJwt({
      sub: 'u-456',
      preferred_username: 'guestlike',
      given_name: 'Jan',
      family_name: 'Kowalski',
      exp: 1900000000,
    })

    const user = parseUserFromToken(token)
    assert.equal(user.name, 'Jan Kowalski')
    assert.deepEqual(user.roles, [])
    assert.equal(getPrimaryRoleMeta(user.roles).role, 'NONE')
  })

  it('rejects malformed JWT strings', () => {
    assert.throws(() => decodeJwtPayload('not-a-jwt'))
    assert.throws(() => decodeJwtPayload('a..c'))
    assert.throws(() => decodeJwtPayload(null))
  })
})

describe('OIDC URL builders and safety helpers', () => {
  it('evaluates token expiry with leeway', () => {
    const nowMs = 1_700_000_000_000
    assert.equal(isTokenExpired(1_700_000_060, 15, nowMs), false)
    assert.equal(isTokenExpired(1_700_000_010, 15, nowMs), true)
    assert.equal(isTokenExpired(0, 15, nowMs), true)
  })

  it('sanitizes returnTo paths against open redirects and callback loops', () => {
    assert.equal(
      sanitizeReturnTo('/referendums/7?tab=ledger#block-0'),
      '/referendums/7?tab=ledger#block-0',
    )
    assert.equal(sanitizeReturnTo('https://evil.example/'), '/')
    assert.equal(sanitizeReturnTo('//evil.example/'), '/')
    assert.equal(sanitizeReturnTo('/auth/callback?code=abc'), '/')
  })

  it('builds Keycloak authorization and logout URLs with required OIDC params', () => {
    const authUrl = new URL(
      buildAuthorizationUrl({
        redirectUri: 'http://localhost:5173/auth/callback',
        codeChallenge: 'challenge-123',
        state: 'state-456',
      }),
    )
    assert.equal(
      authUrl.pathname,
      '/realms/ereferendum/protocol/openid-connect/auth',
    )
    assert.equal(authUrl.searchParams.get('client_id'), 'ereferendum-client')
    assert.equal(authUrl.searchParams.get('response_type'), 'code')
    assert.equal(authUrl.searchParams.get('code_challenge_method'), 'S256')
    assert.equal(authUrl.searchParams.get('code_challenge'), 'challenge-123')
    assert.equal(authUrl.searchParams.get('state'), 'state-456')

    const logoutUrl = new URL(
      buildLogoutUrl({
        idToken: 'id-token-xyz',
        postLogoutRedirectUri: 'http://localhost:5173/',
      }),
    )
    assert.equal(
      logoutUrl.pathname,
      '/realms/ereferendum/protocol/openid-connect/logout',
    )
    assert.equal(logoutUrl.searchParams.get('client_id'), 'ereferendum-client')
    assert.equal(logoutUrl.searchParams.get('id_token_hint'), 'id-token-xyz')
    assert.equal(
      logoutUrl.searchParams.get('post_logout_redirect_uri'),
      'http://localhost:5173/',
    )
  })
})
