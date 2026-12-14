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

export function textToAdf(text) {
  const paragraphs = String(text || '')
    .split(/\n{2,}/)
    .map((p) => p.trim())
    .filter(Boolean);

  return {
    type: 'doc',
    version: 1,
    content:
      paragraphs.length > 0
        ? paragraphs.map((paragraph) => ({
            type: 'paragraph',
            content: [{ type: 'text', text: paragraph }]
          }))
        : [{ type: 'paragraph', content: [{ type: 'text', text: '' }] }]
  };
}

export async function getCurrentUser() {
  const res = await asUser().requestJira(route`/rest/api/3/myself`, {
    headers: { Accept: 'application/json' }
  });
  if (!res.ok) {
    return { accountId: 'unknown', displayName: 'Clinical Reviewer', emailAddress: '' };
  }
  return (await parseJsonSafe(res)) || { accountId: 'unknown', displayName: 'Clinical Reviewer' };
}

export async function listProjects() {
  const res = await asUser().requestJira(route`/rest/api/3/project/search?maxResults=50`, {
    headers: { Accept: 'application/json' }
  });
  if (!res.ok) {
    const err = await parseJsonSafe(res);
    throw new Error(`Failed to list Jira projects (${res.status}): ${JSON.stringify(err)}`);
  }
  const data = await parseJsonSafe(res);
  return data?.values || [];
}

export async function getProjectDetails(projectKey) {
  const safeKey = String(projectKey || '').replace(/[^A-Z0-9_]/gi, '').toUpperCase();
  if (!safeKey) return null;
  const res = await asUser().requestJira(route`/rest/api/3/project/${safeKey}`, {
    headers: { Accept: 'application/json' }
  });
  if (!res.ok) {
    return null;
  }
  return parseJsonSafe(res);
}

const CLINICAL_JQL_LABELS = [
  'iec-62304',
  'iso-14971',
  'class-c',
  'class-b',
  'class-a',
  'iec-class-c',
  'iec-class-b',
  'iec-class-a',
  'clingate-demo',
  'verification',
  'hil-test',
  'capa',
  'safety-defect',
  'design-input'
];

/**
 * Build a Jira Cloud JQL query that aligns with ClinGate's scope mode.
 * In `clinical` mode, filters server-side to clinical design-control signals (labels,
 * exact IEC/ISO tokens, and explicit demo/pinned keys) so large enterprise Jira projects
 * with thousands of non-clinical tickets do not falsely hit the fail-closed 500-issue cap.
 * In `all` mode, scans the full project and still fails closed if the cap is exceeded.
 */
export function buildProjectIssuesJql(projectKey, { scopeMode = 'all', includeIssueKeys = [] } = {}) {
  const safeProjectKey = String(projectKey || '').replace(/[^A-Z0-9_]/gi, '').toUpperCase();
  if (!safeProjectKey) {
    throw new Error('Invalid Jira project key.');
  }
  if (scopeMode !== 'clinical') {
    return `project = "${safeProjectKey}" ORDER BY created DESC`;
  }

  const safeKeys = [
    ...new Set(
      (includeIssueKeys || [])
        .map((k) => String(k || '').trim().toUpperCase())
        .filter((k) => /^[A-Z][A-Z0-9_]+-\d+$/.test(k))
    )
  ];

  const clauses = [
    `labels in (${CLINICAL_JQL_LABELS.map((l) => `"${l}"`).join(', ')})`,
    'summary ~ "\\"REQ-\\""',
    'summary ~ "\\"VER-\\""',
    'summary ~ "\\"TEST-\\""',
    'summary ~ "\\"CAPA-\\""',
    'text ~ "\\"IEC 62304\\""',
    'text ~ "\\"ISO 14971\\""',
    'text ~ "\\"HAZ-\\""',
    'text ~ "\\"Class-C\\""',
    'text ~ "\\"Class-B\\""',
    'text ~ "\\"Class-A\\""'
  ];
  if (safeKeys.length > 0) {
    clauses.push(`key in (${safeKeys.join(', ')})`);
  }

  return `project = "${safeProjectKey}" AND (${clauses.join(' OR ')}) ORDER BY created DESC`;
}

/**
 * Fail-closed cursor-paginated Jira issue search via POST /rest/api/3/search/jql.
 * Advances strictly by returned nextPageToken regardless of short pages.
 * Whenever item cap, round budget, time budget, repeated cursor, or consecutive empty-page
 * guard is hit while a continuation cursor still exists, explicitly marks truncated=true
 * with a structured truncationReason so complianceEngine forces INCOMPLETE_SCAN.
 */
export async function searchProjectIssues(
  projectKey,
  maxTotal = 500,
  {
    pageSize = 100,
    maxRounds = 60,
    timeoutMs = 20000,
    maxConsecutiveEmptyPages = 2,
    scopeMode = 'all',
    includeIssueKeys = [],
    requestJiraFn = null
  } = {}
) {
  const jql = buildProjectIssuesJql(projectKey, { scopeMode, includeIssueKeys });

  const doRequest = requestJiraFn || ((url, opts) => asUser().requestJira(url, opts));
  const allIssues = [];
  const seenKeys = new Set();
  const seenCursors = new Set();

  let nextPageToken = null;
  let truncated = false;
  let truncationReason = null;
  let rounds = 0;
  let consecutiveEmpty = 0;
  const startedAt = Date.now();

  while (true) {
    const remaining = maxTotal - allIssues.length;
    if (remaining <= 0) {
      if (nextPageToken) {
        truncated = true;
        truncationReason = `Jira issue limit (${maxTotal}) reached while additional pages remained.`;
      }
      break;
    }

    if (rounds >= maxRounds) {
      truncated = true;
      truncationReason = `Jira pagination round budget (${maxRounds}) exhausted while additional pages remained.`;
      break;
    }

    if (rounds > 0 && Date.now() - startedAt >= timeoutMs) {
      truncated = true;
      truncationReason = `Jira pagination time budget (${timeoutMs}ms) exhausted while additional pages remained.`;
      break;
    }

    rounds += 1;

    const body = {
      jql,
      maxResults: Math.min(pageSize, remaining),
      fields: [
        'summary',
        'description',
        'status',
        'priority',
        'issuetype',
        'labels',
        'updated',
        'created',
        'assignee',
        'issuelinks'
      ]
    };
    if (nextPageToken) {
      body.nextPageToken = nextPageToken;
    }

    const res = await doRequest(route`/rest/api/3/search/jql`, {
      method: 'POST',
      headers: {
        Accept: 'application/json',
        'Content-Type': 'application/json'
      },
      body: JSON.stringify(body)
    });

    if (!res.ok) {
      const err = await parseJsonSafe(res);
      const e = new Error(`Jira search failed (${res.status}): ${JSON.stringify(err)}`);
      e.status = res.status;
      e.code = res.status === 403 ? 'FORBIDDEN' : res.status === 404 ? 'NOT_FOUND' : 'JIRA_ERROR';
      throw e;
    }

    const data = await parseJsonSafe(res);
    const batch = Array.isArray(data?.issues) ? data.issues : [];
    for (const issue of batch) {
      const k = issue?.key || issue?.id;
      if (k && !seenKeys.has(k)) {
        seenKeys.add(k);
        allIssues.push(issue);
      } else if (!k) {
        allIssues.push(issue);
      }
    }

    const rawNext =
      typeof data?.nextPageToken === 'string' && data.nextPageToken.trim()
        ? data.nextPageToken.trim()
        : null;
    const isLast = data?.isLast === true || !rawNext;

    if (isLast) {
      break;
    }

    // Continuation cursor is still present — enforce every fail-closed pagination guard!
    if (seenCursors.has(rawNext) || rawNext === nextPageToken) {
      truncated = true;
      truncationReason = `Duplicate Jira pagination cursor detected ("${rawNext.slice(0, 24)}"); scan cannot be proven complete.`;
      break;
    }
    seenCursors.add(rawNext);

    if (batch.length === 0) {
      consecutiveEmpty += 1;
      if (consecutiveEmpty >= maxConsecutiveEmptyPages) {
        truncated = true;
        truncationReason = `Jira returned ${consecutiveEmpty} empty page(s) while nextPageToken remained active.`;
        break;
      }
    } else {
      consecutiveEmpty = 0;
    }

    nextPageToken = rawNext;

    if (allIssues.length >= maxTotal) {
      truncated = true;
      truncationReason = `Jira issue limit (${maxTotal}) reached while additional pages remained.`;
      break;
    }
    if (rounds >= maxRounds) {
      truncated = true;
      truncationReason = `Jira pagination round budget (${maxRounds}) exhausted while additional pages remained.`;
      break;
    }
    if (Date.now() - startedAt >= timeoutMs) {
      truncated = true;
      truncationReason = `Jira pagination time budget (${timeoutMs}ms) exhausted while additional pages remained.`;
      break;
    }
  }

  return {
    issues: allIssues,
    truncated,
    truncationReason,
    rounds,
    totalFetched: allIssues.length
  };
}

export async function getIssueByKey(issueKey) {
  const normalizedKey = String(issueKey || '').trim().toUpperCase();
  if (!/^[A-Z][A-Z0-9_]+-\d+$/.test(normalizedKey)) {
    const e = new Error(`Invalid Jira issue key format: "${issueKey}" (expected e.g. PLAT-12).`);
    e.code = 'INVALID_KEY';
    throw e;
  }

  const res = await asUser().requestJira(
    route`/rest/api/3/issue/${normalizedKey}?fields=summary,description,status,priority,issuetype,labels,updated,created,assignee,issuelinks,project`,
    { headers: { Accept: 'application/json' } }
  );
  if (!res.ok) {
    const err = await parseJsonSafe(res);
    const e = new Error(`Failed to load Jira issue ${normalizedKey} (${res.status}): ${JSON.stringify(err)}`);
    e.status = res.status;
    e.code = res.status === 403 ? 'FORBIDDEN' : res.status === 404 ? 'NOT_FOUND' : 'JIRA_ERROR';
    throw e;
  }
  return parseJsonSafe(res);
}

export async function getIssueRemoteLinks(issueKey) {
  const res = await asUser().requestJira(route`/rest/api/3/issue/${issueKey}/remotelink`, {
    headers: { Accept: 'application/json' }
  });
  if (!res.ok) {
    return { links: [], ok: false, status: res.status };
  }
  const data = await parseJsonSafe(res);
  return { links: Array.isArray(data) ? data : [], ok: true, status: res.status };
}

export async function createIssue({
  projectKey,
  summary,
  descriptionText,
  issueTypeName = 'Task',
  labels = [],
  projectDetails = null
}) {
  const project = projectDetails || (await getProjectDetails(projectKey));
  const availableTypes = (project?.issueTypes || []).filter((t) => !t.subtask);
  let resolvedType = availableTypes.find(
    (t) => t.name.toLowerCase() === issueTypeName.toLowerCase()
  );
  if (!resolvedType) {
    resolvedType =
      availableTypes.find((t) => ['task', 'story', 'bug'].includes(t.name.toLowerCase())) ||
      availableTypes[0];
  }

  const payload = {
    fields: {
      project: { key: projectKey },
      summary,
      description: textToAdf(descriptionText),
      issuetype: resolvedType ? { id: resolvedType.id } : { name: issueTypeName },
      labels
    }
  };

  const res = await asUser().requestJira(route`/rest/api/3/issue`, {
    method: 'POST',
    headers: {
      Accept: 'application/json',
      'Content-Type': 'application/json'
    },
    body: JSON.stringify(payload)
  });

  if (!res.ok) {
    const err = await parseJsonSafe(res);
    throw new Error(`Failed to create issue "${summary}" (${res.status}): ${JSON.stringify(err)}`);
  }
  return parseJsonSafe(res);
}

export async function linkIssues(inwardIssueKey, outwardIssueKey, linkTypeName = 'Relates') {
  const res = await asUser().requestJira(route`/rest/api/3/issueLink`, {
    method: 'POST',
    headers: {
      Accept: 'application/json',
      'Content-Type': 'application/json'
    },
    body: JSON.stringify({
      type: { name: linkTypeName },
      inwardIssue: { key: inwardIssueKey },
      outwardIssue: { key: outwardIssueKey }
    })
  });
  return res.ok;
}

export async function addRemoteLinkToIssue(issueKey, { url, title, globalId }) {
  const res = await asUser().requestJira(route`/rest/api/3/issue/${issueKey}/remotelink`, {
    method: 'POST',
    headers: {
      Accept: 'application/json',
      'Content-Type': 'application/json'
    },
    body: JSON.stringify({
      globalId: globalId || `clingate-${issueKey}-${Date.now()}`,
      relationship: 'IEC 62304 Design Control Trace',
      object: {
        url,
        title
      }
    })
  });
  return res.ok;
}

export async function addCommentToIssue(issueKey, commentText) {
  const res = await asUser().requestJira(route`/rest/api/3/issue/${issueKey}/comment`, {
    method: 'POST',
    headers: {
      Accept: 'application/json',
      'Content-Type': 'application/json'
    },
    body: JSON.stringify({
      body: textToAdf(commentText)
    })
  });

  if (!res.ok) {
    const err = await parseJsonSafe(res);
    throw new Error(`Failed to comment on ${issueKey} (${res.status}): ${JSON.stringify(err)}`);
  }
  return parseJsonSafe(res);
}

export async function transitionIssueToDone(issueKey) {
  const transRes = await asUser().requestJira(route`/rest/api/3/issue/${issueKey}/transitions`, {
    headers: { Accept: 'application/json' }
  });
  if (!transRes.ok) return false;

  const data = await parseJsonSafe(transRes);
  const transitions = data?.transitions || [];
  const doneTransition = transitions.find(
    (t) =>
      t.to?.statusCategory?.key === 'done' ||
      /done|closed|resolved|complete|verified/i.test(t.name)
  );
  if (!doneTransition) return false;

  const execRes = await asUser().requestJira(route`/rest/api/3/issue/${issueKey}/transitions`, {
    method: 'POST',
    headers: {
      Accept: 'application/json',
      'Content-Type': 'application/json'
    },
    body: JSON.stringify({
      transition: { id: doneTransition.id }
    })
  });
  return execRes.ok;
}
