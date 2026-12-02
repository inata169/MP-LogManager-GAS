// Leave both IDs blank to use MP-LogManager-Data, or set each existing Drive file ID.
const FILES = {
  tasks: '',
  journals: ''
};
const DATA_FOLDER = 'MP-LogManager-Data';
const PART_TARGET_BYTES = 2 * 1024 * 1024;
const DRIVE_FORMAT = 'mp-logmanager-parts-v1';
const JOURNAL_IMAGE_MAX_BYTES = 8 * 1024 * 1024;

function doGet(e) {
  const type = e.parameter.type;
  if (type === 'ping') return createResponse({ status: 'ok' });

  try {
    if (type === 'journal_image') return createResponse(readJournalImage(e.parameter.key));
    if (!isCollection(type)) return createResponse({ error: 'Invalid type' });
    return createResponse(withDataLock(() => readCollection(getRoot(type), type)));
  } catch (error) {
    return createResponse({ error: 'File access error: ' + error.message });
  }
}

function doPost(e) {
  try {
    const { type, data } = JSON.parse(e.postData.contents);
    if (type === 'journal_image') return createResponse(writeJournalImage(data));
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

  if (root?.format !== DRIVE_FORMAT || root.collection !== type || root.rootId !== rootId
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
  return manifest.parts.map((part, index) => {
    const file = DriveApp.getFileById(part.id);
    if (file.isTrashed() || file.getName() !== partName(manifest, index, part)) {
      throw new Error('Missing or renamed part ' + (index + 1) + ' for ' + manifest.collection);
    }
    const text = file.getBlob().getDataAsString('UTF-8');
    const records = JSON.parse(text);
    validateRecords(records);
    if (records.length !== part.count) throw new Error('Incorrect part record count for ' + manifest.collection);
    return { file, records, text };
  });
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
