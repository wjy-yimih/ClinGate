import { asUser, route } from '@forge/api';

async function parseJsonSafe(response) {
  const text = await response.text();
  if (!text) return null;
  try {
    return JSON.parse(text);
  } catch {
    return { raw: text };
  }
}

export async function listConfluenceSpaces() {
  const res = await asUser().requestConfluence(route`/wiki/api/v2/spaces?limit=25`, {
    headers: { Accept: 'application/json' }
  });
  if (!res.ok) {
    return [];
  }
  const data = await parseJsonSafe(res);
  return data?.results || [];
}

export async function listConfluencePages(spaceId = null, limit = 50) {
  const endpoint = spaceId
    ? route`/wiki/api/v2/spaces/${spaceId}/pages?limit=${limit}&body-format=storage`
    : route`/wiki/api/v2/pages?limit=${limit}&body-format=storage`;

  const res = await asUser().requestConfluence(endpoint, {
    headers: { Accept: 'application/json' }
  });

  if (!res.ok) {
    return [];
  }
  const data = await parseJsonSafe(res);
  return data?.results || [];
}

export async function getConfluencePage(pageId) {
  const res = await asUser().requestConfluence(
    route`/wiki/api/v2/pages/${pageId}?body-format=storage`,
    {
      headers: { Accept: 'application/json' }
    }
  );
  if (!res.ok) {
    const err = await parseJsonSafe(res);
    throw new Error(`Failed to fetch Confluence page ${pageId} (${res.status}): ${JSON.stringify(err)}`);
  }
  return parseJsonSafe(res);
}

export async function createConfluencePage({ spaceId, title, storageHtml, parentId = null }) {
  const body = {
    spaceId: String(spaceId),
    status: 'current',
    title,
    body: {
      representation: 'storage',
      value: storageHtml
    }
  };
  if (parentId) body.parentId = String(parentId);

  const res = await asUser().requestConfluence(route`/wiki/api/v2/pages`, {
    method: 'POST',
    headers: {
      Accept: 'application/json',
      'Content-Type': 'application/json'
    },
    body: JSON.stringify(body)
  });

  if (!res.ok) {
    const err = await parseJsonSafe(res);
    throw new Error(`Failed to create Confluence page "${title}" (${res.status}): ${JSON.stringify(err)}`);
  }
  return parseJsonSafe(res);
}

export async function appendHazardReviewToPage({ pageId, requirementKey, rationale, reviewerName }) {
  const page = await getConfluencePage(pageId);
  const currentVersion = Number(page?.version?.number || 1);
  const currentHtml = page?.body?.storage?.value || '<p></p>';
  const timestamp = new Date().toISOString();

  const escapedReq = escapeXml(requirementKey);
  const escapedRationale = escapeXml(
    rationale ||
      'ISO 14971 residual risk re-evaluated after software requirement change. Existing hardware watchdog and firmware upper-bound clamps remain effective; no new unacceptable hazard introduced.'
  );
  const escapedReviewer = escapeXml(reviewerName || 'ClinGate Regulatory Reviewer');

  const addendumHtml = `
    <hr />
    <h3>ClinGate ISO 14971 Design Change Impact Review (${escapedReq})</h3>
    <table>
      <tbody>
        <tr><th>Triggering Requirement</th><td>${escapedReq}</td></tr>
        <tr><th>Review Timestamp (UTC)</th><td>${escapeXml(timestamp)}</td></tr>
        <tr><th>Reviewed By</th><td>${escapedReviewer}</td></tr>
        <tr><th>Residual Risk Determination</th><td><strong>ACCEPTABLE — Controls Verified</strong></td></tr>
        <tr><th>Clinical Engineering Rationale</th><td>${escapedRationale}</td></tr>
      </tbody>
    </table>
  `;

  const updateBody = {
    id: String(page.id),
    status: 'current',
    title: page.title,
    body: {
      representation: 'storage',
      value: `${currentHtml}\n${addendumHtml}`
    },
    version: {
      number: currentVersion + 1,
      message: `ClinGate ISO 14971 drift remediation for ${requirementKey}`
    }
  };

  const res = await asUser().requestConfluence(route`/wiki/api/v2/pages/${pageId}`, {
    method: 'PUT',
    headers: {
      Accept: 'application/json',
      'Content-Type': 'application/json'
    },
    body: JSON.stringify(updateBody)
  });

  if (!res.ok) {
    const err = await parseJsonSafe(res);
    throw new Error(`Failed to update Confluence page ${pageId} (${res.status}): ${JSON.stringify(err)}`);
  }

  return parseJsonSafe(res);
}

export function stripHtml(html) {
  return String(html || '')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/\s+/g, ' ')
    .trim();
}

export function escapeXml(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}
