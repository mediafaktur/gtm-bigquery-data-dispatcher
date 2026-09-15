# GTM BigQuery Data Dispatcher

A flexible Server GTM template for sending structured event data to BigQuery using explicit field mappings, grouped JSON columns, and event-based JSON overrides with wildcard matching.

→ **Designed for explicit field mapping and TouchpointsOS-style data pipelines.**

## Quick Overview (TL;DR)

**BigQuery Data Dispatcher** lets you send data from Server GTM to BigQuery with full control over schema, field mappings, and event-specific JSON payloads.

The template provides three complementary configuration layers that work together to build the final BigQuery payload:

1. **Flat Data**  
Map individual scalar fields directly to BigQuery columns
2. **JSON Field Groups**  
Combine multiple key/value pairs into single JSON columns
3. **Event-based JSON Overrides**  
 Conditionally set JSON columns based on event names with wildcard matching

Built for setups where:

- BigQuery schema is predefined
- strict control of field mappings is required
- event parameters vary by event type
- TouchpointsOS or similar pipelines are in use


## Key Features

- Pure Server GTM template (no client-side code)
- Three-layer payload builder:  
  ✔ Flat fields  
  ✔ JSON field groups  
  ✔ Event-based overrides
- Wildcard matching for event names
- Optional event_ts auto-generation
- Privacy-safe debug logging (field names / options only)
- BigQuery insertAll via Promise API with configurable options
- Explicit mapping for full control
- JSON builder with sparse grouping & native value types
- Fully compatible with BigQuery JSON columns
- TouchpointsOS-ready




## What Problem Does BigQuery Data Dispatcher Solve?

| 🔍 Problem | ✅ BigQuery Data Dispatcher Solution |
|:------------|:-----------------|
| Need explicit control over which fields map to which BigQuery columns | Flat Data configuration lets you define each field mapping explicitly |
| Want to group related key/value pairs into JSON columns (e.g. `cd_id_values`, `device_context`) | JSON Field Groups build sparse JSON objects: empty keys omitted; fully empty columns omitted (SQL NULL) |
| Need different JSON structures for different event types (e.g. `event_params` per event) | Event-based JSON Overrides with wildcard matching (e.g. `page_view*`, `form_submit*`) |
| Complex Gallery tag setup for simple use cases | Lightweight template focused on explicit field mapping and JSON handling |
| Hard to debug what's being sent to BigQuery | Built-in debug logging shows table, field names, and options — without logging values |
| Need automatic timestamp generation | Optional `event_ts` or custom timestamp column using `getTimestampMillis()` |
| Want to pass values as-is without type coercion | Flat values are passed unchanged; JSON values keep native types; BigQuery schema is the type authority |



## Installation Guide

#### 1. Import the Template
Templates → Tag Templates → Import → select .tpl

#### 2. Configure BigQuery Permissions
Add wildcard or specific table permissions:  
``project.dataset.table``

#### 3. Create a New Tag

Select BigQuery Data Dispatcher

#### 4. Set Up the Trigger

Create a trigger that fires on the events you want to send to BigQuery and attach to your BigQuery Data Dispatcher tag.

Common triggers:
  - **All Pages** → For page view events
  - **Custom Event** → For specific events (e.g. `form_submit`, `purchase`)
  - **Consent Update** → For consent tracking events

#### 5. Configure Field Mappings

Use the three configuration sections:

- Flat Data
- JSON Groups
- Event-based JSON Overrides

#### 6. Configure Settings

- **Enable Debug Logging**  
  Check this during development to see table, field names, and options in the console (never field values)
- **Ignore Unknown Values**  
  Default off. If enabled, BigQuery ignores fields not in the schema. Keep off to fail visibly on unknown fields.
- **Skip Invalid Rows**  
  Default off. If enabled, invalid rows may be skipped instead of failing the batch. With one row per tag fire, keep off so schema errors fail the insert.
- **Add Timestamp**:  
  Enable to automatically add a timestamp column
- **Timestamp Column Name**  
  Specify the column name (e.g. `event_ts`)

#### 7. Test and Deploy

- Test in **Preview Mode** to verify mappings and debug logs
- Check the Server GTM console for privacy-safe debug / error logs
- Verify data in BigQuery with a separate query if you need content confirmation
- Deploy to production when ready

## Configuration Sections

### Flat Data Configuration

**Purpose**:  
Map scalar fields directly to BigQuery columns.

**Structure**:
- **BigQuery Field Name**: The target column name in BigQuery
- **Field Value**: The value to write (can use GTM variables)

**Example:**

| BigQuery Field Name | Field Value |
|---------------------|------------|
| `event_name` | `{{Event Name}}` |
| `event_date` | `{{Date}}` |
| `session_id` | `{{Session ID}}` |
| `user_id` | `{{User ID}}` |


**Behavior**:
- Empty values (undefined, null, empty string) are ignored / omitted
- Values are written **unchanged** into the payload (no casting, no type inference)
- The **existing BigQuery table schema** is the type authority
- BigQuery rejects incompatible values on insert
- Legacy saved configs may still contain an unused `tableFlatType` value; it is ignored and no longer shown in the UI

**Type expectations (examples)**:
- `DATE` → deliver as `YYYY-MM-DD`
- `INT64` → deliver as a compatible integer / canonical integer value
- `JSON` columns → deliver a JSON literal compatible with the table schema

### JSON Field Groups Configuration

**Purpose**:  
Group multiple key/value pairs into a single **sparse** BigQuery JSON column.

**Structure**:
- **BigQuery JSON Column**: The target JSON column name
- **JSON Key**: The key within the JSON object
- **JSON Value**: The value for that key

**Example:**

| BigQuery JSON Column | JSON Key | JSON Value |
|----------------------|----------|------------|
| `cd_id_values` | `email_sha256` | `{{Email SHA256}}` |
| `cd_id_values` | `phone_sha256` | `{{Phone SHA256}}` |
| `device_context` | `os` | `{{Operating System}}` |
| `device_context` | `browser` | `{{Browser}}` |
| `geo_context` | `country` | `{{Country}}` |
| `geo_context` | `city` | `{{City}}` |

**Result in BigQuery** (column values are JSON literals / stringified objects):
```json
{
  "cd_id_values": "{\"email_sha256\":\"abc123...\",\"phone_sha256\":\"def456...\"}",
  "device_context": "{\"os\":\"iOS\",\"browser\":\"Safari\"}"
}
```

**Behavior**:
- All rows with the same `tableJsonName` are grouped into one JSON object
- Empty values (`undefined`, `null`, `''`, whitespace-only strings) are omitted as keys
- `0` and `false` are kept as native JSON number / boolean
- Literal strings `'0'`, `'false'`, `'null'`, `'undefined'` are kept as strings
- Empty arrays `[]` and empty objects `{}` are kept
- Native types are preserved (no blanket string coercion)
- The object is written with `JSON.stringify()` only if at least one key remains
- If a column has no remaining keys, it is **not written** by the JSON Field Group mapping. Without a pre-existing payload field, BigQuery therefore stores SQL `NULL` for that column on insert.
- **With `useAllEventData` (advanced / code-level):** if the payload already contains that column from event data, a fully empty configured JSON group does **not** delete it — the pre-existing event value remains (intentional). Note: `useAllEventData` is supported in the template runtime and tests, but is **not** currently exposed as a checkbox in the template UI.
- Cleanup is top-level only (no recursive nested sanitization)
- Duplicate keys: last non-empty value wins; a later empty value does not clear an earlier valid value
- If `JSON.stringify()` returns `undefined` (non-serializable value), the tag fails closed with `reason=serialization_failed` before insert (`invalid JSON mapping` log)

### Event-based JSON Overrides

**Purpose**:  
Conditionally set or override JSON columns based on the event name.

**Structure**:
- **Event Name Pattern**: Pattern to match against `event_name` (supports wildcards)
- **BigQuery JSON Column**: The target JSON column to set/override
- **JSON Value**: A native object or a JSON object string / variable

**Wildcard Patterns**:
- `foo` → Exact match
- `foo*` → Prefix match (starts with "foo")
- `*bar` → Suffix match (ends with "bar")
- `*mid*` → Substring match (contains "mid")
- `*` → Matches all event names

**Example**:

| Event Name Pattern | BigQuery JSON Column | JSON Value |
|-------------------|---------------------|------------|
| `page_view*` | `event_params` | `{{Page View Params}}` |
| `form_submit*` | `event_params` | `{{Form Submit Params}}` |
| `purchase` | `event_params_ecommerce` | `{{Purchase Params}}` |

**Behavior**:
- Matching is done against the final `payload.event_name` (after Flat Data transformations)
- JSON Objects build the base value first; matching overrides run afterwards
- A non-empty cleaned override **replaces** the full base value for that column
- After top-level sanitization, if no keys remain, the override is a **no-op** (does not delete a valid base value)
- Accepts native objects or JSON object strings (`JSON.parse`)
- Invalid JSON, a non-object result, or a non-serializable object fails closed before `BigQuery.insert()`:
  - logs `event_pattern`, `column`, and `reason` only (never the override text or payload)
  - `reason` may be `invalid_json`, `not_an_object`, or `serialization_failed`
  - calls `gtmOnFailure()` once
- If multiple patterns match, the last successful non-empty override wins

## Settings

| Setting | Description | Default |
|:---------|:-------------|:---------|
| **Enable Debug Logging** | Logs table, field names, field count, insert options, and success/failure — never field values or full rows | `false` |
| **Ignore Unknown Values** | If enabled, BigQuery ignores fields not in the table schema | `false` |
| **Skip Invalid Rows** | If enabled, invalid rows may be skipped instead of failing the batch. Keep off for single-row tags so schema errors fail visibly | `false` |
| **Add Timestamp** | Automatically add a timestamp column using `getTimestampMillis()` | `false` |
| **Timestamp Column Name** | The name of the BigQuery column for the timestamp (e.g. `event_ts`) | (required if Add Timestamp is enabled) |

## Typical Usage: TouchpointsOS

For TouchpointsOS-style setups, send normalized event rows to `tpos_source_web_events_raw`:

**Required Fields (Flat Data)**:
- `event_id` → Unique event identifier
- `event_ts` → Timestamp (or use automatic timestamp generation)
- `event_date` → Date string (e.g. `2025-01-15`)
- `event_name` → Event name (e.g. `page_view`, `form_submit`)
- `session_id` → Marketing session ID

**JSON Fields (JSON Groups)**:
- `cd_id_values` → Customer ID values (email_sha256, phone_sha256, etc.)
- `cs_id_values` → Client ID values (client_id, cuic, etc.)
- `device_context` → Device information (os, browser, device_type)
- `geo_context` → Geographic data (country, city, region)
- `traffic_type` → Traffic source information
- `event_params` → Base event parameters

**Event-specific Overrides (Event-based JSON)**:
- `page_view*` → Override `event_params` with page-specific data
- `form_submit*` → Override `event_params` with form-specific data
- `purchase` → Set `event_params_ecommerce` with ecommerce data

## Wildcard Matching Examples

The event-based JSON overrides support simple wildcard patterns:

| Pattern | Matches | Does Not Match |
|---------|---------|----------------|
| `page_view` | `page_view` | `page_view_detail`, `view_page` |
| `page_view*` | `page_view`, `page_view_detail`, `page_view_home` | `view_page` |
| `*submit` | `form_submit`, `button_submit` | `submit_form`, `submit` |
| `*view*` | `page_view`, `view_page`, `product_view_detail` | `page_visit` |
| `*` | All event names | (none) |

**Matching Logic**:
- Patterns are matched against the final `payload.event_name` (after Flat Data transformations)
- Matching is case-sensitive
- Only simple `*` wildcards are supported (no full regex)

## Debug Logging

When **Enable Debug Logging** is checked, the template logs privacy-safe diagnostics only:

- Target table (`project.dataset.table`)
- Field names and field count
- Insert options (`ignoreUnknownValues`, `skipInvalidRows`)
- Success or failure outcome

**Example Console Output**:
```
BigQuery Data Dispatcher - insert request: {"table":"project.dataset.table","field_names":["event_id","event_ts","event_date"],"field_count":3,"options":{"ignoreUnknownValues":false,"skipInvalidRows":false}}
```

**Not logged**:
- Full rows / payloads
- Field values
- BigQuery error `message` text (can embed rejected values)
- Identifiers, URLs, consent IDs, or other potentially personal data from BigQuery error `row` objects

## Error Handling

The template handles errors gracefully:

- **Missing tableId**: Logs error and calls `gtmOnFailure()`
- **Invalid table ID format**: Logs error and calls `gtmOnFailure()`
- **BigQuery insert errors**: Logs a sanitized error summary and calls `gtmOnFailure()`
- **Empty values**: Ignored (not written to payload)
- **Missing / unknown fields**: Handled by BigQuery based on `ignoreUnknownValues` (default: reject)
- **Invalid event JSON override / non-serializable JSON mapping**: Logs pattern/column/reason (or column/reason) and calls `gtmOnFailure()` before insert
- **No automatic retries** on failed inserts (avoids duplicates without idempotency)

**Insert failure log example**:
```
BigQuery Data Dispatcher: insert failed; table=project.dataset.table; errors=[{"error_index":0,"detail_index":0,"reason":"invalid","location":"event_ts"}]
```

BigQuery `message` text is intentionally omitted from logs because it can embed rejected field values. `reason` plus `location` is usually enough to diagnose schema mismatches.

**Promise semantics**:
- A resolved Promise confirms the insert API call succeeded
- It does **not** return a row ID or the stored row
- Verifying actual persistence / content requires a separate BigQuery query and is not part of this tag

## Requirements

- **Server GTM Container**: This template runs in Server GTM only
- **BigQuery Table**: The target table must **already exist** with a compatible schema (this tag does not create or alter tables)
- **BigQuery Permissions**: Write access must be configured in template permissions
- **Event Data Access** (optional): Required only if `useAllEventData` / `getAllEventData` initialization is enabled (runtime-supported; not currently a template UI checkbox)

## License

MIT – see [LICENSE](./LICENSE)

## Author

/ MEDIAFAKTUR – Marketing Performance Precision, [https://mediafaktur.marketing](https://mediafaktur.marketing)  
Florian Pankarter, [fp@mediafaktur.marketing](mailto:fp@mediafaktur.marketing)

**Repository:** [github.com/mediafaktur/gtm-bigquery-data-dispatcher](https://github.com/mediafaktur/gtm-bigquery-data-dispatcher)
