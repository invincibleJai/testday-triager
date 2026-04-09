function runTriage() {
  assertAllowedUser();
  apiKey = getApiKey(); // Fetch the private key
  const sheet = SpreadsheetApp.getActiveSpreadsheet().getActiveSheet();
  const lastRow = sheet.getLastRow();
  if (lastRow < 2) return;

  // CHANGE 1: Range increased from 7 to 8 to include Column H (Priority)
  const range = sheet.getRange(2, 1, lastRow - 1, 8);
  const data = range.getValues();

  // 2026 Tip: Similarity thresholds shifted slightly with Embedding 2.
  // 0.88 is the new "sweet spot" for semantic duplicates.
  const DUPLICATE_THRESHOLD = 0.95;

  data.forEach((row, index) => {
    const rowNum = index + 2;
    const description = row[0];
    if (!description || row[2] || row[4] === 'READY' || row[4] === 'FILED') return;

    try {
      sheet.getRange(rowNum, 5).setValue('⏳ Analyzing...');

      // 1. Get Embedding
      const currentEmbedding = getGeminiEmbedding(description);
      let duplicateInfo = null;

      // 2. Vector Match
      for (let i = 0; i < data.length; i++) {
        if (data[i][3] && i !== index) {
          const otherEmbedding = JSON.parse(data[i][3]);
          const similarity = cosineSimilarity(currentEmbedding, otherEmbedding);
          if (similarity > DUPLICATE_THRESHOLD) {
            duplicateInfo = { row: i + 2, reporter: data[i][1] };
            break;
          }
        }
      }

      // 3. AI Reasoning Check (Double check for "Session" vs "Logout" logic)
      if (!duplicateInfo) {
        const existingIssues = data
          .map((r, idx) => ({ text: r[0], row: idx + 2, status: r[4] }))
          .filter(item => item.text && item.row !== rowNum && (item.status === 'READY' || item.status === '🚫 DUPLICATE'))
          .map(item => `ID-${item.row}: ${item.text}`)
          .slice(0, 30);

        if (existingIssues.length > 0) {
          const aiCheck = askGeminiIfDuplicate(description, existingIssues.join('\n'));
          if (aiCheck.isDuplicate) {
            duplicateInfo = { row: aiCheck.matchedID, reasoning: aiCheck.reason };
          }
        }
      }

      if (duplicateInfo) {
        sheet.getRange(rowNum, 4).setValue(JSON.stringify(currentEmbedding));
        sheet.getRange(rowNum, 5).setValue('🚫 DUPLICATE');
        sheet.getRange(rowNum, 6).setValue(`Matched ${duplicateInfo.row}.`);
      } else {
        const analysis = processJiraDraft(description, row[1]);
        sheet.getRange(rowNum, 4).setValue(JSON.stringify(currentEmbedding));
        sheet.getRange(rowNum, 5).setValue(analysis.status);
        sheet.getRange(rowNum, 6).setValue(analysis.reason);
        if (analysis.status === 'READY') {
          // --- NEW: Highlight Status Cell Green ---
          sheet.getRange(rowNum, 5)
            .setBackground('#d9ead3') // Light Green
            .setFontColor('#274e13') // Dark Green Text
            .setFontWeight('bold');

          sheet.getRange(rowNum, 7).setValue(analysis.draft);

          // CHANGE 3: Write the Priority to Column 8 (Column H)
          const priorityCell = sheet.getRange(rowNum, 8);
          priorityCell.setValue(analysis.priority);

          // Visual polish: Highlight high-priority issues
          if (analysis.priority === 'Blocker' || analysis.priority === 'Critical') {
            priorityCell.setBackground('#f4cccc').setFontWeight('bold');
          } else {
            priorityCell.setBackground(null).setFontWeight('normal');
          }
        }
      }
    } catch (e) {
      sheet.getRange(rowNum, 5).setValue('❌ ERROR');
      sheet.getRange(rowNum, 6).setValue(e.message);
    }
  });
}
