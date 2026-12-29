/**
 * MCA Watch — pure. Turns the links on a listing page (MCA notifications / circulars / notices / XBRL pages, e-Gazette,
 * XBRL India) into watch items: which links are documents worth reading, their title, date and source, and a key to
 * tell a new item from one already seen. The browser extension sends the links it sees (text, href, row text); the
 * server's own checks get the same shape from HTML with `linksFromHtml`. Tested in tests/watch.test.ts.
 */
import { createHash } from 'node:crypto';

export interface PageLink { text: string; href: string; row?: string }
export type WatchSource = 'MCA_NOTIFICATION' | 'MCA_CIRCULAR' | 'MCA_NOTICE' | 'MCA_XBRL' | 'EGAZETTE' | 'XBRL_INDIA' | 'OTHER';
export interface PickedItem { source: WatchSource; key: string; title: string; url: string; issuedOn: string | null }

/** Hosts items may come from (anything else on a page — social links, other sites — is ignored). */
export const WATCH_HOSTS = ['mca.gov.in', 'egazette.gov.in', 'egazette.nic.in', 'in.xbrl.org'];
export const SOURCE_LABEL: Record<WatchSource, string> = {
  MCA_NOTIFICATION: 'MCA notification', MCA_CIRCULAR: 'MCA circular', MCA_NOTICE: 'MCA notice', MCA_XBRL: 'MCA XBRL',
  EGAZETTE: 'e-Gazette', XBRL_INDIA: 'XBRL India (ICAI)', OTHER: 'Other',
};

export const hostAllowed = (url: string) => {
  try { const h = new URL(url).hostname.toLowerCase(); return WATCH_HOSTS.some((w) => h === w || h.endsWith(`.${w}`)); } catch { return false; }
};

/** Where an item comes from, by its link and the page it was listed on. */
export function sourceOf(url: string, pageUrl = ''): WatchSource {
  const u = `${url} ${pageUrl}`.toLowerCase();
  if (/egazette/.test(u)) return 'EGAZETTE';
  if (/in\.xbrl\.org/.test(u)) return 'XBRL_INDIA';
  if (!/mca\.gov\.in/.test(u)) return 'OTHER';
  if (/xbrl/.test(u)) return 'MCA_XBRL';
  if (/circular/.test(u)) return 'MCA_CIRCULAR';
  if (/notification|gsr|g\.s\.r|amendment.?rules/.test(u)) return 'MCA_NOTIFICATION';
  return 'MCA_NOTICE';
}

/** The link without fragments, tracking parameters or trailing slashes — the same document always has the same key. */
export function itemKey(url: string, title = ''): string {
  try {
    const u = new URL(url);
    u.hash = '';
    for (const p of [...u.searchParams.keys()]) if (/^(utm_|_|ts$|t$|v$)/i.test(p)) u.searchParams.delete(p);
    return `${u.hostname.toLowerCase().replace(/^www\./, '')}${u.pathname.replace(/\/+$/, '')}${u.search}`;
  } catch {
    return `title:${createHash('sha256').update(title.toLowerCase().replace(/\s+/g, ' ').trim()).digest('hex').slice(0, 32)}`;
  }
}

const MONTHS: Record<string, number> = { jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, sept: 9, oct: 10, nov: 11, dec: 12 };
const ymd = (y: number, m: number, d: number) => (y > 1990 && y < 2100 && m >= 1 && m <= 12 && d >= 1 && d <= 31 ? `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}` : null);
/** The first date in Indian forms: 12/06/2025, 12-06-2025, 12.06.2025, 12 Jun 2025, 12th June, 2025, June 12, 2025, 2025-06-12. */
export function findDate(s: string): string | null {
  let m = /\b(\d{4})-(\d{2})-(\d{2})\b/.exec(s);
  if (m) return ymd(+m[1], +m[2], +m[3]);
  m = /\b(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})\b/.exec(s);
  if (m) return ymd(+m[3], +m[2], +m[1]);
  const mon = (w: string) => MONTHS[w.slice(0, 4).toLowerCase()] ?? MONTHS[w.slice(0, 3).toLowerCase()];
  m = /\b(\d{1,2})(?:st|nd|rd|th)?[\s-]+([A-Za-z]{3,9})[,.\s-]+(\d{4})\b/.exec(s);
  if (m && mon(m[2])) return ymd(+m[3], mon(m[2]), +m[1]);
  m = /\b([A-Za-z]{3,9})\s+(\d{1,2})(?:st|nd|rd|th)?,?\s+(\d{4})\b/.exec(s);
  if (m && mon(m[1])) return ymd(+m[3], mon(m[1]), +m[2]);
  return null;
}

const NAV = /^(home|about( us)?|contact( us)?|login|sign ?in|register|sitemap|faqs?|help|feedback|disclaimer|privacy|terms|read more|more|view( all| more)?|click here|download|next|previous|prev|back|top|skip to .*|english|हिन्दी|hindi|\d+|«|»|>|<)$/i;
const DOC = /\.(pdf|docx?|xlsx?|zip)(\?|$)|\/content\/dam\/|\/pdf\/|download/i;
const WORDY = /notification|circular|notice|rules?|amend|order|act|taxonomy|business rules?|validation tool|xbrl|form|g\.?s\.?r|s\.?o\.?\s*\d|exposure draft|press release|clarification|extension|relaxation|fees?/i;

const GENERIC = /^(pdf|download|view|open|english|hindi|file|attachment|click here|here)\b|^\(?\d+(\.\d+)?\s*(kb|mb)\)?$/i;
const clean = (s: string) => s.replace(/\s+/g, ' ').replace(/\s*\((?:\d+(?:\.\d+)?\s*(?:kb|mb))\)\s*/gi, ' ').trim();
/** The words that name the item: the link text, or — when a document link just says "Download" / "PDF" — the row around it. */
function titleOf(l: PageLink, isDoc: boolean): string | null {
  const t = clean(l.text ?? '');
  if (t && GENERIC.test(t)) {
    if (!isDoc) return null;
    const row = clean(l.row ?? '').replace(/\b(download|view|pdf|english|hindi)\b/gi, ' ').replace(/\s+/g, ' ').trim();
    return row.length >= 12 ? row.slice(0, 300) : null;
  }
  if (t.length < 12 || NAV.test(t)) return null;
  return t.slice(0, 300);
}

/** Documents on a listing page worth reading: on a watched host, a document link (or wordy enough to be a notice), not navigation. */
export function pickItems(links: PageLink[], pageUrl: string): PickedItem[] {
  const seen = new Set<string>();
  const out: PickedItem[] = [];
  for (const l of links.slice(0, 2000)) {
    if (!l?.href) continue;
    let url: string;
    try { url = new URL(l.href, pageUrl || undefined).toString(); } catch { continue; }
    if (!/^https?:/i.test(url) || !hostAllowed(url)) continue;
    const isDoc = DOC.test(url);
    const title = titleOf(l, isDoc);
    if (!title) continue;
    if (!isDoc && !WORDY.test(title)) continue;
    // A link back to a listing page (same as the page, or a menu entry) is not an item.
    if (!isDoc && itemKey(url) === itemKey(pageUrl)) continue;
    const key = itemKey(url, title);
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({ source: sourceOf(url, pageUrl), key, title, url, issuedOn: findDate(`${l.text ?? ''} ${l.row ?? ''}`) });
  }
  return out.slice(0, 300);
}

const decode = (s: string) => s.replace(/&nbsp;/gi, ' ').replace(/&amp;/gi, '&').replace(/&quot;/gi, '"').replace(/&#39;|&apos;/gi, "'").replace(/&lt;/gi, '<').replace(/&gt;/gi, '>').replace(/&#(\d+);/g, (_, n) => String.fromCharCode(+n));
const strip = (s: string) => decode(s.replace(/<script[\s\S]*?<\/script>|<style[\s\S]*?<\/style>/gi, ' ').replace(/<[^>]+>/g, ' ')).replace(/\s+/g, ' ').trim();

/** Links of an HTML page with the text of the row (table row, list item, paragraph) each sits in — for the server's checks. */
export function linksFromHtml(html: string): PageLink[] {
  const out: PageLink[] = [];
  const body = html.replace(/<!--[\s\S]*?-->/g, ' ');
  const re = /<a\b[^>]*?href\s*=\s*(?:"([^"]*)"|'([^']*)')[^>]*>([\s\S]*?)<\/a>/gi;
  let m: RegExpExecArray | null;
  while ((m = re.exec(body)) && out.length < 2000) {
    const href = decode((m[1] ?? m[2] ?? '').trim());
    if (!href || /^(#|javascript:|mailto:|tel:)/i.test(href)) continue;
    // The enclosing row: back to the nearest <tr / <li / <p / <div start, forward to its end — bounded.
    const before = body.slice(Math.max(0, m.index - 1500), m.index);
    const starts = [...before.matchAll(/<(tr|li|p|div|nav|footer)\b|<\/(tr|li|p|div|nav|footer|table|ul)>/gi)];
    const last = starts[starts.length - 1];
    const start = last ? m.index - (before.length - last.index! - (last[0].startsWith('</') ? last[0].length : 0)) : m.index;
    const after = body.slice(m.index + 2, m.index + 1500);
    const end = /<\/(tr|li|p|div|nav|footer|table|ul)>|<(tr|li|p|div|nav|footer)\b/i.exec(after);
    const row = strip(body.slice(start, m.index + 2 + (end ? end.index : after.length)));
    out.push({ text: strip(m[3]), href, row: row.slice(0, 600) });
  }
  return out;
}
