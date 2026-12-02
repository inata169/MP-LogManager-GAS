const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const { readFileSync } = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');

const gasSource = readFileSync(path.join(__dirname, '../gas/Code.gs'), 'utf8');
const template = JSON.parse(readFileSync(path.join(__dirname, '../gas-api-template.json'), 'utf8'));
const limit = 2 * 1024 * 1024;

function createDrive(source = gasSource) {
    const files = new Map();
    const failures = { create: 0, publish: false, cleanup: false };
    const calls = { read: 0, create: 0, publish: 0, trash: 0 };
    let held = false;
    let folderExists = false;
    let sequence = 0;

    const iterator = items => {
        let index = 0;
        return { hasNext: () => index < items.length, next: () => items[index++] };
    };
    function makeFolder() {
        const children = new Map();
        const folder = {
            getFoldersByName(name) { return iterator(children.has(name) ? [children.get(name)] : []); },
            createFolder(name) {
                const child = makeFolder();
                children.set(name, child);
                return child;
            },
            getFilesByName(name) {
                return iterator([...files.values()].filter(file => file.folder === folder && file.name === name && !file.trashed));
            },
            createFile(blobOrName, text) {
                assert.equal(held, true);
                calls.create++;
                if (failures.create && --failures.create === 0) throw new Error('injected Drive create failure');
                const blob = typeof blobOrName === 'string' ? { name: blobOrName, text } : blobOrName;
                const file = {
                    id: String(++sequence),
                    name: blob.name,
                    text: blob.text,
                    folder,
                    mime: blob.type,
                    trashed: false,
                    getId() { return this.id; },
                    getName() { return this.name; },
                    isTrashed() { return this.trashed; },
                    getParents() { return iterator([folder]); },
                    getSize() { return Buffer.byteLength(this.text); },
                    getMimeType() { return this.mime; },
                    getBlob() {
                        calls.read++;
                        return { getDataAsString: () => this.text, getBytes: () => this.text };
                    },
                    setContent(next) {
                        assert.equal(held, true);
                        calls.publish++;
                        if (failures.publish) throw new Error('injected manifest publish failure');
                        this.text = next;
                        if (failures.publishAfterWrite) throw new Error('injected lost publish confirmation');
                    },
                    setTrashed(value) {
                        assert.equal(held, true);
                        calls.trash++;
                        if (failures.cleanup) throw new Error('injected cleanup failure');
                        this.trashed = value;
                    }
                };
                files.set(file.id, file);
                return file;
            }
        };
        return folder;
    }
    const folder = makeFolder();
    const context = vm.createContext({
        console: { warn() {} },
        ContentService: { createTextOutput: text => ({ setMimeType: () => text }), MimeType: { JSON: 'json' } },
        DriveApp: {
            createFolder() { folderExists = true; return folder; },
            getFoldersByName() { return iterator(folderExists ? [folder] : []); },
            getFileById(id) {
                assert.equal(held, true);
                if (!files.has(id)) throw new Error('file not found');
                return files.get(id);
            }
        },
        Utilities: {
            getUuid: randomUUID,
            newBlob: (text, type, name) => ({ text, type, name }),
            base64Decode: data => Buffer.from(data, 'base64'),
            base64Encode: data => Buffer.from(data).toString('base64')
        },
        LockService: {
            getScriptLock: () => ({
                waitLock() { assert.equal(held, false); held = true; },
                releaseLock() { assert.equal(held, true); held = false; }
            })
        }
    });
    vm.runInContext(source, context);
    return {
        calls,
        failures,
        files,
        get: (type, key) => JSON.parse(context.doGet({ parameter: { type, key } })),
        save: (type, data) => JSON.parse(context.doPost({ postData: { contents: JSON.stringify({ type, data }) } })),
        root: type => [...files.values()].find(file => file.name === type + '.json'),
        useId(type, id) { vm.runInContext('FILES[' + JSON.stringify(type) + '] = ' + JSON.stringify(id), context); }
    };
}

function largeRecords() {
    return [
        { id: 1, title: 'First search marker', content: '線量😀「\\」'.repeat(83333) },
        { id: 2, title: 'Last search marker', content: '日本語と改行\n'.repeat(46000), extra: { preserved: true } }
    ];
}

test('import template uses the same source as the setup guide', () => {
    assert.equal(template.files.find(file => file.type === 'server_js').source, gasSource);
    assert.equal(template.files.find(file => file.name === 'Sync').source,
        readFileSync(path.join(__dirname, '../gas/Sync.gs'), 'utf8'));
});

for (const type of ['tasks', 'journals']) {
    test(type + ' migrates a 2.5 MB legacy array in both folder and file-ID mode', () => {
        const drive = createDrive();
        assert.deepEqual(drive.get(type), []);
        const root = drive.root(type);
        const legacy = largeRecords();
        const original = JSON.stringify(legacy, null, 2);
        assert.ok(Buffer.byteLength(original) > 2.4e6 && Buffer.byteLength(original) < 2.7e6);
        root.text = original;
        if (type === 'journals') drive.useId(type, root.id);
        assert.deepEqual(drive.get(type), legacy);
        assert.deepEqual(drive.save(type, legacy), { status: 'success' });
        const manifest = JSON.parse(root.text);
        assert.equal(manifest.rootId, root.id);
        assert.equal(manifest.parts.length, 2);
        assert.ok([...drive.files.values()].some(file => file.name.includes('.pre-split-') && file.text === original));
        for (const part of manifest.parts) {
            assert.ok(Buffer.byteLength(drive.files.get(part.id).text) <= limit);
        }
        assert.deepEqual(drive.get(type), legacy);
        const revised = [{ ...legacy[1], title: 'Updated from last part' }];
        assert.deepEqual(drive.save(type, revised), { status: 'success' });
        assert.deepEqual(drive.get(type), revised);
        assert.ok(manifest.parts.every(part => drive.files.get(part.id).trashed));
        assert.deepEqual(drive.save(type, []), { status: 'success' });
        assert.deepEqual(drive.get(type), []);
    });
}

test('checks the exact byte boundary and isolates a single larger record', () => {
    const drive = createDrive();
    const record = { id: 1, content: '漢😀\\\n' };
    record.content += 'x'.repeat(limit - Buffer.byteLength(JSON.stringify([record])));
    assert.deepEqual(drive.save('tasks', [record]), { status: 'success' });
    const root = drive.root('tasks');
    assert.equal(Buffer.byteLength(root.text), limit);
    record.content += 'x';
    const records = [{ id: 2 }, record, { id: 3 }];
    assert.deepEqual(drive.save('tasks', records), { status: 'success' });
    const parts = JSON.parse(root.text).parts;
    assert.equal(parts.length, 3);
    assert.equal(Buffer.byteLength(drive.files.get(parts[1].id).text), limit + 1);
    assert.deepEqual(drive.get('tasks'), records);
});

test('keeps the committed generation when staging, publishing or cleanup fail', () => {
    const drive = createDrive();
    const records = largeRecords();
    assert.deepEqual(drive.save('journals', records), { status: 'success' });
    const root = drive.root('journals');
    const committed = root.text;
    const next = records.map(record => ({ ...record, title: 'Edited ' + record.id }));
    drive.failures.create = 2;
    assert.match(drive.save('journals', next).error, /create failure/);
    assert.equal(root.text, committed);
    drive.failures.publish = true;
    assert.match(drive.save('journals', next).error, /publish failure/);
    assert.deepEqual(drive.get('journals'), records);
    drive.failures.publish = false;
    drive.failures.cleanup = true;
    assert.deepEqual(drive.save('journals', next), { status: 'success' });
    assert.deepEqual(drive.save('journals', next), { status: 'success' });
    assert.deepEqual(drive.get('journals'), next);
});

test('reuses unchanged and moved parts, with no Drive mutations on an identical retry', () => {
    const drive = createDrive();
    const records = [1, 2, 3].map(id => ({ id, content: String(id).repeat(1100000) }));
    assert.deepEqual(drive.save('tasks', records), { status: 'success' });
    const root = drive.root('tasks');
    const original = JSON.parse(root.text).parts;
    const revised = [{ ...records[2], title: 'Edited' }, records[0], records[1]];
    Object.assign(drive.calls, { read: 0, create: 0, publish: 0, trash: 0 });
    assert.deepEqual(drive.save('tasks', revised), { status: 'success' });
    assert.deepEqual(drive.calls, { read: 4, create: 1, publish: 1, trash: 1 });
    assert.deepEqual(JSON.parse(root.text).parts.slice(1).map(part => part.id), original.slice(0, 2).map(part => part.id));
    assert.ok(drive.files.get(original[2].id).trashed);
    assert.ok(original.slice(0, 2).every(part => !drive.files.get(part.id).trashed));
    assert.deepEqual(drive.get('tasks'), revised);

    const committed = root.text;
    Object.assign(drive.calls, { read: 0, create: 0, publish: 0, trash: 0 });
    assert.deepEqual(drive.save('tasks', revised), { status: 'success' });
    assert.deepEqual(drive.calls, { read: 4, create: 0, publish: 0, trash: 0 });
    assert.equal(root.text, committed);

    const afterRetry = revised.slice(1);
    drive.failures.publishAfterWrite = true;
    assert.match(drive.save('tasks', afterRetry).error, /lost publish confirmation/);
    assert.deepEqual(drive.get('tasks'), afterRetry);
    drive.failures.publishAfterWrite = false;
    assert.deepEqual(drive.save('tasks', afterRetry), { status: 'success' });
    assert.deepEqual(drive.get('tasks'), afterRetry);
});

test('missing or corrupt parts block both reads and writes without exposing partial data', () => {
    const drive = createDrive();
    const records = largeRecords();
    assert.deepEqual(drive.save('tasks', records), { status: 'success' });
    const root = drive.root('tasks');
    const committed = root.text;
    const last = drive.files.get(JSON.parse(committed).parts[1].id);
    last.trashed = true;
    assert.match(drive.get('tasks').error, /part 2/);
    assert.match(drive.save('tasks', []).error, /part 2/);
    last.trashed = false;
    last.text = '[]';
    assert.match(drive.get('tasks').error, /record count/);
    assert.match(drive.save('tasks', []).error, /record count/);
    assert.equal(root.text, committed);
});

test('Journal images are read from the configured root and an identical upload is idempotent', () => {
    const drive = createDrive();
    drive.get('journals');
    const key = '1'.repeat(32);
    const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADElEQVQImWP4z8AAAAMBAQDJ/pLvAAAAAElFTkSuQmCC', 'base64');
    const image = { key, mime: 'image/png', base64: png.toString('base64') };
    assert.match(drive.get('journal_image', key).error, /image unavailable/);
    assert.deepEqual(drive.save('journal_image', image), { status: 'success', key });
    assert.deepEqual(drive.save('journal_image', image), { status: 'success', key });
    assert.equal([...drive.files.values()].filter(file => file.name === key).length, 1);
    assert.deepEqual(drive.get('journal_image', key), image);
    const journal = [{ id: 1, title: 'Picture', content: '', imageIds: [key] }];
    assert.deepEqual(drive.save('journals', journal), { status: 'success' });
    assert.deepEqual(drive.get('journals'), journal);
    const differentPng = Buffer.concat([png, Buffer.from('another image')]).toString('base64');
    assert.match(drive.save('journal_image', { ...image, base64: differentPng }).error, /key already in use/);
    assert.match(drive.save('journal_image', { ...image, base64: Buffer.from('html').toString('base64') }).error, /Unsupported/);
    assert.match(drive.get('journal_image', drive.root('journals').id).error, /Invalid Journal image key/);

    drive.get('tasks');
    drive.useId('journals', drive.root('tasks').id);
    assert.match(drive.get('journal_image', key).error, /image unavailable/);
});
