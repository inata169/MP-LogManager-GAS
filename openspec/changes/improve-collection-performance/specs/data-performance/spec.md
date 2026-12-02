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
