/**
 * Resolves sheet columns by header name so layouts can change between test days.
 */

function normalizeHeader_(value) {
  return String(value || '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();
}

function columnToLetter_(columnNumber) {
  let n = columnNumber;
  let letters = '';
  while (n > 0) {
    const remainder = (n - 1) % 26;
    letters = String.fromCharCode(65 + remainder) + letters;
    n = Math.floor((n - 1) / 26);
  }
  return letters;
}

function findColumnForAliases_(headers, aliases) {
  let bestCol = null;
  let bestScore = -1;
  for (let c = 0; c < headers.length; c++) {
    const header = headers[c];
    if (!header) continue;
    for (let a = 0; a < aliases.length; a++) {
      const alias = aliases[a];
      if (header === alias || header.indexOf(alias) !== -1) {
        // Longer alias match wins (more specific)
        const score = alias.length;
        if (score > bestScore) {
          bestScore = score;
          bestCol = c + 1; // 1-based
        }
      }
    }
  }
  return bestCol;
}

/**
 * Finds header row + 1-based column map from HEADER_ALIASES.
 * Throws if required columns are missing.
 */
function resolveSheetLayout(sheet) {
  const lastCol = Math.max(sheet.getLastColumn(), 1);
  const probeRows = Math.min(HEADER_PROBE_ROWS, Math.max(sheet.getLastRow(), 1));
  const grid = sheet.getRange(1, 1, probeRows, lastCol).getValues();

  let best = null;
  for (let r = 0; r < grid.length; r++) {
    const headers = grid[r].map(normalizeHeader_);
    const cols = {};
    Object.keys(HEADER_ALIASES).forEach(function(key) {
      const col = findColumnForAliases_(headers, HEADER_ALIASES[key]);
      if (col) cols[key] = col;
    });

    const missing = REQUIRED_COLUMNS.filter(function(key) {
      return !cols[key];
    });
    if (missing.length) continue;

    const score = Object.keys(cols).length;
    if (!best || score > best.score) {
      best = {
        headerRow: r + 1,
        dataStartRow: r + 2,
        lastCol: lastCol,
        col: cols,
        score: score
      };
    }
  }

  if (!best) {
    throw new Error(
      'Could not find required headers: ' +
        REQUIRED_COLUMNS.join(', ') +
        '. Expected columns like "Issue Description", "Priority", and "Jira Tracker".'
    );
  }

  best.letter = {};
  Object.keys(best.col).forEach(function(key) {
    best.letter[key] = columnToLetter_(best.col[key]);
  });

  return best;
}

function getLayoutField_(rowValues, layout, key) {
  const col = layout.col[key];
  if (!col) return '';
  const value = rowValues[col - 1];
  return value === null || value === undefined ? '' : value;
}

/**
 * Builds the full bug-report text used for Gemini + Jira from mapped columns.
 */
function buildBugReportText(rowValues, layout) {
  const parts = [];
  const description = String(getLayoutField_(rowValues, layout, 'DESCRIPTION') || '').trim();
  const actual = String(getLayoutField_(rowValues, layout, 'ACTUAL') || '').trim();
  const expected = String(getLayoutField_(rowValues, layout, 'EXPECTED') || '').trim();
  const evidence = String(getLayoutField_(rowValues, layout, 'EVIDENCE') || '').trim();

  if (description) parts.push(description);
  if (actual) parts.push('Actual Behavior:\n' + actual);
  if (expected) parts.push('Expected Behavior:\n' + expected);
  if (evidence) parts.push('Reproduction / Screenshots / Video:\n' + evidence);

  return parts.join('\n\n');
}

function layoutSummary_(layout) {
  return Object.keys(layout.col)
    .map(function(key) {
      return key + '=' + layout.letter[key];
    })
    .join(', ');
}
