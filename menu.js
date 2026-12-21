function onOpen() {
  try {
    assertAllowedUser(false);
  } catch (e) {
    return;
  }

  SpreadsheetApp.getUi().createMenu('🚀 AI Triage')
    .addItem('Process & File New Feedback', 'runTriage')
    .addItem('File Selected Row to Jira', 'fileSelectedToJira')
    .addToUi();
}
