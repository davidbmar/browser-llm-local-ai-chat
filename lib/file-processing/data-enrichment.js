/**
 * Data enrichment — summary statistics, processFileData pipeline.
 */
import { FILE_TYPES, TYPE_LABELS, classifyFileType } from './file-types.js';
import { cleanFileData } from './data-cleaning.js';
import { pruneFileData } from './data-pruning.js';
import { detectStatisticalColumns } from './smart-context.js';
import { extractStudyContext } from './study-context.js';

export function enrichFileData(parsed, fileType) {
  const T = FILE_TYPES;
  const summary = {};
  const warnings = [];

  if (fileType === T.STATISTICAL_RESULTS) {
    const { fcCol, padjCol, pCol } = detectStatisticalColumns(parsed.headers);
    const toNum = v => parseFloat(v);
    const valid = v => v !== '' && v !== 'NA' && !isNaN(toNum(v));

    summary.totalRows = parsed.rows.length;

    if (padjCol) {
      const sig = parsed.rows.filter(r => valid(r[padjCol]) && toNum(r[padjCol]) < 0.05);
      summary.significantRows = sig.length;
      if (sig.length === 0 && pCol) {
        const rawSig = parsed.rows.filter(r => valid(r[pCol]) && toNum(r[pCol]) < 0.05);
        summary.significantByRawP = rawSig.length;
      }
    }

    // Numeric column summaries
    const numericCols = parsed.headers.filter(h => {
      const vals = parsed.rows.slice(0, 20).map(r => parseFloat(r[h]));
      return vals.filter(v => !isNaN(v)).length > 10;
    });
    if (numericCols.length > 0) {
      summary.numericColumns = {};
      for (const col of numericCols.slice(0, 6)) {
        const vals = parsed.rows.map(r => parseFloat(r[col])).filter(v => !isNaN(v));
        if (vals.length > 0) {
          summary.numericColumns[col] = {
            min: Math.min(...vals),
            max: Math.max(...vals),
            mean: vals.reduce((a, b) => a + b, 0) / vals.length
          };
        }
      }
    }
  } else if (fileType === T.METADATA) {
    summary.sampleCount = parsed.rows.length;
    summary.attributes = parsed.headers.filter(h => h.toLowerCase() !== 'sample name');

    // Categorical counts for each attribute
    summary.categoryCounts = {};
    for (const attr of summary.attributes) {
      const counts = {};
      for (const row of parsed.rows) {
        const v = (row[attr] || '').trim();
        if (v) counts[v] = (counts[v] || 0) + 1;
      }
      summary.categoryCounts[attr] = counts;
    }
  } else {
    summary.totalRows = parsed.rows.length;
    summary.columnCount = parsed.headers.length;
  }

  return { summary, warnings };
}

export function processFileData(parsed) {
  const fileType = classifyFileType(parsed);
  const originalRowCount = parsed.rows.length;
  const originalColCount = parsed.headers.length;

  const cleaning = cleanFileData(parsed, fileType);
  const pruning = pruneFileData(parsed, fileType);
  const { summary, warnings } = enrichFileData(parsed, fileType);

  if (cleaning.rowsCleaned > 0)
    warnings.push({ level: 'info', message: `${cleaning.rowsCleaned} empty rows removed` });
  if (pruning.rowsRemoved > 0)
    warnings.push({ level: 'warn', message: `${pruning.rowsRemoved} rows pruned: ${pruning.reason.join('; ')}` });
  if (pruning.columnsRemoved.length > 0)
    warnings.push({ level: 'info', message: `${pruning.columnsRemoved.length} columns removed` });

  parsed._meta = {
    fileType,
    fileTypeLabel: TYPE_LABELS[fileType],
    originalRowCount,
    originalColCount,
    cleaning,
    pruning,
    summary,
    warnings
  };

  if (fileType === FILE_TYPES.METADATA) {
    parsed._meta.studyContext = extractStudyContext(parsed);
  }
}
