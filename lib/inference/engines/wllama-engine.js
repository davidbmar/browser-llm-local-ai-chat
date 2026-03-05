/**
 * WllamaEngine — WASM/CPU inference engine using wllama (llama.cpp compiled to WebAssembly).
 * Universal fallback for devices without WebGPU support.
 *
 * Dynamically imports @wllama/wllama from CDN. Downloads GGUF models from HuggingFace.
 * No build step required.
 */

const WLLAMA_CDN_BASE = 'https://cdn.jsdelivr.net/npm/@wllama/wllama@2.1.1';

/** CDN paths for the WASM binaries (required by Wllama constructor). */
const WASM_PATHS = {
  'single-thread/wllama.wasm': `${WLLAMA_CDN_BASE}/src/single-thread/wllama.wasm`,
  'multi-thread/wllama.wasm': `${WLLAMA_CDN_BASE}/src/multi-thread/wllama.wasm`,
};

/**
 * Polyfill browser APIs unavailable in non-secure contexts (plain HTTP).
 * Safari on iPhone throws errors for:
 *   - `caches` (Cache API) — "Can't find variable: caches"
 *   - `navigator.storage.getDirectory()` (OPFS) — "undefined is not an object"
 *
 * The wllama library uses both for model caching. This provides a fully
 * functional in-memory implementation so wllama can download, cache, and
 * load models within a single session. Data is lost on page reload.
 */
export function ensureHTTPPolyfills() {
  // ── crypto.subtle polyfill (digest only) ──
  // Safari over HTTP doesn't expose crypto.subtle (secure context required).
  // Wllama uses crypto.subtle.digest('SHA-1', ...) solely to hash URLs into
  // cache filenames. We provide a non-cryptographic hash that produces 20 bytes
  // (matching SHA-1 output size) so wllama's hex conversion works correctly.
  // A Proxy ensures any other method call fails with a clear error.
  if (typeof globalThis.crypto !== 'undefined' && !globalThis.crypto.subtle) {
    const digestImpl = async (_algo, data) => {
      const bytes = new Uint8Array(data instanceof ArrayBuffer ? data : data.buffer);
      const out = new Uint8Array(20);
      for (let i = 0; i < bytes.length; i++) {
        const j = i % 20;
        out[j] = (out[j] * 31 + bytes[i] + (i >>> 8)) & 0xff;
      }
      for (let pass = 0; pass < 3; pass++) {
        for (let j = 0; j < 20; j++) {
          out[j] = ((out[j] ^ out[(j + 7) % 20]) + out[(j + 13) % 20]) & 0xff;
        }
      }
      return out.buffer;
    };

    globalThis.crypto.subtle = new Proxy({ digest: digestImpl }, {
      get(target, prop) {
        if (prop in target) return target[prop];
        return () => { throw new DOMException(`crypto.subtle.${String(prop)} is not available over HTTP`, 'NotSupportedError'); };
      }
    });
  }

  // ── Cache API polyfill ──
  if (typeof globalThis.caches === 'undefined') {
    const noopCache = {
      match: async () => undefined,
      put: async () => {},
      add: async () => {},
      addAll: async () => {},
      delete: async () => false,
      keys: async () => [],
    };
    globalThis.caches = {
      open: async () => noopCache,
      match: async () => undefined,
      has: async () => false,
      delete: async () => false,
      keys: async () => [],
    };
  }

  // ── OPFS (Origin Private File System) in-memory polyfill ──
  if (typeof navigator !== 'undefined') {
    if (!navigator.storage) navigator.storage = {};
    if (typeof navigator.storage.getDirectory === 'function') return;

    // In-memory file store shared across the polyfill
    const rootStore = {};

    function makeFileHandle(name, parentStore) {
      return {
        kind: 'file',
        name,
        getFile: async () => {
          const blob = parentStore[name]?._blob;
          if (!blob) throw new DOMException('Not found', 'NotFoundError');
          return new File([blob], name);
        },
        createWritable: async () => {
          const chunks = [];
          return {
            write: async (data) => { chunks.push(data); },
            seek: async () => {},
            truncate: async () => {},
            close: async () => {
              parentStore[name] = parentStore[name] || {};
              parentStore[name]._blob = new Blob(chunks);
            },
            abort: async () => {},
          };
        },
        createSyncAccessHandle: async () => {
          throw new DOMException('Not supported', 'NotSupportedError');
        },
      };
    }

    function makeDirHandle(store) {
      return {
        kind: 'directory',
        name: '',
        getFileHandle: async (name, opts) => {
          if (!store[name] && opts?.create) {
            store[name] = {};
          }
          if (!store[name]) throw new DOMException('Not found', 'NotFoundError');
          return makeFileHandle(name, store);
        },
        getDirectoryHandle: async (name, opts) => {
          if (!store[name] && opts?.create) {
            store[name] = { _isDir: true };
          }
          if (!store[name]) throw new DOMException('Not found', 'NotFoundError');
          return makeDirHandle(store[name]);
        },
        removeEntry: async (name) => { delete store[name]; },
        resolve: async () => null,
        keys: async function* () {
          for (const k of Object.keys(store)) {
            if (!k.startsWith('_')) yield k;
          }
        },
        values: async function* () {},
        entries: async function* () {},
      };
    }

    navigator.storage.getDirectory = async () => makeDirHandle(rootStore);
  }
}

/**
 * Curated model catalog — small GGUF models suitable for in-browser CPU inference.
 * Each entry contains the HuggingFace repo, filename, and approximate size.
 */
const MODEL_CATALOG = [
  {
    id: 'smollm2-360m-q8',
    name: 'SmolLM2 360M (Q8)',
    repo: 'HuggingFaceTB/SmolLM2-360M-Instruct-GGUF',
    file: 'smollm2-360m-instruct-q8_0.gguf',
    parameterSize: '360M',
    sizeBytes: 362_000_000,
  },
  {
    id: 'qwen2.5-0.5b-q4',
    name: 'Qwen2.5 0.5B (Q4)',
    repo: 'Qwen/Qwen2.5-0.5B-Instruct-GGUF',
    file: 'qwen2.5-0.5b-instruct-q4_k_m.gguf',
    parameterSize: '0.5B',
    sizeBytes: 400_000_000,
  },
  {
    id: 'smollm2-1.7b-q4',
    name: 'SmolLM2 1.7B (Q4)',
    repo: 'HuggingFaceTB/SmolLM2-1.7B-Instruct-GGUF',
    file: 'smollm2-1.7b-instruct-q4_k_m.gguf',
    parameterSize: '1.7B',
    sizeBytes: 1_060_000_000,
  },
];

/**
 * Build a HuggingFace direct-download URL for a GGUF file.
 * @param {string} repo  e.g. "Qwen/Qwen2.5-0.5B-Instruct-GGUF"
 * @param {string} file  e.g. "qwen2.5-0.5b-instruct-q4_k_m.gguf"
 * @returns {string}
 */
function hfUrl(repo, file) {
  return `https://huggingface.co/${repo}/resolve/main/${file}`;
}

/**
 * Format a messages array into ChatML prompt text.
 * Used as a fallback when the model doesn't have a built-in chat template.
 *
 * @param {{role: string, content: string}[]} messages
 * @returns {string}
 */
function formatChatPrompt(messages) {
  let prompt = '';
  for (const msg of messages) {
    prompt += `<|im_start|>${msg.role}\n${msg.content}<|im_end|>\n`;
  }
  // Add the assistant turn prefix so the model continues from here
  prompt += '<|im_start|>assistant\n';
  return prompt;
}

// ---------------------------------------------------------------------------
// Internal state
// ---------------------------------------------------------------------------

/** @type {object|null} The Wllama module (dynamically imported) */
let WllamaModule = null;

/** @type {object|null} The active Wllama instance */
let wllamaInstance = null;

/** @type {string|null} The currently loaded model ID */
let currentModelId = null;

/** @type {AbortController|null} For aborting in-progress generation */
let abortController = null;

// ---------------------------------------------------------------------------
// Engine
// ---------------------------------------------------------------------------

export const WllamaEngine = {
  id: 'wllama',
  label: 'WASM/CPU',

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
   * Load a model by catalog ID. Downloads the GGUF from HuggingFace if not cached.
   * Dynamically imports the wllama library on first call.
   *
   * @param {string} modelId   One of the catalog IDs (e.g. 'smollm2-360m-q4')
   * @param {(percent: number) => void} [onProgress]  Called with 0-100 during download
   */
  async loadModel(modelId, onProgress) {
    const entry = MODEL_CATALOG.find(m => m.id === modelId);
    if (!entry) {
      throw new Error(`WllamaEngine: unknown model "${modelId}". Available: ${MODEL_CATALOG.map(m => m.id).join(', ')}`);
    }

    // Unload previous model if switching
    if (wllamaInstance && currentModelId !== modelId) {
      this.abort();
      await wllamaInstance.exit();
      wllamaInstance = null;
      currentModelId = null;
    }

    // Already loaded
    if (wllamaInstance && currentModelId === modelId) {
      return;
    }

    // Dynamically import wllama from CDN on first use
    if (!WllamaModule) {
      WllamaModule = await import(/* webpackIgnore: true */ `${WLLAMA_CDN_BASE}/esm/index.js`);
    }

    const { Wllama } = WllamaModule;
    wllamaInstance = new Wllama(WASM_PATHS);

    const modelUrl = hfUrl(entry.repo, entry.file);

    await wllamaInstance.loadModelFromUrl(modelUrl, {
      progressCallback: ({ loaded, total }) => {
        if (onProgress && total > 0) {
          onProgress(Math.round((loaded / total) * 100));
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
    return currentModelId === modelId && wllamaInstance !== null && wllamaInstance.isModelLoaded();
  },

  /**
   * Async generator that streams completion tokens.
   * Yields {content, done} chunks; final chunk includes usage stats.
   *
   * Uses wllama's createCompletion with manual ChatML formatting.
   *
   * @param {{messages: {role: string, content: string}[], temperature?: number, maxTokens?: number}} params
   * @yields {{content: string, done: boolean, usage?: object}}
   */
  async *stream({ messages, temperature = 0.7, maxTokens = 1024 }) {
    if (!wllamaInstance || !wllamaInstance.isModelLoaded()) {
      throw new Error('WllamaEngine: no model loaded. Call loadModel() first.');
    }

    abortController = new AbortController();
    const { signal } = abortController;

    // Token queue + resolver pattern for bridging callback to async generator
    /** @type {Array<{content: string, done: boolean, usage?: object}>} */
    const queue = [];
    /** @type {((value?: any) => void)|null} */
    let resolve = null;

    /** Push a chunk into the queue and wake the consumer if waiting. */
    function enqueue(chunk) {
      queue.push(chunk);
      if (resolve) {
        resolve();
        resolve = null;
      }
    }

    /** Wait until there is at least one chunk in the queue. */
    function waitForChunk() {
      if (queue.length > 0) return Promise.resolve();
      return new Promise(r => { resolve = r; });
    }

    let completionTokens = 0;
    let finished = false;
    const decoder = new TextDecoder();

    // Run generation in the background; it pushes chunks via onNewToken
    const generationPromise = (async () => {
      try {
        const prompt = formatChatPrompt(messages);

        await wllamaInstance.createCompletion(prompt, {
          nPredict: maxTokens,
          sampling: {
            temp: temperature,
          },
          useCache: true,
          abortSignal: signal,
          onNewToken: (_token, piece, _currentText) => {
            completionTokens++;
            const text = decoder.decode(piece);
            enqueue({ content: text, done: false });
          },
        });
      } catch (err) {
        // AbortError is expected when user cancels
        if (err.name !== 'AbortError') {
          finished = true;
          enqueue({ content: '', done: true, error: err.message });
          return;
        }
      }

      finished = true;
      enqueue({
        content: '',
        done: true,
        usage: { completion_tokens: completionTokens },
      });
    })();

    // Yield chunks as they arrive from the callback
    try {
      while (true) {
        await waitForChunk();
        while (queue.length > 0) {
          const chunk = queue.shift();
          yield chunk;
          if (chunk.done) return;
        }
      }
    } finally {
      // Ensure the generation completes or is cleaned up
      if (!finished) {
        abortController.abort();
      }
      await generationPromise.catch(() => {});
      abortController = null;
    }
  },

  /**
   * Abort any in-progress generation.
   */
  abort() {
    if (abortController) {
      abortController.abort();
      abortController = null;
    }
  },

  /**
   * Format messages into ChatML prompt text.
   * Exposed for testing or external use.
   *
   * @param {{role: string, content: string}[]} messages
   * @returns {string}
   */
  formatChatPrompt,
};

// ── Run polyfills at module load time ──
// This must happen before engine detection (isSupported() checks OPFS via
// navigator.storage.getDirectory) which runs during listModels(), BEFORE
// loadModel(). Idempotent — safe to call early.
ensureHTTPPolyfills();
