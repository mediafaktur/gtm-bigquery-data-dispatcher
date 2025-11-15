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
- Debug logging (toggle via checkbox)
- BigQuery insertAll with configurable options
- Explicit mapping for full control
- JSON builder with automatic grouping & stringification
- Fully compatible with BigQuery JSON columns
- TouchpointsOS-ready




## What Problem Does BigQuery Data Dispatcher Solve?

| 🔍 Problem | ✅ BigQuery Data Dispatcher Solution |
|:------------|:-----------------|
| Need explicit control over which fields map to which BigQuery columns | Flat Data configuration lets you define each field mapping explicitly |
| Want to group related key/value pairs into JSON columns (e.g. `cd_id_values`, `device_context`) | JSON Field Groups automatically groups rows by column name and stringifies them |
| Need different JSON structures for different event types (e.g. `event_params` per event) | Event-based JSON Overrides with wildcard matching (e.g. `page_view*`, `form_submit*`) |
| Complex Gallery tag setup for simple use cases | Lightweight template focused on explicit field mapping and JSON handling |
| Hard to debug what's being sent to BigQuery | Built-in debug logging shows connection details, payloads, and row structures |
| Need automatic timestamp generation | Optional `event_ts` or custom timestamp column using `getTimestampMillis()` |
| Want to pass values as-is without aggressive type coercion | Values are passed mostly as provided; type normalization handled downstream in SQL |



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
  Check this during development to see payloads in the console
- **Ignore Unknown Values**  
  If enabled, BigQuery will ignore fields not in the schema
- **Skip Invalid Rows**  
  If enabled, invalid rows are skipped instead of failing the entire batch
- **Add Timestamp**:  
  Enable to automatically add a timestamp column
- **Timestamp Column Name**  
  Specify the column name (e.g. `event_ts`)

#### 7. Test and Deploy

- Test in **Preview Mode** to verify payloads are correct
- Check the Server GTM console for debug logs (if enabled)
- Verify data appears in BigQuery with the expected structure
- Deploy to production when ready

## Configuration Sections

### Flat Data Configuration

**Purpose**:  
Map scalar fields directly to BigQuery columns.

**Structure**:
- **BigQuery Field Name**: The target column name in BigQuery
- **Field Value**: The value to write (can use GTM variables)
- **Field Type**: Optional type hint (currently not used in code, reserved for future use)

**Example:**

| BigQuery Field Name | Field Value | Field Type |
|---------------------|------------|------------|
| `event_name` | `{{Event Name}}` | String |
| `event_date` | `{{Date}}` | String |
| `session_id` | `{{Session ID}}` | String |
| `user_id` | `{{User ID}}` | String |


**Behavior**:
- Empty values (undefined, null, empty string) are ignored
- Values are written 1:1 into the payload
- Type information is kept for future extensions but not interpreted

### JSON Field Groups Configuration

**Purpose**:  
Group multiple key/value pairs into a single JSON column.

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
| `geo` | `country` | `{{Country}}` |
| `geo` | `city` | `{{City}}` |

**Result in BigQuery**:
```json
{
  "cd_id_values": "{\"email_sha256\":\"abc123...\",\"phone_sha256\":\"def456...\"}",
  "device_context": "{\"os\":\"iOS\",\"browser\":\"Safari\",\"device_type\":\"mobile\"}"
}
```

**Behavior**:
- All rows with the same `tableJsonName` are grouped into one JSON object
- Values are converted to strings inside the object
- The final object is stringified for BigQuery (compatible with JSON column types)
- Empty values are ignored

### Event-based JSON Overrides

**Purpose**:  
Conditionally set or override JSON columns based on the event name.

**Structure**:
- **Event Name Pattern**: Pattern to match against `event_name` (supports wildcards)
- **BigQuery JSON Column**: The target JSON column to set/override
- **JSON Value**: The JSON string or variable to use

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
- If multiple patterns match, the last matching row wins
- Values are expected to be JSON strings or pre-built JSON-compatible values
- Empty values are ignored

## Settings

| Setting | Description | Default |
|:---------|:-------------|:---------|
| **Enable Debug Logging** | Logs connection details, payloads, and row structures to the Server GTM console | `false` |
| **Ignore Unknown Values** | If enabled, BigQuery ignores fields not in the table schema | `false` |
| **Skip Invalid Rows** | If enabled, invalid rows are skipped instead of failing the batch | `false` |
| **Add Timestamp** | Automatically add a timestamp column using `getTimestampMillis()` | `false` |
| **Timestamp Column Name** | The name of the BigQuery column for the timestamp (e.g. `event_ts`) | (required if Add Timestamp is enabled) |

## Typical Usage: TouchpointsOS

For TouchpointsOS-style setups, send normalized event rows to `tp_events_raw`:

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
- `geo` → Geographic data (country, city, region)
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

When **Enable Debug Logging** is checked, the template logs:

- **BigQuery connection**: Table reference (project, dataset, table)
- **BigQuery rows**: The complete payload structure being sent

**Example Console Output**:
```
BigQuery Data Dispatcher - BigQuery connection: {"projectId":"my-project","datasetId":"analytics","tableId":"events"}
BigQuery Data Dispatcher - BigQuery rows: [{"event_name":"page_view","event_date":"2025-01-15","session_id":"abc123","cd_id_values":"{\"email_sha256\":\"...\"}","event_ts":1705324800000}]
```

**Use Cases**:
- Verify field mappings during development
- Inspect JSON structure before sending to BigQuery
- Troubleshoot connection issues
- Validate event name matching for overrides

## Error Handling

The template handles errors gracefully:

- **Missing tableId**: Logs error and calls `gtmOnFailure()`
- **Invalid table ID format**: Logs error and calls `gtmOnFailure()`
- **BigQuery insert errors**: Logs error details and calls `gtmOnFailure()`
- **Empty values**: Ignored (not written to payload)
- **Missing fields**: Handled by BigQuery based on `ignoreUnknownValues` setting

**Error Logging**:
- All errors are logged to the Server GTM console
- BigQuery insert errors include full error details
- Debug logging provides additional context when enabled

## Requirements

- **Server GTM Container**: This template runs in Server GTM only
- **BigQuery Table**: The target table must exist with a compatible schema
- **BigQuery Permissions**: Write access must be configured in template permissions
- **Event Data Access** (optional): Required only if using `getAllEventData` initialization

## License

MIT – see [LICENSE](./LICENSE)

## Author

/ MEDIAFAKTUR – Marketing Performance Precision, [https://mediafaktur.marketing](https://mediafaktur.marketing)  
Florian Pankarter, [fp@mediafaktur.marketing](mailto:fp@mediafaktur.marketing)

