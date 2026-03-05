/**
 * File UI — file attachment, chips, removal, labels.
 */

import { parseTabular } from '../lib/file-processing/parse-tabular.js';
import { processFileData } from '../lib/file-processing/data-enrichment.js';
import { FILE_TYPES } from '../lib/file-processing/file-types.js';
import { detectStatisticalColumns } from '../lib/file-processing/smart-context.js';

let attachedFiles = [];
let activeStudyContext = null;

export function getAttachedFiles() { return attachedFiles; }
export function getActiveStudyContext() { return activeStudyContext; }

export function handleFileSelect(event) {
  const files = Array.from(event.target.files);
  event.target.value = '';
  if (files.length === 0) return;
  files.forEach(file => {
    const reader = new FileReader();
    reader.onload = (e) => {
      const content = e.target.result;
      const fileObj = { name: file.name, content, size: file.size, parsed: null };
      try {
        const parsed = parseTabular(content);
        if (parsed && parsed.headers.length >= 2 && parsed.rows.length > 0) {
          processFileData(parsed);
          fileObj.parsed = parsed;
        }
      } catch (_) { /* non-tabular file */ }
      attachedFiles.push(fileObj);
      if (fileObj.parsed?._meta?.studyContext) activeStudyContext = fileObj.parsed._meta.studyContext;
      renderFileChips();
    };
    reader.onerror = () => alert(`Could not read "${file.name}". Only text-based files are supported.`);
    reader.readAsText(file);
  });
}

export function removeAttachedFile(index) {
  attachedFiles.splice(index, 1);
  activeStudyContext = null;
  for (const f of attachedFiles) {
    if (f.parsed?._meta?.studyContext) { activeStudyContext = f.parsed._meta.studyContext; break; }
  }
  renderFileChips();
}

export function fileChipLabel(f) {
  if (f.parsed) {
    const m = f.parsed._meta;
    if (m && m.studyContext) {
      const sc = m.studyContext;
      const parts = ['Study Design', `${sc.totalSamples} samples`];
      if (sc.cellLines.length > 0) parts.push(`${sc.cellLines.length} cell line${sc.cellLines.length > 1 ? 's' : ''}`);
      if (sc.treatments.length > 0) parts.push(`${sc.treatments.length} treatment${sc.treatments.length > 1 ? 's' : ''}`);
      if (sc.timePoints.length > 0) parts.push(`${sc.timePoints.length} time point${sc.timePoints.length > 1 ? 's' : ''}`);
      return parts.join(' | ');
    }
    if (m && m.fileType !== FILE_TYPES.TABULAR_DATA) {
      const parts = [m.fileTypeLabel];
      const s = m.summary;
      if (s.totalRows != null) {
        parts.push(`${s.totalRows} rows`);
        if (s.significantRows != null && s.significantRows > 0) {
          parts.push(`${s.significantRows} sig`);
        }
      } else if (s.sampleCount != null) {
        parts.push(`${s.sampleCount} samples`);
      }
      return parts.join(' | ');
    }
    const { fcCol, padjCol } = detectStatisticalColumns(f.parsed.headers);
    if (fcCol || padjCol) {
      const toNum = v => parseFloat(v);
      const valid = v => v !== '' && v !== 'NA' && !isNaN(toNum(v));
      const sig = padjCol
        ? f.parsed.rows.filter(r => valid(r[padjCol]) && toNum(r[padjCol]) < 0.05).length
        : '?';
      return `${f.parsed.rows.length} rows, ${sig} sig`;
    }
    return `${f.parsed.rows.length} rows`;
  }
  return formatBytes(f.size);
}

export function formatBytes(bytes) {
  if (bytes < 1024) return `${bytes}B`;
  return `${(bytes / 1024).toFixed(0)}KB`;
}

export function renderFileChips() {
  const area = document.getElementById('fileAttachArea');
  // Clear container safely using DOM methods
  while (area.firstChild) area.removeChild(area.firstChild);
  if (attachedFiles.length === 0) {
    area.classList.remove('has-files');
    return;
  }
  area.classList.add('has-files');
  attachedFiles.forEach((f, i) => {
    const chip = document.createElement('div');
    chip.className = 'file-chip';

    const name = document.createElement('span');
    name.className = 'file-chip-name';
    name.textContent = f.name;
    name.title = f.name;

    const meta = document.createElement('span');
    meta.className = 'file-chip-size';
    meta.textContent = fileChipLabel(f);

    const remove = document.createElement('button');
    remove.className = 'file-chip-remove';
    remove.textContent = '\u00d7';
    remove.title = 'Remove file';
    remove.onclick = () => removeAttachedFile(i);

    chip.appendChild(name);
    chip.appendChild(meta);

    if (f.parsed?._meta?.studyContext) {
      const ctx = document.createElement('span');
      ctx.className = 'file-chip-context';
      ctx.textContent = 'context';
      ctx.title = 'This file provides study context to the LLM';
      chip.appendChild(ctx);
    }

    const fm = f.parsed && f.parsed._meta;
    if (fm && fm.warnings.length > 0) {
      const badge = document.createElement('span');
      badge.className = 'file-chip-badge';
      badge.textContent = fm.warnings.length;
      badge.title = fm.warnings.map(w => w.message).join('\n');
      chip.appendChild(badge);
    }

    chip.appendChild(remove);
    area.appendChild(chip);
  });
}
