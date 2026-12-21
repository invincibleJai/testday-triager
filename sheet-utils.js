/**
 * Clears triage markers in the Jira Tracker column (keeps real ticket URLs/keys).
 */
function clearTriageResults() {
  assertAllowedUser();
  const sheet = SpreadsheetApp.getActiveSpreadsheet().getActiveSheet();
  const layout = resolveSheetLayout(sheet);
  const lastRow = sheet.getLastRow();
  if (lastRow < layout.dataStartRow) return;

  const trackerCol = layout.col.JIRA_TRACKER;
  for (let row = layout.dataStartRow; row <= lastRow; row++) {
    const cell = sheet.getRange(row, trackerCol);
    const value = String(cell.getValue());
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

/** Canonical key so drive_link / drivesdk / open?id= variants of the same file count once. */
function urlDedupeKey_(url) {
  const cleaned = String(url || '').trim();
  const driveId =
    cleaned.match(/\/file\/d\/([^/]+)/) ||
    cleaned.match(/[?&]id=([^&]+)/) ||
    cleaned.match(/\/folders\/([^/?#]+)/) ||
    cleaned.match(/\/document\/d\/([^/]+)/) ||
    cleaned.match(/\/spreadsheets\/d\/([^/]+)/) ||
    cleaned.match(/\/presentation\/d\/([^/]+)/);
  if (driveId) return 'drive:' + driveId[1];
  // Strip query/hash for generic URL equality
  return cleaned.replace(/[?#].*$/, '').toLowerCase();
}

function normalizeUrlForOutput_(url) {
  let cleaned = String(url || '').trim().replace(/[),.;]+$/, '');
  if (cleaned.indexOf('//') === 0) cleaned = 'https:' + cleaned;
  const driveId = cleaned.match(/\/file\/d\/([^/]+)/);
  if (driveId) {
    return 'https://drive.google.com/file/d/' + driveId[1] + '/view';
  }
  return cleaned;
}

function createUrlCollector() {
  const urls = [];
  const seen = {};
  return {
    add: function(url) {
      if (!url) return;
      let cleaned = String(url).trim().replace(/[),.;]+$/, '');
      if (!cleaned) return;
      if (cleaned.indexOf('//') === 0) cleaned = 'https:' + cleaned;
      if (!/^https?:\/\//i.test(cleaned)) return;
      const key = urlDedupeKey_(cleaned);
      if (seen[key]) return;
      seen[key] = true;
      urls.push(normalizeUrlForOutput_(cleaned));
    },
    list: function() {
      return urls.slice();
    }
  };
}

function normalizeFileName_(name) {
  return String(name || '')
    .replace(/[\u00A0\u202F\u2007\u2060\uFEFF]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function extractMediaFileNames_(text) {
  const matches = String(text || '').match(/[^\n/\\]+\.(?:mov|mp4|m4v|webm|png|jpe?g|gif|pdf|mkv|wav|mp3)/gi) || [];
  const seen = {};
  const names = [];
  matches.forEach(function(name) {
    const normalized = normalizeFileName_(name);
    if (!normalized || seen[normalized]) return;
    seen[normalized] = true;
    names.push(normalized);
  });
  return names;
}

function getCellUrls(cell) {
  const collector = createUrlCollector();
  const richText = cell.getRichTextValue();
  if (richText) {
    const runs = richText.getRuns();
    for (let i = 0; i < runs.length; i++) {
      collector.add(runs[i].getLinkUrl());
    }
    collector.add(richText.getLinkUrl());
  }

  const formula = cell.getFormula();
  if (formula && /HYPERLINK/i.test(formula)) {
    const re = /HYPERLINK\s*\(\s*"([^"]+)"/gi;
    let match;
    while ((match = re.exec(formula)) !== null) {
      collector.add(match[1]);
    }
  }

  const text = String(cell.getValue() || '');
  const plainMatches = text.match(/https?:\/\/[^\s<>"']+/g);
  if (plainMatches) plainMatches.forEach(collector.add);
  return collector.list();
}

function getCellUrlsFromSheetsApi(sheet, rowNum, colNum) {
  const collector = createUrlCollector();
  if (typeof Sheets === 'undefined' || !Sheets.Spreadsheets) {
    return { urls: collector.list(), error: 'Sheets advanced service not enabled', chipRuns: 0 };
  }

  try {
    const ss = SpreadsheetApp.getActiveSpreadsheet();
    const sheetName = sheet.getName().replace(/'/g, "''");
    const a1 = sheet.getRange(rowNum, colNum).getA1Notation();
    const range = "'" + sheetName + "'!" + a1;
    const json = Sheets.Spreadsheets.get(ss.getId(), {
      ranges: [range],
      fields: 'sheets(data(rowData(values(formattedValue,hyperlink,textFormatRuns,chipRuns))))'
    });

    const cell =
      json.sheets &&
      json.sheets[0] &&
      json.sheets[0].data &&
      json.sheets[0].data[0] &&
      json.sheets[0].data[0].rowData &&
      json.sheets[0].data[0].rowData[0] &&
      json.sheets[0].data[0].rowData[0].values &&
      json.sheets[0].data[0].rowData[0].values[0];

    if (!cell) return { urls: collector.list(), error: null, chipRuns: 0 };

    collector.add(cell.hyperlink);

    if (cell.textFormatRuns) {
      cell.textFormatRuns.forEach(function(run) {
        if (run.format && run.format.link && run.format.link.uri) {
          collector.add(run.format.link.uri);
        }
      });
    }

    let chipCount = 0;
    if (cell.chipRuns) {
      cell.chipRuns.forEach(function(run) {
        if (!run.chip) return;
        chipCount++;
        if (run.chip.richLinkProperties && run.chip.richLinkProperties.uri) {
          collector.add(run.chip.richLinkProperties.uri);
        }
      });
    }

    return { urls: collector.list(), error: null, chipRuns: chipCount };
  } catch (e) {
    return { urls: collector.list(), error: e.message, chipRuns: 0 };
  }
}

function getDriveUrlsByFileName(text) {
  const collector = createUrlCollector();
  const names = extractMediaFileNames_(text);
  const errors = [];

  names.forEach(function(name) {
    try {
      const files = DriveApp.getFilesByName(name);
      let count = 0;
      while (files.hasNext() && count < 5) {
        collector.add(files.next().getUrl());
        count++;
      }

      if (typeof Drive !== 'undefined' && Drive.Files && collector.list().length === 0) {
        const escaped = name.replace(/\\/g, '\\\\').replace(/'/g, "\\'");
        const queries = [
          "name = '" + escaped + "' and trashed = false",
          "name contains '" + escaped.replace(/\.[^.]+$/, '') + "' and trashed = false"
        ];
        queries.forEach(function(q) {
          if (collector.list().length > 0) return;
          const res = Drive.Files.list({
            q: q,
            pageSize: 5,
            supportsAllDrives: true,
            includeItemsFromAllDrives: true,
            corpora: 'allDrives',
            fields: 'files(id,name,webViewLink)'
          });
          (res.files || []).forEach(function(file) {
            collector.add(file.webViewLink || ('https://drive.google.com/file/d/' + file.id + '/view'));
          });
        });
      }
    } catch (e) {
      errors.push(name + ': ' + e.message);
    }
  });

  return { urls: collector.list(), names: names, errors: errors };
}

let smartChipUrlCache_ = null;

function getEvidenceColumnNums_(layout) {
  const cols = [];
  if (layout.col.EVIDENCE) cols.push(layout.col.EVIDENCE);
  if (layout.col.DESCRIPTION) cols.push(layout.col.DESCRIPTION);
  return cols;
}

function getEvidenceColumnLetters_(layout) {
  return getEvidenceColumnNums_(layout).map(columnToLetter_);
}

/**
 * Export sheet to XLSX and parse hyperlinks for evidence/description columns.
 */
function loadSmartChipUrlCache(sheet, layout) {
  layout = layout || resolveSheetLayout(sheet);
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const sheetName = sheet.getName();
  const lastRow = sheet.getLastRow();
  const evidenceCols = getEvidenceColumnNums_(layout);
  const evidenceLetters = getEvidenceColumnLetters_(layout);

  if (
    smartChipUrlCache_ &&
    smartChipUrlCache_.spreadsheetId === ss.getId() &&
    smartChipUrlCache_.sheetName === sheetName &&
    smartChipUrlCache_.lastRow === lastRow &&
    smartChipUrlCache_.letters === evidenceLetters.join(',')
  ) {
    return smartChipUrlCache_;
  }

  const byRow = {};
  let error = null;

  try {
    const exportBlob = exportSpreadsheetAsXlsx_(ss.getId());
    const parts = Utilities.unzip(exportBlob);
    const fileMap = {};
    parts.forEach(function(part) {
      fileMap[part.getName()] = part.getDataAsString();
    });

    const sheetPath = findWorksheetPathForName_(fileMap, sheetName);
    if (!sheetPath) {
      throw new Error('Could not find worksheet "' + sheetName + '" inside XLSX export');
    }

    const relsPath = sheetPath.replace('xl/worksheets/', 'xl/worksheets/_rels/') + '.rels';
    const relTargets = parseRelationshipTargets_(fileMap[relsPath] || '');
    const hyperlinks = parseWorksheetHyperlinks_(fileMap[sheetPath] || '', relTargets, evidenceLetters);

    Object.keys(hyperlinks).forEach(function(rowKey) {
      const rowNum = Number(rowKey);
      if (rowNum >= layout.dataStartRow) byRow[rowNum] = hyperlinks[rowKey];
    });

    if (Object.keys(byRow).length === 0 && typeof Drive !== 'undefined' && Drive.Files && evidenceCols.length) {
      const created = Drive.Files.create(
        {
          name: 'temp-testday-chip-extract-' + Date.now(),
          mimeType: MimeType.GOOGLE_SHEETS
        },
        exportBlob.setName('temp-chip-extract.xlsx')
          .setContentType('application/vnd.openxmlformats-officedocument.spreadsheetml.sheet')
      );
      try {
        const tempSS = SpreadsheetApp.openById(created.id);
        const tempSheet = tempSS.getSheetByName(sheetName) || tempSS.getSheets()[0];
        const numRows = lastRow - layout.dataStartRow + 1;
        if (numRows > 0) {
          evidenceCols.forEach(function(colNum) {
            const richValues = tempSheet.getRange(layout.dataStartRow, colNum, numRows, 1).getRichTextValues();
            for (let i = 0; i < richValues.length; i++) {
              const rowNum = layout.dataStartRow + i;
              const collector = createUrlCollector();
              (byRow[rowNum] || []).forEach(collector.add);
              const rich = richValues[i][0];
              if (rich) {
                rich.getRuns().forEach(function(run) { collector.add(run.getLinkUrl()); });
                collector.add(rich.getLinkUrl());
              }
              const urls = collector.list();
              if (urls.length) byRow[rowNum] = urls;
            }
          });
        }
      } finally {
        try { DriveApp.getFileById(created.id).setTrashed(true); } catch (e) {}
      }
    }
  } catch (e) {
    error = e.message;
    console.log('XLSX smart-chip extraction failed: ' + e.message);
  }

  smartChipUrlCache_ = {
    spreadsheetId: ss.getId(),
    sheetName: sheetName,
    lastRow: lastRow,
    letters: evidenceLetters.join(','),
    byRow: byRow,
    error: error,
    resolvedRows: Object.keys(byRow).length
  };
  return smartChipUrlCache_;
}

function exportSpreadsheetAsXlsx_(spreadsheetId) {
  const exportUrl = 'https://docs.google.com/spreadsheets/export?exportFormat=xlsx&id=' + spreadsheetId;
  const exportResponse = UrlFetchApp.fetch(exportUrl, {
    headers: { Authorization: 'Bearer ' + ScriptApp.getOAuthToken() },
    muteHttpExceptions: true,
    followRedirects: true
  });
  if (exportResponse.getResponseCode() !== 200) {
    throw new Error('XLSX export HTTP ' + exportResponse.getResponseCode());
  }

  const blob = exportResponse.getBlob().setName('book.xlsx');
  const bytes = blob.getBytes();
  if (!bytes || bytes.length < 2 || bytes[0] !== 0x50 || bytes[1] !== 0x4b) {
    throw new Error(
      'Export did not return XLSX/zip (contentType=' +
        blob.getContentType() +
        ', start=' +
        blob.getDataAsString().substring(0, 80).replace(/\s+/g, ' ') +
        ')'
    );
  }

  return blob.setContentType(MimeType.ZIP);
}

function findWorksheetPathForName_(fileMap, sheetName) {
  const workbookXml = fileMap['xl/workbook.xml'];
  const workbookRels = fileMap['xl/_rels/workbook.xml.rels'];
  if (!workbookXml || !workbookRels) return null;

  const relTargets = parseRelationshipTargets_(workbookRels);
  const sheetTagRe = /<sheet\b[^>]*>/g;
  let match;
  while ((match = sheetTagRe.exec(workbookXml)) !== null) {
    const tag = match[0];
    const nameMatch = tag.match(/\bname="([^"]+)"/);
    const ridMatch = tag.match(/\br:id="([^"]+)"/);
    if (!nameMatch || !ridMatch) continue;
    if (nameMatch[1] !== sheetName) continue;
    let target = relTargets[ridMatch[1]];
    if (!target) return null;
    if (target.indexOf('/') === 0) target = target.substring(1);
    if (target.indexOf('xl/') !== 0) target = 'xl/' + target.replace(/^\//, '');
    return target;
  }

  const keys = Object.keys(fileMap).filter(function(k) {
    return /^xl\/worksheets\/sheet\d+\.xml$/.test(k);
  }).sort();
  return keys[0] || null;
}

function parseRelationshipTargets_(relsXml) {
  const map = {};
  const re = /<Relationship\b[^>]*>/g;
  let match;
  while ((match = re.exec(relsXml)) !== null) {
    const tag = match[0];
    const idMatch = tag.match(/\bId="([^"]+)"/);
    const targetMatch = tag.match(/\bTarget="([^"]+)"/);
    if (idMatch && targetMatch) map[idMatch[1]] = targetMatch[1];
  }
  return map;
}

function parseWorksheetHyperlinks_(sheetXml, relTargets, allowedLetters) {
  const allowed = {};
  (allowedLetters || []).forEach(function(letter) {
    allowed[String(letter).toUpperCase()] = true;
  });

  const byRow = {};
  const re = /<hyperlink\b[^>]*>/g;
  let match;
  while ((match = re.exec(sheetXml)) !== null) {
    const tag = match[0];
    const refMatch = tag.match(/\bref="([A-Z]+)(\d+)(?::[A-Z]+\d+)?"/i);
    if (!refMatch) continue;
    const colLetters = refMatch[1].toUpperCase();
    const rowNum = Number(refMatch[2]);
    if (allowedLetters && allowedLetters.length && !allowed[colLetters]) continue;

    const collector = createUrlCollector();
    const ridMatch = tag.match(/\br:id="([^"]+)"/);
    if (ridMatch && relTargets[ridMatch[1]]) {
      collector.add(relTargets[ridMatch[1]]);
    }

    const urls = collector.list();
    if (!urls.length) continue;
    if (!byRow[rowNum]) byRow[rowNum] = [];
    urls.forEach(function(u) {
      if (byRow[rowNum].indexOf(u) === -1) byRow[rowNum].push(u);
    });
  }
  return byRow;
}

/**
 * Resolves screenshot/video URLs from the Evidence column (and Description),
 * and returns a full bug report text with those links appended.
 */
function resolveDescriptionLinks(sheet, rowNum, layout) {
  layout = layout || resolveSheetLayout(sheet);
  const lastCol = layout.lastCol;
  const rowValues = sheet.getRange(rowNum, 1, 1, lastCol).getValues()[0];
  const reportText = buildBugReportText(rowValues, layout);
  const collector = createUrlCollector();
  const diagnostics = [];

  const evidenceCols = getEvidenceColumnNums_(layout);
  evidenceCols.forEach(function(colNum) {
    const cell = sheet.getRange(rowNum, colNum);
    const richUrls = getCellUrls(cell);
    richUrls.forEach(collector.add);
    diagnostics.push('col' + columnToLetter_(colNum) + ' rich/plain: ' + richUrls.length);

    const apiResult = getCellUrlsFromSheetsApi(sheet, rowNum, colNum);
    apiResult.urls.forEach(collector.add);
    diagnostics.push(
      'col' + columnToLetter_(colNum) + ' sheetsApi: ' + apiResult.urls.length +
        (apiResult.chipRuns ? ' (chips=' + apiResult.chipRuns + ')' : '') +
        (apiResult.error ? ' ERR ' + apiResult.error : '')
    );

    const driveResult = getDriveUrlsByFileName(String(cell.getValue() || ''));
    driveResult.urls.forEach(collector.add);
    diagnostics.push(
      'col' + columnToLetter_(colNum) + ' driveName: ' + driveResult.urls.length +
        ' names=' + JSON.stringify(driveResult.names) +
        (driveResult.errors.length ? ' ERR ' + driveResult.errors.join('; ') : '')
    );
  });

  const chipCache = loadSmartChipUrlCache(sheet, layout);
  (chipCache.byRow[rowNum] || []).forEach(collector.add);
  diagnostics.push(
    'xlsx: rowUrls=' + ((chipCache.byRow[rowNum] || []).length) +
      ' resolvedRows=' + chipCache.resolvedRows +
      (chipCache.error ? ' ERR ' + chipCache.error : '')
  );

  const urls = collector.list();
  let description = reportText;
  if (urls.length) {
    const existingKeys = {};
    const existingMatches = String(description).match(/https?:\/\/[^\s<>"']+/g) || [];
    existingMatches.forEach(function(u) {
      existingKeys[urlDedupeKey_(u)] = true;
    });
    const missing = urls.filter(function(url) {
      return !existingKeys[urlDedupeKey_(url)];
    });
    if (missing.length) {
      description = description + '\n\nLinks/Screenshots:\n' + missing.join('\n');
    }
  }

  return {
    text: reportText,
    description: description,
    urls: urls,
    diagnostics: diagnostics.join('\n'),
    layout: layout
  };
}

function getDescriptionWithLinks(sheet, rowNum, layout) {
  return resolveDescriptionLinks(sheet, rowNum, layout).description;
}

/**
 * Bulk: append resolved Drive URLs as plain text into the Evidence column.
 */
function resolveAllChipLinksIntoSheet() {
  assertAllowedUser();
  const sheet = SpreadsheetApp.getActiveSpreadsheet().getActiveSheet();
  const layout = resolveSheetLayout(sheet);
  const lastRow = sheet.getLastRow();
  if (lastRow < layout.dataStartRow) return;

  if (!layout.col.EVIDENCE) {
    SpreadsheetApp.getUi().alert(
      'No Evidence/Screenshots column found.\nLooked for headers matching: ' +
        HEADER_ALIASES.EVIDENCE.join(', ')
    );
    return;
  }

  const confirm = SpreadsheetApp.getUi().alert(
    'Resolve Chip Links',
    'Scan the screenshots/video column (' + layout.letter.EVIDENCE +
      ') for smart-chip / Drive links and append real URLs as plain text.\n' +
      'Detected columns: ' + layoutSummary_(layout),
    SpreadsheetApp.getUi().ButtonSet.YES_NO
  );
  if (confirm !== SpreadsheetApp.getUi().Button.YES) return;

  loadSmartChipUrlCache(sheet, layout);

  let updated = 0;
  let skipped = 0;
  let missing = 0;
  const sampleDiagnostics = [];
  const evidenceCol = layout.col.EVIDENCE;

  for (let row = layout.dataStartRow; row <= lastRow; row++) {
    const cell = sheet.getRange(row, evidenceCol);
    const text = String(cell.getValue() || '');
    const resolved = resolveDescriptionLinks(sheet, row, layout);

    if (!resolved.urls.length) {
      missing++;
      if (sampleDiagnostics.length < 3) {
        sampleDiagnostics.push('Row ' + row + ':\n' + resolved.diagnostics);
      }
      continue;
    }

    const existingKeys = {};
    const existingMatches = text.match(/https?:\/\/[^\s<>"']+/g) || [];
    existingMatches.forEach(function(u) {
      existingKeys[urlDedupeKey_(u)] = true;
    });
    const missingUrls = resolved.urls.filter(function(url) {
      return !existingKeys[urlDedupeKey_(url)];
    });
    if (!missingUrls.length) {
      skipped++;
      continue;
    }

    cell.setValue((text ? text + '\n\n' : '') + 'Links:\n' + missingUrls.join('\n'));
    updated++;
  }

  SpreadsheetApp.getUi().alert(
    'Resolve Links Complete',
    'Updated rows: ' + updated + '\nAlready had links / empty: ' + skipped + '\nNo URL found: ' + missing +
      (sampleDiagnostics.length ? '\n\nSample diagnostics:\n' + sampleDiagnostics.join('\n\n') : ''),
    SpreadsheetApp.getUi().ButtonSet.OK
  );
}
