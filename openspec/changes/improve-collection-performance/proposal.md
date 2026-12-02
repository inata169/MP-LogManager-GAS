# Change: Improve Tasks and Journal performance

## Why

Tasks and Journal startup reads compete for the same Apps Script lock. Saving a single edited record also recreates every Drive part after the collection has been split.

## What Changes

- Load the initially visible collection first and defer the other request until after its first render, with immediate loading if the user opens the other tab.
- Reuse Drive part files whose serialized contents match, including parts that move to a new position. Publish the complete new manifest before retiring replaced parts.
- Save one record at a time with revision checks, recoverable drafts, and idempotent retries.
- Serve date-scoped and lightweight lists from the index, load details on demand, and validate cached views by snapshot version.
- Move retired files to the Trash after a retention period through owner-run cleanup.

## Impact

- Affected specs: `data-performance`
- Affected code: Web App startup and refresh, GAS sharded storage, GAS import template, storage tests
- Existing full-array GET clients still work with current GAS. After a collection migrates to indexed storage, full-array POST requests are rejected. Upgrade all deployments sharing a Drive root before the first versioned mutation.
