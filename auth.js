/**
 * Reads allowed users from Script Properties.
 * Supported formats:
 *  - JSON array string: ["user1@example.com","user2@example.com"]
 *  - Comma-separated string: user1@example.com,user2@example.com
 */
function getAllowedUsers() {
  const raw = PropertiesService.getScriptProperties().getProperty(ALLOWED_USERS_PROPERTY);
  if (!raw) return [];

  try {
    const parsed = JSON.parse(raw);
    if (Array.isArray(parsed)) {
      return parsed
        .map(email => String(email).trim().toLowerCase())
        .filter(Boolean);
    }
  } catch (e) {
    // Fallback to CSV parsing when the value is not JSON.
  }

  // Handle loosely formatted inputs, e.g.:
  // ['user@example.com'] or ["user@example.com"] or user@example.com,user2@example.com
  const normalized = raw.trim().replace(/^\[/, '').replace(/\]$/, '');

  return normalized
    .split(',')
    .map(email => email.trim().replace(/^['"]+|['"]+$/g, '').toLowerCase())
    .filter(Boolean);
}

function getCurrentUserEmail() {
  return Session.getActiveUser().getEmail().trim().toLowerCase();
}

/**
 * Blocks unauthorized users from invoking entrypoint functions directly.
 * onOpen should call with false to avoid noisy popups on spreadsheet load.
 */
function assertAllowedUser(showUiAlert) {
  const shouldAlert = showUiAlert !== false;
  const userEmail = getCurrentUserEmail();
  const allowedUsers = getAllowedUsers();
  const isAllowed = userEmail && allowedUsers.indexOf(userEmail) !== -1;

  if (isAllowed) return userEmail;

  console.log('Unauthorized access attempt.');
  if (shouldAlert) {
    SpreadsheetApp.getUi().alert('You are not authorized to use this workflow.');
  }
  throw new Error('Unauthorized user');
}

/**
 * Pop-up to ask the user for their key (Stored in THEIR Google Account only)
 */
function promptForKey() {
  const ui = SpreadsheetApp.getUi();
  const response = ui.prompt(
    'Gemini API Key Required',
    'Please paste your Gemini API Key from Google AI Studio. This is stored privately for your account and is NOT visible to other editors:',
    ui.ButtonSet.OK_CANCEL
  );

  if (response.getSelectedButton() == ui.Button.OK) {
    const enteredKey = response.getResponseText().trim();
    if (!validateApiKey(enteredKey)) {
      // If validation fails, we clear the saved key so they are prompted again next time
      PropertiesService.getUserProperties().deleteProperty('GEMINI_API_KEY');
      SpreadsheetApp.getUi().alert('❌ Invalid API Key: The key provided was rejected by Google. Please check your key in AI Studio and try again.');
      return;
    }
    if (enteredKey) {
      PropertiesService.getUserProperties().setProperty('GEMINI_API_KEY', enteredKey);
      return enteredKey;
    }
  }
  throw new Error('API Key is required to run triage.');
}

/**
 * Gets the API Key from UserProperties or prompts the user if missing
 */
function getApiKey() {
  const userProperties = PropertiesService.getUserProperties();
  let key = userProperties.getProperty('GEMINI_API_KEY');

  if (!key) {
    key = promptForKey();
  }
  return key;
}

/**
 * Pop-up to ask the user for their Jira API token
 * (stored privately in their User Properties).
 */
function promptForJiraToken() {
  const ui = SpreadsheetApp.getUi();
  const response = ui.prompt(
    'Jira API Token Required',
    'Please paste your Jira API token (from id.atlassian.com). It is stored privately for your account and is NOT visible to other editors:',
    ui.ButtonSet.OK_CANCEL
  );

  if (response.getSelectedButton() == ui.Button.OK) {
    const enteredToken = response.getResponseText().trim();
    if (enteredToken) {
      PropertiesService.getUserProperties().setProperty('JIRA_API_TOKEN', enteredToken);
      return enteredToken;
    }
  }

  throw new Error('Jira API token is required to file tickets.');
}

/**
 * Gets Jira token from UserProperties or prompts user if missing.
 */
function getJiraToken() {
  const userProperties = PropertiesService.getUserProperties();
  let token = userProperties.getProperty('JIRA_API_TOKEN');

  if (!token) {
    token = promptForJiraToken();
  }
  return token;
}

/**
 * Uses logged-in user email for Jira auth.
 */
function getJiraEmail() {
  const sessionEmail = getCurrentUserEmail();
  if (sessionEmail && sessionEmail.indexOf('@') > 0) {
    return sessionEmail;
  }
  throw new Error('Could not detect your logged-in email. Please run this from a Google Workspace account session.');
}

/**
 * Pings the API to check if the key is functional
 */
function validateApiKey(key) {
  try {
    const url = `${BASE_URL}/models/${CHAT_MODEL}:generateContent?key=${key}`;
    const payload = { contents: [{ parts: [{ text: 'ping' }] }] };
    const options = {
      method: 'post',
      contentType: 'application/json',
      payload: JSON.stringify(payload),
      muteHttpExceptions: true
    };

    const response = UrlFetchApp.fetch(url, options);
    return response.getResponseCode() === 200; // Returns true if the key is valid
  } catch (e) {
    return false;
  }
}
