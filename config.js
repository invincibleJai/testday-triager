/**
 * GOOGLE APPS SCRIPT: AI SMART TRIAGE
 * A: Issue Description | B: Reporter | C: Priority | D: Component (optional) | E: Team (optional) | F: Jira Tracker
 */

// --- CONFIGURATION ---
const EMBEDDING_MODEL = 'gemini-embedding-2-preview';
const CHAT_MODEL = 'gemini-3-flash-preview';
const BASE_URL = 'https://generativelanguage.googleapis.com/v1beta';
const ALLOWED_USERS_PROPERTY = 'ALLOWED_USERS';
const JIRA_DOMAIN_PROPERTY = 'JIRA_DOMAIN';
const JIRA_PROJECT_KEY_PROPERTY = 'JIRA_PROJECT_KEY';
const JIRA_AFFECTS_VERSION_PROPERTY = 'JIRA_AFFECTS_VERSION';

// Column indices (1-based)
const COL = {
  DESCRIPTION: 1, // A
  REPORTER: 2,    // B
  PRIORITY: 3,    // C
  COMPONENT: 4,   // D
  TEAM: 5,        // E
  JIRA_TRACKER: 6 // F
};
const TOTAL_COLUMNS = 6;
const DATA_START_ROW = 4; // Row 1-3 are headers

const DUPLICATE_THRESHOLD = 0.95;

let apiKey;
