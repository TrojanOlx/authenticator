import { TotpAccount, TotpAlgorithm } from '../models/totp'

export interface TotpCode {
  code: string
  groupedCode: string
  remaining: number
  progress: number
}

export function generateTotp(account: TotpAccount, timestamp = Date.now()): TotpCode {
  if (account.algorithm !== 'SHA1') {
    throw new Error('当前小程序端仅支持 SHA1 算法')
  }

  const period = account.period || 30
  const counter = Math.floor(timestamp / 1000 / period)
  const remaining = period - Math.floor(timestamp / 1000) % period
  const code = hotp(account.secret, counter, account.digits || 6)

  return {
    code,
    groupedCode: groupCode(code),
    remaining,
    progress: Math.max(0, Math.min(100, Math.round((remaining / period) * 100))),
  }
}

export function parseOtpAuthUri(uri: string) {
  const value = uri.trim()
  if (!value.toLowerCase().startsWith('otpauth://totp/')) {
    throw new Error('不是有效的 TOTP 二维码')
  }

  const queryIndex = value.indexOf('?')
  const label = decodeURIComponent(value.slice('otpauth://totp/'.length, queryIndex > -1 ? queryIndex : undefined))
  const params = parseQuery(queryIndex > -1 ? value.slice(queryIndex + 1) : '')
  const labelParts = label.split(':')
  const issuer = params.issuer || (labelParts.length > 1 ? labelParts[0] : '')
  const accountName = labelParts.length > 1 ? labelParts.slice(1).join(':') : label
  const algorithm = normalizeAlgorithm(params.algorithm)
  const digits = normalizeDigits(params.digits)
  const period = normalizePeriod(params.period)

  if (!params.secret) {
    throw new Error('二维码缺少 secret 参数')
  }

  return {
    issuer: issuer || '未命名服务',
    accountName,
    secret: params.secret.replace(/\s+/g, '').toUpperCase(),
    algorithm,
    digits,
    period,
  }
}

export function validateBase32Secret(secret: string): boolean {
  return /^[A-Z2-7]+=*$/.test(secret.replace(/\s+/g, '').toUpperCase())
}

function hotp(secret: string, counter: number, digits: number): string {
  const key = base32Decode(secret)
  const message = counterToBytes(counter)
  const digest = hmacSha1(key, message)
  const offset = digest[digest.length - 1] & 0x0f
  const binary = ((digest[offset] & 0x7f) << 24)
    | ((digest[offset + 1] & 0xff) << 16)
    | ((digest[offset + 2] & 0xff) << 8)
    | (digest[offset + 3] & 0xff)
  const modulo = 10 ** digits
  return String(binary % modulo).padStart(digits, '0')
}

function base32Decode(value: string): Uint8Array {
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'
  const clean = value.replace(/=+$/g, '').replace(/\s+/g, '').toUpperCase()
  const bytes: number[] = []
  let bits = 0
  let bitCount = 0

  for (let i = 0; i < clean.length; i += 1) {
    const index = alphabet.indexOf(clean[i])
    if (index === -1) {
      throw new Error('密钥不是有效的 Base32 格式')
    }
    bits = (bits << 5) | index
    bitCount += 5
    if (bitCount >= 8) {
      bytes.push((bits >>> (bitCount - 8)) & 0xff)
      bitCount -= 8
    }
  }

  return new Uint8Array(bytes)
}

function counterToBytes(counter: number): Uint8Array {
  const bytes = new Uint8Array(8)
  let value = counter
  for (let i = 7; i >= 0; i -= 1) {
    bytes[i] = value & 0xff
    value = Math.floor(value / 256)
  }
  return bytes
}

function hmacSha1(key: Uint8Array, message: Uint8Array): Uint8Array {
  const blockSize = 64
  let normalizedKey = key
  if (normalizedKey.length > blockSize) {
    normalizedKey = sha1(normalizedKey)
  }
  if (normalizedKey.length < blockSize) {
    const padded = new Uint8Array(blockSize)
    padded.set(normalizedKey)
    normalizedKey = padded
  }

  const outer = new Uint8Array(blockSize)
  const inner = new Uint8Array(blockSize)
  for (let i = 0; i < blockSize; i += 1) {
    outer[i] = normalizedKey[i] ^ 0x5c
    inner[i] = normalizedKey[i] ^ 0x36
  }

  const innerMessage = new Uint8Array(inner.length + message.length)
  innerMessage.set(inner)
  innerMessage.set(message, inner.length)
  const innerHash = sha1(innerMessage)

  const outerMessage = new Uint8Array(outer.length + innerHash.length)
  outerMessage.set(outer)
  outerMessage.set(innerHash, outer.length)
  return sha1(outerMessage)
}

function sha1(message: Uint8Array): Uint8Array {
  const bitLength = message.length * 8
  const withOne = message.length + 1
  const paddedLength = Math.ceil((withOne + 8) / 64) * 64
  const padded = new Uint8Array(paddedLength)
  padded.set(message)
  padded[message.length] = 0x80

  for (let i = 0; i < 8; i += 1) {
    padded[paddedLength - 1 - i] = Math.floor(bitLength / (2 ** (8 * i))) & 0xff
  }

  let h0 = 0x67452301
  let h1 = 0xefcdab89
  let h2 = 0x98badcfe
  let h3 = 0x10325476
  let h4 = 0xc3d2e1f0

  for (let chunk = 0; chunk < padded.length; chunk += 64) {
    const words = new Array<number>(80)
    for (let i = 0; i < 16; i += 1) {
      const offset = chunk + i * 4
      words[i] = ((padded[offset] << 24)
        | (padded[offset + 1] << 16)
        | (padded[offset + 2] << 8)
        | padded[offset + 3]) >>> 0
    }
    for (let i = 16; i < 80; i += 1) {
      words[i] = leftRotate(words[i - 3] ^ words[i - 8] ^ words[i - 14] ^ words[i - 16], 1)
    }

    let a = h0
    let b = h1
    let c = h2
    let d = h3
    let e = h4

    for (let i = 0; i < 80; i += 1) {
      let f = 0
      let k = 0
      if (i < 20) {
        f = (b & c) | (~b & d)
        k = 0x5a827999
      } else if (i < 40) {
        f = b ^ c ^ d
        k = 0x6ed9eba1
      } else if (i < 60) {
        f = (b & c) | (b & d) | (c & d)
        k = 0x8f1bbcdc
      } else {
        f = b ^ c ^ d
        k = 0xca62c1d6
      }

      const temp = (leftRotate(a, 5) + f + e + k + words[i]) >>> 0
      e = d
      d = c
      c = leftRotate(b, 30)
      b = a
      a = temp
    }

    h0 = (h0 + a) >>> 0
    h1 = (h1 + b) >>> 0
    h2 = (h2 + c) >>> 0
    h3 = (h3 + d) >>> 0
    h4 = (h4 + e) >>> 0
  }

  const output = new Uint8Array(20)
  const words = [h0, h1, h2, h3, h4]
  for (let i = 0; i < words.length; i += 1) {
    output[i * 4] = (words[i] >>> 24) & 0xff
    output[i * 4 + 1] = (words[i] >>> 16) & 0xff
    output[i * 4 + 2] = (words[i] >>> 8) & 0xff
    output[i * 4 + 3] = words[i] & 0xff
  }
  return output
}

function leftRotate(value: number, bits: number): number {
  return ((value << bits) | (value >>> (32 - bits))) >>> 0
}

function groupCode(code: string): string {
  if (code.length === 6) {
    return `${code.slice(0, 3)} ${code.slice(3)}`
  }
  if (code.length === 8) {
    return `${code.slice(0, 4)} ${code.slice(4)}`
  }
  return code
}

function parseQuery(query: string): Record<string, string> {
  const params: Record<string, string> = {}
  query.split('&').forEach(part => {
    const [key, rawValue] = part.split('=')
    if (!key) {
      return
    }
    params[decodeURIComponent(key)] = decodeURIComponent(rawValue || '')
  })
  return params
}

function normalizeAlgorithm(value?: string): TotpAlgorithm {
  const algorithm = String(value || 'SHA1').toUpperCase()
  if (algorithm === 'SHA256' || algorithm === 'SHA512') {
    return algorithm
  }
  return 'SHA1'
}

function normalizeDigits(value?: string): 6 | 7 | 8 {
  const digits = Number(value || 6)
  if (digits === 7 || digits === 8) {
    return digits
  }
  return 6
}

function normalizePeriod(value?: string): 30 | 60 {
  return Number(value || 30) === 60 ? 60 : 30
}
