// Application State
const state = {
  jobs: [],
  config: {
    screenshotFolder: '',
    hasApiKey: false,
    maskedApiKey: '',
    hasGroqKey: false,
    maskedGroqKey: ''
  },
  activeView: 'dashboard',
  selectedJobId: null,
  searchQuery: '',
  filterStatus: 'All',
  sortKey: 'newest',
  isScreenshotZoomed: false
};

// API Endpoint URLs
const API_BASE = window.location.origin;
const API_JOBS = `${API_BASE}/api/jobs`;
const API_CONFIG = `${API_BASE}/api/config`;
const API_SCAN = `${API_BASE}/api/scan`;
const API_UPLOAD = `${API_BASE}/api/upload`;

// DOM Cache
const DOM = {
  // Navigation
  navItems: document.querySelectorAll('.nav-item'),
  views: document.querySelectorAll('.app-view'),
  statusBadge: document.getElementById('status-badge'),
  
  // Search & Actions
  searchInput: document.getElementById('search-input'),
  btnScan: document.getElementById('btn-scan'),
  btnUploadTrigger: document.getElementById('btn-upload-trigger'),
  
  // Dashboard Metrics
  statTotal: document.getElementById('stat-total'),
  statToApply: document.getElementById('stat-to-apply'),
  statApplied: document.getElementById('stat-applied'),
  statInterviewing: document.getElementById('stat-interviewing'),
  statOffers: document.getElementById('stat-offers'),
  recentJobsList: document.getElementById('recent-jobs-list'),
  
  // Funnel
  funnelValShortlisted: document.getElementById('funnel-val-shortlisted'),
  funnelValApplied: document.getElementById('funnel-val-applied'),
  funnelValInterview: document.getElementById('funnel-val-interview'),
  funnelValOffer: document.getElementById('funnel-val-offer'),
  funnelBarApplied: document.getElementById('funnel-bar-applied'),
  funnelBarInterview: document.getElementById('funnel-bar-interview'),
  funnelBarOffer: document.getElementById('funnel-bar-offer'),
  
  // Kanban
  kanbanColumns: document.querySelectorAll('.kanban-column'),
  columnToApply: document.getElementById('column-to-apply'),
  columnApplied: document.getElementById('column-applied'),
  columnInterviewing: document.getElementById('column-interviewing'),
  columnOffer: document.getElementById('column-offer'),
  columnRejected: document.getElementById('column-rejected'),
  countToApply: document.getElementById('count-to-apply'),
  countApplied: document.getElementById('count-applied'),
  countInterviewing: document.getElementById('count-interviewing'),
  countOffer: document.getElementById('count-offer'),
  countRejected: document.getElementById('count-rejected'),

  // List View
  filterStatus: document.getElementById('filter-status'),
  filterSort: document.getElementById('filter-sort'),
  jobsTableBody: document.getElementById('jobs-table-body'),
  generalSsGrid: document.getElementById('general-ss-grid'),

  // Settings Forms
  settingsApiForm: document.getElementById('settings-api-form'),
  settingsGroqForm: document.getElementById('settings-groq-form'),
  settingsWatcherForm: document.getElementById('settings-watcher-form'),
  inputApiKey: document.getElementById('input-api-key'),
  toggleKeyVisibility: document.getElementById('toggle-key-visibility'),
  inputGroqKey: document.getElementById('input-groq-key'),
  toggleGroqVisibility: document.getElementById('toggle-groq-visibility'),
  inputFolderPath: document.getElementById('input-folder-path'),
  btnManualAddTrigger: document.getElementById('btn-manual-add-trigger'),

  // Detail Drawer
  detailDrawer: document.getElementById('detail-drawer'),
  detailDrawerOverlay: document.getElementById('detail-drawer-overlay'),
  btnCloseDrawer: document.getElementById('btn-close-drawer'),
  drawerCompany: document.getElementById('drawer-company'),
  drawerTitle: document.getElementById('drawer-title'),
  drawerStatusSelect: document.getElementById('drawer-status-select'),
  drawerLocation: document.getElementById('drawer-location'),
  drawerSalary: document.getElementById('drawer-salary'),
  drawerSource: document.getElementById('drawer-source'),
  drawerDate: document.getElementById('drawer-date'),
  drawerUrlSection: document.getElementById('drawer-url-section'),
  drawerUrl: document.getElementById('drawer-url'),
  drawerSummary: document.getElementById('drawer-summary'),
  drawerRequirements: document.getElementById('drawer-requirements'),
  drawerNotes: document.getElementById('drawer-notes'),
  btnSaveNotes: document.getElementById('btn-save-notes'),
  btnDeleteJob: document.getElementById('btn-delete-job'),
  drawerScreenshotImg: document.getElementById('drawer-screenshot-img'),
  noScreenshotMsg: document.getElementById('no-screenshot-msg'),
  btnZoomScreenshot: document.getElementById('btn-zoom-screenshot'),
  tabScreenshotBtn: document.getElementById('tab-screenshot-btn'),
  drawerTabs: document.querySelectorAll('.drawer-tab'),
  drawerTabDetails: document.getElementById('drawer-tab-details'),
  drawerTabScreenshot: document.getElementById('drawer-tab-screenshot'),

  // Upload Modal
  uploadModal: document.getElementById('upload-modal'),
  btnCloseUploadModal: document.getElementById('btn-close-upload-modal'),
  btnCancelUpload: document.getElementById('btn-cancel-upload'),
  dragDropArea: document.getElementById('drag-drop-area'),
  inputScreenshotFile: document.getElementById('input-screenshot-file'),
  selectedFileInfo: document.getElementById('selected-file-info'),
  selectedFileName: document.getElementById('selected-file-name'),
  btnRemoveSelectedFile: document.getElementById('btn-remove-selected-file'),
  btnSubmitUpload: document.getElementById('btn-submit-upload'),
  uploadScreenshotForm: document.getElementById('upload-screenshot-form'),

  // Manual Add Modal
  manualAddModal: document.getElementById('manual-add-modal'),
  btnCloseManualModal: document.getElementById('btn-close-manual-modal'),
  btnCancelManual: document.getElementById('btn-cancel-manual'),
  manualAddForm: document.getElementById('manual-add-form'),

  // Toasts
  toastNotification: document.getElementById('toast-notification'),
  toastTitle: document.getElementById('toast-title'),
  toastMessage: document.getElementById('toast-message'),
  toastIconWrapper: document.getElementById('toast-icon-wrapper')
};

// ==========================================
// API Operations
// ==========================================

async function fetchJobs() {
  try {
    const response = await fetch(API_JOBS);
    if (!response.ok) throw new Error('Failed to fetch jobs');
    state.jobs = await response.json();
    renderApp();
  } catch (error) {
    showToast('Error', 'Failed to load job listings.', 'danger');
    console.error(error);
  }
}

async function fetchConfig() {
  try {
    const response = await fetch(API_CONFIG);
    if (!response.ok) throw new Error('Failed to fetch config');
    state.config = await response.json();
    
    // Set settings inputs
    DOM.inputFolderPath.value = state.config.screenshotFolder || '';
    DOM.inputApiKey.value = state.config.maskedApiKey || '';
    DOM.inputGroqKey.value = state.config.maskedGroqKey || '';
    
    updateStatusBadge();
  } catch (error) {
    console.error(error);
  }
}

async function saveConfig(updates) {
  try {
    const response = await fetch(API_CONFIG, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(updates)
    });
    if (!response.ok) throw new Error('Failed to save configuration');
    
    const result = await response.json();
    showToast('Success', result.message, 'success');
    await fetchConfig();
  } catch (error) {
    showToast('Error', 'Failed to save configuration settings.', 'danger');
    console.error(error);
  }
}

async function updateJobStatus(id, newStatus) {
  try {
    const response = await fetch(`${API_JOBS}/${id}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ status: newStatus })
    });
    if (!response.ok) throw new Error('Failed to update job status');
    
    const updatedJob = await response.json();
    
    // Update local state
    const index = state.jobs.findIndex(j => j.id === id);
    if (index !== -1) {
      state.jobs[index] = updatedJob;
    }
    
    // Trigger canvas confetti if moved to "Offer" status!
    if (newStatus === 'Offer') {
      triggerConfetti();
      showToast('Congratulations! 🥳', `You received an offer from ${updatedJob.company}!`, 'success');
    } else {
      showToast('Pipeline Updated', `Job moved to "${newStatus}"`, 'success');
    }
    
    renderApp();
    
    // If open in drawer, update select
    if (state.selectedJobId === id) {
      DOM.drawerStatusSelect.value = newStatus;
    }
  } catch (error) {
    showToast('Error', 'Failed to update job status.', 'danger');
    console.error(error);
  }
}

async function saveJobNotes(id, notes) {
  try {
    const response = await fetch(`${API_JOBS}/${id}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ notes })
    });
    if (!response.ok) throw new Error('Failed to save notes');
    
    const updatedJob = await response.json();
    
    // Update state
    const index = state.jobs.findIndex(j => j.id === id);
    if (index !== -1) {
      state.jobs[index] = updatedJob;
    }
    
    showToast('Saved', 'Job notes successfully updated.', 'success');
  } catch (error) {
    showToast('Error', 'Failed to save job notes.', 'danger');
    console.error(error);
  }
}

async function deleteJob(id) {
  if (!confirm('Are you sure you want to delete this job entry? This will also delete any associated screenshot file.')) {
    return;
  }
  
  try {
    const response = await fetch(`${API_JOBS}/${id}`, {
      method: 'DELETE'
    });
    if (!response.ok) throw new Error('Failed to delete job');
    
    state.jobs = state.jobs.filter(j => j.id !== id);
    showToast('Deleted', 'Job entry removed from your pipeline.', 'success');
    
    if (state.selectedJobId === id) {
      closeDrawer();
    }
    
    renderApp();
  } catch (error) {
    showToast('Error', 'Failed to delete job entry.', 'danger');
    console.error(error);
  }
}

async function triggerScan() {
  DOM.btnScan.disabled = true;
  DOM.btnScan.querySelector('i').classList.add('spin-animation');
  
  try {
    const response = await fetch(API_SCAN, { method: 'POST' });
    if (!response.ok) {
      const data = await response.json();
      throw new Error(data.error || 'Scan failed');
    }
    
    const data = await response.json();
    showToast('Scan Initiated', data.message, 'success');
    
    // Refresh jobs after a short delay to fetch new items
    setTimeout(fetchJobs, 2000);
    // Poll again after 6 seconds to capture processed outputs
    setTimeout(fetchJobs, 6000);
  } catch (error) {
    showToast('Scan Failed', error.message, 'danger');
    console.error(error);
  } finally {
    DOM.btnScan.disabled = false;
    DOM.btnScan.querySelector('i').classList.remove('spin-animation');
  }
}

// ==========================================
// Rendering Pipeline
// ==========================================

function renderApp() {
  updateMetrics();
  
  // Render views based on activeView
  if (state.activeView === 'dashboard') {
    renderDashboard();
  } else if (state.activeView === 'kanban') {
    renderKanban();
  } else if (state.activeView === 'list') {
    renderList();
  } else if (state.activeView === 'general') {
    renderGeneralSS();
  }
  
  // Refresh Lucide icons for dynamically created nodes
  lucide.createIcons();
}

function updateStatusBadge() {
  const badge = DOM.statusBadge;
  const indicator = badge.querySelector('.status-indicator');
  const label = badge.querySelector('.status-label');
  
  if (!state.config.hasApiKey) {
    indicator.className = 'status-indicator danger';
    label.textContent = 'API Key Missing';
  } else if (!state.config.screenshotFolder) {
    indicator.className = 'status-indicator warning';
    label.textContent = 'Folder Not Watched';
  } else {
    indicator.className = 'status-indicator success';
    label.textContent = 'Folder Connected';
  }
}

function updateMetrics() {
  const jobsOnly = state.jobs.filter(j => j.isJobPosting !== false);
  const totals = {
    all: jobsOnly.length,
    toApply: jobsOnly.filter(j => j.status === 'To Apply').length,
    applied: jobsOnly.filter(j => j.status === 'Applied').length,
    interviewing: jobsOnly.filter(j => j.status === 'Interviewing').length,
    offer: jobsOnly.filter(j => j.status === 'Offer').length,
    rejected: jobsOnly.filter(j => j.status === 'Rejected').length
  };

  // Set counters
  DOM.statTotal.textContent = totals.all;
  DOM.statToApply.textContent = totals.toApply;
  DOM.statApplied.textContent = totals.applied;
  DOM.statInterviewing.textContent = totals.interviewing;
  DOM.statOffers.textContent = totals.offer;

  // Kanban column counters
  DOM.countToApply.textContent = totals.toApply;
  DOM.countApplied.textContent = totals.applied;
  DOM.countInterviewing.textContent = totals.interviewing;
  DOM.countOffer.textContent = totals.offer;
  DOM.countRejected.textContent = totals.rejected;

  // Funnel calculations
  DOM.funnelValShortlisted.textContent = totals.all;
  DOM.funnelValApplied.textContent = totals.applied;
  DOM.funnelValInterview.textContent = totals.interviewing;
  DOM.funnelValOffer.textContent = totals.offer;

  if (totals.all > 0) {
    const pctApplied = ((totals.applied + totals.interviewing + totals.offer + totals.rejected) / totals.all) * 100;
    const pctInterview = ((totals.interviewing + totals.offer) / totals.all) * 100;
    const pctOffer = (totals.offer / totals.all) * 100;
    
    DOM.funnelBarApplied.style.setProperty('--percent', `${pctApplied}%`);
    DOM.funnelBarInterview.style.setProperty('--percent', `${pctInterview}%`);
    DOM.funnelBarOffer.style.setProperty('--percent', `${pctOffer}%`);
  } else {
    DOM.funnelBarApplied.style.setProperty('--percent', '0%');
    DOM.funnelBarInterview.style.setProperty('--percent', '0%');
    DOM.funnelBarOffer.style.setProperty('--percent', '0%');
  }
}

function getFilteredJobs() {
  let list = state.jobs.filter(j => j.isJobPosting !== false);
  
  // Apply search query
  if (state.searchQuery.trim() !== '') {
    const q = state.searchQuery.toLowerCase();
    list = list.filter(j => 
      j.jobTitle.toLowerCase().includes(q) ||
      j.company.toLowerCase().includes(q) ||
      j.location.toLowerCase().includes(q) ||
      j.descriptionSummary.toLowerCase().includes(q) ||
      j.keyRequirements.some(req => req.toLowerCase().includes(q))
    );
  }

  // Apply status filter
  if (state.filterStatus !== 'All') {
    list = list.filter(j => j.status === state.filterStatus);
  }

  // Apply sorting
  list.sort((a, b) => {
    if (state.sortKey === 'newest') {
      return new Date(b.dateAdded) - new Date(a.dateAdded);
    } else if (state.sortKey === 'oldest') {
      return new Date(a.dateAdded) - new Date(b.dateAdded);
    } else if (state.sortKey === 'company') {
      return a.company.localeCompare(b.company);
    } else if (state.sortKey === 'title') {
      return a.jobTitle.localeCompare(b.jobTitle);
    }
    return 0;
  });

  return list;
}

function renderDashboard() {
  const container = DOM.recentJobsList;
  container.innerHTML = '';

  const recent = state.jobs.slice(0, 5); // Take 5 newest entries
  
  if (recent.length === 0) {
    container.innerHTML = `
      <div class="empty-state">
        <i data-lucide="folder-open"></i>
        <p>No jobs added yet. Sync a folder or upload a screenshot to start.</p>
      </div>`;
    return;
  }

  recent.forEach(job => {
    const dateFormatted = new Date(job.dateAdded).toLocaleDateString(undefined, { 
      month: 'short', 
      day: 'numeric' 
    });

    const isProcessing = job.jobTitle === 'Processing...';
    let badgeClass = 'badge-to-apply';
    if (job.status === 'Applied') badgeClass = 'badge-applied';
    else if (job.status === 'Interviewing') badgeClass = 'badge-interviewing';
    else if (job.status === 'Offer') badgeClass = 'badge-offer';
    else if (job.status === 'Rejected') badgeClass = 'badge-rejected';

    const card = document.createElement('div');
    card.className = 'job-compact-card';
    card.innerHTML = `
      <div class="job-info-left">
        <div class="job-icon-box">${job.company.substring(0, 1)}</div>
        <div class="job-text-box">
          <span class="job-title-line">${job.jobTitle}</span>
          <span class="job-company-line">${job.company} &bull; ${job.location}</span>
        </div>
      </div>
      <div class="job-meta-right">
        <span class="badge ${isProcessing ? 'badge-processing' : badgeClass}">
          ${isProcessing ? 'Reading...' : job.status}
        </span>
        <span class="date-text">${dateFormatted}</span>
      </div>`;

    card.addEventListener('click', () => openDrawer(job.id));
    container.appendChild(card);
  });
}

function renderKanban() {
  // Clear columns
  DOM.columnToApply.innerHTML = '';
  DOM.columnApplied.innerHTML = '';
  DOM.columnInterviewing.innerHTML = '';
  DOM.columnOffer.innerHTML = '';
  DOM.columnRejected.innerHTML = '';

  const filtered = getFilteredJobs();

  filtered.forEach(job => {
    const card = document.createElement('div');
    card.className = 'kanban-card';
    card.draggable = true;
    card.dataset.id = job.id;
    
    const isProcessing = job.jobTitle === 'Processing...';

    card.innerHTML = `
      <div class="k-company">${job.company}</div>
      <h4 class="k-title">${job.jobTitle}</h4>
      <div class="k-footer">
        <span class="k-meta location"><i data-lucide="map-pin"></i> ${job.location}</span>
        ${job.screenshotPath ? '<span class="k-meta" title="Has Screenshot"><i data-lucide="image"></i></span>' : ''}
      </div>`;

    // Drag events
    card.addEventListener('dragstart', (e) => {
      e.dataTransfer.setData('text/plain', job.id);
      card.classList.add('dragging');
    });

    card.addEventListener('dragend', () => {
      card.classList.remove('dragging');
    });

    // Open drawer on click
    card.addEventListener('click', () => openDrawer(job.id));

    // Append to corresponding container
    if (job.status === 'To Apply') DOM.columnToApply.appendChild(card);
    else if (job.status === 'Applied') DOM.columnApplied.appendChild(card);
    else if (job.status === 'Interviewing') DOM.columnInterviewing.appendChild(card);
    else if (job.status === 'Offer') DOM.columnOffer.appendChild(card);
    else if (job.status === 'Rejected') DOM.columnRejected.appendChild(card);
  });

  // Empty status placeholders
  const columns = [
    { el: DOM.columnToApply, label: 'To Apply' },
    { el: DOM.columnApplied, label: 'Applied' },
    { el: DOM.columnInterviewing, label: 'Interviewing' },
    { el: DOM.columnOffer, label: 'Offer' },
    { el: DOM.columnRejected, label: 'Rejected / Closed' }
  ];

  columns.forEach(col => {
    if (col.el.children.length === 0) {
      col.el.innerHTML = `
        <div class="empty-state" style="padding: 24px 12px; font-size: 11px;">
          <p>No jobs in ${col.label}</p>
        </div>`;
    }
  });
}

function renderList() {
  const tbody = DOM.jobsTableBody;
  tbody.innerHTML = '';

  const filtered = getFilteredJobs();

  if (filtered.length === 0) {
    tbody.innerHTML = `
      <tr>
        <td colspan="7" class="text-center" style="padding: 48px; text-align: center; color: var(--text-muted);">
          <i data-lucide="inbox" style="width:36px; height:36px; opacity:0.1; margin-bottom:10px;"></i>
          <p>No job postings match your filters.</p>
        </td>
      </tr>`;
    return;
  }

  filtered.forEach(job => {
    const tr = document.createElement('tr');
    tr.dataset.id = job.id;

    const dateFormatted = new Date(job.dateAdded).toLocaleDateString(undefined, {
      month: 'short',
      day: 'numeric',
      year: 'numeric'
    });

    const isProcessing = job.jobTitle === 'Processing...';
    let badgeClass = 'badge-to-apply';
    if (job.status === 'Applied') badgeClass = 'badge-applied';
    else if (job.status === 'Interviewing') badgeClass = 'badge-interviewing';
    else if (job.status === 'Offer') badgeClass = 'badge-offer';
    else if (job.status === 'Rejected') badgeClass = 'badge-rejected';

    tr.innerHTML = `
      <td>
        <div style="display:flex; align-items:center; gap:12px;">
          <div class="job-icon-box" style="width:32px; height:32px; font-size:12px;">${job.company.substring(0, 1)}</div>
          <div>
            <div class="table-job-title">${job.jobTitle}</div>
            <div class="table-job-company">${job.company}</div>
          </div>
        </div>
      </td>
      <td>${job.location}</td>
      <td>${job.salary}</td>
      <td>${job.source}</td>
      <td>
        <span class="badge ${isProcessing ? 'badge-processing' : badgeClass}">
          ${isProcessing ? 'Reading...' : job.status}
        </span>
      </td>
      <td>${dateFormatted}</td>
      <td onclick="event.stopPropagation()">
        <div class="action-menu">
          <button class="btn btn-secondary btn-sm" onclick="openDrawer('${job.id}')">View</button>
          <button class="btn btn-danger btn-sm" onclick="deleteJob('${job.id}')"><i data-lucide="trash-2" style="width:12px; height:12px;"></i></button>
        </div>
      </td>`;

    tr.addEventListener('click', () => openDrawer(job.id));
    tbody.appendChild(tr);
  });
}

function renderGeneralSS() {
  const container = DOM.generalSsGrid;
  if (!container) return;
  container.innerHTML = '';

  const nonJobs = state.jobs.filter(j => j.isJobPosting === false);

  if (nonJobs.length === 0) {
    container.innerHTML = `
      <div class="empty-state" style="grid-column: 1 / -1; padding: 80px 24px;">
        <i data-lucide="image-off" style="width: 48px; height: 48px; opacity: 0.1; margin-bottom: 12px;"></i>
        <p style="color: var(--text-muted);">No general screenshots detected yet.</p>
        <p class="subtitle" style="font-size: 12px; margin-top: 4px;">General images like receipts, products, or chats synced from your folder will appear here.</p>
      </div>`;
    return;
  }

  nonJobs.forEach(item => {
    const card = document.createElement('div');
    card.className = 'general-ss-card';
    
    const dateFormatted = new Date(item.dateAdded).toLocaleDateString(undefined, {
      month: 'short',
      day: 'numeric'
    });

    const isProcessing = item.jobTitle === 'Processing...';

    card.innerHTML = `
      <div class="general-ss-thumb">
        ${item.screenshotPath ? `<img src="${API_BASE}${item.screenshotPath}" alt="Screenshot">` : `<div class="no-screenshot-placeholder" style="position:static; transform:none; display:flex; height:100%;"><i data-lucide="image"></i></div>`}
      </div>
      <div class="general-ss-body">
        <p class="general-ss-desc">${isProcessing ? 'Analyzing screenshot, please wait...' : (item.descriptionSummary || 'No summary extracted.')}</p>
        <div class="general-ss-footer">
          <span class="general-ss-date">${dateFormatted}</span>
          <button class="btn-remove-file" title="Delete screenshot" onclick="event.stopPropagation(); deleteJob('${item.id}');">
            <i data-lucide="trash-2" style="width: 14px; height: 14px;"></i>
          </button>
        </div>
      </div>
    `;

    card.addEventListener('click', () => openDrawer(item.id));
    container.appendChild(card);
  });
}

// ==========================================
// Details Drawer Handler
// ==========================================

function openDrawer(jobId) {
  const job = state.jobs.find(j => j.id === jobId);
  if (!job) return;

  state.selectedJobId = jobId;
  state.isScreenshotZoomed = false;
  DOM.drawerScreenshotImg.classList.remove('zoomed');

  // Populate drawer
  DOM.drawerCompany.textContent = job.company;
  DOM.drawerTitle.textContent = job.jobTitle;
  DOM.drawerStatusSelect.value = job.status;
  DOM.drawerLocation.textContent = job.location;
  DOM.drawerSalary.textContent = job.salary;
  DOM.drawerSource.textContent = job.source;
  DOM.drawerNotes.value = job.notes || '';

  // Show/Hide job specific fields in drawer
  const isJob = job.isJobPosting !== false;
  const statusBar = document.querySelector('.drawer-status-bar');
  const metaGrid = document.querySelector('.meta-info-grid');
  const reqsList = DOM.drawerRequirements;
  const reqSection = reqsList.closest('.detail-section');
  
  if (statusBar) statusBar.style.display = isJob ? 'flex' : 'none';
  if (metaGrid) {
    const locationItem = DOM.drawerLocation.closest('.meta-item');
    const salaryItem = DOM.drawerSalary.closest('.meta-item');
    const sourceItem = DOM.drawerSource.closest('.meta-item');
    if (locationItem) locationItem.style.display = isJob ? 'flex' : 'none';
    if (salaryItem) salaryItem.style.display = isJob ? 'flex' : 'none';
    if (sourceItem) sourceItem.style.display = isJob ? 'flex' : 'none';
  }
  if (reqSection) reqSection.style.display = isJob ? 'block' : 'none';

  // Format date
  const dateFormatted = new Date(job.dateAdded).toLocaleDateString(undefined, {
    weekday: 'long',
    year: 'numeric',
    month: 'long',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit'
  });
  DOM.drawerDate.textContent = dateFormatted;

  // Job URL
  if (job.url) {
    DOM.drawerUrlSection.style.display = 'block';
    DOM.drawerUrl.href = job.url;
  } else {
    DOM.drawerUrlSection.style.display = 'none';
  }

  // Summary
  DOM.drawerSummary.textContent = job.descriptionSummary || 'No summary description extracted.';

  // Requirements
  reqsList.innerHTML = '';
  if (job.keyRequirements && job.keyRequirements.length > 0) {
    job.keyRequirements.forEach(req => {
      const li = document.createElement('li');
      li.textContent = req;
      reqsList.appendChild(li);
    });
  } else {
    reqsList.innerHTML = '<li style="list-style:none; color:var(--text-muted); margin-left:-20px;">No requirements extracted.</li>';
  }

  // Screenshot image
  if (job.screenshotPath) {
    DOM.drawerScreenshotImg.src = `${API_BASE}${job.screenshotPath}`;
    DOM.drawerScreenshotImg.style.display = 'block';
    DOM.noScreenshotMsg.style.display = 'none';
    DOM.btnZoomScreenshot.style.display = 'flex';
    DOM.tabScreenshotBtn.style.display = 'inline-block';
  } else {
    DOM.drawerScreenshotImg.src = '';
    DOM.drawerScreenshotImg.style.display = 'none';
    DOM.noScreenshotMsg.style.display = 'flex';
    DOM.btnZoomScreenshot.style.display = 'none';
    
    // Hide screenshot tab button on small screens
    DOM.tabScreenshotBtn.style.display = 'none';
  }

  // Activate details tab by default
  switchDrawerTab('details');

  // Open drawer
  DOM.detailDrawerOverlay.classList.add('active');
  DOM.detailDrawer.classList.add('active');
  lucide.createIcons();
}

function closeDrawer() {
  state.selectedJobId = null;
  DOM.detailDrawerOverlay.classList.remove('active');
  DOM.detailDrawer.classList.remove('active');
}

function switchDrawerTab(tabName) {
  DOM.drawerTabs.forEach(tab => {
    if (tab.dataset.tab === tabName) {
      tab.classList.add('active');
    } else {
      tab.classList.remove('active');
    }
  });

  if (tabName === 'details') {
    DOM.drawerTabDetails.classList.add('active');
    DOM.drawerTabScreenshot.classList.remove('active');
    DOM.detailDrawer.classList.remove('show-screenshot');
  } else {
    DOM.drawerTabDetails.classList.remove('active');
    DOM.drawerTabScreenshot.classList.add('active');
    DOM.detailDrawer.classList.add('show-screenshot');
  }
}

// ==========================================
// Toast & Utility Elements
// ==========================================

let toastTimeout = null;

function showToast(title, message, type = 'primary') {
  if (toastTimeout) {
    clearTimeout(toastTimeout);
  }

  DOM.toastTitle.textContent = title;
  DOM.toastMessage.textContent = message;
  
  // Icon styling
  let iconName = 'info';
  let borderStyle = 'var(--primary)';
  
  if (type === 'success') {
    iconName = 'check-circle-2';
    borderStyle = 'var(--color-interviewing)';
    DOM.toastIconWrapper.style.color = 'var(--color-interviewing)';
  } else if (type === 'danger') {
    iconName = 'alert-triangle';
    borderStyle = 'var(--color-rejected)';
    DOM.toastIconWrapper.style.color = 'var(--color-rejected)';
  } else if (type === 'warning') {
    iconName = 'alert-circle';
    borderStyle = 'var(--color-applied)';
    DOM.toastIconWrapper.style.color = 'var(--color-applied)';
  } else {
    DOM.toastIconWrapper.style.color = 'var(--primary)';
  }
  
  DOM.toastIconWrapper.innerHTML = `<i data-lucide="${iconName}"></i>`;
  DOM.toastNotification.style.borderLeftColor = borderStyle;
  
  lucide.createIcons();
  
  DOM.toastNotification.classList.add('active');
  
  toastTimeout = setTimeout(() => {
    DOM.toastNotification.classList.remove('active');
  }, 4500);
}

function triggerConfetti() {
  if (typeof confetti === 'function') {
    const duration = 3 * 1000;
    const end = Date.now() + duration;

    (function frame() {
      confetti({
        particleCount: 3,
        angle: 60,
        spread: 55,
        origin: { x: 0 },
        colors: ['#6366f1', '#a5b4fc', '#10b981']
      });
      confetti({
        particleCount: 3,
        angle: 120,
        spread: 55,
        origin: { x: 1 },
        colors: ['#6366f1', '#a5b4fc', '#10b981']
      });

      if (Date.now() < end) {
        requestAnimationFrame(frame);
      }
    }());
  }
}

// Global functions exposed to inline html events
window.openDrawer = openDrawer;
window.deleteJob = deleteJob;

// ==========================================
// Event Listeners Initialization
// ==========================================

function initEvents() {
  // Navigation Router
  DOM.navItems.forEach(item => {
    item.addEventListener('click', () => {
      const view = item.dataset.view;
      
      // Update sidebar visual active state
      DOM.navItems.forEach(i => i.classList.remove('active'));
      item.classList.add('active');
      
      // Toggle view layouts
      DOM.views.forEach(v => {
        if (v.id === `view-${view}`) {
          v.classList.add('active');
        } else {
          v.classList.remove('active');
        }
      });
      
      state.activeView = view;
      renderApp();
    });
  });

  // Search filter
  DOM.searchInput.addEventListener('input', (e) => {
    state.searchQuery = e.target.value;
    renderApp();
  });

  // Folder scanning
  DOM.btnScan.addEventListener('click', triggerScan);

  // Status/Sort filter dropdowns on List View
  DOM.filterStatus.addEventListener('change', (e) => {
    state.filterStatus = e.target.value;
    renderApp();
  });

  DOM.filterSort.addEventListener('change', (e) => {
    state.sortKey = e.target.value;
    renderApp();
  });

  // Drawer events
  DOM.btnCloseDrawer.addEventListener('click', closeDrawer);
  DOM.detailDrawerOverlay.addEventListener('click', closeDrawer);

  DOM.drawerStatusSelect.addEventListener('change', (e) => {
    if (state.selectedJobId) {
      updateJobStatus(state.selectedJobId, e.target.value);
    }
  });

  DOM.btnSaveNotes.addEventListener('click', () => {
    if (state.selectedJobId) {
      saveJobNotes(state.selectedJobId, DOM.drawerNotes.value);
    }
  });

  DOM.btnDeleteJob.addEventListener('click', () => {
    if (state.selectedJobId) {
      deleteJob(state.selectedJobId);
    }
  });

  // Zoom image toggle in drawer
  DOM.btnZoomScreenshot.addEventListener('click', () => {
    state.isScreenshotZoomed = !state.isScreenshotZoomed;
    DOM.drawerScreenshotImg.classList.toggle('zoomed', state.isScreenshotZoomed);
    DOM.btnZoomScreenshot.innerHTML = state.isScreenshotZoomed 
      ? '<i data-lucide="zoom-out"></i>' 
      : '<i data-lucide="zoom-in"></i>';
    lucide.createIcons();
  });

  DOM.drawerScreenshotImg.addEventListener('click', () => {
    state.isScreenshotZoomed = !state.isScreenshotZoomed;
    DOM.drawerScreenshotImg.classList.toggle('zoomed', state.isScreenshotZoomed);
    DOM.btnZoomScreenshot.innerHTML = state.isScreenshotZoomed 
      ? '<i data-lucide="zoom-out"></i>' 
      : '<i data-lucide="zoom-in"></i>';
    lucide.createIcons();
  });

  // Drawer Tabs for responsive design
  DOM.drawerTabs.forEach(tab => {
    tab.addEventListener('click', () => {
      switchDrawerTab(tab.dataset.tab);
    });
  });

  // Settings Save - API Key
  DOM.settingsApiForm.addEventListener('submit', (e) => {
    e.preventDefault();
    const key = DOM.inputApiKey.value.trim();
    if (key !== '') {
      saveConfig({ geminiApiKey: key });
    } else {
      showToast('Warning', 'Gemini API Key cannot be empty.', 'warning');
    }
  });

  // Settings Save - Groq Key
  DOM.settingsGroqForm.addEventListener('submit', (e) => {
    e.preventDefault();
    const key = DOM.inputGroqKey.value.trim();
    if (key !== '') {
      saveConfig({ groqApiKey: key });
    } else {
      showToast('Warning', 'Groq API Key cannot be empty.', 'warning');
    }
  });

  // Settings Save - Folder Path
  DOM.settingsWatcherForm.addEventListener('submit', (e) => {
    e.preventDefault();
    const folderPath = DOM.inputFolderPath.value.trim();
    saveConfig({ screenshotFolder: folderPath });
  });

  // Toggle API Key visibility
  DOM.toggleKeyVisibility.addEventListener('click', () => {
    const type = DOM.inputApiKey.type === 'password' ? 'text' : 'password';
    DOM.inputApiKey.type = type;
    DOM.toggleKeyVisibility.innerHTML = type === 'password' 
      ? '<i data-lucide="eye"></i>' 
      : '<i data-lucide="eye-off"></i>';
    lucide.createIcons();
  });

  // Toggle Groq Key visibility
  DOM.toggleGroqVisibility.addEventListener('click', () => {
    const type = DOM.inputGroqKey.type === 'password' ? 'text' : 'password';
    DOM.inputGroqKey.type = type;
    DOM.toggleGroqVisibility.innerHTML = type === 'password' 
      ? '<i data-lucide="eye"></i>' 
      : '<i data-lucide="eye-off"></i>';
    lucide.createIcons();
  });

  // Kanban Column Drag Over drop target setup
  DOM.kanbanColumns.forEach(column => {
    column.addEventListener('dragover', (e) => {
      e.preventDefault();
      column.classList.add('dragover');
    });

    column.addEventListener('dragleave', () => {
      column.classList.remove('dragover');
    });

    column.addEventListener('drop', async (e) => {
      e.preventDefault();
      column.classList.remove('dragover');
      const jobId = e.dataTransfer.getData('text/plain');
      const newStatus = column.dataset.status;
      
      if (jobId && newStatus) {
        // Move element physically while waiting for API to respond quickly
        const card = document.querySelector(`.kanban-card[data-id="${jobId}"]`);
        if (card) {
          const targetCol = column.querySelector('.column-cards');
          targetCol.appendChild(card);
        }
        await updateJobStatus(jobId, newStatus);
      }
    });
  });

  // ==========================================
  // Upload Modal Controllers
  // ==========================================
  
  DOM.btnUploadTrigger.addEventListener('click', () => {
    DOM.uploadModal.classList.add('active');
  });

  const closeUploadModal = () => {
    DOM.uploadModal.classList.remove('active');
    DOM.inputScreenshotFile.value = '';
    DOM.selectedFileInfo.style.display = 'none';
    DOM.dragDropArea.style.display = 'flex';
    DOM.btnSubmitUpload.disabled = true;
  };

  DOM.btnCloseUploadModal.addEventListener('click', closeUploadModal);
  DOM.btnCancelUpload.addEventListener('click', closeUploadModal);
  DOM.btnRemoveSelectedFile.addEventListener('click', () => {
    DOM.inputScreenshotFile.value = '';
    DOM.selectedFileInfo.style.display = 'none';
    DOM.dragDropArea.style.display = 'flex';
    DOM.btnSubmitUpload.disabled = true;
  });

  DOM.dragDropArea.addEventListener('click', () => {
    DOM.inputScreenshotFile.click();
  });

  // Drag-and-drop file upload
  DOM.dragDropArea.addEventListener('dragover', (e) => {
    e.preventDefault();
    DOM.dragDropArea.classList.add('dragover');
  });

  DOM.dragDropArea.addEventListener('dragleave', () => {
    DOM.dragDropArea.classList.remove('dragover');
  });

  DOM.dragDropArea.addEventListener('drop', (e) => {
    e.preventDefault();
    DOM.dragDropArea.classList.remove('dragover');
    if (e.dataTransfer.files.length > 0) {
      handleFileSelected(e.dataTransfer.files[0]);
    }
  });

  DOM.inputScreenshotFile.addEventListener('change', (e) => {
    if (e.target.files.length > 0) {
      handleFileSelected(e.target.files[0]);
    }
  });

  function handleFileSelected(file) {
    if (!file.type.startsWith('image/')) {
      showToast('Invalid File', 'Please select an image file (PNG, JPG, WebP).', 'warning');
      return;
    }
    
    DOM.selectedFileName.textContent = file.name;
    DOM.dragDropArea.style.display = 'none';
    DOM.selectedFileInfo.style.display = 'flex';
    DOM.btnSubmitUpload.disabled = false;
  }

  DOM.uploadScreenshotForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    const file = DOM.inputScreenshotFile.files[0];
    if (!file) return;

    DOM.btnSubmitUpload.disabled = true;
    DOM.btnSubmitUpload.innerHTML = '<span class="spin-animation" style="display:inline-block;">&orarr;</span> Uploading...';

    const formData = new FormData();
    formData.append('screenshot', file);

    try {
      const response = await fetch(API_UPLOAD, {
        method: 'POST',
        body: formData
      });

      if (!response.ok) throw new Error('Upload failed');
      
      showToast('Upload Successful', 'Screenshot uploaded and processing started.', 'success');
      closeUploadModal();
      
      // Immediately reload jobs to show the loading placeholder
      await fetchJobs();
      
      // Poll jobs to get updated details
      setTimeout(fetchJobs, 2000);
      setTimeout(fetchJobs, 5000);
    } catch (err) {
      showToast('Error', 'Failed to upload screenshot.', 'danger');
      console.error(err);
    } finally {
      DOM.btnSubmitUpload.innerHTML = 'Upload and Parse';
      DOM.btnSubmitUpload.disabled = false;
    }
  });

  // ==========================================
  // Manual Add Modal Controllers
  // ==========================================

  DOM.btnManualAddTrigger.addEventListener('click', () => {
    DOM.manualAddModal.classList.add('active');
  });

  const closeManualModal = () => {
    DOM.manualAddModal.classList.remove('active');
    DOM.manualAddForm.reset();
  };

  DOM.btnCloseManualModal.addEventListener('click', closeManualModal);
  DOM.btnCancelManual.addEventListener('click', closeManualModal);

  DOM.manualAddForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    
    const requirementsRaw = document.getElementById('manual-requirements').value;
    const requirements = requirementsRaw 
      ? requirementsRaw.split(',').map(r => r.trim()).filter(r => r !== '') 
      : [];

    const jobData = {
      jobTitle: document.getElementById('manual-title').value,
      company: document.getElementById('manual-company').value,
      location: document.getElementById('manual-location').value || 'Unknown Location',
      salary: document.getElementById('manual-salary').value || 'Not specified',
      url: document.getElementById('manual-url').value || null,
      source: document.getElementById('manual-source').value || 'Manual Entry',
      descriptionSummary: document.getElementById('manual-summary').value || '',
      keyRequirements: requirements,
      status: document.getElementById('manual-status').value,
      notes: ''
    };

    try {
      const response = await fetch(`${API_JOBS}/manual`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(jobData)
      });

      if (!response.ok) throw new Error('Failed to save job');

      showToast('Job Saved', 'Manual job entry added to pipeline.', 'success');
      closeManualModal();
      await fetchJobs();
    } catch (err) {
      showToast('Error', 'Failed to save job manually.', 'danger');
      console.error(err);
    }
  });
}

// Start application
async function init() {
  initEvents();
  await fetchConfig();
  await fetchJobs();
}

document.addEventListener('DOMContentLoaded', init);
