/**
 * WebLLMEngine — WebGPU-accelerated inference engine using MLC web-llm.
 * Fast GPU path for devices with WebGPU support (iPhone 15 Pro+ on iOS 26,
 * modern Chrome/Edge).
 *
 * Dynamically imports @mlc-ai/web-llm from CDN. Uses pre-compiled MLC models
 * with the OpenAI-compatible chat completions API.
 * No build step required.
 */

const WEBLLM_CDN = 'https://esm.run/@mlc-ai/web-llm@0.2.74';

/**
 * Polyfill browser APIs unavailable in non-secure contexts (HTTP).
 * Imports the shared polyfill from wllama-engine to avoid duplication.
 * This is only needed if WebLLM is loaded on HTTP (unlikely but defensive).
 */
import { ensureHTTPPolyfills } from './wllama-engine.js';

/**
 * Curated model catalog — MLC pre-compiled models for WebGPU inference.
 * Each entry maps a friendly ID to the MLC model identifier and metadata.
 */
const MODEL_CATALOG = [
  {
    id: 'smollm2-1.7b-webgpu',
    name: 'SmolLM2 1.7B (WebGPU)',
    mlcModel: 'SmolLM2-1.7B-Instruct-q4f16_1-MLC',
    parameterSize: '1.7B',
    sizeBytes: 900_000_000,
  },
  {
    id: 'qwen2.5-1.5b-webgpu',
    name: 'Qwen2.5 1.5B (WebGPU)',
    mlcModel: 'Qwen2.5-1.5B-Instruct-q4f16_1-MLC',
    parameterSize: '1.5B',
    sizeBytes: 800_000_000,
  },
  {
    id: 'phi-3.5-mini-webgpu',
    name: 'Phi-3.5 Mini (WebGPU)',
    mlcModel: 'Phi-3.5-mini-instruct-q4f16_1-MLC',
    parameterSize: '3.8B',
    sizeBytes: 2_100_000_000,
  },
];

// ---------------------------------------------------------------------------
// Internal state
// ---------------------------------------------------------------------------

/** @type {object|null} The web-llm module (dynamically imported) */
let webllmModule = null;

/** @type {object|null} The active MLC engine instance */
let engine = null;

/** @type {string|null} The currently loaded model ID (our catalog ID) */
let currentModelId = null;

// ---------------------------------------------------------------------------
// Engine
// ---------------------------------------------------------------------------

export const WebLLMEngine = {
  id: 'webllm',
  label: 'WebGPU',

  /**
   * Check whether the current device supports WebGPU.
   * Attempts to request a GPU adapter to confirm real availability,
   * not just the presence of the navigator.gpu object.
   *
   * @returns {Promise<boolean>}
   */
  async isSupported() {
    try {
      if (typeof navigator === 'undefined' || !navigator.gpu) {
        return false;
      }
      const adapter = await navigator.gpu.requestAdapter();
      if (!adapter) return false;

      // WebLLM requires OPFS (Origin Private File System) for model caching.
      // OPFS needs a secure context (HTTPS) — not available over plain HTTP.
      if (typeof navigator.storage?.getDirectory !== 'function') {
        return false;
      }

      return true;
    } catch {
      return false;
    }
  },

  /**
   * Returns the curated model catalog.
   * @returns {{id: string, name: string, meta: {parameterSize: string, sizeBytes: number}}[]}
   */
  getModels() {
    return MODEL_CATALOG.map(m => ({
      id: m.id,
      name: m.name,
      meta: {
        parameterSize: m.parameterSize,
        sizeBytes: m.sizeBytes,
      },
    }));
  },

  /**
   * Load a model by catalog ID. Downloads and compiles the MLC model on first use.
   * Dynamically imports the web-llm library on first call.
   *
   * @param {string} modelId   One of the catalog IDs (e.g. 'smollm2-1.7b-webgpu')
   * @param {(percent: number) => void} [onProgress]  Called with 0-100 during download/init
   */
  async loadModel(modelId, onProgress) {
    const entry = MODEL_CATALOG.find(m => m.id === modelId);
    if (!entry) {
      throw new Error(`WebLLMEngine: unknown model "${modelId}". Available: ${MODEL_CATALOG.map(m => m.id).join(', ')}`);
    }

    // Unload previous engine if switching models
    if (engine && currentModelId !== modelId) {
      this.abort();
      try { await engine.unload(); } catch { /* ignore unload errors */ }
      engine = null;
      currentModelId = null;
    }

    // Already loaded
    if (engine && currentModelId === modelId) {
      return;
    }

    // Dynamically import web-llm from CDN on first use
    // Note: ensureHTTPPolyfills() runs at wllama-engine module load time,
    // which is imported above — no need to call it again here.
    if (!webllmModule) {
      webllmModule = await import(/* webpackIgnore: true */ WEBLLM_CDN);
    }

    const { CreateMLCEngine } = webllmModule;

    engine = await CreateMLCEngine(entry.mlcModel, {
      initProgressCallback: (report) => {
        if (onProgress) {
          // report.progress is 0-1, convert to 0-100
          const pct = Math.round((report.progress ?? 0) * 100);
          onProgress(pct);
        }
      },
    });

    currentModelId = modelId;
  },

  /**
   * Check if a specific model is currently loaded.
   * @param {string} modelId
   * @returns {boolean}
   */
  isModelLoaded(modelId) {
    return currentModelId === modelId && engine !== null;
  },

  /**
   * Async generator that streams completion tokens using the OpenAI-compatible
   * chat completions API provided by web-llm.
   *
   * Yields {content, done} chunks; final chunk includes usage stats.
   *
   * @param {{messages: {role: string, content: string}[], temperature?: number, maxTokens?: number, topP?: number}} params
   * @yields {{content: string, done: boolean, usage?: object|null, finishReason?: string|null}}
   */
  async *stream({ messages, temperature = 0.7, maxTokens = 1024, topP = 1.0 }) {
    if (!engine) {
      throw new Error('WebLLMEngine: no model loaded. Call loadModel() first.');
    }

    const asyncChunks = await engine.chat.completions.create({
      messages,
      temperature,
      max_tokens: maxTokens,
      top_p: topP,
      stream: true,
      stream_options: { include_usage: true },
    });

    let usage = null;
    let finishReason = null;

    try {
      for await (const chunk of asyncChunks) {
        const delta = chunk.choices?.[0]?.delta;
        const content = delta?.content ?? '';
        const chunkFinishReason = chunk.choices?.[0]?.finish_reason ?? null;

        if (chunkFinishReason) {
          finishReason = chunkFinishReason;
        }

        // Capture usage if present (typically in the final chunk)
        if (chunk.usage) {
          usage = chunk.usage;
        }

        // Yield content chunks as they arrive
        if (content) {
          yield { content, done: false, usage: null, finishReason: null };
        }
      }
    } catch (err) {
      // interruptGenerate() may cause the iterator to throw
      if (err.name === 'AbortError' || err.message?.includes('interrupt')) {
        yield { content: '', done: true, usage, finishReason: 'abort' };
        return;
      }
      throw err;
    }

    // Final sentinel chunk signaling completion
    yield { content: '', done: true, usage, finishReason };
  },

  /**
   * Abort any in-progress generation.
   */
  abort() {
    if (engine && typeof engine.interruptGenerate === 'function') {
      engine.interruptGenerate();
    }
  },
};
