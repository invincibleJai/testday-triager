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

  IMPORTANT: You MUST preserve ALL URLs and links from the original report (Google Drive links, screenshot links, any http/https URLs). Include them in the description exactly as they appear.

  Return JSON:
  {
    "summary": "Short one-line summary suitable for a Jira title (max 120 chars)",
    "description": "Detailed Jira description starting directly with the problem statement (do NOT add a 'Description:' heading — the field itself is already called Description). Then include sections: Steps to Reproduce (if inferable), Expected vs Actual behavior, and Links/Screenshots (list all URLs from the original report). End with: Reporter: ${reporter}"
  }`;

  return JSON.parse(callGeminiChat(prompt));
}
