import jsQR from 'jsqr';

/**
 * Decodes a QR code from RGBA pixel data in the live scanner.
 */
export function decodeQrImageData(
  data: Uint8ClampedArray,
  width: number,
  height: number,
  attemptInverted = false,
): string | null {
  const result = jsQR(data, width, height, {
    inversionAttempts: attemptInverted ? 'attemptBoth' : 'dontInvert',
  });
  return result?.data ?? null;
}
