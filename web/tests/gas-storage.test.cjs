const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const { readFileSync } = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');

const gasSource = readFileSync(path.join(__dirname, '../gas/Code.gs'), 'utf8');
const template = JSON.parse(readFileSync(path.join(__dirname, '../gas-api-template.json'), 'utf8'));
const limit = 2 * 1024 * 1024;

function createDrive() {
    const files = new Map();
    const failures = { create: 0, publish: false, cleanup: false };
    let held = false;
    let folderExists = false;
    let sequence = 0;

    const iterator = items => {
        let index = 0;
        return { hasNext: () => index < items.length, next: () => items[index++] };
    };
    const folder = {
        getFilesByName(name) {
            return iterator([...files.values()].filter(file => file.name === name && !file.trashed));
        },
        createFile(blobOrName, text) {
            assert.equal(held, true);
            if (failures.create && --failures.create === 0) throw new Error('injected Drive create failure');
            const blob = typeof blobOrName === 'string' ? { name: blobOrName, text } : blobOrName;
            const file = {
                id: String(++sequence),
                name: blob.name,
                text: blob.text,
                trashed: false,
                getId() { return this.id; },
                getName() { return this.name; },
                isTrashed() { return this.trashed; },
                getParents() { return iterator([folder]); },
                getBlob() { return { getDataAsString: () => this.text }; },
                setContent(next) {
                    assert.equal(held, true);
                    if (failures.publish) throw new Error('injected manifest publish failure');
                    this.text = next;
                },
                setTrashed(value) {
                    assert.equal(held, true);
                    if (failures.cleanup) throw new Error('injected cleanup failure');
                    this.trashed = value;
                }
            };
            files.set(file.id, file);
            return file;
        }
    };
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
        Utilities: { getUuid: randomUUID, newBlob: (text, type, name) => ({ text, type, name }) },
        LockService: {
            getScriptLock: () => ({
                waitLock() { assert.equal(held, false); held = true; },
                releaseLock() { assert.equal(held, true); held = false; }
            })
        }
    });
    vm.runInContext(gasSource, context);
    return {
        failures,
        files,
        get: type => JSON.parse(context.doGet({ parameter: { type } })),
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
    const next = [{ ...records[0], title: 'Edited' }, records[1]];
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
