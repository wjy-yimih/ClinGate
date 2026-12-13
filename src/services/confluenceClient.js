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
export function extractCursor(nextLink) {
  if (!nextLink || typeof nextLink !== 'string') return null;
  const match = nextLink.match(/[?&]cursor=([^&]+)/);
  return match ? decodeURIComponent(match[1]) : null;
}

/**
 * Fail-closed cursor-paginated Confluence v2 page listing sorted by most recently modified.
 * Advances strictly by returned `_links.next` cursor regardless of short pages.
 * Any limit/round/time exhaustion, duplicate cursor, or empty-page stall while `_links.next`
 * remains active explicitly marks truncated=true with truncationReason so complianceEngine
 * forces INCOMPLETE_SCAN.
 */
export async function listConfluencePages(
  spaceId = null,
  maxTotal = 250,
  {
    pageSize = 50,
    maxRounds = 60,
    timeoutMs = 20000,
    maxConsecutiveEmptyPages = 2,
    requestConfluenceFn = null
  } = {}
) {
  const doRequest = requestConfluenceFn || ((url, opts) => asUser().requestConfluence(url, opts));
  const pages = [];
  const seenIds = new Set();
  const seenCursors = new Set();

  let cursor = null;
  let truncated = false;
  let truncationReason = null;
  let rounds = 0;
  let consecutiveEmpty = 0;
  const startedAt = Date.now();

  while (true) {
    const remaining = maxTotal - pages.length;
    if (remaining <= 0) {
      if (cursor) {
        truncated = true;
        truncationReason = `Confluence page limit (${maxTotal}) reached while additional pages remained.`;
      }
      break;
    }

    if (rounds >= maxRounds) {
      truncated = true;
      truncationReason = `Confluence pagination round budget (${maxRounds}) exhausted while additional pages remained.`;
      break;
    }

    if (rounds > 0 && Date.now() - startedAt >= timeoutMs) {
      truncated = true;
      truncationReason = `Confluence pagination time budget (${timeoutMs}ms) exhausted while additional pages remained.`;
      break;
    }

    rounds += 1;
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

    const res = await doRequest(endpoint, {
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
    for (const page of batch) {
      const pid = page?.id !== undefined ? String(page.id) : null;
      if (pid && !seenIds.has(pid)) {
        seenIds.add(pid);
        pages.push(page);
      } else if (!pid) {
        pages.push(page);
      }
    }

    const rawNext = extractCursor(data?._links?.next);
    if (!rawNext) {
      break;
    }

    // Continuation cursor still exists — enforce every fail-closed guard!
    if (seenCursors.has(rawNext) || rawNext === cursor) {
      truncated = true;
      truncationReason = `Duplicate Confluence pagination cursor detected ("${rawNext.slice(0, 24)}"); scan cannot be proven complete.`;
      break;
    }
    seenCursors.add(rawNext);

    if (batch.length === 0) {
      consecutiveEmpty += 1;
      if (consecutiveEmpty >= maxConsecutiveEmptyPages) {
        truncated = true;
        truncationReason = `Confluence returned ${consecutiveEmpty} empty page(s) while _links.next cursor remained active.`;
        break;
      }
    } else {
      consecutiveEmpty = 0;
    }

    cursor = rawNext;

    if (pages.length >= maxTotal) {
      truncated = true;
      truncationReason = `Confluence page limit (${maxTotal}) reached while additional pages remained.`;
      break;
    }
    if (rounds >= maxRounds) {
      truncated = true;
      truncationReason = `Confluence pagination round budget (${maxRounds}) exhausted while additional pages remained.`;
      break;
    }
    if (Date.now() - startedAt >= timeoutMs) {
      truncated = true;
      truncationReason = `Confluence pagination time budget (${timeoutMs}ms) exhausted while additional pages remained.`;
      break;
    }
  }

  return {
    pages,
    truncated,
    truncationReason,
    rounds,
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
  requirementRevision = null,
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

  const revRow = requirementRevision
    ? `\n        <tr><th>Requirement Revision Hash</th><td>${escapeXml(requirementRevision)}</td></tr>`
    : '';

  const addendumHtml = `
    <hr />
    <h3>ClinGate ISO 14971 Design Change Impact Review (${escapedReq})</h3>
    <table>
      <tbody>
        <tr><th>Triggering Requirement</th><td>${escapedReq}</td></tr>${revRow}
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
