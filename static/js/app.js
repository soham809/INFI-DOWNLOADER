/* INFI-DOWNLOADER — front-end controller (vanilla JS, no build step). */
'use strict';

const $ = (selector, root = document) => root.querySelector(selector);

const ACTIVE_STATES = ['queued', 'downloading', 'processing', 'cancelling'];
const FINAL_STATES = ['finished', 'error', 'cancelled'];

const STATUS_LABELS = {
  queued: 'Queued',
  downloading: 'Downloading',
  processing: 'Processing',
  cancelling: 'Cancelling',
  finished: 'Ready',
  saving: 'Saving',
  saved: 'Saved',
  expired: 'Expired',
  error: 'Failed',
  cancelled: 'Cancelled',
};

const ICONS = {
  note: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M9 18V5l11-2v13"></path><circle cx="6.5" cy="18" r="2.5"></circle><circle cx="17.5" cy="16" r="2.5"></circle></svg>',
  film: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="4" width="18" height="16" rx="2.5"></rect><path d="M3 9h18M3 15h18M8 4v16M16 4v16"></path></svg>',
  download: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3v12"></path><path d="m7 10 5 5 5-5"></path><path d="M5 21h14"></path></svg>',
  refresh: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M3 12a9 9 0 0 1 15.4-6.4L21 8"></path><path d="M21 3v5h-5"></path><path d="M21 12a9 9 0 0 1-15.4 6.4L3 16"></path><path d="M3 21v-5h5"></path></svg>',
  close: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M6 6l12 12M18 6 6 18"></path></svg>',
  trash: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M4 7h16"></path><path d="M9 7V4h6v3"></path><path d="M6 7l1 13h10l1-13"></path></svg>',
  check: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="m5 12.5 4.5 4.5L19 6.5"></path></svg>',
  alert: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M12 7v6"></path><circle cx="12" cy="17" r="1" fill="currentColor" stroke="none"></circle><circle cx="12" cy="12" r="9"></circle></svg>',
  info: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="12" cy="12" r="9"></circle><path d="M12 11v6"></path><circle cx="12" cy="7.5" r="1" fill="currentColor" stroke="none"></circle></svg>',
};

const HINTS = {
  default: 'Works with videos, Shorts and youtu.be links. Press <kbd>Enter</kbd> to fetch.',
  loading: 'Analyzing link…',
  ready: 'Ready — choose a format and download.',
};

const PREF = {
  theme: 'infi-theme',
  mode: 'infi-mode',
  audio: 'infi-audio',
};

const els = {
  form: $('#fetch-form'),
  url: $('#url'),
  paste: $('#paste-btn'),
  fetch: $('#fetch-btn'),
  hint: $('#hint'),
  skeleton: $('#skeleton'),
  preview: $('#preview'),
  previewClose: $('#preview-close'),
  features: $('#features'),
  thumb: $('#thumb'),
  duration: $('#duration'),
  title: $('#video-title'),
  meta: $('#meta'),
  qualityField: $('#quality-field'),
  qualityChips: $('#quality-chips'),
  audioField: $('#audio-field'),
  audioChips: $('#audio-chips'),
  summaryLabel: $('#summary-label'),
  summarySub: $('#summary-sub'),
  downloadBtn: $('#download-btn'),
  downloadLabel: $('#download-label'),
  enginePill: $('#engine-pill'),
  engineText: $('#engine-text'),
  themeToggle: $('#theme-toggle'),
  themeColor: $('#theme-color'),
  downloadsSection: $('#downloads-section'),
  queueCount: $('#queue-count'),
  clearDone: $('#clear-done'),
  activeGroup: $('#active-group'),
  historyGroup: $('#history-group'),
  activeJobs: $('#active-jobs'),
  historyJobs: $('#history-jobs'),
  toasts: $('#toasts'),
};

const state = {
  info: null,
  mode: readPref(PREF.mode) === 'audio' ? 'audio' : 'video',
  quality: 'best',
  audio: readPref(PREF.audio) === 'm4a' ? 'm4a' : 'mp3',
  jobs: new Map(),
  nodes: new Map(),
  poll: null,
  autoSaved: new Set(),
  autoSaveAt: new Map(),
  blockedNotified: new Set(),
  starting: false,
  fetching: false,
};

/* ------------------------------------------------------------------------- */
/* Storage / theme                                                            */
/* ------------------------------------------------------------------------- */

function readPref(key) {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

function writePref(key, value) {
  try {
    localStorage.setItem(key, value);
  } catch {
    /* private mode — preferences simply won't persist */
  }
}

function applyTheme(theme, persist = true) {
  const next = theme === 'light' ? 'light' : 'dark';
  document.documentElement.setAttribute('data-theme', next);
  if (persist) writePref(PREF.theme, next);

  const label = next === 'dark' ? 'Switch to light theme' : 'Switch to dark theme';
  els.themeToggle.setAttribute('aria-label', label);
  els.themeToggle.setAttribute('title', label);
  if (els.themeColor) {
    els.themeColor.setAttribute('content', next === 'dark' ? '#06070d' : '#f4f5fa');
  }
}

/* ------------------------------------------------------------------------- */
/* Helpers                                                                    */
/* ------------------------------------------------------------------------- */

function api(path, options = {}) {
  return fetch(path, {
    headers: { 'Content-Type': 'application/json' },
    ...options,
  }).then(async (response) => {
    let data = null;
    try {
      data = await response.json();
    } catch {
      data = null;
    }
    if (!response.ok) {
      throw new Error((data && data.error) || `Request failed (${response.status}).`);
    }
    return data || {};
  });
}

function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

function isActive(status) {
  return ACTIVE_STATES.includes(status);
}

function fmtBytes(bytes) {
  const value = Number(bytes);
  if (!Number.isFinite(value) || value <= 0) return '0 B';
  const units = ['B', 'KB', 'MB', 'GB', 'TB'];
  let size = value;
  let index = 0;
  while (size >= 1024 && index < units.length - 1) {
    size /= 1024;
    index += 1;
  }
  const decimals = index === 0 || size >= 100 ? 0 : 1;
  return `${size.toFixed(decimals)} ${units[index]}`;
}

function fmtDuration(seconds) {
  if (seconds == null || !Number.isFinite(Number(seconds))) return '';
  const total = Math.round(Number(seconds));
  const hours = Math.floor(total / 3600);
  const minutes = Math.floor((total % 3600) / 60);
  const secs = total % 60;
  const pad = (n) => String(n).padStart(2, '0');
  return hours > 0 ? `${hours}:${pad(minutes)}:${pad(secs)}` : `${minutes}:${pad(secs)}`;
}

function fmtViews(count) {
  if (count == null || !Number.isFinite(Number(count))) return '';
  const value = Number(count);
  const trim = (n) => String(n.toFixed(1)).replace(/\.0$/, '');
  if (value >= 1e9) return `${trim(value / 1e9)}B views`;
  if (value >= 1e6) return `${trim(value / 1e6)}M views`;
  if (value >= 1e3) return `${trim(value / 1e3)}K views`;
  return `${value} views`;
}

function fmtDate(yyyymmdd) {
  if (!yyyymmdd || String(yyyymmdd).length !== 8) return '';
  const year = Number(yyyymmdd.slice(0, 4));
  const month = Number(yyyymmdd.slice(4, 6));
  const day = Number(yyyymmdd.slice(6, 8));
  if (!year || !month || !day) return '';
  return new Date(year, month - 1, day).toLocaleDateString(undefined, {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
  });
}

function truncate(text, max) {
  const value = String(text || '');
  return value.length > max ? `${value.slice(0, max - 1)}…` : value;
}

function setHint(key) {
  els.hint.innerHTML = HINTS[key] || HINTS.default;
}

/* ------------------------------------------------------------------------- */
/* Toasts                                                                     */
/* ------------------------------------------------------------------------- */

function toast(message, type = 'success', duration = 4500) {
  const box = el('div', 'toast');
  box.dataset.type = type;

  const icon = el('span', 'toast-icon');
  icon.innerHTML = type === 'success' ? ICONS.check : type === 'error' ? ICONS.alert : ICONS.info;

  const close = el('button', 'toast-close', '×');
  close.type = 'button';
  close.setAttribute('aria-label', 'Dismiss notification');

  let dismissed = false;
  const dismiss = () => {
    if (dismissed) return;
    dismissed = true;
    box.classList.add('out');
    setTimeout(() => box.remove(), 220);
  };
  close.addEventListener('click', dismiss);

  box.append(icon, el('p', 'toast-message', message), close);
  els.toasts.append(box);

  while (els.toasts.children.length > 3) {
    els.toasts.firstElementChild.remove();
  }
  if (duration) setTimeout(dismiss, duration);
}

/* ------------------------------------------------------------------------- */
/* Fetch + preview                                                            */
/* ------------------------------------------------------------------------- */

function setFetching(busy) {
  state.fetching = busy;
  els.fetch.disabled = busy;
  els.fetch.classList.toggle('loading', busy);
  els.fetch.setAttribute('aria-busy', String(busy));
}

function showSkeleton(show) {
  els.skeleton.classList.toggle('hidden', !show);
  els.skeleton.setAttribute('aria-hidden', String(!show));
}

function showFeatures(show) {
  els.features.classList.toggle('hidden', !show);
}

async function fetchInfo(event) {
  event?.preventDefault();
  if (state.fetching) return;

  const url = els.url.value.trim();
  if (!url) {
    els.url.focus();
    toast('Paste a YouTube link first.', 'warning', 3000);
    return;
  }

  setFetching(true);
  setHint('loading');
  els.preview.classList.add('hidden');
  showFeatures(false);
  showSkeleton(true);

  try {
    const info = await api('/api/info', {
      method: 'POST',
      body: JSON.stringify({ url }),
    });

    state.info = info;
    state.quality = 'best';
    state.mode = readPref(PREF.mode) === 'audio' ? 'audio' : 'video';
    state.audio = readPref(PREF.audio) === 'm4a' ? 'm4a' : 'mp3';

    renderPreview(info);
    showSkeleton(false);
    els.preview.classList.remove('hidden');
    setHint('ready');
    els.preview.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  } catch (error) {
    state.info = null;
    showSkeleton(false);
    showFeatures(true);
    setHint('default');
    toast(error.message, 'error', 10000);
  } finally {
    setFetching(false);
  }
}

function renderPreview(info) {
  els.thumb.classList.remove('is-broken');
  if (info.thumbnail) {
    els.thumb.src = info.thumbnail;
    els.thumb.alt = `Thumbnail for ${info.title}`;
  } else {
    els.thumb.removeAttribute('src');
    els.thumb.alt = '';
  }

  els.duration.textContent = info.duration ? fmtDuration(info.duration) : '';
  els.duration.classList.toggle('hidden', !info.duration);
  els.title.textContent = info.title || 'Untitled video';

  const meta = [info.channel, fmtViews(info.views), fmtDate(info.upload_date)].filter(Boolean);
  els.meta.textContent = meta.join('  ·  ');

  renderQualityChips(info);
  setActiveChip(els.audioChips, 'audio', state.audio);
  updateModeUI();
}

function renderQualityChips(info) {
  const container = els.qualityChips;
  container.textContent = '';

  const heights = Array.isArray(info.heights) ? info.heights : [];
  const sizes = info.sizes || {};

  container.append(
    makeChip('Best', heights.length ? `${heights[0]}p max` : 'Auto', 'best', true)
  );

  for (const height of heights) {
    const label = height >= 2160 ? '4K' : height >= 1440 ? '2K' : `${height}p`;
    const size = sizes[String(height)];
    container.append(makeChip(label, size ? fmtBytes(size) : '', String(height), false));
  }
}

function makeChip(label, sub, value, active) {
  const chip = el('button', `chip${active ? ' active' : ''}`);
  chip.type = 'button';
  chip.dataset.quality = value;
  chip.append(el('span', 'chip-label', label));
  if (sub) chip.append(el('span', 'chip-sub', sub));
  return chip;
}

function setActiveChip(container, key, value) {
  if (!container) return;
  for (const child of container.children) {
    if (child instanceof HTMLElement) {
      child.classList.toggle('active', child.dataset[key] === String(value));
    }
  }
}

function updateModeUI() {
  const video = state.mode === 'video';
  for (const seg of document.querySelectorAll('.seg')) {
    seg.classList.toggle('active', seg.dataset.mode === state.mode);
  }
  els.qualityField.classList.toggle('hidden', !video);
  els.audioField.classList.toggle('hidden', video);
  setActiveChip(els.audioChips, 'audio', state.audio);
  els.downloadLabel.textContent = video ? 'Download video' : 'Download audio';
  updateSummary();
}

function updateSummary() {
  if (!state.info) return;

  if (state.mode === 'video') {
    const heights = state.info.heights || [];
    const sizes = state.info.sizes || {};
    let label;
    let size = 0;

    if (state.quality === 'best') {
      label = heights.length ? `MP4 · Best (${heights[0]}p)` : 'MP4 · Best available';
      size = heights.length ? sizes[String(heights[0])] : 0;
    } else {
      label = `MP4 · ${state.quality}p`;
      size = sizes[state.quality] || 0;
    }

    els.summaryLabel.textContent = label;
    els.summarySub.textContent = size ? `≈ ${fmtBytes(size)} estimated` : 'Merged with ffmpeg';
  } else if (state.audio === 'mp3') {
    els.summaryLabel.textContent = 'MP3 · 192 kbps';
    els.summarySub.textContent = 'Converted with ffmpeg';
  } else {
    els.summaryLabel.textContent = 'M4A · Original audio';
    els.summarySub.textContent = 'No re-encoding';
  }
}

/* ------------------------------------------------------------------------- */
/* Job submission + polling                                                   */
/* ------------------------------------------------------------------------- */

function setDownloadBusy(busy) {
  els.downloadBtn.disabled = busy;
  els.downloadBtn.classList.toggle('loading', busy);
  els.downloadBtn.setAttribute('aria-busy', String(busy));
}

async function startDownload() {
  if (!state.info || state.starting) return;
  state.starting = true;
  setDownloadBusy(true);

  try {
    const job = await api('/api/download', {
      method: 'POST',
      body: JSON.stringify({
        url: state.info.webpage_url || els.url.value.trim(),
        mode: state.mode,
        quality: state.quality,
        audio_format: state.audio,
        title: state.info.title,
        thumbnail: state.info.thumbnail,
      }),
    });

    state.jobs.set(job.id, job);
    renderAll();
    els.downloadsSection.classList.remove('hidden');
    els.downloadsSection.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    startPolling();
    toast('Added to the download queue.', 'success', 2600);
  } catch (error) {
    toast(error.message, 'error', 9000);
  } finally {
    state.starting = false;
    setDownloadBusy(false);
  }
}

function startPolling() {
  if (state.poll) return;
  state.poll = setInterval(refreshJobs, 850);
  refreshJobs();
}

function stopPolling() {
  if (state.poll) {
    clearInterval(state.poll);
    state.poll = null;
  }
}

function shouldKeepPolling(jobs) {
  const now = Date.now();
  return jobs.some((job) => {
    if (isActive(job.status)) return true;
    if (job.status === 'finished' && job.file_available) {
      if (job.download_started || job.active_streams > 0) return true;
      const triggeredAt = state.autoSaveAt.get(job.id);
      if (triggeredAt && now - triggeredAt < 4000) return true;
    }
    return false;
  });
}

async function refreshJobs({ initial = false } = {}) {
  let data;
  try {
    data = await api('/api/jobs');
  } catch {
    return;
  }

  const jobs = Array.isArray(data.jobs) ? data.jobs : [];
  const previous = state.jobs;
  state.jobs = new Map(jobs.map((job) => [job.id, job]));

  for (const job of jobs) {
    const old = previous.get(job.id);
    if (job.status === 'finished') {
      if (!state.autoSaved.has(job.id)) {
        state.autoSaved.add(job.id);
        if (!initial && job.file_available) {
          state.autoSaveAt.set(job.id, Date.now());
          triggerSave(job);
          toast(`Downloading to your PC: ${truncate(job.title, 46)}`, 'success', 3200);
        }
      } else if (
        !initial &&
        job.file_available &&
        !job.download_started &&
        !state.blockedNotified.has(job.id)
      ) {
        const triggeredAt = state.autoSaveAt.get(job.id);
        if (triggeredAt && Date.now() - triggeredAt >= 2500) {
          state.blockedNotified.add(job.id);
          toast(
            'Browser blocked auto-download — click "Save to PC" to save the file.',
            'warning',
            8000
          );
        }
      }

      if (!initial && job.saved && (!old || !old.saved)) {
        toast(`Saved to your PC: ${truncate(job.title, 48)}`, 'success', 4200);
      }
    }

    if (!initial && job.status === 'error' && (!old || old.status !== 'error')) {
      toast(job.error || 'Download failed.', 'error', 9500);
    }
  }

  renderAll();

  if (shouldKeepPolling(jobs)) startPolling();
  else stopPolling();
}

function triggerSave(job) {
  if (!job.download_url) return;
  const anchor = document.createElement('a');
  anchor.href = job.download_url;
  anchor.download = job.filename || '';
  anchor.rel = 'noopener';
  anchor.style.display = 'none';
  document.body.append(anchor);
  anchor.click();
  setTimeout(() => anchor.remove(), 2000);
}

/* ------------------------------------------------------------------------- */
/* Queue rendering                                                            */
/* ------------------------------------------------------------------------- */

function renderAll() {
  const jobs = [...state.jobs.values()].sort((a, b) => b.created - a.created);

  for (const [id, node] of [...state.nodes]) {
    if (!state.jobs.has(id)) {
      node.remove();
      state.nodes.delete(id);
    }
  }

  const active = jobs.filter((job) => isActive(job.status));
  const history = jobs.filter((job) => !isActive(job.status));

  placeGroup(els.activeJobs, active);
  placeGroup(els.historyJobs, history);

  els.activeGroup.classList.toggle('hidden', active.length === 0);
  els.historyGroup.classList.toggle('hidden', history.length === 0);
  els.downloadsSection.classList.toggle('hidden', jobs.length === 0);
  els.queueCount.textContent = String(jobs.length);
  els.clearDone.disabled = history.length === 0;
}

function placeGroup(container, jobs) {
  let cursor = container.firstElementChild;

  for (const job of jobs) {
    let node = state.nodes.get(job.id);
    if (!node) {
      node = createJobNode(job);
      state.nodes.set(job.id, node);
    }
    if (node !== cursor) {
      container.insertBefore(node, cursor);
    } else {
      cursor = cursor.nextElementSibling;
    }
    updateJobNode(node, job);
  }

  while (cursor) {
    const next = cursor.nextElementSibling;
    cursor.remove();
    cursor = next;
  }
}

function createJobNode(job) {
  const article = el('article', 'job');
  article.dataset.id = job.id;

  const media = buildMedia(job);

  const body = el('div', 'job-body');
  const top = el('div', 'job-top');

  const titleWrap = el('div', 'job-title-wrap');
  const title = el('p', 'job-title');
  const tag = el('span', 'job-tag');
  titleWrap.append(title, tag);

  const pill = el('span', 'status-pill');
  pill.append(el('span', 'pill-dot'), el('span', 'pill-text'));
  top.append(titleWrap, pill);

  const progress = el('div', 'job-progress');
  const bar = el('div', 'bar');
  bar.append(el('span', 'bar-fill'));
  const pct = el('span', 'job-pct');
  progress.append(bar, pct);

  const detail = el('p', 'job-detail');

  body.append(top, progress, detail);

  const actions = el('div', 'job-actions');

  article.append(media, body, actions);
  return article;
}

function buildMedia(job) {
  if (!job.thumbnail) {
    const icon = el('div', 'job-icon');
    icon.innerHTML = job.mode === 'audio' ? ICONS.note : ICONS.film;
    return icon;
  }

  const thumb = el('div', 'job-thumb');
  const img = document.createElement('img');
  img.src = job.thumbnail;
  img.alt = '';
  img.loading = 'lazy';
  img.referrerPolicy = 'no-referrer';
  img.addEventListener('error', () => {
    const icon = el('div', 'job-icon');
    icon.innerHTML = job.mode === 'audio' ? ICONS.note : ICONS.film;
    thumb.replaceWith(icon);
  });
  thumb.append(img);
  return thumb;
}

function visualState(job) {
  if (job.status !== 'finished') return job.status;
  if (job.saved) return 'saved';
  if (!job.file_available) return 'expired';
  if (job.download_started) return 'saving';
  return 'finished';
}

function updateJobNode(node, job) {
  const vState = visualState(job);
  node.dataset.status = job.status;

  $('.job-title', node).textContent = job.title || 'YouTube download';
  $('.job-tag', node).textContent = jobTag(job);

  const pill = $('.status-pill', node);
  pill.dataset.state = vState;
  $('.pill-text', pill).textContent = STATUS_LABELS[vState] || vState;

  const fill = $('.bar-fill', node);
  if (job.status === 'processing' || job.status === 'finished' || job.status === 'error') {
    fill.style.width = '100%';
  } else if (job.status === 'queued' || job.status === 'cancelling') {
    fill.style.width = '30%';
  } else {
    fill.style.width = `${Math.min(100, Math.max(0, job.progress || 0))}%`;
  }

  const detail = $('.job-detail', node);
  detail.classList.toggle('error', job.status === 'error');
  detail.textContent = describeJob(job);
  detail.title = job.status === 'error' ? job.error || '' : '';

  $('.job-pct', node).textContent = pctLabel(job);
  renderActions(node, job);
}

function jobTag(job) {
  if (job.mode === 'audio') return String(job.quality || 'audio').toUpperCase();
  return job.quality === 'best' ? 'MP4' : `MP4 · ${job.quality}p`;
}

function describeJob(job) {
  switch (visualState(job)) {
    case 'queued':
      return 'Waiting for a free download slot';
    case 'cancelling':
      return 'Cancelling…';
    case 'downloading': {
      const bits = [];
      if (job.total) bits.push(`${fmtBytes(job.downloaded)} / ${fmtBytes(job.total)}`);
      else if (job.downloaded) bits.push(fmtBytes(job.downloaded));
      if (job.speed) bits.push(`${fmtBytes(job.speed)}/s`);
      if (job.eta != null) bits.push(`${fmtDuration(job.eta)} left`);
      return [job.phase, bits.join('  ·  ')].filter(Boolean).join('  ·  ');
    }
    case 'processing':
      return job.phase || 'Processing file';
    case 'saving':
      return `Sending to your PC  ·  ${fmtBytes(job.filesize)}  ·  ${job.filename || 'file'}`;
    case 'saved':
      return `Saved to your PC  ·  ${fmtBytes(job.filesize)}  ·  ${job.filename || 'file'}`;
    case 'expired':
      return `Temporary file expired  ·  ${job.filename || 'file'}`;
    case 'finished':
      if (state.blockedNotified.has(job.id)) {
        return `Click "Save to PC" to download  ·  ${fmtBytes(job.filesize)}  ·  ${job.filename || 'file'}`;
      }
      return `${fmtBytes(job.filesize)}  ·  ${job.filename || 'file'}`;
    case 'error':
      return job.error || 'Something went wrong.';
    case 'cancelled':
      return 'Cancelled by user';
    default:
      return '';
  }
}

function pctLabel(job) {
  if (job.status === 'finished') return '100%';
  if (job.status === 'processing') return '99%';
  if (job.status === 'downloading') return `${Math.round(job.progress || 0)}%`;
  return '';
}

function renderActions(node, job) {
  const holder = $('.job-actions', node);
  const vState = visualState(job);
  const needsSave = vState === 'finished' && state.blockedNotified.has(job.id);
  const streaming = job.active_streams > 0;
  // Rebuild only when the *kind* of actions changes. Status moves like
  // queued → downloading must not recreate (and detach) the cancel button
  // while the pointer is on it.
  const kind = isActive(job.status)
    ? job.status === 'cancelling'
      ? 'cancelling'
      : 'active'
    : vState;
  const signature = `${kind}:${needsSave ? 1 : 0}:${streaming ? 1 : 0}:${job.download_url || ''}`;
  if (node.dataset.actionsFor === signature) return;
  node.dataset.actionsFor = signature;
  holder.textContent = '';

  if (isActive(job.status)) {
    if (job.status !== 'cancelling') {
      holder.append(
        iconButton('cancel', 'Cancel download', async (button) => {
          button.disabled = true;
          try {
            await api(`/api/jobs/${job.id}/cancel`, { method: 'POST' });
            startPolling();
          } catch (error) {
            toast(error.message, 'error', 5000);
            button.disabled = false;
          }
        })
      );
    }
    return;
  }

  if (job.status === 'finished' && job.file_available && job.download_url) {
    holder.append(saveLink(job, needsSave));
  } else if (job.status === 'finished' && job.url) {
    holder.append(againButton(job));
  }

  if (FINAL_STATES.includes(job.status)) {
    const removeBtn = iconButton('remove', 'Remove from list', async (button) => {
      button.disabled = true;
      try {
        await api(`/api/jobs/${job.id}`, { method: 'DELETE' });
      } catch (error) {
        toast(error.message, 'error', 5000);
        button.disabled = false;
        return;
      }
      state.jobs.delete(job.id);
      state.autoSaved.delete(job.id);
      state.autoSaveAt.delete(job.id);
      state.blockedNotified.delete(job.id);
      const current = state.nodes.get(job.id);
      if (current) current.remove();
      state.nodes.delete(job.id);
      renderAll();
    });
    if (streaming) {
      removeBtn.disabled = true;
      removeBtn.title = 'Transferring to your PC…';
    }
    holder.append(removeBtn);
  }
}

function iconButton(kind, label, handler) {
  const button = el('button', 'icon-button danger');
  button.type = 'button';
  button.title = label;
  button.setAttribute('aria-label', label);
  button.innerHTML = kind === 'cancel' ? ICONS.close : ICONS.trash;
  button.addEventListener('click', () => handler(button));
  return button;
}

function saveLink(job, needsAttention = false) {
  const link = document.createElement('a');
  link.className = `btn-save${needsAttention ? ' needs-save' : ''}`;
  link.href = job.download_url;
  link.download = job.filename || '';
  link.rel = 'noopener';
  link.innerHTML = ICONS.download;
  link.append(el('span', null, needsAttention ? 'Save to PC' : 'Save'));
  link.addEventListener('click', () => {
    setTimeout(startPolling, 350);
  });
  return link;
}

function againButton(job) {
  const button = el('button', 'btn-again');
  button.type = 'button';
  button.title = 'Download again';
  button.innerHTML = ICONS.refresh;
  button.append(el('span', null, 'Again'));
  button.addEventListener('click', async () => {
    button.disabled = true;
    await requeueJob(job);
    button.disabled = false;
  });
  return button;
}

async function requeueJob(job) {
  if (!job.url) return;
  try {
    const next = await api('/api/download', {
      method: 'POST',
      body: JSON.stringify({
        url: job.url,
        mode: job.mode,
        quality: job.raw_quality || job.quality,
        audio_format: job.audio_format || 'mp3',
        title: job.title,
        thumbnail: job.thumbnail,
      }),
    });
    state.jobs.set(next.id, next);
    renderAll();
    startPolling();
    toast('Added to the download queue.', 'success', 2600);
  } catch (error) {
    toast(error.message, 'error', 9000);
  }
}

async function clearFinished() {
  const finished = [...state.jobs.values()].filter(
    (job) => FINAL_STATES.includes(job.status) && !(job.active_streams > 0)
  );
  if (finished.length === 0) {
    toast('Nothing to clear yet.', 'info', 2200);
    return;
  }

  els.clearDone.disabled = true;
  await Promise.allSettled(
    finished.map((job) => api(`/api/jobs/${job.id}`, { method: 'DELETE' }))
  );
  await refreshJobs();
  toast('Finished downloads cleared.', 'success', 2500);
}

/* ------------------------------------------------------------------------- */
/* Health + boot                                                              */
/* ------------------------------------------------------------------------- */

async function loadHealth() {
  try {
    const health = await api('/api/health');
    els.enginePill.classList.remove('warn', 'offline');
    els.engineText.textContent = 'Ready';

    let title = `yt-dlp ${health.yt_dlp}`;
    if (Array.isArray(health.js_runtimes) && health.js_runtimes.length) {
      title += ` · JS: ${health.js_runtimes.join(', ')}`;
    }
    if (health.cookies) title += ' · cookies loaded';

    if (!health.ffmpeg) {
      els.enginePill.classList.add('warn');
      els.engineText.textContent = 'ffmpeg missing';
      title += ' · ffmpeg missing';
      toast('ffmpeg was not found. Video merging and MP3 conversion need it.', 'warning', 10000);
    }
    els.enginePill.title = title;
  } catch {
    els.enginePill.classList.remove('warn');
    els.enginePill.classList.add('offline');
    els.engineText.textContent = 'Offline';
    els.enginePill.title = 'Cannot reach the local server';
  }
}

function bindEvents() {
  els.form.addEventListener('submit', fetchInfo);

  els.paste.addEventListener('click', async () => {
    try {
      const text = (await navigator.clipboard.readText()).trim();
      if (!text) {
        toast('Your clipboard is empty.', 'warning', 3000);
        return;
      }
      els.url.value = text;
      els.url.focus();
      if (/youtu\.?be|youtube\.com/i.test(text)) fetchInfo();
      else toast('Pasted. Press Fetch to continue.', 'info', 2500);
    } catch {
      toast('Clipboard access was blocked. Press Ctrl/Cmd+V in the field.', 'error', 5000);
      els.url.focus();
    }
  });

  for (const seg of document.querySelectorAll('.seg')) {
    seg.addEventListener('click', () => {
      state.mode = seg.dataset.mode === 'audio' ? 'audio' : 'video';
      writePref(PREF.mode, state.mode);
      updateModeUI();
    });
  }

  els.qualityChips.addEventListener('click', (event) => {
    const chip = event.target.closest('.chip');
    if (!chip) return;
    state.quality = chip.dataset.quality;
    setActiveChip(els.qualityChips, 'quality', state.quality);
    updateSummary();
  });

  els.audioChips.addEventListener('click', (event) => {
    const chip = event.target.closest('.chip');
    if (!chip) return;
    state.audio = chip.dataset.audio;
    writePref(PREF.audio, state.audio);
    setActiveChip(els.audioChips, 'audio', state.audio);
    updateSummary();
  });

  els.downloadBtn.addEventListener('click', startDownload);
  els.clearDone.addEventListener('click', clearFinished);

  els.previewClose.addEventListener('click', () => {
    state.info = null;
    els.preview.classList.add('hidden');
    showFeatures(true);
    els.url.focus();
  });

  els.thumb.addEventListener('error', () => els.thumb.classList.add('is-broken'));

  els.themeToggle.addEventListener('click', () => {
    const current = document.documentElement.getAttribute('data-theme');
    applyTheme(current === 'light' ? 'dark' : 'light');
  });

  els.url.addEventListener('input', () => {
    if (els.hint.textContent !== HINTS.default.replace(/<[^>]+>/g, '')) {
      setHint('default');
    }
  });

  document.addEventListener('keydown', (event) => {
    const tag = (event.target.tagName || '').toLowerCase();
    const typing =
      tag === 'input' || tag === 'textarea' || tag === 'select' || event.target.isContentEditable;

    if (event.key === '/' && !typing) {
      event.preventDefault();
      els.url.focus();
      els.url.select();
    }
    if (event.key === 'Escape' && document.activeElement === els.url) {
      els.url.blur();
    }
  });
}

async function boot() {
  applyTheme(document.documentElement.getAttribute('data-theme') || 'dark', false);
  bindEvents();
  loadHealth();

  await refreshJobs({ initial: true });
  if ([...state.jobs.values()].some((job) => isActive(job.status))) startPolling();

  const preset = new URLSearchParams(window.location.search).get('url');
  if (preset) {
    els.url.value = preset;
    els.url.focus();
    fetchInfo();
  }
}

boot();
