# Learner state and review

## Identity and migration

`platform.id` identifies one subject. `storageKey` defaults to the project ID plus `.study` and also identifies its portable backups. Keep the key even if the application's display name changes. A host that needs a separate browser slot can supply `localStudySlot`. An empty slot inherits a validated copy of the old key once, leaving the older client independent. Choose a new key for a new subject.

State schema 3 tracks lesson completion, last position, notes, reading time, vocabulary flags, pending question types, schedules, answers, mistakes, card state, daily activity, exam results and unfinished exams. Unknown IDs survive content removal in saved data where possible. Hidden content earns no credit in the visible interface. Use aliases for migrated IDs. Never reuse a retired ID for a different concept. Card state is versioned separately.

Version 2 aggregates in older snapshots have no reliable per-attempt timestamps. The reader keeps old counts and last wrong choice in `legacy` and starts an empty event list. It never invents earlier attempts. The version 1 importer transfers matching notes, completed lessons, vocabulary flags and passed formats, and identifiable built-in question scores. Preserve original backups for attachments, older charts, custom questions and historical details that cannot be mapped. Unknown schema versions or colliding aliases fail validation.

Local backups are JSON, independent of the content archives. Study data offers export, validated import and up to three saved local snapshots subject to space. Before importing or restoring, export an extra copy to a secure location. A local revision check and storage events protect against stale tabs. If storage fails, the reader warns that work may be temporary and offers export. Private browsing, file relocation or browser cleanup can affect local storage.

## Scheduling policy

The [shared service](../framework/scheduler/review.js) uses calendar days calculated from local date components. A due date remains a day number across 23-hour and 25-hour days. Scheduling is configurable per subject. Default intervals are **1, 3, 7, 14, 30** days for words and **1, 3, 7, 14, 30, 60** for questions. These intervals are transparent product defaults. They are not a measured forgetting curve for a specific learner.

| Event | Consequence |
| --- | --- |
| First question attempt, correct | Start the first delayed interval |
| Wrong answer | Keep the wrong selection and timestamp, reset the delayed streak, make the item due and available for correction |
| Correction | Mark the mistake corrected, schedule the first delayed interval and keep prior failures |
| Correct again before due | Retain the due date and delayed streak |
| Correct on a later due day | Advance a step, count a delayed retrieval and extend the interval |
| Three successful delayed retrievals | Show the mastered state while continuing to schedule later review |
| Related problem | Prefer explicit variants, then related concepts and less-practiced items. Update its own history independently. |

For a new word, the learner first answers blindly. Meaning, term and spelling pass separately. A wrong type is deferred. A passed type stays out of the unfinished learning queue. Without a legitimate distractor only spelling is available. Adding words can unlock missing formats later without losing spelling credit. Review starts with recall. A confidence rating changes the review plan but cannot grant new mastery credit. Uncertain or forgotten words get targeted checks. The numeric keyboard shortcuts, spelling input, feedback and result summary use the same session record as touch controls.

The design applies [retrieval after first success](https://pubmed.ncbi.nlm.nih.gov/18276894/), [the relationship between spacing and the retention interval](https://pubmed.ncbi.nlm.nih.gov/19076480/) and [transfer to new contexts](https://pubmed.ncbi.nlm.nih.gov/20804289/). [Anki's deck options](https://docs.ankiweb.net/manual/deck-options?highlight=FSRS) illustrate configurable review scheduling. This reader uses its own interval ladder. It does not estimate retention probabilities or implement FSRS.

## Same-origin server contract

An offline build never syncs. A hosted build uses a same-origin authenticated service at `/api/progress`. The host owns the datastore, identity, access checks for HTML and every private asset, version retention and backup policy. Keep the deployment single-owner unless the host provides independently partitioned data. Never put credentials in a package or a client bundle.

The header prefix defaults to `X-Learn` and can be set with `distribution.header`. The default envelope format is the platform ID followed by `-backup`. Keep previously assigned transport settings when upgrading a site. Browser revision numbers and server tokens are independent.

| Request | Response |
| --- | --- |
| `GET ?head=1` | JSON with `head` and `at` in milliseconds. Use the string `0` for an empty store. |
| `GET ?history=1` | JSON `versions` array ordered newest first. Each entry has `head` and `at`. The client shows up to five. |
| `GET ?version=<head>` | Raw octet stream with `X-Learn-Format` set to `json` or `gzip` and `X-Learn-Version` set to the requested token |
| `PUT /api/progress` | Octet stream with `X-Learn-Base` and `X-Learn-Format`. Atomically match the base and create a new version. Return JSON with the new `head` and `at`. |

Tokens use 1–128 ASCII letters, digits, underscores or hyphens. Set cache control to no-store. The transport envelope uses `{format, schema: 2, study, previous?}`, where `study` holds schema 3 and `previous` can preserve an original version 1 archive. Gzip is an explicit payload format. Preserve the bytes and avoid a second transparent decode. The client accepts up to 180 MiB expanded and sends up to 64 MiB. Set separate server-side limits.

A stale write returns HTTP 409. The reader pauses synchronization and offers both copies for export. Recheck both the local revision and remote token before accepting a choice. A newer change forces another decision. Authentication errors require reopening the authorized site. Network interruptions leave the device copy available for retry. A version can be downloaded and then imported through the same validation path.

## Compatibility checks

Run `TZ=America/New_York node tests/progress.cjs` and `TZ=Asia/Shanghai node tests/progress.cjs`. Use isolated synthetic records for browser checks. Verify an old snapshot, duplicate tab, first correction, due-day retry, changed word list, removed content, renamed IDs, exam resumption and failed import. For any server adapter, also emulate two devices, concurrent writes, offline edits, version history and recovery. Never test an overwrite against a real learner's store.
