function runTriage() {
  assertAllowedUser();
  apiKey = getApiKey();
  const sheet = SpreadsheetApp.getActiveSpreadsheet().getActiveSheet();
  const layout = resolveSheetLayout(sheet);
  const lastRow = sheet.getLastRow();
  if (lastRow < layout.dataStartRow) return;

  const range = sheet.getRange(layout.dataStartRow, 1, lastRow - layout.dataStartRow + 1, layout.lastCol);
  const data = range.getValues();

  const embeddings = [];
  const results = { filed: 0, duplicates: 0, incomplete: 0, errors: 0 };
  const descIdx = layout.col.DESCRIPTION - 1;
  const trackerIdx = layout.col.JIRA_TRACKER - 1;
  const reporterIdx = layout.col.REPORTER ? layout.col.REPORTER - 1 : -1;
  const priorityIdx = layout.col.PRIORITY - 1;

  // Pre-compute embeddings for rows that already have descriptions (for duplicate matching)
  data.forEach(function(row, index) {
    if (row[descIdx] && hasFiledJiraTracker(row[trackerIdx])) {
      try {
        embeddings.push({ index: index, embedding: getGeminiEmbedding(String(row[descIdx])) });
      } catch (e) {
        // Skip embedding failures for existing rows
      }
    }
  });

  data.forEach(function(row, index) {
    const rowNum = index + layout.dataStartRow;
    const description = row[descIdx];
    const reporter = reporterIdx >= 0 ? row[reporterIdx] : '';
    const priority = row[priorityIdx];
    const jiraTracker = row[trackerIdx];

    // Skip if Jira Tracker already has ANY value (link, key, comment, or prior marker).
    // This prevents re-filing rows with manual notes like "not a bug", "duplicate", etc.
    if (!description || String(jiraTracker || '').trim()) return;

    try {
      sheet.getRange(rowNum, layout.col.JIRA_TRACKER).setValue('⏳ Analyzing...');

      const currentEmbedding = getGeminiEmbedding(String(description));

      let isDuplicate = false;
      for (let i = 0; i < embeddings.length; i++) {
        const similarity = cosineSimilarity(currentEmbedding, embeddings[i].embedding);
        if (similarity > DUPLICATE_THRESHOLD) {
          const matchedRow = embeddings[i].index + layout.dataStartRow;
          sheet.getRange(rowNum, layout.col.JIRA_TRACKER).setValue('🚫 DUPLICATE of row ' + matchedRow);
          isDuplicate = true;
          results.duplicates++;
          break;
        }
      }

      if (isDuplicate) {
        embeddings.push({ index: index, embedding: currentEmbedding });
        return;
      }

      const existingIssues = data
        .map(function(r, idx) {
          return {
            text: r[descIdx],
            row: idx + layout.dataStartRow,
            jira: r[trackerIdx]
          };
        })
        .filter(function(item) {
          return item.text && item.row !== rowNum && item.jira && !String(item.jira).startsWith('🚫');
        })
        .map(function(item) {
          return 'ID-' + item.row + ': ' + item.text;
        })
        .slice(0, 30);

      if (existingIssues.length > 0) {
        const aiCheck = askGeminiIfDuplicate(String(description), existingIssues.join('\n'));
        if (aiCheck.isDuplicate) {
          sheet.getRange(rowNum, layout.col.JIRA_TRACKER).setValue('🚫 DUPLICATE of row ' + aiCheck.matchedID);
          embeddings.push({ index: index, embedding: currentEmbedding });
          results.duplicates++;
          return;
        }
      }

      const analysis = assessQuality(String(description));
      if (analysis.status === 'INCOMPLETE') {
        sheet.getRange(rowNum, layout.col.JIRA_TRACKER).setValue('⚠️ INCOMPLETE: ' + analysis.reason);
        embeddings.push({ index: index, embedding: currentEmbedding });
        results.incomplete++;
        return;
      }

      const descriptionWithLinks = getDescriptionWithLinks(sheet, rowNum, layout);
      const draft = generateJiraDraft(descriptionWithLinks, reporter);
      const title = draft.summary || String(description).substring(0, 100);
      const jiraPriority = priority || 'Normal';

      const newJiraId = createJiraTicket(title, draft.description, jiraPriority);

      sheet.getRange(rowNum, layout.col.JIRA_TRACKER).setValue(newJiraId);
      embeddings.push({ index: index, embedding: currentEmbedding });
      results.filed++;
    } catch (e) {
      sheet.getRange(rowNum, layout.col.JIRA_TRACKER).setValue('❌ ERROR: ' + e.message);
      results.errors++;
    }
  });

  SpreadsheetApp.getUi().alert(
    'Triage Complete',
    'Columns: ' + layoutSummary_(layout) +
      '\nFiled: ' + results.filed +
      ' | Duplicates: ' + results.duplicates +
      ' | Incomplete: ' + results.incomplete +
      ' | Errors: ' + results.errors,
    SpreadsheetApp.getUi().ButtonSet.OK
  );
}
