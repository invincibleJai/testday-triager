function runTriage() {
  assertAllowedUser();
  apiKey = getApiKey();
  const sheet = SpreadsheetApp.getActiveSpreadsheet().getActiveSheet();
  const lastRow = sheet.getLastRow();
  if (lastRow < DATA_START_ROW) return;

  const range = sheet.getRange(DATA_START_ROW, 1, lastRow - DATA_START_ROW + 1, TOTAL_COLUMNS);
  const data = range.getValues();

  const embeddings = [];
  const results = { filed: 0, duplicates: 0, incomplete: 0, errors: 0 };

  // Pre-compute embeddings for rows that already have descriptions (for duplicate matching)
  data.forEach((row, index) => {
    if (row[COL.DESCRIPTION - 1] && row[COL.JIRA_TRACKER - 1]) {
      try {
        embeddings.push({ index, embedding: getGeminiEmbedding(row[COL.DESCRIPTION - 1]) });
      } catch (e) {
        // Skip embedding failures for existing rows
      }
    }
  });

  data.forEach((row, index) => {
    const rowNum = index + DATA_START_ROW;
    const description = row[COL.DESCRIPTION - 1];
    const reporter = row[COL.REPORTER - 1];
    const priority = row[COL.PRIORITY - 1];
    const jiraTracker = row[COL.JIRA_TRACKER - 1];

    if (!description || jiraTracker) return;

    try {
      sheet.getRange(rowNum, COL.JIRA_TRACKER).setValue('⏳ Analyzing...');

      // 1. Get embedding for this row
      const currentEmbedding = getGeminiEmbedding(description);

      // 2. Vector-based duplicate check
      let isDuplicate = false;
      for (let i = 0; i < embeddings.length; i++) {
        const similarity = cosineSimilarity(currentEmbedding, embeddings[i].embedding);
        if (similarity > DUPLICATE_THRESHOLD) {
          const matchedRow = embeddings[i].index + DATA_START_ROW;
          sheet.getRange(rowNum, COL.JIRA_TRACKER).setValue('🚫 DUPLICATE of row ' + matchedRow);
          isDuplicate = true;
          results.duplicates++;
          break;
        }
      }

      if (isDuplicate) {
        embeddings.push({ index, embedding: currentEmbedding });
        return;
      }

      // 3. LLM-based duplicate check against existing descriptions
      const existingIssues = data
        .map((r, idx) => ({ text: r[COL.DESCRIPTION - 1], row: idx + DATA_START_ROW, jira: r[COL.JIRA_TRACKER - 1] }))
        .filter(item => item.text && item.row !== rowNum && item.jira && !String(item.jira).startsWith('🚫'))
        .map(item => `ID-${item.row}: ${item.text}`)
        .slice(0, 30);

      if (existingIssues.length > 0) {
        const aiCheck = askGeminiIfDuplicate(description, existingIssues.join('\n'));
        if (aiCheck.isDuplicate) {
          sheet.getRange(rowNum, COL.JIRA_TRACKER).setValue('🚫 DUPLICATE of row ' + aiCheck.matchedID);
          embeddings.push({ index, embedding: currentEmbedding });
          results.duplicates++;
          return;
        }
      }

      // 4. Quality check
      const analysis = assessQuality(description);
      if (analysis.status === 'INCOMPLETE') {
        sheet.getRange(rowNum, COL.JIRA_TRACKER).setValue('⚠️ INCOMPLETE: ' + analysis.reason);
        embeddings.push({ index, embedding: currentEmbedding });
        results.incomplete++;
        return;
      }

      // 5. Generate Jira draft and file directly
      const draft = generateJiraDraft(description, reporter);
      const title = draft.summary || description.substring(0, 100);
      const jiraPriority = priority || 'Normal';

      const newJiraId = createJiraTicket(title, draft.description, jiraPriority);

      sheet.getRange(rowNum, COL.JIRA_TRACKER).setValue(newJiraId);
      embeddings.push({ index, embedding: currentEmbedding });
      results.filed++;
    } catch (e) {
      sheet.getRange(rowNum, COL.JIRA_TRACKER).setValue('❌ ERROR: ' + e.message);
      results.errors++;
    }
  });

  SpreadsheetApp.getUi().alert(
    'Triage Complete',
    `Filed: ${results.filed} | Duplicates: ${results.duplicates} | Incomplete: ${results.incomplete} | Errors: ${results.errors}`,
    SpreadsheetApp.getUi().ButtonSet.OK
  );
}
