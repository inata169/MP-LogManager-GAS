## 1. Drive storage and search

- [x] 1.1 Implement and distribute the legacy reader, byte-based partitioner, manifest reader, staged writer, migration backup and post-commit cleanup.
- [x] 1.2 Exercise both collections with Japanese text, exact byte boundaries, one oversized record, and an existing multi-megabyte array. Check metadata and order after add, edit and delete.
- [x] 1.3 Inject missing/corrupt parts and write failures. Exercise lock coverage and retries, and verify only complete generations are returned in the mock environment.
- [x] 1.4 Search first and last parts from the normal Tasks and Journal UI, including category, completion and cross-date cases.

## 2. Journal math

- [x] 2.1 Integrate a pinned, offline-capable math renderer through the shared rendering boundary. Preserve editor source, literal code, ordinary Markdown and existing Task behavior.
- [x] 2.2 Verify inline and multiline math, invalid input, mixed Markdown, code, currency, sanitizer fallback, both previews, print and offline reload on mobile and desktop layouts.

## 3. Delivery

- [x] 3.1 Document usage, GAS upgrade, Drive layout, backup and rollback. Update versioned assets, release notes and handover.
- [x] 3.2 Run syntax checks, storage regressions, local browser checks and strict OpenSpec validation.
- [x] 3.3 Verify with authorized GAS and disposable Drive files, confirm the production backups, and compare reads before and after deployment.
- [ ] 3.4 Confirm preview and print on a physical iPhone.
