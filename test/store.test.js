// test/store.test.js
//
// Unit tests for lib/store.js. Uses only node:test + node:assert (no new
// dependencies). All filesystem interaction happens inside a fresh temp
// directory created with fs.mkdtemp(os.tmpdir()) per-test and removed in
// afterEach — the project's real data/ directory is never touched and the
// real server is never started.

import { test, describe, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import {
  atomicWriteJSON,
  loadJSONSafe,
  sanitizeBasename,
  fileKey,
  ledgerShouldProcess,
  removeNonJobPlaceholder
} from '../lib/store.js';

let tmpDir;

beforeEach(() => {
  tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'joblens-test-'));
});

afterEach(() => {
  fs.rmSync(tmpDir, { recursive: true, force: true });
});

describe('ledgerShouldProcess', () => {
  test('first call for a name:size returns true, second returns false', () => {
    const processed = new Set();
    const first = ledgerShouldProcess(processed, 'shot.png', 12345);
    const second = ledgerShouldProcess(processed, 'shot.png', 12345);

    assert.equal(first, true);
    assert.equal(second, false);
    assert.equal(processed.size, 1);
    assert.ok(processed.has(fileKey('shot.png', 12345)));
  });

  test('same name with a different size is treated as a new file', () => {
    const processed = new Set();
    assert.equal(ledgerShouldProcess(processed, 'shot.png', 12345), true);
    assert.equal(ledgerShouldProcess(processed, 'shot.png', 99999), true);
    assert.equal(processed.size, 2);
  });

  test('does not mutate the set when the key is already present', () => {
    const processed = new Set([fileKey('dup.png', 500)]);
    const result = ledgerShouldProcess(processed, 'dup.png', 500);
    assert.equal(result, false);
    assert.equal(processed.size, 1);
  });
});

describe('removeNonJobPlaceholder', () => {
  function makeJobs() {
    return [
      { id: 'job-1', title: 'Real Job', company: 'Acme' },
      { id: 'placeholder-1', title: 'Not a job', nonJob: true },
      { id: 'job-2', title: 'Another Real Job', company: 'Globex' }
    ];
  }

  test('removes the placeholder from the array and deletes the file; returns true', () => {
    const jobs = makeJobs();
    const localDestPath = path.join(tmpDir, 'placeholder-shot.png');
    fs.writeFileSync(localDestPath, 'fake image bytes');
    assert.ok(fs.existsSync(localDestPath));

    const removed = removeNonJobPlaceholder(jobs, 'placeholder-1', localDestPath);

    assert.equal(removed, true);
    assert.equal(jobs.length, 2);
    assert.ok(!jobs.some(j => j.id === 'placeholder-1'));
    assert.deepEqual(jobs.map(j => j.id), ['job-1', 'job-2']);
    assert.equal(fs.existsSync(localDestPath), false);
  });

  test('second call for the same (already-removed) id returns false and leaves array unchanged', () => {
    const jobs = makeJobs();
    const localDestPath = path.join(tmpDir, 'placeholder-shot.png');
    fs.writeFileSync(localDestPath, 'fake image bytes');

    const firstRemoved = removeNonJobPlaceholder(jobs, 'placeholder-1', localDestPath);
    assert.equal(firstRemoved, true);
    const snapshot = jobs.map(j => j.id);

    const secondRemoved = removeNonJobPlaceholder(jobs, 'placeholder-1', localDestPath);

    assert.equal(secondRemoved, false);
    assert.deepEqual(jobs.map(j => j.id), snapshot);
    assert.equal(jobs.length, 2);
  });

  test('best-effort unlink: missing file does not throw and still reports removal', () => {
    const jobs = makeJobs();
    const missingPath = path.join(tmpDir, 'never-existed.png');

    const removed = removeNonJobPlaceholder(jobs, 'placeholder-1', missingPath);

    assert.equal(removed, true);
    assert.equal(jobs.length, 2);
  });
});

describe('atomicWriteJSON / loadJSONSafe round-trip', () => {
  test('write then load returns deep-equal data, corrupt:false, and no leftover tmp files', () => {
    const filePath = path.join(tmpDir, 'jobs.json');
    const original = [
      { id: 'job-1', title: 'Engineer', tags: ['node', 'react'] },
      { id: 'job-2', title: 'Designer', tags: [] }
    ];

    atomicWriteJSON(filePath, original);
    const { data, corrupt } = loadJSONSafe(filePath, []);

    assert.deepEqual(data, original);
    assert.equal(corrupt, false);

    const leftovers = fs.readdirSync(tmpDir).filter(f => f.includes('.tmp-'));
    assert.deepEqual(leftovers, []);

    // Final file on disk is complete, valid JSON identical to what was written.
    const rawOnDisk = fs.readFileSync(filePath, 'utf8');
    assert.deepEqual(JSON.parse(rawOnDisk), original);
  });

  test('overwriting an existing file leaves a complete, valid final result (no truncation)', () => {
    const filePath = path.join(tmpDir, 'config.json');
    atomicWriteJSON(filePath, { version: 1 });
    atomicWriteJSON(filePath, { version: 2, extra: 'data' });

    const { data, corrupt } = loadJSONSafe(filePath, null);
    assert.deepEqual(data, { version: 2, extra: 'data' });
    assert.equal(corrupt, false);

    const leftovers = fs.readdirSync(tmpDir).filter(f => f.includes('.tmp-'));
    assert.deepEqual(leftovers, []);
  });

  test('missing file returns fallback with corrupt:false', () => {
    const filePath = path.join(tmpDir, 'does-not-exist.json');
    const fallback = { empty: true };
    const { data, corrupt } = loadJSONSafe(filePath, fallback);

    assert.deepEqual(data, fallback);
    assert.equal(corrupt, false);
  });
});

describe('loadJSONSafe corrupt-file handling', () => {
  test('corrupt jobs.json: returns fallback + corrupt:true, preserves original bytes in a backup, and leaves the original file untouched', () => {
    const filePath = path.join(tmpDir, 'jobs.json');
    const corruptBytes = '{ "not": "valid json", oops';
    fs.writeFileSync(filePath, corruptBytes);

    const fallback = [];
    const { data, corrupt, backupPath } = loadJSONSafe(filePath, fallback);

    assert.deepEqual(data, fallback);
    assert.equal(corrupt, true);
    assert.ok(backupPath, 'expected a backupPath to be returned');

    // Backup file exists and is byte-identical to what was originally written.
    assert.ok(fs.existsSync(backupPath));
    const backupBytes = fs.readFileSync(backupPath, 'utf8');
    assert.equal(backupBytes, corruptBytes);

    // Backup filename follows the documented <basename>.corrupt-<timestamp>.json pattern.
    assert.match(path.basename(backupPath), /^jobs\.json\.corrupt-.+\.json$/);

    // The original file itself was NOT overwritten/wiped — still the same corrupt bytes.
    const originalStillThere = fs.readFileSync(filePath, 'utf8');
    assert.equal(originalStillThere, corruptBytes);
  });
});

describe('sanitizeBasename', () => {
  test('strips POSIX traversal down to the final basename', () => {
    assert.equal(sanitizeBasename('../../etc/passwd'), 'passwd');
  });

  test('strips Windows-style backslash traversal down to the final basename', () => {
    assert.equal(sanitizeBasename('a\\b\\evil.png'), 'evil.png');
  });

  test('leaves a normal filename unchanged', () => {
    assert.equal(sanitizeBasename('shot.png'), 'shot.png');
  });

  test('empty string falls back to a safe default', () => {
    assert.equal(sanitizeBasename(''), 'upload');
  });

  test('dot-only name falls back to a safe default', () => {
    assert.equal(sanitizeBasename('..'), 'upload');
  });

  test('single dot falls back to a safe default', () => {
    assert.equal(sanitizeBasename('.'), 'upload');
  });

  test('non-string input falls back to a safe default', () => {
    assert.equal(sanitizeBasename(undefined), 'upload');
    assert.equal(sanitizeBasename(null), 'upload');
  });
});

describe('fileKey', () => {
  test('combines name and size into the ledger key format', () => {
    assert.equal(fileKey('shot.png', 42), 'shot.png:42');
  });
});
