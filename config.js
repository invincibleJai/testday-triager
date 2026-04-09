/**
 * GOOGLE APPS SCRIPT: AI SMART TRIAGE (March 2026 Edition)
 * A: Description | B: Reporter | C: Jira Tracker | D: Vector | E: Status | F: Reasoning | G: Jira Draft
 */

// --- CONFIGURATION ---
const EMBEDDING_MODEL = 'gemini-embedding-2-preview'; // Latest 2026 Multimodal Model
const CHAT_MODEL = 'gemini-3-flash-preview'; // Gemini 3 Flash (Fast & Agentic)
const BASE_URL = 'https://generativelanguage.googleapis.com/v1beta';
const ALLOWED_USERS_PROPERTY = 'ALLOWED_USERS';
const JIRA_DOMAIN_PROPERTY = 'JIRA_DOMAIN';
const JIRA_PROJECT_KEY_PROPERTY = 'JIRA_PROJECT_KEY';
const JIRA_AFFECTS_VERSION_PROPERTY = 'JIRA_AFFECTS_VERSION';

let apiKey;
