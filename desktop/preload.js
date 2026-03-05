/**
 * Preload script — secure bridge between Electron main process and renderer.
 * Exposes a limited API via contextBridge (context isolation enabled).
 */

const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('electronAPI', {
  // Ollama status
  getOllamaStatus: () => ipcRenderer.invoke('ollama:status'),
  onOllamaStatusUpdate: (callback) => {
    ipcRenderer.removeAllListeners('ollama:status-update');
    ipcRenderer.on('ollama:status-update', (_event, status) => callback(status));
  },

  // Menu events
  onMenuExportChat: (callback) => {
    ipcRenderer.removeAllListeners('menu-export-chat');
    ipcRenderer.on('menu-export-chat', () => callback());
  },

  // Platform info
  platform: process.platform,
  isElectron: true,
});
