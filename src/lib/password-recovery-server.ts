import { createHmac, timingSafeEqual } from 'node:crypto'

const lifetime = 20 * 60 * 1000

export function recoverySecret() {
  const secret = process.env.WATHIQ_SESSION_SECRET
  if (!secret || Buffer.byteLength(secret) < 32) throw new Error('Recovery secret unavailable')
  return secret
}

function signature(payload: string, passwordHash: string, secret: string) {
  return createHmac('sha256', secret)
    .update(JSON.stringify(['password-recovery', payload, passwordHash]))
    .digest()
}

export function createRecoveryToken(id: number, hrId: number, passwordHash: string, secret: string) {
  const payload = Buffer.from(JSON.stringify({ id, hrId, expires: Date.now() + lifetime })).toString('base64url')
  return payload + '.' + signature(payload, passwordHash, secret).toString('base64url')
}

export function readRecoveryToken(token: string) {
  const [payload, digest, extra] = token.split('.')
  if (!payload || !digest || extra !== undefined) return null
  try {
    const { id, hrId, expires } = JSON.parse(Buffer.from(payload, 'base64url').toString())
    if (!Number.isSafeInteger(id) || !Number.isSafeInteger(hrId) || !Number.isSafeInteger(expires) || expires <= Date.now()) return null
    const mac = Buffer.from(digest, 'base64url')
    if (mac.length !== 32) return null
    return { id, hrId, matches: (hash: string, secret: string) => timingSafeEqual(mac, signature(payload, hash, secret)) }
  } catch {
    return null
  }
}
