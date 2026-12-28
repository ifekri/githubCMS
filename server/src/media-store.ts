import { DeleteObjectCommand, GetObjectCommand, PutObjectCommand, S3Client } from '@aws-sdk/client-s3';

export const MEDIA_BUCKET = 'media';
/** Private bucket for paid product files; never exposed as public URLs. */
export const FILES_BUCKET = 'files';
export const PRODUCT_FILES_PREFIX = 'product-files/';
export const MEDIA_ORIGINALS_PREFIX = 'originals/';
export const MEDIA_PREFIX = 'media/';
export const MAX_UPLOAD_BYTES = 5 * 1024 * 1024;
export const MAX_PRODUCT_FILE_BYTES = 25 * 1024 * 1024;

/** Public columns returned by the `/media` endpoints. */
export const MEDIA_COLUMNS = 'id, filename, alt, status, content_type, size_bytes, width, height, url, error, created_at, updated_at';

/** Minimal object-storage contract the CMS and media processor need. */
export interface MediaStore {
  put(key: string, body: Uint8Array, contentType: string, cacheControl?: string): Promise<void>;
  get(key: string): Promise<Uint8Array | null>;
  delete(key: string): Promise<void>;
  /** Public URL for a `public_read` bucket object. */
  url(key: string): string;
}

export interface S3MediaStoreOptions {
  bucket?: string;
  endpoint: string;
  region: string;
  accessKeyId: string;
  secretAccessKey: string;
}

/** Neon Object Storage is S3-compatible with path-style addressing only. */
export function createS3MediaStore(opts: S3MediaStoreOptions): MediaStore {
  const bucket = opts.bucket ?? MEDIA_BUCKET;
  const endpoint = opts.endpoint.replace(/\/+$/, '');
  const client = new S3Client({
    endpoint,
    region: opts.region,
    forcePathStyle: true,
    credentials: { accessKeyId: opts.accessKeyId, secretAccessKey: opts.secretAccessKey },
  });

  return {
    async put(key, body, contentType, cacheControl) {
      await client.send(
        new PutObjectCommand({
          Bucket: bucket,
          Key: key,
          Body: body,
          ContentType: contentType,
          ...(cacheControl ? { CacheControl: cacheControl } : {}),
        }),
      );
    },

    async get(key) {
      try {
        const res = await client.send(new GetObjectCommand({ Bucket: bucket, Key: key }));
        const bytes = await res.Body?.transformToByteArray();
        return bytes ?? null;
      } catch (err) {
        const status = (err as { $metadata?: { httpStatusCode?: number } }).$metadata?.httpStatusCode;
        if (status === 404 || (err as { name?: string })?.name === 'NoSuchKey') return null;
        throw err;
      }
    },

    async delete(key) {
      await client.send(new DeleteObjectCommand({ Bucket: bucket, Key: key }));
    },

    url(key) {
      const encoded = key.split('/').map(encodeURIComponent).join('/');
      return `${endpoint}/${encodeURIComponent(bucket)}/${encoded}`;
    },
  };
}
