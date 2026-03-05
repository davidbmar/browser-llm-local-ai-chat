/**
 * parseTabular — parse TSV/CSV text into { headers, rows }.
 */
export function parseTabular(text) {
  const lines = text.trim().split(/\r?\n/).filter(l => l.trim());
  if (lines.length < 2) return null;
  const first  = lines[0];
  const tabs   = (first.match(/\t/g) || []).length;
  const commas = (first.match(/,/g) || []).length;
  const delim  = tabs >= commas ? '\t' : ',';
  const unquote = s => s.trim().replace(/^["']|["']$/g, '');
  const headers = first.split(delim).map(unquote);
  const rows = lines.slice(1).map(line => {
    const vals = line.split(delim).map(unquote);
    const obj = {};
    headers.forEach((h, i) => { obj[h] = vals[i] !== undefined ? vals[i] : ''; });
    return obj;
  });
  return { headers, rows };
}
