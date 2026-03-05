/**
 * OpenAIProvider — adapter for OpenAI API (and any OpenAI-compatible proxy like LiteLLM).
 */

import { friendlyError } from '../error-messages.js';

/** Default timeout for listModels() in milliseconds. */
const LIST_MODELS_TIMEOUT_MS = 10_000;

export const OpenAIProvider = {
  id: 'openai',
  name: 'OpenAI',
  defaultUrl: 'https://api.openai.com',
  requiresAuth: true,
  isCloud: true,
  helpText: null,

  /**
   * @param {string} baseUrl
   * @param {string} apiKey
   * @param {{ signal?: AbortSignal }} [opts]
   */
  async listModels(baseUrl, apiKey, opts) {
    const ac = new AbortController();
    const timer = setTimeout(() => ac.abort(new DOMException('Connection timed out', 'TimeoutError')), LIST_MODELS_TIMEOUT_MS);
    const externalSignal = opts?.signal;
    if (externalSignal) {
      if (externalSignal.aborted) { clearTimeout(timer); ac.abort(externalSignal.reason); }
      else externalSignal.addEventListener('abort', () => { clearTimeout(timer); ac.abort(externalSignal.reason); }, { once: true });
    }

    try {
      const res = await fetch(`${baseUrl}/v1/models`, {
        headers: {
          'Authorization': `Bearer ${apiKey}`,
          'Content-Type': 'application/json'
        },
        signal: ac.signal
      });
      clearTimeout(timer);
      if (!res.ok) {
        const errText = await res.text().catch(() => '');
        throw new Error(friendlyError(res.status, errText));
      }
      const data = await res.json();
      const models = data.data || [];
      return models
        .filter(m => m.id.startsWith('gpt-'))
        .sort((a, b) => a.id.localeCompare(b.id))
        .map(m => ({
          id: m.id,
          name: m.id,
          meta: {}
        }));
    } catch (err) {
      clearTimeout(timer);
      if (err.name === 'TimeoutError' || (err.name === 'AbortError' && err.message?.includes('timed out'))) {
        throw new Error('Connection timed out — is the server reachable?');
      }
      throw err;
    }
  },

  buildHeaders(apiKey) {
    return {
      'Content-Type': 'application/json',
      'Authorization': `Bearer ${apiKey}`
    };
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
