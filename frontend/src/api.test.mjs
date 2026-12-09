import assert from 'node:assert/strict'
import { afterEach, describe, it } from 'node:test'
import {
  ApiError,
  authorizeBallot,
  createReferendum,
  getKeyShareStatus,
  getVoterAuthorizationStatus,
  listReferendums,
  submitBallot,
} from './api.js'

const originalFetch = globalThis.fetch

afterEach(() => {
  globalThis.fetch = originalFetch
})

describe('api client', () => {
  it('submits ballots strictly anonymously without Authorization header and with credentials omit', async () => {
    let capturedUrl = null
    let capturedInit = null

    globalThis.fetch = async (url, init) => {
      capturedUrl = url
      capturedInit = init
      return new Response(JSON.stringify({ blockIndex: 0 }), {
        status: 201,
        headers: { 'Content-Type': 'application/json' },
      })
    }

    const res = await submitBallot(
      42,
      {
        commitmentX: '12345',
        cleanSignature: '67890',
        encryptedOpening: 'QUJDRA==',
      },
      'should-never-be-sent',
    )

    assert.deepEqual(res, { blockIndex: 0 })
    assert.equal(capturedUrl, '/api/referendums/42/ballots')
    assert.equal(capturedInit.method, 'POST')
    assert.equal(capturedInit.credentials, 'omit')
    assert.equal('Authorization' in capturedInit.headers, false)
    assert.deepEqual(JSON.parse(capturedInit.body), {
      commitmentX: '12345',
      cleanSignature: '67890',
      encryptedOpening: 'QUJDRA==',
    })
  })

  it('sends Bearer token on authenticated endpoints and rejects when token is missing', async () => {
    let capturedAuth = null

    globalThis.fetch = async (_url, init) => {
      capturedAuth = init.headers.Authorization
      return new Response(JSON.stringify({ blindSignature: '999' }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      })
    }

    const res = await authorizeBallot(5, { blindedMessage: '111' }, 'jwt-abc')
    assert.deepEqual(res, { blindSignature: '999' })
    assert.equal(capturedAuth, 'Bearer jwt-abc')

    globalThis.fetch = async (url, init) => {
      capturedAuth = `${init.method} ${url} ${init.headers.Authorization}`
      return new Response(JSON.stringify({ authorized: true }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      })
    }
    const authStatus = await getVoterAuthorizationStatus(5, 'jwt-abc')
    assert.deepEqual(authStatus, { authorized: true })
    assert.equal(capturedAuth, 'GET /api/referendums/5/authorization Bearer jwt-abc')

    globalThis.fetch = async (url, init) => {
      capturedAuth = `${init.method} ${url} ${init.headers.Authorization}`
      return new Response(JSON.stringify({ claimed: true, submitted: false }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      })
    }
    const shareStatus = await getKeyShareStatus(5, 'jwt-comm')
    assert.deepEqual(shareStatus, { claimed: true, submitted: false })
    assert.equal(capturedAuth, 'GET /api/referendums/5/shares/status Bearer jwt-comm')

    await assert.rejects(
      () => createReferendum({ title: 'T', question: 'Q', allowedAnswers: ['A', 'B'] }, null),
      (err) => err instanceof ApiError && err.status === 401,
    )
  })

  it('parses GlobalExceptionHandler error and validation details into ApiError', async () => {
    globalThis.fetch = async () =>
      new Response(
        JSON.stringify({
          error: 'Validation failed',
          details: { title: 'Title cannot be blank' },
        }),
        { status: 400, headers: { 'Content-Type': 'application/json' } },
      )

    await assert.rejects(
      () => listReferendums(),
      (err) =>
        err instanceof ApiError &&
        err.status === 400 &&
        err.message === 'Validation failed' &&
        err.details?.title === 'Title cannot be blank',
    )
  })
})
