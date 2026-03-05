/**
 * Service Worker — offline caching for Local AI Chat PWA.
 * Cache-first for static assets, network-first for API calls.
 */

const CACHE_NAME = 'local-ai-chat-v1';

const APP_SHELL = [
  './',
  './index.html',
  './manifest.json',
  // CSS
  './css/main.css',
  './css/components.css',
  // Vendor
  './vendor/marked.min.js',
  './vendor/fonts/lato.css',
  './vendor/fonts/Lato-300.woff2',
  './vendor/fonts/Lato-400.woff2',
  './vendor/fonts/Lato-700.woff2',
  './vendor/fonts/Lato-900.woff2',
  // JS — app
  './js/app.js',
  './js/chat.js',
  './js/connection-ui.js',
  './js/export.js',
  './js/file-ui.js',
  './js/generate.js',
  './js/model-performance.js',
  './js/system-prompt.js',
  './js/settings-ui.js',
  './js/tool-calling.js',
  // JS — lib/inference
  './lib/inference/provider-registry.js',
  './lib/inference/settings-store.js',
  './lib/inference/inference-client.js',
  './lib/inference/error-messages.js',
  './lib/inference/providers/ollama.js',
  './lib/inference/providers/openai.js',
  './lib/inference/providers/anthropic.js',
  './lib/inference/providers/in-browser.js',
  './lib/inference/engines/webllm-engine.js',
  './lib/inference/engines/wllama-engine.js',
  // JS — lib/file-processing
  './lib/file-processing/parse-tabular.js',
  './lib/file-processing/file-types.js',
  './lib/file-processing/data-cleaning.js',
  './lib/file-processing/data-pruning.js',
  './lib/file-processing/data-enrichment.js',
  './lib/file-processing/study-context.js',
  './lib/file-processing/smart-context.js',
  // JS — lib/utils
  './lib/utils/escape-html.js',
  // JS — tools
  './tools/demo-tools.js',
  // Icons
  './icons/icon-192.png',
  './icons/icon-512.png',
  './icons/apple-touch-icon.png',
];

// Install — cache app shell
self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => cache.addAll(APP_SHELL))
  );
  self.skipWaiting();
});

// Activate — clean old caches
self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(
        keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k))
      )
    )
  );
  self.clients.claim();
});

// Fetch — cache-first for static, network-first for API calls
self.addEventListener('fetch', (event) => {
  const url = new URL(event.request.url);

  // Network-first for API calls (Ollama, OpenAI, Anthropic)
  if (isAPIRequest(url)) {
    event.respondWith(
      fetch(event.request).catch(() =>
        caches.match(event.request)
      )
    );
    return;
  }

  // Cache-first for static assets
  event.respondWith(
    caches.match(event.request).then((cached) =>
      cached || fetch(event.request).then((response) => {
        // Cache successful same-origin responses
        if (response.ok && url.origin === self.location.origin) {
          const clone = response.clone();
          caches.open(CACHE_NAME).then((cache) => cache.put(event.request, clone));
        }
        return response;
      })
    )
  );
});

function isAPIRequest(url) {
  const apiHosts = [
    'localhost',
    'api.openai.com',
    'api.anthropic.com',
  ];
  if (apiHosts.some((host) => url.hostname.includes(host))) return true;

  // LAN IP addresses (Ollama on 10.x.x.x, 192.168.x.x, 172.16-31.x.x)
  if (/^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(url.hostname)) return true;

  // CDN hosts for model downloads and WASM binaries — always network-first
  const cdnHosts = [
    'huggingface.co',
    'cdn-lfs.huggingface.co',
    'cdn.jsdelivr.net',
    'esm.run',
  ];
  if (cdnHosts.some((host) => url.hostname.includes(host))) return true;

  return false;
}
