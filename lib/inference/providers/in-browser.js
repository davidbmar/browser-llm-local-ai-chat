/**
 * InBrowserProvider — adapter for fully in-browser LLM inference.
 * Automatically selects the best engine based on device capabilities:
 *   - WebGPU available → WebLLMEngine (GPU-accelerated, fast)
 *   - Otherwise → WllamaEngine (WASM/CPU, universal fallback)
 *
 * Unlike other providers this does not connect to a remote server.
 * Models are downloaded from CDN and run entirely on-device.
 */

import { WebLLMEngine } from '../engines/webllm-engine.js';
import { WllamaEngine } from '../engines/wllama-engine.js';

// ---------------------------------------------------------------------------
// Engine auto-detection (cached)
// ---------------------------------------------------------------------------

/** @type {typeof WebLLMEngine|typeof WllamaEngine|null} */
let detectedEngine = null;

/** @type {boolean} */
let detectionDone = false;

/**
 * Detect the best available engine. Checks for WebGPU support and
 * caches the result so subsequent calls are synchronous.
 *
 * @returns {Promise<typeof WebLLMEngine|typeof WllamaEngine>}
 */
async function detectEngine() {
  if (detectionDone) return detectedEngine;

  const webgpuOk = await WebLLMEngine.isSupported();
  detectedEngine = webgpuOk ? WebLLMEngine : WllamaEngine;
  detectionDone = true;
  return detectedEngine;
}

// ---------------------------------------------------------------------------
// Progress callback storage
// ---------------------------------------------------------------------------

/** @type {((percent: number) => void)|null} */
let progressCallback = null;

// ---------------------------------------------------------------------------
// Provider
// ---------------------------------------------------------------------------

export const InBrowserProvider = {
  id: 'in-browser',
  name: 'In-Browser (On-Device)',
  defaultUrl: '',
  requiresAuth: false,
  isCloud: false,
  helpText:
    'Run models entirely in your browser — no server needed.<br>'
    + 'Uses <strong>WebGPU</strong> for GPU-accelerated inference when available, '
    + 'with automatic <strong>WASM/CPU</strong> fallback for older devices.<br>'
    + 'Models are downloaded once and cached by the browser.',

  /**
   * Returns the label of the active engine (e.g. "WebGPU" or "WASM/CPU").
   * Triggers engine detection if not already done.
   *
   * @returns {Promise<string>}
   */
  async getEngineLabel() {
    const engine = await detectEngine();
    return engine.label;
  },

  /**
   * Store a progress callback for model downloads.
   * Called with a percentage (0-100) during loadModel().
   *
   * @param {(percent: number) => void} fn
   */
  setProgressCallback(fn) {
    progressCallback = fn;
  },

  /**
   * List available models from the detected engine's catalog.
   *
   * @param {string} _baseUrl  Unused — no server URL needed.
   * @param {string} _apiKey   Unused — no auth needed.
   * @param {{ signal?: AbortSignal }} [_opts]  Accepted for interface consistency (no-op).
   * @returns {Promise<{id: string, name: string, meta: object}[]>}
   */
  async listModels(_baseUrl, _apiKey, _opts) {
    const engine = await detectEngine();
    return engine.getModels();
  },

  buildHeaders() {
    return {};
  },

  chatCompletionsUrl() {
    return null;
  },

  formatRequest(params) {
    return params;
  },

  parseSSE() {
    return { content: '', done: true, usage: null };
  },

  /**
   * Load a model by ID. Delegates to the detected engine's loadModel()
   * with the stored progress callback. If the primary engine fails,
   * falls back to the other engine.
   *
   * @param {string} modelId
   */
  async loadModel(modelId) {
    const engine = await detectEngine();
    try {
      await engine.loadModel(modelId, progressCallback);
    } catch (err) {
      // Only fall back from WebGPU → WASM (never the reverse — WebLLM
      // can't work without WebGPU, so trying it would just produce a
      // confusing secondary error).
      if (engine !== WebLLMEngine) throw err;

      const fallback = WllamaEngine;
      console.warn(`${engine.label} engine failed, falling back to ${fallback.label}:`, err.message);
      detectedEngine = fallback;

      // Model ID may not exist in the fallback catalog — pick first available
      const fallbackModels = fallback.getModels();
      const fallbackModelId = fallbackModels.find(m => m.id === modelId)?.id
        ?? fallbackModels[0]?.id;

      if (!fallbackModelId) throw err; // no fallback models available
      await fallback.loadModel(fallbackModelId, progressCallback);
    }
  },

  /**
   * Stream completion tokens from the loaded model.
   * Delegates to the detected engine's async generator.
   *
   * @param {object} params  Chat completion parameters (messages, temperature, etc.)
   * @yields {{content: string, done: boolean, usage?: object|null, finishReason?: string|null}}
   */
  async *stream(params) {
    const engine = await detectEngine();
    yield* engine.stream(params);
  },

  /**
   * Check whether a specific model is currently loaded.
   *
   * @param {string} modelId
   * @returns {boolean}
   */
  isModelLoaded(modelId) {
    // If detection hasn't run yet, no model can be loaded
    if (!detectionDone || !detectedEngine) return false;
    return detectedEngine.isModelLoaded(modelId);
  },

  /**
   * Abort any in-progress generation on the active engine.
   */
  abort() {
    if (detectedEngine && typeof detectedEngine.abort === 'function') {
      detectedEngine.abort();
    }
  },

  /**
   * Reset detection state. Called when switching away from the in-browser
   * provider to ensure a fresh detection on next use.
   */
  reset() {
    detectedEngine = null;
    detectionDone = false;
    progressCallback = null;
  },
};
