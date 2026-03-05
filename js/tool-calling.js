/**
 * Tool Calling Framework — ToolRegistry, ToolEngine, ToolCallFallback, ProviderNormalizer.
 */

import { escapeHTML } from '../lib/utils/escape-html.js';

const TOOL_CALLING_STORAGE_KEY = 'local-ai-chat-tool-manifests';
const TOOL_PREFS_STORAGE_KEY = 'local-ai-chat-tool-prefs';

// ── Tool Registry ────────────────────────────────────────────────────────

export const ToolRegistry = {
  tools: new Map(),

  register(manifest) {
    if (!manifest.name || !manifest.description) return false;
    if (!manifest.parameters) {
      manifest.parameters = { type: 'object', properties: {}, required: [] };
    }
    this.tools.set(manifest.name, {
      ...manifest,
      enabled: manifest.enabled !== false,
      autoApprove: manifest.autoApprove === true
    });
    return true;
  },

  unregister(name) { return this.tools.delete(name); },

  get(name) { return this.tools.get(name); },

  getActiveTools() {
    const result = [];
    for (const [, tool] of this.tools) {
      if (!tool.enabled) continue;
      result.push({
        type: 'function',
        function: {
          name: tool.name,
          description: tool.description,
          parameters: tool.parameters
        }
      });
    }
    return result;
  },

  getToolDescriptionsForPrompt() {
    const lines = [];
    for (const [, tool] of this.tools) {
      if (!tool.enabled) continue;
      let desc = `- ${tool.name}: ${tool.description}`;
      const props = tool.parameters?.properties;
      if (props && Object.keys(props).length > 0) {
        const params = Object.entries(props).map(([k, v]) => {
          const req = (tool.parameters.required || []).includes(k) ? ', required' : ', optional';
          return `${k} (${v.type || 'string'}${req})`;
        });
        desc += `\n  Parameters: ${params.join(', ')}`;
      }
      lines.push(desc);
    }
    return lines.join('\n');
  },

  setAutoApprove(name, value) {
    const tool = this.tools.get(name);
    if (tool) { tool.autoApprove = value; this.persistPrefs(); }
  },

  setEnabled(name, value) {
    const tool = this.tools.get(name);
    if (tool) { tool.enabled = value; this.persistPrefs(); }
  },

  loadFromJSON(json) {
    try {
      const manifest = typeof json === 'string' ? JSON.parse(json) : json;
      if (Array.isArray(manifest)) { manifest.forEach(m => this.register(m)); }
      else { this.register(manifest); }
      this.persistManifests();
      return true;
    } catch (e) { console.error('ToolRegistry: failed to load JSON', e); return false; }
  },

  async loadFromURL(url) {
    try {
      const res = await fetch(url);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return this.loadFromJSON(await res.json());
    } catch (e) { console.error('ToolRegistry: failed to load from URL', e); return false; }
  },

  persistManifests() {
    try {
      const manifests = [];
      for (const [, tool] of this.tools) {
        if (tool.handler?.type !== 'builtin') manifests.push(tool);
      }
      localStorage.setItem(TOOL_CALLING_STORAGE_KEY, JSON.stringify(manifests));
    } catch (_) {}
  },

  persistPrefs() {
    try {
      const prefs = {};
      for (const [name, tool] of this.tools) {
        prefs[name] = { enabled: tool.enabled, autoApprove: tool.autoApprove };
      }
      localStorage.setItem(TOOL_PREFS_STORAGE_KEY, JSON.stringify(prefs));
    } catch (_) {}
  },

  restoreManifests() {
    try {
      const stored = localStorage.getItem(TOOL_CALLING_STORAGE_KEY);
      if (stored) JSON.parse(stored).forEach(m => this.register(m));
    } catch (_) {}
  },

  restorePrefs() {
    try {
      const stored = localStorage.getItem(TOOL_PREFS_STORAGE_KEY);
      if (stored) {
        for (const [name, p] of Object.entries(JSON.parse(stored))) {
          const tool = this.tools.get(name);
          if (tool) {
            if (p.enabled !== undefined) tool.enabled = p.enabled;
            if (p.autoApprove !== undefined) tool.autoApprove = p.autoApprove;
          }
        }
      }
    } catch (_) {}
  },

  getCount() {
    let count = 0;
    for (const [, tool] of this.tools) { if (tool.enabled) count++; }
    return count;
  }
};

// ── Provider Normalizer ──────────────────────────────────────────────────

export const ProviderNormalizer = {
  modelCapabilities: {},

  normalizeToolCalls(rawToolCalls) {
    if (!rawToolCalls || !Array.isArray(rawToolCalls)) return [];
    return rawToolCalls.map((tc, index) => ({
      id: tc.id || `tool_call_${Date.now()}_${index}`,
      name: tc.function?.name || tc.name || '',
      arguments: this._parseArguments(tc.function?.arguments || tc.arguments || '{}')
    }));
  },

  _parseArguments(args) {
    if (typeof args === 'object' && args !== null) return args;
    try { return JSON.parse(args); } catch (_) { return {}; }
  },

  isToolCallFinishReason(reason) {
    return reason === 'tool_calls' || reason === 'tool';
  },

  getModelCapability(model) { return this.modelCapabilities[model] || null; },
  setModelCapability(model, cap) { this.modelCapabilities[model] = cap; }
};

// ── Tool Call Execution Engine ───────────────────────────────────────────

export const ToolEngine = {
  MAX_ROUNDS: 5,
  toolCallingEnabled: false,
  builtinHandlers: {},

  registerBuiltin(name, fn) { this.builtinHandlers[name] = fn; },

  async dispatch(toolCalls, assistantMsgEl) {
    const results = [];
    for (const tc of toolCalls) {
      const tool = ToolRegistry.get(tc.name);
      if (!tool) {
        results.push({ tool_call_id: tc.id, name: tc.name, content: `Error: Unknown tool "${tc.name}"` });
        this._renderToolCard(assistantMsgEl, tc, null, `Unknown tool "${tc.name}"`);
        continue;
      }

      let approved = tool.autoApprove;
      if (!approved) {
        approved = await this._requestApproval(assistantMsgEl, tc, tool);
        if (approved === 'always') {
          ToolRegistry.setAutoApprove(tc.name, true);
          approved = true;
        }
      }

      if (!approved) {
        results.push({ tool_call_id: tc.id, name: tc.name, content: 'Tool call denied by user.' });
        this._renderToolCard(assistantMsgEl, tc, null, 'Tool call denied by user.');
        continue;
      }

      try {
        const result = await this.callTool(tool, tc.arguments);
        const resultStr = typeof result === 'string' ? result : JSON.stringify(result, null, 2);
        results.push({ tool_call_id: tc.id, name: tc.name, content: resultStr });
        this._renderToolCard(assistantMsgEl, tc, resultStr, null);
      } catch (err) {
        const errMsg = `Error running ${tc.name}: ${err.message}`;
        results.push({ tool_call_id: tc.id, name: tc.name, content: errMsg });
        this._renderToolCard(assistantMsgEl, tc, null, errMsg);
      }
    }
    return results;
  },

  async callTool(tool, args) {
    const handler = tool.handler;
    if (!handler) throw new Error('Tool has no handler defined');
    switch (handler.type) {
      case 'http':    return this._runHttp(handler, args);
      case 'graphql': return this._runGraphQL(handler, args);
      case 'builtin': return this._runBuiltin(handler, args);
      default:        throw new Error(`Unknown handler type: ${handler.type}`);
    }
  },

  async _runHttp(handler, args) {
    let url = handler.url;
    for (const [key, value] of Object.entries(args)) {
      url = url.replaceAll(`{{${key}}}`, encodeURIComponent(String(value)));
    }
    const options = { method: handler.method || 'GET' };
    if (handler.method === 'POST' && handler.body) {
      let body = JSON.stringify(handler.body);
      for (const [key, value] of Object.entries(args)) {
        body = body.replaceAll(`{{${key}}}`, String(value));
      }
      options.headers = { 'Content-Type': 'application/json' };
      options.body = body;
    }
    const res = await fetch(url, options);
    if (!res.ok) throw new Error(`HTTP ${res.status} ${res.statusText}`);
    return this._applyResponseMapping(await res.json(), handler.responseMapping, args);
  },

  async _runGraphQL(handler, args) {
    let query = handler.query;
    for (const [key, value] of Object.entries(args)) {
      query = query.replaceAll(`{{${key}}}`, String(value));
    }
    const res = await fetch(handler.url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ query })
    });
    if (!res.ok) throw new Error(`GraphQL HTTP ${res.status}`);
    const data = await res.json();
    if (data.errors?.length > 0) throw new Error(`GraphQL: ${data.errors[0].message}`);
    return this._applyResponseMapping(data.data, handler.responseMapping, args);
  },

  async _runBuiltin(handler, args) {
    const fn = this.builtinHandlers[handler.name];
    if (!fn) throw new Error(`No builtin handler for "${handler.name}"`);
    return fn(args);
  },

  _applyResponseMapping(data, mapping, args) {
    if (!mapping) return JSON.stringify(data, null, 2);
    let result = data;
    if (mapping.path) {
      for (const segment of mapping.path.split('.')) {
        const arrMatch = segment.match(/^(\w+)\[(\d+)\]$/);
        if (arrMatch) { result = result?.[arrMatch[1]]?.[parseInt(arrMatch[2])]; }
        else { result = result?.[segment]; }
        if (result == null) return 'No data found at the specified path.';
      }
    }
    if (mapping.template) {
      let output = mapping.template;
      const allVars = { ...args, ...(typeof result === 'object' ? result : {}) };
      for (const [key, value] of Object.entries(allVars)) {
        output = output.replaceAll(`{{${key}}}`, value != null ? String(value) : '\u2014');
      }
      output = output.replace(/\{\{([^}]+)\}\}/g, (match, path) => {
        let val = result;
        for (const seg of path.split('.')) { val = val?.[seg]; }
        return val != null ? String(val) : '\u2014';
      });
      return output;
    }
    return typeof result === 'string' ? result : JSON.stringify(result, null, 2);
  },

  _renderToolCard(msgEl, toolCall, result, error) {
    if (!msgEl) return;
    const card = document.createElement('div');
    card.className = 'tool-call-card';
    const statusColor = error ? '#ff6b6b' : '#00d4ff';

    const header = document.createElement('div');
    header.className = 'tool-call-header';
    header.onclick = function() { this.nextElementSibling.classList.toggle('collapsed'); };
    const nameSpan = document.createElement('span');
    nameSpan.className = 'tool-name';
    nameSpan.textContent = toolCall.name;
    const statusSpan = document.createElement('span');
    statusSpan.className = 'tool-status';
    statusSpan.style.color = statusColor;
    statusSpan.textContent = error ? 'Error' : 'Done';
    header.appendChild(nameSpan);
    header.appendChild(statusSpan);

    const body = document.createElement('div');
    body.className = 'tool-call-body';
    const argsLabel = document.createElement('div');
    argsLabel.style.cssText = 'color:#888;margin-bottom:4px;';
    argsLabel.textContent = 'Arguments:';
    const argsDiv = document.createElement('div');
    argsDiv.className = 'tool-call-args';
    argsDiv.textContent = JSON.stringify(toolCall.arguments, null, 2);
    const resultLabel = document.createElement('div');
    resultLabel.style.cssText = 'color:#888;margin:4px 0;';
    resultLabel.textContent = error ? 'Error:' : 'Result:';
    const resultDiv = document.createElement('div');
    resultDiv.className = 'tool-call-result';
    if (error) resultDiv.style.color = '#ff6b6b';
    resultDiv.textContent = error || result || '';
    body.appendChild(argsLabel);
    body.appendChild(argsDiv);
    body.appendChild(resultLabel);
    body.appendChild(resultDiv);

    card.appendChild(header);
    card.appendChild(body);

    const directChild = Array.from(msgEl.children).find(el =>
      el.classList.contains('response-meta') || el.classList.contains('msg-actions')
    );
    if (directChild) {
      msgEl.insertBefore(card, directChild);
    } else {
      const contentEl = msgEl.querySelector('.message-content');
      if (contentEl) { contentEl.after(card); } else { msgEl.appendChild(card); }
    }
  },

  _requestApproval(msgEl, toolCall, tool) {
    return new Promise(resolve => {
      const card = document.createElement('div');
      card.className = 'tool-call-card';

      const header = document.createElement('div');
      header.className = 'tool-call-header';
      const nameSpan = document.createElement('span');
      nameSpan.className = 'tool-name';
      nameSpan.textContent = toolCall.name;
      const statusSpan = document.createElement('span');
      statusSpan.className = 'tool-status';
      statusSpan.style.color = '#FF9E00';
      statusSpan.textContent = 'Awaiting approval';
      header.appendChild(nameSpan);
      header.appendChild(statusSpan);

      const body = document.createElement('div');
      body.className = 'tool-call-body';
      const argsLabel = document.createElement('div');
      argsLabel.style.cssText = 'color:#888;margin-bottom:4px;';
      argsLabel.textContent = 'Arguments:';
      const argsDiv = document.createElement('div');
      argsDiv.className = 'tool-call-args';
      argsDiv.textContent = JSON.stringify(toolCall.arguments, null, 2);
      body.appendChild(argsLabel);
      body.appendChild(argsDiv);

      const btns = document.createElement('div');
      btns.className = 'tool-approval-btns';
      const runBtn = document.createElement('button');
      runBtn.className = 'tool-btn-execute';
      runBtn.textContent = 'Execute';
      const denyBtn = document.createElement('button');
      denyBtn.className = 'tool-btn-deny';
      denyBtn.textContent = 'Deny';
      const alwaysBtn = document.createElement('button');
      alwaysBtn.className = 'tool-btn-always';
      alwaysBtn.textContent = 'Always Allow';
      btns.appendChild(runBtn);
      btns.appendChild(denyBtn);
      btns.appendChild(alwaysBtn);

      card.appendChild(header);
      card.appendChild(body);
      card.appendChild(btns);

      const resolveWith = (val, label, color) => {
        btns.remove();
        statusSpan.textContent = label;
        statusSpan.style.color = color;
        resolve(val);
      };
      runBtn.onclick = () => resolveWith(true, 'Running...', '#00d4ff');
      denyBtn.onclick = () => resolveWith(false, 'Denied', '#ff6b6b');
      alwaysBtn.onclick = () => resolveWith('always', 'Running (always allowed)', '#00d4ff');

      const contentEl = msgEl.querySelector('.message-content');
      if (contentEl) { contentEl.after(card); } else { msgEl.appendChild(card); }
      document.getElementById('chatContainer').scrollTop = document.getElementById('chatContainer').scrollHeight;
    });
  }
};

// ── Prompt-Based Tool Call Fallback ──────────────────────────────────────

export const ToolCallFallback = {
  TOOL_CALL_REGEX: /<tool_call>\s*(\{[\s\S]*?\})\s*<\/tool_call>/g,

  buildSystemPromptSuffix() {
    const descriptions = ToolRegistry.getToolDescriptionsForPrompt();
    if (!descriptions) return '';
    return `\n\n## Available Tools\n\nYou have access to the following tools. To call a tool, output EXACTLY this format:\n\n<tool_call>\n{"name": "tool_name", "arguments": {"param": "value"}}\n</tool_call>\n\nWait for the tool result before continuing. You may call multiple tools by outputting multiple <tool_call> blocks.\n\nTools:\n${descriptions}`;
  },

  extractToolCalls(responseText) {
    const calls = [];
    this.TOOL_CALL_REGEX.lastIndex = 0;
    let match;
    while ((match = this.TOOL_CALL_REGEX.exec(responseText)) !== null) {
      try {
        const parsed = JSON.parse(match[1]);
        if (parsed.name) {
          calls.push({
            id: `tool_prompt_${Date.now()}_${calls.length}`,
            name: parsed.name,
            arguments: parsed.arguments || {}
          });
        }
      } catch (_) {}
    }
    return calls;
  },

  hasToolCalls(responseText) {
    this.TOOL_CALL_REGEX.lastIndex = 0;
    return this.TOOL_CALL_REGEX.test(responseText);
  },

  stripToolCalls(responseText) {
    return responseText.replace(/<tool_call>[\s\S]*?<\/tool_call>/g, '').trim();
  }
};

// ── Register Built-in Tools ──────────────────────────────────────────────

export async function registerBuiltinTools() {
  try {
    const { register } = await import('../tools/demo-tools.js');
    register(ToolRegistry, ToolEngine);
  } catch (e) {
    console.warn('Failed to load demo tools:', e);
  }
  ToolRegistry.restoreManifests();
  ToolRegistry.restorePrefs();
}

// ── Tool Calling Settings UI ─────────────────────────────────────────────

export function updateToolsIndicator() {
  const indicator = document.getElementById('toolsIndicator');
  const count = document.getElementById('toolsCount');
  if (!indicator || !count) return;
  const activeCount = ToolRegistry.getCount();
  count.textContent = activeCount;
  if (ToolEngine.toolCallingEnabled && activeCount > 0) {
    indicator.className = 'tools-indicator active';
    indicator.title = `${activeCount} tool${activeCount !== 1 ? 's' : ''} active`;
  } else {
    indicator.className = 'tools-indicator inactive';
    indicator.title = 'Tool calling disabled';
  }
}

export function renderToolList() {
  const container = document.getElementById('toolListContainer');
  if (!container) return;
  container.innerHTML = '';
  for (const [name, tool] of ToolRegistry.tools) {
    const item = document.createElement('div');
    item.className = 'tool-list-item';

    const checkbox = document.createElement('input');
    checkbox.type = 'checkbox';
    checkbox.checked = tool.enabled;
    checkbox.dataset.toolName = name;
    checkbox.dataset.action = 'toggle-enabled';

    const nameSpan = document.createElement('span');
    nameSpan.className = 'tool-item-name';
    nameSpan.title = tool.description;
    nameSpan.textContent = name;

    const approvalBadge = document.createElement('span');
    approvalBadge.className = `tool-badge ${tool.autoApprove ? 'tool-badge-auto' : 'tool-badge-ask'} clickable`;
    approvalBadge.dataset.toolName = name;
    approvalBadge.dataset.action = 'toggle-approval';
    approvalBadge.title = tool.autoApprove ? 'Click to require approval' : 'Click to auto-approve';
    approvalBadge.textContent = tool.autoApprove ? 'auto' : 'ask';

    const sourceBadge = document.createElement('span');
    sourceBadge.className = tool.handler?.type === 'builtin' ? 'tool-badge tool-badge-builtin' : 'tool-badge tool-badge-manifest';
    sourceBadge.textContent = tool.handler?.type === 'builtin' ? 'builtin' : 'manifest';

    item.appendChild(checkbox);
    item.appendChild(nameSpan);
    item.appendChild(approvalBadge);
    item.appendChild(sourceBadge);

    if (tool.handler?.type !== 'builtin') {
      const removeBtn = document.createElement('button');
      removeBtn.className = 'btn-small btn-danger';
      removeBtn.style.cssText = 'padding:2px 6px;font-size:10px;';
      removeBtn.dataset.toolName = name;
      removeBtn.dataset.action = 'remove-tool';
      removeBtn.textContent = '\u2715';
      item.appendChild(removeBtn);
    }

    container.appendChild(item);
  }
}

export function toggleToolCalling(enabled) {
  ToolEngine.toolCallingEnabled = enabled;
  localStorage.setItem('local-ai-chat-tools-enabled', enabled ? '1' : '0');
  updateToolsIndicator();
  renderToolList();
}

export function toggleToolEnabled(name, enabled) {
  ToolRegistry.setEnabled(name, enabled);
  updateToolsIndicator();
}

export function toggleToolApproval(name) {
  const tool = ToolRegistry.get(name);
  if (tool) { ToolRegistry.setAutoApprove(name, !tool.autoApprove); renderToolList(); }
}

export function removeManifestTool(name) {
  ToolRegistry.unregister(name);
  ToolRegistry.persistManifests();
  renderToolList();
  updateToolsIndicator();
}

export async function promptAddToolFromURL() {
  const url = prompt('Enter URL to a tool manifest JSON file:');
  if (!url) return;
  const ok = await ToolRegistry.loadFromURL(url);
  if (ok) { renderToolList(); updateToolsIndicator(); }
  else { alert('Failed to load tool manifest from URL.'); }
}

export function promptPasteToolJSON() {
  const json = prompt('Paste tool manifest JSON:');
  if (!json) return;
  const ok = ToolRegistry.loadFromJSON(json);
  if (ok) { renderToolList(); updateToolsIndicator(); }
  else { alert('Invalid JSON. Expected a tool manifest object or array.'); }
}

export function updateMaxToolRounds() {
  const slider = document.getElementById('maxToolRoundsSlider');
  const display = document.getElementById('maxToolRoundsValue');
  if (slider && display) {
    display.textContent = slider.value;
    ToolEngine.MAX_ROUNDS = parseInt(slider.value);
  }
}

export function restoreToolCallingState() {
  const enabled = localStorage.getItem('local-ai-chat-tools-enabled') === '1';
  ToolEngine.toolCallingEnabled = enabled;
  const toggle = document.getElementById('toolCallingToggle');
  if (toggle) toggle.checked = enabled;
  updateToolsIndicator();
  renderToolList();
}
