# Changelog

All notable changes to **BigQuery Data Dispatcher** are documented in this file.

## [1.2.0] - 2026-09-15

### Changed
- **Breaking (JSON value types):** JSON Field Groups no longer coerce values with `'' + value`. Native types (`number`, `boolean`, objects, arrays) are preserved inside stringified JSON column values.
- JSON mappings are **sparse**: empty top-level keys are omitted; fully empty JSON columns are omitted from the insert payload (BigQuery stores SQL `NULL` instead of `{}`).
- Event-based JSON Overrides accept native objects or JSON object strings, sanitize top-level empty keys with the same empty-value rules, and only replace a base column when at least one key remains after cleanup.
- Empty overrides are a no-op and never delete a valid base JSON value.
- Invalid override JSON, non-object results, or non-serializable objects fail closed before `BigQuery.insert()` with a privacy-safe log (`event_pattern`, `column`, `reason` only). Reasons include `invalid_json`, `not_an_object`, and `serialization_failed`.
- Non-serializable JSON Field Group objects likewise fail closed (`invalid JSON mapping`; `reason=serialization_failed`).
- Documentation examples use `tpos_source_web_events_raw` and `geo_context`.

### Added
- Shared `isEmptyMappedValue()` for both JSON input paths (`undefined` / `null` / `''` / whitespace-only; keeps `0`, `false`, `'0'`, `'false'`, `'null'`, `'undefined'`, `[]`, `{}`).
- `JSON.stringify()` results are checked; `undefined` fails closed with `reason=serialization_failed`.
- Documented/tested: with `useAllEventData`, a fully empty configured JSON group leaves a pre-existing same-named event field unchanged. (`useAllEventData` is runtime-supported but not currently a template UI checkbox.)
- Template tests for sparse JSON Objects, override precedence, invalid-override failure, serialization failure, and `useAllEventData` empty-group behavior.

## [1.1.0] - 2026-09-15

### Removed
- Ineffective Flat Data **Field Type** UI (`tableFlatType`). Flat values were never cast; the control was misleading. Legacy saved configs that still contain `tableFlatType` continue to work — the value is ignored.

### Changed
- `BigQuery.insert()` now uses the documented **Promise API** (`.then(success, failure)`) instead of callback arguments.
- Success and failure callbacks are guarded so each fires at most once. Failed inserts are **not** retried (avoids duplicate rows without an idempotency key).

### Added
- Privacy-safe insert failure logging: table ID, `reason`, `location`, `error_index`, and `detail_index` for every nested BigQuery error detail. BigQuery `message` text, `row` objects, and field values are never logged (messages can embed rejected values). Empty or unusual error payloads fall back to `reason: unknown`.
- Single failure log line (no duplicate debug re-log of the same error).
- Privacy-safe debug logging: table, field names (sorted), field count, and insert options only — never full rows or field values.
- Template unit tests covering flat passthrough, legacy type field ignore, Promise success/failure, sanitized errors (no `row`/`message`), debug logging, invalid table IDs, insert options, and empty optional flat values.
- Documentation clarifying that the existing BigQuery table schema is the type authority (DATE as `YYYY-MM-DD`, INT64 as integer, JSON as schema-compatible literals) and that a resolved Promise confirms the API call, not row-level persistence.

## [1.0.0] - 2025-11-14

### Added
- Initial public Server GTM template release with Flat Data, JSON Field Groups, and Event-based JSON Overrides.
