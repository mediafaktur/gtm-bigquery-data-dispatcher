/**
 * GTM Template: BigQuery Data Dispatcher (Server)
 * Lightweight BigQuery writer for flexible, event-driven data pipelines.
 * Designed for TouchpointsOS-style tracking setups with explicit field mapping.
 *
 * © COPYRIGHT
 * Florian Pankarter, / MEDIAFAKTUR - Marketing Performance Precision
 * https://mediafaktur.marketing
 * Contact: fp@mediafaktur.marketing
 * License: MIT
 * GitHub: https://github.com/mediafaktur/gtm-bigquery-data-dispatcher  // (placeholder)
 *
 * DESCRIPTION
 * This Server GTM template sends event data from Server GTM to a BigQuery table.
 * It is optimized for setups where the BigQuery schema is owned and controlled
 * by the implementer (e.g. TouchpointsOS), and where each field mapping is
 * explicitly defined in the tag configuration.
 *
 * The template supports three layers of configuration:
 * 1) Flat Data:
 *    - Map individual fields (e.g. event_name, session_id, consent fields)
 *      directly to BigQuery columns.
 * 2) JSON Objects:
 *    - Group multiple key/value pairs into one JSON column (e.g. cd_id_values,
 *      cs_id_values, device_context, geo, traffic_type, event_params).
 *    - Values are written as JSON strings, compatible with BigQuery JSON
 *      column types (stringified JSON literals).
 * 3) Event-based JSON Overrides:
 *    - Conditional JSON mapping based on event_name (with wildcard support).
 *    - Ideal for event_params / event_params_ecommerce logic per event type
 *      (e.g. form_submit*, purchase, page_view*).
 *
 * FEATURES
 * - Writes to a single BigQuery table via insertAll.
 * - Optional initialization from full event data (getAllEventData), similar
 *   to the official Gallery BigQuery tag.
 * - Flat column mapping for simple scalar fields (string, int, etc.).
 * - JSON column builder for one-level JSON objects grouped by column name.
 * - Event-based JSON overrides with wildcard matching:
 *   • "foo"      → exact match
 *   • "foo*"     → prefix match
 *   • "*bar"     → suffix match
 *   • "*mid*"    → substring match
 * - Optional automatic event timestamp column using getTimestampMillis().
 * - Debug logging to the Server GTM console (controlled via checkbox).
 *
 * REQUIREMENTS
 * - BigQuery table must exist with a schema compatible with the mapped fields.
 * - BigQuery permissions for insertAll must be configured in the template
 *   permissions tab (project/dataset/table, write access).
 * - If getAllEventData is used, "Ereignisdaten lesen" must be allowed in
 *   the template permissions (all or matching key patterns).
 *
 * TYPICAL USAGE
 * - TouchpointsOS: send normalized event rows to tp_events_raw with:
 *   • REQUIRED fields via Flat Data (event_id, event_ts, event_date,
 *     event_name, session_id)
 *   • JSON fields via JSON Objects (cd_id_values, cs_id_values,
 *     device_context, geo, traffic_type, event_params, etc.)
 *   • Optional per-event event_params via Event-based JSON overrides.
 *
 * NOTES
 * - This template intentionally does NOT perform aggressive type casting.
 *   Values are passed to BigQuery mostly as provided. For TouchpointsOS
 *   pipelines, type normalization should be handled downstream in SQL.
 * - JSON columns are written as JSON strings (stringified objects), matching
 *   the behavior of the official BigQuery tag for JSON fields.
 */


// ========================
// IMPORTS (Server GTM APIs)
// ========================

const BigQuery = require('BigQuery');
const logToConsole = require('logToConsole');
const JSON = require('JSON');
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
 * Apply flat column mappings to the payload.
 *
 * EXPECTED STRUCTURE (data.tableFlat):
 * [
 *   {
 *     tableFlatName:  'event_date',
 *     tableFlatValue: '2025-11-14',
 *     tableFlatType:  'table_flat_type_string' // currently not used in code
 *   },
 *   ...
 * ]
 *
 * BEHAVIOR
 * - If tableFlatName is missing, the row is skipped.
 * - Empty values (undefined, null, empty string) are ignored.
 * - Values are written 1:1 into the payload:
 *   payload[tableFlatName] = tableFlatValue
 *
 * NOTE
 * - Type information (tableFlatType) is kept for future extensions but is
 *   not interpreted in this version. Downstream type handling is expected
 *   in BigQuery (e.g. via SQL casting).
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
 * Apply JSON column mappings to the payload.
 *
 * EXPECTED STRUCTURE (data.tableJson):
 * [
 *   {
 *     tableJsonName:  'cd_id_values',
 *     tableJsonKey:   'email_sha256',
 *     tableJsonValue: '...'
 *   },
 *   {
 *     tableJsonName:  'cs_id_values',
 *     tableJsonKey:   'client_id',
 *     tableJsonValue: '1600467833.1763067364'
 *   },
 *   ...
 * ]
 *
 * GROUPING LOGIC
 * - All rows with the same tableJsonName are grouped into one JSON object:
 *   grouped[tableJsonName][tableJsonKey] = tableJsonValueAsString
 *
 * RESULT IN PAYLOAD
 *  payload.cd_id_values = "{\"email_sha256\":\"...\"}"
 *  payload.cs_id_values = "{\"client_id\":\"1600...\",\"cuic\":\"...\"}"
 *
 * COMPATIBILITY
 * - This matches the behavior of the official BigQuery tag for JSON fields:
 *   JSON columns in BigQuery receive a stringified JSON literal.
 */
function applyJsonColumns(payload, jsonRows) {
  if (!jsonRows || !jsonRows.length) {
    return;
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

    // Ignore empty values
    if (val === undefined || val === null || val === '') {
      continue;
    }

    if (!grouped[colName]) {
      grouped[colName] = {};
    }

    // Keep values as strings inside the object
    grouped[colName][key] = '' + val;
  }

  // Write grouped objects as JSON strings into the payload
  for (var col in grouped) {
    payload[col] = JSON.stringify(grouped[col]);
  }
}

/**
 * Apply event-based JSON overrides.
 *
 * PURPOSE
 * - Allows conditional JSON assignment based on event_name.
 * - Typical use case: set event_params or event_params_ecommerce
 *   depending on the current event_name.
 *
 * EXPECTED STRUCTURE (data.tableEventJson):
 * [
 *   {
 *     eventJsonEventName:  'page_view*',           // pattern
 *     eventJsonColumnName: 'event_params',         // BigQuery JSON column
 *     eventJsonValue:      '{"test":"dummy data"}' // JSON string or variable
 *   },
 *   {
 *     eventJsonEventName:  'form_submit*',
 *     eventJsonColumnName: 'event_params',
 *     eventJsonValue:      '{"form_type":"lead"}'
 *   },
 *   ...
 * ]
 *
 * MATCHING SOURCE
 * - Uses the final payload.event_name (the value that is written to BigQuery).
 * - If event_name is transformed in Flat Data (e.g. suffix, prefix, mapping),
 *   the overrides respect that transformed name.
 */
function applyEventJsonOverrides(payload, eventRows) {
  if (!eventRows || !eventRows.length) {
    return;
  }

  var currentEventName = payload.event_name;
  if (!currentEventName) {
    return;
  }

  for (var i = 0; i < eventRows.length; i++) {
    var row = eventRows[i];
    if (!row) {
      continue;
    }

    var matchName = row.eventJsonEventName;
    var columnName = row.eventJsonColumnName;
    var value = row.eventJsonValue;

    // Basic validation
    if (!matchName || !columnName) {
      continue;
    }
    if (value === undefined || value === null || value === '') {
      continue;
    }

    // Wildcard-based matching (exact / prefix / suffix / substring)
    if (!matchesEventName(matchName, currentEventName)) {
      continue;
    }

    // Match → set or override the target column
    // value is expected to be a JSON string or a pre-built JSON-compatible value.
    payload[columnName] = value;
  }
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
 * - Writes labeled JSON-stringified values to the Server GTM console.
 * - Useful for inspecting connection info, constructed rows, and matching.
 */
function debugLog(label, value, enabled) {
  if (!enabled) {
    return;
  }
  logToConsole(
    'BigQuery Data Dispatcher - ' + label + ': ' + JSON.stringify(value)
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

  // 2) Flat columns (add or override scalar fields)
  applyFlatColumns(payload, data.tableFlat);

  // 3) JSON columns (grouped and stringified for BigQuery JSON fields)
  applyJsonColumns(payload, data.tableJson);

  // 4) Optional event-based JSON overrides (e.g. event_params per event type)
  applyEventJsonOverrides(payload, data.tableEventJson);

  // 5) Optional timestamp column (e.g. event_ts)
  addTimestampIfNeeded(payload, data.addTimestamp, data.timestampColumnName);

  var rows = [payload];

  var options = {
    ignoreUnknownValues: data.ignoreUnknownValues === true,
    skipInvalidRows: data.skipInvalidRows === true
  };

  debugLog('BigQuery connection', tableRef, data.debugLogging);
  debugLog('BigQuery rows', rows, data.debugLogging);

  // 6) Execute BigQuery insertAll
  BigQuery.insert(
    tableRef,
    rows,
    options,
    data.gtmOnSuccess,
    function (err) {
      logToConsole('BigQuery insert error: ' + JSON.stringify(err));
      data.gtmOnFailure();
    }
  );
})();