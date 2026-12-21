# AI Triage + Jira (Google Apps Script)

Google Sheets-based triage workflow that uses Gemini to:
- detect likely duplicate bug reports,
- assess report quality/actionability,
- generate a Jira-ready draft,
- and file selected rows to Jira.

## What This Script Does

For each feedback row without a Jira tracker, the script:
1. Generates an embedding for the description (in-memory, not stored).
2. Compares with other rows to find semantic duplicates.
3. Runs an LLM duplicate check for edge cases.
4. Assesses whether the report is actionable (READY vs INCOMPLETE).
5. Generates a Jira draft and files the ticket directly.
6. Writes the Jira ticket ID back to column F.

Rows that are duplicates or incomplete get a marker in column F instead of a ticket ID.

## Sheet Column Mapping

Expected columns in the active sheet (data starts at row 4):
- `A`: Issue Description
- `B`: Reporter
- `C`: Priority
- `D`: Component/Feature Impacted (optional, not used by script)
- `E`: Team (optional, not used by script)
- `F`: Jira Tracker (ticket ID / triage status)

## Project Structure

- `config.js` - global config, constants, column mapping, and shared `apiKey`
- `auth.js` - allowed-user checks and Gemini/Jira credential prompts
- `menu.js` - `onOpen()` menu setup
- `gemini.js` - embedding, chat API helpers, quality assessment, and draft generation
- `triage.js` - main triage pipeline (`runTriage`)
- `sheet-utils.js` - utility functions (`clearTriageResults`, `cosineSimilarity`)
- `jira.js` - Jira filing flow (`fileSelectedToJira`, `createJiraTicket`)
- `appsscript.json` - Apps Script manifest

## Menu Actions

When an allowed user opens the sheet, menu `🚀 AI Triage` appears with:
- `Process & File New Feedback` -> runs `runTriage()`
- `File Selected Row to Jira` -> runs `fileSelectedToJira()`
- `Clear Triage Markers` -> runs `clearTriageResults()`

## Prerequisites

- Google account with access to the target Apps Script project.
- [clasp](https://github.com/google/clasp) installed.
- Gemini API key (from Google AI Studio).
- Jira API token (from Atlassian account settings).

## Setup

1. Install dependencies/tools:
   - `npm i -g @google/clasp`
2. Authenticate clasp:
   - `clasp login`
3. Confirm project linkage:
   - `clasp status`
4. Push code:
   - `clasp push`

## Runtime Configuration

### 1) Allowed users (Script Property)

Set script property key:
- `ALLOWED_USERS`

Supported values:
- JSON array string, e.g. `["user1@example.com","user2@example.com"]`
- CSV string, e.g. `user1@example.com,user2@example.com`

Only users in this list get the custom menu.
Entrypoint functions also enforce this at runtime.

### 2) Jira project settings (Script Properties)

Required script properties:
- `JIRA_DOMAIN` (e.g. `redhat.atlassian.net`)
- `JIRA_PROJECT_KEY` (e.g. `RHDHBUGS`)
- `JIRA_AFFECTS_VERSION` (e.g. `2.1.0`)

Optional script property:
- `JIRA_LABEL` (e.g. `rhdh-testday`, `milestone1-testday`) — label added to created tickets. If not set, defaults to `rhdh-testday` (`DEFAULT_JIRA_LABEL` in `config.js`). No code change per milestone.

### 3) Per-user secrets (User Properties)

Each editor is prompted and stores their own credentials:
- `GEMINI_API_KEY`
- `JIRA_API_TOKEN`

These are stored in Apps Script `UserProperties` for that user.

## Common Commands

- Push local changes: `clasp push`
- Force push local state: `clasp push -f`
- Pull remote changes: `clasp pull`
- Open script in browser: `clasp open`

## Column F Status Markers

| Marker | Meaning |
|--------|---------|
| `RHDBUGS-1234` | Jira ticket filed successfully |
| `🚫 DUPLICATE of row N` | Duplicate of another row |
| `⚠️ INCOMPLETE: ...` | Report too vague to file |
| `❌ ERROR: ...` | Something went wrong |
| `⏳ Analyzing...` / `⏳ Filing...` | Currently processing |

## Troubleshooting

- `Menu does not appear`
  - Confirm your email is in `ALLOWED_USERS` Script Property.
  - Reload the spreadsheet after updating properties.

- `Invalid API Key` prompt keeps showing
  - Verify the Gemini key is active and from the correct Google account/project.

- `Jira API Error` / 4xx responses
  - Confirm Jira token is valid and not expired.
  - Verify `JIRA_DOMAIN` and `JIRA_PROJECT_KEY` Script Properties.
