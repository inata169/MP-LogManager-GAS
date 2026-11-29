## ADDED Requirements

### Requirement: Journal image attachments

The Journal SHALL accept pasted and selected raster images, show the attachments on their owning entry, and persist each image independently from the Journal collection payload.

#### Scenario: Paste or select images
- **WHEN** the user pastes a supported clipboard image in the Journal editor or uses the image picker to choose one or more supported files
- **THEN** the editor shows a thumbnail for each image, allows enlarging or removing individual attachments, and preserves ordinary text paste and existing text.

#### Scenario: Save and reopen
- **WHEN** the user saves an image-only or mixed text and image entry, then opens it on another device using the same GAS deployment
- **THEN** the entry shows its saved images in order and includes them in preview and print. Collection requests carry attachment references and each new image is uploaded once per logical attachment.

#### Scenario: Switch entries during a slow or failed upload
- **WHEN** an upload is pending and the user switches entries or continues editing
- **THEN** the app keeps each submitted image bound to its original entry, reports its save outcome, and supports retrying a failed submission without duplicating images or overwriting the active draft.

#### Scenario: Existing entries and unavailable images
- **WHEN** an existing entry has no attachment field, or an attached image cannot be fetched
- **THEN** the Journal continues to display and edit the text, identifies unavailable attachments and preserves their references on a text-only edit.

#### Scenario: Scope image access and rendering
- **WHEN** the app handles an upload or resolves an attachment reference
- **THEN** GAS accepts only supported raster files within the configured size limits, resolves only this Journal's attachment files, and the browser displays the validated image through its attachment viewer.
