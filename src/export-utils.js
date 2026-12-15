import { createHash } from "node:crypto";

const BASE62_ALPHABET =
  "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz";

/**
 * Escapes HTML special characters for safe embedding in Anki fields.
 */
export function escapeHtml(str) {
  return String(str ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

/**
 * Escapes sentence & targetWord and wraps exact occurrences of targetWord
 * with `<span class="target-word">...</span>`.
 */
export function highlightTargetWord(sentence, targetWord) {
  const escapedSentence = escapeHtml(sentence);
  const trimmedTarget = String(targetWord ?? "").trim();
  if (!trimmedTarget) {
    return escapedSentence;
  }
  const escapedTarget = escapeHtml(trimmedTarget);
  if (!escapedTarget || !escapedSentence.includes(escapedTarget)) {
    return escapedSentence;
  }
  return escapedSentence
    .split(escapedTarget)
    .join(`<span class="target-word">${escapedTarget}</span>`);
}

/**
 * Sanitizes a string for use as a single Anki tag (no whitespace or control chars).
 */
export function sanitizeTag(str) {
  const cleaned = String(str ?? "")
    .trim()
    .replace(/[\s\t\r\n]+/g, "_")
    .replace(/[^\p{L}\p{N}_-]/gu, "");
  return cleaned || "card";
}

/**
 * Parses an array or string of user-supplied tags (comma/whitespace-separated)
 * into deduplicated, Anki-safe tag strings.
 */
export function parseExtraTags(input) {
  const rawList = Array.isArray(input)
    ? input
    : String(input ?? "").split(/[\s,，]+/);
  const tags = [];
  for (const item of rawList) {
    const trimmed = String(item ?? "").trim();
    if (!trimmed) continue;
    const cleaned = trimmed.replace(/[^\p{L}\p{N}_-]/gu, "");
    if (cleaned) {
      tags.push(cleaned);
    }
  }
  return [...new Set(tags)];
}

/**
 * Computes a deterministic positive 31-bit integer (> 1_000_000_000) from a string.
 * Ensures the same deckName always maps to the same Anki deck ID for additive imports.
 */
export function deterministicIntId(str) {
  const digest = createHash("sha256").update(String(str ?? "")).digest();
  // Read unsigned 32-bit int, mask to 31-bit positive range, ensure > 1_000_000_000
  const raw = digest.readUInt32BE(0) & 0x7fffffff;
  return 1_000_000_000 + (raw % 1_000_000_000) + 1;
}

/**
 * Computes a deterministic 10-character base62 GUID for an Anki note.
 * Enables Anki to detect duplicate notes on re-import while remaining additive for new sentences.
 */
export function deterministicGuid(word, hanzi) {
  const digest = createHash("sha256")
    .update(`${String(word ?? "").trim()}\x1f${String(hanzi ?? "").trim()}`)
    .digest();
  let result = "";
  for (let i = 0; i < 10; i++) {
    result += BASE62_ALPHABET[digest[i] % BASE62_ALPHABET.length];
  }
  return result;
}

/**
 * Computes Anki's field checksum: SHA-1 of plain-text (HTML-stripped) first field,
 * parsed as an unsigned 32-bit integer from the first 8 hex chars.
 */
export function ankiChecksum(firstFieldHtml) {
  const stripped = String(firstFieldHtml ?? "").replace(/<[^>]*>/g, "");
  const hex = createHash("sha1").update(stripped, "utf8").digest("hex");
  return Number.parseInt(hex.slice(0, 8), 16);
}
