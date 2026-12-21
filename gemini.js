function getGeminiEmbedding(text) {
  const url = `${BASE_URL}/models/${EMBEDDING_MODEL}:embedContent?key=${apiKey}`;

  const payload = {
    model: `models/${EMBEDDING_MODEL}`,
    content: { parts: [{ text: text }] },
    outputDimensionality: 768
  };

  const options = {
    method: 'post',
    contentType: 'application/json',
    payload: JSON.stringify(payload),
    muteHttpExceptions: true
  };

  const response = UrlFetchApp.fetch(url, options);
  const json = JSON.parse(response.getContentText());

  if (response.getResponseCode() !== 200) {
    throw new Error(`Embedding Error: ${json.error ? json.error.message : 'Unknown error'}`);
  }

  if (json.embeddings && json.embeddings.length > 0) {
    return json.embeddings[0].values;
  } else if (json.embedding) {
    return json.embedding.values;
  } else {
    throw new Error('Could not find embedding values in the API response.');
  }
}

function callGeminiChat(prompt) {
  const url = `${BASE_URL}/models/${CHAT_MODEL}:generateContent?key=${apiKey}`;
  const payload = {
    contents: [{ parts: [{ text: prompt }] }],
    generationConfig: { responseMimeType: 'application/json' }
  };
  const response = UrlFetchApp.fetch(url, { method: 'post', contentType: 'application/json', payload: JSON.stringify(payload) });
  return JSON.parse(response.getContentText()).candidates[0].content.parts[0].text;
}

function askGeminiIfDuplicate(newIssue, existingList) {
  const prompt = `You are a Lead QA Engineer.
  NEW REPORT: "${newIssue}"
  EXISTING REPORTS:
  ${existingList}

  TASK: Determine if the New Report has the same ROOT CAUSE as an existing one.
  Example: "Logged out frequently" and "Session timeout too short" are DUPLICATES.

  Return JSON: {"isDuplicate": true, "matchedID": "ID-Number", "reason": "Both complain about session timeouts."}
  OR {"isDuplicate": false}`;

  return JSON.parse(callGeminiChat(prompt));
}

function assessQuality(text) {
  const prompt = `You are a Strict QA Lead. Analyze this bug report: "${text}".

  CRITERIA FOR 'READY':
  - Must have a clear explanation of what is broken.
  - Must imply or state a specific location (page, button, or feature).
  - Must not be a single word (e.g., "broken", "error").

  If the report is too vague to act upon, set status to 'INCOMPLETE'.

  Return JSON:
  {
    "status": "READY" or "INCOMPLETE",
    "reason": "If READY: Why it is actionable. If INCOMPLETE: Exactly what is missing."
  }`;

  return JSON.parse(callGeminiChat(prompt));
}

function generateJiraDraft(text, reporter) {
  const prompt = `You are a QA Engineer writing a Jira bug ticket. Based on this bug report: "${text}"

  IMPORTANT:
  - You MUST preserve ALL http/https URLs from the original report exactly as full URLs.
  - Never replace a URL with only a filename (e.g. "Screen Recording ....mov").
  - Under Links/Screenshots, list the full URLs only (one per line). If a line has both a filename and a URL, keep the URL.
  - If the report already has Actual Behavior / Expected Behavior / Reproduction sections, keep that information (you may tidy wording but do not drop facts).
  - FORMATTING: Use Jira wiki markup for headings. Make every section heading bold with *asterisks*: *Steps to Reproduce:*, *Actual Behavior:*, *Expected Behavior:*, *Links/Screenshots:*, *Reporter:*. Do NOT use plain "Steps to Reproduce:" without bold.

  Return JSON:
  {
    "summary": "Short one-line summary suitable for a Jira title (max 120 chars)",
    "description": "Detailed Jira description starting directly with the problem statement (do NOT add a 'Description:' heading — the field itself is already called Description). Then include sections with Jira wiki bold headings: *Steps to Reproduce:* (if inferable), *Expected Behavior:*, *Actual Behavior:*, and *Links/Screenshots:* (list all full URLs from the original report). End with: *Reporter:* ${reporter || 'Unknown'}"
  }`;

  const draft = JSON.parse(callGeminiChat(prompt));
  draft.description = applyJiraBoldHeadings_(draft.description);
  return ensureLinksInDraft(draft, text, reporter);
}

function applyJiraBoldHeadings_(desc) {
  let d = String(desc || '');
  // Bold any plain plain headings Gemini might still return
  d = d.replace(/^Steps to Reproduce:/gmi, '*Steps to Reproduce:*');
  d = d.replace(/^Actual Behavior:/gmi, '*Actual Behavior:*');
  d = d.replace(/^Expected Behavior:/gmi, '*Expected Behavior:*');
  d = d.replace(/^Links\/Screenshots:/gmi, '*Links/Screenshots:*');
  d = d.replace(/^Reporter:/gmi, '*Reporter:*');
  return d;
}

/**
 * Appends any URLs from the source text that Gemini omitted from Links/Screenshots.
 */
function ensureLinksInDraft(draft, sourceText, reporter) {
  const urls = String(sourceText || '').match(/https?:\/\/[^\s<>"']+/g) || [];
  if (!draft || urls.length === 0) return draft;

  let description = String(draft.description || '');
  const missing = [];
  const seen = {};
  const existingKeys = {};
  const existingMatches = description.match(/https?:\/\/[^\s<>"']+/g) || [];
  existingMatches.forEach(function(u) {
    existingKeys[urlDedupeKey_(u)] = true;
  });

  urls.forEach(function(raw) {
    const url = normalizeUrlForOutput_(raw);
    const key = urlDedupeKey_(url);
    if (seen[key] || existingKeys[key]) {
      seen[key] = true;
      return;
    }
    seen[key] = true;
    existingKeys[key] = true;
    missing.push(url);
  });

  if (missing.length === 0) return draft;

  if (/Links\/Screenshots:/i.test(description)) {
    description = description.replace(
      /(Links\/Screenshots:\s*)/i,
      '$1\n' + missing.join('\n') + '\n'
    );
    // Ensure bold markup if Gemini returned plain heading
    if (description.indexOf('*Links/Screenshots:*') === -1) {
      description = description.replace(/Links\/Screenshots:/i, '*Links/Screenshots:*');
    }
  } else {
    const reporterLinePlain = 'Reporter: ' + reporter;
    const reporterLineBold = '*Reporter:* ' + reporter;
    if (description.indexOf(reporterLinePlain) !== -1 || description.indexOf(reporterLineBold) !== -1) {
      const marker = description.indexOf(reporterLineBold) !== -1 ? reporterLineBold : reporterLinePlain;
      description = description.replace(
        marker,
        '*Links/Screenshots:*\n' + missing.join('\n') + '\n\n' + marker
      );
    } else {
      description += '\n\n*Links/Screenshots:*\n' + missing.join('\n') + '\n\n*Reporter:* ' + reporter;
    }
  }

  draft.description = description;
  return draft;
}
