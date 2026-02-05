# Browser LLM - Local AI Chat

Run large language models directly in your browser using WebGPU. No server required - everything runs locally on your device. 100% private.

![Browser LLM Local AI Chat](screenshots/demo-main.png)

## Features

- **100% Local** - All processing happens in your browser. No data sent to servers.
- **20+ Models** - From tiny 135M to powerful 8B parameter models
- **WebGPU Accelerated** - Uses your GPU for fast inference
- **System Compatibility Checker** - Detects your hardware and recommends suitable models
- **Conversation Memory** - Maintains context across messages
- **Configurable** - Adjust temperature, max tokens, system prompts, and more
- **Mobile Friendly** - Smaller models work on phones and tablets

## Screenshots

<table>
  <tr>
    <td><img src="screenshots/demo-main.png" alt="Main Interface" width="400"/></td>
    <td><img src="screenshots/models-panel.png" alt="Model Selection" width="400"/></td>
  </tr>
  <tr>
    <td align="center"><em>Main Chat Interface</em></td>
    <td align="center"><em>Model Selection Panel</em></td>
  </tr>
  <tr>
    <td><img src="screenshots/system-info.png" alt="System Info" width="400"/></td>
    <td><img src="screenshots/settings.png" alt="Settings" width="400"/></td>
  </tr>
  <tr>
    <td align="center"><em>System Compatibility Check</em></td>
    <td align="center"><em>Settings Panel</em></td>
  </tr>
</table>

## Quick Start

### Option 1: Open Directly
Simply open `index.html` in a WebGPU-enabled browser (Chrome 113+, Edge 113+).

### Option 2: Local Server (Recommended)
```bash
# Clone the repository
git clone https://github.com/yourusername/browser-llm-local-ai-chat.git
cd browser-llm-local-ai-chat

# Start a local server (Python 3)
python -m http.server 8000

# Or with Node.js
npx serve .

# Open in browser
open http://localhost:8000
```

### Option 3: Deploy to GitHub Pages
1. Fork this repository
2. Go to Settings > Pages
3. Set source to "main" branch
4. Your demo will be live at `https://yourusername.github.io/browser-llm-local-ai-chat`

## System Requirements

### Minimum
- Chrome 113+, Edge 113+, or other WebGPU-enabled browser
- GPU with WebGPU support (most GPUs from 2018+)
- 4GB system RAM

### Recommended
- 8GB+ RAM for medium models (3-4B parameters)
- 16GB+ RAM for large models (7-8B parameters)
- Dedicated GPU or Apple Silicon for best performance

### Browser Support

| Browser | WebGPU Support |
|---------|----------------|
| Chrome 113+ | Full |
| Edge 113+ | Full |
| Chrome Android 121+ | Full |
| Safari 18+ (macOS) | Partial |
| Firefox | In development |

## Model Guide

### By Use Case

| Use Case | Recommended Model | Size |
|----------|-------------------|------|
| Quick responses | SmolLM2-360M | ~200MB |
| General chat | Llama-3.2-1B | ~600MB |
| Best balance | Phi-3.5-mini | ~2.2GB |
| Complex reasoning | Qwen3-8B | ~5GB |
| Coding | Qwen2.5-Coder-7B | ~4.5GB |
| Math/Logic | DeepSeek-R1-Llama-8B | ~5GB |

### By Device

| Device | Max Model | Notes |
|--------|-----------|-------|
| Phone (4GB) | SmolLM2-360M | Basic tasks only |
| Laptop (8GB) | Llama-3.2-3B | Good for most tasks |
| Desktop (16GB+) | Any 8B model | Full capability |
| Apple Silicon | Any 8B model | Unified memory helps |

## How It Works

This demo uses [WebLLM](https://webllm.mlc.ai/) by MLC to run large language models in the browser:

1. **Model Download** - On first load, model weights are downloaded and cached in your browser's storage
2. **WebGPU Execution** - The model runs on your GPU via WebGPU, a modern graphics API
3. **Quantization** - Models use 4-bit quantization (q4f16) to reduce size while maintaining quality
4. **Local Processing** - All inference happens locally. No data leaves your device.

## Privacy & Security

### What stays local
- All model inference
- Your conversation history
- Your settings and preferences

### What gets downloaded
- Model weights (from Hugging Face CDN, cached locally)
- WebLLM runtime (from esm.run CDN)

### No data collection
- No analytics or tracking
- No conversation logging
- No external API calls during chat

## Configuration

### Settings Panel
- **System Prompt** - Customize the AI's behavior
- **Temperature** - Control randomness (0 = deterministic, 2 = creative)
- **Max Tokens** - Limit response length
- **Top P** - Nucleus sampling parameter
- **Max History** - Number of messages to keep in context

### Presets
- **Helpful** - Balanced, informative responses
- **Creative** - More imaginative outputs
- **Coder** - Focused on programming tasks
- **Concise** - Brief, direct answers

## Troubleshooting

### "WebGPU not supported"
- Update your browser to Chrome 113+ or Edge 113+
- Enable "Use hardware acceleration" in browser settings
- Update your GPU drivers

### "No WebGPU adapter found"
- Check that your GPU supports WebGPU
- Try closing other GPU-intensive applications
- On laptops, ensure you're using the dedicated GPU

### Model loading fails
- Check your internet connection (first load requires download)
- Try a smaller model
- Clear browser cache and try again

### Slow performance
- Try a smaller model
- Close other browser tabs
- Check the System Info panel for hardware recommendations

## Development

### Project Structure
```
webllm-demo/
├── index.html      # Main application (single file)
├── README.md       # This file
├── LICENSE         # MIT License
└── screenshots/    # Documentation images
```

### Technologies Used
- [WebLLM](https://webllm.mlc.ai/) - Browser LLM runtime
- [WebGPU](https://www.w3.org/TR/webgpu/) - GPU compute API
- Vanilla HTML/CSS/JavaScript - No build step required

### Contributing
Contributions are welcome! Please feel free to submit issues and pull requests.

## Credits

- [MLC LLM](https://mlc.ai/) - For the WebLLM library
- [Hugging Face](https://huggingface.co/) - For model hosting
- Model creators: Meta (Llama), Alibaba (Qwen), Microsoft (Phi), Google (Gemma), and others

## License

MIT License - See [LICENSE](LICENSE) for details.

---

**Note:** Model weights are subject to their own licenses. Check individual model pages on Hugging Face for specific terms.
