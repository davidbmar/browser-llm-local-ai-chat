/**
 * generate() — uses InferenceClient.stream() with tool calling support.
 * Supports both native tool calls (via API) and prompt-based fallback.
 */

import { InferenceClient } from '../lib/inference/inference-client.js';
import { ProviderRegistry } from '../lib/inference/provider-registry.js';
import {
  conversationHistory, selectedModelId, isGenerating, setIsGenerating,
  addMessage, addMessageActions, renderMarkdown,
  updateContextCount, updateMemoryStats
} from './chat.js';
import { COMPACT_SYSTEM_PROMPT } from './system-prompt.js';
import { buildSmartFileContext } from '../lib/file-processing/smart-context.js';
import { recordModelPerformance, getEstimatedTime } from './model-performance.js';
import {
  ToolEngine, ToolRegistry, ToolCallFallback, ProviderNormalizer
} from './tool-calling.js';

// Module-level references set by app.js
let _settingsStore = null;
let _attachedFiles = [];
let _activeStudyContext = null;
let _fileChipLabel = () => '';

export function initGenerate(settingsStore, getAttachedFiles, getActiveStudyContext, fileChipLabel) {
  _settingsStore = settingsStore;
  _attachedFiles = getAttachedFiles;
  _activeStudyContext = getActiveStudyContext;
  _fileChipLabel = fileChipLabel;
}

function updateEstimatedTimeDisplay() {
  const el = document.getElementById('estimatedTime');
  if (!el) return;
  const est = getEstimatedTime(selectedModelId);
  el.textContent = est !== null ? est + 's' : '-';
}

export { updateEstimatedTimeDisplay };

export async function generate(retryText) {
  if (!selectedModelId || isGenerating) return;

  const isRetry = typeof retryText === 'string';
  const promptEl = document.getElementById('prompt');
  const sendBtn  = document.getElementById('sendBtn');
  const userText = isRetry ? retryText : promptEl.value.trim();
  const attachedFiles = isRetry ? [] : _attachedFiles();
  const activeStudyContext = _activeStudyContext();

  if (!userText && attachedFiles.length === 0) return;

  setIsGenerating(true);
  sendBtn.disabled = true;
  if (!isRetry) promptEl.value = '';

  const FILE_CHAR_BUDGET = 200000;
  const perFile = attachedFiles.length > 0
    ? Math.floor(FILE_CHAR_BUDGET / attachedFiles.length)
    : 0;

  let modelContent = userText;
  if (attachedFiles.length > 0) {
    const fileContext = attachedFiles.map(f => buildSmartFileContext(f, perFile)).join('\n\n');
    modelContent = userText ? `${fileContext}\n\n${userText}` : fileContext;
  }

  let displayText = userText || '(no message)';
  if (attachedFiles.length > 0) {
    const names = attachedFiles.map(f => `\u{1F4CE} ${f.name} (${_fileChipLabel(f)})`).join('  ');
    displayText = userText ? `${names}\n\n${userText}` : names;
  }

  if (!isRetry) addMessage('user', displayText);
  const assistantMsg = addMessage('assistant', '');
  const contentEl = assistantMsg.querySelector('.message-content');
  const estTime = getEstimatedTime(selectedModelId);
  const thinkingLabel = estTime !== null
    ? `Thinking... (~${estTime}s estimated)`
    : 'Thinking...';
  // Note: innerHTML used here with hardcoded static markup only (no user content)
  contentEl.innerHTML = `<div class="thinking-indicator"><span class="thinking-spinner"></span><span class="thinking-text">${thinkingLabel}</span></div>`;

  try {
    if (!isRetry) {
      const historyText = userText || `[Files: ${attachedFiles.map(f => f.name).join(', ')}]`;
      conversationHistory.push({ role: 'user', content: historyText });
    }

    const maxHistory = _settingsStore.get('maxHistory');
    while (conversationHistory.length > maxHistory) {
      conversationHistory.shift();
    }
    const systemPrompt = _settingsStore.get('systemPrompt');
    updateContextCount();
    updateMemoryStats(systemPrompt);

    // In-browser models have small context windows (2048 tokens).
    // Use a compact system prompt and limit history to avoid OOM crashes.
    const isInBrowser = _settingsStore.get('activeProviderId') === 'in-browser';
    let effectiveSystemPrompt = isInBrowser ? COMPACT_SYSTEM_PROMPT : systemPrompt;

    if (isInBrowser) {
      // Keep only the last 2 exchanges to fit in the small context window
      while (conversationHistory.length > 4) {
        conversationHistory.shift();
      }
    }

    if (activeStudyContext) {
      effectiveSystemPrompt += '\n\n## Study Context\n' + activeStudyContext.contextSummary
        + '\nUse this context to ground your analysis of the attached data.';
    }

    // Determine tool calling mode
    const toolsActive = ToolEngine.toolCallingEnabled && ToolRegistry.getCount() > 0;
    const modelCapability = ProviderNormalizer.getModelCapability(selectedModelId);
    let usePromptFallback = modelCapability === 'prompt';

    if (toolsActive && usePromptFallback) {
      effectiveSystemPrompt += ToolCallFallback.buildSystemPromptSuffix();
    }

    const messages = [
      { role: 'system', content: effectiveSystemPrompt },
      ...conversationHistory.slice(0, -1),
      { role: 'user', content: modelContent }
    ];

    // Build InferenceClient from current provider
    const providerId = _settingsStore.get('activeProviderId');
    const provider = ProviderRegistry.get(providerId);
    const baseUrl = _settingsStore.getEffectiveBaseUrl(providerId);
    const apiKey = _settingsStore.getProvider(providerId)?.apiKey;
    const client = isInBrowser ? null : new InferenceClient(provider, baseUrl, apiKey);

    // ── Tool call loop ──
    let toolRound = 0;
    let fullResponse = '';
    let firstToken = true;
    const startTime = performance.now();
    let completionTokens = 0;
    const chatContainer = document.getElementById('chatContainer');

    while (true) {
      // Build tools list for the request
      const activeTools = toolsActive ? ToolRegistry.getActiveTools() : [];
      const requestTools = (activeTools.length > 0 && !usePromptFallback)
        ? activeTools : undefined;

      // Update thinking indicator for tool rounds
      if (toolRound > 0) {
        const thinkingEl = contentEl.querySelector('.thinking-indicator');
        if (!thinkingEl) {
          const spinner = document.createElement('div');
          spinner.className = 'thinking-indicator';
          const spinnerIcon = document.createElement('span');
          spinnerIcon.className = 'thinking-spinner';
          const spinnerText = document.createElement('span');
          spinnerText.className = 'thinking-text';
          spinnerText.textContent = 'Processing tool results...';
          spinner.appendChild(spinnerIcon);
          spinner.appendChild(spinnerText);
          contentEl.appendChild(spinner);
        } else {
          thinkingEl.querySelector('.thinking-text').textContent = 'Processing tool results...';
        }
      }

      // Stream the response
      let chunkResponse = '';
      let nativeToolCalls = [];
      let finishReason = null;
      let streamError = null;

      // Choose streaming source: in-browser provider streams directly, others go through InferenceClient
      // Cap maxTokens for in-browser to reduce memory pressure (small models, small context)
      const maxTokens = isInBrowser
        ? Math.min(_settingsStore.get('maxTokens'), 512)
        : _settingsStore.get('maxTokens');

      const streamSource = isInBrowser
        ? provider.stream({
            model: selectedModelId,
            messages,
            temperature: _settingsStore.get('temperature'),
            maxTokens,
            topP: _settingsStore.get('topP')
          })
        : client.stream({
            model: selectedModelId,
            messages,
            temperature: _settingsStore.get('temperature'),
            maxTokens,
            topP: _settingsStore.get('topP'),
            tools: requestTools
          });

      try {
        for await (const chunk of streamSource) {
          if (chunk.content) {
            if (firstToken) {
              contentEl.textContent = '';
              firstToken = false;
            }
            chunkResponse += chunk.content;
            fullResponse += chunk.content;
            contentEl.textContent = fullResponse;
          }

          // Accumulate native tool call deltas from streaming
          if (chunk.toolCallDeltas) {
            for (const tc of chunk.toolCallDeltas) {
              const idx = tc.index ?? nativeToolCalls.length;
              if (!nativeToolCalls[idx]) {
                nativeToolCalls[idx] = { id: tc.id || '', function: { name: '', arguments: '' } };
              }
              if (tc.id) nativeToolCalls[idx].id = tc.id;
              if (tc.function?.name) nativeToolCalls[idx].function.name += tc.function.name;
              if (tc.function?.arguments) nativeToolCalls[idx].function.arguments += tc.function.arguments;
            }
          }

          if (chunk.finishReason) finishReason = chunk.finishReason;
          if (chunk.usage?.completion_tokens) {
            completionTokens = chunk.usage.completion_tokens;
          }
          chatContainer.scrollTop = chatContainer.scrollHeight;
          if (chunk.done) break;
        }
      } catch (err) {
        // If tools caused the error on first try, fall back to prompt mode
        if (requestTools && toolRound === 0) {
          ProviderNormalizer.setModelCapability(selectedModelId, 'prompt');
          usePromptFallback = true;
          messages[0].content += ToolCallFallback.buildSystemPromptSuffix();
          continue;
        }
        throw err;
      }

      // Determine if tool calls were made
      let toolCalls = [];

      if (nativeToolCalls.length > 0 && ProviderNormalizer.isToolCallFinishReason(finishReason)) {
        toolCalls = ProviderNormalizer.normalizeToolCalls(nativeToolCalls);
        if (modelCapability !== 'native') {
          ProviderNormalizer.setModelCapability(selectedModelId, 'native');
        }
      } else if (toolsActive && ToolCallFallback.hasToolCalls(chunkResponse)) {
        toolCalls = ToolCallFallback.extractToolCalls(chunkResponse);
        if (modelCapability !== 'prompt') {
          ProviderNormalizer.setModelCapability(selectedModelId, 'prompt');
        }
        fullResponse = ToolCallFallback.stripToolCalls(fullResponse);
        contentEl.textContent = fullResponse;
      }

      // If no tool calls or reached max rounds, we're done
      if (toolCalls.length === 0 || toolRound >= ToolEngine.MAX_ROUNDS) {
        if (toolRound >= ToolEngine.MAX_ROUNDS && toolCalls.length > 0) {
          fullResponse += '\n\n*[Tool call limit reached]*';
          contentEl.textContent = fullResponse;
        }
        break;
      }

      // Execute tool calls
      toolRound++;
      const thinkingEl = contentEl.querySelector('.thinking-indicator');
      if (thinkingEl) thinkingEl.remove();

      const toolSpinner = document.createElement('div');
      toolSpinner.className = 'thinking-indicator';
      const toolSpinnerIcon = document.createElement('span');
      toolSpinnerIcon.className = 'thinking-spinner';
      const toolSpinnerText = document.createElement('span');
      toolSpinnerText.className = 'thinking-text';
      toolSpinnerText.textContent = `Calling ${toolCalls.map(tc => tc.name).join(', ')}...`;
      toolSpinner.appendChild(toolSpinnerIcon);
      toolSpinner.appendChild(toolSpinnerText);
      contentEl.appendChild(toolSpinner);
      chatContainer.scrollTop = chatContainer.scrollHeight;

      const toolResults = await ToolEngine.dispatch(toolCalls, assistantMsg);

      const spinner = contentEl.querySelector('.thinking-indicator');
      if (spinner) spinner.remove();

      // Add assistant message with tool calls to conversation
      messages.push({
        role: 'assistant',
        content: chunkResponse || null,
        tool_calls: toolCalls.map(tc => ({
          id: tc.id,
          type: 'function',
          function: { name: tc.name, arguments: JSON.stringify(tc.arguments) }
        }))
      });

      // Add tool results
      for (const result of toolResults) {
        messages.push({
          role: 'tool',
          tool_call_id: result.tool_call_id,
          name: result.name,
          content: result.content
        });
      }

      // Reset for next round
      fullResponse = '';
      firstToken = true;
    }

    if (!completionTokens) {
      completionTokens = Math.round(fullResponse.length / 4);
    }

    const elapsed = (performance.now() - startTime) / 1000;
    const tps = elapsed > 0.1 ? (completionTokens / elapsed).toFixed(1) : '-';
    document.getElementById('decodeSpeed').textContent = tps;
    document.getElementById('tokenCount').textContent  = completionTokens;

    recordModelPerformance(selectedModelId, elapsed, completionTokens, tps);
    updateEstimatedTimeDisplay();

    const timingMeta = {
      model: selectedModelId,
      elapsed: elapsed.toFixed(1),
      tokens: completionTokens,
      tps: tps
    };

    renderMarkdown(contentEl, fullResponse);
    addMessageActions(assistantMsg, fullResponse, timingMeta);

    const metaDiv = document.createElement('div');
    metaDiv.className = 'response-meta';
    const metaParts = [
      { label: 'Model', value: timingMeta.model },
      { label: 'Time', value: timingMeta.elapsed + 's' },
      { label: 'Tokens', value: timingMeta.tokens },
      { label: 'Speed', value: timingMeta.tps + ' tok/s' }
    ];
    metaParts.forEach(({ label, value }) => {
      const span = document.createElement('span');
      span.textContent = `${label}: ${value}`;
      metaDiv.appendChild(span);
    });
    assistantMsg.insertBefore(metaDiv, assistantMsg.querySelector('.msg-actions'));

    conversationHistory.push({ role: 'assistant', content: fullResponse });
    updateContextCount();
    updateMemoryStats(systemPrompt);

  } catch (err) {
    const indicator = contentEl.querySelector('.thinking-indicator');
    if (indicator) indicator.remove();
    contentEl.textContent = `Error: ${err.message}`;
    console.error(err);
  }

  setIsGenerating(false);
  sendBtn.disabled = false;
  promptEl.focus();
}
