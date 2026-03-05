/**
 * File type constants and classification.
 */
export const FILE_TYPES = {
  STATISTICAL_RESULTS: 'STATISTICAL_RESULTS',
  TABULAR_DATA:        'TABULAR_DATA',
  METADATA:            'METADATA'
};

export const TYPE_LABELS = {
  STATISTICAL_RESULTS: 'Statistical Results',
  TABULAR_DATA:        'Tabular Data',
  METADATA:            'Metadata'
};

export function classifyFileType(parsed) {
  const hdrs = new Set(parsed.headers.map(h => h.toLowerCase().trim()));

  // Detect statistical results (has p-values and/or fold changes)
  const hasPvalue = [...hdrs].some(h => /p[\._-]?val|padj|p-adj|adjusted.*p|^fdr$|^q[\._]?val/i.test(h));
  const hasFoldChange = [...hdrs].some(h => /fold.*change|log2fc|^lfc$|^logfc$/i.test(h));
  if (hasPvalue || hasFoldChange)
    return FILE_TYPES.STATISTICAL_RESULTS;

  // Small files with 'sample name' are likely metadata
  if (hdrs.has('sample name') && parsed.headers.length <= 8)
    return FILE_TYPES.METADATA;

  return FILE_TYPES.TABULAR_DATA;
}
