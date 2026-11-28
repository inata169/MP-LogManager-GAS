# Design

## Journal rendering

Recognize math while tokenizing Journal Markdown, before Markdown formatting can consume TeX escapes and underscores. Support inline and multi-line display math while respecting code spans, code blocks, escaped delimiters and ordinary currency. Reuse one Journal rendering path for both EasyMDE preview modes and printing. Keep the Markdown as the source of truth.

Use a pinned, locally served KaTeX distribution with trusted commands disabled and bounded expansion. Generate MathML from recognized TeX for native browser display. Keep generated math isolated from raw Markdown HTML so user-authored MathML, SVG, styles and active content still go through the existing HTML-only policy. Fall back to the original formula on parse errors. Cache the required runtime assets for offline preview and print once the app is installed. [KaTeX options](https://katex.org/docs/options.html)

## Drive storage

Resolve the existing root file for each collection by the configured file ID or existing setup folder. Its identity stays stable. A root holding a JSON array is a legacy or small collection. On a save above the byte target, write new part files alongside the root, then publish a small versioned manifest into that root in one update. The manifest identifies the collection and references the parts in record order by Drive ID and count. Keep one backup of the original array on migration. Subsequent saves keep the manifest representation, including after deletions.

Measure the UTF-8 size of the actual JSON array, including brackets, commas, escapes and multi-byte characters. Each part contains complete records. Preserve IDs, order and unknown fields. An exceptionally large record can occupy one oversize part. If Drive rejects it, keep the last committed data and report the error.

Serialize reads and commits with a GAS script lock. Validate the root and all referenced parts before accepting a sharded snapshot. Stage replacement parts before publishing. Cleanup may trash only obsolete parts belonging to this collection after publication. On a failed staging operation discard only files known to belong to that attempt. Keep unreferenced files if the commit outcome is uncertain. Never infer membership from a name prefix or a folder listing. A missing or malformed part fails the entire read. Preserve the existing complete-array GET and POST interfaces. A lock serializes commits but full-snapshot saves from stale devices still require coordination by the user. [Apps Script LockService](https://developers.google.com/apps-script/reference/lock/lock-service)

## Deployment and recovery

Distribute the same storage logic through the file-ID template and both documented setup paths. Upgrade every GAS deployment that writes to a shared root before enabling splitting. Document backup/restore for both layouts, including how to reconstruct a legacy array from the current manifest if reverting GAS. Verify using disposable test files before changing live Drive data.
