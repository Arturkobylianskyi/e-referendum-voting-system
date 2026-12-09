import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { computeCommitment } from './crypto.js'
import { evaluateVerification, parseReceiptJson } from './verifyVote.js'

describe('vote receipt verification across all referendum statuses', () => {
  it('finds block index 0 and distinguishes KEY_CEREMONY, OPEN, and CLOSED', async () => {
    const salt = '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef'
    const { commitmentHex } = await computeCommitment('Ścieżka rowerowa', salt)
    const block0 = {
      index: 0,
      commitmentHex,
      status: '[SEALED]',
      revealedSalt: null,
    }

    const empty = await evaluateVerification({
      referendum: { id: 1, status: 'OPEN', chainValid: true, blocks: [block0] },
      commitmentInput: '   ',
    })
    assert.equal(empty.checked, false)
    assert.equal(empty.kind, 'warn')

    const keyCeremony = await evaluateVerification({
      referendum: {
        id: 1,
        status: 'KEY_CEREMONY',
        claimedShares: 1,
        tallySharesTotal: 3,
        chainValid: true,
        blocks: [],
      },
      commitmentInput: commitmentHex,
    })
    assert.equal(keyCeremony.checked, true)
    assert.equal(keyCeremony.kind, 'info')
    assert.equal(keyCeremony.blockIndex, null)

    const open = await evaluateVerification({
      referendum: {
        id: 2,
        status: 'OPEN',
        chainValid: true,
        blocks: [block0],
      },
      commitmentInput: `0x00${commitmentHex.toUpperCase()}`,
    })
    assert.equal(open.checked, true)
    assert.equal(open.kind, 'ok')
    assert.equal(open.blockIndex, 0)
    assert.doesNotMatch(open.title, /#\d+/)
    assert.doesNotMatch(open.detail, /#\d+/)

    const closed = await evaluateVerification({
      referendum: {
        id: 2,
        status: 'CLOSED',
        submittedShares: 1,
        tallyThreshold: 2,
        chainValid: false,
        blocks: [block0],
      },
      commitmentInput: commitmentHex,
    })
    assert.equal(closed.checked, true)
    assert.equal(closed.kind, 'info')
    assert.equal(closed.blockIndex, 0)
    assert.equal(closed.chainWarning, true)
    assert.doesNotMatch(closed.title, /#\d+/)
    assert.doesNotMatch(closed.detail, /#\d+/)

    for (const status of ['OPEN', 'CLOSED']) {
      const tampered = await evaluateVerification({
        referendum: {
          id: 2,
          status,
          submittedShares: 1,
          tallyThreshold: 2,
          chainValid: true,
          blocks: [block0],
        },
        commitmentInput: commitmentHex,
        receiptVote: 'Inna opcja',
        receiptSalt: salt,
      })
      assert.equal(tampered.checked, true)
      assert.equal(tampered.kind, 'err')
      assert.equal(tampered.blockIndex, 0)
    }
  })

  it('verifies local SHA-256(vote:salt) against block #0 in TALLIED state and flags mismatches', async () => {
    const vote = 'Ścieżka rowerowa'
    const salt = 'fedcba9876543210fedcba9876543210fedcba9876543210fedcba9876543210'
    const { commitmentHex } = await computeCommitment(vote, salt)

    const talliedRef = {
      id: 9,
      status: 'TALLIED',
      chainValid: true,
      blocks: [
        {
          index: 0,
          commitmentHex,
          status: vote,
          revealedSalt: salt,
        },
      ],
    }

    const ok = await evaluateVerification({
      referendum: talliedRef,
      commitmentInput: commitmentHex,
      receiptVote: vote,
      receiptSalt: salt,
    })
    assert.equal(ok.checked, true)
    assert.equal(ok.kind, 'ok')
    assert.equal(ok.blockIndex, 0)
    assert.doesNotMatch(ok.title, /#\d+/)
    assert.doesNotMatch(ok.detail, /#\d+/)

    const wrongVote = await evaluateVerification({
      referendum: talliedRef,
      commitmentInput: commitmentHex,
      receiptVote: 'Inna opcja',
      receiptSalt: salt,
    })
    assert.equal(wrongVote.checked, true)
    assert.equal(wrongVote.kind, 'err')
    assert.equal(wrongVote.blockIndex, 0)
    assert.doesNotMatch(wrongVote.title, /#\d+/)

    const invalidBlock = await evaluateVerification({
      referendum: {
        ...talliedRef,
        blocks: [
          {
            index: 0,
            commitmentHex,
            status: '[INVALID: Corrupted opening]',
            revealedSalt: null,
          },
        ],
      },
      commitmentInput: commitmentHex,
      receiptVote: vote,
      receiptSalt: salt,
    })
    assert.equal(invalidBlock.checked, true)
    assert.equal(invalidBlock.kind, 'err')
    assert.equal(invalidBlock.blockIndex, 0)
    assert.doesNotMatch(invalidBlock.title, /#\d+/)
    assert.doesNotMatch(invalidBlock.detail, /#\d+/)
  })

  it('parses valid receipt JSON and rejects invalid files', () => {
    const parsed = parseReceiptJson(
      JSON.stringify({
        referendumId: 5,
        blockIndex: 0,
        commitmentHex: 'abc123',
        vote: 'Tak',
        salt: '00ff',
      }),
    )
    assert.deepEqual(parsed, {
      referendumId: 5,
      commitmentHex: 'abc123',
      vote: 'Tak',
      salt: '00ff',
    })

    assert.throws(() => parseReceiptJson('{bad-json'))
    assert.throws(() => parseReceiptJson(JSON.stringify({ vote: 'Tak' })))
  })
})
