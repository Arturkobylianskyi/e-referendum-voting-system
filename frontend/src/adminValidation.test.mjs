import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import {
  mapServerValidationDetails,
  utf8ByteLength,
  validateCreateReferendum,
} from './adminValidation.js'

describe('admin referendum creation validation', () => {
  it('accepts valid title, question, and unique Polish answers', () => {
    const res = validateCreateReferendum({
      title: 'Budżet obywatelski 2027',
      question: 'Który projekt zrealizować w pierwszej kolejności?',
      answers: ['Ścieżka rowerowa', 'Zielony park'],
    })
    assert.equal(res.valid, true)
    assert.equal(res.errors.title, '')
    assert.equal(res.errors.question, '')
    assert.deepEqual(res.errors.answers, ['', ''])
  })

  it('rejects blank fields, colons, duplicates, and over-limit UTF-8 byte lengths', () => {
    // 41 * 3-byte UTF-8 char = 123 bytes (> 120 bytes) while only 41 chars (<= 80 chars)
    const heavyUtf8 = '€'.repeat(41)
    assert.equal(heavyUtf8.length, 41)
    assert.equal(utf8ByteLength(heavyUtf8), 123)

    const res = validateCreateReferendum({
      title: '   ',
      question: 'Q'.repeat(256),
      answers: ['Opcja:1', 'Tak', ' tak ', heavyUtf8, ''],
    })

    assert.equal(res.valid, false)
    assert.ok(res.errors.title)
    assert.ok(res.errors.question)
    assert.match(res.errors.answers[0], /dwukropka/i)
    assert.match(res.errors.answers[1], /unikalne/i)
    assert.match(res.errors.answers[2], /unikalne/i)
    assert.match(res.errors.answers[3], /120 bajtów/i)
    assert.ok(res.errors.answers[4])
  })

  it('enforces answer count boundaries (2..20)', () => {
    const tooFew = validateCreateReferendum({
      title: 'T',
      question: 'Q',
      answers: ['Tylko jedna'],
    })
    assert.equal(tooFew.valid, false)
    assert.ok(tooFew.errors.answersGeneral)

    const tooMany = validateCreateReferendum({
      title: 'T',
      question: 'Q',
      answers: Array.from({ length: 21 }, (_, i) => `Opcja ${i + 1}`),
    })
    assert.equal(tooMany.valid, false)
    assert.ok(tooMany.errors.answersGeneral)
  })

  it('maps Spring Boot 400 details onto title, question, and indexed answer slots', () => {
    const mapped = mapServerValidationDetails(
      {
        title: 'Title cannot be blank',
        question: 'Question must be at most 255 characters',
        allowedAnswers: 'Referendum must have between 2 and 20 answers',
        'allowedAnswers[1]': 'Answer cannot be blank',
        extraField: 'Unexpected error',
      },
      3,
    )

    assert.equal(mapped.title, 'Title cannot be blank')
    assert.equal(mapped.question, 'Question must be at most 255 characters')
    assert.equal(
      mapped.answersGeneral,
      'Referendum must have between 2 and 20 answers',
    )
    assert.deepEqual(mapped.answers, ['', 'Answer cannot be blank', ''])
    assert.deepEqual(mapped.unmapped, ['extraField: Unexpected error'])
  })
})
