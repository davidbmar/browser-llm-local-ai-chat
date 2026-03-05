/**
 * app.js — Bootstrap entry point.
 * Registers providers, initializes settings, wires DOM event listeners.
 */

import { ProviderRegistry } from '../lib/inference/provider-registry.js';
import { SettingsStore } from '../lib/inference/settings-store.js';
import { OllamaProvider } from '../lib/inference/providers/ollama.js';
import { OpenAIProvider } from '../lib/inference/providers/openai.js';
import { AnthropicProvider } from '../lib/inference/providers/anthropic.js';
import { InBrowserProvider } from '../lib/inference/providers/in-browser.js';

import { DEFAULT_SYSTEM_PROMPT } from './system-prompt.js';
import { loadModelPerformance } from './model-performance.js';
import { initGenerate, generate, updateEstimatedTimeDisplay } from './generate.js';
import { setSelectedModelId, conversationHistory, updateContextCount, updateMemoryStats } from './chat.js';
import { initConnectionUI, connectToServer, cancelConnection, hideCORSBanner, handleOllamaStatusUpdate, updateModelActions, pullModel, deleteModel, loadInBrowserModel } from './connection-ui.js';
import {
  initSettingsUI, toggleSettings, closeAllPanels,
  updateMaxHistory, updateTemperature, updateMaxTokens, updateTopP,
  setSystemPreset, loadProjectsFromStorage, saveProject,
  handleClearChat, syncSettingsToUI
} from './settings-ui.js';
import {
  handleFileSelect, getAttachedFiles, getActiveStudyContext, fileChipLabel
} from './file-ui.js';
import { downloadChat } from './export.js';
import {
  registerBuiltinTools, restoreToolCallingState,
  toggleToolCalling, toggleToolEnabled, toggleToolApproval,
  removeManifestTool, promptAddToolFromURL, promptPasteToolJSON,
  updateMaxToolRounds
} from './tool-calling.js';

// ── Register service worker (PWA) ────────────────────────────────────────

if ('serviceWorker' in navigator && !window.electronAPI) {
  navigator.serviceWorker.register('./sw.js').catch((err) => {
    console.warn('Service worker registration failed:', err);
  });
}

// ── Configure marked.js ──────────────────────────────────────────────────

marked.use({ breaks: true, gfm: true });

// ── Register providers ───────────────────────────────────────────────────

ProviderRegistry.register(OllamaProvider);
ProviderRegistry.register(OpenAIProvider);
ProviderRegistry.register(AnthropicProvider);
ProviderRegistry.register(InBrowserProvider);

// ── Initialize settings store ────────────────────────────────────────────

const settingsStore = new SettingsStore({
  systemPrompt: DEFAULT_SYSTEM_PROMPT
});

// ── Initialize modules ───────────────────────────────────────────────────

initConnectionUI(settingsStore);
initSettingsUI(settingsStore);
initGenerate(settingsStore, getAttachedFiles, getActiveStudyContext, fileChipLabel);
loadModelPerformance();

// ── Register built-in tools ──────────────────────────────────────────────

registerBuiltinTools();

// ── DOM Ready ────────────────────────────────────────────────────────────

document.addEventListener('DOMContentLoaded', () => {
  // Sync persisted settings to UI controls
  syncSettingsToUI();

  // Populate backend dropdown
  const backendSelect = document.getElementById('backendSelect');
  const serverUrlInput = document.getElementById('serverUrlInput');
  const apiKeyInput = document.getElementById('apiKeyInput');

  ProviderRegistry.all().forEach(provider => {
    const opt = document.createElement('option');
    opt.value = provider.id;
    opt.textContent = provider.name;
    backendSelect.appendChild(opt);
  });

  // Restore active provider
  const activeProvider = settingsStore.get('activeProviderId');
  backendSelect.value = activeProvider;
  updateBackendUI(activeProvider);

  // Backend dropdown change
  backendSelect.addEventListener('change', () => {
    const providerId = backendSelect.value;
    const provider = ProviderRegistry.get(providerId);

    // Cancel any in-flight connection from the previous provider
    cancelConnection();

    // Cloud consent check
    if (provider.isCloud && !settingsStore.get('cloudConsentGiven')) {
      showConsentModal(provider, () => {
        settingsStore.set('activeProviderId', providerId);
        updateBackendUI(providerId);
      }, () => {
        backendSelect.value = settingsStore.get('activeProviderId');
      });
      return;
    }

    // Privacy mode check
    if (settingsStore.get('privacyMode') && provider.isCloud) {
      alert('Cloud providers are disabled in Privacy Mode.');
      backendSelect.value = settingsStore.get('activeProviderId');
      return;
    }

    settingsStore.set('activeProviderId', providerId);
    updateBackendUI(providerId);
  });

  function updateBackendUI(providerId) {
    const provider = ProviderRegistry.get(providerId);
    const providerConfig = settingsStore.getProvider(providerId);

    serverUrlInput.value = settingsStore.getEffectiveBaseUrl(providerId) || provider.defaultUrl;
    serverUrlInput.style.display = provider.defaultUrl === '' ? 'none' : '';
    apiKeyInput.style.display = provider.requiresAuth ? '' : 'none';
    apiKeyInput.value = providerConfig?.apiKey || '';
    updateModelActions();
  }

  // Server URL input sync
  serverUrlInput.addEventListener('input', function () {
    const providerId = settingsStore.get('activeProviderId');
    settingsStore.setProvider(providerId, { baseUrl: this.value.trim().replace(/\/$/, '') });
    document.getElementById('settingsServerUrl').value = this.value.trim();
  });

  // API key input sync
  apiKeyInput.addEventListener('input', function () {
    const providerId = settingsStore.get('activeProviderId');
    settingsStore.setProvider(providerId, { apiKey: this.value.trim() });
  });

  // Connect button
  document.getElementById('connectBtn').addEventListener('click', connectToServer);

  // Settings server URL sync
  document.getElementById('settingsServerUrl').addEventListener('input', function () {
    const val = this.value.trim().replace(/\/$/, '');
    const providerId = settingsStore.get('activeProviderId');
    settingsStore.setProvider(providerId, { baseUrl: val });
    serverUrlInput.value = this.value.trim();
  });

  // Connect from settings
  document.getElementById('connectFromSettingsBtn').addEventListener('click', () => {
    const val = document.getElementById('settingsServerUrl').value.trim();
    serverUrlInput.value = val;
    const providerId = settingsStore.get('activeProviderId');
    settingsStore.setProvider(providerId, { baseUrl: val.replace(/\/$/, '') });
    connectToServer();
  });

  // Model select change
  document.getElementById('modelSelect').addEventListener('change', function () {
    setSelectedModelId(this.value);
    const providerId = settingsStore.get('activeProviderId');
    settingsStore.setProvider(providerId, { lastSelectedModel: this.value });
    updateEstimatedTimeDisplay();

    // Load model if using in-browser provider
    const provider = ProviderRegistry.get(providerId);
    if (provider.loadModel) {
      loadInBrowserModel(provider, this.value);
    }
  });

  // Model management buttons (Ollama only)
  document.getElementById('refreshModelsBtn').addEventListener('click', connectToServer);
  document.getElementById('pullModelBtn').addEventListener('click', pullModel);
  document.getElementById('deleteModelBtn').addEventListener('click', deleteModel);

  // System prompt textarea
  const textarea = document.getElementById('systemPromptInput');
  if (textarea) {
    textarea.addEventListener('input', () => {
      settingsStore.set('systemPrompt', textarea.value);
    });
  }

  // Preset buttons
  document.getElementById('presetButtons').addEventListener('click', (e) => {
    const btn = e.target.closest('[data-preset]');
    if (btn) setSystemPreset(btn.dataset.preset);
  });

  // Slider event listeners
  document.getElementById('maxTokensSlider').addEventListener('input', updateMaxTokens);
  document.getElementById('temperatureSlider').addEventListener('input', updateTemperature);
  document.getElementById('topPSlider').addEventListener('input', updateTopP);
  document.getElementById('maxHistorySlider').addEventListener('input', updateMaxHistory);

  // Settings panel open/close
  document.getElementById('settingsToggleBtn').addEventListener('click', toggleSettings);
  document.getElementById('settingsCloseBtn').addEventListener('click', closeAllPanels);
  document.getElementById('modalBackdrop').addEventListener('click', closeAllPanels);

  // Download chat
  document.getElementById('downloadChatBtn').addEventListener('click', () => {
    downloadChat(conversationHistory, null);
  });

  // Clear chat
  document.getElementById('clearBtn').addEventListener('click', handleClearChat);
  document.getElementById('clearChatBtn').addEventListener('click', handleClearChat);

  // Send / generate
  document.getElementById('sendBtn').addEventListener('click', generate);
  document.getElementById('prompt').addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      generate();
    }
  });

  // File attachment
  document.getElementById('attachBtn').addEventListener('click', () => {
    document.getElementById('fileInput').click();
  });
  document.getElementById('fileInput').addEventListener('change', handleFileSelect);

  // Saved projects
  document.getElementById('saveProjectBtn').addEventListener('click', saveProject);
  document.getElementById('projectNameInput').addEventListener('keydown', (e) => {
    if (e.key === 'Enter') { e.preventDefault(); saveProject(); }
  });
  loadProjectsFromStorage();

  // Tool calling settings
  const toolCallingToggle = document.getElementById('toolCallingToggle');
  if (toolCallingToggle) {
    toolCallingToggle.addEventListener('change', function () {
      toggleToolCalling(this.checked);
    });
  }
  const maxToolRoundsSlider = document.getElementById('maxToolRoundsSlider');
  if (maxToolRoundsSlider) {
    maxToolRoundsSlider.addEventListener('input', updateMaxToolRounds);
  }

  // Tool list delegated events
  const toolListContainer = document.getElementById('toolListContainer');
  if (toolListContainer) {
    toolListContainer.addEventListener('click', (e) => {
      const target = e.target;
      const action = target.dataset.action;
      const toolName = target.dataset.toolName;
      if (action === 'toggle-approval' && toolName) toggleToolApproval(toolName);
      if (action === 'remove-tool' && toolName) removeManifestTool(toolName);
    });
    toolListContainer.addEventListener('change', (e) => {
      if (e.target.dataset.action === 'toggle-enabled') {
        toggleToolEnabled(e.target.dataset.toolName, e.target.checked);
      }
    });
  }

  // Tool add buttons (add HTML to settings if not present)
  const addToolBtn = document.querySelector('[data-action="add-tool-url"]');
  if (addToolBtn) addToolBtn.addEventListener('click', promptAddToolFromURL);
  const pasteToolBtn = document.querySelector('[data-action="paste-tool-json"]');
  if (pasteToolBtn) pasteToolBtn.addEventListener('click', promptPasteToolJSON);

  // Privacy mode toggle
  const privacyToggle = document.getElementById('privacyModeToggle');
  if (privacyToggle) {
    privacyToggle.addEventListener('change', function () {
      settingsStore.set('privacyMode', this.checked);
      const lockIcon = document.getElementById('privacyLockIcon');
      if (lockIcon) lockIcon.style.display = this.checked ? '' : 'none';

      // If turning on privacy mode and current provider is cloud, switch to first local
      if (this.checked) {
        const currentProvider = ProviderRegistry.get(settingsStore.get('activeProviderId'));
        if (currentProvider.isCloud) {
          const localProviders = ProviderRegistry.local();
          if (localProviders.length > 0) {
            settingsStore.set('activeProviderId', localProviders[0].id);
            backendSelect.value = localProviders[0].id;
            updateBackendUI(localProviders[0].id);
          }
        }

        // Filter backend dropdown to local only
        Array.from(backendSelect.options).forEach(opt => {
          const p = ProviderRegistry.get(opt.value);
          opt.disabled = p?.isCloud || false;
        });
      } else {
        Array.from(backendSelect.options).forEach(opt => { opt.disabled = false; });
      }
    });
  }

  // Proxy mode toggle
  const proxyToggle = document.getElementById('proxyModeToggle');
  if (proxyToggle) {
    proxyToggle.addEventListener('change', function () {
      settingsStore.set('useProxy', this.checked);
      document.getElementById('proxyUrlRow').style.display = this.checked ? '' : 'none';
    });
  }

  const proxyUrlInput = document.getElementById('proxyUrlInput');
  if (proxyUrlInput) {
    proxyUrlInput.addEventListener('input', function () {
      settingsStore.set('proxyUrl', this.value.trim().replace(/\/$/, ''));
    });
  }

  // CORS banner close
  document.getElementById('corsBannerCloseBtn').addEventListener('click', hideCORSBanner);

  // Electron: listen for Ollama status + menu events
  if (window.electronAPI) {
    window.electronAPI.onOllamaStatusUpdate((status) => {
      handleOllamaStatusUpdate(status);
      if (status === 'ready') connectToServer();
    });
    window.electronAPI.onMenuExportChat(() => {
      downloadChat(conversationHistory, null);
    });
  }

  // Restore tool calling state
  restoreToolCallingState();

  // Initialize context/memory stats
  updateContextCount();
  updateMemoryStats(settingsStore.get('systemPrompt'));

  // Auto-reconnect for in-browser provider on page load (PWA recovery).
  // After a crash/reload, the in-browser provider doesn't need a server,
  // so we can reconnect automatically instead of requiring a manual click.
  const initialProvider = settingsStore.get('activeProviderId');
  if (initialProvider === 'in-browser') {
    connectToServer();
  }
});

// ── Cloud Consent Modal ──────────────────────────────────────────────────

function showConsentModal(provider, onAccept, onCancel) {
  const modal = document.getElementById('consentModal');
  const backdrop = document.getElementById('consentBackdrop');
  const message = document.getElementById('consentMessage');
  const checkbox = document.getElementById('consentCheckbox');
  const continueBtn = document.getElementById('consentContinue');
  const cancelBtn = document.getElementById('consentCancel');

  message.textContent = `Your data will be sent to ${provider.name}'s servers. `
    + 'Do not send sensitive information unless you have appropriate agreements in place.';

  checkbox.checked = false;
  continueBtn.disabled = true;

  modal.style.display = '';
  backdrop.style.display = '';

  const cleanup = () => {
    modal.style.display = 'none';
    backdrop.style.display = 'none';
    checkbox.onchange = null;
    continueBtn.onclick = null;
    cancelBtn.onclick = null;
  };

  checkbox.onchange = () => { continueBtn.disabled = !checkbox.checked; };

  continueBtn.onclick = () => {
    settingsStore.grantCloudConsent();
    cleanup();
    onAccept();
  };

  cancelBtn.onclick = () => {
    cleanup();
    onCancel();
  };
}
