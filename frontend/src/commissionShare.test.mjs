import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import {
  buildShareFilename,
  buildSharePayload,
  classifyCommissionError,
  parseShareFileJson,
  validateShareSubmission,
} from './commissionShare.js'

describe('commission key share file and validation helpers', () => {
  it('builds share download filename and clean JSON payload', () => {
    assert.equal(buildShareFilename(7, 2), 'udzial-referendum-7-czesc-2.json')
    assert.deepEqual(
      buildSharePayload({
        referendumId: 7,
        shareIndex: 2,
        shareValue: 'abcdef1234',
        tallyPublicKeyFingerprint: '998877',
        claimedShares: 2,
        totalShares: 3,
        status: 'KEY_CEREMONY',
      }),
      {
        referendumId: 7,
        shareIndex: 2,
        shareValue: 'abcdef1234',
        tallyPublicKeyFingerprint: '998877',
      },
    )
  })

  it('parses valid share JSON and flags referendumId mismatch without losing fields', () => {
    const matching = parseShareFileJson(
      JSON.stringify({
        referendumId: 5,
        shareIndex: 1,
        shareValue: '0x00abCD12',
        tallyPublicKeyFingerprint: 'ff00',
      }),
      5,
    )
    assert.equal(matching.referendumId, 5)
    assert.equal(matching.shareIndex, 1)
    assert.equal(matching.shareValue, '00abCD12')
    assert.equal(matching.referendumMismatch, false)

    const mismatched = parseShareFileJson(
      JSON.stringify({
        referendumId: 9,
        shareIndex: 3,
        shareValue: 'deadbeef',
      }),
      5,
    )
    assert.equal(mismatched.referendumId, 9)
    assert.equal(mismatched.shareIndex, 3)
    assert.equal(mismatched.referendumMismatch, true)

    assert.throws(() => parseShareFileJson('{invalid', 5))
    assert.throws(() =>
      parseShareFileJson(JSON.stringify({ shareIndex: 0, shareValue: 'abcd' }), 5),
    )
    assert.throws(() =>
      parseShareFileJson(JSON.stringify({ shareIndex: 1, shareValue: 'xyz!' }), 5),
    )
  })

  it('validates manual share submission inputs matching SubmitKeyShareRequest', () => {
    const ok = validateShareSubmission({ shareIndex: '2', shareValue: ' 0x1a2B3c ' })
    assert.equal(ok.valid, true)
    assert.deepEqual(ok.normalized, { shareIndex: 2, shareValue: '1a2B3c' })

    const bad = validateShareSubmission({ shareIndex: '0', shareValue: 'not-hex' })
    assert.equal(bad.valid, false)
    assert.ok(bad.errors.shareIndex)
    assert.ok(bad.errors.shareValue)

    const tooLong = validateShareSubmission({
      shareIndex: '1',
      shareValue: 'a'.repeat(81),
    })
    assert.equal(tooLong.valid, false)
    assert.ok(tooLong.errors.shareValue)
  })

  it('classifies backend 403/409 commission responses accurately', () => {
    assert.equal(
      classifyCommissionError({
        status: 403,
        message: 'Rejected: member has already claimed a key share',
      }),
      'already_claimed',
    )
    assert.equal(
      classifyCommissionError({ status: 409, message: 'Key ceremony is already complete' }),
      'ceremony_complete',
    )
    assert.equal(
      classifyCommissionError({
        status: 403,
        message: 'Rejected: caller does not hold a key share for this referendum',
      }),
      'not_holder',
    )
    assert.equal(
      classifyCommissionError({ status: 403, message: 'Rejected: invalid key share' }),
      'invalid_share',
    )
    assert.equal(
      classifyCommissionError({ status: 409, message: 'Key share already submitted' }),
      'already_submitted',
    )
    assert.equal(
      classifyCommissionError({
        status: 409,
        message: 'Key shares can only be submitted while polls are CLOSED',
      }),
      'wrong_state',
    )
  })
})
