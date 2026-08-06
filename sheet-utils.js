/**
 * Clears Jira Tracker column (F) for non-filed rows
 */
function clearTriageResults() {
  assertAllowedUser();
  const sheet = SpreadsheetApp.getActiveSpreadsheet().getActiveSheet();
  const lastRow = sheet.getLastRow();

  if (lastRow < DATA_START_ROW) return;

  for (let row = DATA_START_ROW; row <= lastRow; row++) {
    const cell = sheet.getRange(row, COL.JIRA_TRACKER);
    const value = String(cell.getValue());
    // Only clear triage markers, not actual Jira IDs or URLs
    if (value.startsWith('🚫') || value.startsWith('⚠️') || value.startsWith('❌') || value.startsWith('⏳')) {
      cell.clearContent();
    }
  }
}

function cosineSimilarity(vecA, vecB) {
  let dotProduct = 0;
  let normA = 0;
  let normB = 0;
  for (let i = 0; i < vecA.length; i++) {
    dotProduct += vecA[i] * vecB[i];
    normA += vecA[i] * vecA[i];
    normB += vecB[i] * vecB[i];
  }
  return dotProduct / (Math.sqrt(normA) * Math.sqrt(normB));
}
