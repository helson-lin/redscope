import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto'

// 格式：1 字节版本号 | 12 字节 IV | 16 字节 GCM tag | 密文。
// 版本号留给以后换密钥或算法时区分旧数据。
const version = 1

function sessionKey() {
  const raw = process.env.XHS_SESSION_KEY
  if (!raw) throw new Error('XHS_SESSION_KEY 未配置')
  const key = Buffer.from(raw, 'base64')
  if (key.length !== 32) throw new Error('XHS_SESSION_KEY 必须是 32 字节的 base64')
  return key
}

export function isSessionKeyConfigured() {
  try {
    sessionKey()
    return true
  } catch {
    return false
  }
}

export function encryptSession(plaintext: string) {
  const iv = randomBytes(12)
  const cipher = createCipheriv('aes-256-gcm', sessionKey(), iv)
  const ciphertext = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()])
  return Buffer.concat([Buffer.from([version]), iv, cipher.getAuthTag(), ciphertext])
}

export function decryptSession(payload: Buffer) {
  if (payload[0] !== version) throw new Error('不支持的会话密文版本')
  const iv = payload.subarray(1, 13)
  const tag = payload.subarray(13, 29)
  const decipher = createDecipheriv('aes-256-gcm', sessionKey(), iv)
  decipher.setAuthTag(tag)
  return Buffer.concat([decipher.update(payload.subarray(29)), decipher.final()]).toString('utf8')
}
