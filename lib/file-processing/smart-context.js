/**
 * Smart file context building for LLM prompts.
 */
import { FILE_TYPES, TYPE_LABELS } from './file-types.js';

export function detectStatisticalColumns(headers) {
  const find = (pats) => headers.find(h => pats.some(p => p.test(h.trim())));
  return {
    fcCol:   find([/log2.*fold/i, /^log2fc$/i, /^lfc$/i, /^logfc$/i, /log.*fold.*change/i]) || find([/fold.*change/i]),
    padjCol: find([/^padj$/i, /p[\._-]adj/i, /adjusted.*p/i, /^fdr$/i, /^q[\._]?val/i, /^bh$/i]),
    pCol:    find([/^p[\._-]?value$/i, /^pval$/i, /^p$/i]),
    geneCol: find([/^gene[\._]?name$/i, /^gene[\._]?symbol$/i, /^symbol$/i, /^gene$/i, /^id$/i, /^ensembl/i, /^feature/i, /^name$/i]) || headers[0],
    descCol: find([/^description$/i, /^desc$/i]),
    exprCol: find([/^basemean$/i, /average.*log2.*express/i, /^avg.*expr/i, /^mean.*expr/i])
  };
}

export function buildSmartFileContext(fileObj, charBudget) {
  if (!fileObj.parsed) {
    return `--- File: ${fileObj.name} ---\n${fileObj.content.slice(0, charBudget)}\n--- End: ${fileObj.name} ---`;
  }
  const { headers, rows } = fileObj.parsed;
  const m = fileObj.parsed._meta;
  let metaHeader = '';
  if (m && m.fileType !== FILE_TYPES.TABULAR_DATA) {
    const parts = [`[${m.fileTypeLabel}]`];
    if (m.originalRowCount !== rows.length || m.originalColCount !== headers.length)
      parts.push(`Processed: ${m.originalRowCount.toLocaleString()} \u2192 ${rows.length.toLocaleString()} rows | ${m.originalColCount} \u2192 ${headers.length} columns`);
    metaHeader = parts.join(' | ') + '\n';
  }
  const { fcCol, padjCol, pCol, geneCol, descCol, exprCol } = detectStatisticalColumns(headers);
  const toNum = v => parseFloat(v);
  const valid = v => v !== '' && v !== 'NA' && v !== 'na' && v !== 'NaN' && !isNaN(toNum(v));

  if (m && m.studyContext) {
    return `--- File: ${fileObj.name} [Study Design] ---\n${m.studyContext.contextSummary}\n--- End: ${fileObj.name} ---`;
  }

  if (!fcCol && !padjCol) {
    const maxRows = Math.max(10, Math.floor(charBudget / (headers.length * 12)));
    const shown = Math.min(maxRows, rows.length);
    const lines = [headers.join('\t'), ...rows.slice(0, shown).map(r => headers.map(h => r[h]).join('\t'))];
    return `--- File: ${fileObj.name} (${rows.length} rows, first ${shown} shown) ---\n${metaHeader}${lines.join('\n')}\n--- End: ${fileObj.name} ---`;
  }

  // Statistical data — determine significant rows
  let sigRows, sigLabel;
  const padjSig = padjCol ? rows.filter(r => valid(r[padjCol]) && toNum(r[padjCol]) < 0.05) : [];
  if (padjSig.length > 0) {
    sigRows = padjSig;
    sigLabel = `Significant (padj<0.05): ${sigRows.length}`;
  } else if (pCol) {
    const pSig = rows.filter(r => valid(r[pCol]) && toNum(r[pCol]) < 0.05);
    if (pSig.length > 0) {
      sigRows = pSig;
      sigLabel = `NOTE: 0 rows reached adjusted significance (padj<0.05). Showing ${pSig.length} rows with raw p-value<0.05 instead`;
    } else {
      sigRows = fcCol ? rows.filter(r => valid(r[fcCol])).sort((a, b) => Math.abs(toNum(b[fcCol])) - Math.abs(toNum(a[fcCol]))).slice(0, 200) : rows.slice(0, 200);
      sigLabel = `NOTE: 0 rows reached significance. Showing top ${sigRows.length} by |fold-change|`;
    }
  } else if (padjCol) {
    sigRows = fcCol ? rows.filter(r => valid(r[fcCol])).sort((a, b) => Math.abs(toNum(b[fcCol])) - Math.abs(toNum(a[fcCol]))).slice(0, 200) : rows.slice(0, 200);
    sigLabel = `NOTE: 0 rows reached adjusted significance. Showing top ${sigRows.length} by |fold-change|`;
  } else {
    sigRows = rows;
    sigLabel = `All ${rows.length} rows (no significance column detected)`;
  }

  let upRows = [], downRows = [];
  if (fcCol) {
    const withFC = sigRows.filter(r => valid(r[fcCol]));
    upRows   = withFC.filter(r => toNum(r[fcCol]) > 0).sort((a, b) => toNum(b[fcCol]) - toNum(a[fcCol]));
    downRows = withFC.filter(r => toNum(r[fcCol]) < 0).sort((a, b) => toNum(a[fcCol]) - toNum(b[fcCol]));
  }

  const dispCols = [geneCol, descCol, fcCol, padjCol || pCol, exprCol].filter(Boolean);
  const fmtVal = (v, col) => {
    if (!v && v !== 0) return '';
    const n = toNum(v);
    if (isNaN(n)) return (v || '').slice(0, 60);
    return (col === padjCol || col === pCol) ? n.toExponential(2) : n.toFixed(3);
  };
  const fmtRow = r => dispCols.map(c => fmtVal(r[c], c)).join('\t');

  const header = [
    `=== ${fileObj.name} ===`,
    `Total: ${rows.length} rows | ${sigLabel}` +
      (fcCol ? ` | Up: ${upRows.length} | Down: ${downRows.length}` : ''),
    `Columns: ${dispCols.join(', ')}`
  ].join('\n');

  const colHdr = dispCols.join('\t');
  let body = '';
  if (fcCol) {
    body = `\nUpregulated (${upRows.length}):\n${colHdr}\n` + upRows.map(fmtRow).join('\n')
         + `\n\nDownregulated (${downRows.length}):\n${colHdr}\n` + downRows.map(fmtRow).join('\n');
  } else {
    body = `\nRows (${sigRows.length}):\n${colHdr}\n` + sigRows.map(fmtRow).join('\n');
  }

  const fullOutput = metaHeader + header + body;
  if (fullOutput.length <= charBudget) return fullOutput;

  const maxRows = Math.floor(charBudget / (dispCols.length * 15));
  const upLimit = Math.min(upRows.length, Math.ceil(maxRows / 2));
  const dnLimit = Math.min(downRows.length, maxRows - upLimit);
  body = `\nUpregulated (showing ${upLimit} of ${upRows.length}):\n${colHdr}\n` + upRows.slice(0, upLimit).map(fmtRow).join('\n')
       + `\n\nDownregulated (showing ${dnLimit} of ${downRows.length}):\n${colHdr}\n` + downRows.slice(0, dnLimit).map(fmtRow).join('\n');

  return metaHeader + header + body;
}
