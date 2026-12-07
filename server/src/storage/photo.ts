// Fotoğraf işleme: yalnız JPEG/PNG/WebP (içerikteki sihirli baytlara göre; dosya adı ve Content-Type'a bakılmaz),
// 512×512 ortadan kare kırpma, WebP. `withMetadata`/`keepExif` kullanılmaz: EXIF, ICC, XMP atılır.
import sharp from 'sharp';
import { AppError } from '../errors.ts';

export const PHOTO_MAX_BYTES = 3 * 1024 * 1024;
export const PHOTO_SIZE = 512;
export const PHOTO_CONTENT_TYPE = 'image/webp';
/** Sıkıştırma bombasına karşı en çok piksel (ör. 8000×5000). */
const MAX_INPUT_PIXELS = 40_000_000;

export type ImageType = 'jpeg' | 'png' | 'webp';

export function detectImageType(b: Buffer): ImageType | null {
  if (b.length >= 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'jpeg';
  if (b.length >= 8 && b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return 'png';
  if (b.length >= 12 && b.toString('latin1', 0, 4) === 'RIFF' && b.toString('latin1', 8, 12) === 'WEBP') return 'webp';
  return null;
}

/** Yüklenen baytları güvenli 512×512 WebP'ye çevirir; desteklenmeyen ya da bozuk görüntü → 400 invalidImage. */
export async function normalizePhoto(input: Buffer): Promise<Buffer> {
  const type = detectImageType(input);
  if (!type) throw new AppError(400, 'invalidImage');
  try {
    const img = sharp(input, { limitInputPixels: MAX_INPUT_PIXELS, failOn: 'error', animated: false });
    const meta = await img.metadata();
    if (meta.format !== type) throw new AppError(400, 'invalidImage');
    return await img
      .rotate() // EXIF yönünü uygula (sonra EXIF atılır)
      .resize(PHOTO_SIZE, PHOTO_SIZE, { fit: 'cover', position: 'centre' })
      .webp({ quality: 82 })
      .toBuffer();
  } catch (e) {
    if (e instanceof AppError) throw e;
    throw new AppError(400, 'invalidImage');
  }
}
