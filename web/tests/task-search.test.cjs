const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');

const source = readFileSync(path.join(__dirname, '../js/tasks.js'), 'utf8');

async function searchDuringLoad(query, indexed = true) {
    const search = { value: '' };
    const summary = Symbol('record-summary');
    const task = { id: '1', title: 'QA', details: '校正証明書を確認' };
    const reads = [];
    const initial = Promise.withResolvers();
    const context = vm.createContext({
        RECORD_SUMMARY: summary,
        document: {
            addEventListener() {},
            querySelector() {},
            getElementById(id) {
                assert.equal(id, 'task-search');
                return search;
            }
        },
        DataAPI: {
            getTasks(_, list) {
                reads.push(list);
                return list ? initial.promise : { tasks: [task] };
            }
        },
        clearTimeout,
        setCollectionCacheFallback() {}
    });
    vm.runInContext(source, context);
    context.renderTasks = () => {};
    const load = context.loadTasks();
    search.value = query;
    initial.resolve({ tasks: indexed ? [{ id: task.id, title: task.title, [summary]: true }] : [task] });
    await load;
    return { reads, details: vm.runInContext('tasksData[0].details', context) };
}

test('a query entered during the first list read loads task details once', async () => {
    const { reads, details } = await searchDuringLoad('校正証明書');
    assert.deepEqual(reads, [true, false]);
    assert.match(details, /校正証明書/);
});

test('an empty query or an existing full response needs no second read', async () => {
    assert.deepEqual((await searchDuringLoad('  ')).reads, [true]);
    assert.deepEqual((await searchDuringLoad('校正証明書', false)).reads, [true]);
});
