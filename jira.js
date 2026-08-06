/**
 * Files only the currently highlighted row to Jira
 */
function fileSelectedToJira() {
  assertAllowedUser();
  apiKey = getApiKey();
  const sheet = SpreadsheetApp.getActiveSpreadsheet().getActiveSheet();
  const activeRow = sheet.getActiveCell().getRow();

  if (activeRow < DATA_START_ROW) {
    SpreadsheetApp.getUi().alert('Please select a bug row (not the header).');
    return;
  }

  const rowData = sheet.getRange(activeRow, 1, 1, TOTAL_COLUMNS).getValues()[0];
  const description = rowData[COL.DESCRIPTION - 1];
  const reporter = rowData[COL.REPORTER - 1];
  const priority = rowData[COL.PRIORITY - 1] || 'Normal';
  const jiraTracker = rowData[COL.JIRA_TRACKER - 1];

  if (!description) {
    SpreadsheetApp.getUi().alert('No description found in column A.');
    return;
  }
  if (jiraTracker && !String(jiraTracker).startsWith('⚠️') && !String(jiraTracker).startsWith('❌')) {
    SpreadsheetApp.getUi().alert('This row already has a Jira tracker: ' + jiraTracker);
    return;
  }

  const confirm = SpreadsheetApp.getUi().alert(
    'Confirm Filing',
    `File this to Jira with ${priority} priority?`,
    SpreadsheetApp.getUi().ButtonSet.YES_NO
  );

  if (confirm == SpreadsheetApp.getUi().Button.YES) {
    try {
      sheet.getRange(activeRow, COL.JIRA_TRACKER).setValue('⏳ Filing...');

      const draft = generateJiraDraft(description, reporter);
      const title = draft.summary || description.substring(0, 100);
      const newJiraId = createJiraTicket(title, draft.description, priority);

      sheet.getRange(activeRow, COL.JIRA_TRACKER).setValue(newJiraId);
      SpreadsheetApp.getUi().alert('Successfully created: ' + newJiraId);
    } catch (e) {
      sheet.getRange(activeRow, COL.JIRA_TRACKER).setValue('❌ ERROR: ' + e.message);
      SpreadsheetApp.getUi().alert('Jira Error: ' + e.message);
    }
  }
}

function createJiraTicket(title, description, priority) {
  const scriptProperties = PropertiesService.getScriptProperties();
  const JIRA_DOMAIN = scriptProperties.getProperty(JIRA_DOMAIN_PROPERTY);
  const EMAIL = getJiraEmail();
  const API_TOKEN = getJiraToken();
  const PROJECT_KEY = scriptProperties.getProperty(JIRA_PROJECT_KEY_PROPERTY);
  const AFFECTS_VERSION_ID = scriptProperties.getProperty(JIRA_AFFECTS_VERSION_PROPERTY);

  const payload = {
    fields: {
      project: { key: PROJECT_KEY },
      summary: title,
      description: description,
      issuetype: { name: 'Bug' },
      priority: { name: priority || 'Normal' },
      versions: [
        { name: AFFECTS_VERSION_ID }
      ]
    }
  };

  const options = {
    method: 'post',
    contentType: 'application/json',
    headers: { Authorization: 'Basic ' + Utilities.base64Encode(EMAIL + ':' + API_TOKEN) },
    payload: JSON.stringify(payload),
    muteHttpExceptions: true
  };

  const response = UrlFetchApp.fetch(`https://${JIRA_DOMAIN}/rest/api/2/issue`, options);
  const result = JSON.parse(response.getContentText());
  if (response.getResponseCode() !== 201) throw new Error(result.errors ? JSON.stringify(result.errors) : 'Jira API Error');

  return `https://${JIRA_DOMAIN}/browse/${result.key}`;
}
