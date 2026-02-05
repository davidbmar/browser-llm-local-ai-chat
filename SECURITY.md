# Security Policy

## Overview

This application runs entirely in the browser with no backend server. All LLM inference happens locally on your device using WebGPU.

## Data Privacy

### What stays on your device
- All conversation history
- Model inference and processing
- Your settings and preferences
- Cached model weights (stored in browser IndexedDB)

### What is downloaded from external sources
- **WebLLM library** (`https://esm.run/@mlc-ai/web-llm`) - The runtime library
- **Model weights** (from Hugging Face CDN) - Downloaded once and cached locally

### No data sent externally
- No conversation data is ever transmitted
- No analytics or tracking
- No telemetry

## External Dependencies

| Dependency | Source | Purpose |
|------------|--------|---------|
| WebLLM | esm.run (jspm CDN) | LLM runtime library |
| Model weights | Hugging Face CDN | Pre-trained model files |

Both sources use HTTPS and are widely trusted in the ML/JS communities.

## Security Measures

### XSS Prevention
- User input is rendered using `textContent`, not `innerHTML`
- No dynamic script execution from user input

### Content Security
- No inline event handlers that accept user input
- No `eval()` or `Function()` with user data

## Self-Hosting

For maximum security, you can self-host all dependencies:

1. **WebLLM library**: Download from npm and bundle locally
   ```bash
   npm install @mlc-ai/web-llm
   ```

2. **Model weights**: Download from Hugging Face and serve locally
   - Models are available at `https://huggingface.co/mlc-ai/`

## Reporting Security Issues

If you discover a security vulnerability, please:

1. **Do not** open a public GitHub issue
2. Email the maintainer directly (add your contact)
3. Include steps to reproduce the issue
4. Allow reasonable time for a fix before disclosure

## Browser Security

This application relies on browser security features:

- **Same-origin policy** - Prevents cross-site attacks
- **WebGPU sandboxing** - GPU access is sandboxed by the browser
- **IndexedDB isolation** - Cached data is isolated per origin

## Recommendations

1. **Use HTTPS** when hosting publicly
2. **Keep your browser updated** for latest security patches
3. **Review model sources** - Only use models from trusted sources
4. **Clear cache** if sharing a device - Model cache may persist
