/**
 * Clears AI-generated columns (E through H)
 * Mapping: 5=E, 6=F, 7=G, 8=H
 */
function clearAIColumns() {
  assertAllowedUser();
  const sheet = SpreadsheetApp.getActiveSpreadsheet().getActiveSheet();
  const lastRow = sheet.getLastRow();

  if (lastRow > 1) {
    // getRange(row, column, numRows, numColumns)
    // Starts at Column 5 (E) and clears 4 columns (E, F, G, H)
    const rangeToClear = sheet.getRange(2, 4, lastRow - 1, 5);

    rangeToClear.clearContent();
    rangeToClear.setBackground(null);
    rangeToClear.setFontWeight('normal');
    rangeToClear.setFontColor(null);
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
