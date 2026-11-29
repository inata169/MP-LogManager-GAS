# Design

## Journal editor and drafts

Use an optional ordered array of opaque attachment references on each Journal record. Treat an absent array as empty and preserve unknown fields on edits. Render thumbnails as application-owned controls beside the Markdown editor. Use the same attachment order in preview and print. Ordinary text paste and the existing Markdown renderer keep their current behavior. Support an image-only note.

Recognize image files from clipboard paste events within the Journal editor and from a labelled image file input. Start with PNG, JPEG and WebP. Show the thumbnail immediately, support keyboard removal and an enlarged view, and give clear feedback for an unsupported image or a file that exceeds the upload budget.

Tie staged images to the editor draft key. Keep pending image blobs in deployment-scoped IndexedDB so a failed save can be retried after reloading. Expose a local storage failure to the user while the original file is still available in memory. A save captures the selected attachments and text at the moment of the click.

## Persistence and display

Use additive GAS image operations and a dedicated folder belonging to the active Journal root in both folder and explicit file-ID modes. Resolve requests by attachment key inside that folder. Validate the key, size, media type and file signature at the boundary. Keep the existing Drive sharing settings. Serve validated raster bytes through the configured GAS endpoint and display them using local object URLs. Revoke unused object URLs.

Use a stable per-image upload key and make retries idempotent. Confirm new uploads before committing the Journal snapshot. A failed or unreadable upload leaves the entry recoverable. Removing an attachment updates the note's references on its next save. Retain backing files for earlier backups and describe this retention in the storage guide.

Load images for the current entry on demand. Disregard late results for a different entry or deployment. Wait for images to finish loading before opening print, and identify any image that could not be loaded. Keep the text usable when the network or image service is unavailable.
