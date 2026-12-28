import { escapeHtml } from './html.ts';
import { slugify } from './slug.ts';

/**
 * Small XSS-safe Markdown renderer. Raw HTML in the source is always escaped; only
 * the constructs implemented here can produce markup. Supports headings, paragraphs,
 * line breaks, bold, italic, inline code, fenced code blocks, blockquotes, ordered and
 * unordered lists, horizontal rules, links and images (http/https/mailto/tel/relative).
 */
const SAFE_URL = /^(https?:\/\/|mailto:|tel:|\/(?!\/)|#|\.{1,2}\/)/i;

export interface TocItem {
  id: string;
  text: string;
  level: number;
}

interface RenderOptions {
  headingIds?: boolean;
  toc?: TocItem[];
  usedIds?: Set<string>;
}

function inline(text: string): string {
  let s = escapeHtml(text);
  const codes: string[] = [];
  s = s.replace(/`([^`]+)`/g, (_, code: string) => {
    codes.push(code);
    return `\u0001${codes.length - 1}\u0001`;
  });
  s = s.replace(/!\[([^\]]*)\]\(([^)\s]+)\)/g, (match, alt: string, url: string) =>
    SAFE_URL.test(url) ? `<img src="${url}" alt="${alt}" loading="lazy">` : match,
  );
  s = s.replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, (match, label: string, url: string) =>
    SAFE_URL.test(url) ? `<a href="${url}" rel="noopener noreferrer">${label}</a>` : match,
  );
  s = s.replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>');
  s = s.replace(/(^|[^*])\*([^*\n]+)\*/g, '$1<em>$2</em>');
  s = s.replace(/(^|[^\w\u0600-\u06FF])_([^_\n]+)_/g, '$1<em>$2</em>');
  s = s.replace(/~~([^~\n]+)~~/g, '<del>$1</del>');
  s = s.replace(/\u0001(\d+)\u0001/g, (_, n: string) => `<code>${codes[Number(n)]}</code>`);
  return s;
}

function splitTableRow(line: string): string[] {
  let row = line.trim();
  if (row.startsWith('|')) row = row.slice(1);
  if (row.endsWith('|')) row = row.slice(0, -1);
  return row.split('|').map((cell) => cell.trim());
}

const TABLE_SEP = /^\s*\|?\s*:?-{2,}:?\s*(\|\s*:?-{2,}:?\s*)+\|?\s*$/;

function plainHeading(raw: string): string {
  return raw
    .replace(/`([^`]+)`/g, '$1')
    .replace(/!\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
    .replace(/[*_~]/g, '')
    .trim();
}

function headingId(text: string, used: Set<string>): string {
  const base = slugify(text) || 'section';
  let id = base;
  for (let n = 2; used.has(id); n++) id = `${base}-${n}`;
  used.add(id);
  return id;
}

const BLOCK_START = /^(```|#{1,6}\s|>\s?|[-*+]\s|\d+[.)]\s|-{3,}\s*$|\*{3,}\s*$|\|)/;

function render(markdown: string, opts: RenderOptions): string {
  const lines = markdown.replace(/\r\n?/g, '\n').split('\n');
  const out: string[] = [];
  const used = opts.usedIds ?? new Set<string>();
  let i = 0;

  while (i < lines.length) {
    const line = lines[i];

    if (!line.trim()) {
      i++;
      continue;
    }

    const fence = /^```(\S*)\s*$/.exec(line);
    if (fence) {
      const buf: string[] = [];
      i++;
      while (i < lines.length && !/^```\s*$/.test(lines[i])) {
        buf.push(lines[i]);
        i++;
      }
      if (i < lines.length) i++; // closing fence
      const cls = fence[1] ? ` class="lang-${escapeHtml(fence[1])}"` : '';
      out.push(`<pre><code${cls}>${escapeHtml(buf.join('\n'))}</code></pre>`);
      continue;
    }

    const heading = /^(#{1,6})\s+(.+?)\s*#*\s*$/.exec(line);
    if (heading) {
      const level = heading[1].length;
      const text = plainHeading(heading[2]);
      if (opts.headingIds && level >= 2 && level <= 4) {
        const id = headingId(text, used);
        opts.toc?.push({ id, text, level });
        out.push(`<h${level} id="${escapeHtml(id)}">${inline(heading[2])}</h${level}>`);
      } else {
        out.push(`<h${level}>${inline(heading[2])}</h${level}>`);
      }
      i++;
      continue;
    }

    // GFM pipe tables: header row, separator row, then body rows.
    if (line.includes('|') && i + 1 < lines.length && TABLE_SEP.test(lines[i + 1])) {
      const header = splitTableRow(line);
      const aligns = splitTableRow(lines[i + 1]).map((spec) => {
        const left = spec.startsWith(':');
        const right = spec.endsWith(':');
        if (left && right) return 'center';
        if (right) return 'end';
        return '';
      });
      const rows: string[][] = [];
      i += 2;
      while (i < lines.length && lines[i].trim() && lines[i].includes('|')) {
        rows.push(splitTableRow(lines[i]));
        i++;
      }
      const style = (idx: number): string => (aligns[idx] ? ` style="text-align:${aligns[idx]}"` : '');
      const head = header.map((cell, idx) => `<th${style(idx)}>${inline(cell)}</th>`).join('');
      const body = rows
        .map((row) => `<tr>${header.map((_, idx) => `<td${style(idx)}>${inline(row[idx] ?? '')}</td>`).join('')}</tr>`)
        .join('');
      out.push(`<div class="table-scroll"><table><thead><tr>${head}</tr></thead><tbody>${body}</tbody></table></div>`);
      continue;
    }

    if (/^(-{3,}|\*{3,})\s*$/.test(line)) {
      out.push('<hr>');
      i++;
      continue;
    }

    if (/^>\s?/.test(line)) {
      const buf: string[] = [];
      while (i < lines.length && /^>\s?/.test(lines[i])) {
        buf.push(lines[i].replace(/^>\s?/, ''));
        i++;
      }
      out.push(`<blockquote>${render(buf.join('\n'), opts)}</blockquote>`);
      continue;
    }

    const ul = /^\s*[-*+]\s+(.+)$/;
    const ol = /^\s*\d+[.)]\s+(.+)$/;
    if (ul.test(line) || ol.test(line)) {
      const ordered = ol.test(line);
      const re = ordered ? ol : ul;
      const items: string[] = [];
      while (i < lines.length && re.test(lines[i])) {
        const m = re.exec(lines[i]);
        items.push(`<li>${inline(m ? m[1] : lines[i])}</li>`);
        i++;
      }
      out.push(ordered ? `<ol>${items.join('')}</ol>` : `<ul>${items.join('')}</ul>`);
      continue;
    }

    const buf: string[] = [];
    while (i < lines.length && lines[i].trim() && !BLOCK_START.test(lines[i])) {
      buf.push(lines[i]);
      i++;
    }
    if (buf.length === 0) {
      // Should not happen, but guarantees forward progress on any unanticipated line.
      buf.push(lines[i]);
      i++;
    }
    out.push(`<p>${inline(buf.join('\n')).replace(/\n/g, '<br>')}</p>`);
  }

  return out.join('\n');
}

export function renderMarkdown(markdown: string): string {
  return render(markdown, {});
}

/** Renders Markdown and adds stable ids to h2–h4 headings plus a table of contents list. */
export function renderMarkdownWithToc(markdown: string): { html: string; toc: TocItem[] } {
  const toc: TocItem[] = [];
  const html = render(markdown, { headingIds: true, toc, usedIds: new Set<string>() });
  return { html, toc };
}
