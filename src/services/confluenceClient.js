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
  const res = await asUser().requestConfluence(route`/wiki/api/v2/spaces?limit=50`, {
    headers: { Accept: 'application/json' }
  });
  if (!res.ok) {
    return [];
  }
  const data = await parseJsonSafe(res);
  return data?.results || [];
}

/**
 * Extract cursor query param from Confluence REST API v2 `_links.next`.
 */
function extractCursor(nextLink) {
  if (!nextLink || typeof nextLink !== 'string') return null;
  const match = nextLink.match(/[?&]cursor=([^&]+)/);
  return match ? decodeURIComponent(match[1]) : null;
}

/**
 * Cursor-paginated Confluence v2 page listing sorted by most recently modified.
 * Explicitly signals `truncated` when additional pages exist beyond maxTotal.
 */
export async function listConfluencePages(spaceId = null, maxTotal = 250) {
  const pages = [];
  let cursor = null;
  let truncated = false;
  const pageSize = 50;

  for (let i = 0; i < Math.ceil(maxTotal / pageSize) + 1; i++) {
    const remaining = maxTotal - pages.length;
    if (remaining <= 0) {
      if (cursor) truncated = true;
      break;
    }

    const limit = Math.min(pageSize, remaining);
    let endpoint;
    if (spaceId && cursor) {
      endpoint = route`/wiki/api/v2/spaces/${spaceId}/pages?limit=${limit}&sort=-modified-date&body-format=storage&cursor=${cursor}`;
    } else if (spaceId) {
      endpoint = route`/wiki/api/v2/spaces/${spaceId}/pages?limit=${limit}&sort=-modified-date&body-format=storage`;
    } else if (cursor) {
      endpoint = route`/wiki/api/v2/pages?limit=${limit}&sort=-modified-date&body-format=storage&cursor=${cursor}`;
    } else {
      endpoint = route`/wiki/api/v2/pages?limit=${limit}&sort=-modified-date&body-format=storage`;
    }

    const res = await asUser().requestConfluence(endpoint, {
      headers: { Accept: 'application/json' }
    });

    if (!res.ok) {
      const err = await parseJsonSafe(res);
      const e = new Error(`Confluence page listing failed (${res.status}): ${JSON.stringify(err)}`);
      e.status = res.status;
      e.code = res.status === 403 ? 'FORBIDDEN' : 'CONFLUENCE_ERROR';
      throw e;
    }

    const data = await parseJsonSafe(res);
    const batch = Array.isArray(data?.results) ? data.results : [];
    pages.push(...batch);

    cursor = extractCursor(data?._links?.next);
    if (!cursor || batch.length === 0) {
      break;
    }
    if (pages.length >= maxTotal) {
      truncated = true;
      break;
    }
  }

  return {
    pages,
    truncated,
    totalFetched: pages.length
  };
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
    const e = new Error(`Failed to fetch Confluence page ${pageId} (${res.status}): ${JSON.stringify(err)}`);
    e.status = res.status;
    e.code = res.status === 403 ? 'FORBIDDEN' : res.status === 404 ? 'NOT_FOUND' : 'CONFLUENCE_ERROR';
    throw e;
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

export async function appendHazardReviewToPage({
  pageId,
  requirementKey,
  rationale,
  reviewerName,
  determination = 'NEEDS_REVIEW',
  expectedVersion = null
}) {
  const page = await getConfluencePage(pageId);
  const currentVersion = Number(page?.version?.number || 1);

  if (expectedVersion !== null && expectedVersion !== undefined && Number(expectedVersion) !== currentVersion) {
    const err = new Error(
      `Confluence version mismatch on page ${pageId}: expected v${expectedVersion}, found live v${currentVersion}. Re-inspect the updated page before signing.`
    );
    err.code = 'VERSION_CONFLICT';
    throw err;
  }

  const currentHtml = page?.body?.storage?.value || '<p></p>';
  const timestamp = new Date().toISOString();

  const normalizedDet = String(determination || 'NEEDS_REVIEW').toUpperCase();
  const detLabel =
    normalizedDet === 'ACCEPTABLE'
      ? 'ACCEPTABLE — Human Reviewer Confirmed Controls Effective'
      : normalizedDet === 'MITIGATION_REQUIRED'
        ? 'MITIGATION REQUIRED — Release Remains Blocked'
        : 'NEEDS FURTHER REVIEW — Pending Final QA/RA Sign-Off';

  const escapedReq = escapeXml(requirementKey);
  const escapedRationale = escapeXml(rationale);
  const escapedReviewer = escapeXml(reviewerName || 'Human Reviewer');

  const addendumHtml = `
    <hr />
    <h3>ClinGate ISO 14971 Design Change Impact Review (${escapedReq})</h3>
    <table>
      <tbody>
        <tr><th>Triggering Requirement</th><td>${escapedReq}</td></tr>
        <tr><th>Baseline Page Version Reviewed</th><td>v${currentVersion}</td></tr>
        <tr><th>Review Timestamp (UTC)</th><td>${escapeXml(timestamp)}</td></tr>
        <tr><th>Human Reviewer</th><td>${escapedReviewer}</td></tr>
        <tr><th>Reviewer Residual Risk Determination</th><td><strong>${escapeXml(detLabel)}</strong></td></tr>
        <tr><th>Engineering Rationale</th><td>${escapedRationale}</td></tr>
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
      message: `ClinGate ISO 14971 review (${normalizedDet}) for ${requirementKey}`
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

export function escapeXml(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}
