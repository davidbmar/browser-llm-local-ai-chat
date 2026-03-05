/**
 * InferenceClient — async generator streaming core.
 * Reusable: no application-specific coupling.
 *
 * Usage:
 *   const client = new InferenceClient(provider, baseUrl, apiKey);
 *   const models = await client.listModels();
 *   for await (const chunk of client.stream({ model, messages, ... })) {
 *     console.log(chunk.content);
 *     if (chunk.done) console.log('usage:', chunk.usage);
 *   }
 */

import { friendlyError } from './error-messages.js';

export class InferenceClient {
  /**
   * @param {object} provider  A provider adapter (see provider contract)
   * @param {string} baseUrl   Base URL for the provider
   * @param {string|null} apiKey  API key (if required)
   */
  constructor(provider, baseUrl, apiKey = null) {
    this.provider = provider;
    this.baseUrl = baseUrl;
    this.apiKey = apiKey;
    this._abortController = null;
    /** @type {AbortController|null} For cancelling listModels() */
    this._listModelsController = null;
  }

  /**
   * Delegate to provider.listModels() → [{id, name, meta?}]
   * @param {{ signal?: AbortSignal }} [opts]  External abort signal
   */
  async listModels(opts) {
    this._listModelsController = new AbortController();
    const externalSignal = opts?.signal;

    // Link external signal to our controller
    if (externalSignal) {
      if (externalSignal.aborted) {
        this._listModelsController.abort(externalSignal.reason);
      } else {
        externalSignal.addEventListener('abort', () => {
          this._listModelsController?.abort(externalSignal.reason);
        }, { once: true });
      }
    }

    try {
      return await this.provider.listModels(
        this.baseUrl,
        this.apiKey,
        { signal: this._listModelsController.signal }
      );
    } catch (err) {
      // Don't wrap AbortError in generic message — let it propagate for
      // intentional cancellation (provider switch) and timeout handling
      if (err.name === 'AbortError') throw err;
      if (err.message?.startsWith('Failed to fetch') || err.name === 'TypeError') {
        throw new Error('Cannot reach server. Check the URL and ensure the service is running.');
      }
      throw err;
    } finally {
      this._listModelsController = null;
    }
  }

  /** Cancel an in-progress listModels() call. */
  cancelListModels() {
    if (this._listModelsController) {
      this._listModelsController.abort(new DOMException('Connection cancelled', 'AbortError'));
      this._listModelsController = null;
    }
  }

  /**
   * Async generator that yields {content, done, usage} chunks.
   * @param {object} params  { model, messages, temperature?, maxTokens?, topP? }
   */
  async *stream(params) {
    this._abortController = new AbortController();
    const { signal } = this._abortController;

    const url = this.provider.chatCompletionsUrl(this.baseUrl);
    const headers = this.provider.buildHeaders(this.apiKey);
    const body = this.provider.formatRequest(params);

    const response = await fetch(url, {
      method: 'POST',
      headers,
      body: JSON.stringify(body),
      signal
    });

    if (!response.ok) {
      const errText = await response.text().catch(() => '');
      throw new Error(friendlyError(response.status, errText));
    }

    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    let buffer = '';

    try {
      while (true) {
        const { done: readerDone, value } = await reader.read();
        if (readerDone) break;

        buffer += decoder.decode(value, { stream: true });
        const lines = buffer.split('\n');
        // Keep the last potentially incomplete line in buffer
        buffer = lines.pop() ?? '';

        for (const line of lines) {
          // Anthropic sends "event: <type>" lines before data lines
          if (!line.startsWith('data: ')) continue;
          const raw = line.slice(6).trim();
          if (!raw || raw === '[DONE]') {
            if (raw === '[DONE]') {
              yield { content: '', done: true, usage: null };
              return;
            }
            continue;
          }
          try {
            const chunk = this.provider.parseSSE(raw);
            yield chunk;
            if (chunk.done) return;
          } catch (_) {
            // Incomplete JSON chunk — skip
          }
        }
      }

      // Process any remaining buffer
      if (buffer.trim()) {
        const remaining = buffer.trim();
        if (remaining.startsWith('data: ')) {
          const raw = remaining.slice(6).trim();
          if (raw && raw !== '[DONE]') {
            try {
              const chunk = this.provider.parseSSE(raw);
              yield chunk;
            } catch (_) { /* ignore */ }
          }
        }
      }
    } finally {
      reader.releaseLock();
    }
  }

  /** Abort an in-progress stream */
  abort() {
    if (this._abortController) {
      this._abortController.abort();
      this._abortController = null;
    }
  }
}
