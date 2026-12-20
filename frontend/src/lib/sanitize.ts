/**
 * Input & URL sanitization utilities for the ICMS frontend.
 */

const SAFE_HTTP_PROTOCOLS = new Set(['http:', 'https:']);
const SAFE_DATA_IMAGE_RE =
  /^data:image\/(?:png|jpeg|jpg|webp|gif);base64,[a-z0-9+/=]+$/i;

/**
 * Sanitize user-supplied URLs before rendering them in <a href>, <img src>, or CSS url(...).
 * Rejects javascript:, vbscript:, data:text/html, data:image/svg+xml, and protocol-relative //.
 */
export function sanitizeUrl(
  rawUrl: string | null | undefined,
  options: { allowDataImage?: boolean; allowRelative?: boolean } = {}
): string | undefined {
  if (typeof rawUrl !== 'string') return undefined;
  const trimmed = rawUrl.trim();
  if (!trimmed) return undefined;

  // Reject ASCII control characters that browsers may strip before parsing schemes
  if (/[\x00-\x1f\x7f]/.test(trimmed)) return undefined;

  const { allowDataImage = false, allowRelative = true } = options;

  if (allowRelative && trimmed.startsWith('/') && !trimmed.startsWith('//')) {
    return trimmed;
  }

  if (allowDataImage && SAFE_DATA_IMAGE_RE.test(trimmed)) {
    return trimmed;
  }

  try {
    const parsed = new URL(trimmed);
    if (SAFE_HTTP_PROTOCOLS.has(parsed.protocol)) {
      return parsed.toString();
    }
  } catch {
    return undefined;
  }

  return undefined;
}

/**
 * Neutralize spreadsheet formula injection characters (=, +, -, @, \t, \r) in exported cells
 * and properly quote for CSV output.
 */
export function escapeCsvCell(value: unknown): string {
  if (value === null || value === undefined) return '';
  let text = String(value);
  if (/^[\s]*[=+\-@\t\r]/.test(text)) {
    text = `'${text}`;
  }
  return text.replace(/"/g, '""');
}

/**
 * Neutralize spreadsheet formula injection characters when writing Excel cells.
 * Keeps genuine finite numbers numeric; prefixes risky strings with a leading apostrophe.
 */
export function sanitizeSpreadsheetCell(value: unknown): string | number {
  if (value === null || value === undefined) return '';
  if (typeof value === 'number' && Number.isFinite(value)) {
    return value;
  }
  const text = String(value);
  if (/^[\s]*[=+\-@\t\r]/.test(text)) {
    return `'${text}`;
  }
  return text;
}

/**
 * Sanitize filenames used in client-side file downloads.
 */
export function sanitizeFilename(name: string, fallback = 'export'): string {
  const cleaned = name
    .replace(/[\\/:*?"<>|\x00-\x1f]/g, '_')
    .replace(/\s+/g, '_')
    .slice(0, 120);
  return cleaned || fallback;
}
