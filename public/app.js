'use strict';

/* ============================================================
   JobLens — frontend application (vanilla JS, no build step)

   XSS safety (audit findings C-2 / H-5):
   Every piece of dynamic data — AI-extracted fields, user input,
   server messages — reaches the DOM exclusively through
   `textContent`, `value`, or attribute setters on elements built
   with createElement / <template> clones. innerHTML is never used
   with interpolated data anywhere in this file.

   job.url is only rendered as a clickable link when it parses via
   `new URL()` with an http:/https: protocol; anything else (e.g.
   javascript: URIs) is shown as inert plain text.
   ============================================================ */

/* ------------------------------------------------------------
   Constants
   ------------------------------------------------------------ */

/** Fixed status set offered in dropdowns. Unknown values from the
    server are still rendered safely (see buildStatusSelect). */
const STATUSES = ['To Apply', 'Applied', 'Interviewing', 'Offer', 'Rejected'];

/** Maps known statuses to chip color classes; anything else falls
    back to the neutral "status-other" style. */
const STATUS_CLASS = {
  'To Apply': 'status-to-apply',
  'Applied': 'status-applied',
  'Interviewing': 'status-interviewing',
  'Offer': 'status-offer',
  'Rejected': 'status-rejected',
};

const POLL_INTERVAL_MS = 4000;          // light-touch refresh cadence
const POLL_WINDOW_MS = 120 * 1000;      // keep polling 2 min after upload/scan
const MAX_REQ_CHIPS = 4;                // requirement chips shown per card

/* ------------------------------------------------------------
   State
   ------------------------------------------------------------ */

const state = {
  jobs: [],
  statusFilter: 'All',
  searchQuery: '',
  editingJobId: null,   // null while adding a new job
  pollUntil: 0,         // epoch ms; poll at least until this time
  pollTimer: null,
};

/* ------------------------------------------------------------
   Tiny DOM helpers
   ------------------------------------------------------------ */

const $ = (sel, root = document) => root.querySelector(sel);

/** createElement + className + textContent in one call.
    Text always goes through textContent — never markup. */
function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined && text !== null) node.textContent = String(text);
  return node;
}

/* ------------------------------------------------------------
   API helpers
   ------------------------------------------------------------ */

/** fetch wrapper: parses JSON and throws Error(message) on non-2xx. */
async function api(url, options = {}) {
  const res = await fetch(url, options);
  let body = null;
  try { body = await res.json(); } catch (_) { /* non-JSON response */ }
  if (!res.ok) {
    const msg = (body && (body.error || body.message)) || `Request failed (${res.status})`;
    throw new Error(msg);
  }
  return body;
}

const apiJSON = (url, method, data) => api(url, {
  method,
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify(data),
});

/* ------------------------------------------------------------
   Toasts
   ------------------------------------------------------------ */

function toast(message, type = 'info', ms = 4200) {
  const region = $('#toast-region');
  const node = el('div', `toast toast-${type}`, message);
  region.appendChild(node);
  setTimeout(() => {
    node.classList.add('leaving');
    setTimeout(() => node.remove(), 300);
  }, ms);
}

/* ------------------------------------------------------------
   URL + data sanitising helpers
   ------------------------------------------------------------ */

/** Returns a normalized href only for real http(s) URLs, else null.
    This is what keeps javascript:/data: URIs from becoming links. */
function safeHttpUrl(raw) {
  if (typeof raw !== 'string' || raw.trim() === '') return null;
  try {
    const u = new URL(raw.trim());
    if (u.protocol === 'http:' || u.protocol === 'https:') return u.href;
  } catch (_) { /* not an absolute URL */ }
  return null;
}

/** Screenshot paths come from our own server; only accept the
    /screenshots/ prefix so a tampered record can't point elsewhere. */
function safeScreenshotPath(raw) {
  if (typeof raw !== 'string') return null;
  return raw.startsWith('/screenshots/') ? raw : null;
}

/** A job is "processing" while the backend placeholder is live. */
function isProcessing(job) {
  return job && job.jobTitle === 'Processing...';
}

/* ------------------------------------------------------------
   Date formatting
   ------------------------------------------------------------ */

function formatDate(iso) {
  if (!iso) return '';
  const d = new Date(iso);
  if (isNaN(d)) return '';
  const days = Math.floor((Date.now() - d.getTime()) / 86400000);
  if (days <= 0) return 'Today';
  if (days === 1) return 'Yesterday';
  if (days < 7) return `${days}d ago`;
  return d.toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' });
}

/* ------------------------------------------------------------
   Rendering — filter tabs
   ------------------------------------------------------------ */

function renderTabs() {
  const nav = $('#status-tabs');
  nav.replaceChildren();

  const counts = { All: state.jobs.length };
  for (const s of STATUSES) counts[s] = 0;
  for (const job of state.jobs) {
    if (Object.prototype.hasOwnProperty.call(counts, job.status)) counts[job.status]++;
  }

  for (const name of ['All', ...STATUSES]) {
    const btn = el('button', 'status-tab');
    btn.type = 'button';
    btn.appendChild(el('span', null, name));
    btn.appendChild(el('span', 'count', counts[name]));
    if (state.statusFilter === name) btn.classList.add('active');
    btn.addEventListener('click', () => {
      state.statusFilter = name;
      renderTabs();
      renderJobs();
    });
    nav.appendChild(btn);
  }
}

/* ------------------------------------------------------------
   Rendering — job cards
   ------------------------------------------------------------ */

function visibleJobs() {
  const q = state.searchQuery.trim().toLowerCase();
  return state.jobs.filter((job) => {
    if (state.statusFilter !== 'All' && job.status !== state.statusFilter) return false;
    if (q) {
      const hay = `${job.jobTitle || ''} ${job.company || ''}`.toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });
}

/** Builds the color-coded quick status <select> for a card. */
function buildStatusSelect(job) {
  const select = el('select', 'status-select');
  const options = STATUSES.includes(job.status)
    ? STATUSES
    : [job.status || 'Unknown', ...STATUSES]; // unknown value stays selectable

  for (const s of options) {
    const opt = el('option', null, s);
    opt.value = s;
    if (s === job.status) opt.selected = true;
    select.appendChild(opt);
  }
  select.classList.add(STATUS_CLASS[job.status] || 'status-other');

  select.addEventListener('change', async () => {
    const next = select.value;
    try {
      const updated = await apiJSON(`/api/jobs/${encodeURIComponent(job.id)}`, 'PUT', { status: next });
      const idx = state.jobs.findIndex((j) => j.id === job.id);
      if (idx !== -1) state.jobs[idx] = updated;
      renderTabs();
      renderJobs();
      toast(`Moved to "${next}"`, 'success', 2200);
    } catch (err) {
      toast(`Could not update status: ${err.message}`, 'error');
      select.value = job.status; // revert on failure
    }
  });
  return select;
}

/** Small inline SVG icon for meta rows (static path strings only). */
function metaIcon(pathD) {
  const svgNS = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(svgNS, 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('width', '13');
  svg.setAttribute('height', '13');
  svg.setAttribute('aria-hidden', 'true');
  const path = document.createElementNS(svgNS, 'path');
  path.setAttribute('d', pathD);
  path.setAttribute('fill', 'none');
  path.setAttribute('stroke', 'currentColor');
  path.setAttribute('stroke-width', '2');
  path.setAttribute('stroke-linecap', 'round');
  path.setAttribute('stroke-linejoin', 'round');
  svg.appendChild(path);
  return svg;
}

const ICONS = {
  location: 'M20 10c0 6-8 12-8 12S4 16 4 10a8 8 0 1 1 16 0Zm-5 0a3 3 0 1 1-6 0 3 3 0 0 1 6 0Z',
  salary: 'M12 2v20M17 6.5C17 4.6 14.8 4 12 4s-5 .9-5 2.8 1.6 2.5 5 3.2c3.4.7 5 1.6 5 3.5s-2.2 3-5 3-5-.9-5-2.8',
  source: 'M10 14a5 5 0 0 0 7.5.5l3-3a5 5 0 0 0-7-7l-1.7 1.7M14 10a5 5 0 0 0-7.5-.5l-3 3a5 5 0 0 0 7 7l1.7-1.7',
};

function buildJobCard(job) {
  const tpl = $('#job-card-template');
  const card = tpl.content.firstElementChild.cloneNode(true);
  if (isProcessing(job)) card.classList.add('processing');

  /* --- Thumbnail / lightbox --- */
  const thumb = $('.card-thumb', card);
  const img = $('img', thumb);
  const shot = safeScreenshotPath(job.screenshotPath);
  if (shot) {
    img.src = shot; // attribute assignment, not HTML parsing
    thumb.addEventListener('click', () => openLightbox(shot, job));
    // If the file is missing on disk, fall back to the placeholder band.
    img.addEventListener('error', () => thumb.classList.add('no-image'), { once: true });
  } else {
    thumb.classList.add('no-image');
    thumb.disabled = true;
  }

  /* --- Text fields: all via textContent --- */
  $('.card-title', card).textContent = job.jobTitle || 'Untitled Position';

  const companyLine = $('.card-company', card);
  companyLine.textContent = job.company || 'Unknown Company';
  if (job.isJobPosting === false) {
    companyLine.append(' ');
    companyLine.appendChild(el('span', 'badge-notjob', 'Not a job posting'));
  }

  /* --- Meta row --- */
  const meta = $('.card-meta', card);
  const addMeta = (icon, text) => {
    if (!text) return;
    const li = el('li');
    li.appendChild(metaIcon(icon));
    li.appendChild(el('span', null, text));
    meta.appendChild(li);
  };
  addMeta(ICONS.location, job.location);
  addMeta(ICONS.salary, job.salary && job.salary !== 'Not specified' ? job.salary : null);
  addMeta(ICONS.source, job.source);

  /* --- Requirement chips (each item safely text-only) --- */
  const reqs = $('.card-reqs', card);
  const reqList = Array.isArray(job.keyRequirements) ? job.keyRequirements : [];
  for (const r of reqList.slice(0, MAX_REQ_CHIPS)) {
    reqs.appendChild(el('li', null, String(r)));
  }
  if (reqList.length > MAX_REQ_CHIPS) {
    reqs.appendChild(el('li', 'req-more', `+${reqList.length - MAX_REQ_CHIPS} more`));
  }

  $('.card-summary', card).textContent = job.descriptionSummary || '';
  const notes = $('.card-notes', card);
  notes.textContent = job.notes || '';
  if (job.notes) notes.title = job.notes;

  /* --- Status quick-change --- */
  $('.status-select-wrap', card).appendChild(buildStatusSelect(job));

  /* --- Footer: date, link, actions --- */
  $('.card-date', card).textContent = formatDate(job.dateAdded);
  if (job.dateAdded) $('.card-date', card).title = new Date(job.dateAdded).toLocaleString();

  const linkSlot = $('.card-link-slot', card);
  const href = safeHttpUrl(job.url);
  if (href) {
    const a = el('a', null, 'Open posting');
    a.href = href;
    a.target = '_blank';
    a.rel = 'noopener noreferrer';
    linkSlot.appendChild(a);
  } else if (job.url) {
    // Unsafe/unparseable URL → inert plain text, never a link.
    linkSlot.appendChild(el('span', 'plain-url', String(job.url)));
  }

  $('.card-edit', card).addEventListener('click', () => openJobModal(job));
  $('.card-delete', card).addEventListener('click', () => confirmDelete(job));

  return card;
}

function renderJobs() {
  const list = $('#job-list');
  const jobs = visibleJobs();
  list.replaceChildren(...jobs.map(buildJobCard));

  const hasAny = state.jobs.length > 0;
  $('#empty-state').hidden = hasAny;
  $('#no-results').hidden = !hasAny || jobs.length > 0;
}

/* ------------------------------------------------------------
   Data loading + polling
   ------------------------------------------------------------ */

async function loadJobs({ silent = false } = {}) {
  try {
    const jobs = await api('/api/jobs');
    state.jobs = Array.isArray(jobs) ? jobs : [];
    renderTabs();
    renderJobs();
  } catch (err) {
    if (!silent) toast(`Could not load jobs: ${err.message}`, 'error');
  }
}

/** Poll only while a placeholder job is still parsing, or within the
    grace window after an upload/scan — then stop. */
function ensurePolling() {
  const needed = state.jobs.some(isProcessing) || Date.now() < state.pollUntil;
  if (!needed || state.pollTimer) return;
  state.pollTimer = setTimeout(async () => {
    state.pollTimer = null;
    await loadJobs({ silent: true });
    ensurePolling();
  }, POLL_INTERVAL_MS);
}

/** Call after upload/scan: keeps refreshing while the backend works. */
function startPollWindow() {
  state.pollUntil = Date.now() + POLL_WINDOW_MS;
  ensurePolling();
}

/* ------------------------------------------------------------
   Modal plumbing (shared open/close behavior)
   ------------------------------------------------------------ */

function openModal(backdrop) {
  backdrop.hidden = false;
  const focusable = backdrop.querySelector('input, select, textarea, button');
  if (focusable) focusable.focus();
}

function closeModal(backdrop) {
  backdrop.hidden = true;
}

function wireModal(backdrop) {
  // Click on the dimmed backdrop (not the dialog) closes it.
  backdrop.addEventListener('click', (e) => {
    if (e.target === backdrop) closeModal(backdrop);
  });
  for (const btn of backdrop.querySelectorAll('.modal-close')) {
    btn.addEventListener('click', () => closeModal(backdrop));
  }
}

/* ------------------------------------------------------------
   Add / Edit job modal
   ------------------------------------------------------------ */

function fillStatusOptions(select, current) {
  select.replaceChildren();
  const options = STATUSES.includes(current) || !current
    ? STATUSES
    : [current, ...STATUSES];
  for (const s of options) {
    const opt = el('option', null, s);
    opt.value = s;
    select.appendChild(opt);
  }
  select.value = current && options.includes(current) ? current : 'To Apply';
}

function openJobModal(job = null) {
  const backdrop = $('#job-modal');
  const form = $('#job-form');
  form.reset();
  state.editingJobId = job ? job.id : null;

  $('#job-modal-title').textContent = job ? 'Edit job' : 'Add job';
  $('#job-form-submit').textContent = job ? 'Save changes' : 'Add job';

  // Values are set via .value (safe), never injected as markup.
  form.elements.jobTitle.value = job ? (job.jobTitle || '') : '';
  form.elements.company.value = job ? (job.company || '') : '';
  form.elements.location.value = job ? (job.location || '') : '';
  form.elements.salary.value = job ? (job.salary || '') : '';
  form.elements.source.value = job ? (job.source || '') : '';
  form.elements.url.value = job ? (job.url || '') : '';
  form.elements.descriptionSummary.value = job ? (job.descriptionSummary || '') : '';
  form.elements.keyRequirements.value =
    job && Array.isArray(job.keyRequirements) ? job.keyRequirements.join('\n') : '';
  form.elements.notes.value = job ? (job.notes || '') : '';
  fillStatusOptions(form.elements.status, job ? job.status : 'To Apply');

  openModal(backdrop);
}

async function submitJobForm(e) {
  e.preventDefault();
  const form = $('#job-form');
  const submitBtn = $('#job-form-submit');

  const payload = {
    jobTitle: form.elements.jobTitle.value.trim(),
    company: form.elements.company.value.trim(),
    location: form.elements.location.value.trim(),
    salary: form.elements.salary.value.trim(),
    source: form.elements.source.value.trim(),
    url: form.elements.url.value.trim() || null,
    status: form.elements.status.value,
    descriptionSummary: form.elements.descriptionSummary.value.trim(),
    keyRequirements: form.elements.keyRequirements.value
      .split('\n').map((s) => s.trim()).filter(Boolean),
    notes: form.elements.notes.value.trim(),
  };

  submitBtn.disabled = true;
  try {
    if (state.editingJobId) {
      const updated = await apiJSON(
        `/api/jobs/${encodeURIComponent(state.editingJobId)}`, 'PUT', payload);
      const idx = state.jobs.findIndex((j) => j.id === state.editingJobId);
      if (idx !== -1) state.jobs[idx] = updated;
      toast('Job updated', 'success', 2500);
    } else {
      const created = await apiJSON('/api/jobs/manual', 'POST', payload);
      state.jobs.unshift(created);
      toast('Job added', 'success', 2500);
    }
    renderTabs();
    renderJobs();
    closeModal($('#job-modal'));
  } catch (err) {
    toast(`Save failed: ${err.message}`, 'error');
  } finally {
    submitBtn.disabled = false;
  }
}

/* ------------------------------------------------------------
   Delete with confirmation
   ------------------------------------------------------------ */

function confirmDelete(job) {
  const backdrop = $('#confirm-modal');
  // Job title placed via textContent — safe even for hostile strings.
  $('#confirm-message').textContent =
    `Delete "${job.jobTitle || 'Untitled Position'}" at ${job.company || 'Unknown Company'}? ` +
    'This also removes its screenshot and cannot be undone.';

  const okBtn = $('#confirm-ok');
  const cancelBtn = $('#confirm-cancel');

  // Replace buttons to drop listeners from any previous confirm.
  const ok = okBtn.cloneNode(true);
  const cancel = cancelBtn.cloneNode(true);
  okBtn.replaceWith(ok);
  cancelBtn.replaceWith(cancel);

  cancel.addEventListener('click', () => closeModal(backdrop));
  ok.addEventListener('click', async () => {
    ok.disabled = true;
    try {
      const res = await api(`/api/jobs/${encodeURIComponent(job.id)}`, { method: 'DELETE' });
      state.jobs = state.jobs.filter((j) => j.id !== job.id);
      renderTabs();
      renderJobs();
      toast(res && res.message ? res.message : 'Job deleted', 'success', 2500);
      closeModal(backdrop);
    } catch (err) {
      toast(`Delete failed: ${err.message}`, 'error');
    } finally {
      ok.disabled = false;
    }
  });

  openModal(backdrop);
}

/* ------------------------------------------------------------
   Lightbox
   ------------------------------------------------------------ */

function openLightbox(src, job) {
  const box = $('#lightbox');
  $('#lightbox-img').src = src;
  $('#lightbox-caption').textContent =
    [job.jobTitle, job.company].filter(Boolean).join(' — ');
  box.hidden = false;
}

function closeLightbox() {
  const box = $('#lightbox');
  box.hidden = true;
  $('#lightbox-img').removeAttribute('src');
}

/* ------------------------------------------------------------
   Settings
   ------------------------------------------------------------ */

/** Renders "Current: <masked>" or "Not set" without any HTML injection. */
function renderKeyStatus(target, hasKey, masked) {
  target.replaceChildren();
  if (hasKey) {
    target.appendChild(el('span', 'key-set', 'Key saved'));
    target.append(' · ');
    target.appendChild(el('code', null, masked || '••••'));
  } else {
    target.appendChild(el('span', 'key-unset', 'No key saved yet'));
  }
}

async function openSettings() {
  const backdrop = $('#settings-modal');
  const form = $('#settings-form');
  form.reset();
  try {
    const cfg = await api('/api/config');
    form.elements.screenshotFolder.value = cfg.screenshotFolder || '';
    renderKeyStatus($('#gemini-current'), cfg.hasApiKey, cfg.maskedApiKey);
    renderKeyStatus($('#groq-current'), cfg.hasGroqKey, cfg.maskedGroqKey);
  } catch (err) {
    toast(`Could not load settings: ${err.message}`, 'error');
  }
  openModal(backdrop);
}

async function submitSettings(e) {
  e.preventDefault();
  const form = $('#settings-form');
  const submitBtn = $('#settings-submit');

  // Only send key fields when the user typed a new key or asked to
  // clear one ('' clears server-side). Untouched keys are omitted.
  const payload = { screenshotFolder: form.elements.screenshotFolder.value.trim() };

  const gemini = form.elements.geminiApiKey.value.trim();
  if (form.elements.clearGemini.checked) payload.geminiApiKey = '';
  else if (gemini) payload.geminiApiKey = gemini;

  const groq = form.elements.groqApiKey.value.trim();
  if (form.elements.clearGroq.checked) payload.groqApiKey = '';
  else if (groq) payload.groqApiKey = groq;

  submitBtn.disabled = true;
  try {
    const res = await apiJSON('/api/config', 'POST', payload);
    toast(res.message || 'Settings saved', 'success');
    if (payload.screenshotFolder && res.config && res.config.folderExists === false) {
      toast('Heads up: that folder was not found on disk.', 'error', 6000);
    }
    closeModal($('#settings-modal'));
  } catch (err) {
    toast(`Save failed: ${err.message}`, 'error');
  } finally {
    submitBtn.disabled = false;
  }
}

/* ------------------------------------------------------------
   Scan + upload
   ------------------------------------------------------------ */

async function triggerScan() {
  const btn = $('#btn-scan');
  btn.disabled = true;
  try {
    const res = await apiJSON('/api/scan', 'POST', {});
    toast(res.message || 'Scan started', 'success', 6000);
    startPollWindow();
  } catch (err) {
    toast(`Scan failed: ${err.message}`, 'error', 6000);
  } finally {
    btn.disabled = false;
  }
}

async function uploadFiles(fileList) {
  const files = Array.from(fileList || []).filter((f) => f.type.startsWith('image/') || f.name);
  if (files.length === 0) return;

  const btn = $('#btn-upload');
  btn.disabled = true;
  let ok = 0;
  for (const file of files) {
    try {
      const fd = new FormData();
      fd.append('screenshot', file);
      await api('/api/upload', { method: 'POST', body: fd });
      ok++;
    } catch (err) {
      toast(`Upload failed for ${file.name}: ${err.message}`, 'error');
    }
  }
  btn.disabled = false;

  if (ok > 0) {
    toast(ok === 1
      ? 'Screenshot uploaded — parsing in the background.'
      : `${ok} screenshots uploaded — parsing in the background.`, 'success');
    await loadJobs({ silent: true }); // show placeholders immediately
    startPollWindow();
  }
}

/* ------------------------------------------------------------
   Drag & drop upload (nice-to-have)
   ------------------------------------------------------------ */

function wireDragAndDrop() {
  const overlay = $('#drop-overlay');
  let depth = 0; // dragenter/leave fire per nested element

  window.addEventListener('dragenter', (e) => {
    if (e.dataTransfer && Array.from(e.dataTransfer.types).includes('Files')) {
      depth++;
      overlay.hidden = false;
    }
  });
  window.addEventListener('dragleave', () => {
    depth = Math.max(0, depth - 1);
    if (depth === 0) overlay.hidden = true;
  });
  window.addEventListener('dragover', (e) => e.preventDefault());
  window.addEventListener('drop', (e) => {
    e.preventDefault();
    depth = 0;
    overlay.hidden = true;
    if (e.dataTransfer && e.dataTransfer.files.length) uploadFiles(e.dataTransfer.files);
  });
}

/* ------------------------------------------------------------
   Boot
   ------------------------------------------------------------ */

function init() {
  // Modals
  wireModal($('#job-modal'));
  wireModal($('#settings-modal'));
  wireModal($('#confirm-modal'));

  // Header actions
  $('#btn-add').addEventListener('click', () => openJobModal());
  $('#btn-settings').addEventListener('click', openSettings);
  $('#btn-scan').addEventListener('click', triggerScan);
  $('#btn-upload').addEventListener('click', () => $('#file-input').click());
  $('#file-input').addEventListener('change', (e) => {
    uploadFiles(e.target.files);
    e.target.value = ''; // allow re-selecting the same file
  });

  // Empty-state "Settings" shortcut
  for (const btn of document.querySelectorAll('[data-open-settings]')) {
    btn.addEventListener('click', openSettings);
  }

  // Forms
  $('#job-form').addEventListener('submit', submitJobForm);
  $('#settings-form').addEventListener('submit', submitSettings);

  // Search (debounced lightly)
  let searchTimer = null;
  $('#search-input').addEventListener('input', (e) => {
    clearTimeout(searchTimer);
    searchTimer = setTimeout(() => {
      state.searchQuery = e.target.value;
      renderJobs();
    }, 120);
  });

  // Lightbox
  $('.lightbox-close').addEventListener('click', closeLightbox);
  $('#lightbox').addEventListener('click', (e) => {
    if (e.target === $('#lightbox')) closeLightbox();
  });

  // Escape closes lightbox, then any open modal
  document.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape') return;
    if (!$('#lightbox').hidden) { closeLightbox(); return; }
    for (const id of ['#confirm-modal', '#job-modal', '#settings-modal']) {
      const m = $(id);
      if (!m.hidden) { closeModal(m); return; }
    }
  });

  wireDragAndDrop();

  // Initial load; if the server restarted mid-parse there may be
  // placeholders — ensurePolling picks that up automatically.
  loadJobs().then(ensurePolling);
}

document.addEventListener('DOMContentLoaded', init);
