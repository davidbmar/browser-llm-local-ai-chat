/**
 * Ollama lifecycle manager — starts/stops bundled Ollama binary.
 * Falls back to system-installed Ollama if bundled binary not found.
 */

const { spawn } = require('child_process');
const path = require('path');
const http = require('http');

let ollamaProcess = null;
let ollamaStatus = 'stopped'; // 'stopped' | 'starting' | 'ready' | 'error' | 'not-found'
let healthCheckTimer = null;

/**
 * Resolve path to Ollama binary.
 * In packaged app: resources/ollama/ollama
 * In dev: resources/ollama/<platform>/ollama
 */
function getOllamaBinaryPath() {
  const platform = process.platform; // 'darwin', 'win32', 'linux'
  const binaryName = platform === 'win32' ? 'ollama.exe' : 'ollama';

  // Packaged app (electron-builder extraResources)
  const resourcesPath = process.resourcesPath || path.join(__dirname, '..');
  const packagedPath = path.join(resourcesPath, 'ollama', binaryName);

  // Dev mode: try resources directory relative to project root
  const devPath = path.join(__dirname, '..', 'resources', 'ollama', platform, binaryName);

  const fs = require('fs');
  if (fs.existsSync(packagedPath)) return packagedPath;
  if (fs.existsSync(devPath)) return devPath;

  // Fall back to system Ollama
  return binaryName;
}

/**
 * Check if Ollama is already running on localhost:11434.
 */
function checkOllamaHealth() {
  return new Promise((resolve) => {
    const req = http.get('http://localhost:11434/api/tags', (res) => {
      let data = '';
      res.on('data', (chunk) => { data += chunk; });
      res.on('end', () => resolve(res.statusCode === 200));
    });
    req.on('error', () => resolve(false));
    req.setTimeout(2000, () => { req.destroy(); resolve(false); });
  });
}

/**
 * Start Ollama subprocess.
 * @param {function} onStatusChange — called with status string updates
 */
async function startOllama(onStatusChange) {
  // Check if Ollama is already running (user's own instance)
  const alreadyRunning = await checkOllamaHealth();
  if (alreadyRunning) {
    ollamaStatus = 'ready';
    onStatusChange?.('ready');
    return;
  }

  ollamaStatus = 'starting';
  onStatusChange?.('starting');

  const binaryPath = getOllamaBinaryPath();

  try {
    ollamaProcess = spawn(binaryPath, ['serve'], {
      env: {
        ...process.env,
        OLLAMA_ORIGINS: '*',
        OLLAMA_HOST: '127.0.0.1:11434',
      },
      stdio: ['ignore', 'pipe', 'pipe'],
    });

    ollamaProcess.on('error', (err) => {
      console.error('Ollama spawn error:', err.message);
      ollamaStatus = binaryPath === 'ollama' || binaryPath === 'ollama.exe'
        ? 'not-found' : 'error';
      onStatusChange?.(ollamaStatus);
    });

    ollamaProcess.on('exit', (code) => {
      console.log('Ollama exited with code:', code);
      ollamaProcess = null;
      if (ollamaStatus !== 'stopped') {
        ollamaStatus = 'error';
        onStatusChange?.('error');
      }
    });

    // Health-check polling until ready
    let attempts = 0;
    const maxAttempts = 30; // 30 seconds max

    healthCheckTimer = setInterval(async () => {
      attempts++;
      const ready = await checkOllamaHealth();
      if (ready) {
        clearInterval(healthCheckTimer);
        healthCheckTimer = null;
        ollamaStatus = 'ready';
        onStatusChange?.('ready');
      } else if (attempts >= maxAttempts) {
        clearInterval(healthCheckTimer);
        healthCheckTimer = null;
        ollamaStatus = 'error';
        onStatusChange?.('error');
      }
    }, 1000);

  } catch (err) {
    console.error('Failed to start Ollama:', err);
    ollamaStatus = 'error';
    onStatusChange?.('error');
  }
}

/**
 * Stop the Ollama subprocess.
 */
function stopOllama() {
  if (healthCheckTimer) {
    clearInterval(healthCheckTimer);
    healthCheckTimer = null;
  }
  ollamaStatus = 'stopped';
  if (ollamaProcess) {
    ollamaProcess.kill('SIGTERM');
    ollamaProcess = null;
  }
}

/**
 * Get current Ollama status.
 */
function getOllamaStatus() {
  return ollamaStatus;
}

module.exports = { startOllama, stopOllama, getOllamaStatus };
