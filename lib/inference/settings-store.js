/**
 * SettingsStore — localStorage persistence for backends + generation params.
 */

const STORAGE_KEY = 'local-ai-chat-settings';

/**
 * Compute the default Ollama URL based on the current page's hostname.
 * When the app is accessed from another device (e.g. iPhone on LAN),
 * localhost:11434 won't work — we need the server's actual IP/hostname.
 */
function defaultOllamaUrl() {
  try {
    const host = globalThis.location?.hostname;
    if (host && host !== 'localhost' && host !== '127.0.0.1' && host !== '::1') {
      return `http://${host}:11434`;
    }
  } catch { /* SSR/worker context — fall through */ }
  return 'http://localhost:11434';
}

const DEFAULTS = {
  activeProviderId: 'ollama',
  providers: {
    ollama:    { baseUrl: defaultOllamaUrl(), apiKey: null, lastSelectedModel: 'qwen3.5:4b' },
    openai:    { baseUrl: 'https://api.openai.com', apiKey: null, lastSelectedModel: '' },
    anthropic: { baseUrl: 'https://api.anthropic.com', apiKey: null, lastSelectedModel: '' },
    'in-browser': { baseUrl: '', apiKey: null, lastSelectedModel: '' }
  },
  temperature: 0.7,
  maxTokens: 8192,
  topP: 0.95,
  maxHistory: 20,
  systemPrompt: '',
  activePreset: 'default',
  privacyMode: false,
  cloudConsentGiven: false,
  cloudConsentTimestamp: null,
  useProxy: false,
  proxyUrl: 'http://localhost:4000'
};

export class SettingsStore {
  /**
   * @param {object} [overrides] — override specific DEFAULTS (e.g. { systemPrompt: '...' })
   */
  constructor(overrides) {
    this._defaults = overrides ? this._merge(DEFAULTS, overrides) : DEFAULTS;
    this._data = this._load();
  }

  _load() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        // Deep merge with defaults so new keys are always present
        return this._merge(this._defaults, parsed);
      }
    } catch (_) { /* corrupt data — fall through to defaults */ }
    return structuredClone(this._defaults);
  }

  _merge(defaults, overrides) {
    const result = structuredClone(defaults);
    for (const key of Object.keys(overrides)) {
      if (key in result) {
        if (result[key] && typeof result[key] === 'object' && !Array.isArray(result[key])
            && overrides[key] && typeof overrides[key] === 'object' && !Array.isArray(overrides[key])) {
          result[key] = this._merge(result[key], overrides[key]);
        } else {
          result[key] = overrides[key];
        }
      }
    }
    return result;
  }

  save() {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(this._data));
    } catch (_) { /* quota exceeded — ignore */ }
  }

  get(key) {
    return this._data[key];
  }

  set(key, value) {
    this._data[key] = value;
    this.save();
  }

  getProvider(providerId) {
    return this._data.providers[providerId] ?? null;
  }

  setProvider(providerId, partial) {
    if (!this._data.providers[providerId]) {
      this._data.providers[providerId] = { baseUrl: '', apiKey: null, lastSelectedModel: '' };
    }
    Object.assign(this._data.providers[providerId], partial);
    this.save();
  }

  getEffectiveBaseUrl(providerId) {
    if (this._data.useProxy && this._data.proxyUrl) {
      return this._data.proxyUrl;
    }
    let url = this.getProvider(providerId)?.baseUrl ?? '';

    try {
      const pageHost = globalThis.location?.hostname;
      if (url && pageHost
          && pageHost !== 'localhost' && pageHost !== '127.0.0.1' && pageHost !== '::1') {
        url = url.replace(/\/\/localhost([:\/])/, `//${pageHost}$1`);
        url = url.replace(/\/\/127\.0\.0\.1([:\/])/, `//${pageHost}$1`);
      }
    } catch { /* ignore in non-browser contexts */ }

    return url;
  }

  resetCloudConsent() {
    this._data.cloudConsentGiven = false;
    this._data.cloudConsentTimestamp = null;
    this.save();
  }

  grantCloudConsent() {
    this._data.cloudConsentGiven = true;
    this._data.cloudConsentTimestamp = new Date().toISOString();
    this.save();
  }

  toJSON() {
    const safe = structuredClone(this._data);
    for (const p of Object.values(safe.providers)) {
      if (p.apiKey) p.apiKey = '***';
    }
    return safe;
  }
}
