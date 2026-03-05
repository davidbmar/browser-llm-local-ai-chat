/**
 * Export functions — download chat, download single message, copy rich text.
 */

import { escapeHTML } from '../lib/utils/escape-html.js';
import { getAttachedFiles, getActiveStudyContext } from './file-ui.js';

function slugify(str) {
  return str.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 25);
}

function generateExportFilename(ext) {
  const ctx = getActiveStudyContext();
  const files = getAttachedFiles();
  const parts = ['chat'];

  if (ctx) {
    const nonControl = ctx.treatments.filter(t => t.name !== ctx.controlGroup);
    if (nonControl.length > 0 && ctx.controlGroup)
      parts.push(slugify(nonControl[0].name) + '-vs-' + slugify(ctx.controlGroup));
    else if (nonControl.length > 0)
      parts.push(slugify(nonControl[0].name));

    const diseaseKeys = Object.keys(ctx.otherFactors).filter(k =>
      /disease|indication|condition|diagnosis|pathology/i.test(k));
    if (diseaseKeys.length > 0)
      parts.push(slugify(ctx.otherFactors[diseaseKeys[0]][0]));

    if (ctx.cellLines.length > 0)
      parts.push(ctx.cellLines.slice(0, 2).join('-'));

    if (ctx.timePoints.length > 0)
      parts.push(slugify(ctx.timePoints[0]));
  }

  if (parts.length === 1 && files.length > 0) {
    const types = files.map(f => f.parsed?._meta?.fileTypeLabel).filter(Boolean);
    if (types.length > 0) parts.push(slugify(types[0]));
  }

  if (parts.length === 1)
    parts.push('response', new Date().toISOString().slice(0, 10));

  return parts.join('-').slice(0, 80) + '.' + ext;
}

export async function copyRichText(markdown, btn) {
  const rendered = marked.parse(markdown);
  const html = `<div style="font-family:sans-serif;line-height:1.6;">${rendered}</div>`;
  try {
    await navigator.clipboard.write([
      new ClipboardItem({
        'text/html':  new Blob([html],     { type: 'text/html' }),
        'text/plain': new Blob([markdown], { type: 'text/plain' })
      })
    ]);
    const orig = btn.textContent;
    btn.textContent = 'Copied!';
    setTimeout(() => { btn.textContent = orig; }, 1500);
  } catch (_) {
    await navigator.clipboard.writeText(markdown);
    btn.textContent = 'Copied (plain)';
    setTimeout(() => { btn.textContent = 'Copy'; }, 1500);
  }
}

export function buildExportHTML(markdown, timingMeta, msgEl, selectedModelId) {
  const rendered = marked.parse(markdown);
  const model = (timingMeta && timingMeta.model) || selectedModelId || 'Unknown';
  const date  = new Date().toLocaleString();
  const timingFooter = timingMeta
    ? `<p class="timing">Time: ${escapeHTML(timingMeta.elapsed)}s &nbsp;&middot;&nbsp; Tokens: ${escapeHTML(String(timingMeta.tokens))} &nbsp;&middot;&nbsp; Speed: ${escapeHTML(timingMeta.tps)} tok/s</p>`
    : '';
  return `<!DOCTYPE html>
<html><head><meta charset="UTF-8"><title>Chat Response</title>
<style>
  body{font-family:'Lato',-apple-system,BlinkMacSystemFont,'Segoe UI',sans-serif;max-width:800px;margin:40px auto;padding:0 24px;color:#222;line-height:1.65;}
  h1,h2,h3{color:#333;}
  h2{border-bottom:2px solid #eee;padding-bottom:8px;}
  .meta{color:#888;font-size:13px;margin-bottom:32px;border-bottom:1px solid #eee;padding-bottom:12px;}
  .timing{color:#888;font-size:12px;font-family:monospace;margin-top:32px;padding-top:12px;border-top:1px solid #eee;}
  pre{background:#f5f7ff;border:1px solid #dde;border-radius:5px;padding:12px;overflow-x:auto;}
  code{background:#f0f2ff;padding:2px 5px;border-radius:3px;font-size:.875em;}
  pre code{background:none;padding:0;}
  table{border-collapse:collapse;width:100%;}
  th,td{border:1px solid #ddd;padding:7px 12px;text-align:left;}
  th{background:#f5f5f5;}
  blockquote{border-left:3px solid #0067ea;margin:0;padding:4px 14px;color:#555;background:#f8f9ff;}
  hr{border:none;border-top:1px solid #ddd;margin:24px 0;}
</style></head><body>
<p class="meta">Model: <strong>${escapeHTML(model)}</strong> &nbsp;&middot;&nbsp; ${escapeHTML(date)}</p>
${rendered}
${timingFooter}
</body></html>`;
}

export function downloadSingleMessage(markdown, btn, timingMeta, msgEl, selectedModelId) {
  const doc = buildExportHTML(markdown, timingMeta, msgEl, selectedModelId);
  const blob = new Blob([doc], { type: 'text/html' });
  const url  = URL.createObjectURL(blob);
  const a    = document.createElement('a');
  a.href     = url;
  a.download = generateExportFilename('html');
  a.click();
  URL.revokeObjectURL(url);
}

export function downloadAsMarkdown(markdown) {
  const blob = new Blob([markdown], { type: 'text/markdown' });
  const url  = URL.createObjectURL(blob);
  const a    = document.createElement('a');
  a.href     = url;
  a.download = generateExportFilename('md');
  a.click();
  URL.revokeObjectURL(url);
}

export function downloadAsPDF(markdown, timingMeta, msgEl, selectedModelId) {
  const doc = buildExportHTML(markdown, timingMeta, msgEl, selectedModelId);
  const iframe = document.createElement('iframe');
  iframe.style.cssText = 'position:fixed;left:-9999px;width:800px;height:600px;';
  document.body.appendChild(iframe);
  iframe.contentDocument.open();
  iframe.contentDocument.write(doc);
  iframe.contentDocument.close();
  iframe.onload = () => {
    iframe.contentWindow.print();
    setTimeout(() => iframe.remove(), 1000);
  };
}

function htmlToRtf(html) {
  let rtf = '';
  html = html.replace(/\r\n?/g, '\n');

  html = html.replace(/<h1[^>]*>([\s\S]*?)<\/h1>/gi, (_, c) => `{{HEADING28:${c}}}`);
  html = html.replace(/<h2[^>]*>([\s\S]*?)<\/h2>/gi, (_, c) => `{{HEADING24:${c}}}`);
  html = html.replace(/<h3[^>]*>([\s\S]*?)<\/h3>/gi, (_, c) => `{{HEADING20:${c}}}`);
  html = html.replace(/<h[4-6][^>]*>([\s\S]*?)<\/h[4-6]>/gi, (_, c) => `{{HEADING18:${c}}}`);

  html = html.replace(/<pre[^>]*><code[^>]*>([\s\S]*?)<\/code><\/pre>/gi, (_, c) => {
    const decoded = c.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&').replace(/&#39;/g, "'").replace(/&quot;/g, '"');
    return `{{CODEBLOCK:${decoded}}}`;
  });

  html = html.replace(/<ul[^>]*>([\s\S]*?)<\/ul>/gi, (_, c) => `{{ULIST:${c}}}`);
  html = html.replace(/<ol[^>]*>([\s\S]*?)<\/ol>/gi, (_, c) => `{{OLIST:${c}}}`);

  html = html.replace(/<table[^>]*>([\s\S]*?)<\/table>/gi, (_, t) => {
    let rows = '';
    t.replace(/<tr[^>]*>([\s\S]*?)<\/tr>/gi, (__, r) => {
      const cells = [];
      r.replace(/<t[hd][^>]*>([\s\S]*?)<\/t[hd]>/gi, (___, c) => { cells.push(c.replace(/<[^>]+>/g, '').trim()); });
      rows += cells.join('\\tab ') + '\\line\n';
    });
    return `{{TABLE:${rows}}}`;
  });

  html = html.replace(/<br\s*\/?>/gi, '{{BR}}');
  html = html.replace(/<p[^>]*>([\s\S]*?)<\/p>/gi, (_, c) => `{{PARA:${c}}}`);
  html = html.replace(/<blockquote[^>]*>([\s\S]*?)<\/blockquote>/gi, (_, c) => `{{QUOTE:${c}}}`);
  html = html.replace(/<hr[^>]*\/?>/gi, '{{HR}}');

  html = html.replace(/<strong[^>]*>([\s\S]*?)<\/strong>/gi, (_, c) => `{\\b ${c}}`);
  html = html.replace(/<b[^>]*>([\s\S]*?)<\/b>/gi, (_, c) => `{\\b ${c}}`);
  html = html.replace(/<em[^>]*>([\s\S]*?)<\/em>/gi, (_, c) => `{\\i ${c}}`);
  html = html.replace(/<i[^>]*>([\s\S]*?)<\/i>/gi, (_, c) => `{\\i ${c}}`);
  html = html.replace(/<code[^>]*>([\s\S]*?)<\/code>/gi, (_, c) => `{\\f1 ${c}}`);
  html = html.replace(/<a[^>]*href="([^"]*)"[^>]*>([\s\S]*?)<\/a>/gi, (_, href, text) => `{\\ul ${text}}`);

  html = html.replace(/<[^>]+>/g, '');

  html = html.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&').replace(/&#39;/g, "'").replace(/&quot;/g, '"').replace(/&nbsp;/g, ' ');

  html = html.replace(/\{\{HEADING(\d+):([\s\S]*?)\}\}/g, (_, size, c) => {
    const stripped = c.replace(/<[^>]+>/g, '');
    return `\\par {\\b\\fs${size} ${stripped}}\\par\n`;
  });
  html = html.replace(/\{\{CODEBLOCK:([\s\S]*?)\}\}/g, (_, c) => {
    const lines = c.split('\n').map(l => `{\\f1\\fs18 ${l}}`).join('\\line\n');
    return `\\par\n${lines}\\par\n`;
  });
  html = html.replace(/\{\{ULIST:([\s\S]*?)\}\}/g, (_, c) => {
    let items = '';
    c.replace(/<li[^>]*>([\s\S]*?)<\/li>/gi, (__, li) => {
      items += `\\par \\tab \\bullet  ${li.replace(/<[^>]+>/g, '')}\n`;
    });
    return items + '\\par\n';
  });
  html = html.replace(/\{\{OLIST:([\s\S]*?)\}\}/g, (_, c) => {
    let items = '', n = 1;
    c.replace(/<li[^>]*>([\s\S]*?)<\/li>/gi, (__, li) => {
      items += `\\par \\tab ${n++}. ${li.replace(/<[^>]+>/g, '')}\n`;
    });
    return items + '\\par\n';
  });
  html = html.replace(/\{\{TABLE:([\s\S]*?)\}\}/g, (_, c) => `\\par\n${c}\\par\n`);
  html = html.replace(/\{\{PARA:([\s\S]*?)\}\}/g, (_, c) => `\\par ${c}\\par\n`);
  html = html.replace(/\{\{QUOTE:([\s\S]*?)\}\}/g, (_, c) => `\\par {\\i | ${c.replace(/<[^>]+>/g, '')}}\\par\n`);
  html = html.replace(/\{\{BR\}\}/g, '\\line\n');
  html = html.replace(/\{\{HR\}\}/g, '\\par \\brdrb\\brdrs\\brdrw10\\brsp20 \\par\n');

  rtf = html.trim();

  return `{\\rtf1\\ansi\\deff0\n{\\fonttbl{\\f0\\fswiss\\fcharset0 Helvetica;}{\\f1\\fmodern\\fcharset0 Courier New;}}\n{\\colortbl;\\red0\\green0\\blue0;\\red0\\green103\\blue234;}\n\\viewkind4\\uc1\\pard\\f0\\fs22\n${rtf}\n}`;
}

export function downloadAsRTF(markdown, timingMeta, selectedModelId) {
  const html = marked.parse(markdown);
  const model = (timingMeta && timingMeta.model) || selectedModelId || 'Unknown';
  const date  = new Date().toLocaleString();
  const header = `<p><em>Model: ${escapeHTML(model)} \u2014 ${escapeHTML(date)}</em></p>`;
  const rtfContent = htmlToRtf(header + html);
  const blob = new Blob([rtfContent], { type: 'application/rtf' });
  const url  = URL.createObjectURL(blob);
  const a    = document.createElement('a');
  a.href     = url;
  a.download = generateExportFilename('rtf');
  a.click();
  URL.revokeObjectURL(url);
}

export function downloadChat(conversationHistory, selectedModelId) {
  if (conversationHistory.length === 0) return;

  const msgEls = document.querySelectorAll('#chatContainer .message');
  let histIdx = 0;
  const body = Array.from(msgEls).map(msgEl => {
    const isAssistant = msgEl.classList.contains('assistant');
    const role = isAssistant ? 'Assistant' : 'You';
    const cls = isAssistant ? 'assistant' : 'user';
    const histMsg = conversationHistory[histIdx];
    let content;
    if (isAssistant && histMsg && histMsg.role === 'assistant') {
      content = marked.parse(histMsg.content);
      histIdx++;
    } else if (!isAssistant && histMsg && histMsg.role === 'user') {
      content = `<p>${escapeHTML(histMsg.content).replace(/\n/g,'<br>')}</p>`;
      histIdx++;
    } else {
      const contentEl = msgEl.querySelector('.message-content');
      content = contentEl ? contentEl.innerHTML : '';
    }
    return `<div class="msg ${cls}"><div class="lbl">${role}</div><div class="body">${content}</div></div>`;
  }).join('\n');

  const model = selectedModelId || 'Unknown';
  const date  = new Date().toLocaleString();
  const doc = `<!DOCTYPE html>
<html><head><meta charset="UTF-8"><title>Chat Export</title>
<style>
  body{font-family:'Lato',-apple-system,BlinkMacSystemFont,'Segoe UI',sans-serif;max-width:800px;margin:40px auto;padding:0 24px;color:#222;line-height:1.65;}
  h2{color:#333;border-bottom:2px solid #eee;padding-bottom:8px;}
  .meta{color:#888;font-size:13px;margin-bottom:32px;}
  .msg{margin-bottom:24px;padding:14px 18px;border-radius:8px;}
  .user{background:#f3f4f6;margin-left:60px;}
  .assistant{background:#fff;border-left:4px solid #0067ea;margin-right:60px;box-shadow:0 1px 4px rgba(0,0,0,0.06);}
  .lbl{font-size:11px;color:#999;text-transform:uppercase;letter-spacing:.5px;margin-bottom:6px;font-weight:600;}
  pre{background:#f5f7ff;border:1px solid #dde;border-radius:5px;padding:12px;overflow-x:auto;}
  code{background:#f0f2ff;padding:2px 5px;border-radius:3px;font-size:.875em;}
  pre code{background:none;padding:0;}
  table{border-collapse:collapse;width:100%;}
  th,td{border:1px solid #ddd;padding:7px 12px;text-align:left;}
  th{background:#f5f5f5;}
  blockquote{border-left:3px solid #ccc;margin:0;padding:4px 14px;color:#666;}
</style></head><body>
<h2>Chat Export</h2>
<p class="meta">Model: <strong>${escapeHTML(model)}</strong> &nbsp;&middot;&nbsp; ${escapeHTML(date)}</p>
${body}
</body></html>`;

  const blob = new Blob([doc], { type: 'text/html' });
  const url  = URL.createObjectURL(blob);
  const a    = document.createElement('a');
  a.href     = url;
  a.download = `chat-${new Date().toISOString().slice(0,10)}.html`;
  a.click();
  URL.revokeObjectURL(url);
}
