/**
 * OllamaProvider — adapter for local Ollama server.
 * Uses /api/tags for model listing, /v1/chat/completions for inference (OpenAI-compatible).
 */

import { friendlyError } from '../error-messages.js';

/**
 * Compute Ollama default URL. When the app is loaded from a non-localhost
 * device (e.g. iPhone on LAN), use the page host so the URL points at
 * the machine actually running Ollama.
 */
function ollamaDefaultUrl() {
  try {
    const host = globalThis.location?.hostname;
    if (host && host !== 'localhost' && host !== '127.0.0.1' && host !== '::1') {
      return `http://${host}:11434`;
    }
  } catch { /* ignore */ }
  return 'http://localhost:11434';
}

/** Default timeout for listModels() in milliseconds. */
const LIST_MODELS_TIMEOUT_MS = 10_000;

export const OllamaProvider = {
  id: 'ollama',
  name: 'Ollama (Local)',
  get defaultUrl() { return ollamaDefaultUrl(); },
  requiresAuth: false,
  isCloud: false,
  helpText:
    'Ollama requires CORS to be enabled. Start it with:\n'
    + '<code>OLLAMA_ORIGINS="*" ollama serve</code>\n'
    + 'Or add <code>OLLAMA_ORIGINS=*</code> to your Ollama environment config.',

  /**
   * @param {string} baseUrl
   * @param {string} [_apiKey]
   * @param {{ signal?: AbortSignal }} [opts]
   */
  async listModels(baseUrl, _apiKey, opts) {
    // Combine external signal (provider-switch cancellation) with internal timeout
    const ac = new AbortController();
    const timer = setTimeout(() => ac.abort(new DOMException('Connection timed out', 'TimeoutError')), LIST_MODELS_TIMEOUT_MS);
    const externalSignal = opts?.signal;
    if (externalSignal) {
      if (externalSignal.aborted) { clearTimeout(timer); ac.abort(externalSignal.reason); }
      else externalSignal.addEventListener('abort', () => { clearTimeout(timer); ac.abort(externalSignal.reason); }, { once: true });
    }

    try {
      const res = await fetch(`${baseUrl}/api/tags`, { signal: ac.signal });
      clearTimeout(timer);
      if (!res.ok) {
        const errText = await res.text().catch(() => '');
        throw new Error(friendlyError(res.status, errText));
      }
      const data = await res.json();
      const models = data.models || [];
      return models.map(m => ({
        id: m.name,
        name: m.name,
        meta: {
          parameterSize: m.details?.parameter_size ?? null,
          sizeBytes: m.size ?? null
        }
      }));
    } catch (err) {
      clearTimeout(timer);
      if (err.name === 'TimeoutError' || (err.name === 'AbortError' && err.message?.includes('timed out'))) {
        throw new Error('Connection timed out — is the Ollama server running?');
      }
      throw err;
    }
  },

  buildHeaders() {
    return { 'Content-Type': 'application/json' };
  },

  chatCompletionsUrl(baseUrl) {
    return `${baseUrl}/v1/chat/completions`;
  },

  formatRequest({ model, messages, temperature, maxTokens, topP, tools }) {
    const body = {
      model,
      messages,
      temperature,
      max_tokens: maxTokens,
      top_p: topP,
      stream: true
    };
    if (tools && tools.length > 0) body.tools = tools;
    return body;
  },

  parseSSE(rawDataLine) {
    if (rawDataLine === '[DONE]') return { content: '', done: true, usage: null };
    const parsed = JSON.parse(rawDataLine);
    const choice = parsed.choices?.[0];
    const content = choice?.delta?.content ?? '';
    const finishReason = choice?.finish_reason ?? null;
    const done = finishReason != null;
    const usage = parsed.usage ?? null;
    const toolCallDeltas = choice?.delta?.tool_calls ?? null;
    return { content, done, usage, toolCallDeltas, finishReason };
  }
};
