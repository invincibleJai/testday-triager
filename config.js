/**
 * GOOGLE APPS SCRIPT: AI SMART TRIAGE
 * Columns are resolved by header name (not fixed letters) so sheet layouts can change.
 */

// --- CONFIGURATION ---
const EMBEDDING_MODEL = 'gemini-embedding-2-preview';
const CHAT_MODEL = 'gemini-3-flash-preview';
const BASE_URL = 'https://generativelanguage.googleapis.com/v1beta';
const ALLOWED_USERS_PROPERTY = 'ALLOWED_USERS';
const JIRA_DOMAIN_PROPERTY = 'JIRA_DOMAIN';
const JIRA_PROJECT_KEY_PROPERTY = 'JIRA_PROJECT_KEY';
const JIRA_AFFECTS_VERSION_PROPERTY = 'JIRA_AFFECTS_VERSION';

/** Header aliases (case-insensitive substring / equality match). */
const HEADER_ALIASES = {
  DESCRIPTION: ['issue description', 'description'],
  REPORTER: ['reporter', 'reported by', 'submitted by'],
  PRIORITY: ['priority'],
  ACTUAL: ['actual behavior', 'actual behaviour', 'actual'],
  EXPECTED: ['expected behavior', 'expected behaviour', 'expected'],
  EVIDENCE: [
    'reproduction steps',
    'screenshots/video',
    'screenshots/videos',
    'upload the images',
    'reproduction'
  ],
  JIRA_TRACKER: ['jira tracker', 'jira link', 'tracker'],
  TEAM: ['team'],
  COMPONENT: ['component', 'feature impacted']
};

/** Required columns — triage fails fast if these headers are missing. */
const REQUIRED_COLUMNS = ['DESCRIPTION', 'PRIORITY', 'JIRA_TRACKER'];

const HEADER_PROBE_ROWS = 5; // scan first N rows for header labels
const DUPLICATE_THRESHOLD = 0.95;
const JIRA_LABEL_PROPERTY = 'JIRA_LABEL';
const DEFAULT_JIRA_LABEL = 'rhdh-testday';

let apiKey;
