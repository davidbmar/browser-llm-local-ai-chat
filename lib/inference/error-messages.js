/**
 * friendlyError — translate HTTP status + raw API error body into
 * actionable, user-facing messages. Works with Anthropic, OpenAI, and Ollama
 * error JSON formats.
 */
export function friendlyError(status, errText) {
  let detail = '';
  try {
    const json = JSON.parse(errText);
    // Anthropic: {"type":"error","error":{"type":"...","message":"..."}}
    // OpenAI:    {"error":{"message":"...","type":"...","code":"..."}}
    detail = json?.error?.message || json?.error?.type || json?.message || '';
  } catch { /* not JSON — use raw text */ }

  switch (status) {
    case 401:
      return 'Invalid API key. Check your key in the API Key field and try again.';
    case 402:
      return 'Payment required. Your API account needs billing setup or additional credits.';
    case 403:
      return 'Access denied. Your API key may lack permissions for this model or endpoint.';
    case 404:
      return `Model or endpoint not found.${detail ? ' ' + detail : ''}`;
    case 429:
      return 'Rate limit exceeded. Wait a moment and try again, or check your API plan limits.';
    case 500: case 502: case 503:
      return `Provider server error (${status}). The API service may be experiencing issues — try again shortly.`;
    case 529:
      return 'Provider is overloaded. Try again in a few minutes.';
    default:
      return detail || errText || `Unexpected error (${status})`;
  }
}
