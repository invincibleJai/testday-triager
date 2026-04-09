/**
 * FIXED: March 2026 Embedding Logic
 * Handles the updated 'embeddings' array structure.
 */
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

  // FIXED LOGIC:
  // Older models returned: json.embedding.values
  // 2026 models return: json.embeddings[0].values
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

function askGeminiIfDuplicate(newIssue, existingList, key) {
  const prompt = `You are a Lead QA Engineer.
  NEW REPORT: "${newIssue}"
  EXISTING REPORTS:
  ${existingList}

  TASK: Determine if the New Report has the same ROOT CAUSE as an existing one.
  Example: "Logged out frequently" and "Session timeout too short" are DUPLICATES.

  Return JSON: {"isDuplicate": true, "matchedID": "ID-Number", "reason": "Both complain about session timeouts."}
  OR {"isDuplicate": false}`;

  return JSON.parse(callGeminiChat(prompt, key));
}

function processJiraDraft(text, reporter, key) {
  const prompt = `You are a Strict QA Lead. Analyze this bug report: "${text}".

  CRITERIA FOR 'READY':
  - Must have a clear explanation of what is broken.
  - Must imply or state a specific location (page, button, or feature).
  - Must not be a single word (e.g., "broken", "error").

  If the report is too vague to act upon, set status to 'INCOMPLETE'.

  Return JSON:
  {
    "status": "READY" or "INCOMPLETE",
    "priority": "Blocker/Critical/Major/Normal/Minor",
    "reason": "If READY: Why it is actionable. If INCOMPLETE: Exactly what is missing (e.g., 'Needs steps to reproduce').",
    "draft": "TITLE: [Component] Short Summary\\n\\nDESCRIPTION: Detailed breakdown\\n\\nREPORTER: ${reporter}"
  }`;

  return JSON.parse(callGeminiChat(prompt));
}
