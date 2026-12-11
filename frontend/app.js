'use strict';

const API_BASE =
  window.location.protocol === 'file:' ? 'http://localhost:3001/api' : `${window.location.origin}/api`;

// Support 2-PC demo URL params: ?org=org1&lock=true or ?org=org2&lock=true
const urlParams = new URLSearchParams(window.location.search);
const initialOrgParam = (urlParams.get('org') || '').toLowerCase();
const isOrgLocked = urlParams.get('lock') === 'true';

let activeOrg = initialOrgParam === 'org2' ? 'org2' : 'org1';
let activeView = 'ledger';
let libFilter = 'all';
let searchQuery = '';
let tracksCache = [];
let selectedTrackId = null;

const COVER_PALETTES = [
  'linear-gradient(155deg, #FBD36B 0%, #F59E0B 100%)',
  'linear-gradient(155deg, #A7F3D0 0%, #34D399 100%)',
  'linear-gradient(155deg, #F9A8D4 0%, #EC4899 100%)',
  'linear-gradient(155deg, #D8B4FE 0%, #9333EA 100%)',
  'linear-gradient(155deg, #BEF264 0%, #84CC16 100%)',
  'linear-gradient(155deg, #93C5FD 0%, #3B82F6 100%)',
];

const SPLIT_COLORS = ['#1DB954', '#A855F7', '#38BDF8', '#F59E0B', '#EC4899', '#F43F5E'];

// DOM references
const btnOrg1 = document.getElementById('btnOrg1');
const btnOrg2 = document.getElementById('btnOrg2');
const avatarBadge = document.getElementById('avatarBadge');
const fabricStatusBadge = document.getElementById('fabricStatusBadge');
const alertBox = document.getElementById('alertBox');
const searchInput = document.getElementById('searchInput');

const mainHeading = document.getElementById('mainHeading');
const activeOrgNotice = document.getElementById('activeOrgNotice');
const ledgerReaderTag = document.getElementById('ledgerReaderTag');
const ledgerPillBadge = document.getElementById('ledgerPillBadge');
const tabAction = document.getElementById('tabAction');
const quickActionTile = document.getElementById('quickActionTile');
const quickActionIcon = document.getElementById('quickActionIcon');
const quickActionLabel = document.getElementById('quickActionLabel');
const quickActionTitle = document.getElementById('quickActionTitle');
const contractActionHeading = document.getElementById('contractActionHeading');
const dedicatedActionMount = document.getElementById('dedicatedActionMount');
const ledgerTracksList = document.getElementById('ledgerTracksList');

const statTracks = document.getElementById('statTracks');
const statStreams = document.getElementById('statStreams');
const statRoyalties = document.getElementById('statRoyalties');

const libPeerLabel = document.getElementById('libPeerLabel');
const libCountLabel = document.getElementById('libCountLabel');
const libraryList = document.getElementById('libraryList');
const txLog = document.getElementById('txLog');

const panelOrg1 = document.getElementById('panelOrg1');
const panelOrg2 = document.getElementById('panelOrg2');
const holdersContainer = document.getElementById('holdersContainer');
const percentTotalBadge = document.getElementById('percentTotalBadge');
const streamTrackSelect = document.getElementById('streamTrackSelect');
const streamsCountInput = document.getElementById('streamsCount');
const streamPreviewBox = document.getElementById('streamPreviewBox');

const transferHoldersContainer = document.getElementById('transferHoldersContainer');
const transferPercentBadge = document.getElementById('transferPercentBadge');

// Inspector DOM
const inspectorEmpty = document.getElementById('inspectorEmpty');
const inspectorBody = document.getElementById('inspectorBody');
const inspTrackId = document.getElementById('inspTrackId');
const inspCover = document.getElementById('inspCover');
const inspCoverTitle = document.getElementById('inspCoverTitle');
const inspCoverSub = document.getElementById('inspCoverSub');
const inspTitle = document.getElementById('inspTitle');
const inspArtist = document.getElementById('inspArtist');
const inspStreams = document.getElementById('inspStreams');
const inspRate = document.getElementById('inspRate');
const inspRoyalties = document.getElementById('inspRoyalties');
const inspSplitBar = document.getElementById('inspSplitBar');
const inspHoldersList = document.getElementById('inspHoldersList');
const inspCreatedBy = document.getElementById('inspCreatedBy');
const inspMetaText = document.getElementById('inspMetaText');
const btnInspStreams = document.getElementById('btnInspStreams');
const btnInspTransfer = document.getElementById('btnInspTransfer');
const btnInspHistory = document.getElementById('btnInspHistory');

function getCoverPalette(trackId) {
  let hash = 0;
  const s = String(trackId || 'X');
  for (let i = 0; i < s.length; i++) hash = (hash * 31 + s.charCodeAt(i)) % 997;
  return COVER_PALETTES[Math.abs(hash) % COVER_PALETTES.length];
}

function getInitials(text) {
  return String(text || 'M')
    .split(/\s+/)
    .slice(0, 2)
    .map((w) => w[0] || '')
    .join('')
    .toUpperCase();
}

function logTx(message, type = 'info') {
  const entry = document.createElement('div');
  entry.className = `log-entry ${type}`;
  const time = new Date().toLocaleTimeString('fr-FR');
  entry.textContent = `[${time}] [${activeOrg.toUpperCase()}] ${message}`;
  txLog.prepend(entry);
}

let toastTimer = null;
function showAlert(message, type = 'success') {
  alertBox.textContent = message;
  alertBox.className = `sp-toast ${type}`;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => alertBox.classList.add('hidden'), 5500);
}

async function apiFetch(path, options = {}) {
  const headers = {
    'Content-Type': 'application/json',
    'x-org': options.org || activeOrg,
    ...(options.headers || {}),
  };

  const res = await fetch(`${API_BASE}${path}`, { ...options, headers });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || `Erreur HTTP ${res.status}`);
  return data;
}

function mountActiveForm() {
  const activePanel = activeOrg === 'org1' ? panelOrg1 : panelOrg2;
  const inactivePanel = activeOrg === 'org1' ? panelOrg2 : panelOrg1;
  activePanel.classList.remove('hidden');
  inactivePanel.classList.add('hidden');
  dedicatedActionMount.appendChild(activePanel);
}

function setView(viewName) {
  activeView = viewName;
  document.querySelectorAll('.sp-tab').forEach((t) => t.classList.toggle('active', t.dataset.view === viewName));
  document.getElementById('viewLedger').classList.toggle('hidden', viewName !== 'ledger');
  document.getElementById('viewAction').classList.toggle('hidden', viewName !== 'action');
  document.getElementById('viewLogs').classList.toggle('hidden', viewName !== 'logs');
  mountActiveForm();
}

function setActiveOrg(org) {
  if (isOrgLocked && org !== activeOrg) return;
  activeOrg = org;
  document.body.classList.toggle('org1-mode', org === 'org1');
  document.body.classList.toggle('org2-mode', org === 'org2');
  btnOrg1.classList.toggle('active', org === 'org1');
  btnOrg2.classList.toggle('active', org === 'org2');

  if (org === 'org1') {
    mainHeading.textContent = 'Espace Artiste & Label';
    activeOrgNotice.innerHTML =
      'Connecté en tant que <strong>Org1MSP</strong> • Canal <code>mychannel</code> • Chaincode <code>music-royalties</code>';
    ledgerReaderTag.textContent = 'Org1MSP • :7051';
    ledgerReaderTag.className = 'msp-chip org1';
    ledgerPillBadge.textContent = 'Lecture via Org1MSP';
    ledgerPillBadge.className = 'msp-chip org1';
    libPeerLabel.textContent = 'Peer localhost:7051';
    avatarBadge.textContent = 'A';
    avatarBadge.className = 'sp-avatar org1';
    avatarBadge.title = 'Org1MSP — Artiste / Label (localhost:7051)';
    tabAction.textContent = 'Enregistrer (Org1)';
    quickActionIcon.textContent = '+';
    quickActionLabel.textContent = 'Action Org1';
    quickActionTitle.textContent = 'Ajouter un titre';
    contractActionHeading.textContent = 'Smart Contract — Enregistrer une œuvre (Org1MSP)';
  } else {
    mainHeading.textContent = 'Espace Plateforme Streaming';
    activeOrgNotice.innerHTML =
      'Connecté en tant que <strong>Org2MSP</strong> • Canal <code>mychannel</code> • Chaincode <code>music-royalties</code>';
    ledgerReaderTag.textContent = 'Org2MSP • :9051';
    ledgerReaderTag.className = 'msp-chip org2';
    ledgerPillBadge.textContent = 'Lecture via Org2MSP';
    ledgerPillBadge.className = 'msp-chip org2';
    libPeerLabel.textContent = 'Peer localhost:9051';
    avatarBadge.textContent = 'P';
    avatarBadge.className = 'sp-avatar org2';
    avatarBadge.title = 'Org2MSP — Plateforme Streaming (localhost:9051)';
    tabAction.textContent = 'Déclarer écoutes (Org2)';
    quickActionIcon.textContent = '▶';
    quickActionLabel.textContent = 'Action Org2';
    quickActionTitle.textContent = 'Déclarer écoutes';
    contractActionHeading.textContent = 'Smart Contract — Déclarer des écoutes & Royalties (Org2MSP)';
  }

  mountActiveForm();
  renderLedgerCards();
  renderInspector();
  logTx(`Identité active : ${org === 'org1' ? 'Org1MSP (Artiste / :7051)' : 'Org2MSP (Plateforme / :9051)'}`, 'info');
  loadTracks();
}

function getFilteredTracks() {
  const q = searchQuery.trim().toLowerCase();
  return tracksCache.filter((t) => {
    if (libFilter === 'earning' && Number(t.totalRoyalties || 0) <= 0) return false;
    if (!q) return true;
    return (
      String(t.trackId || '').toLowerCase().includes(q) ||
      String(t.title || '').toLowerCase().includes(q) ||
      String(t.artistName || '').toLowerCase().includes(q) ||
      String(t.isrc || '').toLowerCase().includes(q)
    );
  });
}

function selectTrack(trackId, focusLedger = false) {
  selectedTrackId = trackId;
  if (focusLedger && activeView !== 'ledger') {
    setView('ledger');
  }
  renderLibrary();
  renderLedgerCards();
  renderInspector();

  if (tracksCache.some((t) => t.trackId === trackId)) {
    streamTrackSelect.value = trackId;
    updateStreamPreview();
  }
}

function renderLedgerCards() {
  const list = getFilteredTracks();
  if (list.length === 0) {
    ledgerTracksList.innerHTML =
      '<div class="lib-empty">Aucune œuvre sur le registre. Cliquez sur <strong>InitLedger</strong> en haut à droite ou sur <strong>Ajouter un titre</strong>.</div>';
    return;
  }

  // Show ONLY the track currently selected in the left Bibliothèque sidebar
  const selectedTrack = list.find((t) => t.trackId === selectedTrackId) || list[0];
  if (selectedTrack.trackId !== selectedTrackId) {
    selectedTrackId = selectedTrack.trackId;
  }
  const toRender = [selectedTrack];

  ledgerTracksList.innerHTML = toRender
    .map((track) => {
      const selected = track.trackId === selectedTrackId ? 'selected' : '';
      const holders = track.rightsHolders || [];
      const barSegments = holders
        .map(
          (h, i) =>
            `<div style="width:${h.sharePercent}%; background:${SPLIT_COLORS[i % SPLIT_COLORS.length]}" title="${h.name} (${h.sharePercent}%)"></div>`
        )
        .join('');

      const rows = holders
        .map(
          (h, i) => `
          <tr>
            <td>
              <span class="ltc-holder-dot" style="background:${SPLIT_COLORS[i % SPLIT_COLORS.length]}"></span>
              <strong>${h.name}</strong><span class="ltc-holder-id">(${h.holderId})</span>
            </td>
            <td>${h.role || '-'}</td>
            <td class="right">${h.sharePercent}%</td>
            <td class="right"><strong>${Number(h.earnedAmount || 0).toFixed(4)} €</strong></td>
          </tr>`
        )
        .join('');

      const orgActionBtn =
        activeOrg === 'org1'
          ? `<button class="ltc-btn ltc-btn-transfer" data-transfer-id="${track.trackId}">Transférer droits</button>`
          : `<button class="ltc-btn ltc-btn-stream" data-stream-id="${track.trackId}">+1 000 écoutes</button>`;

      return `
        <article class="ledger-track-card ${selected}" data-track-id="${track.trackId}">
          <div class="ltc-top">
            <div>
              <div class="ltc-title">${track.title} <span class="ltc-id">#${track.trackId}</span></div>
              <div class="ltc-meta">Artiste : ${track.artistName}${track.isrc ? ` • ISRC : ${track.isrc}` : ''} • Tarif : ${track.royaltyPerStream} €/stream</div>
            </div>
            <div class="ltc-numbers">
              <div class="ltc-num">
                <span>Écoutes</span>
                <strong>${Number(track.totalStreams || 0).toLocaleString('fr-FR')}</strong>
              </div>
              <div class="ltc-num">
                <span>Royalties totales</span>
                <strong class="green">${Number(track.totalRoyalties || 0).toFixed(4)} €</strong>
              </div>
            </div>
          </div>

          <div class="split-bar">${barSegments}</div>

          <table class="ltc-table">
            <thead>
              <tr>
                <th>Ayant droit</th>
                <th>Rôle</th>
                <th class="right">Part</th>
                <th class="right">Gains cumulés</th>
              </tr>
            </thead>
            <tbody>${rows}</tbody>
          </table>

          <div class="ltc-footer">
            <span class="ltc-audit">
              Créé par ${track.createdBy || 'Org1MSP'} • MAJ : ${track.updatedAt ? new Date(track.updatedAt).toLocaleString('fr-FR') : '—'}
            </span>
            <div class="ltc-actions">
              ${orgActionBtn}
              <button class="ltc-btn ltc-btn-history" data-history-id="${track.trackId}">Historique Blockchain</button>
            </div>
          </div>
        </article>`;
    })
    .join('');

  ledgerTracksList.querySelectorAll('.ledger-track-card').forEach((card) => {
    card.addEventListener('click', () => selectTrack(card.dataset.trackId));
  });
  ledgerTracksList.querySelectorAll('[data-history-id]').forEach((btn) => {
    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      openHistoryModal(btn.dataset.historyId);
    });
  });
  ledgerTracksList.querySelectorAll('[data-transfer-id]').forEach((btn) => {
    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      openTransferModal(btn.dataset.transferId);
    });
  });
  ledgerTracksList.querySelectorAll('[data-stream-id]').forEach((btn) => {
    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      submitStreams(btn.dataset.streamId, 1000);
    });
  });
}

function renderStats() {
  const totalStreams = tracksCache.reduce((s, t) => s + Number(t.totalStreams || 0), 0);
  const totalRoyalties = tracksCache.reduce((s, t) => s + Number(t.totalRoyalties || 0), 0);
  statTracks.textContent = tracksCache.length;
  statStreams.textContent = totalStreams.toLocaleString('fr-FR');
  statRoyalties.textContent = `${totalRoyalties.toFixed(2)} €`;
  libCountLabel.textContent = `${tracksCache.length} titre${tracksCache.length > 1 ? 's' : ''}`;
}

function renderLibrary() {
  const list = getFilteredTracks();
  if (list.length === 0) {
    libraryList.innerHTML = '<div class="lib-empty">Aucun titre trouvé sur le registre.</div>';
    return;
  }

  libraryList.innerHTML = list
    .map((t) => {
      const selected = t.trackId === selectedTrackId ? 'selected' : '';
      const bg = getCoverPalette(t.trackId);
      return `
        <div class="lib-item ${selected}" data-track-id="${t.trackId}">
          <div class="lib-thumb" style="background:${bg}">${getInitials(t.title)}</div>
          <div class="lib-item-text">
            <div class="lib-item-title">${t.title}</div>
            <div class="lib-item-sub">${t.artistName} • ${Number(t.totalStreams || 0).toLocaleString('fr-FR')} écoutes • ${Number(t.totalRoyalties || 0).toFixed(2)} €</div>
          </div>
        </div>
      `;
    })
    .join('');

  libraryList.querySelectorAll('.lib-item').forEach((el) => {
    el.addEventListener('click', () => selectTrack(el.dataset.trackId, true));
  });
}

function renderInspector() {
  const track = tracksCache.find((t) => t.trackId === selectedTrackId);
  if (!track) {
    inspectorEmpty.classList.remove('hidden');
    inspectorBody.classList.add('hidden');
    inspTrackId.textContent = '—';
    return;
  }

  inspectorEmpty.classList.add('hidden');
  inspectorBody.classList.remove('hidden');

  inspTrackId.textContent = track.trackId;
  inspCover.style.background = getCoverPalette(track.trackId);
  inspCoverTitle.textContent = track.title;
  inspCoverSub.textContent = track.artistName;
  inspTitle.textContent = track.title;
  inspArtist.textContent = `${track.artistName}${track.isrc ? ` • ${track.isrc}` : ''}`;
  inspStreams.textContent = Number(track.totalStreams || 0).toLocaleString('fr-FR');
  inspRate.textContent = `${track.royaltyPerStream} €`;
  inspRoyalties.textContent = `${Number(track.totalRoyalties || 0).toFixed(4)} €`;

  const holders = track.rightsHolders || [];
  inspSplitBar.innerHTML = holders
    .map(
      (h, i) =>
        `<div style="width:${h.sharePercent}%; background:${SPLIT_COLORS[i % SPLIT_COLORS.length]}" title="${h.name} (${h.sharePercent}%)"></div>`
    )
    .join('');

  inspHoldersList.innerHTML = holders
    .map(
      (h, i) => `
      <div class="insp-holder-item">
        <div class="holder-left">
          <span class="holder-swatch" style="background:${SPLIT_COLORS[i % SPLIT_COLORS.length]}"></span>
          <div>
            <span class="holder-name">${h.name}</span>
            <span class="holder-role">${h.role || 'Ayant droit'} • ${h.holderId}</span>
          </div>
        </div>
        <div class="holder-right">
          <span class="holder-earned">${Number(h.earnedAmount || 0).toFixed(4)} €</span>
          <span class="holder-pct">${h.sharePercent}%</span>
        </div>
      </div>`
    )
    .join('');

  inspCreatedBy.textContent = track.createdBy || 'Org1MSP';
  inspMetaText.textContent = `Dernière MAJ : ${track.updatedAt ? new Date(track.updatedAt).toLocaleString('fr-FR') : '—'}${
    track.lastReportedBy ? ` • Streams déclarés par ${track.lastReportedBy}` : ''
  }`;

  btnInspStreams.classList.toggle('hidden', activeOrg !== 'org2');
  btnInspTransfer.classList.toggle('hidden', activeOrg !== 'org1');
}

function updateStreamSelect() {
  const prev = streamTrackSelect.value || selectedTrackId || '';
  streamTrackSelect.innerHTML =
    '<option value="">-- Choisir un titre --</option>' +
    tracksCache.map((t) => `<option value="${t.trackId}">${t.trackId} — ${t.title} (${t.artistName})</option>`).join('');
  if (tracksCache.some((t) => t.trackId === prev)) streamTrackSelect.value = prev;
  updateStreamPreview();
}

function updateStreamPreview() {
  const track = tracksCache.find((t) => t.trackId === streamTrackSelect.value);
  const count = Number(streamsCountInput.value);
  if (!track || !Number.isFinite(count) || count <= 0) {
    streamPreviewBox.classList.add('hidden');
    return;
  }
  const added = count * Number(track.royaltyPerStream);
  const breakdown = (track.rightsHolders || [])
    .map((h) => `<li>${h.name} (${h.sharePercent}%) : <strong>+${(added * (h.sharePercent / 100)).toFixed(4)} €</strong></li>`)
    .join('');
  streamPreviewBox.innerHTML = `
    <div><strong>Aperçu Smart Contract :</strong> ${count.toLocaleString('fr-FR')} écoutes × ${track.royaltyPerStream} € = <strong>+${added.toFixed(4)} €</strong></div>
    <ul style="margin-left:1.2rem; margin-top:4px;">${breakdown}</ul>
  `;
  streamPreviewBox.classList.remove('hidden');
}

function createHolderRow(container, badgeEl, holder = { holderId: '', name: '', role: 'Artist', sharePercent: '' }) {
  const row = document.createElement('div');
  row.className = 'holder-row';
  row.innerHTML = `
    <input type="text" class="h-id" placeholder="ID" value="${holder.holderId || ''}" required />
    <input type="text" class="h-name" placeholder="Nom" value="${holder.name || ''}" required />
    <input type="text" class="h-role" placeholder="Rôle" value="${holder.role || ''}" />
    <input type="number" class="h-pct" placeholder="%" min="1" max="100" step="0.1" value="${holder.sharePercent || ''}" required />
    <button type="button" class="btn-icon-remove" title="Supprimer">&times;</button>
  `;
  row.querySelector('.btn-icon-remove').addEventListener('click', () => {
    if (container.querySelectorAll('.holder-row').length > 1) {
      row.remove();
      updatePercentBadge(container, badgeEl);
    }
  });
  row.querySelector('.h-pct').addEventListener('input', () => updatePercentBadge(container, badgeEl));
  container.appendChild(row);
  updatePercentBadge(container, badgeEl);
}

function readHoldersFromContainer(container) {
  return Array.from(container.querySelectorAll('.holder-row')).map((row) => ({
    holderId: row.querySelector('.h-id').value.trim(),
    name: row.querySelector('.h-name').value.trim(),
    role: row.querySelector('.h-role').value.trim() || 'RightsHolder',
    sharePercent: Number(row.querySelector('.h-pct').value),
  }));
}

function updatePercentBadge(container, badgeEl) {
  const sum = readHoldersFromContainer(container).reduce(
    (acc, h) => acc + (Number.isFinite(h.sharePercent) ? h.sharePercent : 0),
    0
  );
  const rounded = Math.round(sum * 100) / 100;
  badgeEl.textContent = `Total : ${rounded}%`;
  const isValid = Math.abs(rounded - 100) < 0.001;
  badgeEl.className = `pct-pill ${isValid ? 'valid' : 'invalid'}`;
  return isValid;
}

async function checkHealth() {
  try {
    await apiFetch('/health');
    fabricStatusBadge.textContent = 'Fabric Online';
    fabricStatusBadge.className = 'search-status-pill online';
  } catch {
    fabricStatusBadge.textContent = 'Hors ligne';
    fabricStatusBadge.className = 'search-status-pill offline';
  }
}

async function loadTracks() {
  try {
    const data = await apiFetch('/tracks');
    tracksCache = Array.isArray(data.tracks) ? data.tracks : [];
    if (!selectedTrackId && tracksCache.length > 0) {
      selectedTrackId = tracksCache[0].trackId;
    } else if (selectedTrackId && !tracksCache.some((t) => t.trackId === selectedTrackId)) {
      selectedTrackId = tracksCache[0] ? tracksCache[0].trackId : null;
    }
    renderStats();
    renderLibrary();
    renderLedgerCards();
    renderInspector();
    updateStreamSelect();
    logTx(`GET /api/tracks → ${tracksCache.length} œuvre(s) lue(s) via ${activeOrg.toUpperCase()}`, 'success');
  } catch (err) {
    libraryList.innerHTML = `<div class="lib-empty">Erreur Fabric : ${err.message}</div>`;
    logTx(`GET /api/tracks ÉCHEC : ${err.message}`, 'error');
  }
}

async function openHistoryModal(trackId) {
  const modal = document.getElementById('historyModal');
  const title = document.getElementById('historyModalTitle');
  const body = document.getElementById('historyModalBody');
  title.textContent = `Historique Blockchain — ${trackId} (lu via ${activeOrg.toUpperCase()})`;
  body.innerHTML = '<p class="muted-sm">Chargement de l\'historique immuable...</p>';
  modal.classList.remove('hidden');

  try {
    const data = await apiFetch(`/tracks/${encodeURIComponent(trackId)}/history`);
    const history = data.history || [];
    logTx(`GET /api/tracks/${trackId}/history → ${history.length} version(s)`, 'success');
    if (history.length === 0) {
      body.innerHTML = '<p class="muted-sm">Aucun historique trouvé.</p>';
      return;
    }
    body.innerHTML = history
      .map((item, idx) => {
        const v = item.value || {};
        const holdersSummary = (v.rightsHolders || [])
          .map((h) => `${h.name} (${h.sharePercent}% : ${Number(h.earnedAmount || 0).toFixed(4)} €)`)
          .join(' • ');
        return `
          <div class="history-item">
            <div><strong>Version #${history.length - idx}</strong> — ${new Date(item.timestamp).toLocaleString('fr-FR')}</div>
            <div class="history-txid">TxID: ${item.txId}</div>
            <div style="margin-top:6px;">
              Écoutes : <strong>${Number(v.totalStreams || 0).toLocaleString('fr-FR')}</strong> • Royalties : <strong class="green-text">${Number(v.totalRoyalties || 0).toFixed(4)} €</strong>
            </div>
            <div class="muted-xs" style="margin-top:4px;">${holdersSummary}</div>
          </div>`;
      })
      .join('');
  } catch (err) {
    body.innerHTML = `<p style="color:#f15e6c;">Erreur : ${err.message}</p>`;
    logTx(`GET /api/tracks/${trackId}/history ÉCHEC : ${err.message}`, 'error');
  }
}

function openTransferModal(trackId) {
  const track = tracksCache.find((t) => t.trackId === trackId);
  if (!track) return;
  document.getElementById('transferTrackId').value = trackId;
  document.getElementById('transferModalTitle').textContent = `Transférer les droits — ${track.title} (${trackId})`;
  transferHoldersContainer.innerHTML = '';
  (track.rightsHolders || []).forEach((h) => createHolderRow(transferHoldersContainer, transferPercentBadge, h));
  document.getElementById('transferModal').classList.remove('hidden');
}

async function submitStreams(trackId, streamsCount) {
  try {
    logTx(`RecordStreams(${trackId}, ${streamsCount}) via Org2MSP...`, 'info');
    const data = await apiFetch(`/tracks/${encodeURIComponent(trackId)}/streams`, {
      method: 'POST',
      body: JSON.stringify({ streamsCount }),
    });
    showAlert(
      `${streamsCount.toLocaleString('fr-FR')} écoutes déclarées sur ${trackId} ! Total royalties : ${Number(data.track.totalRoyalties).toFixed(4)} €`,
      'success'
    );
    logTx(`RecordStreams(${trackId}, +${streamsCount}) commité par Org2MSP`, 'success');
    await loadTracks();
  } catch (err) {
    showAlert(`Échec : ${err.message}`, 'error');
    logTx(`RecordStreams ÉCHEC : ${err.message}`, 'error');
  }
}

// Events
btnOrg1.addEventListener('click', () => setActiveOrg('org1'));
btnOrg2.addEventListener('click', () => setActiveOrg('org2'));
document.getElementById('btnRefresh').addEventListener('click', loadTracks);
document.getElementById('btnHome').addEventListener('click', () => setView('ledger'));
document.getElementById('btnQuickCreate').addEventListener('click', () => setView('action'));
quickActionTile.addEventListener('click', () => setView('action'));
document.getElementById('btnClearLogs').addEventListener('click', () => { txLog.innerHTML = ''; });

document.querySelectorAll('.sp-tab').forEach((tab) => {
  tab.addEventListener('click', () => setView(tab.dataset.view));
});

document.querySelectorAll('.chip').forEach((chip) => {
  chip.addEventListener('click', () => {
    libFilter = chip.dataset.libFilter;
    document.querySelectorAll('.chip').forEach((c) => c.classList.toggle('active', c === chip));
    renderLibrary();
    renderLedgerCards();
  });
});

searchInput.addEventListener('input', (e) => {
  searchQuery = e.target.value;
  renderLibrary();
  renderLedgerCards();
});

btnInspHistory.addEventListener('click', () => selectedTrackId && openHistoryModal(selectedTrackId));
btnInspTransfer.addEventListener('click', () => selectedTrackId && openTransferModal(selectedTrackId));
btnInspStreams.addEventListener('click', () => selectedTrackId && submitStreams(selectedTrackId, 1000));

document.querySelectorAll('[data-close]').forEach((btn) => {
  btn.addEventListener('click', () => document.getElementById(btn.dataset.close).classList.add('hidden'));
});

document.getElementById('btnInitLedger').addEventListener('click', async () => {
  try {
    logTx('POST /api/tracks/init (InitLedger)...', 'info');
    await apiFetch('/tracks/init', { method: 'POST', org: 'org1' });
    showAlert('Registre initialisé avec TRACK001 et TRACK002 sur Hyperledger Fabric !', 'success');
    logTx('InitLedger validé (statut 200)', 'success');
    await loadTracks();
  } catch (err) {
    showAlert(`Erreur InitLedger : ${err.message}`, 'error');
    logTx(`InitLedger ÉCHEC : ${err.message}`, 'error');
  }
});

document.getElementById('btnAddHolder').addEventListener('click', () => {
  createHolderRow(holdersContainer, percentTotalBadge, { holderId: '', name: '', role: 'Co-Author', sharePercent: '' });
});
document.getElementById('btnAddTransferHolder').addEventListener('click', () => {
  createHolderRow(transferHoldersContainer, transferPercentBadge, { holderId: '', name: '', role: 'NewHolder', sharePercent: '' });
});

document.getElementById('registerTrackForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  if (!updatePercentBadge(holdersContainer, percentTotalBadge)) {
    showAlert('La somme des pourcentages doit être exactement égale à 100%.', 'error');
    return;
  }
  const payload = {
    trackId: document.getElementById('trackId').value.trim(),
    title: document.getElementById('title').value.trim(),
    isrc: document.getElementById('isrc').value.trim(),
    artistName: document.getElementById('artistName').value.trim(),
    royaltyPerStream: Number(document.getElementById('royaltyPerStream').value),
    rightsHolders: readHoldersFromContainer(holdersContainer),
  };
  try {
    logTx(`RegisterTrack(${payload.trackId}) via Org1MSP...`, 'info');
    await apiFetch('/tracks', { method: 'POST', body: JSON.stringify(payload) });
    showAlert(`Œuvre "${payload.title}" (${payload.trackId}) enregistrée sur Fabric !`, 'success');
    logTx(`RegisterTrack(${payload.trackId}) commité dans un bloc`, 'success');
    e.target.reset();
    document.getElementById('royaltyPerStream').value = '0.004';
    selectedTrackId = payload.trackId;
    setView('ledger');
    await loadTracks();
  } catch (err) {
    showAlert(`Échec : ${err.message}`, 'error');
    logTx(`RegisterTrack ÉCHEC : ${err.message}`, 'error');
  }
});

streamTrackSelect.addEventListener('change', updateStreamPreview);
streamsCountInput.addEventListener('input', updateStreamPreview);

document.getElementById('recordStreamsForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  if (!streamTrackSelect.value) return;
  await submitStreams(streamTrackSelect.value, Number(streamsCountInput.value));
});

document.getElementById('btnTestUnauthorized').addEventListener('click', async () => {
  try {
    logTx('Test contrôle accès : tentative RegisterTrack en tant que Org2MSP...', 'info');
    await apiFetch('/tracks', {
      method: 'POST',
      org: 'org2',
      body: JSON.stringify({
        trackId: 'UNAUTH999',
        title: 'Fake Track',
        isrc: 'XX-000',
        artistName: 'Unauthorized Platform',
        royaltyPerStream: 0.004,
        rightsHolders: [{ holderId: 'PLAT', name: 'Platform', role: 'Platform', sharePercent: 100 }],
      }),
    });
  } catch (err) {
    showAlert(`Contrôle d'accès vérifié — Refusé par Fabric : ${err.message}`, 'success');
    logTx(`Contrôle d'accès OK (refus attendu) : ${err.message}`, 'success');
  }
});

document.getElementById('transferRightsForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  if (!updatePercentBadge(transferHoldersContainer, transferPercentBadge)) {
    showAlert('La somme des pourcentages doit être exactement égale à 100%.', 'error');
    return;
  }
  const trackId = document.getElementById('transferTrackId').value;
  try {
    logTx(`TransferRights(${trackId}) via Org1MSP...`, 'info');
    await apiFetch(`/tracks/${encodeURIComponent(trackId)}/rights`, {
      method: 'PUT',
      body: JSON.stringify({ rightsHolders: readHoldersFromContainer(transferHoldersContainer) }),
    });
    document.getElementById('transferModal').classList.add('hidden');
    showAlert(`Droits mis à jour sur ${trackId} !`, 'success');
    logTx(`TransferRights(${trackId}) commité par Org1MSP`, 'success');
    await loadTracks();
  } catch (err) {
    showAlert(`Échec : ${err.message}`, 'error');
    logTx(`TransferRights ÉCHEC : ${err.message}`, 'error');
  }
});

if (isOrgLocked) {
  if (activeOrg === 'org1') btnOrg2.classList.add('hidden');
  if (activeOrg === 'org2') btnOrg1.classList.add('hidden');
}

createHolderRow(holdersContainer, percentTotalBadge, {
  holderId: 'ARTIST01',
  name: 'Salma R.',
  role: 'Artiste',
  sharePercent: 70,
});
createHolderRow(holdersContainer, percentTotalBadge, {
  holderId: 'PROD01',
  name: 'Studio Atlas',
  role: 'Producteur',
  sharePercent: 30,
});

checkHealth();
setActiveOrg(activeOrg);
