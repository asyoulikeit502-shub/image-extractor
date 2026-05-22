/* ─────────────────────────────────────────────
   Snap Remover — custom.js
   Background removal via @imgly/background-removal (ESM)

   Puppeteer (if used server-side) must be launched with:
     executablePath: puppeteer.executablePath()
     args: ['--no-sandbox', '--disable-setuid-sandbox']
   Chrome must be installed via: npx puppeteer browsers install chrome
   Cache path on Render: /opt/render/.cache/puppeteer
   ───────────────────────────────────────────── */

'use strict';

// ─── STATE ────────────────────────────────────
let originalFile = null;
let resultBlob = null;
let removeBackground = null;

// ─── DOM REFS ─────────────────────────────────
const dropZone          = document.getElementById('dropZone');
const fileInput         = document.getElementById('fileInput');
const urlBtn            = document.getElementById('urlBtn');
const urlInputWrap      = document.getElementById('urlInputWrap');
const urlInput          = document.getElementById('urlInput');
const loadUrlBtn        = document.getElementById('loadUrlBtn');
const statusDot         = document.getElementById('statusDot');
const statusText        = document.getElementById('statusText');
const processingOverlay = document.getElementById('processingOverlay');
const processingLabel   = document.getElementById('processingLabel');
const progressFill      = document.getElementById('progressFill');
const previewSection    = document.getElementById('previewSection');
const imgBefore         = document.getElementById('imgBefore');
const imgAfter          = document.getElementById('imgAfter');
const downloadBtn       = document.getElementById('downloadBtn');
const resetBtn          = document.getElementById('resetBtn');
const errorBanner       = document.getElementById('errorBanner');
const errorText         = document.getElementById('errorText');
const comparisonWrap    = document.getElementById('comparisonWrap');

// ─── INIT ─────────────────────────────────────
window.addEventListener('DOMContentLoaded', () => {
  loadLibrary();
  setupEventListeners();
});

async function loadLibrary() {
  setStatus('loading', 'Loading AI library…');
  try {
    // Import via esm.sh — do NOT set publicPath, let the library use its
    // own default (staticimgly.com) which is the only correct model host.
    const mod = await import('https://esm.sh/@imgly/background-removal@1.4.5');
    // The default export IS the removeBackground function in this version
    removeBackground = mod.default ?? mod.removeBackground;
    if (typeof removeBackground !== 'function') throw new Error('removeBackground not found in module');
    setStatus('ready', 'Ready — upload an image to remove its background');
  } catch (err) {
    console.error('Library load error:', err);
    setStatus('error', 'Failed to load AI library. Check your connection and refresh.');
  }
}

// ─── EVENT LISTENERS ──────────────────────────
function setupEventListeners() {
  fileInput.addEventListener('change', (e) => {
    if (e.target.files[0]) handleFile(e.target.files[0]);
  });

  dropZone.addEventListener('dragover', (e) => {
    e.preventDefault();
    dropZone.classList.add('drag-over');
  });
  dropZone.addEventListener('dragleave', () => dropZone.classList.remove('drag-over'));
  dropZone.addEventListener('drop', (e) => {
    e.preventDefault();
    dropZone.classList.remove('drag-over');
    const file = e.dataTransfer.files[0];
    if (file && file.type.startsWith('image/')) handleFile(file);
    else showError('Please drop a valid image file.');
  });

  dropZone.addEventListener('click', (e) => {
    if (
      e.target === dropZone ||
      e.target.closest('.upload-icon-wrap') ||
      e.target.tagName === 'H3' ||
      e.target.classList.contains('upload-sub')
    ) fileInput.click();
  });

  urlBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    urlInputWrap.classList.toggle('visible');
    if (urlInputWrap.classList.contains('visible')) urlInput.focus();
  });

  loadUrlBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    const url = urlInput.value.trim();
    if (url) loadImageFromURL(url);
    else showError('Please enter a valid image URL.');
  });

  urlInput.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') { const url = urlInput.value.trim(); if (url) loadImageFromURL(url); }
  });

  document.addEventListener('paste', (e) => {
    const items = e.clipboardData?.items;
    if (!items) return;
    for (const item of items) {
      if (item.type.startsWith('image/')) { handleFile(item.getAsFile()); break; }
    }
  });

  downloadBtn.addEventListener('click', downloadResult);
  resetBtn.addEventListener('click', resetTool);
}

// ─── FILE HANDLING ────────────────────────────
function handleFile(file) {
  if (!file.type.startsWith('image/')) {
    showError('Unsupported file type. Please upload PNG, JPG, or WEBP.');
    return;
  }
  if (file.size > 20 * 1024 * 1024) {
    showError('File too large. Maximum size is 20MB.');
    return;
  }
  if (!removeBackground) {
    showError('AI library still loading. Please wait a moment and try again.');
    return;
  }
  originalFile = file;
  const reader = new FileReader();
  reader.onload = (e) => {
    imgBefore.src = e.target.result;
    processFile(file);
  };
  reader.readAsDataURL(file);
}

async function loadImageFromURL(url) {
  showProcessing('Loading image from URL…');
  setProgress(10);
  try {
    const response = await fetch(url);
    if (!response.ok) throw new Error('Fetch failed');
    const blob = await response.blob();
    if (!blob.type.startsWith('image/')) throw new Error('Not an image');
    hideProcessing();
    handleFile(new File([blob], 'image.png', { type: blob.type }));
  } catch {
    hideProcessing();
    showError('Could not load image from URL. The server may block cross-origin requests.');
  }
}

// ─── MAIN PROCESSING ──────────────────────────
async function processFile(file) {
  showProcessing('Analyzing image…');
  setProgress(10);

  try {
    // NO publicPath — library fetches models from staticimgly.com by default
    const config = {
      debug: false,
      progress: (key, current, total) => {
        if (key === 'fetch:load') {
          const pct = total > 0 ? Math.round((current / total) * 40) + 10 : 15;
          setProgress(pct);
          processingLabel.textContent = 'Downloading AI model… (first run only)';
        } else if (key === 'compute:inference') {
          const pct = total > 0 ? Math.round((current / total) * 40) + 50 : 55;
          setProgress(pct);
          processingLabel.textContent = 'Running AI segmentation…';
        }
      },
    };

    setProgress(20);
    processingLabel.textContent = 'Preparing image…';

    resultBlob = await removeBackground(file, config);

    setProgress(95);
    processingLabel.textContent = 'Finalizing…';
    imgAfter.src = URL.createObjectURL(resultBlob);
    setProgress(100);

    setTimeout(() => { hideProcessing(); showPreview(); }, 300);

  } catch (err) {
    console.error('Processing error:', err);
    hideProcessing();
    showError('Processing failed: ' + (err.message || 'Unknown error') + '. Please try again.');
  }
}

// ─── UI HELPERS ───────────────────────────────
function setStatus(type, msg) {
  statusDot.className = 'status-dot ' + type;
  statusText.textContent = msg;
}
function setProgress(pct) { progressFill.style.width = pct + '%'; }
function showProcessing(label) {
  processingLabel.textContent = label || 'Processing…';
  processingOverlay.classList.add('visible');
  setProgress(0);
}
function hideProcessing() { processingOverlay.classList.remove('visible'); }
function showPreview() {
  previewSection.style.display = 'block';
  previewSection.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
}
function hideError() { errorBanner.style.display = 'none'; }
window.hideError = hideError;
function showError(msg) {
  errorText.textContent = msg;
  errorBanner.style.display = 'flex';
  setTimeout(hideError, 8000);
}
function resetTool() {
  previewSection.style.display = 'none';
  imgBefore.src = '';
  imgAfter.src = '';
  originalFile = null;
  resultBlob = null;
  fileInput.value = '';
  urlInput.value = '';
  urlInputWrap.classList.remove('visible');
  hideError();
  window.setView('split');
  document.getElementById('uploadCard').scrollIntoView({ behavior: 'smooth' });
}

// ─── VIEW TOGGLE ──────────────────────────────
window.setView = function (mode) {
  comparisonWrap.className = 'comparison-wrap view-' + mode;
  document.querySelectorAll('.toggle-btn').forEach(b => b.classList.remove('active'));
  const map = { split: 'btnSplit', before: 'btnBefore', after: 'btnAfter' };
  document.getElementById(map[mode])?.classList.add('active');
};

// ─── DOWNLOAD ─────────────────────────────────
function downloadResult() {
  if (!resultBlob) return;
  const link = document.createElement('a');
  link.download = 'clearcut-result.png';
  link.href = URL.createObjectURL(resultBlob);
  link.click();
}
