## ADDED Requirements

### Requirement: Automatic partitioning of Drive collections
The GAS backend SHALL read existing Tasks and Journal arrays and automatically partition each collection whose serialized UTF-8 JSON exceeds 2 MiB on save. It SHALL preserve the root file identity, record contents and order.

#### Scenario: First save of a large legacy collection
- **WHEN** a legacy collection exceeds the target on save
- **THEN** GAS preserves the original array as a migration backup and publishes a manifest referencing the complete new collection.

#### Scenario: Byte boundaries and indivisible records
- **WHEN** an array contains multi-byte text and an individual record exceeds the target
- **THEN** each ordinary part fits within the target including JSON framing, and the oversized record occupies one part by itself.

#### Scenario: Edit or delete after splitting
- **WHEN** a user saves an edit or deletion from any part and reloads
- **THEN** the returned collection contains exactly the saved records in order, including unchanged fields on records from other parts.

### Requirement: Consistent multi-file persistence and lookup
The system SHALL expose one complete committed collection to the existing search, filter, edit and manual sync paths.

#### Scenario: Search across all parts
- **WHEN** a user searches Tasks by title or details, or Journal across dates by title or content
- **THEN** matching records from the first through last parts appear subject to the selected view filters.

#### Scenario: Read or write failure
- **WHEN** a referenced part cannot be read or a save fails before the manifest is published
- **THEN** an incomplete collection cannot be displayed as current or used for saving or sync, and the previous committed generation survives a failed save.

#### Scenario: Overlapping reads and writes
- **WHEN** requests overlap or a save is retried
- **THEN** readers observe complete snapshots and never combine parts from different commits or duplicate records on retry.
