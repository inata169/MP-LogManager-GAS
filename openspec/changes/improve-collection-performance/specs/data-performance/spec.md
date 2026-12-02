## ADDED Requirements

### Requirement: Initial collection load priority
During normal startup the Web App SHALL fetch and display the initially active collection before starting the background fetch of the other collection. The Web App SHALL fetch a collection immediately when the user opens its tab before preloading starts and SHALL share an already pending fetch for that collection.

#### Scenario: Default startup
- **WHEN** the configured Web App opens on Tasks without further interaction
- **THEN** Tasks is requested first and its list appears before the Journal request starts, and the Journal request runs without blocking interaction with Tasks.

#### Scenario: Open Journal while its load is pending
- **WHEN** the user opens the Journal tab before the initial Journal read finishes
- **THEN** Journal indicates that loading is in progress, the Web App shares the pending request if one exists, and Journal search includes all dates after the request succeeds.

### Requirement: Reuse of unchanged Drive parts
The GAS backend SHALL reuse validated Drive parts with byte-identical JSON while replacing a split collection. It SHALL preserve record order, the root file ID, and the migration backup and SHALL read single-file arrays and previously split manifests.

#### Scenario: Save an edited record in a split collection
- **WHEN** a full-array save changes exactly one part without changing the contents of the other parts
- **THEN** GAS creates one new part, publishes the complete manifest, and retires only the replaced part.

#### Scenario: Retry a committed save
- **WHEN** the same split collection is submitted again after its manifest was published
- **THEN** GAS validates the referenced parts and returns success without writing any Drive files.

#### Scenario: Failed save
- **WHEN** saving fails before the new manifest is published
- **THEN** the existing manifest and all its referenced parts remain usable.

### Requirement: Versioned record saves
A compatible Web App SHALL save one record or deletion with the revision that its editor opened. GAS SHALL check that revision under the same lock as publication and commit the referenced part and new revision together. It SHALL preserve unambiguous legacy collection data during migration.

#### Scenario: Two devices edit the same record
- **WHEN** the second device saves against a revision replaced by the first device
- **THEN** the server reports a conflict, the first save remains intact, and the Web App keeps the second device's draft.

#### Scenario: The save succeeded and the response was lost
- **WHEN** the Web App resends the same change and that record or deletion still has the resulting revision
- **THEN** GAS confirms the existing commit without writing another Drive file. A deleted ID stays unavailable for creation even if the original create request is retried.

#### Scenario: Reading an existing collection or using an older client
- **WHEN** the first versioned mutation targets a legacy collection with unique IDs
- **THEN** GAS preserves its complete pre-migration contents, publishes the indexed storage, and keeps full-array reads available. Older full-array writes are rejected once the collection has migrated.

### Requirement: Indexed list and detail reads
The Web App SHALL use the indexed list when available and fetch a full record when its details are requested. Indexed Journal views SHALL request only the selected date. The Web App SHALL include older records in explicit searches across all dates.

#### Scenario: Opening and switching dates in Journal
- **WHEN** the user opens a date with records in indexed storage
- **THEN** GAS serves the list from the manifest and loads the selected entry through its own part. Entries from other dates are excluded from that view.

#### Scenario: Reopening an unchanged collection
- **WHEN** an endpoint-scoped IndexedDB view matches the requested list or date and GAS reports that its snapshot version is current
- **THEN** the browser displays the saved view without downloading the same records again. The cached display stays read-only until a successful GAS check.

### Requirement: Deferred cleanup of retired parts
GAS SHALL exclude Drive trash operations from the successful indexed save path. The owner MAY schedule cleanup to move retired files into the Trash after the retention period.

#### Scenario: Cleaning up after a replacement
- **WHEN** scheduled cleanup processes a retired part
- **THEN** it checks the current manifest, minimum age, and file name. Active parts and migration backups are kept available.
