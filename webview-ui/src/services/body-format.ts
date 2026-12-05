/**
 * Format and Single line, for every body editor that has them: REST, GraphQL,
 * gRPC, SOAP and the Send & Connect payload of WebSocket, SSE, Socket.IO and
 * MQTT.
 *
 * Each protocol once carried its own copy: three prettifyXml functions, a
 * JSON.parse that choked on `{{templates}}` in gRPC while REST's formatter
 * stepped round them, and no way back to one line anywhere. One module, so
 * the same body formats the same way whichever tab it is in.
 *
 * Both return null when the text is not something they can read. A caller
 * leaves the text alone then — mangling a body somebody is half-way through
 * writing is worse than doing nothing — and says so.
 */
import { formatJsonWithTemplates } from './template/format-json';
import { formatGraphQLQuery } from './graphql-formatter';

export type FormatLanguage = 'json' | 'xml' | 'graphql';

export function canFormat(language: string | undefined): language is FormatLanguage {
  return language === 'json' || language === 'xml' || language === 'graphql';
}

export function formatBody(text: string, language: FormatLanguage): string | null {
  if (!text.trim()) return null;
  if (language === 'json') return formatJsonWithTemplates(text, 2);
  if (language === 'xml') return looksLikeXml(text) ? formatXml(text) : null;
  return formatGraphQLQuery(text);
}

export function singleLineBody(text: string, language: FormatLanguage): string | null {
  if (!text.trim()) return null;
  if (language === 'json') return formatJsonWithTemplates(text, 0);
  if (language === 'xml') return looksLikeXml(text) ? text.replace(/>\s+</g, '><').replace(/\s*\n\s*/g, ' ').trim() : null;
  return singleLineGraphQL(text);
}

/** A name for what could not be read, for "Not valid JSON, left as it is". */
export function languageName(language: FormatLanguage): string {
  return language === 'json' ? 'JSON' : language === 'xml' ? 'XML' : 'GraphQL';
}

function looksLikeXml(text: string): boolean {
  const t = text.trim();
  return t.startsWith('<') && t.endsWith('>');
}

/** Indent by element: one line per tag, two spaces a level. */
export function formatXml(xml: string): string {
  const INDENT = '  ';
  let depth = 0;
  let result = '';
  const tokens = xml.trim().replace(/>\s*</g, '><').split(/(?<=>)(?=<)/);
  for (const token of tokens) {
    const isClosing = /^<\//.test(token);
    const isSelfClosing = /\/>$/.test(token) || /^<!/.test(token) || /^<\?/.test(token);
    /* An element with its text on one line — <a>1</a> — opens and closes itself. */
    const opensAndCloses = /^<[^/!?][^>]*>[^<]*<\/[^>]+>$/.test(token);
    if (isClosing) depth = Math.max(0, depth - 1);
    result += INDENT.repeat(depth) + token.trim() + '\n';
    if (!isClosing && !isSelfClosing && !opensAndCloses && /^<[^/!?]/.test(token)) depth++;
  }
  return result.trimEnd();
}

/**
 * A query on one line: comments dropped, every run of whitespace outside a
 * string made one space, and none beside the punctuation that does not need
 * it. Strings — block strings included — are kept exactly as written.
 */
export function singleLineGraphQL(query: string): string {
  let out = '';
  let i = 0;
  let pendingSpace = false;
  const tight = '{}()[]:,=!|@$';
  const push = (s: string) => {
    if (pendingSpace && out && !tight.includes(out[out.length - 1]) && !tight.includes(s[0])) out += ' ';
    pendingSpace = false;
    out += s;
  };
  while (i < query.length) {
    const c = query[i];
    if (c === '#') {
      while (i < query.length && query[i] !== '\n') i++;
      pendingSpace = true;
      continue;
    }
    if (/\s/.test(c) || c === ',') {
      /* Commas are whitespace to GraphQL; keep one only where it was written
         between two values, as people expect to see it. */
      if (c === ',') { push(','); i++; continue; }
      pendingSpace = true;
      i++;
      continue;
    }
    if (query.startsWith('"""', i)) {
      const end = query.indexOf('"""', i + 3);
      const stop = end < 0 ? query.length : end + 3;
      push(query.slice(i, stop));
      i = stop;
      continue;
    }
    if (c === '"') {
      let j = i + 1;
      while (j < query.length && query[j] !== '"' && query[j] !== '\n') j += query[j] === '\\' ? 2 : 1;
      push(query.slice(i, j + 1));
      i = j + 1;
      continue;
    }
    let j = i;
    if (tight.includes(c)) j = i + 1;
    else while (j < query.length && !/\s/.test(query[j]) && !tight.includes(query[j]) && query[j] !== '"' && query[j] !== '#' && query[j] !== ',') j++;
    push(query.slice(i, j));
    i = j;
  }
  return out.trim();
}
