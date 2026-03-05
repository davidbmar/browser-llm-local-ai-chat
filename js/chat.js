/**
 * Chat utilities — message display, markdown rendering, message actions.
 */

import { copyRichText, downloadSingleMessage, downloadAsMarkdown, downloadAsPDF, downloadAsRTF } from './export.js';

// Shared mutable state — exported for generate.js and app.js
export let conversationHistory = [];
export let selectedModelId = '';
export let isGenerating = false;

export function setSelectedModelId(id) { selectedModelId = id; }
export function setIsGenerating(val) { isGenerating = val; }
export function resetConversationHistory() { conversationHistory = []; }

export function renderMarkdown(el, raw) {
  // marked.js sanitizes output by default
  el.innerHTML = marked.parse(raw);
}

export function addMessage(role, content) {
  const container = document.getElementById('chatContainer');
  const msg = document.createElement('div');
  msg.className = `message ${role}`;
  msg.dataset.historyIndex = conversationHistory.length;

  const label = document.createElement('div');
  label.className = 'message-label';
  label.textContent = role === 'user' ? 'You' : 'Assistant';

  const contentDiv = document.createElement('div');
  contentDiv.className = 'message-content';

  if (role !== 'assistant' || !content) {
    contentDiv.textContent = content;
  } else {
    renderMarkdown(contentDiv, content);
  }

  msg.appendChild(label);
  msg.appendChild(contentDiv);

  if (role === 'assistant' && content) {
    addMessageActions(msg, content);
  }

  if (role === 'user' && content) {
    addUserMessageActions(msg, content);
  }

  container.appendChild(msg);
  container.scrollTop = container.scrollHeight;
  return msg;
}

export function addMessageActions(msgEl, rawMarkdown, timingMeta) {
  const existing = msgEl.querySelector('.msg-actions');
  if (existing) existing.remove();

  const actions = document.createElement('div');
  actions.className = 'msg-actions';

  const copyBtn = document.createElement('button');
  copyBtn.className = 'msg-action-btn';
  copyBtn.textContent = 'Copy';
  copyBtn.title = 'Copy as rich text (pastes into Google Docs with formatting)';
  copyBtn.onclick = async () => {
    await copyRichText(rawMarkdown, copyBtn);
  };

  const dlWrap = document.createElement('div');
  dlWrap.className = 'download-menu-wrap';

  const dlBtn = document.createElement('button');
  dlBtn.className = 'msg-action-btn';
  const dlArrow = document.createElement('span');
  dlArrow.style.fontSize = '10px';
  dlArrow.textContent = '\u25BE';
  dlBtn.textContent = 'Download ';
  dlBtn.appendChild(dlArrow);
  dlBtn.title = 'Download this response';
  dlBtn.onclick = (e) => {
    e.stopPropagation();
    document.querySelectorAll('.download-menu.open').forEach(m => {
      if (m !== menu) m.classList.remove('open');
    });
    menu.classList.toggle('open');
  };

  const menu = document.createElement('div');
  menu.className = 'download-menu';
  const formats = [
    { label: 'PDF', title: 'Save as PDF via print dialog', fn: () => downloadAsPDF(rawMarkdown, timingMeta, msgEl, selectedModelId) },
    { label: 'Rich Text', title: 'Download as .rtf file', fn: () => downloadAsRTF(rawMarkdown, timingMeta, selectedModelId) },
    { label: 'Markdown', title: 'Download as .md file', fn: () => downloadAsMarkdown(rawMarkdown) },
    { label: 'HTML', title: 'Download as formatted .html file', fn: () => downloadSingleMessage(rawMarkdown, dlBtn, timingMeta, msgEl, selectedModelId) },
  ];
  formats.forEach(({ label, title, fn }) => {
    const item = document.createElement('button');
    item.className = 'download-menu-item';
    item.textContent = label;
    item.title = title;
    item.onclick = (e) => {
      e.stopPropagation();
      menu.classList.remove('open');
      fn();
    };
    menu.appendChild(item);
  });

  dlWrap.appendChild(dlBtn);
  dlWrap.appendChild(menu);

  actions.appendChild(copyBtn);
  actions.appendChild(dlWrap);

  msgEl.appendChild(actions);
}

export function updateContextCount() {
  document.getElementById('contextCount').textContent = conversationHistory.length;
}

export function updateMemoryStats(systemPrompt) {
  const msgCount = document.getElementById('memoryMessageCount');
  const tokEst   = document.getElementById('memoryTokenEstimate');
  if (msgCount) msgCount.textContent = conversationHistory.length;
  if (tokEst) {
    const chars = conversationHistory.reduce((s, m) => s + m.content.length, 0)
                + (systemPrompt || '').length;
    tokEst.textContent = '~' + Math.round(chars / 4);
  }
}

// ── User Message Actions (Edit / Retry) ─────────────────────────────

export function addUserMessageActions(msgEl, text) {
  const existing = msgEl.querySelector('.msg-actions');
  if (existing) existing.remove();

  const actions = document.createElement('div');
  actions.className = 'msg-actions';

  const editBtn = document.createElement('button');
  editBtn.className = 'msg-action-btn';
  editBtn.textContent = 'Edit';
  editBtn.title = 'Edit this message and re-send';
  editBtn.onclick = () => editMessage(msgEl);

  const retryBtn = document.createElement('button');
  retryBtn.className = 'msg-action-btn';
  retryBtn.textContent = 'Retry';
  retryBtn.title = 'Re-send this message for a new response';
  retryBtn.onclick = () => retryMessage(msgEl);

  actions.appendChild(editBtn);
  actions.appendChild(retryBtn);
  msgEl.appendChild(actions);
}

export function editMessage(msgEl) {
  const idx = Number(msgEl.dataset.historyIndex);
  const text = conversationHistory[idx]?.content || '';

  const promptEl = document.getElementById('prompt');
  promptEl.value = text;

  const container = document.getElementById('chatContainer');
  const allMessages = [...container.querySelectorAll('.message')];
  const msgIndex = allMessages.indexOf(msgEl);
  for (let i = allMessages.length - 1; i >= msgIndex; i--) {
    allMessages[i].remove();
  }

  conversationHistory.splice(idx);
  updateContextCount();
  updateMemoryStats();

  promptEl.focus();
}

export async function retryMessage(msgEl) {
  const idx = Number(msgEl.dataset.historyIndex);
  const text = conversationHistory[idx]?.content || '';

  const container = document.getElementById('chatContainer');
  const allMessages = [...container.querySelectorAll('.message')];
  const msgIndex = allMessages.indexOf(msgEl);
  for (let i = allMessages.length - 1; i > msgIndex; i--) {
    allMessages[i].remove();
  }

  conversationHistory.splice(idx + 1);
  updateContextCount();
  updateMemoryStats();

  const { generate } = await import('./generate.js');
  generate(text);
}

// Close download menus when clicking outside
document.addEventListener('click', () => {
  document.querySelectorAll('.download-menu.open').forEach(m => m.classList.remove('open'));
});

export function clearChat(settingsStore) {
  conversationHistory.length = 0;
  updateContextCount();
  updateMemoryStats(settingsStore.get('systemPrompt'));
  const container = document.getElementById('chatContainer');
  container.innerHTML = '';
  addMessage('assistant', 'Chat cleared. Start a new conversation!');
}
