/**
 * / MEDIAFAKTUR · ANALYTICS UTILITIES
 * BigQuery Data Dispatcher · GTM Server Tag Template
 *
 * Sends structured event data from Server GTM to BigQuery with explicit
 * flat mappings, sparse JSON columns, and event-based JSON overrides.
 *
 * Flat values pass through unchanged. JSON columns omit empty keys and
 * fully empty objects. Native JSON value types are preserved.
 *
 * Created and maintained by Florian Pankarter
 * https://mediafaktur.marketing
 * https://github.com/mediafaktur/gtm-bigquery-data-dispatcher
 *
 * Copyright (c) 2026 Florian Pankarter
 * SPDX-License-Identifier: MIT
 */


// ========================
// IMPORTS (Server GTM APIs)
// ========================

const BigQuery = require('BigQuery');
const logToConsole = require('logToConsole');
const JSON = require('JSON');
const getType = require('getType');
const getTimestampMillis = require('getTimestampMillis');
const getAllEventData = require('getAllEventData');


// ========================
// HELPER FUNCTIONS
// ========================

/**
 * Parse a BigQuery table ID of the form:
 *   "project_id.dataset_id.table_name"
 *
 * Returns an object compatible with BigQuery.insert:
 *   { projectId, datasetId, tableId }
 */
function parseTableId(tableId) {
  var id = tableId || '';
  var parts = id.split('.');

  if (parts.length !== 3) {
    logToConsole(
      'BigQuery Data Dispatcher: Invalid table ID. Expected "project.dataset.table", got: ' + id
    );
    return null;
  }

  return {
    projectId: parts[0],
    datasetId: parts[1],
    tableId: parts[2]
  };
}

/**
 * Format a table reference object as "project.dataset.table".
 */
function formatTableRef(tableRef) {
  if (!tableRef) {
    return '';
  }
  return tableRef.projectId + '.' + tableRef.datasetId + '.' + tableRef.tableId;
}

/**
 * Collect payload field names without exposing values.
 * Names are sorted for stable debug output and tests.
 */
function getFieldNames(payload) {
  var names = [];
  if (!payload) {
    return names;
  }
  for (var key in payload) {
    names.push(key);
  }
  return names.sort();
}

/**
 * Shared empty-value check for JSON mappings (top-level only).
 *
 * Empty: undefined, null, '', whitespace-only strings.
 * Not empty: 0, false, '0', 'false', 'null', 'undefined', [], {}.
 */
function isEmptyMappedValue(value) {
  if (value === undefined || value === null) {
    return true;
  }

  if (typeof value === 'string' && value.trim() === '') {
    return true;
  }

  return false;
}

/**
 * Keep only top-level keys whose values are not empty.
 * Does not recurse into nested objects or arrays.
 */
function sanitizeTopLevelObject(obj) {
  var cleaned = {};
  if (!obj || getType(obj) !== 'object') {
    return cleaned;
  }

  for (var key in obj) {
    var val = obj[key];
    if (isEmptyMappedValue(val)) {
      continue;
    }
    cleaned[key] = val;
  }

  return cleaned;
}

/**
 * True if the object has at least one own enumerable key.
 */
function objectHasKeys(obj) {
  if (!obj) {
    return false;
  }
  for (var key in obj) {
    return true;
  }
  return false;
}
/**
 * Apply flat column mappings to the payload.
 *
 * EXPECTED STRUCTURE (data.tableFlat):
 * [
 *   {
 *     tableFlatName:  'event_date',
 *     tableFlatValue: '2025-11-14'
 *     // Legacy configs may still contain tableFlatType; it is ignored.
 *   },
 *   ...
 * ]
 *
 * BEHAVIOR
 * - If tableFlatName is missing, the row is skipped.
 * - Empty values (undefined, null, empty string) are ignored.
 * - Values are written 1:1 into the payload (no casting):
 *   payload[tableFlatName] = tableFlatValue
 *
 * NOTE
 * - The BigQuery table schema is the type authority. Incompatible values are
 *   rejected by BigQuery on insert.
 */
function applyFlatColumns(payload, flatRows) {
  if (!flatRows || !flatRows.length) {
    return;
  }

  for (var i = 0; i < flatRows.length; i++) {
    var row = flatRows[i];
    if (!row || !row.tableFlatName) {
      continue;
    }

    var rawValue = row.tableFlatValue;

    // Ignore empty values
    if (rawValue === undefined || rawValue === null || rawValue === '') {
      continue;
    }

    payload[row.tableFlatName] = rawValue;
  }
}

/**
 * Apply sparse JSON column mappings to the payload.
 *
 * EXPECTED STRUCTURE (data.tableJson):
 * [
 *   {
 *     tableJsonName:  'cd_id_values',
 *     tableJsonKey:   'email_sha256',
 *     tableJsonValue: '...'
 *   },
 *   ...
 * ]
 *
 * BEHAVIOR
 * - Empty values are skipped (shared isEmptyMappedValue).
 * - Target objects are created only when the first non-empty value arrives.
 * - Native value types are preserved (no string coercion).
 * - Last non-empty duplicate key wins; a later empty value does not clear it.
 * - Columns with no remaining keys are not written into the payload.
 * - With useAllEventData, an existing same-named event field is therefore left
 *   unchanged when the configured group sanitizes to empty (intentional).
 * - JSON.stringify failures fail closed (reason: serialization_failed).
 *
 * Returns { ok, column, reason }.
 */
function applyJsonColumns(payload, jsonRows) {
  if (!jsonRows || !jsonRows.length) {
    return { ok: true };
  }

  var grouped = {};

  for (var i = 0; i < jsonRows.length; i++) {
    var row = jsonRows[i];
    if (!row || !row.tableJsonName || !row.tableJsonKey) {
      continue;
    }

    var colName = row.tableJsonName;
    var key = row.tableJsonKey;
    var val = row.tableJsonValue;

    if (isEmptyMappedValue(val)) {
      continue;
    }

    if (!grouped[colName]) {
      grouped[colName] = {};
    }

    grouped[colName][key] = val;
  }

  for (var col in grouped) {
    if (!objectHasKeys(grouped[col])) {
      continue;
    }

    var encoded = stringifyJsonObject(grouped[col]);
    if (!encoded.ok) {
      return {
        ok: false,
        column: col,
        reason: encoded.reason || 'serialization_failed'
      };
    }

    payload[col] = encoded.json;
  }

  return { ok: true };
}

/**
 * Stringify a JSON column object. sGTM JSON.stringify may return undefined
 * for non-serializable values (e.g. cyclic structures).
 */
function stringifyJsonObject(obj) {
  var json = JSON.stringify(obj);
  if (json === undefined) {
    return { ok: false, reason: 'serialization_failed' };
  }
  return { ok: true, json: json };
}

/**
 * Normalize an event JSON override value into a cleaned top-level object.
 *
 * Accepts a native object or a JSON object string.
 * Returns { ok, hasKeys, object, reason }.
 */
function normalizeEventJsonOverrideValue(value) {
  var type = getType(value);
  var obj;

  if (type === 'string') {
    var parsed = JSON.parse(value);
    if (parsed === undefined) {
      return { ok: false, hasKeys: false, reason: 'invalid_json' };
    }
    if (getType(parsed) !== 'object') {
      return { ok: false, hasKeys: false, reason: 'not_an_object' };
    }
    obj = parsed;
  } else if (type === 'object') {
    obj = value;
  } else {
    return { ok: false, hasKeys: false, reason: 'not_an_object' };
  }

  var cleaned = sanitizeTopLevelObject(obj);
  return {
    ok: true,
    hasKeys: objectHasKeys(cleaned),
    object: cleaned
  };
}

/**
 * Apply event-based JSON overrides.
 *
 * PURPOSE
 * - Conditionally replace a JSON column based on event_name.
 * - Non-empty cleaned overrides replace the full base value for that column.
 * - Overrides that sanitize to zero keys are a no-op (never delete a base value).
 * - Invalid JSON / non-object / non-serializable overrides fail closed.
 *
 * Returns { ok, applied, reason, event_pattern, column }.
 */
function applyEventJsonOverrides(payload, eventRows) {
  if (!eventRows || !eventRows.length) {
    return { ok: true, applied: false };
  }

  var currentEventName = payload.event_name;
  if (!currentEventName) {
    return { ok: true, applied: false };
  }

  var anyApplied = false;

  for (var i = 0; i < eventRows.length; i++) {
    var row = eventRows[i];
    if (!row) {
      continue;
    }

    var matchName = row.eventJsonEventName;
    var columnName = row.eventJsonColumnName;
    var value = row.eventJsonValue;

    if (!matchName || !columnName) {
      continue;
    }
    if (isEmptyMappedValue(value)) {
      continue;
    }

    if (!matchesEventName(matchName, currentEventName)) {
      continue;
    }

    var normalized = normalizeEventJsonOverrideValue(value);
    if (!normalized.ok) {
      return {
        ok: false,
        applied: false,
        reason: normalized.reason || 'invalid_json',
        event_pattern: matchName,
        column: columnName
      };
    }

    if (!normalized.hasKeys) {
      continue;
    }

    var encoded = stringifyJsonObject(normalized.object);
    if (!encoded.ok) {
      return {
        ok: false,
        applied: false,
        reason: encoded.reason || 'serialization_failed',
        event_pattern: matchName,
        column: columnName
      };
    }

    payload[columnName] = encoded.json;
    anyApplied = true;
  }

  return { ok: true, applied: anyApplied };
}

/**
 * Privacy-safe log for JSON build failures (no values / payloads).
 * Used for invalid overrides and non-serializable JSON mappings.
 */
function logInvalidJsonOverride(result) {
  var message = 'BigQuery Data Dispatcher: invalid JSON override';
  if (result && result.event_pattern) {
    message += '; event_pattern=' + result.event_pattern;
  }
  if (result && result.column) {
    message += '; column=' + result.column;
  }
  message += '; reason=' + ((result && result.reason) || 'unknown');
  logToConsole(message);
}

/**
 * Privacy-safe log for JSON Field Group build failures.
 */
function logInvalidJsonMapping(result) {
  logToConsole(
    'BigQuery Data Dispatcher: invalid JSON mapping; column=' +
    ((result && result.column) || '') +
    '; reason=' +
    ((result && result.reason) || 'unknown')
  );
}

/**
 * Optionally add a timestamp field to the payload.
 *
 * TYPICAL USAGE
 * - Map event_ts as a required INTEGER field in BigQuery:
 *   • addTimestamp = true
 *   • timestampColumnName = 'event_ts'
 */
function addTimestampIfNeeded(payload, useTimestamp, colName) {
  if (!useTimestamp || !colName) {
    return;
  }
  payload[colName] = getTimestampMillis();
}

/**
 * Event name matching with simple wildcard support.
 *
 * PATTERN SYNTAX
 * - "foo"      → exact match
 * - "foo*"     → prefix match (starts with "foo")
 * - "*bar"     → suffix match (ends with "bar")
 * - "*mid*"    → substring match (contains "mid")
 * - "*"        → matches all event names
 *
 * LIMITATIONS
 * - Only simple "*" wildcards are supported.
 * - No full regular expression support (by design, to remain SGTM-safe).
 */
function matchesEventName(pattern, eventName) {
  if (!pattern || !eventName) {
    return false;
  }

  var firstStar = pattern.indexOf('*');

  // No wildcard → exact match
  if (firstStar === -1) {
    return pattern === eventName;
  }

  // Pattern is exactly "*" → match everything
  if (pattern === '*') {
    return true;
  }

  var lastStar = pattern.lastIndexOf('*');

  // Prefix: "foo*"
  if (firstStar === pattern.length - 1) {
    var prefix = pattern.substring(0, pattern.length - 1);
    return eventName.substring(0, prefix.length) === prefix;
  }

  // Suffix: "*bar"
  if (lastStar === 0) {
    var suffix = pattern.substring(1);
    var startIndex = eventName.length - suffix.length;
    if (startIndex < 0) {
      return false;
    }
    return eventName.substring(startIndex) === suffix;
  }

  // Substring: "*mid*"
  // Everything with a star at the beginning and end is treated as "contains".
  var inner = pattern.substring(firstStar + 1, lastStar);
  if (!inner) {
    // Edge-case: pattern like "*foo*" with empty inner is unlikely,
    // but we treat it as a wildcard match.
    return true;
  }
  return eventName.indexOf(inner) !== -1;
}

/**
 * Debug logging controlled via a checkbox in the template.
 *
 * WHEN ENABLED
 * - Writes labeled JSON-stringified diagnostics to the Server GTM console.
 * - Callers must pass privacy-safe values only (no row/field values).
 */
function debugLog(label, value, enabled) {
  if (!enabled) {
    return;
  }
  logToConsole(
    'BigQuery Data Dispatcher - ' + label + ': ' + JSON.stringify(value)
  );
}

/**
 * Build a privacy-safe insert request summary for debug logging.
 */
function buildInsertRequestLog(tableRef, payload, options) {
  var fieldNames = getFieldNames(payload);
  return {
    table: formatTableRef(tableRef),
    field_names: fieldNames,
    field_count: fieldNames.length,
    options: options
  };
}

/**
 * Sanitize BigQuery insert errors for logging.
 *
 * Includes: error_index, detail_index (when nested), reason, location.
 * Never includes: BigQuery message text (may embed rejected values),
 * row objects, field values, or full payloads.
 * Processes every entry in err.errors, not only the first.
 */
function sanitizeInsertErrors(errors) {
  var sanitized = [];

  if (
    !errors ||
    typeof errors === 'string' ||
    typeof errors.length !== 'number' ||
    errors.length === 0
  ) {
    return [{ error_index: 0, reason: 'unknown' }];
  }

  for (var i = 0; i < errors.length; i++) {
    var err = errors[i];

    if (!err || typeof err !== 'object') {
      sanitized.push({ error_index: i, reason: 'unknown' });
      continue;
    }

    var nestedList = err.errors;

    if (
      nestedList &&
      typeof nestedList.length === 'number' &&
      nestedList.length > 0
    ) {
      for (var j = 0; j < nestedList.length; j++) {
        var nested = nestedList[j];
        var detail = {
          error_index: i,
          detail_index: j,
          reason: err.reason || 'unknown'
        };

        if (nested && typeof nested === 'object') {
          if (nested.reason) {
            detail.reason = nested.reason;
          }
          if (nested.location) {
            detail.location = nested.location;
          }
          // Intentionally omit nested.message: BigQuery may embed rejected values.
        }

        sanitized.push(detail);
      }
    } else {
      sanitized.push({
        error_index: i,
        reason: err.reason || 'unknown'
      });
    }
  }

  return sanitized;
}

/**
 * Log a privacy-safe insert failure summary once.
 * Callers invoke gtmOnFailure() separately.
 */
function logInsertFailure(tableRef, errors) {
  logToConsole(
    'BigQuery Data Dispatcher: insert failed; table=' +
    formatTableRef(tableRef) +
    '; errors=' +
    JSON.stringify(sanitizeInsertErrors(errors))
  );
}


// ========================
// MAIN EXECUTION
// ========================

(function () {
  // 0) Validate table configuration
  if (!data.tableId) {
    debugLog('No tableId configured - skipping BigQuery write', {}, data.debugLogging);
    data.gtmOnFailure();
    return;
  }

  var tableRef = parseTableId(data.tableId);
  if (!tableRef) {
    data.gtmOnFailure();
    return;
  }

  var payload;

  // 1) Optional: start from full event data (similar to Gallery BigQuery tag)
  if (data.useAllEventData) {
    payload = getAllEventData();
  } else {
    payload = {};
  }

  // 2) Flat columns (add or override scalar fields; no casting)
  applyFlatColumns(payload, data.tableFlat);

  // 3) Sparse JSON columns (native types; omit fully empty configured groups)
  var jsonResult = applyJsonColumns(payload, data.tableJson);
  if (!jsonResult || !jsonResult.ok) {
    logInvalidJsonMapping(jsonResult || { reason: 'unknown' });
    data.gtmOnFailure();
    return;
  }

  // 4) Event-based JSON overrides (fail closed on invalid override input)
  var overrideResult = applyEventJsonOverrides(payload, data.tableEventJson);
  if (!overrideResult || !overrideResult.ok) {
    logInvalidJsonOverride(overrideResult || { reason: 'unknown' });
    data.gtmOnFailure();
    return;
  }

  // 5) Optional timestamp column (e.g. event_ts)
  addTimestampIfNeeded(payload, data.addTimestamp, data.timestampColumnName);

  var rows = [payload];

  var options = {
    ignoreUnknownValues: data.ignoreUnknownValues === true,
    skipInvalidRows: data.skipInvalidRows === true
  };

  debugLog(
    'insert request',
    buildInsertRequestLog(tableRef, payload, options),
    data.debugLogging
  );

  // Ensure success/failure callbacks fire at most once.
  var settled = false;
  function onSuccess() {
    if (settled) {
      return;
    }
    settled = true;
    if (data.debugLogging) {
      debugLog('insert success', { table: formatTableRef(tableRef) }, true);
    }
    data.gtmOnSuccess();
  }
  function onFailure() {
    if (settled) {
      return;
    }
    settled = true;
    data.gtmOnFailure();
  }

  // 6) Execute BigQuery insertAll via Promise API (no automatic retries)
  BigQuery.insert(tableRef, rows, options).then(
    onSuccess,
    function (errors) {
      logInsertFailure(tableRef, errors);
      onFailure();
    }
  );
})();
