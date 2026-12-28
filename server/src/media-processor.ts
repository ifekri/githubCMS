import sharp, { type OutputInfo } from 'sharp';
import { parseTriggerDelivery } from '@neon/functions/triggers';
import type { Db } from './db.ts';
import {
  MEDIA_BUCKET,
  MEDIA_ORIGINALS_PREFIX,
  MEDIA_PREFIX,
  type MediaStore,
} from './media-store.ts';

const MAX_DIMENSION = 1600;
const WEBP_QUALITY = 82;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const KEY_RE = new RegExp(`^${MEDIA_ORIGINALS_PREFIX}([0-9a-f-]{36})\\.[a-z0-9]+$`, 'i');
const INVALID_IMAGE_MESSAGE = 'The image file is invalid or could not be processed';

function json(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' },
  });
}

export interface MediaProcessorOptions {
  db: Db;
  store: MediaStore;
  bucket?: string;
}

/**
 * Function Trigger handler for `storage_object_created` on `originals/`.
 * Delivery authenticity is enforced by `parseTriggerDelivery`: Neon strips client-supplied
 * `x-neon-*` headers at the edge, so only real triggers carry the matching invocation id.
 */
export function createMediaProcessor(opts: MediaProcessorOptions): (request: Request) => Promise<Response> {
  const { db, store } = opts;
  const bucket = opts.bucket ?? MEDIA_BUCKET;

  return async (request) => {
    if (request.method.toUpperCase() !== 'POST') return json(405, { error: 'method_not_allowed' });

    const parsed = await parseTriggerDelivery(request);
    if (!parsed.ok) {
      return json(parsed.error === 'invalid_body' ? 400 : 401, { error: parsed.error });
    }
    const invocation = parsed.invocation;
    if (invocation.type !== 'storage_object_created') return json(200, { ok: true, ignored: 'schedule' });

    const { bucketName, objectKey } = invocation.data;
    if (bucketName !== bucket || !objectKey.startsWith(MEDIA_ORIGINALS_PREFIX)) {
      return json(200, { ok: true, ignored: 'object' });
    }
    const match = KEY_RE.exec(objectKey);
    const id = match?.[1]?.toLowerCase();
    if (!id || !UUID_RE.test(id)) return json(200, { ok: false, code: 'invalid_key' });

    try {
      const { rows } = await db.query<{ id: string; status: string }>('SELECT id, status FROM media WHERE id = $1', [id]);
      const row = rows[0];
      if (!row) return json(200, { ok: false, code: 'not_found' });
      if (row.status === 'ready') return json(200, { ok: true, id, skipped: true });

      const original = await store.get(objectKey);
      if (!original) {
        console.error(`[media] object missing for media ${id}: ${objectKey}`);
        return json(500, { error: 'original_missing' });
      }

      let processed: { data: Buffer; info: OutputInfo };
      try {
        processed = await sharp(original, { failOn: 'none', limitInputPixels: 50_000_000 })
          .rotate()
          .resize({ width: MAX_DIMENSION, height: MAX_DIMENSION, fit: 'inside', withoutEnlargement: true })
          .webp({ quality: WEBP_QUALITY })
          .toBuffer({ resolveWithObject: true });
      } catch (err) {
        console.error(`[media] invalid image for media ${id}:`, err);
        await db.query(
          `UPDATE media SET status = 'failed', error = $2, updated_at = now() WHERE id = $1`,
          [id, INVALID_IMAGE_MESSAGE],
        );
        return json(200, { ok: false, id, code: 'invalid_image' });
      }

      const objectKeyOut = `${MEDIA_PREFIX}${id}.webp`;
      const url = store.url(objectKeyOut);
      await store.put(objectKeyOut, processed.data, 'image/webp', 'public, max-age=31536000, immutable');
      await db.query(
        `UPDATE media
            SET status = 'ready', content_type = 'image/webp', size_bytes = $2, width = $3, height = $4,
                object_key = $5, url = $6, error = '', updated_at = now()
          WHERE id = $1`,
        [id, processed.info.size, processed.info.width, processed.info.height, objectKeyOut, url],
      );
      // The original is only needed while processing; keep storage tidy.
      await store.delete(objectKey).catch((err) => console.error(`[media] could not delete original ${objectKey}:`, err));

      return json(200, {
        ok: true,
        id,
        width: processed.info.width,
        height: processed.info.height,
        sizeBytes: processed.info.size,
      });
    } catch (err) {
      console.error(`[media] processing failed for ${objectKey}:`, err);
      // 5xx asks the trigger to retry transient storage/database failures.
      return json(500, { error: 'processing_failed' });
    }
  };
}
