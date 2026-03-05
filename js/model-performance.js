/**
 * Model performance tracking — localStorage persistence.
 */

let modelPerformance = {};

export function loadModelPerformance() {
  try {
    const stored = localStorage.getItem('local-ai-chat-model-perf');
    if (stored) modelPerformance = JSON.parse(stored);
  } catch (_) { modelPerformance = {}; }
}

export function recordModelPerformance(model, elapsed, tokens, tps) {
  if (!modelPerformance[model]) modelPerformance[model] = [];
  modelPerformance[model].push({ elapsed, tokens, tps: parseFloat(tps), timestamp: Date.now() });
  if (modelPerformance[model].length > 20) {
    modelPerformance[model] = modelPerformance[model].slice(-20);
  }
  try { localStorage.setItem('local-ai-chat-model-perf', JSON.stringify(modelPerformance)); } catch (_) {}
}

export function getEstimatedTime(model) {
  const entries = modelPerformance[model];
  if (!entries || entries.length === 0) return null;
  const avg = entries.reduce((s, e) => s + e.elapsed, 0) / entries.length;
  return Math.round(avg * 10) / 10;
}
