/**
 * Files only the currently highlighted row to Jira
 */
function fileSelectedToJira() {
  assertAllowedUser();
  const sheet = SpreadsheetApp.getActiveSpreadsheet().getActiveSheet();
  const activeRow = sheet.getActiveCell().getRow();

  // Validation: Don't file the header
  if (activeRow < 2) {
    SpreadsheetApp.getUi().alert('Please select a bug row (not the header).');
    return;
  }

  const rowData = sheet.getRange(activeRow, 1, 1, 8).getValues()[0];
  const status = rowData[4]; // Column E
  const jiraId = rowData[2]; // Column C
  const draft = rowData[6]; // Column G
  const priority = rowData[7]; // Column H
  const reporter = rowData[1]; // Column B

  // Logic Checks
  if (jiraId) {
    SpreadsheetApp.getUi().alert('This issue has already been filed: ' + jiraId);
    return;
  }
  if (status !== 'READY') {
    SpreadsheetApp.getUi().alert("Only rows marked 'READY' can be filed to Jira.");
    return;
  }
  if (!draft || !String(draft).trim()) {
    SpreadsheetApp.getUi().alert('Missing Jira draft in column G. Run triage first.');
    return;
  }
  if (!priority || !String(priority).trim()) {
    SpreadsheetApp.getUi().alert('Missing priority in column H. Run triage first.');
    return;
  }

  // Confirm with user
  const confirm = SpreadsheetApp.getUi().alert(
    'Confirm Filing',
    `File this to Jira with ${priority} priority?`,
    SpreadsheetApp.getUi().ButtonSet.YES_NO
  );

  if (confirm == SpreadsheetApp.getUi().Button.YES) {
    try {
      sheet.getRange(activeRow, 5).setValue('⏳ Filing...');

      // Extract a title from the draft (Assuming first line is TITLE: ...)
      const title = draft.split('\n')[0].replace('TITLE:', '').trim() || 'New Bug Report';

      const newJiraId = createJiraTicket(title, draft, priority);

      // Update the Sheet
      sheet.getRange(activeRow, 3).setValue(newJiraId); // Column C
      sheet.getRange(activeRow, 5).setValue('FILED')
        .setBackground('#cfe2f3') // Light Blue for filed
        .setFontColor('#0b5394');

      // Optional: Send Slack alert now that it's official
      // sendSlackNotification(title, priority, reporter, newJiraId);

      SpreadsheetApp.getUi().alert('Successfully created: ' + newJiraId);
    } catch (e) {
      sheet.getRange(activeRow, 5).setValue('READY'); // Reset status on error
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

  // Mapping Priority to your Jira's specific Names
  const priorityMap = {
    Blocker: 'Highest',
    Critical: 'High',
    Major: 'Medium',
    Normal: 'Low',
    Minor: 'Lowest'
  };

  const payload = {
    fields: {
      project: { key: PROJECT_KEY },
      summary: title,
      description: description,
      issuetype: { name: 'Bug' },
      // FIX: Using 'name' for priority
      // "priority": { "name": priorityMap[priority] || "Low" },
      // FIX: Using 'name' for priority
      // "priority": { "name": priorityMap[priority] || "Low" },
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

  return result.key;
}
