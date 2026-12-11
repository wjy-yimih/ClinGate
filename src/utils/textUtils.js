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
    .replace(/&amp;/gi, '&')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&trade;/gi, '™')
    .replace(/&reg;/gi, '®')
    .replace(/&copy;/gi, '©')
    .replace(/&mdash;/gi, '—')
    .replace(/&ndash;/gi, '–')
    .replace(/&hellip;/gi, '…')
    .replace(/&rsquo;|&lsquo;/gi, "'")
    .replace(/&rdquo;|&ldquo;/gi, '"')
    .replace(/&sect;/gi, '§')
    .replace(/&#x([0-9a-f]+);/gi, (_, hex) => {
      const code = parseInt(hex, 16);
      return Number.isFinite(code) ? String.fromCodePoint(code) : '';
    })
    .replace(/&#(\d+);/g, (_, dec) => {
      const code = parseInt(dec, 10);
      return Number.isFinite(code) ? String.fromCodePoint(code) : '';
    })
    .replace(/\s+/g, ' ')
    .trim();
}
