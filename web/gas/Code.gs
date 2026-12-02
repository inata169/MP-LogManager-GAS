// Leave both IDs blank to use MP-LogManager-Data, or set each existing Drive file ID.
const FILES = {
  tasks: '',
  journals: ''
};
const DATA_FOLDER = 'MP-LogManager-Data';
const PART_TARGET_BYTES = 2 * 1024 * 1024;
const DRIVE_FORMAT = 'mp-logmanager-parts-v1';
const INDEXED_FORMAT = 'mp-logmanager-records-v2';
const RETIRED_PART_DELAY_MS = 7 * 24 * 60 * 60 * 1000;
const JOURNAL_IMAGE_MAX_BYTES = 8 * 1024 * 1024;

function doGet(e) {
  const type = e.parameter.type;
  if (type === 'ping') return createResponse({ status: 'ok' });

  try {
    if (type === 'journal_image') return createResponse(readJournalImage(e.parameter.key));
    if (!isCollection(type)) return createResponse({ error: 'Invalid type' });
    return createResponse(withDataLock(() => {
      const file = getRoot(type);
      if (e.parameter.format === 'record') return readOneRecord(file, type, JSON.parse(e.parameter.id));
      return e.parameter.format === 'records'
        ? readRecordView(file, type, e.parameter.date, e.parameter.known, e.parameter.view === 'list')
        : readCollection(file, type);
    }));
  } catch (error) {
    return createResponse({ error: 'File access error: ' + error.message });
  }
}

function doPost(e) {
  try {
    const { type, data } = JSON.parse(e.postData.contents);
    if (type === 'journal_image') return createResponse(writeJournalImage(data));
    if (type === 'collection_record') {
      if (!isCollection(data?.collection)) throw new Error('Invalid collection.');
      return createResponse(withDataLock(() => mutateRecord(getRoot(data.collection), data)));
    }
    if (isCollection(type)) {
      withDataLock(() => saveCollection(getRoot(type), type, data));
      return createResponse({ status: 'success' });
    }
    if (type === 'sync_calendar' && typeof syncCalendar === 'function') return createResponse(syncCalendar(data));
    if (type === 'sync_gtasks' && typeof syncGTasks === 'function') return createResponse(syncGTasks(data));
    return createResponse({ error: 'Invalid type' });
  } catch (error) {
    return createResponse({ error: 'Post error: ' + error.message });
  }
}

function journalImageName(key) {
  if (typeof key !== 'string' || !/^[0-9a-f]{32}$/.test(key)) throw new Error('Invalid Journal image key.');
  return key;
}

function journalImageFolder(create) {
  const root = getRoot('journals');
  const parents = root.getParents();
  if (!parents.hasNext()) throw new Error('The Journal data file must belong to a Drive folder.');
  const parent = parents.next();
  const name = 'journals.images-' + root.getId();
  const folders = parent.getFoldersByName(name);
  const folder = folders.hasNext() ? folders.next() : null;
  if (folders.hasNext()) throw new Error('Multiple Journal image folders.');
  return folder || (create ? parent.createFolder(name) : null);
}

function findJournalImage(folder, name) {
  if (!folder) return null;
  const files = folder.getFilesByName(name);
  const file = files.hasNext() ? files.next() : null;
  if (files.hasNext()) throw new Error('Multiple files for this Journal image.');
  return file;
}

function validateJournalImage(bytes, mime) {
  const matches = (offset, signature) => signature.every((byte, index) =>
    offset + index < bytes.length && (bytes[offset + index] & 255) === byte);
  const valid = (mime === 'image/png' && matches(0, [137, 80, 78, 71, 13, 10, 26, 10]))
    || (mime === 'image/jpeg' && matches(0, [255, 216, 255]))
    || (mime === 'image/webp' && matches(0, [82, 73, 70, 70]) && matches(8, [87, 69, 66, 80]));
  if (!valid || bytes.length > JOURNAL_IMAGE_MAX_BYTES) throw new Error('Unsupported Journal image.');
}

function writeJournalImage(data) {
  const name = journalImageName(data?.key);
  const { mime, base64 } = data;
  if (typeof base64 !== 'string' || !base64 || base64.length % 4 !== 0
      || base64.length > Math.ceil(JOURNAL_IMAGE_MAX_BYTES / 3) * 4
      || /[^a-zA-Z0-9+/=]/.test(base64)) throw new Error('Invalid Journal image data.');
  const bytes = Utilities.base64Decode(base64);
  validateJournalImage(bytes, mime);

  return withDataLock(() => {
    const folder = journalImageFolder(true);
    const existing = findJournalImage(folder, name);
    if (!existing) {
      folder.createFile(Utilities.newBlob(bytes, mime, name));
    } else if (existing.getMimeType() !== mime || existing.getSize() !== bytes.length
        || Utilities.base64Encode(existing.getBlob().getBytes()) !== base64) {
      throw new Error('Journal image key already in use.');
    }
    return { status: 'success', key: name };
  });
}

function readJournalImage(key) {
  const name = journalImageName(key);
  const file = withDataLock(() => findJournalImage(journalImageFolder(false), name));
  if (!file || file.isTrashed() || file.getSize() > JOURNAL_IMAGE_MAX_BYTES) throw new Error('Journal image unavailable.');
  const mime = file.getMimeType();
  const bytes = file.getBlob().getBytes();
  validateJournalImage(bytes, mime);
  return { key: name, mime, base64: Utilities.base64Encode(bytes) };
}

function isCollection(type) {
  return type === 'tasks' || type === 'journals';
}

function withDataLock(operation) {
  const lock = LockService.getScriptLock();
  lock.waitLock(5000);
  try {
    return operation();
  } finally {
    lock.releaseLock();
  }
}

function getRoot(type) {
  if (FILES[type]) {
    const file = DriveApp.getFileById(FILES[type]);
    if (file.isTrashed()) throw new Error('Data file is in the Trash: ' + type);
    return file;
  }
  const folders = DriveApp.getFoldersByName(DATA_FOLDER);
  const folder = folders.hasNext() ? folders.next() : DriveApp.createFolder(DATA_FOLDER);
  if (folders.hasNext()) throw new Error('Multiple data folders. Set the file IDs in FILES.');
  const name = type + '.json';
  const files = folder.getFilesByName(name);
  const file = files.hasNext() ? files.next() : folder.createFile(name, '[]', 'application/json');
  if (files.hasNext()) throw new Error('Multiple data files. Set the file ID for ' + type);
  return file;
}

function validateRecords(records) {
  if (!Array.isArray(records) || !records.every(record => record && typeof record === 'object' && !Array.isArray(record))) {
    throw new Error('Expected a JSON array of records.');
  }
}

function parseRoot(text, type, rootId) {
  const root = JSON.parse(text);
  if (Array.isArray(root)) {
    validateRecords(root);
    return root;
  }

  if (![DRIVE_FORMAT, INDEXED_FORMAT].includes(root?.format) || root.collection !== type || root.rootId !== rootId
      || !isGeneration(root.generation)
      || !Array.isArray(root.parts) || !Number.isSafeInteger(root.count) || root.count < 0) {
    throw new Error('Invalid storage manifest for ' + type);
  }
  const ids = new Set([rootId]);
  let count = 0;
  for (const part of root.parts) {
    if (typeof part?.id !== 'string' || !/^[\w-]+$/.test(part.id) || ids.has(part.id)
        || !Number.isSafeInteger(part.count) || part.count <= 0) {
      throw new Error('Invalid storage part reference for ' + type);
    }
    if ((part.generation !== undefined || part.number !== undefined)
        && (!isGeneration(part.generation) || !Number.isSafeInteger(part.number) || part.number < 1)) {
      throw new Error('Invalid storage part origin for ' + type);
    }
    ids.add(part.id);
    count += part.count;
  }
  if (count !== root.count) throw new Error('Invalid record count for ' + type);
  if (root.format === INDEXED_FORMAT) validateRecordIndex(root);
  return root;
}

function isGeneration(value) {
  return typeof value === 'string' && /^[a-f0-9-]{36}$/i.test(value);
}

function partName(manifest, index, part) {
  return manifest.collection + '.part-' + manifest.rootId + '-' +
    (part?.generation ?? manifest.generation) + '-' + String(part?.number ?? index + 1).padStart(4, '0') + '.json';
}

function readCollection(rootFile, type) {
  const root = parseRoot(rootFile.getBlob().getDataAsString('UTF-8'), type, rootFile.getId());
  if (Array.isArray(root)) return root;
  return readParts(root).flatMap(part => part.records);
}

function readParts(manifest) {
  return manifest.parts.map((part, index) => readPart(manifest, index));
}

function readPart(manifest, index) {
  const part = manifest.parts[index];
  const file = DriveApp.getFileById(part.id);
  if (file.isTrashed() || file.getName() !== partName(manifest, index, part)) {
    throw new Error('Missing or renamed part ' + (index + 1) + ' for ' + manifest.collection);
  }
  const text = file.getBlob().getDataAsString('UTF-8');
  const records = JSON.parse(text);
  validateRecords(records);
  if (records.length !== part.count) throw new Error('Incorrect part record count for ' + manifest.collection);
  if (manifest.format === INDEXED_FORMAT && records.some((record, position) =>
    record.id !== part.rows[position].id || recordHash(record) !== part.rows[position].hash
    || (typeof record.date === 'string' ? record.date : null) !== part.rows[position].date)) {
    throw new Error('Storage records do not match the committed index.');
  }
  return { file, records, text };
}

// JSON.stringify escapes lone surrogates. for...of counts supplementary characters once.
function utf8Length(text) {
  let bytes = 0;
  for (const character of text) {
    const codePoint = character.codePointAt(0);
    bytes += codePoint < 0x80 ? 1 : codePoint < 0x800 ? 2 : codePoint < 0x10000 ? 3 : 4;
  }
  return bytes;
}

function partitionRecords(records) {
  const parts = [];
  let entries = [];
  let bytes = 2;
  for (const record of records) {
    const json = JSON.stringify(record);
    const recordBytes = utf8Length(json);
    if (entries.length && bytes + 1 + recordBytes > PART_TARGET_BYTES) {
      parts.push({ entries, bytes });
      entries = [];
      bytes = 2;
    }
    bytes += recordBytes + (entries.length ? 1 : 0);
    entries.push(json);
  }
  if (entries.length) parts.push({ entries, bytes });
  return parts;
}

function saveCollection(rootFile, type, records) {
  validateRecords(records);
  const rootId = rootFile.getId();
  const previousText = rootFile.getBlob().getDataAsString('UTF-8');
  const previous = parseRoot(previousText, type, rootId);
  if (previous.format === INDEXED_FORMAT) throw new Error('Update the Web App to save this collection.');
  const legacy = Array.isArray(previous);
  const parts = partitionRecords(records);
  if (legacy && (parts.length === 0 || (parts.length === 1 && parts[0].bytes <= PART_TARGET_BYTES))) {
    rootFile.setContent('[' + (parts[0]?.entries.join(',') || '') + ']');
    return;
  }

  // Validate the committed snapshot before staging any replacement files.
  const available = new Map();
  const obsolete = new Set();
  if (!legacy) {
    const stored = readParts(previous);
    for (let index = stored.length - 1; index >= 0; index--) {
      const { file, text } = stored[index];
      const ref = previous.parts[index];
      if (!available.has(text)) available.set(text, []);
      available.get(text).push({
        file,
        ref: { ...ref, generation: ref.generation ?? previous.generation, number: ref.number ?? index + 1 }
      });
      obsolete.add(file);
    }
  }

  const plan = parts.map(part => {
    const text = '[' + part.entries.join(',') + ']';
    const reused = available.get(text)?.pop();
    if (reused) obsolete.delete(reused.file);
    return { text, count: part.entries.length, reused };
  });
  if (!legacy && plan.length === previous.parts.length
      && plan.every((part, index) => part.reused?.ref.id === previous.parts[index].id)) return;

  const parents = rootFile.getParents();
  if (!parents.hasNext()) throw new Error('The data file must belong to a Drive folder.');
  const folder = parents.next();
  const manifest = {
    format: DRIVE_FORMAT,
    collection: type,
    rootId,
    generation: Utilities.getUuid(),
    count: records.length,
    parts: []
  };
  const staged = [];
  try {
    for (const [index, part] of plan.entries()) {
      if (part.reused) {
        manifest.parts.push(part.reused.ref);
        continue;
      }
      const file = createJsonFile(folder, partName(manifest, index), part.text);
      staged.push(file);
      manifest.parts.push({ id: file.getId(), count: part.count });
    }
    if (legacy) {
      createJsonFile(folder, type + '.pre-split-' + manifest.generation + '.json', previousText);
    }
  } catch (error) {
    trashParts(staged);
    throw error;
  }

  // If Drive throws while publishing, keep both generations because commitment is uncertain.
  rootFile.setContent(JSON.stringify(manifest));
  trashParts(obsolete);
}

function validRecordId(id) {
  return Number.isSafeInteger(id) || (typeof id === 'string' && id.length > 0 && id.length <= 160);
}

function validRevision(revision) {
  return typeof revision === 'string' && /^[a-f0-9]{64}$/.test(revision);
}

function recordHash(value) {
  const json = JSON.stringify(value, (_, entry) => entry && typeof entry === 'object' && !Array.isArray(entry)
    ? Object.fromEntries(Object.keys(entry).sort().map(key => [key, entry[key]])) : entry);
  return Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, json, Utilities.Charset.UTF_8)
    .map(byte => (byte & 255).toString(16).padStart(2, '0')).join('');
}

function canIndex(records) {
  return records.every(record => validRecordId(record.id)) && new Set(records.map(record => record.id)).size === records.length;
}

function recordRow(record, revision, collection) {
  const hash = recordHash(record);
  const summary = { id: record.id, title: record.title };
  if (collection === 'journals') {
    summary.date = record.date;
    summary.preview = typeof record.content === 'string' ? record.content.slice(0, 50) : '';
    summary.imageCount = Array.isArray(record.imageIds) ? record.imageIds.length : 0;
  } else {
    for (const key of ['category', 'priority', 'status', 'due_date', 'created_at', 'completed_at', 'sync_calendar']) {
      summary[key] = record[key];
    }
    summary.hasDetails = Boolean(record.details);
  }
  return { id: record.id, hash, revision: revision ?? hash, date: typeof record.date === 'string' ? record.date : null, summary };
}

function validateRecordIndex(manifest) {
  const ids = new Set();
  if (!Array.isArray(manifest.deleted) || !Array.isArray(manifest.retired)) throw new Error('Invalid record metadata.');
  for (const part of manifest.parts) {
    if (!Array.isArray(part.rows) || part.rows.length !== part.count) throw new Error('Invalid record index.');
    for (const row of part.rows) {
      if (!validRecordId(row?.id) || ids.has(row.id) || !validRevision(row.revision) || !validRevision(row.hash)
          || (row.date !== null && typeof row.date !== 'string') || row.summary?.id !== row.id) throw new Error('Invalid record index row.');
      ids.add(row.id);
    }
  }
  for (const row of manifest.deleted) {
    if (!validRecordId(row?.id) || ids.has(row.id) || !validRevision(row.revision)) throw new Error('Invalid deletion index row.');
    ids.add(row.id);
  }
  const files = new Set([manifest.rootId, ...manifest.parts.map(part => part.id)]);
  for (const part of manifest.retired) {
    if (typeof part?.id !== 'string' || !/^[\w-]+$/.test(part.id) || files.has(part.id)
        || !isGeneration(part.generation) || !Number.isSafeInteger(part.number) || part.number < 1
        || !Number.isSafeInteger(part.retiredAt) || part.retiredAt < 0) throw new Error('Invalid retired part.');
    files.add(part.id);
  }
}

function readRecordView(file, type, date, known, list = false) {
  if (date !== undefined && (type !== 'journals' || !/^\d{4}-\d{2}-\d{2}$/.test(date))) throw new Error('Invalid Journal date.');
  const root = parseRoot(file.getBlob().getDataAsString('UTF-8'), type, file.getId());
  const snapshot = root.format === INDEXED_FORMAT ? root.generation : null;
  if (snapshot && snapshot === known) return { format: 'records', date: date ?? null, snapshot, unchanged: true };
  let records;
  let rows;
  if (root.format === INDEXED_FORMAT) {
    records = [];
    rows = [];
    root.parts.forEach((part, index) => {
      if (date && !part.rows.some(row => row.date === date)) return;
      if (!list) for (const record of readPart(root, index).records) records.push(record);
      for (const row of part.rows) rows.push(row);
    });
  } else {
    records = Array.isArray(root) ? root : readParts(root).flatMap(part => part.records);
    if (!canIndex(records)) return records;
    const dated = date ? records.filter(record => record.date === date) : records;
    rows = dated.map(record => recordRow(record, undefined, type));
    list = false;
  }
  const visibleRows = rows.filter(row => !date || row.date === date);
  return {
    format: 'records',
    date: date ?? null,
    snapshot,
    list,
    records: list ? visibleRows.map(row => row.summary) : records.filter(record => !date || record.date === date),
    revisions: visibleRows.map(row => [row.id, row.revision])
  };
}

function readOneRecord(file, type, id) {
  if (!validRecordId(id)) throw new Error('Invalid record ID.');
  const root = parseRoot(file.getBlob().getDataAsString('UTF-8'), type, file.getId());
  if (root.format !== INDEXED_FORMAT) throw new Error('Refresh the collection first.');
  const index = root.parts.findIndex(part => part.rows.some(row => row.id === id));
  if (index < 0) return { status: 'missing' };
  const row = root.parts[index].rows.find(row => row.id === id);
  return { status: 'success', revision: row.revision, record: readPart(root, index).records.find(record => record.id === id) };
}

function mutateRecord(file, { collection, id, expected, record }) {
  if (!validRecordId(id) || !(expected === null || validRevision(expected)) ||
      (record === null ? expected === null : (!record || Array.isArray(record) || record.id !== id))) {
    throw new Error('Invalid record change.');
  }
  const previousText = file.getBlob().getDataAsString('UTF-8');
  const previous = parseRoot(previousText, collection, file.getId());
  const indexed = previous.format === INDEXED_FORMAT;
  const all = indexed ? null : (Array.isArray(previous) ? previous : readParts(previous).flatMap(part => part.records));
  if (!indexed && !canIndex(all)) throw new Error('Record IDs must be unique before enabling record saves.');

  const existingIndex = indexed ? previous.parts.findIndex(part => part.rows.some(row => row.id === id)) : -1;
  const existingPart = existingIndex < 0 ? null : previous.parts[existingIndex];
  const legacyRecord = all?.find(item => item.id === id);
  const current = existingPart?.rows.find(row => row.id === id) ?? (legacyRecord ? recordRow(legacyRecord, undefined, collection) : undefined);
  const deleted = indexed ? previous.deleted.find(row => row.id === id) : undefined;
  const revision = recordHash({ id, expected, record });
  if ((current ?? deleted)?.revision === revision) {
    if (existingPart) readPart(previous, existingIndex);
    return { status: 'success', revision };
  }
  if (deleted || (current?.revision ?? null) !== expected) return { status: 'conflict' };

  const backup = indexed ? null : (Array.isArray(previous) ? previousText : JSON.stringify(all));
  const partIndex = indexed && !current ? previous.parts.length - 1 : existingIndex;
  const part = partIndex < 0 ? null : previous.parts[partIndex];
  const stored = part ? readPart(previous, partIndex) : null;
  const records = all ?? stored?.records ?? [];
  const previousCount = indexed ? previous.count : records.length;
  const position = records.findIndex(item => item.id === id);
  if (position < 0) records.push(record);
  else if (record === null) records.splice(position, 1);
  else records[position] = record;

  const manifest = {
    format: INDEXED_FORMAT, collection, rootId: file.getId(), generation: Utilities.getUuid(),
    count: previousCount + (position < 0 ? 1 : record === null ? -1 : 0),
    parts: indexed ? previous.parts.slice() : [],
    deleted: indexed ? previous.deleted.slice() : [],
    retired: indexed ? previous.retired.slice() : []
  };
  if (record === null) manifest.deleted.push({ id, revision });
  const oldRows = new Map(part?.rows.map(row => [row.id, row]));
  const rows = new Map(records.map(item => [item.id, item.id === id ? recordRow(item, revision, collection)
    : oldRows.get(item.id) ?? recordRow(item, undefined, collection)]));
  const parents = file.getParents();
  if (!parents.hasNext()) throw new Error('The data file must belong to a Drive folder.');
  const folder = parents.next();
  const start = partIndex < 0 ? manifest.parts.length : partIndex;
  const staged = [];
  try {
    if (!indexed) createJsonFile(folder, collection + '.pre-records-' + manifest.generation + '.json', backup);
    let offset = 0;
    const refs = partitionRecords(records).map((chunk, index) => {
      const number = start + index + 1;
      const partFile = createJsonFile(folder, partName(manifest, number - 1), '[' + chunk.entries.join(',') + ']');
      staged.push(partFile);
      const count = chunk.entries.length;
      const chunkRows = records.slice(offset, offset + count).map(item => rows.get(item.id));
      offset += count;
      return { id: partFile.getId(), count, generation: manifest.generation, number, rows: chunkRows };
    });
    manifest.parts.splice(start, part ? 1 : 0, ...refs);
  } catch (error) {
    trashParts(staged);
    throw error;
  }
  const retire = (ref, index) => ({ id: ref.id, generation: ref.generation ?? previous.generation,
    number: ref.number ?? index + 1, retiredAt: Date.now() });
  if (part) manifest.retired.push(retire(part, partIndex));
  if (!indexed && !Array.isArray(previous)) manifest.retired.push(...previous.parts.map(retire));
  // Publish once, leaving old parts recoverable even if the response is lost.
  file.setContent(JSON.stringify(manifest));
  return { status: 'success', revision };
}

// Run as the owner, optionally using a time-driven trigger.
function cleanupRetiredCollectionParts() {
  withDataLock(() => {
    for (const collection of ['tasks', 'journals']) {
      const file = getRoot(collection);
      const manifest = parseRoot(file.getBlob().getDataAsString('UTF-8'), collection, file.getId());
      if (manifest.format !== INDEXED_FORMAT) continue;
      const cutoff = Date.now() - RETIRED_PART_DELAY_MS;
      const remaining = [];
      let attempted = 0;
      for (const part of manifest.retired) {
        if (part.retiredAt > cutoff || attempted >= 10) {
          remaining.push(part);
          continue;
        }
        attempted++;
        try {
          const retired = DriveApp.getFileById(part.id);
          if (retired.getName() !== partName(manifest, 0, part)) throw new Error('Unexpected retired part name.');
          if (!retired.isTrashed()) retired.setTrashed(true);
        } catch (error) {
          console.warn('Retired part cleanup failed: ' + error.message);
          remaining.push(part);
        }
      }
      if (remaining.length !== manifest.retired.length) {
        manifest.retired = remaining;
        file.setContent(JSON.stringify(manifest));
      }
    }
  });
}

function createJsonFile(folder, name, text) {
  return folder.createFile(Utilities.newBlob(text, 'application/json', name));
}

function trashParts(files) {
  for (const file of files) {
    try {
      file.setTrashed(true);
    } catch (error) {
      console.warn('Storage part cleanup failed: ' + error.message);
    }
  }
}

function testAuth() {
  withDataLock(() => ['tasks', 'journals'].forEach(type => readCollection(getRoot(type), type)));
  if (typeof testSyncAuth === 'function') testSyncAuth();
  Logger.log('Authorization Success!');
}

function createResponse(data) {
  return ContentService.createTextOutput(JSON.stringify(data)).setMimeType(ContentService.MimeType.JSON);
}
