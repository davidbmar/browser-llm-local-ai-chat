/**
 * Connection UI — connect to server, status dots, CORS banner.
 * Refactored to use InferenceClient.listModels() with timeout + cancellation.
 */

import { InferenceClient } from '../lib/inference/inference-client.js';
import { ProviderRegistry } from '../lib/inference/provider-registry.js';
import { setSelectedModelId } from './chat.js';
import { updateEstimatedTimeDisplay } from './generate.js';

let _settingsStore = null;

// ---------------------------------------------------------------------------
// Connection state — used to cancel in-flight connections on provider switch
// ---------------------------------------------------------------------------

/** @type {InferenceClient|null} */
let _activeClient = null;

/** @type {boolean} */
let _connecting = false;

/** @type {AbortController|null} */
let _connectionAbort = null;

/** Monotonically increasing ID to detect stale results. */
let _connectionEpoch = 0;

export function initConnectionUI(settingsStore) {
  _settingsStore = settingsStore;
}

/**
 * Cancel any in-flight connection attempt.
 * Safe to call multiple times or when nothing is connecting.
 */
export function cancelConnection() {
  _connectionEpoch++;
  if (_activeClient) {
    _activeClient.cancelListModels();
    _activeClient = null;
  }
  if (_connectionAbort) {
    _connectionAbort.abort();
    _connectionAbort = null;
  }
  // Reset in-browser provider state when cancelling
  const currentProviderId = _settingsStore?.get('activeProviderId');
  if (currentProviderId === 'in-browser') {
    const provider = ProviderRegistry.get('in-browser');
    if (provider?.reset) provider.reset();
  }
  _connecting = false;
}

export async function connectToServer() {
  const statusDot   = document.getElementById('statusDot');
  const statusText  = document.getElementById('statusText');
  const connectBtn  = document.getElementById('connectBtn');
  const modelSelect = document.getElementById('modelSelect');

  // Cancel any previous in-flight connection
  cancelConnection();

  const epoch = ++_connectionEpoch;
  _connecting = true;
  _connectionAbort = new AbortController();

  connectBtn.disabled = true;
  connectBtn.textContent = 'Connecting\u2026';
  statusDot.className = 'status-dot connecting';
  statusText.textContent = 'Connecting\u2026';

  try {
    const providerId = _settingsStore.get('activeProviderId');
    const provider   = ProviderRegistry.get(providerId);
    const baseUrl    = _settingsStore.getEffectiveBaseUrl(providerId);
    const apiKey     = _settingsStore.getProvider(providerId)?.apiKey;
    const client     = new InferenceClient(provider, baseUrl, apiKey);
    _activeClient = client;

    const models = await client.listModels({ signal: _connectionAbort?.signal });

    // Guard: if provider changed while we were awaiting, discard stale results
    if (epoch !== _connectionEpoch) return;

    if (models.length === 0) {
      throw new Error('No models found. Pull a model first.');
    }

    // Populate model dropdown
    modelSelect.innerHTML = '';
    models.forEach(m => {
      const opt = document.createElement('option');
      opt.value = m.id;
      let label = m.name;
      if (m.meta) {
        const parts = [];
        if (m.meta.parameterSize) parts.push(m.meta.parameterSize);
        if (m.meta.sizeBytes) parts.push(`(${(m.meta.sizeBytes / 1e9).toFixed(1)} GB)`);
        if (parts.length) label += ' \u00b7 ' + parts.join(' ');
      }
      opt.textContent = label;
      modelSelect.appendChild(opt);
    });
    modelSelect.disabled = false;

    // Restore last selected model or use first
    const lastModel = _settingsStore.getProvider(providerId)?.lastSelectedModel;
    if (lastModel && models.some(m => m.id === lastModel)) {
      modelSelect.value = lastModel;
      setSelectedModelId(lastModel);
    } else {
      setSelectedModelId(models[0].id);
      modelSelect.value = models[0].id;
    }

    // Show engine type for in-browser provider
    let statusLabel = `${models.length} model${models.length !== 1 ? 's' : ''}`;
    if (provider.getEngineLabel) {
      const engineLabel = await provider.getEngineLabel();
      if (epoch !== _connectionEpoch) return; // stale check after second await
      statusLabel = `In-Browser (${engineLabel})`;
    }
    statusDot.className = 'status-dot connected';
    statusText.textContent = statusLabel;

    document.getElementById('prompt').disabled    = false;
    document.getElementById('sendBtn').disabled   = false;
    document.getElementById('clearBtn').disabled  = false;
    document.getElementById('attachBtn').disabled = false;

    hideCORSBanner();
    updateModelActions();
    updateEstimatedTimeDisplay();

    // In-browser: load the selected model (downloads if needed)
    // This is separate from the connection — model listing succeeded,
    // so keep the UI connected even if model loading fails.
    if (provider.loadModel) {
      await _loadModelWithProgress(provider, modelSelect.value);
    }

  } catch (err) {
    // Suppress error UI for intentional cancellations
    if (err.name === 'AbortError' || err.message === 'Connection cancelled') {
      return;
    }

    // Only show error if this is still the active connection attempt
    if (epoch !== _connectionEpoch) return;

    console.error('Connection error:', err);
    statusDot.className = 'status-dot error';
    statusText.textContent = 'Error';
    modelSelect.innerHTML = '<option value="">Connection failed</option>';
    modelSelect.disabled = true;
    setSelectedModelId('');

    const providerId = _settingsStore.get('activeProviderId');
    const provider   = ProviderRegistry.get(providerId);
    showCORSBanner(err.message, provider);
  } finally {
    // Always reset button state (unless a newer connection is in flight)
    if (epoch === _connectionEpoch) {
      connectBtn.disabled = false;
      connectBtn.textContent = 'Connect';
      _connecting = false;
      _activeClient = null;
      _connectionAbort = null;
    }
  }
}

/**
 * Load an in-browser model with progress UI.
 * Does NOT throw — connection stays alive even if load fails.
 */
async function _loadModelWithProgress(provider, modelId) {
  const progressBar = document.getElementById('modelProgressBar');
  const progressText = document.getElementById('modelProgressText');
  const progressFill = document.getElementById('modelProgressFill');

  progressBar.style.display = 'flex';
  progressText.textContent = 'Loading model…';
  progressFill.style.width = '0%';

  provider.setProgressCallback((pct) => {
    progressFill.style.width = pct + '%';
    progressText.textContent = `Loading model… ${pct}%`;
  });

  try {
    await provider.loadModel(modelId);
    progressText.textContent = 'Model ready';
    progressFill.style.width = '100%';
    setTimeout(() => { progressBar.style.display = 'none'; }, 2000);
  } catch (loadErr) {
    console.error('Model load error:', loadErr);
    progressText.textContent = `Load failed: ${loadErr.message}`;
    progressFill.style.width = '0%';
    showCORSBanner(
      `Model download failed: ${loadErr.message}. Check your internet connection and try again.`,
      provider
    );
    // Don't throw — keep the connection/model list alive so user can retry
  }
}

export function showCORSBanner(errMsg, provider) {
  const msg = document.getElementById('corsBannerMsg');
  const helpText = provider?.helpText;
  const lowerMsg = (errMsg || '').toLowerCase();

  // Detect timeout errors and show targeted help
  if (lowerMsg.includes('timed out') || lowerMsg.includes('timeout')) {
    msg.innerHTML =
      `<strong>Connection timed out</strong><br><br>`
      + `Checklist:<br>`
      + `<ul style="margin:0.5em 0;padding-left:1.2em">`
      + `<li>Is the server running? (<code>ollama serve</code>)</li>`
      + `<li>Is CORS enabled? (<code>OLLAMA_ORIGINS="*"</code>)</li>`
      + `<li>Are both devices on the same network?</li>`
      + `<li>Check the server URL in settings</li>`
      + `</ul>`;
  } else if (helpText) {
    msg.innerHTML = `<strong>Connection failed:</strong> ${errMsg || 'Unknown error'}<br><br>${helpText}`;
  } else if (errMsg && !lowerMsg.includes('failed to fetch') && !lowerMsg.includes('networkerror')) {
    msg.innerHTML = `<strong>Connection failed:</strong> ${errMsg}`;
  } else {
    msg.innerHTML = `<strong>Connection failed.</strong> Check that the server is running and accessible.`;
  }
  document.getElementById('corsBanner').style.display = 'flex';
}

export function hideCORSBanner() {
  document.getElementById('corsBanner').style.display = 'none';
}

// ── Model Management (Ollama only) ───────────────────────────────────────

/**
 * Show/hide model management actions based on active provider.
 */
export function updateModelActions() {
  const actions = document.getElementById('modelActions');
  if (!actions) return;
  const providerId = _settingsStore.get('activeProviderId');
  actions.style.display = providerId === 'ollama' ? 'flex' : 'none';
}

/**
 * Pull (download) a model from the Ollama registry.
 * Streams progress via the Ollama /api/pull endpoint.
 */
export async function pullModel() {
  const name = prompt('Enter model name to download (e.g. qwen3.5:4b):');
  if (!name || !name.trim()) return;

  const providerId = _settingsStore.get('activeProviderId');
  const baseUrl = _settingsStore.getEffectiveBaseUrl(providerId);

  const progressBar = document.getElementById('modelProgressBar');
  const progressText = document.getElementById('modelProgressText');
  const progressFill = document.getElementById('modelProgressFill');
  const pullBtn = document.getElementById('pullModelBtn');

  progressBar.style.display = 'flex';
  progressText.textContent = `Pulling ${name.trim()}\u2026`;
  progressFill.style.width = '0%';
  pullBtn.disabled = true;

  try {
    const res = await fetch(`${baseUrl}/api/pull`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: name.trim() })
    });

    if (!res.ok) {
      const errText = await res.text().catch(() => '');
      throw new Error(errText || `HTTP ${res.status}`);
    }

    const reader = res.body.getReader();
    const decoder = new TextDecoder();
    let buffer = '';

    while (true) {
      const { done, value } = await reader.read();
      if (done) break;

      buffer += decoder.decode(value, { stream: true });
      const lines = buffer.split('\n');
      buffer = lines.pop() ?? '';

      for (const line of lines) {
        if (!line.trim()) continue;
        try {
          const json = JSON.parse(line);
          if (json.total && json.completed) {
            const pct = Math.round((json.completed / json.total) * 100);
            progressFill.style.width = pct + '%';
            const mb = (json.completed / 1e6).toFixed(0);
            const totalMb = (json.total / 1e6).toFixed(0);
            progressText.textContent = `Pulling ${name.trim()}: ${mb}/${totalMb} MB (${pct}%)`;
          } else if (json.status) {
            progressText.textContent = json.status;
          }
          if (json.error) throw new Error(json.error);
        } catch (e) {
          if (e.message && !e.message.includes('JSON')) throw e;
        }
      }
    }

    progressText.textContent = `${name.trim()} downloaded successfully`;
    progressFill.style.width = '100%';
    setTimeout(() => { progressBar.style.display = 'none'; }, 3000);

    // Refresh model list
    await connectToServer();

  } catch (err) {
    progressText.textContent = `Pull failed: ${err.message}`;
    progressFill.style.width = '0%';
    setTimeout(() => { progressBar.style.display = 'none'; }, 5000);
  }

  pullBtn.disabled = false;
}

/**
 * Delete the currently selected model from Ollama.
 */
export async function deleteModel() {
  const modelSelect = document.getElementById('modelSelect');
  const modelId = modelSelect.value;
  if (!modelId) return;

  if (!confirm(`Delete model "${modelId}"?\n\nThis will remove it from disk. You can re-download it later.`)) {
    return;
  }

  const providerId = _settingsStore.get('activeProviderId');
  const baseUrl = _settingsStore.getEffectiveBaseUrl(providerId);

  const progressBar = document.getElementById('modelProgressBar');
  const progressText = document.getElementById('modelProgressText');
  const deleteBtn = document.getElementById('deleteModelBtn');

  progressBar.style.display = 'flex';
  progressText.textContent = `Deleting ${modelId}\u2026`;
  document.getElementById('modelProgressFill').style.width = '100%';
  deleteBtn.disabled = true;

  try {
    const res = await fetch(`${baseUrl}/api/delete`, {
      method: 'DELETE',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: modelId })
    });

    if (!res.ok) {
      const errText = await res.text().catch(() => '');
      throw new Error(errText || `HTTP ${res.status}`);
    }

    progressText.textContent = `${modelId} deleted`;
    setTimeout(() => { progressBar.style.display = 'none'; }, 2000);

    // Refresh model list
    await connectToServer();

  } catch (err) {
    progressText.textContent = `Delete failed: ${err.message}`;
    setTimeout(() => { progressBar.style.display = 'none'; }, 5000);
  }

  deleteBtn.disabled = false;
}

/**
 * Load an in-browser model with progress UI.
 * Called when the user changes the model dropdown while using the in-browser provider.
 */
export async function loadInBrowserModel(provider, modelId) {
  const progressBar = document.getElementById('modelProgressBar');
  const progressText = document.getElementById('modelProgressText');
  const progressFill = document.getElementById('modelProgressFill');
  const sendBtn = document.getElementById('sendBtn');

  if (provider.isModelLoaded(modelId)) return;

  progressBar.style.display = 'flex';
  progressText.textContent = 'Loading model…';
  progressFill.style.width = '0%';
  sendBtn.disabled = true;

  provider.setProgressCallback((pct) => {
    progressFill.style.width = pct + '%';
    progressText.textContent = `Loading model… ${pct}%`;
  });

  try {
    await provider.loadModel(modelId);
    progressText.textContent = 'Model ready';
    progressFill.style.width = '100%';
    setTimeout(() => { progressBar.style.display = 'none'; }, 2000);
    sendBtn.disabled = false;
  } catch (err) {
    progressText.textContent = `Load failed: ${err.message}`;
    setTimeout(() => { progressBar.style.display = 'none'; }, 5000);
    sendBtn.disabled = false;
  }
}

/**
 * Handle Ollama status updates from Electron main process.
 * Shows "Starting Ollama..." in the status bar while Ollama boots.
 */
export function handleOllamaStatusUpdate(status) {
  const statusDot  = document.getElementById('statusDot');
  const statusText = document.getElementById('statusText');

  switch (status) {
    case 'starting':
      statusDot.className = 'status-dot connecting';
      statusText.textContent = 'Starting Ollama\u2026';
      break;
    case 'ready':
      // connectToServer() will be called by app.js, which handles the rest
      break;
    case 'error':
      statusDot.className = 'status-dot error';
      statusText.textContent = 'Ollama failed to start';
      break;
    case 'not-found':
      statusDot.className = 'status-dot error';
      statusText.textContent = 'Ollama not found';
      showCORSBanner(
        'Bundled Ollama binary not found. Please install Ollama or re-download the app.',
        null
      );
      break;
  }
}
