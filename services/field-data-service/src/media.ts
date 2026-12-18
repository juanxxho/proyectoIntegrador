import sharp from "sharp";
import { BadRequestError } from "@ifn/shared";

export type SafeImageMime = "image/jpeg" | "image/png" | "image/webp";

export interface SanitizedImage {
  buffer: Buffer;
  mimeType: SafeImageMime;
  ext: "jpg" | "png" | "webp";
  sizeBytes: number;
}

/**
 * Inspects true binary magic bytes — completely ignores attacker-controlled
 * Content-Type headers and file extensions (blocks Stored XSS via .svg/.html/.js).
 */
export function detectImageMagicBytes(buf: Buffer): SafeImageMime | null {
  if (buf.length < 12) return null;

  // JPEG: FF D8 FF
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) {
    return "image/jpeg";
  }
  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (
    buf[0] === 0x89 &&
    buf[1] === 0x50 &&
    buf[2] === 0x4e &&
    buf[3] === 0x47 &&
    buf[4] === 0x0d &&
    buf[5] === 0x0a &&
    buf[6] === 0x1a &&
    buf[7] === 0x0a
  ) {
    return "image/png";
  }
  // WebP: "RIFF" .... "WEBP"
  if (
    buf.subarray(0, 4).toString("ascii") === "RIFF" &&
    buf.subarray(8, 12).toString("ascii") === "WEBP"
  ) {
    return "image/webp";
  }

  return null;
}

/**
 * Validates magic bytes and re-encodes with sharp to strip EXIF/metadata
 * and neutralize polyglot image payloads.
 */
export async function validateAndSanitizeImage(raw: Buffer): Promise<SanitizedImage> {
  const detected = detectImageMagicBytes(raw);
  if (!detected) {
    throw new BadRequestError(
      "Formato de archivo no permitido. Solo se aceptan imágenes reales JPEG, PNG o WebP."
    );
  }

  try {
    const pipeline = sharp(raw, { failOn: "error" }).rotate().resize({
      width: 2048,
      height: 2048,
      fit: "inside",
      withoutEnlargement: true,
    });

    let sanitized: Buffer;
    let ext: "jpg" | "png" | "webp";

    if (detected === "image/jpeg") {
      sanitized = await pipeline.jpeg({ quality: 85 }).toBuffer();
      ext = "jpg";
    } else if (detected === "image/png") {
      sanitized = await pipeline.png({ compressionLevel: 8 }).toBuffer();
      ext = "png";
    } else {
      sanitized = await pipeline.webp({ quality: 85 }).toBuffer();
      ext = "webp";
    }

    return {
      buffer: sanitized,
      mimeType: detected,
      ext,
      sizeBytes: sanitized.length,
    };
  } catch {
    throw new BadRequestError("La imagen proporcionada está corrupta o contiene datos inválidos.");
  }
}

export interface ObjectStorage {
  putObject(key: string, body: Buffer, contentType: string): Promise<void>;
  getObject(key: string): Promise<Buffer>;
}
