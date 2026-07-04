// lib/store.js
//
// Small, dependency-free helpers for JSON persistence and filename hygiene.
// Kept pure/IO-only (no Express, no chokidar) so they can be unit-tested in
// isolation without booting the server.

import fs from 'fs';
import path from 'path';

/**
 * Atomically write JSON to disk: serialize, write to a temp file in the same
 * directory, then rename over the target. A crash mid-write leaves either the
 * old file (untouched) or a stray temp file — the target itself is never left
 * truncated or partially written.
 *
 * @param {string} filePath - destination file path
 * @param {*} data - JSON-serializable data
 */
export function atomicWriteJSON(filePath, data) {
  const dir = path.dirname(filePath);
  const tmpPath = path.join(dir, `${path.basename(filePath)}.tmp-${process.pid}-${Date.now()}`);
  const serialized = JSON.stringify(data, null, 2);
  fs.writeFileSync(tmpPath, serialized);
  fs.renameSync(tmpPath, filePath);
}

/**
 * Load and parse a JSON file, never letting a corrupt file be silently
 * replaced by the fallback.
 *
 * - Missing file: returns { data: fallback, corrupt: false }.
 * - Present but unparsable: the raw file is preserved as a sibling
 *   `<basename>.corrupt-<timestamp>.json` backup, a loud console.error is
 *   emitted, and { data: fallback, corrupt: true, backupPath } is returned.
 * - Present and valid: returns { data: <parsed>, corrupt: false }.
 *
 * @param {string} filePath
 * @param {*} fallback
 */
export function loadJSONSafe(filePath, fallback) {
  if (!fs.existsSync(filePath)) {
    return { data: fallback, corrupt: false };
  }

  let raw;
  try {
    raw = fs.readFileSync(filePath, 'utf8');
    const parsed = JSON.parse(raw);
    return { data: parsed, corrupt: false };
  } catch (e) {
    const isoish = new Date().toISOString().replace(/[:.]/g, '-');
    const dir = path.dirname(filePath);
    const base = path.basename(filePath);
    const backupPath = path.join(dir, `${base}.corrupt-${isoish}.json`);
    try {
      if (raw !== undefined) {
        fs.writeFileSync(backupPath, raw);
      } else {
        // readFileSync itself failed (e.g. permissions) — nothing to back up.
      }
    } catch (backupErr) {
      console.error(`Failed to back up corrupt file "${filePath}" to "${backupPath}":`, backupErr);
    }
    console.error(
      `CORRUPT DATA FILE DETECTED: "${filePath}" could not be parsed as JSON and was NOT overwritten. ` +
      `A backup of the original was saved to "${backupPath}". Falling back to default value in memory only. ` +
      `Original error: ${e.message}`
    );
    return { data: fallback, corrupt: true, backupPath };
  }
}

/**
 * Sanitize a client-supplied filename so it can never escape the intended
 * storage directory or inject unexpected path segments.
 *
 * - Backslashes are normalized to forward slashes before taking the basename,
 *   so Windows-style traversal attempts are also stripped.
 * - Null bytes are removed.
 * - Any remaining ".." sequences are collapsed out.
 * - Empty or dot-only results fall back to 'upload' (extension preserved when
 *   present in the original name).
 *
 * @param {string} name
 * @returns {string}
 */
export function sanitizeBasename(name) {
  if (typeof name !== 'string' || name.length === 0) return 'upload';

  // Strip null bytes first.
  let cleaned = name.replace(/\0/g, '');

  // Normalize backslashes to forward slashes, then take the basename so any
  // directory components (POSIX or Windows style) are discarded.
  cleaned = path.basename(cleaned.replace(/\\/g, '/'));

  // Collapse any remaining ".." sequences (e.g. from a name like "..%2e.txt"
  // that still contains literal dot-dot after basename extraction).
  while (cleaned.includes('..')) {
    cleaned = cleaned.replace(/\.\./g, '.');
  }

  // If what's left is empty or purely dots, fall back to a safe default,
  // preserving the original extension when one was present.
  const isEmptyOrDotOnly = cleaned.length === 0 || /^\.+$/.test(cleaned);
  if (isEmptyOrDotOnly) {
    const ext = path.extname(name.replace(/\\/g, '/').replace(/\0/g, ''));
    const safeExt = ext && ext !== '.' && !/^\.+$/.test(ext) ? ext : '';
    return `upload${safeExt}`;
  }

  return cleaned;
}

/**
 * Build the ledger key used to identify a source screenshot by identity
 * (name + size) rather than by mtime, which cloud sync tools rewrite freely.
 *
 * @param {string} name
 * @param {number} size
 * @returns {string}
 */
export function fileKey(name, size) {
  return `${name}:${size}`;
}

/**
 * Check-and-add against the processed-file ledger in one step.
 *
 * @param {Set<string>} processedSet
 * @param {string} name
 * @param {number} size
 * @returns {boolean} true if this file had not been seen before (and was just
 *   added to the set); false if it was already present.
 */
export function ledgerShouldProcess(processedSet, name, size) {
  const key = fileKey(name, size);
  if (processedSet.has(key)) return false;
  processedSet.add(key);
  return true;
}

/**
 * Remove a non-job placeholder job from the jobs array and best-effort
 * unlink its local screenshot copy. Pure array mutation — the caller is
 * responsible for persisting the jobs array afterwards.
 *
 * @param {Array} jobs
 * @param {string} jobId
 * @param {string} localDestPath
 * @returns {boolean} true if a job was found and removed, false otherwise.
 */
export function removeNonJobPlaceholder(jobs, jobId, localDestPath) {
  const index = jobs.findIndex(j => j.id === jobId);
  let removed = false;
  if (index !== -1) {
    jobs.splice(index, 1);
    removed = true;
  }
  try {
    fs.unlinkSync(localDestPath);
  } catch (e) {
    // already gone / never existed — ignore
  }
  return removed;
}
