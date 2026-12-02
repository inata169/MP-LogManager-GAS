# Change: Improve Tasks and Journal performance

## Why

Tasks and Journal startup reads compete for the same Apps Script lock. Saving a single edited record also recreates every Drive part after the collection has been split.

## What Changes

- Load the initially visible collection first and defer the other request until after its first render, with immediate loading if the user opens the other tab.
- Reuse Drive part files whose serialized contents match, including parts that move to a new position. Publish the complete new manifest before retiring replaced parts.
- Measure the first visible list and one-record save on synthetic unsplit and split collections. Specify the next differential-save step and use live measurements to prioritize Journal range reads or IndexedDB startup caching.

## Impact

- Affected specs: `data-performance`
- Affected code: Web App startup and refresh, GAS sharded storage, GAS import template, storage tests
- Existing full-array GET and POST clients continue to use the same API. GAS must be upgraded on all deployments sharing the files before the first save that reuses a part. Older GAS builds cannot read a manifest referencing parts created by earlier saves.
