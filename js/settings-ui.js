/**
 * Settings UI — sliders, presets, saved projects, privacy, proxy.
 */

import { systemPresets } from './system-prompt.js';
import { clearChat } from './chat.js';

let _settingsStore = null;

export function initSettingsUI(settingsStore) {
  _settingsStore = settingsStore;
}

export function toggleSettings() {
  const panel    = document.getElementById('settingsPanel');
  const backdrop = document.getElementById('modalBackdrop');
  if (panel.classList.contains('open')) {
    panel.classList.remove('open');
    backdrop.classList.remove('open');
  } else {
    const providerId = _settingsStore.get('activeProviderId');
    const providerConfig = _settingsStore.getProvider(providerId);
    document.getElementById('settingsServerUrl').value = providerConfig?.baseUrl || '';
    panel.classList.add('open');
    backdrop.classList.add('open');
  }
}

export function closeAllPanels() {
  document.getElementById('settingsPanel').classList.remove('open');
  document.getElementById('modalBackdrop').classList.remove('open');
}

export function updateMaxHistory() {
  const slider = document.getElementById('maxHistorySlider');
  _settingsStore.set('maxHistory', parseInt(slider.value));
  document.getElementById('maxHistoryValue').textContent = slider.value;
}

export function updateTemperature() {
  const slider = document.getElementById('temperatureSlider');
  _settingsStore.set('temperature', parseFloat(slider.value));
  document.getElementById('temperatureValue').textContent = slider.value;
}

export function updateMaxTokens() {
  const slider = document.getElementById('maxTokensSlider');
  _settingsStore.set('maxTokens', parseInt(slider.value));
  document.getElementById('maxTokensValue').textContent = slider.value;
}

export function updateTopP() {
  const slider = document.getElementById('topPSlider');
  _settingsStore.set('topP', parseFloat(slider.value));
  document.getElementById('topPValue').textContent = slider.value;
}

export function setSystemPreset(preset) {
  const textarea = document.getElementById('systemPromptInput');
  if (systemPresets[preset]) {
    textarea.value = systemPresets[preset];
    _settingsStore.set('systemPrompt', systemPresets[preset]);
    _settingsStore.set('activePreset', preset);
  }
}

// ── Saved Prompts / Projects ─────────────────────────────────────────────

let savedProjects = {};

export function loadProjectsFromStorage() {
  try {
    const stored = localStorage.getItem('llm-chat-projects');
    savedProjects = stored ? JSON.parse(stored) : {};
  } catch (_) {
    savedProjects = {};
  }
  renderProjectList();
}

function saveProjectsToStorage() {
  localStorage.setItem('llm-chat-projects', JSON.stringify(savedProjects));
}

function renderProjectList() {
  const list  = document.getElementById('projectList');
  const names = Object.keys(savedProjects);
  // Clear container safely
  while (list.firstChild) list.removeChild(list.firstChild);
  if (names.length === 0) {
    const empty = document.createElement('div');
    empty.style.cssText = 'color:#555;font-size:12px;font-style:italic;padding:4px 0;';
    empty.textContent = 'No saved prompts yet.';
    list.appendChild(empty);
    return;
  }
  names.forEach(name => {
    const item = document.createElement('div');
    item.className = 'project-item';

    const nameEl = document.createElement('span');
    nameEl.className = 'project-name';
    nameEl.textContent = name;
    nameEl.title = savedProjects[name];

    const actions = document.createElement('div');
    actions.className = 'project-actions';

    const loadBtn = document.createElement('button');
    loadBtn.className = 'btn-small';
    loadBtn.textContent = 'Load';
    loadBtn.onclick = () => {
      _settingsStore.set('systemPrompt', savedProjects[name]);
      document.getElementById('systemPromptInput').value = savedProjects[name];
    };

    const delBtn = document.createElement('button');
    delBtn.className = 'btn-small btn-danger';
    delBtn.textContent = '\u00d7';
    delBtn.onclick = () => {
      delete savedProjects[name];
      saveProjectsToStorage();
      renderProjectList();
    };

    actions.appendChild(loadBtn);
    actions.appendChild(delBtn);
    item.appendChild(nameEl);
    item.appendChild(actions);
    list.appendChild(item);
  });
}

export function saveProject() {
  const nameInput = document.getElementById('projectNameInput');
  const name = nameInput.value.trim();
  if (!name) { nameInput.focus(); return; }
  savedProjects[name] = _settingsStore.get('systemPrompt');
  saveProjectsToStorage();
  renderProjectList();
  nameInput.value = '';
}

export function handleClearChat() {
  clearChat(_settingsStore);
}

// ── Sync persisted settings to UI controls ───────────────────────────────

export function syncSettingsToUI() {
  const s = _settingsStore;

  const maxTokensSlider = document.getElementById('maxTokensSlider');
  if (maxTokensSlider) {
    maxTokensSlider.value = s.get('maxTokens');
    document.getElementById('maxTokensValue').textContent = s.get('maxTokens');
  }

  const tempSlider = document.getElementById('temperatureSlider');
  if (tempSlider) {
    tempSlider.value = s.get('temperature');
    document.getElementById('temperatureValue').textContent = s.get('temperature');
  }

  const topPSlider = document.getElementById('topPSlider');
  if (topPSlider) {
    topPSlider.value = s.get('topP');
    document.getElementById('topPValue').textContent = s.get('topP');
  }

  const maxHistSlider = document.getElementById('maxHistorySlider');
  if (maxHistSlider) {
    maxHistSlider.value = s.get('maxHistory');
    document.getElementById('maxHistoryValue').textContent = s.get('maxHistory');
  }

  const textarea = document.getElementById('systemPromptInput');
  if (textarea) textarea.value = s.get('systemPrompt');

  const privacyToggle = document.getElementById('privacyModeToggle');
  if (privacyToggle) privacyToggle.checked = s.get('privacyMode');

  const proxyToggle = document.getElementById('proxyModeToggle');
  if (proxyToggle) {
    proxyToggle.checked = s.get('useProxy');
    document.getElementById('proxyUrlRow').style.display = s.get('useProxy') ? '' : 'none';
  }

  const proxyInput = document.getElementById('proxyUrlInput');
  if (proxyInput) proxyInput.value = s.get('proxyUrl');

  const lockIcon = document.getElementById('privacyLockIcon');
  if (lockIcon) lockIcon.style.display = s.get('privacyMode') ? '' : 'none';
}
