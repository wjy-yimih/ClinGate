import { asUser } from '@forge/api';

/**
 * Execute a live Atlassian Teamwork Graph GraphQL curated query via asUser().requestTeamworkGraph.
 * Explicitly separates HTTP 403 permission failures, gateway errors, empty results, and live signals.
 */
async function executeTwgQuery(operationName, query, variables = {}) {
  const startedAt = Date.now();
  try {
    const userApi = asUser();
    if (typeof userApi.requestTeamworkGraph !== 'function') {
      return {
        operationName,
        ok: false,
        status: 'ERROR',
        httpStatus: 0,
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
      const isForbidden =
        httpStatus === 401 ||
        httpStatus === 403 ||
        /forbidden|unauthorized|permission|scope/i.test(String(errMsg));
      console.warn(`[ClinGate TWG] ${operationName} failed (${httpStatus}): ${String(errMsg).slice(0, 260)}`);
      return {
        operationName,
        ok: false,
        status: isForbidden ? 'FORBIDDEN' : 'ERROR',
        httpStatus,
        latencyMs: Date.now() - startedAt,
        data: payload?.data || null,
        error: String(errMsg).slice(0, 180)
      };
    }

    return {
      operationName,
      ok: true,
      status: 'LIVE_EMPTY',
      httpStatus,
      latencyMs: Date.now() - startedAt,
      data: payload.data,
      error: null
    };
  } catch (err) {
    const msg = err?.message || String(err);
    const isForbidden = /401|403|forbidden|unauthorized|permission/i.test(msg);
    console.warn(`[ClinGate TWG] ${operationName} exception:`, msg);
    return {
      operationName,
      ok: false,
      status: isForbidden ? 'FORBIDDEN' : 'ERROR',
      httpStatus: isForbidden ? 403 : 500,
      latencyMs: Date.now() - startedAt,
      data: null,
      error: msg.slice(0, 180)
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
 * and truthful per-query status reporting (LIVE_SIGNALS vs LIVE_EMPTY vs FORBIDDEN vs ERROR).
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
  let heartbeatOk = false;

  if (!cloudId) {
    return {
      connected: false,
      heartbeatOk: false,
      cloudId: null,
      telemetry,
      pageOwnership,
      pageContributors,
      linkedPagesMap,
      linkedExternalPrs,
      userAssignedWorkItems,
      summary: {
        heartbeatOk: false,
        queriesExecuted: 0,
        queriesSucceeded: 0,
        liveWithSignalsCount: 0,
        forbiddenCount: 0,
        errorCount: 0,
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
      heartbeatOk = Boolean(res.ok && res.data?.echo);
      telemetry.push({
        ...res,
        status: res.ok ? 'LIVE_SIGNALS' : res.status,
        signalCount: heartbeatOk ? 1 : 0,
        target: 'Teamwork Graph Gateway'
      });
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
        const edges = res.data?.atlassianUserAssignedJiraWorkItems?.edges || [];
        userAssignedWorkItems = edges
          .map((e) => e?.node)
          .filter(Boolean)
          .map((n) => ({ id: n.id, title: n.summary || n.id }));
        const count = userAssignedWorkItems.length;
        telemetry.push({
          ...res,
          status: res.ok ? (count > 0 ? 'LIVE_SIGNALS' : 'LIVE_EMPTY') : res.status,
          signalCount: count,
          target: `User (${accountId.slice(-8)})`
        });
      })
    );
  }

  const sampledPages = confluencePages.slice(0, 3);
  const sampledIssues = jiraIssues.slice(0, 2);
  const sampledPageIds = sampledPages.map((p) => String(p.id));
  const sampledIssueKeys = sampledIssues.map((i) => i.key).filter(Boolean);

  // 3. Atomic Confluence Page Owners & Contributors queries (up to 3 prioritized clinical docs)
  for (const page of sampledPages) {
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
        const owners = (res.data?.confluencePageOwners?.edges || [])
          .map((e) => e?.node)
          .filter(Boolean);
        pageOwnership[String(page.id)] = owners;
        telemetry.push({
          ...res,
          status: res.ok ? (owners.length > 0 ? 'LIVE_SIGNALS' : 'LIVE_EMPTY') : res.status,
          signalCount: owners.length,
          target: shortTitle
        });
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
        const contributors = (res.data?.confluencePageContributors?.edges || [])
          .map((e) => e?.node)
          .filter(Boolean);
        pageContributors[String(page.id)] = contributors;
        telemetry.push({
          ...res,
          status: res.ok ? (contributors.length > 0 ? 'LIVE_SIGNALS' : 'LIVE_EMPTY') : res.status,
          signalCount: contributors.length,
          target: shortTitle
        });
      })
    );
  }

  // 4. Linked External Pull Requests probe for top 2 clinical Jira items
  for (const issue of sampledIssues) {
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
        const prs = (res.data?.jiraWorkItemLinkedExternalPullRequests?.edges || [])
          .map((e) => e?.node)
          .filter(Boolean);
        linkedExternalPrs[issue.key] = prs;
        telemetry.push({
          ...res,
          status: res.ok ? (prs.length > 0 ? 'LIVE_SIGNALS' : 'LIVE_EMPTY') : res.status,
          signalCount: prs.length,
          target: issue.key
        });
      })
    );
  }

  await Promise.all(tasks);

  const queriesSucceeded = telemetry.filter((t) => t.ok).length;
  const liveWithSignalsCount = telemetry.filter((t) => t.status === 'LIVE_SIGNALS').length;
  const forbiddenCount = telemetry.filter((t) => t.status === 'FORBIDDEN').length;
  const errorCount = telemetry.filter((t) => t.status === 'ERROR').length;
  const totalGraphSignals =
    userAssignedWorkItems.length +
    Object.values(pageOwnership).reduce((acc, list) => acc + list.length, 0) +
    Object.values(pageContributors).reduce((acc, list) => acc + list.length, 0) +
    Object.values(linkedPagesMap).reduce((acc, list) => acc + list.length, 0) +
    Object.values(linkedExternalPrs).reduce((acc, list) => acc + list.length, 0);

  return {
    connected: queriesSucceeded > 0,
    heartbeatOk,
    cloudId,
    telemetry,
    pageOwnership,
    pageContributors,
    linkedPagesMap,
    linkedExternalPrs,
    userAssignedWorkItems,
    summary: {
      heartbeatOk,
      queriesExecuted: telemetry.length,
      queriesSucceeded,
      liveWithSignalsCount,
      forbiddenCount,
      errorCount,
      totalGraphSignals,
      sampledPagesCount: sampledPages.length,
      totalCandidatePages: confluencePages.length,
      sampledPageIds,
      sampledIssuesCount: sampledIssues.length,
      totalCandidateIssues: jiraIssues.length,
      sampledIssueKeys
    }
  };
}
