/**
 * Pure utility functions shared across Jira, Confluence, and the deterministic Compliance Engine.
 * Keeping these free of @forge/api allows fast pure-Node unit testing of the compliance rules.
 */
export function extractTextFromAdf(adf) {
  if (!adf) return '';
  if (typeof adf === 'string') return adf;
  if (Array.isArray(adf)) return adf.map(extractTextFromAdf).join(' ');
  const parts = [];
  if (typeof adf.text === 'string') parts.push(adf.text);
  if (adf.attrs?.url) parts.push(adf.attrs.url);
  if (Array.isArray(adf.content)) {
    parts.push(adf.content.map(extractTextFromAdf).join(' '));
  }
  return parts.join(' ').replace(/\s+/g, ' ').trim();
}

export function stripHtml(html) {
  return String(html || '')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&trade;/gi, '™')
    .replace(/&mdash;/gi, '—')
    .replace(/&ndash;/gi, '–')
    .replace(/\s+/g, ' ')
    .trim();
}
