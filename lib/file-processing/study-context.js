/**
 * Study context extraction from metadata files.
 */
export function extractStudyContext(parsed) {
  const sampleNamePats = [/^sample[\s_-]*name$/i, /^samplename$/i, /^sample$/i];
  const isSampleCol = h => sampleNamePats.some(p => p.test(h.trim()));
  const attrCols = parsed.headers.filter(h => !isSampleCol(h));
  if (attrCols.length === 0) return null;

  const treatmentPat = /\d+\s*(um|nm|mg|ug|mm|μm|μg)\b|treated|control|dmso|vehicle|shrna|sirna|crispr|inhibitor|agonist|antagonist/i;
  const cellLinePat = /^[A-Z]{1,5}[-]?\d{1,4}[A-Z]?$|^(HeLa|HEK\d*|MCF\d*|U2OS|NIH|CHO|Jurkat|THP|Caco|Calu|BEAS|IMR|WI-?\d+|MDA|SK-?\w+|PC-?\d|DU\d+|LNCaP|PANC|BxPC|AsPC|SW\d+|HCT\d+|RKO|DLD|LoVo|Huh\d|HepG2|SH-SY|BE\(2\)|Kelly|A549|LU\d+|NCI)[-\w]*/i;
  const timePat = /\d+\s*(hr|h|d|day|days|min|mins|wk|wks|week|weeks|month|months)\b/i;

  const treatments = [];
  const cellLines = [];
  const timePoints = [];
  const otherFactors = {};
  let controlGroup = null;
  let totalSamples = parsed.rows.length;

  const controlPat = /^(dmso|vehicle|control|untreated|mock|pbs|media|medium)\b|shrna\s*(luciferase|scrambl|non[-\s]*target)/i;

  for (const col of attrCols) {
    const valueCounts = {};
    for (const row of parsed.rows) {
      const v = (row[col] || '').trim();
      if (v) valueCounts[v] = (valueCounts[v] || 0) + 1;
    }
    const uniqueVals = Object.keys(valueCounts);
    if (uniqueVals.length === 0) continue;

    const allMatch = (pat) => uniqueVals.every(v => pat.test(v));
    const anyMatch = (pat) => uniqueVals.some(v => pat.test(v));

    if (allMatch(timePat)) {
      timePoints.push(...uniqueVals.filter(v => !timePoints.includes(v)));
    } else if (anyMatch(treatmentPat)) {
      for (const v of uniqueVals) {
        if (!treatments.find(t => t.name === v)) {
          treatments.push({ name: v, count: valueCounts[v] });
        }
        if (!controlGroup && controlPat.test(v)) controlGroup = v;
      }
    } else if (uniqueVals.length <= 20 && anyMatch(cellLinePat)) {
      for (const v of uniqueVals) {
        if (!cellLines.includes(v)) cellLines.push(v);
      }
    } else {
      otherFactors[col] = uniqueVals;
    }
  }

  const parts = [`Study design: ${totalSamples} samples`];
  if (cellLines.length > 0)
    parts.push(`across ${cellLines.length} cell line${cellLines.length > 1 ? 's' : ''} (${cellLines.join(', ')})`);
  if (treatments.length > 0)
    parts.push(`with ${treatments.length} treatment condition${treatments.length > 1 ? 's' : ''} (${treatments.map(t => t.name).join(', ')})`);
  if (timePoints.length > 0)
    parts.push(`at ${timePoints.length} time point${timePoints.length > 1 ? 's' : ''} (${timePoints.join(', ')})`);
  if (controlGroup)
    parts.push(`Control group: "${controlGroup}"`);
  for (const [col, vals] of Object.entries(otherFactors))
    parts.push(`${col}: ${vals.join(', ')}`);

  return {
    treatments,
    cellLines,
    timePoints,
    otherFactors,
    totalSamples,
    controlGroup,
    contextSummary: parts.join('. ') + '.'
  };
}
