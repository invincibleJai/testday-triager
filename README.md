# AI Triage + Jira (Google Apps Script)

Google Sheets-based triage workflow that uses Gemini to:
- detect likely duplicate bug reports,
- assess report quality/actionability,
- generate a Jira-ready draft,
- and file selected rows to Jira.

## What This Script Does

For each feedback row, the script can:
- Generate an embedding for the description.
- Compare with existing rows to find semantic duplicates.
- Run an LLM duplicate check for edge cases.
- Mark row status (`READY`, `INCOMPLETE`, `🚫 DUPLICATE`, `FILED`, `❌ ERROR`).
- Generate Jira draft text and priority.
- File selected `READY` rows to Jira.

## Sheet Column Mapping

Expected columns in the active sheet:
- `A`: Description
- `B`: Reporter
- `C`: Jira Tracker (ticket ID)
- `D`: Vector (embedding JSON)
- `E`: Status
- `F`: Reasoning
- `G`: Jira Draft
- `H`: Priority

## Project Structure (Modular)

- `config.js` - global config/constants and shared `apiKey`
- `auth.js` - allowed-user checks and Gemini/Jira credential prompts
- `menu.js` - `onOpen()` menu setup
- `gemini.js` - embedding + chat API helpers and AI analysis functions
- `triage.js` - main triage pipeline (`runTriage`)
- `sheet-utils.js` - utility functions (`clearAIColumns`, `cosineSimilarity`)
- `jira.js` - selected-row Jira filing flow
- `appsscript.json` - Apps Script manifest
- `.clasp.json` - local clasp configuration

## Menu Actions

When an allowed user opens the sheet, menu `🚀 AI Triage` appears with:
- `Process New Feedback` -> runs `runTriage()`
- `File Selected Row to Jira` -> runs `fileSelectedToJira()`
- `Clear AI Columns (E- H)` -> runs `clearAIColumns()`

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
Entrypoint functions also enforce this at runtime, so direct/manual execution by non-allowed users is blocked.

### 2) Jira project settings (Script Properties)

Optional script properties (with defaults):
- `JIRA_DOMAIN` (default: `*.atlassian.net`)
- `JIRA_PROJECT_KEY` (default: `XXXX`)
- `JIRA_AFFECTS_VERSION` (default: `x.y.z`)

### 3) Per-user secrets (User Properties)

Each editor is prompted and stores their own credentials:
- `GEMINI_API_KEY`
- `JIRA_API_TOKEN`

These are stored in Apps Script `UserProperties` for that user.

## Notes for Apps Script Compatibility

- Splitting into multiple `.js` files is supported.
- Functions remain globally available across files (no import/export needed).
- Keep function names unchanged for menu callbacks/triggers.

## Common Commands

- Push local changes: `clasp push`
- Force push local state: `clasp push -f`
- Pull remote changes: `clasp pull`
- Open script in browser: `clasp open`
- Create a version: `clasp version "message"`

## Known Behavior

- Triage skips rows that already have Jira ID in column `C` or status `READY`/`FILED`.
- Duplicate threshold is currently `0.95`.
- Jira payload currently sends project, summary, description, issue type, and versions.

## Troubleshooting

- `Menu does not appear`
  - Confirm your email is in `ALLOWED_USERS` Script Property.
  - Reload the spreadsheet after updating properties.
  - In some contexts `Session.getActiveUser().getEmail()` may be blank; use a Workspace account/session.

- `Invalid API Key` prompt keeps showing
  - Verify the Gemini key is active and from the correct Google account/project.
  - Re-run menu action and paste key again when prompted.

- `Unauthorized access attempt` in logs
  - Your email was not matched from `ALLOWED_USERS`.
  - Check formatting (JSON array or CSV) and remove stray quotes/spaces.

- `Only rows marked 'READY' can be filed to Jira`
  - Run `Process New Feedback` first so column `E` is evaluated.
  - Ensure the row has a usable description in column `A`.

- `Jira API Error` / 4xx responses
  - Confirm Jira token is valid and not expired.
  - Verify `JIRA_DOMAIN` and `JIRA_PROJECT_KEY` Script Properties and user permissions.
  - Check Jira field requirements (project configuration can require extra fields).

- `clasp push` conflicts
  - Pull latest remote first: `clasp pull`
  - If you intentionally want local to overwrite remote: `clasp push -f`
