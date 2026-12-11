import { asUser } from '@forge/api';

/**
 * Execute a live Atlassian Teamwork Graph GraphQL curated query via asUser().requestTeamworkGraph.
 * Note: Atlassian Teamwork Graph requires operation names of the form `[company]_[operation]`.
 */
async function executeTwgQuery(operationName, query, variables = {}) {
  const startedAt = Date.now();
  try {
    const userApi = asUser();
    if (typeof userApi.requestTeamworkGraph !== 'function') {
      return {
        operationName,
        ok: false,
        latencyMs: Date.now() - startedAt,
        data: null,
        error: 'requestTeamworkGraph unavailable in runtime'
      };
    }

    const res = await userApi.requestTeamworkGraph(query, variables);
    const httpStatus = res?.status ?? 200;
    let payload = res;
    if (res && typeof res.text === 'function') {
      const text = await res.text();
      try {
        payload = text ? JSON.parse(text) : {};
      } catch {
        payload = { raw: text };
      }
    } else if (res && typeof res.json === 'function') {
      payload = await res.json();
    }

    const errors = payload?.errors || null;
    const ok =
      httpStatus >= 200 &&
      httpStatus < 300 &&
      (!errors || errors.length === 0) &&
      Boolean(payload?.data);

    if (!ok) {
      const errMsg = errors
        ? errors.map((e) => e.message).join('; ')
        : payload?.message || payload?.raw || `HTTP ${httpStatus}`;
      console.warn(`[ClinGate TWG] ${operationName} failed (${httpStatus}): ${String(errMsg).slice(0, 260)}`);
      return {
        operationName,
        ok: false,
        httpStatus,
        latencyMs: Date.now() - startedAt,
        data: payload?.data || null,
        error: String(errMsg).slice(0, 180)
      };
    }

    return {
      operationName,
      ok: true,
      httpStatus,
      latencyMs: Date.now() - startedAt,
      data: payload.data,
      error: null
    };
  } catch (err) {
    console.warn(`[ClinGate TWG] ${operationName} exception:`, err?.message || String(err));
    return {
      operationName,
      ok: false,
      latencyMs: Date.now() - startedAt,
      data: null,
      error: (err?.message || String(err)).slice(0, 180)
    };
  }
}

export function buildConfluencePageAri(cloudId, pageId) {
  return `ari:cloud:confluence:${cloudId}:page/${pageId}`;
}

export function buildJiraIssueAri(cloudId, issueId) {
  return `ari:cloud:jira:${cloudId}:issue/${issueId}`;
}

export function buildUserAri(accountId) {
  return `ari:cloud:identity::user/${accountId}`;
}

/**
 * Query Teamwork Graph with compliant `[company]_[operation]` GraphQL operation names
 * and validated curated schema fields for live organizational provenance.
 */
export async function fetchTeamworkGraphContext({
  cloudId,
  accountId,
  confluencePages = [],
  jiraIssues = []
}) {
  const telemetry = [];
  const pageOwnership = {};
  const pageContributors = {};
  const linkedPagesMap = {};
  const linkedExternalPrs = {};
  let userAssignedWorkItems = [];

  if (!cloudId) {
    return {
      connected: false,
      cloudId: null,
      telemetry,
      pageOwnership,
      pageContributors,
      linkedPagesMap,
      linkedExternalPrs,
      userAssignedWorkItems,
      summary: {
        queriesExecuted: 0,
        queriesSucceeded: 0,
        totalGraphSignals: 0
      }
    };
  }

  const tasks = [];

  // 1. Official Teamwork Graph gateway heartbeat
  tasks.push(
    executeTwgQuery(
      'ClinGate_Heartbeat',
      `query ClinGate_Heartbeat { echo(myString: "ClinGate-TWG-Connected") }`,
      {}
    ).then((res) => {
      telemetry.push({ ...res, target: 'Teamwork Graph Gateway' });
    })
  );

  // 2. User-centric Teamwork Graph context (assigned Jira work items)
  if (accountId && accountId !== 'unknown') {
    const userAri = buildUserAri(accountId);
    const userWorkQuery = `
      query ClinGate_UserWorkItems($userId: ID!) {
        atlassianUserAssignedJiraWorkItems(userId: $userId, first: 15) {
          edges {
            node {
              ... on JiraWorkItem {
                id
                summary
              }
            }
          }
        }
      }
    `;
    tasks.push(
      executeTwgQuery('ClinGate_UserWorkItems', userWorkQuery, { userId: userAri }).then((res) => {
        telemetry.push({ ...res, target: `User (${accountId.slice(-8)})` });
        const edges = res.data?.atlassianUserAssignedJiraWorkItems?.edges || [];
        userAssignedWorkItems = edges
          .map((e) => e?.node)
          .filter(Boolean)
          .map((n) => ({ id: n.id, title: n.summary || n.id }));
      })
    );
  }

  // 3. Atomic Confluence Page Owners & Contributors queries (up to 3 clinical docs)
  const targetPages = confluencePages.slice(0, 3);
  for (const page of targetPages) {
    const pageAri = buildConfluencePageAri(cloudId, page.id);
    const shortTitle = `${String(page.title || '').slice(0, 34)} (${page.id})`;

    tasks.push(
      executeTwgQuery(
        'ClinGate_PageOwners',
        `query ClinGate_PageOwners($id: ID!) {
          confluencePageOwners(id: $id, first: 5) {
            edges {
              node {
                ... on AtlassianUser {
                  id
                  name
                }
              }
            }
          }
        }`,
        { id: pageAri }
      ).then((res) => {
        telemetry.push({ ...res, target: shortTitle });
        pageOwnership[String(page.id)] = (res.data?.confluencePageOwners?.edges || [])
          .map((e) => e?.node)
          .filter(Boolean);
      })
    );

    tasks.push(
      executeTwgQuery(
        'ClinGate_PageContributors',
        `query ClinGate_PageContributors($id: ID!) {
          confluencePageContributors(id: $id, first: 8) {
            edges {
              node {
                ... on AtlassianUser {
                  id
                  name
                }
              }
            }
          }
        }`,
        { id: pageAri }
      ).then((res) => {
        telemetry.push({ ...res, target: shortTitle });
        pageContributors[String(page.id)] = (res.data?.confluencePageContributors?.edges || [])
          .map((e) => e?.node)
          .filter(Boolean);
      })
    );
  }

  // 4. Linked External Pull Requests probe for top 2 clinical Jira items
  for (const issue of jiraIssues.slice(0, 2)) {
    if (!issue.id) continue;
    const issueAri = buildJiraIssueAri(cloudId, issue.id);
    tasks.push(
      executeTwgQuery(
        'ClinGate_LinkedExternalPRs',
        `query ClinGate_LinkedExternalPRs($id: ID!) {
          jiraWorkItemLinkedExternalPullRequests(id: $id, first: 5) {
            edges {
              node {
                __typename
              }
            }
          }
        }`,
        { id: issueAri }
      ).then((res) => {
        telemetry.push({ ...res, target: issue.key });
        linkedExternalPrs[issue.key] = (res.data?.jiraWorkItemLinkedExternalPullRequests?.edges || [])
          .map((e) => e?.node)
          .filter(Boolean);
      })
    );
  }

  await Promise.all(tasks);

  const queriesSucceeded = telemetry.filter((t) => t.ok).length;
  const totalGraphSignals =
    userAssignedWorkItems.length +
    Object.values(pageOwnership).reduce((acc, list) => acc + list.length, 0) +
    Object.values(pageContributors).reduce((acc, list) => acc + list.length, 0) +
    Object.values(linkedPagesMap).reduce((acc, list) => acc + list.length, 0) +
    Object.values(linkedExternalPrs).reduce((acc, list) => acc + list.length, 0);

  return {
    connected: queriesSucceeded > 0,
    cloudId,
    telemetry,
    pageOwnership,
    pageContributors,
    linkedPagesMap,
    linkedExternalPrs,
    userAssignedWorkItems,
    summary: {
      queriesExecuted: telemetry.length,
      queriesSucceeded,
      totalGraphSignals
    }
  };
}
