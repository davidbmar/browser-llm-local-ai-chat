/**
 * Data cleaning — whitespace trimming, empty row removal.
 */

import { FILE_TYPES } from './file-types.js';

export function cleanFileData(parsed, fileType) {
  const report = { rowsCleaned: 0, corrections: [] };

  // Remove rows where all values are empty
  const origLen = parsed.rows.length;
  parsed.rows = parsed.rows.filter(row => {
    return parsed.headers.some(h => {
      const v = (row[h] || '').trim();
      return v && v !== '-' && v !== 'NA';
    });
  });
  report.rowsCleaned = origLen - parsed.rows.length;

  // Trim whitespace in all cells
  for (const row of parsed.rows) {
    for (const h of parsed.headers) {
      if (row[h] && typeof row[h] === 'string') {
        row[h] = row[h].trim();
      }
    }
  }

  return report;
}
