# Security Policy

## Overview

Local AI Chat runs entirely in the browser and delegates LLM inference to a locally running [Ollama](https://ollama.com) server or other configured backend. By default, no data is sent to any cloud service.

## Data Privacy

### What stays on your device
- All conversation history (kept in browser memory only)
- Your settings and saved prompts (stored in `localStorage`)
- Model weights (managed by Ollama on disk, or downloaded for in-browser inference)
- All local LLM inference (runs in the local Ollama process or via WebGPU in the browser)

### Cloud backends (opt-in only)
When you connect to OpenAI or Anthropic backends, your messages are sent to their APIs. A consent modal warns you before any cloud connection is established. No cloud API calls are made without explicit user action.

### What is downloaded from external sources
- **marked.js** — Markdown rendering library, bundled locally in `vendor/`

### No data sent externally (by default)
- No conversation content is ever transmitted beyond your configured backend
- No analytics or tracking
- No telemetry

## External Dependencies

| Dependency | Source | Purpose |
|------------|--------|---------|
| marked.js | Bundled in `vendor/` | Markdown to HTML rendering |
| Ollama | Local process | LLM inference via REST API |
| OpenAI API | `api.openai.com` (opt-in) | Cloud LLM inference |
| Anthropic API | `api.anthropic.com` (opt-in) | Cloud LLM inference |

## Security Measures

### XSS Prevention
- User input is rendered using `textContent`, not `innerHTML`
- Markdown is rendered via marked.js (which sanitises output by default)
- No dynamic script execution from user input
- Tool call results are escaped through `escapeHTML()` before DOM insertion

### Content Security
- No inline event handlers that accept user input
- No dynamic code execution with user-supplied data
- The thinking indicator uses DOM methods (createElement/textContent) with no user content

### Network
- LLM inference communication is between the browser and `localhost` (or a user-configured server URL)
- CORS must be explicitly enabled on the Ollama server (`OLLAMA_ORIGINS="*"`)
- Cloud API calls go to OpenAI/Anthropic over HTTPS, only when the user explicitly connects

## Self-Hosting

The application is fully self-contained with no CDN dependencies. Simply serve the files from any static web server:

```bash
python3 -m http.server 8000
```

## Reporting Security Issues

If you discover a security vulnerability, please:

1. **Do not** open a public GitHub issue
2. Email the maintainer directly
3. Include steps to reproduce the issue
4. Allow reasonable time for a fix before disclosure

## Browser Security

This application relies on browser security features:

- **Same-origin policy** — Prevents cross-site attacks
- **localStorage isolation** — Saved prompts and settings are isolated per origin
- **WebGPU sandboxing** — GPU access is sandboxed by the browser for in-browser inference

## Recommendations

1. **Use HTTPS** when hosting publicly
2. **Keep your browser updated** for latest security patches
3. **Review model sources** — Only pull models from trusted sources via `ollama pull`
4. **Restrict CORS** in production — Use a specific origin instead of `*` if hosting for a team
