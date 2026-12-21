/**
 * Files only the currently highlighted row to Jira
 */
function fileSelectedToJira() {
  assertAllowedUser();
  apiKey = getApiKey();
  const sheet = SpreadsheetApp.getActiveSpreadsheet().getActiveSheet();
  const layout = resolveSheetLayout(sheet);
  const activeRow = sheet.getActiveCell().getRow();

  if (activeRow < layout.dataStartRow) {
    SpreadsheetApp.getUi().alert('Please select a bug row (not the header).');
    return;
  }

  const rowData = sheet.getRange(activeRow, 1, 1, layout.lastCol).getValues()[0];
  const description = getLayoutField_(rowData, layout, 'DESCRIPTION');
  const reporter = getLayoutField_(rowData, layout, 'REPORTER');
  const priority = getLayoutField_(rowData, layout, 'PRIORITY') || 'Normal';
  const jiraTracker = getLayoutField_(rowData, layout, 'JIRA_TRACKER');

  if (!description) {
    SpreadsheetApp.getUi().alert('No Issue Description found for this row.');
    return;
  }
  // Skip if Jira Tracker has ANY content (link, key, comment, manual note)
  if (String(jiraTracker || '').trim()) {
    SpreadsheetApp.getUi().alert('This row already has a value in Jira Tracker (L): ' + jiraTracker + '\nClear it first if you want to re-file.');
    return;
  }

  const confirm = SpreadsheetApp.getUi().alert(
    'Confirm Filing',
    'File this to Jira with ' + priority + ' priority?\n\nUsing columns: ' + layoutSummary_(layout),
    SpreadsheetApp.getUi().ButtonSet.YES_NO
  );

  if (confirm == SpreadsheetApp.getUi().Button.YES) {
    try {
      sheet.getRange(activeRow, layout.col.JIRA_TRACKER).setValue('⏳ Filing...');

      const descriptionWithLinks = getDescriptionWithLinks(sheet, activeRow, layout);
      const draft = generateJiraDraft(descriptionWithLinks, reporter);
      const title = draft.summary || String(description).substring(0, 100);
      const newJiraId = createJiraTicket(title, draft.description, priority);

      sheet.getRange(activeRow, layout.col.JIRA_TRACKER).setValue(newJiraId);
      SpreadsheetApp.getUi().alert('Successfully created: ' + newJiraId);
    } catch (e) {
      sheet.getRange(activeRow, layout.col.JIRA_TRACKER).setValue('❌ ERROR: ' + e.message);
      SpreadsheetApp.getUi().alert('Jira Error: ' + e.message);
    }
  }
}

function getJiraConfig() {
  const scriptProperties = PropertiesService.getScriptProperties();
  const label = scriptProperties.getProperty(JIRA_LABEL_PROPERTY) || DEFAULT_JIRA_LABEL;
  return {
    domain: scriptProperties.getProperty(JIRA_DOMAIN_PROPERTY),
    email: getJiraEmail(),
    token: getJiraToken(),
    projectKey: scriptProperties.getProperty(JIRA_PROJECT_KEY_PROPERTY),
    affectsVersion: scriptProperties.getProperty(JIRA_AFFECTS_VERSION_PROPERTY),
    jiraLabel: String(label).trim() || DEFAULT_JIRA_LABEL
  };
}

function getJiraLabel() {
  return getJiraConfig().jiraLabel;
}

function getTicketKeyFromTracker(tracker) {
  const value = String(tracker || '').trim();
  if (!value) return null;
  if (value.startsWith('http')) {
    const key = value.split('/browse/')[1];
    return key ? key.split(/[?#]/)[0] : null;
  }
  const match = value.match(/^([A-Z][A-Z0-9]+-\d+)$/i);
  return match ? match[1] : null;
}

/** True only when Jira Tracker already points at a filed Jira issue. */
function hasFiledJiraTracker(tracker) {
  return !!getTicketKeyFromTracker(tracker);
}

function jiraAuthHeader(email, token) {
  return 'Basic ' + Utilities.base64Encode(email + ':' + token);
}

function createJiraTicket(title, description, priority) {
  const config = getJiraConfig();

  const payload = {
    fields: {
      project: { key: config.projectKey },
      summary: title,
      description: description,
      issuetype: { name: 'Bug' },
      priority: { name: priority || 'Normal' },
      labels: [config.jiraLabel],
      versions: [
        { name: config.affectsVersion }
      ]
    }
  };

  const options = {
    method: 'post',
    contentType: 'application/json',
    headers: { Authorization: jiraAuthHeader(config.email, config.token) },
    payload: JSON.stringify(payload),
    muteHttpExceptions: true
  };

  const response = UrlFetchApp.fetch(`https://${config.domain}/rest/api/2/issue`, options);
  const result = JSON.parse(response.getContentText());
  if (response.getResponseCode() !== 201) throw new Error(result.errors ? JSON.stringify(result.errors) : 'Jira API Error');

  return `https://${config.domain}/browse/${result.key}`;
}

/**
 * Regenerates the Jira description from the sheet (including hyperlink URLs)
 * and updates the existing ticket. Does not create a new ticket.
 */
function updateSelectedJiraTicket() {
  assertAllowedUser();
  apiKey = getApiKey();
  const sheet = SpreadsheetApp.getActiveSpreadsheet().getActiveSheet();
  const layout = resolveSheetLayout(sheet);
  const activeRow = sheet.getActiveCell().getRow();

  if (activeRow < layout.dataStartRow) {
    SpreadsheetApp.getUi().alert('Please select a bug row (not the header).');
    return;
  }

  const rowData = sheet.getRange(activeRow, 1, 1, layout.lastCol).getValues()[0];
  const description = getLayoutField_(rowData, layout, 'DESCRIPTION');
  const reporter = getLayoutField_(rowData, layout, 'REPORTER');
  const jiraTracker = getLayoutField_(rowData, layout, 'JIRA_TRACKER');
  const ticketKey = getTicketKeyFromTracker(jiraTracker);

  if (!description) {
    SpreadsheetApp.getUi().alert('No Issue Description found for this row.');
    return;
  }
  if (!ticketKey) {
    SpreadsheetApp.getUi().alert(
      'This row does not have a filed Jira URL/key in the Jira Tracker column (' +
        layout.letter.JIRA_TRACKER + ').'
    );
    return;
  }

  const confirm = SpreadsheetApp.getUi().alert(
    'Update Jira Ticket',
    'Rewrite description on ' + ticketKey + ' from the sheet (with real links)?',
    SpreadsheetApp.getUi().ButtonSet.YES_NO
  );
  if (confirm !== SpreadsheetApp.getUi().Button.YES) return;

  try {
    const resolved = resolveDescriptionLinks(sheet, activeRow, layout);
    const draft = generateJiraDraft(resolved.description, reporter);
    updateJiraTicketDescription(ticketKey, draft.description);
    SpreadsheetApp.getUi().alert(
      'Updated description on ' + ticketKey +
        (resolved.urls.length ? '\n\nLinks used:\n' + resolved.urls.join('\n') : '\n\n(No Drive URLs found; description still updated from sheet text.)')
    );
  } catch (e) {
    SpreadsheetApp.getUi().alert('Jira Update Error: ' + e.message);
  }
}

/**
 * Updates descriptions on all rows that already have a Jira browse URL.
 */
function updateAllJiraTickets() {
  assertAllowedUser();
  apiKey = getApiKey();
  const sheet = SpreadsheetApp.getActiveSpreadsheet().getActiveSheet();
  const layout = resolveSheetLayout(sheet);
  const lastRow = sheet.getLastRow();
  if (lastRow < layout.dataStartRow) return;

  const confirm = SpreadsheetApp.getUi().alert(
    'Update All Jira Tickets',
    'Rewrite descriptions on all filed tickets from the sheet (with real links)?\n\nColumns: ' +
      layoutSummary_(layout),
    SpreadsheetApp.getUi().ButtonSet.YES_NO
  );
  if (confirm !== SpreadsheetApp.getUi().Button.YES) return;

  loadSmartChipUrlCache(sheet, layout);

  const data = sheet.getRange(layout.dataStartRow, 1, lastRow - layout.dataStartRow + 1, layout.lastCol).getValues();
  let updated = 0;
  let skipped = 0;
  let errors = 0;

  data.forEach(function(row, index) {
    const rowNum = index + layout.dataStartRow;
    const description = getLayoutField_(row, layout, 'DESCRIPTION');
    const reporter = getLayoutField_(row, layout, 'REPORTER');
    const ticketKey = getTicketKeyFromTracker(getLayoutField_(row, layout, 'JIRA_TRACKER'));

    if (!description || !ticketKey) {
      skipped++;
      return;
    }

    try {
      const resolved = resolveDescriptionLinks(sheet, rowNum, layout);
      const draft = generateJiraDraft(resolved.description, reporter);
      updateJiraTicketDescription(ticketKey, draft.description);
      updated++;
    } catch (e) {
      errors++;
    }
  });

  SpreadsheetApp.getUi().alert(
    'Jira Update Complete',
    'Updated: ' + updated + ' | Skipped: ' + skipped + ' | Errors: ' + errors,
    SpreadsheetApp.getUi().ButtonSet.OK
  );
}

function updateJiraTicketDescription(ticketKey, description) {
  const config = getJiraConfig();
  const payload = {
    fields: {
      description: description
    }
  };
  const options = {
    method: 'put',
    contentType: 'application/json',
    headers: { Authorization: jiraAuthHeader(config.email, config.token) },
    payload: JSON.stringify(payload),
    muteHttpExceptions: true
  };

  const response = UrlFetchApp.fetch(`https://${config.domain}/rest/api/2/issue/${ticketKey}`, options);
  if (response.getResponseCode() !== 204) {
    let detail = 'Jira API Error';
    try {
      const result = JSON.parse(response.getContentText());
      detail = result.errors ? JSON.stringify(result.errors) : (result.errorMessages || detail);
    } catch (e) {
      // keep default detail
    }
    throw new Error(detail);
  }
}

function addLabelToAllTickets() {
  assertAllowedUser();
  const config = getJiraConfig();

  const sheet = SpreadsheetApp.getActiveSpreadsheet().getActiveSheet();
  const layout = resolveSheetLayout(sheet);
  const lastRow = sheet.getLastRow();
  if (lastRow < layout.dataStartRow) return;

  const data = sheet.getRange(
    layout.dataStartRow,
    layout.col.JIRA_TRACKER,
    lastRow - layout.dataStartRow + 1,
    1
  ).getValues();
  let updated = 0;
  let errors = 0;

  data.forEach(function(row) {
    const ticketKey = getTicketKeyFromTracker(row[0]);
    if (!ticketKey) return;

    try {
      const payload = { update: { labels: [{ add: config.jiraLabel }] } };
      const options = {
        method: 'put',
        contentType: 'application/json',
        headers: { Authorization: jiraAuthHeader(config.email, config.token) },
        payload: JSON.stringify(payload),
        muteHttpExceptions: true
      };

      const response = UrlFetchApp.fetch(`https://${config.domain}/rest/api/2/issue/${ticketKey}`, options);
      if (response.getResponseCode() === 204) {
        updated++;
      } else {
        errors++;
      }
    } catch (e) {
      errors++;
    }
  });

  SpreadsheetApp.getUi().alert(
    'Label Update Complete',
    'Label "' + config.jiraLabel + '" added.\nUpdated: ' + updated + ' | Errors: ' + errors,
    SpreadsheetApp.getUi().ButtonSet.OK
  );
}
