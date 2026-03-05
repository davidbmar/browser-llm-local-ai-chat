# Local AI Chat

Multi-backend AI chat that runs in the browser. Connect to **Ollama**, **OpenAI**, **Anthropic**, or run models **entirely in-browser** via WebGPU/WASM. No build step, no framework — vanilla ES modules.

## Features

- **Multi-backend inference** — Ollama (local), OpenAI, Anthropic, and in-browser (WebLLM / Wllama)
- **Tool calling framework** — extensible plugin system with approval controls, works even with models that don't natively support tools (prompt-based fallback)
- **File attachment & analysis** — attach CSV/TSV files, automatic statistical detection, smart context building with token budgets
- **Streaming responses** — real-time token streaming with decode speed, token count, and timing stats
- **Privacy mode** — restrict to local-only backends, consent modal for cloud providers
- **Conversation export** — download responses as PDF, RTF, Markdown, or HTML
- **Model management** — pull, delete, and switch Ollama models from the UI
- **PWA & Electron** — install as a progressive web app or build a native desktop app with bundled Ollama
- **Mobile responsive** — works on phones and tablets with resource safeguards

## Quick Start

### Browser (simplest)

```bash
git clone https://github.com/davidbmar/browser-llm-local-ai-chat.git
cd browser-llm-local-ai-chat
python3 -m http.server 8000
# Open http://localhost:8000
```

Connect to a running Ollama instance, or select the **In-Browser** backend to run models client-side with no server.

### With Ollama

1. [Install Ollama](https://ollama.com)
2. Pull a model: `ollama pull qwen3:4b`
3. Enable CORS: `OLLAMA_ORIGINS="*" ollama serve`
4. Open the app and click **Connect**

### Desktop (Electron)

```bash
npm install
npm start
```

Electron bundles Ollama automatically — no separate install needed.

## Architecture

```
index.html                  # Entry point
js/
  app.js                    # Bootstrap, wiring
  generate.js               # Streaming inference + tool call loop
  chat.js                   # Message rendering, edit/retry
  tool-calling.js           # Tool registry, engine, approval UI
  system-prompt.js          # Default/preset system prompts
  connection-ui.js          # Backend connection controls
  settings-ui.js            # Settings panel bindings
  file-ui.js                # File attachment chips
  export.js                 # PDF/RTF/MD/HTML export
  model-performance.js      # Per-model timing history
lib/
  inference/
    inference-client.js     # Async generator streaming core
    provider-registry.js    # Register/retrieve provider adapters
    settings-store.js       # localStorage persistence
    error-messages.js       # User-friendly error formatting
    providers/              # Ollama, OpenAI, Anthropic, In-Browser
    engines/                # WebLLM (WebGPU), Wllama (WASM)
  file-processing/
    parse-tabular.js        # CSV/TSV parsing
    file-types.js           # Statistical vs tabular vs metadata
    smart-context.js        # Token-budget-aware context building
    data-cleaning.js        # Empty row/whitespace cleanup
    data-pruning.js         # Remove mostly-empty columns
    data-enrichment.js      # Numeric summaries, categorical counts
    study-context.js        # Sample/condition extraction
  utils/
    escape-html.js          # XSS-safe HTML escaping
tools/
  demo-tools.js             # Wikipedia, calculator, weather examples
desktop/                    # Electron main process + Ollama manager
```

## Adding Custom Tools

Tools are registered with a JSON manifest and a handler function:

```js
// tools/my-tools.js
export function register(ToolRegistry, ToolEngine) {
  ToolRegistry.register({
    type: 'function',
    function: {
      name: 'my_tool',
      description: 'Does something useful',
      parameters: {
        type: 'object',
        properties: {
          query: { type: 'string', description: 'The input' }
        },
        required: ['query']
      }
    }
  });

  ToolEngine.registerBuiltin('my_tool', async (args) => {
    const response = await fetch(`https://api.example.com?q=${encodeURIComponent(args.query)}`);
    return await response.json();
  }, { autoApprove: true });
}
```

Then import it in `tools/demo-tools.js` or register it from the Settings panel via URL or pasted JSON.

### Built-in Demo Tools

| Tool | Description | Approval |
|------|-------------|----------|
| `wikipedia_lookup` | Wikipedia article summaries | Auto |
| `calculator` | Safe math expression evaluation | Auto |
| `weather` | Current weather via Open-Meteo (free, no API key) | Ask |

## Configuration

All settings persist in `localStorage` and sync across sessions:

| Setting | Default | Description |
|---------|---------|-------------|
| Temperature | 0.7 | Sampling randomness |
| Max Tokens | 8192 | Response length limit |
| Top P | 0.95 | Nucleus sampling |
| Max History | 20 | Context window messages |
| Privacy Mode | Off | Restrict to local backends |
| Proxy Mode | Off | Route through a proxy server |

### System Prompt Presets

**Default**, **Helpful**, **Creative**, **Coder**, **Concise** — or write your own. Prompts can be saved and loaded by name.

## Privacy & Security

- **Local by default** — Ollama and in-browser inference never leave your device
- **Cloud opt-in** — consent modal before any OpenAI/Anthropic connection
- **No analytics** — zero tracking, zero telemetry
- **XSS prevention** — all user content rendered via `textContent` or escaped
- **Self-contained** — no CDN dependencies, all vendor libs bundled

See [SECURITY.md](SECURITY.md) for details.

## Browser Support

| Feature | Chrome 113+ | Edge 113+ | Safari 18+ | Firefox |
|---------|-------------|-----------|------------|---------|
| Ollama/OpenAI/Anthropic | Yes | Yes | Yes | Yes |
| In-Browser (WebGPU) | Yes | Yes | Partial | In dev |
| In-Browser (WASM) | Yes | Yes | Yes | Yes |
| PWA Install | Yes | Yes | Yes | No |

## License

MIT
