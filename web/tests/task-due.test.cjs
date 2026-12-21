const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');

const source = readFileSync(path.join(__dirname, '../js/tasks.js'), 'utf8');
process.env.TZ = 'America/New_York';

function taskView(records) {
    let now = '2026-03-07T23:59:59-05:00'; // UTC はすでに翌日。翌朝から夏時間。
    const timer = {};
    const events = {};
    const elements = {};
    function element() {
        return {
            value: '', dataset: {}, children: [], classList: { add() {} },
            addEventListener(name, handler) { this[name] = handler; },
            setAttribute(key, value) { this[key] = value; },
            appendChild(node) { this.children.push(node); },
            append(...nodes) { this.children.push(...nodes); },
            replaceChildren(fragment) { this.children = fragment.children; }
        };
    }
    const get = id => elements[id] ??= element();
    const buttons = ['all', 'overdue', 'today', 'week', 'none'].map(due => {
        const button = element();
        button.dataset.due = due;
        button.querySelector = () => get('count-' + due);
        return button;
    });
    const context = vm.createContext({
        records, RECORD_SUMMARY: Symbol(), SafeRender: { renderMarkdownInto() {} },
        Date: class extends Date { constructor(value = now) { super(value); } },
        document: {
            createDocumentFragment: element, createElement: element, getElementById: get,
            querySelector: get, querySelectorAll: s => s === '#due-filters [data-due]' ? buttons : [],
            addEventListener(name, fn) { events[name] = fn; }
        },
        window: { addEventListener(name, fn) { events[name] = fn; } },
        localStorage: { getItem() {} },
        setTimeout(fn, ms) { timer.callback = fn; timer.ms = ms; },
        clearTimeout() { timer.callback = null; }
    });
    vm.runInContext(source, context);
    get('filter-category').value = 'all';
    events.DOMContentLoaded();
    assert.equal(get('tasks-today').textContent, '2026.03.07 SAT');
    vm.runInContext('tasksData = records; renderTasks()', context);
    return {
        get, timer, events, document: context.document,
        setTime(value) { now = value; },
        counts: () => buttons.map(b => Number(get('count-' + b.dataset.due).textContent)),
        select(due) {
            buttons.find(b => b.dataset.due === due).click();
            assert.deepEqual(buttons.filter(b => b['aria-pressed'] === 'true').map(b => b.dataset.due), [due]);
            return get('tasks-list').children.map(task => task.dataset.id);
        }
    };
}

test('overdue excludes completed and invalid dates, and the week includes today through day six', () => {
    const { get, counts, select } = taskView([
        { id: 'late', due_date: '2026-03-06' },
        { id: 'done', due_date: '2026-03-06', status: 'DONE' },
        { id: 'now', due_date: '2026-03-07' },
        { id: 'six', due_date: '2026-03-13' },
        { id: 'seven', due_date: '2026-03-14' },
        { id: 'invalid', due_date: '2026-02-30' },
        { id: 'missing' }, { id: 'empty', due_date: '' }, { id: 'null', due_date: null }
    ]);
    assert.deepEqual(counts(), [9, 1, 1, 2, 3]);
    assert.deepEqual(select('overdue'), ['late']);
    assert.match(JSON.stringify(get('tasks-list').children), /期限切れ 2026-03-06/);
    assert.deepEqual(select('today'), ['now']);
    assert.deepEqual(select('week'), ['now', 'six']);
    assert.deepEqual(select('none'), ['missing', 'empty', 'null']);
    assert.equal(select('all').length, 9);
});

test('completion, category, detail search and ordering survive changes to the date filter', () => {
    const { get, counts, select } = taskView([
        { id: 'a', category: 'QA', title: 'LINAC', due_date: '2026-03-07' },
        { id: 'b', category: 'QA', details: 'linac', due_date: '2026-03-08' },
        { id: 'c', category: 'QA', title: 'linac', status: 'DONE', due_date: '2026-03-07' },
        { id: 'd', category: 'Other', title: 'linac' },
        { id: 'e', category: 'QA', title: 'meeting' }
    ]);
    get('hide-completed').checked = true;
    get('filter-category').value = 'QA';
    get('task-search').value = 'Linac';
    get('sort-tasks').value = 'due_desc';
    assert.deepEqual(select('none'), []);
    assert.equal(get('tasks-empty').hidden, false);
    assert.deepEqual(counts(), [2, 0, 1, 2, 0]);
    assert.deepEqual(select('all'), ['b', 'a']);
    assert.equal(get('tasks-empty').hidden, true);
    get('hide-completed').checked = false;
    get('hide-completed').change();
    assert.deepEqual(counts(), [3, 0, 2, 3, 0]);
});

test('refresh at midnight and on resume preserves the selected filter and skips same-day redraws', () => {
    const view = taskView([{ id: 'today', due_date: '2026-03-07' }]);
    const { get, events, select, timer } = view;
    assert.deepEqual(select('today'), ['today']);
    const first = get('tasks-list').children[0];
    events.focus();
    events.pageshow();
    assert.equal(get('tasks-list').children[0], first);
    assert.equal(timer.ms, 1000);
    view.setTime('2026-03-08T00:00:00-05:00');
    timer.callback();
    assert.equal(timer.ms, 23 * 3600000);
    assert.deepEqual(select('today'), []);
    assert.deepEqual(select('overdue'), ['today']);
    view.document.hidden = true;
    events.visibilitychange();
    view.setTime('2026-03-09T08:00:00-04:00');
    view.document.hidden = false;
    events.visibilitychange();
    assert.equal(get('tasks-today').dateTime, '2026-03-09');
    assert.deepEqual(select('overdue'), ['today']);
});
