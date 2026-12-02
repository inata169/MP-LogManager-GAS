## 1. Implementation

- [x] Request the initially active view first and preload the other collection after rendering.
- [x] Share pending reads, keep background loads nonblocking, and preserve full-collection search.
- [x] Reuse identical validated Drive parts and update the import template.
- [x] Design record-level saving with concurrent-update detection and idempotent retries.
- [x] Implement versioned record saves, stable IDs for creates, and draft recovery.
- [x] Implement indexed lists, selected Journal dates, detail reads, and complete search on demand.
- [x] Add IndexedDB snapshot validation and owner-run cleanup of retired parts.

## 2. Verification and delivery

- [x] Verify legacy arrays, previous manifests, migration backup, multipart edits, and retry in the Drive mock.
- [x] Compare first-list and one-record save times in Chromium using synthetic data.
- [x] Verify record conflicts, retries, unchanged snapshots, and date and detail reads using synthetic data.
- [ ] Measure live Apps Script and Drive timings on a disposable deployment and verify the physical iPhone flow.
- [ ] Coordinate upgrades of deployments that use the same Drive roots before releasing.
