/**
 * The second line of a row in the tab list: where the tab points, and when
 * it was last in front — "api.pay.internal | 2m ago".
 */

/**
 * The host a tab's URL points at, or '' when there is none to name.
 *
 * A URL that starts with a variable names the variable — `{{baseUrl}}/users`
 * is "{{baseUrl}}", which is how people recognise it. A bare endpoint, as gRPC
 * takes, is read as a host:port.
 */
export function tabHost(url?: string): string {
  const u = (url ?? '').trim();
  if (!u) return '';
  const lead = /^\{\{\s*([^{}\s]+)\s*\}\}/.exec(u);
  if (lead) return `{{${lead[1]}}}`;
  const withScheme = /^[a-z][a-z0-9+.-]*:\/\//i.test(u) ? u : `http://${u}`;
  try {
    return new URL(withScheme).host;
  } catch {
    return '';
  }
}

/** "just now", "42s ago", "5m ago", "3h ago", "12d ago". '' without a time. */
export function timeAgo(at: number | undefined, now = Date.now()): string {
  if (!at) return '';
  const s = Math.max(0, Math.floor((now - at) / 1000));
  if (s < 5) return 'just now';
  if (s < 60) return `${s}s ago`;
  const m = Math.floor(s / 60);
  if (m < 60) return `${m}m ago`;
  const h = Math.floor(m / 60);
  if (h < 24) return `${h}h ago`;
  return `${Math.floor(h / 24)}d ago`;
}
