/**
 * AnthropicProvider — adapter for Anthropic Messages API.
 * Different SSE format (content_block_delta), system message at top level,
 * and no browser-accessible model listing endpoint.
 */

const ANTHROPIC_MODELS = [
  { id: 'claude-opus-4-20250514', name: 'Claude Opus 4' },
  { id: 'claude-sonnet-4-20250514', name: 'Claude Sonnet 4' },
  { id: 'claude-haiku-3-5-20241022', name: 'Claude 3.5 Haiku' }
];

export const AnthropicProvider = {
  id: 'anthropic',
  name: 'Anthropic',
  defaultUrl: 'https://api.anthropic.com',
  requiresAuth: true,
  isCloud: true,
  helpText:
    'Anthropic API requires an API key. '
    + 'Note: browser requests to api.anthropic.com require a CORS proxy. '
    + 'Consider using a proxy server (e.g. LiteLLM) for browser access.',

  /**
   * @param {string} _baseUrl
   * @param {string} _apiKey
   * @param {{ signal?: AbortSignal }} [_opts]
   */
  async listModels(_baseUrl, _apiKey, _opts) {
    // Anthropic has no browser-accessible model listing endpoint
    // No fetch needed, so signal/timeout are accepted but unused
    return ANTHROPIC_MODELS.map(m => ({
      id: m.id,
      name: m.name,
      meta: {}
    }));
  },

  buildHeaders(apiKey) {
    return {
      'Content-Type': 'application/json',
      'x-api-key': apiKey,
      'anthropic-version': '2023-06-01',
      'anthropic-dangerous-direct-browser-access': 'true'
    };
  },

  chatCompletionsUrl(baseUrl) {
    return `${baseUrl}/v1/messages`;
  },

  formatRequest({ model, messages, temperature, maxTokens, topP, tools }) {
    // Anthropic expects system message as a top-level field, not in messages array
    let system = '';
    const filteredMessages = [];
    for (const msg of messages) {
      if (msg.role === 'system') {
        system += (system ? '\n\n' : '') + msg.content;
      } else {
        filteredMessages.push(msg);
      }
    }
    const body = {
      model,
      messages: filteredMessages,
      max_tokens: maxTokens || 8192,
      stream: true
    };
    if (system) body.system = system;
    if (temperature != null) body.temperature = temperature;
    if (topP != null) body.top_p = topP;
    if (tools && tools.length > 0) body.tools = tools;
    return body;
  },

  parseSSE(rawDataLine) {
    if (rawDataLine === '[DONE]') return { content: '', done: true, usage: null };
    const parsed = JSON.parse(rawDataLine);

    // Anthropic SSE event types:
    // - message_start: contains model info
    // - content_block_start: new content block
    // - content_block_delta: actual text content
    // - content_block_stop: end of block
    // - message_delta: contains stop_reason, usage
    // - message_stop: final event

    if (parsed.type === 'content_block_delta') {
      const content = parsed.delta?.text ?? '';
      return { content, done: false, usage: null };
    }

    if (parsed.type === 'message_delta') {
      const usage = parsed.usage ? {
        completion_tokens: parsed.usage.output_tokens
      } : null;
      return { content: '', done: parsed.delta?.stop_reason != null, usage };
    }

    if (parsed.type === 'message_stop') {
      return { content: '', done: true, usage: null };
    }

    // All other event types — no content
    return { content: '', done: false, usage: null };
  }
};
