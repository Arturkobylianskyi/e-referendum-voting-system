import assert from 'node:assert/strict'
import {
  constants,
  createHash,
  createPrivateKey,
  generateKeyPairSync,
  privateDecrypt,
} from 'node:crypto'
import { describe, it } from 'node:test'
import {
  blind,
  computeCommitment,
  encryptOpening,
  fullDomainHash,
  gcd,
  generateBlindFactor,
  generateSalt,
  modInverse,
  modPow,
  normalizeHex,
  toFixed32Bytes,
  unblind,
  verifyReceiptCommitment,
  verifySignature,
} from './crypto.js'

function base64UrlToBigInt(b64u) {
  const bytes = Buffer.from(b64u, 'base64url')
  let result = 0n
  for (const byte of bytes) {
    result = (result << 8n) | BigInt(byte)
  }
  return result
}

function referenceMgf1Sha256(seed32, maskLen) {
  const out = Buffer.alloc(maskLen)
  let offset = 0
  for (let counter = 0; offset < maskLen; counter += 1) {
    const ctr = Buffer.alloc(4)
    ctr.writeUInt32BE(counter, 0)
    const digest = createHash('sha256').update(seed32).update(ctr).digest()
    const copyLen = Math.min(digest.length, maskLen - offset)
    digest.copy(out, offset, 0, copyLen)
    offset += copyLen
  }
  return out
}

describe('salt, SHA-256 commitments, and hex normalization', () => {
  it('generates 64-char lowercase hex salts with 256 bits of entropy', () => {
    const s1 = generateSalt()
    const s2 = generateSalt()
    assert.equal(s1.length, 64)
    assert.match(s1, /^[0-9a-f]{64}$/)
    assert.notEqual(s1, s2)
  })

  it('computes SHA-256 commitment with Polish UTF-8 characters matching node:crypto', async () => {
    const vote = 'Ścieżka rowerowa wzdłuż rzeki — Żółć i gęślą jaźń'
    const salt = '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef'

    const result = await computeCommitment(vote, salt)
    const expectedHexRaw = createHash('sha256')
      .update(Buffer.from(`${vote}:${salt}`, 'utf8'))
      .digest('hex')
    const expectedBigInt = BigInt(`0x${expectedHexRaw}`)

    assert.equal(result.commitmentX, expectedBigInt)
    assert.equal(result.commitmentDecimal, expectedBigInt.toString(10))
    assert.equal(result.commitmentHex, expectedBigInt.toString(16))

    assert.equal(
      await verifyReceiptCommitment(vote, salt, `0x00${result.commitmentHex.toUpperCase()}`),
      true,
    )
    assert.equal(
      await verifyReceiptCommitment('Inna odpowiedź', salt, result.commitmentHex),
      false,
    )
  })

  it('handles leading zero bytes in SHA-256 hashes, toFixed32Bytes, and normalizeHex', async () => {
    assert.equal(normalizeHex('  0x0000AbCd01  '), 'abcd01')
    assert.equal(normalizeHex('0x0000'), '0')
    assert.equal(normalizeHex('000'), '0')
    assert.equal(normalizeHex(''), '')

    // Leading zero bytes preserved in 32-byte big-endian seed
    const lzCommitment = BigInt(
      '0x000000abcdef0123456789abcdef0123456789abcdef0123456789abcdef0123',
    )
    const fixed = toFixed32Bytes(lzCommitment)
    assert.equal(fixed.length, 32)
    assert.equal(fixed[0], 0x00)
    assert.equal(fixed[1], 0x00)
    assert.equal(fixed[2], 0x00)
    assert.equal(fixed[3], 0xab)
    assert.equal(fixed[31], 0x23)

    // 256-bit value with high bit set stays exactly 32 bytes (no sign byte)
    const max256 = (1n << 256n) - 1n
    const fixedMax = toFixed32Bytes(max256)
    assert.equal(fixedMax.length, 32)
    assert.equal(fixedMax.every((b) => b === 0xff), true)

    assert.throws(() => toFixed32Bytes(0n), RangeError)
    assert.throws(() => toFixed32Bytes(1n << 256n), RangeError)

    // Real SHA-256 hash that naturally starts with 0x00
    let zeroByteCase = null
    for (let i = 0; i < 4096; i += 1) {
      const candidateSalt = i.toString(16).padStart(64, '0')
      const digest = createHash('sha256').update(`Tak:${candidateSalt}`, 'utf8').digest()
      if (digest[0] === 0x00) {
        zeroByteCase = { candidateSalt, digest }
        break
      }
    }
    assert.ok(zeroByteCase, 'expected to find a SHA-256 digest with a leading 0x00 byte')

    const c = await computeCommitment('Tak', zeroByteCase.candidateSalt)
    assert.ok(c.commitmentHex.length <= 62, 'leading zero byte must be stripped in hex string')
    assert.equal(c.commitmentHex.startsWith('0'), false)
    assert.deepEqual(Buffer.from(toFixed32Bytes(c.commitmentX)), zeroByteCase.digest)
  })
})

describe('Full-Domain Hash (MGF1-SHA256) and modular arithmetic', () => {
  it('matches independent MGF1-SHA256 for 2048-bit and non-byte-aligned moduli', async () => {
    const lzCommitment = BigInt(
      '0x000000abcdef0123456789abcdef0123456789abcdef0123456789abcdef0123',
    )
    const seed32 = Buffer.from(toFixed32Bytes(lzCommitment))

    const mod2048 = (1n << 2047n) + 12345678901234567890123456789n
    const fdh2048 = await fullDomainHash(lzCommitment, mod2048)
    const ref2048 = referenceMgf1Sha256(seed32, 256)
    ref2048[0] &= 0x7f
    assert.equal(fdh2048, BigInt(`0x${ref2048.toString('hex')}`))
    assert.ok(fdh2048 < mod2048)

    // 515-bit modulus: targetBits = 514, maskLen = 65, excessBits = 6 -> mask[0] &= 0x03
    const mod515 = (1n << 514n) + 987654321n
    const fdh515 = await fullDomainHash(lzCommitment, mod515)
    const ref515 = referenceMgf1Sha256(seed32, 65)
    ref515[0] &= 0x03
    assert.equal(fdh515, BigInt(`0x${ref515.toString('hex')}`))
    assert.ok(fdh515 < mod515)
  })

  it('computes modPow, gcd, and modInverse accurately', () => {
    assert.equal(gcd(48n, 18n), 6n)
    assert.equal(modPow(4n, 13n, 497n), 445n)
    const inv = modInverse(17n, 3120n)
    assert.equal((17n * inv) % 3120n, 1n)
    assert.throws(() => modInverse(6n, 9n), RangeError)
  })
})

describe('FOO RSA-2048 blind signature cycle and RSA-OAEP opening encryption', () => {
  it('completes blind -> sign -> unblind -> verify on a 2048-bit RSA key', async () => {
    const { privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048 })
    const jwk = privateKey.export({ format: 'jwk' })
    const modulusN = base64UrlToBigInt(jwk.n)
    const pubE = base64UrlToBigInt(jwk.e)
    const privD = base64UrlToBigInt(jwk.d)

    const salt = generateSalt()
    const { commitmentX } = await computeCommitment('Ścieżka rowerowa wzdłuż rzeki', salt)

    const b = generateBlindFactor(modulusN)
    assert.ok(b > 1n && b < modulusN)
    assert.equal(gcd(b, modulusN), 1n)

    const blinded = await blind(commitmentX, b, pubE, modulusN)
    assert.ok(blinded > 1n && blinded < modulusN)

    // Simulated ElectionAdmin.authorizeAndSign
    const blindSig = modPow(blinded, privD, modulusN)

    const cleanSig = unblind(blindSig, b, modulusN)
    assert.ok(cleanSig > 1n && cleanSig < modulusN)

    assert.equal(await verifySignature(commitmentX, cleanSig, pubE, modulusN), true)
    assert.equal(await verifySignature(commitmentX + 1n, cleanSig, pubE, modulusN), false)
    assert.equal(await verifySignature(commitmentX, cleanSig + 1n, pubE, modulusN), false)
    assert.equal(await verifySignature(commitmentX, 1n, pubE, modulusN), false)
  })

  it('encrypts vote:salt with RSA-OAEP (SHA-256) decryptable by both Web Crypto and OpenSSL', async () => {
    const keyPair = await globalThis.crypto.subtle.generateKey(
      {
        name: 'RSA-OAEP',
        modulusLength: 2048,
        publicExponent: new Uint8Array([1, 0, 1]),
        hash: 'SHA-256',
      },
      true,
      ['encrypt', 'decrypt'],
    )

    const spki = await globalThis.crypto.subtle.exportKey('spki', keyPair.publicKey)
    const pkcs8 = await globalThis.crypto.subtle.exportKey('pkcs8', keyPair.privateKey)
    const tallyPublicKeyBase64 = Buffer.from(spki).toString('base64')

    const vote = 'Zielone podwórka w Śródmieściu'
    const salt = generateSalt()

    const ct1 = await encryptOpening(vote, salt, tallyPublicKeyBase64)
    const ct2 = await encryptOpening(vote, salt, tallyPublicKeyBase64)

    assert.match(ct1, /^[A-Za-z0-9+/=]+$/)
    assert.ok(ct1.length <= 512, 'ciphertext must fit BallotSubmitRequest @Size(max = 512)')
    assert.notEqual(ct1, ct2, 'OAEP encryption must be randomized')

    // Decrypt via Web Crypto
    const decryptedWebCrypto = await globalThis.crypto.subtle.decrypt(
      { name: 'RSA-OAEP' },
      keyPair.privateKey,
      Buffer.from(ct1, 'base64'),
    )
    assert.equal(new TextDecoder().decode(decryptedWebCrypto), `${vote}:${salt}`)

    // Cross-check decryption via independent OpenSSL RSA-OAEP SHA-256
    const openSslPrivateKey = createPrivateKey({
      key: Buffer.from(pkcs8),
      format: 'der',
      type: 'pkcs8',
    })
    const decryptedOpenSsl = privateDecrypt(
      {
        key: openSslPrivateKey,
        padding: constants.RSA_PKCS1_OAEP_PADDING,
        oaepHash: 'sha256',
      },
      Buffer.from(ct1, 'base64'),
    )
    assert.equal(decryptedOpenSsl.toString('utf8'), `${vote}:${salt}`)
  })
})
