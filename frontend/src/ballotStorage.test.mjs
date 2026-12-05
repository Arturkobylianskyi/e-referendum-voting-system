import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import {
  buildReceiptFilename,
  classifyBallotError,
  clearPendingBallot,
  loadPendingBallot,
  savePendingBallot,
} from './ballotStorage.js'

function createMemoryStorage() {
  const map = new Map()
  return {
    getItem: (k) => (map.has(k) ? map.get(k) : null),
    setItem: (k, v) => map.set(k, String(v)),
    removeItem: (k) => map.delete(k),
  }
}

describe('pending ballot storage and error classification', () => {
  it('persists, isolates by referendumId, and clears valid pending ballots', () => {
    const storage = createMemoryStorage()
    const ballot = {
      referendumId: 7,
      vote: 'Tak',
      salt: 'a'.repeat(64),
      commitmentDecimal: '123456',
      commitmentHex: '1e240',
      cleanSignature: '99999',
      encryptedOpening: 'QUJDRA==',
    }

    savePendingBallot(7, ballot, storage)
    assert.deepEqual(loadPendingBallot(7, storage), ballot)
    assert.equal(loadPendingBallot(8, storage), null)

    clearPendingBallot(7, storage)
    assert.equal(loadPendingBallot(7, storage), null)
  })

  it('drops corrupted or incomplete stored entries safely', () => {
    const storage = createMemoryStorage()
    storage.setItem('eref_pending_ballot_v1_3', '{not-json')
    assert.equal(loadPendingBallot(3, storage), null)
    assert.equal(storage.getItem('eref_pending_ballot_v1_3'), null)

    storage.setItem('eref_pending_ballot_v1_4', JSON.stringify({ referendumId: 4, vote: 'Tak' }))
    assert.equal(loadPendingBallot(4, storage), null)
  })

  it('classifies backend 403/401 SecurityException responses accurately', () => {
    assert.equal(
      classifyBallotError({
        status: 403,
        message: 'Rejected: Voter voter1 has already received a blind signature!',
      }),
      'already_voted',
    )
    assert.equal(
      classifyBallotError({ status: 403, message: 'Rejected: polls are not open' }),
      'polls_closed',
    )
    assert.equal(
      classifyBallotError({
        status: 403,
        message: 'Rejected: This ballot commitment is already on the blockchain',
      }),
      'already_submitted',
    )
    assert.equal(classifyBallotError({ status: 401, message: 'Unauthorized' }), 'unauthorized')
    assert.equal(
      buildReceiptFilename({ referendumId: 12, blockIndex: 0 }),
      'potwierdzenie-referendum-12-wpis-0.json',
    )
  })
})
