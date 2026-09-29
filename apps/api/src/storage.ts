import { createHash, randomUUID } from 'node:crypto'
import { basename, extname } from 'node:path'
import { DeleteObjectCommand, GetObjectCommand, HeadBucketCommand, PutObjectCommand, S3Client } from '@aws-sdk/client-s3'
import type { StoredFile } from '@redscope/contracts'

const bucket = process.env.S3_BUCKET ?? 'redscope-imports'
const endpoint = process.env.S3_ENDPOINT ?? 'http://localhost:9000'
const region = process.env.S3_REGION ?? 'us-east-1'
const accessKeyId = process.env.S3_ACCESS_KEY_ID ?? 'redscope'
const secretAccessKey = process.env.S3_SECRET_ACCESS_KEY ?? 'redscope-local-secret'
const forcePathStyle = process.env.S3_FORCE_PATH_STYLE === 'true'

const client = new S3Client({
  endpoint,
  region,
  forcePathStyle,
  credentials: { accessKeyId, secretAccessKey },
})

function safeFileName(originalName: string) {
  const extension = extname(originalName).toLowerCase()
  const stem = basename(originalName, extension)
    .normalize('NFKC')
    .replace(/[^\p{L}\p{N}._-]+/gu, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 100) || 'import'
  return `${stem}${extension}`
}

export async function checkObjectStorage() {
  await client.send(new HeadBucketCommand({ Bucket: bucket }))
}

export async function uploadImportFile(input: {
  importId: string
  name: string
  contentType: string
  bytes: Uint8Array
}): Promise<StoredFile> {
  const now = new Date()
  const year = String(now.getUTCFullYear())
  const month = String(now.getUTCMonth() + 1).padStart(2, '0')
  const importIdHash = createHash('sha256').update(input.importId).digest('hex')
  const key = `imports/${year}/${month}/${importIdHash.slice(0, 24)}/${randomUUID()}-${safeFileName(input.name)}`
  const sha256 = createHash('sha256').update(input.bytes).digest('hex')

  const result = await client.send(new PutObjectCommand({
    Bucket: bucket,
    Key: key,
    Body: input.bytes,
    ContentLength: input.bytes.byteLength,
    ContentType: input.contentType,
    Metadata: { importidsha256: importIdHash, sha256 },
  }))

  return {
    bucket,
    key,
    etag: result.ETag ?? null,
    sha256,
    contentType: input.contentType,
  }
}

export async function uploadContentCover(input: {
  importId: string
  itemId: string
  name: string
  contentType: string
  bytes: Uint8Array
}): Promise<StoredFile> {
  const now = new Date()
  const year = String(now.getUTCFullYear())
  const month = String(now.getUTCMonth() + 1).padStart(2, '0')
  const importIdHash = createHash('sha256').update(input.importId).digest('hex')
  const itemIdHash = createHash('sha256').update(input.itemId).digest('hex')
  const sha256 = createHash('sha256').update(input.bytes).digest('hex')
  const key = `covers/${year}/${month}/${importIdHash.slice(0, 24)}/${itemIdHash.slice(0, 24)}/${randomUUID()}-${safeFileName(input.name)}`

  const result = await client.send(new PutObjectCommand({
    Bucket: bucket,
    Key: key,
    Body: input.bytes,
    ContentLength: input.bytes.byteLength,
    ContentType: input.contentType,
    Metadata: { importidsha256: importIdHash, itemidsha256: itemIdHash, sha256 },
  }))

  return {
    bucket,
    key,
    etag: result.ETag ?? null,
    sha256,
    contentType: input.contentType,
  }
}

export async function getStoredObject(key: string) {
  return client.send(new GetObjectCommand({ Bucket: bucket, Key: key }))
}

export async function deleteStoredObject(key: string) {
  await client.send(new DeleteObjectCommand({ Bucket: bucket, Key: key }))
}

export const deleteImportFile = deleteStoredObject
