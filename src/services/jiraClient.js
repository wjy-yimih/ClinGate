import { asUser, route } from '@forge/api';

/**
 * Safely parse JSON response from Forge product fetch calls.
 */
async function parseJsonSafe(response) {
  const text = await response.text();
  if (!text) return null;
  try {
    return JSON.parse(text);
  } catch {
    return { raw: text };
  }
}

/**
 * Convert plain text paragraphs into Atlassian Document Format (ADF).
 */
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

/**
 * Flatten an ADF document or string description into searchable plain text.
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
  const res = await asUser().requestJira(route`/rest/api/3/project/search?maxResults=25`, {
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
  const res = await asUser().requestJira(route`/rest/api/3/project/${projectKey}`, {
    headers: { Accept: 'application/json' }
  });
  if (!res.ok) {
    return null;
  }
  return parseJsonSafe(res);
}

/**
 * Fetch issues in a Jira project using the modern POST /rest/api/3/search/jql endpoint.
 */
export async function searchProjectIssues(projectKey, maxResults = 100) {
  const safeProjectKey = String(projectKey || '').replace(/[^A-Z0-9_]/gi, '').toUpperCase();
  if (!safeProjectKey) {
    throw new Error('Invalid Jira project key.');
  }
  const body = {
    jql: `project = "${safeProjectKey}" ORDER BY created DESC`,
    maxResults,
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
    throw new Error(`Jira search failed (${res.status}): ${JSON.stringify(err)}`);
  }

  const data = await parseJsonSafe(res);
  return data?.issues || [];
}

export async function getIssueByKey(issueKey) {
  const res = await asUser().requestJira(
    route`/rest/api/3/issue/${issueKey}?fields=summary,description,status,priority,issuetype,labels,updated,created,assignee,issuelinks,project`,
    { headers: { Accept: 'application/json' } }
  );
  if (!res.ok) {
    const err = await parseJsonSafe(res);
    throw new Error(`Failed to load Jira issue ${issueKey} (${res.status}): ${JSON.stringify(err)}`);
  }
  return parseJsonSafe(res);
}

export async function getIssueRemoteLinks(issueKey) {
  const res = await asUser().requestJira(route`/rest/api/3/issue/${issueKey}/remotelink`, {
    headers: { Accept: 'application/json' }
  });
  if (!res.ok) return [];
  const data = await parseJsonSafe(res);
  return Array.isArray(data) ? data : [];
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
