const COMMITMENT_BYTES = 32
const SALT_BYTES = 32

function bytesToHex(bytes) {
  let out = ''
  for (let i = 0; i < bytes.length; i += 1) {
    out += bytes[i].toString(16).padStart(2, '0')
  }
  return out
}

function bytesToBigInt(bytes) {
  let result = 0n
  for (let i = 0; i < bytes.length; i += 1) {
    result = (result << 8n) | BigInt(bytes[i])
  }
  return result
}

function bitLength(value) {
  if (value < 0n) {
    throw new RangeError('bitLength expects a non-negative BigInt')
  }
  if (value === 0n) return 0
  return value.toString(2).length
}

function base64ToBytes(base64) {
  const cleaned = String(base64 || '').replace(/\s+/g, '')
  const binary = atob(cleaned)
  const bytes = new Uint8Array(binary.length)
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i)
  }
  return bytes
}

function bytesToBase64(bytes) {
  let binary = ''
  for (let i = 0; i < bytes.length; i += 1) {
    binary += String.fromCharCode(bytes[i])
  }
  return btoa(binary)
}

function formatPayload(vote, salt) {
  if (
    typeof vote !== 'string' ||
    !vote.trim() ||
    typeof salt !== 'string' ||
    !salt.trim()
  ) {
    throw new Error("vote and salt can't be blank")
  }
  return `${vote}:${salt}`
}

// Generates 32 random bytes as 64 lowercase hex characters (matches VoteCommitment.generateSalt)
export function generateSalt() {
  const bytes = new Uint8Array(SALT_BYTES)
  globalThis.crypto.getRandomValues(bytes)
  return bytesToHex(bytes)
}

// Matches Java BigInteger.toString(16): lowercase hex with optional 0x and leading zeros stripped
export function normalizeHex(hex) {
  if (hex === null || hex === undefined) return ''
  const trimmed = String(hex).trim().toLowerCase().replace(/^0x/, '')
  if (!trimmed) return ''
  const stripped = trimmed.replace(/^0+/, '')
  return stripped || '0'
}

export async function sha256Bytes(bytes) {
  const view = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes)
  const digest = await globalThis.crypto.subtle.digest('SHA-256', view)
  return new Uint8Array(digest)
}

// Computes unsigned big-endian SHA-256("vote:salt") matching VoteCommitment.createCommitment
export async function computeCommitment(vote, salt) {
  const payload = formatPayload(vote, salt)
  const hashBytes = await sha256Bytes(new TextEncoder().encode(payload))
  const commitmentX = bytesToBigInt(hashBytes)
  return {
    commitmentX,
    commitmentDecimal: commitmentX.toString(10),
    commitmentHex: commitmentX.toString(16),
  }
}

// Encodes a positive <=256-bit BigInt as exact 32-byte big-endian (matches BlindSignatureMath.toFixed32Bytes)
export function toFixed32Bytes(value) {
  const n = BigInt(value)
  if (n <= 0n || bitLength(n) > 256) {
    throw new RangeError('Commitment must be a positive 256-bit integer')
  }
  const fixed = new Uint8Array(COMMITMENT_BYTES)
  let tmp = n
  for (let i = COMMITMENT_BYTES - 1; i >= 0 && tmp > 0n; i -= 1) {
    fixed[i] = Number(tmp & 0xffn)
    tmp >>= 8n
  }
  return fixed
}

async function mgf1Sha256(seed, maskLen) {
  const output = new Uint8Array(maskLen)
  const blockInput = new Uint8Array(seed.length + 4)
  blockInput.set(seed, 0)
  const counterView = new DataView(blockInput.buffer, seed.length, 4)

  let offset = 0
  for (let counter = 0; offset < maskLen; counter += 1) {
    counterView.setUint32(0, counter, false)
    const digest = await sha256Bytes(blockInput)
    const copyLen = Math.min(digest.length, maskLen - offset)
    output.set(digest.subarray(0, copyLen), offset)
    offset += copyLen
  }
  return output
}

// Exact match to BlindSignatureMath.fullDomainHash
export async function fullDomainHash(commitmentX, modulusN) {
  const x = BigInt(commitmentX)
  const n = BigInt(modulusN)
  if (x <= 0n || bitLength(x) > 256) {
    throw new RangeError('Commitment must be a positive 256-bit integer')
  }
  if (n < 2n) {
    throw new RangeError('Modulus must be at least 2 bits')
  }

  const seed = toFixed32Bytes(x)
  const targetBits = bitLength(n) - 1
  const maskLen = Math.floor((targetBits + 7) / 8)
  const mask = await mgf1Sha256(seed, maskLen)

  const excessBits = maskLen * 8 - targetBits
  mask[0] &= 0xff >>> excessBits
  return bytesToBigInt(mask)
}

export function modPow(base, exponent, modulus) {
  const m = BigInt(modulus)
  if (m <= 0n) {
    throw new RangeError('Modulus must be positive')
  }
  let exp = BigInt(exponent)
  if (exp < 0n) {
    throw new RangeError('Exponent must be non-negative')
  }
  if (m === 1n) return 0n

  let b = ((BigInt(base) % m) + m) % m
  let result = 1n
  while (exp > 0n) {
    if ((exp & 1n) === 1n) {
      result = (result * b) % m
    }
    b = (b * b) % m
    exp >>= 1n
  }
  return result
}

export function gcd(a, b) {
  let x = BigInt(a)
  let y = BigInt(b)
  if (x < 0n) x = -x
  if (y < 0n) y = -y
  while (y !== 0n) {
    const t = x % y
    x = y
    y = t
  }
  return x
}

export function modInverse(a, modulus) {
  const m = BigInt(modulus)
  if (m <= 1n) {
    throw new RangeError('Modulus must be greater than 1')
  }

  let oldR = ((BigInt(a) % m) + m) % m
  let r = m
  let oldS = 1n
  let s = 0n

  while (r !== 0n) {
    const q = oldR / r
    ;[oldR, r] = [r, oldR - q * r]
    ;[oldS, s] = [s, oldS - q * s]
  }

  if (oldR !== 1n) {
    throw new RangeError('Modular inverse does not exist')
  }
  return ((oldS % m) + m) % m
}

// Uniformly random b in [2, N - 1] with gcd(b, N) == 1 (matches BlindSignatureMath.generateBlindFactor)
export function generateBlindFactor(modulusN) {
  const n = BigInt(modulusN)
  if (n <= 2n) {
    throw new RangeError('Modulus must be greater than 2')
  }
  const bits = bitLength(n)
  const byteLen = Math.ceil(bits / 8)
  const excessBits = byteLen * 8 - bits
  const topMask = 0xff >>> excessBits
  const bytes = new Uint8Array(byteLen)

  while (true) {
    globalThis.crypto.getRandomValues(bytes)
    bytes[0] &= topMask
    const candidate = bytesToBigInt(bytes)
    if (candidate > 1n && candidate < n && gcd(candidate, n) === 1n) {
      return candidate
    }
  }
}

// Voter: (FDH(x) * (b ^ e mod N)) mod N
export async function blind(commitmentX, blindingFactorB, pubExponentE, modulusN) {
  const n = BigInt(modulusN)
  const hashedCommitment = await fullDomainHash(commitmentX, n)
  const mask = modPow(blindingFactorB, pubExponentE, n)
  return (hashedCommitment * mask) % n
}

// Voter: (blindSig * b^-1) mod N
export function unblind(blindSignature, blindingFactorB, modulusN) {
  const n = BigInt(modulusN)
  const sig = ((BigInt(blindSignature) % n) + n) % n
  const bInverse = modInverse(blindingFactorB, n)
  return (sig * bInverse) % n
}

// Verifies cleanSignature^e mod N == FDH(commitmentX, N)
export async function verifySignature(
  commitmentX,
  cleanSignature,
  pubExponentE,
  modulusN,
) {
  const n = BigInt(modulusN)
  const sig = BigInt(cleanSignature)
  if (sig <= 1n || sig >= n) return false
  const expectedHash = await fullDomainHash(commitmentX, n)
  const recoveredHash = modPow(sig, pubExponentE, n)
  return recoveredHash === expectedHash
}

// Encrypts "vote:salt" with X.509 SPKI Base64 Tally RSA public key using RSA-OAEP (SHA-256)
export async function encryptOpening(vote, salt, tallyPublicKeyBase64) {
  if (typeof tallyPublicKeyBase64 !== 'string' || !tallyPublicKeyBase64.trim()) {
    throw new Error('Tally public key cannot be blank')
  }
  const payload = formatPayload(vote, salt)
  const spkiBytes = base64ToBytes(tallyPublicKeyBase64)
  const publicKey = await globalThis.crypto.subtle.importKey(
    'spki',
    spkiBytes,
    { name: 'RSA-OAEP', hash: 'SHA-256' },
    false,
    ['encrypt'],
  )
  const ciphertext = await globalThis.crypto.subtle.encrypt(
    { name: 'RSA-OAEP' },
    publicKey,
    new TextEncoder().encode(payload),
  )
  return bytesToBase64(new Uint8Array(ciphertext))
}

export async function verifyReceiptCommitment(vote, salt, blockCommitmentHex) {
  const expected = normalizeHex(blockCommitmentHex)
  if (!expected) return false
  const { commitmentHex } = await computeCommitment(vote, salt)
  return normalizeHex(commitmentHex) === expected
}
