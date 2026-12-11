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

/**
 * Cursor-paginated Jira issue search via POST /rest/api/3/search/jql.
 * Follows nextPageToken up to maxTotal and explicitly signals `truncated` when more issues exist.
 */
export async function searchProjectIssues(projectKey, maxTotal = 500) {
  const safeProjectKey = String(projectKey || '').replace(/[^A-Z0-9_]/gi, '').toUpperCase();
  if (!safeProjectKey) {
    throw new Error('Invalid Jira project key.');
  }

  const allIssues = [];
  let nextPageToken = null;
  let truncated = false;
  const pageSize = 100;

  for (let page = 0; page < Math.ceil(maxTotal / pageSize) + 1; page++) {
    const remaining = maxTotal - allIssues.length;
    if (remaining <= 0) {
      if (nextPageToken) truncated = true;
      break;
    }

    const body = {
      jql: `project = "${safeProjectKey}" ORDER BY created DESC`,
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

    const res = await asUser().requestJira(route`/rest/api/3/search/jql`, {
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
    allIssues.push(...batch);

    nextPageToken = data?.nextPageToken || null;
    if (!nextPageToken || data?.isLast === true || batch.length === 0) {
      break;
    }
    if (allIssues.length >= maxTotal) {
      truncated = true;
      break;
    }
  }

  return {
    issues: allIssues,
    truncated,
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
