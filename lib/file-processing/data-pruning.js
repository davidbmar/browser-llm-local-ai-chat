/**
 * Data pruning — column and row reduction.
 */
import { FILE_TYPES } from './file-types.js';

export function pruneFileData(parsed, fileType) {
  const report = { rowsRemoved: 0, columnsRemoved: [], emptyColumnsRemoved: [], reason: [] };

  // Remove columns that are >95% empty
  const threshold = parsed.rows.length * 0.95;
  const emptyCols = parsed.headers.filter(h => {
    let empty = 0;
    for (const row of parsed.rows) {
      const v = (row[h] || '').trim();
      if (!v || v === '-' || v === 'NA') empty++;
    }
    return empty >= threshold;
  });
  if (emptyCols.length > 0) {
    report.emptyColumnsRemoved = emptyCols;
    report.columnsRemoved = emptyCols;
    parsed.headers = parsed.headers.filter(h => !emptyCols.includes(h));
    for (const row of parsed.rows) {
      for (const col of emptyCols) delete row[col];
    }
    report.reason.push(`Removed ${emptyCols.length} mostly-empty columns`);
  }

  return report;
}
