/**
 * Tasks管理モジュール
 */

let tasksData = [];
let tasksSha = '';
let currentEditingTaskId = null;
let taskDetailsMode = 'edit';
let taskPreviewTimer = null;
let taskSearchTimer = null;
let taskDueFilter = 'all';
let renderedTaskDay;
let taskDayTimer;
let taskEditorSnapshot = '';
let taskSavePending = false;
let taskEditorRevision;
let taskEditorRecord;
let taskOpenSequence = 0;
let newTaskIdentity;
const taskStatusChanges = new Map();

const TASK_PREVIEW_DEBOUNCE_MS = 150;
const TASK_PRIORITY_CLASSES = new Set(['high', 'medium', 'low']);

function taskDraftPrefix() {
    return 'mp-logmanager-task-pending:' + encodeURIComponent(gasAPI.url) + ':';
}

function getPendingTask() {
    try {
        for (const key of Object.keys(localStorage)) {
            if (!key.startsWith(taskDraftPrefix())) continue;
            const pending = JSON.parse(localStorage.getItem(key));
            if (pending?.record) return { key, ...pending };
        }
        return null;
    } catch {
        return null;
    }
}

function updatePendingTaskButton() {
    const pending = getPendingTask();
    const open = document.getElementById('recover-task-draft');
    document.getElementById('task-pending-actions').hidden = !pending;
    open.textContent = pending ? `保存を確認できなかったタスクを開く（${pending.record.title}）` : '保存を確認できなかったタスクを開く';
}

function restorePendingTask() {
    const pending = getPendingTask();
    if (!pending) return;
    const { record, expected } = pending;
    openAddTaskModal();
    taskEditorRevision = expected;
    if (expected === null) {
        newTaskIdentity = { id: record.id, created_at: record.created_at };
    } else {
        currentEditingTaskId = record.id;
        taskEditorRecord = record;
        document.getElementById('modal-title').textContent = 'タスクの下書き';
    }
    document.getElementById('task-title').value = record.title;
    document.getElementById('task-category').value = record.category;
    document.getElementById('task-priority').value = record.priority;
    document.getElementById('task-due-date').value = record.due_date || '';
    document.getElementById('task-sync-calendar').checked = record.sync_calendar !== false;
    resetTaskDetailsEditor(record.details);
}

function needsTaskDetailsForSearch() {
    return Boolean(document.getElementById('task-search').value.trim()) && tasksData.some(task => task[RECORD_SUMMARY]);
}

/**
 * Tasks読み込み
 */
async function loadTasks() {
    try {
        clearTimeout(taskSearchTimer);
        const status = document.querySelector('#tasks-view [data-collection-loading]');
        const list = !document.getElementById('task-search').value.trim();
        const response = await DataAPI.getTasks(cached => {
            // Keep the data used by an open editor until the server check completes.
            if (tasksData.length) return;
            tasksData = cached;
            renderTasks();
            status.textContent = '保存済みの一覧を表示しています。最新版を確認中…';
        }, list);
        if (!response) return;
        const { tasks, sha, isCache, error } = response;
        tasksData = tasks || [];
        tasksSha = sha;
        clearTimeout(taskSearchTimer);
        renderTasks();
        setCollectionCacheFallback('tasks', isCache);

        if (isCache) {
            showToast(`オフラインまたは接続エラーのため、キャッシュデータを表示しています (${error})`, 'warning', 6000);
        }
        // 一覧の読み込み中に検索が始まった場合も、本文を取得して検索結果を更新する。
        if (list && needsTaskDetailsForSearch()) return loadTasks();
    } catch (error) {
        console.error('Failed to load tasks:', error);
        showToast(`タスクの読み込みに失敗しました: ${error.message}`, 'error');
    }
}

// 端末の年月日を同じ基準で比較し、夏時間の切り替えがあっても暦日で数える。
function localTaskDay(now) {
    return Date.UTC(now.getFullYear(), now.getMonth(), now.getDate());
}

function displayTaskDay(today) {
    const date = new Date(today);
    const label = document.getElementById('tasks-today');
    const weekday = ['SUN', 'MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT'][date.getUTCDay()];
    label.dateTime = date.toISOString().slice(0, 10);
    label.textContent = `${label.dateTime.replaceAll('-', '.')} ${weekday}`;
}

function taskDueGroups(task, today) {
    const due = task.due_date;
    if (due == null || due === '') return ['none'];
    // 存在しない日付（例 2/30）が翌月に補正されて分類されるのを防ぐ。
    if (typeof due !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(due) || due.startsWith('0000')) return [];
    const date = new Date(due);
    if (!Number.isFinite(date.getTime()) || date.toISOString().slice(0, 10) !== due) return [];
    const days = (date.getTime() - today) / 86400000;
    if (days < 0) return task.status === 'DONE' ? [] : ['overdue'];
    if (days === 0) return ['today', 'week'];
    return days <= 6 ? ['week'] : [];
}

function refreshTaskDay() {
    clearTimeout(taskDayTimer);
    const now = new Date();
    const today = localTaskDay(now);
    if (renderedTaskDay === undefined) displayTaskDay(today);
    if (document.hidden) return;
    const midnight = new Date(now);
    midnight.setHours(24, 0, 0, 0);
    taskDayTimer = setTimeout(refreshTaskDay, midnight - now);
    if (renderedTaskDay !== undefined && renderedTaskDay !== today) renderTasks();
}

/**
 * Tasks表示
 */
function renderTasks() {
    const container = document.getElementById('tasks-list');
    const hideCompleted = document.getElementById('hide-completed').checked;
    const categoryFilter = document.getElementById('filter-category').value;

    // フィルタリング
    let filtered = [...tasksData];
    if (hideCompleted) {
        filtered = filtered.filter(t => t.status !== 'DONE');
    }
    if (categoryFilter !== 'all') {
        filtered = filtered.filter(t => t.category === categoryFilter);
    }

    const searchText = document.getElementById('task-search').value.toLowerCase().trim();
    if (searchText) {
        filtered = filtered.filter(t =>
            String(t.title ?? '').toLowerCase().includes(searchText) ||
            String(t.details ?? '').toLowerCase().includes(searchText)
        );
    }

    // 期限ごとの件数は、検索・カテゴリ・完了状態で絞り込んだ全件から求める。
    renderedTaskDay = localTaskDay(new Date());
    displayTaskDay(renderedTaskDay);
    const counts = { all: filtered.length, overdue: 0, today: 0, week: 0, none: 0 };
    const visible = [];
    for (const task of filtered) {
        const groups = taskDueGroups(task, renderedTaskDay);
        for (const group of groups) counts[group]++;
        if (taskDueFilter === 'all' || groups.includes(taskDueFilter)) visible.push({ task, groups });
    }
    for (const button of document.querySelectorAll('#due-filters [data-due]')) {
        button.setAttribute('aria-pressed', String(taskDueFilter === button.dataset.due));
        button.querySelector('.due-count').textContent = String(counts[button.dataset.due]);
    }
    document.getElementById('tasks-empty').hidden = visible.length > 0 || needsTaskDetailsForSearch();

    // ソート処理
    const sortType = document.getElementById('sort-tasks') ? document.getElementById('sort-tasks').value : 'default';
    visible.sort(({ task: a }, { task: b }) => {
        if (sortType === 'due_asc') {
            return new Date(a.due_date || '9999-12-31') - new Date(b.due_date || '9999-12-31');
        } else if (sortType === 'due_desc') {
            return new Date(b.due_date || '1970-01-01') - new Date(a.due_date || '1970-01-01');
        } else if (sortType === 'created_desc') {
            const createdA = a.created_at ? Date.parse(a.created_at) : NaN;
            const createdB = b.created_at ? Date.parse(b.created_at) : NaN;
            return (Number.isFinite(createdB) ? createdB : Number(b.id) || 0)
                - (Number.isFinite(createdA) ? createdA : Number(a.id) || 0);
        } else {
            // default
            if (a.status === 'DONE' && b.status !== 'DONE') return 1;
            if (a.status !== 'DONE' && b.status === 'DONE') return -1;
            if (a.status === 'DONE') {
                return new Date(b.completed_at || 0) - new Date(a.completed_at || 0);
            } else {
                return new Date(a.due_date || '9999-12-31') - new Date(b.due_date || '9999-12-31');
            }
        }
    });

    const fragment = document.createDocumentFragment();
    visible.forEach(({ task, groups }) => fragment.appendChild(createTaskElement(task, groups)));
    container.replaceChildren(fragment);
}

function createTaskElement(task, groups) {
    const isDone = task.status === 'DONE';
    const item = document.createElement('div');
    item.className = `task-item${isDone ? ' task-done' : ''}`;
    item.dataset.id = String(task.id ?? '');

    const header = document.createElement('div');
    header.className = 'task-header';

    const checkbox = document.createElement('input');
    checkbox.type = 'checkbox';
    checkbox.className = 'task-checkbox';
    checkbox.checked = isDone;
    checkbox.setAttribute('aria-label', `完了状態を切り替える: ${String(task.title ?? '')}`);
    checkbox.addEventListener('click', event => event.stopPropagation());
    checkbox.addEventListener('change', () => toggleTaskStatus(task.id));

    const content = document.createElement('div');
    content.className = 'task-content';

    const title = document.createElement('div');
    title.className = 'task-title';
    title.textContent = String(task.title ?? '');
    content.appendChild(title);

    const meta = document.createElement('div');
    meta.className = 'task-meta';

    const category = document.createElement('span');
    category.className = 'task-badge badge-category';
    category.textContent = String(task.category ?? '');
    meta.appendChild(category);

    const priorityText = String(task.priority ?? 'Medium');
    const priorityKey = priorityText.toLowerCase();
    const priority = document.createElement('span');
    priority.className = `task-badge badge-priority-${TASK_PRIORITY_CLASSES.has(priorityKey) ? priorityKey : 'medium'}`;
    priority.textContent = priorityText;
    meta.appendChild(priority);

    if (task.due_date) {
        const dueDate = document.createElement('span');
        dueDate.className = 'task-due';
        if (groups.includes('overdue')) {
            dueDate.classList.add('is-overdue');
            dueDate.textContent = `期限切れ ${task.due_date}`;
        } else if (groups.includes('today')) {
            dueDate.classList.add('is-today');
            dueDate.textContent = `今日 ${task.due_date}`;
        } else {
            dueDate.textContent = String(task.due_date);
        }
        meta.appendChild(dueDate);
    }
    content.appendChild(meta);

    if (task.details) {
        const details = document.createElement('div');
        details.className = 'task-details markdown-body';
        SafeRender.renderMarkdownInto(details, task.details, { preprocess: preprocessMarkdownTables });
        content.appendChild(details);
    }
    if (task[RECORD_SUMMARY] && task.hasDetails) {
        const toggle = document.createElement('button');
        toggle.type = 'button';
        toggle.className = 'btn btn-secondary';
        toggle.textContent = '詳細を表示';
        toggle.addEventListener('click', async event => {
            event.stopPropagation();
            toggle.disabled = true;
            try {
                const { record } = await DataAPI.getRecord('tasks', task.id);
                const details = document.createElement('div');
                details.className = 'task-details markdown-body';
                SafeRender.renderMarkdownInto(details, record.details ?? '', { preprocess: preprocessMarkdownTables });
                toggle.remove();
                content.appendChild(details);
            } catch (error) {
                showToast(error.message, 'error');
                toggle.disabled = false;
            }
        });
        meta.appendChild(toggle);
    }

    const deleteButton = document.createElement('button');
    deleteButton.type = 'button';
    deleteButton.className = 'task-delete-btn';
    deleteButton.setAttribute('aria-label', `削除: ${String(task.title ?? '')}`);
    const trashIcon = document.createElement('i');
    trashIcon.className = 'fa fa-trash-o';
    trashIcon.setAttribute('aria-hidden', 'true');
    deleteButton.appendChild(trashIcon);
    deleteButton.addEventListener('click', event => {
        event.stopPropagation();
        deleteTask(task.id);
    });

    header.append(checkbox, content, deleteButton);
    item.appendChild(header);
    item.addEventListener('click', () => openEditTaskModal(task.id));
    return item;
}

/**
 * タスクステータス切り替え
 */
async function toggleTaskStatus(taskId) {
    const task = tasksData.find(item => item.id === taskId);
    if (!task) return;
    const expected = DataAPI.recordRevision('tasks', taskId);
    let change = taskStatusChanges.get(taskId);
    if (!change || change.source !== task) {
        const status = task.status === 'DONE' ? 'TODO' : 'DONE';
        let base = task;
        if (task[RECORD_SUMMARY]) {
            try {
                const response = await DataAPI.getRecord('tasks', taskId);
                if (response.revision !== expected) throw new Error('別の端末でタスクが更新されました。最新の一覧を確認してください。');
                base = response.record;
            } catch (error) {
                showToast(error.message, 'warning');
                renderTasks();
                return;
            }
        }
        const record = { ...base, status, completed_at: status === 'DONE' ? new Date().toISOString() : null };
        change = { source: task, record };
        taskStatusChanges.set(taskId, change);
    }
    if (await saveTasks(tasksData.map(item => item === task ? change.record : item), { id: taskId, expected, record: change.record })) {
        taskStatusChanges.delete(taskId);
    } else {
        renderTasks();
    }
}

function clearTaskPreviewTimer() {
    if (taskPreviewTimer) {
        clearTimeout(taskPreviewTimer);
        taskPreviewTimer = null;
    }
}

function showTaskPreviewMessage(message) {
    const preview = document.getElementById('task-details-preview-panel');
    preview.replaceChildren();

    const emptyMessage = document.createElement('p');
    emptyMessage.className = 'task-details-preview-empty';
    emptyMessage.textContent = message;
    preview.appendChild(emptyMessage);
}

function renderTaskDetailsPreview() {
    const source = document.getElementById('task-details').value;
    const preview = document.getElementById('task-details-preview-panel');

    if (!source.trim()) {
        showTaskPreviewMessage('プレビューする内容がありません');
        return;
    }

    const result = SafeRender.renderMarkdownInto(preview, source, { preprocess: preprocessMarkdownTables });
    if (!result.hasContent || (!preview.textContent.trim() && !preview.querySelector('*'))) {
        showTaskPreviewMessage('安全に表示できる内容がありません');
    }
}

function scheduleTaskDetailsPreview() {
    clearTaskPreviewTimer();
    if (taskDetailsMode !== 'preview') return;

    taskPreviewTimer = setTimeout(() => {
        taskPreviewTimer = null;
        if (taskDetailsMode === 'preview') {
            renderTaskDetailsPreview();
        }
    }, TASK_PREVIEW_DEBOUNCE_MS);
}

function setTaskDetailsMode(mode, { focusTab = false } = {}) {
    const nextMode = mode === 'preview' ? 'preview' : 'edit';
    const editPanel = document.getElementById('task-details-edit-panel');
    const previewPanel = document.getElementById('task-details-preview-panel');
    const tabs = document.querySelectorAll('.task-details-tab');

    clearTaskPreviewTimer();
    taskDetailsMode = nextMode;

    tabs.forEach(tab => {
        const isSelected = tab.dataset.taskDetailsMode === nextMode;
        tab.setAttribute('aria-selected', String(isSelected));
        tab.tabIndex = isSelected ? 0 : -1;

        if (isSelected && focusTab) {
            tab.focus();
        }
    });

    editPanel.hidden = nextMode !== 'edit';
    previewPanel.hidden = nextMode !== 'preview';

    if (nextMode === 'preview') {
        renderTaskDetailsPreview();
    }
}

function resetTaskDetailsEditor(source = '') {
    clearTaskPreviewTimer();
    document.getElementById('task-details').value = source == null ? '' : String(source);
    document.getElementById('task-details-preview-panel').replaceChildren();
    setTaskDetailsMode('edit');
}

function getTaskEditorSnapshot() {
    return JSON.stringify({
        title: document.getElementById('task-title').value,
        category: document.getElementById('task-category').value,
        priority: document.getElementById('task-priority').value,
        dueDate: document.getElementById('task-due-date').value,
        details: document.getElementById('task-details').value,
        syncCalendar: document.getElementById('task-sync-calendar').checked
    });
}

function captureTaskEditorSnapshot() {
    taskEditorSnapshot = getTaskEditorSnapshot();
}

function isTaskEditorDirty() {
    return Boolean(taskEditorSnapshot) && getTaskEditorSnapshot() !== taskEditorSnapshot;
}

function handleTaskDetailsTabKeydown(event) {
    const tabs = Array.from(document.querySelectorAll('.task-details-tab'));
    const currentIndex = tabs.indexOf(document.activeElement);
    if (currentIndex < 0) return;

    let nextIndex = null;
    if (event.key === 'ArrowRight') {
        nextIndex = (currentIndex + 1) % tabs.length;
    } else if (event.key === 'ArrowLeft') {
        nextIndex = (currentIndex - 1 + tabs.length) % tabs.length;
    } else if (event.key === 'Home') {
        nextIndex = 0;
    } else if (event.key === 'End') {
        nextIndex = tabs.length - 1;
    }

    if (nextIndex == null) return;
    event.preventDefault();
    setTaskDetailsMode(tabs[nextIndex].dataset.taskDetailsMode, { focusTab: true });
}

/**
 * 新規タスクモーダルを開く
 */
function openAddTaskModal() {
    taskOpenSequence++;
    currentEditingTaskId = null;
    taskEditorRevision = null;
    taskEditorRecord = null;
    newTaskIdentity = { id: crypto.randomUUID(), created_at: new Date().toISOString() };
    document.getElementById('modal-title').textContent = '新規タスク';
    document.getElementById('task-title').value = '';
    document.getElementById('task-category').value = 'Planning';
    document.getElementById('task-priority').value = 'Medium';
    document.getElementById('task-due-date').value = '';
    resetTaskDetailsEditor();
    document.getElementById('task-sync-calendar').checked = true; // デフォルトはON
    captureTaskEditorSnapshot();
    showModal('task-modal');
}

/**
 * 編集モーダルを開く
 */
async function openEditTaskModal(taskId) {
    const sequence = ++taskOpenSequence;
    let task = tasksData.find(t => t.id === taskId);
    if (!task) return;
    let revision = DataAPI.recordRevision('tasks', taskId);
    if (task[RECORD_SUMMARY]) {
        try {
            const response = await DataAPI.getRecord('tasks', taskId);
            if (sequence !== taskOpenSequence || activeModal || !document.getElementById('tasks-view').classList.contains('active')) return;
            task = response.record;
            revision = response.revision;
        } catch (error) {
            showToast(error.message, 'error');
            return;
        }
    }

    currentEditingTaskId = taskId;
    taskEditorRevision = revision;
    taskEditorRecord = task;
    document.getElementById('modal-title').textContent = 'タスク編集';
    document.getElementById('task-title').value = task.title;
    document.getElementById('task-category').value = task.category;
    document.getElementById('task-priority').value = task.priority;
    document.getElementById('task-due-date').value = task.due_date || '';
    resetTaskDetailsEditor(task.details);
    document.getElementById('task-sync-calendar').checked = task.sync_calendar !== false; // 明示的に false でなければ ON
    captureTaskEditorSnapshot();
    showModal('task-modal');
}

/**
 * タスク保存
 */
async function saveTask() {
    const title = document.getElementById('task-title').value.trim();
    const detailsSource = document.getElementById('task-details').value;
    if (!title) {
        showToast('タイトルを入力してください', 'warning');
        return;
    }

    const taskData = {
        title,
        category: document.getElementById('task-category').value,
        priority: document.getElementById('task-priority').value,
        due_date: document.getElementById('task-due-date').value || null,
        details: detailsSource.trim() ? detailsSource : null,
        sync_calendar: document.getElementById('task-sync-calendar').checked
    };

    let updated;
    let record;
    if (currentEditingTaskId != null) {
        const taskIndex = tasksData.findIndex(t => t.id === currentEditingTaskId);
        if (taskIndex < 0) {
            showToast('編集対象のタスクが見つかりません', 'error');
            return;
        }
        record = { ...taskEditorRecord, ...taskData };
        updated = tasksData.map((task, index) => index === taskIndex ? record : task);
    } else {
        const newId = tasksData.reduce((max, task) => {
            const id = Number(task.id);
            return Number.isFinite(id) ? Math.max(max, id) : max;
        }, 0) + 1;
        record = {
            id: DataAPI.usesRecords('tasks') ? newTaskIdentity.id : newId,
            ...taskData,
            status: 'TODO',
            created_at: newTaskIdentity.created_at,
            completed_at: null
        };
        updated = tasksData.some(task => task.id === record.id)
            ? tasksData.map(task => task.id === record.id ? record : task)
            : [...tasksData, record];
    }

    const saveButton = document.getElementById('save-task');
    saveButton.disabled = true;
    const change = { id: record.id, expected: taskEditorRevision, record };
    let pending;
    const key = taskDraftPrefix() + JSON.stringify([record.id, change.expected]);
    if (DataAPI.usesRecords('tasks') && change.expected !== undefined) {
        try {
            pending = JSON.stringify(change);
            localStorage.setItem(key, pending);
            updatePendingTaskButton();
        } catch {
            showToast('端末に下書きを保存できません。反映を確認するまで画面を閉じないでください。', 'warning', 5500);
        }
    }
    const didSave = await saveTasks(updated, change);
    saveButton.disabled = false;
    if (!didSave) return;
    if (pending) {
        try {
            if (localStorage.getItem(key) === pending) localStorage.removeItem(key);
            updatePendingTaskButton();
        } catch {
            // The pending copy can safely be retried if the browser denied removal.
        }
    }

    captureTaskEditorSnapshot();
    clearTaskPreviewTimer();
    hideModal('task-modal');
}

/**
 * タスク削除
 */
async function deleteTask(taskId) {
    if (!confirm('このタスクを削除しますか？')) return;

    await saveTasks(tasksData.filter(t => t.id !== taskId), {
        id: taskId, expected: DataAPI.recordRevision('tasks', taskId), record: null
    });
}

/**
 * Tasks保存（GAS）
 */
async function saveTasks(updated, change) {
    if (!DataAPI.canWrite('tasks')) {
        showToast(DataAPI.readOnlyMessage('tasks'), 'warning');
        return false;
    }
    if (taskSavePending) {
        showToast('タスクを保存中です。完了後にもう一度操作してください。', 'info');
        return false;
    }
    taskSavePending = true;
    let progress;
    try {
        showLoading(true);
        document.querySelector('.toast.task-save.success')?.remove();
        progress = showToast('タスクを保存中…', 'info', 1200);
        const result = await DataAPI.updateTasks(updated, change);
        tasksData = updated;
        if (result.content && result.content.sha) {
            tasksSha = result.content.sha;
        }
        if (DataAPI.isUnconfirmedSaveResult(result)) {
            showToast('保存結果を確認できませんでした。再読み込みして確認してください。', 'warning', 6500);
        } else {
            showToast('タスクを保存しました。', 'success', 1800)?.classList.add('task-save');
        }

        const sizeWarning = DataAPI.getLargeDataWarning('tasks');
        if (sizeWarning) {
            showToast(sizeWarning, 'warning', 6000);
        }

        // [v2.2.5] 日付なしタスクへの警告
        const noDateSyncTasks = tasksData.filter(t => t.sync_calendar !== false && !t.due_date && t.status !== 'DONE');
        if (noDateSyncTasks.length > 0 && localStorage.getItem('sync_calendar') === 'true') {
            showToast(`${noDateSyncTasks.length}件のタスクに日付がないため、Calendarには同期されません。`, 'warning', 5000);
        }

        /* [Optimization] クォータ節約のため自動同期を一時停止。手動同期ボタンを使用してください。
        try {
            if (localStorage.getItem('sync_calendar') === 'true') {
                console.log('Syncing to Google Calendar...');
                DataAPI.syncCalendar(tasksData); // 非同期で投げておく (no-cors)
            }
            if (localStorage.getItem('sync_gtasks') === 'true') {
                console.log('Syncing to Google Tasks...');
                DataAPI.syncGTasks(tasksData); // 非同期で投げておく (no-cors)
            }
        } catch (syncErr) {
            console.warn('Sync failed (will not block save):', syncErr);
        }
        */

        renderTasks();
        return true;
    } catch (error) {
        console.error('Failed to save tasks:', error);
        showToast(`タスクの保存に失敗しました。${error.message}`, 'error', 6500);
        return false;
    } finally {
        progress?.remove();
        taskSavePending = false;
        showLoading(false);
    }
}

/**
 * Markdownテーブル内の不自然な改行を結合し、marked.jsが正しくパースできるように前処理を行います。
 */
function preprocessMarkdownTables(text) {
    if (!text) return '';

    let lines = text.split('\n');
    let inTable = false;
    let inCodeBlock = false;
    let outLines = [];
    let currentRow = '';

    for (let i = 0; i < lines.length; i++) {
        let line = lines[i].replace(/\r$/, '');

        // コードブロック内はスキップ
        if (line.trim().startsWith('```')) {
            inCodeBlock = !inCodeBlock;
            if (inTable) {
                inTable = false;
                if (currentRow) outLines.push(currentRow);
                currentRow = '';
            }
            outLines.push(line);
            continue;
        }

        if (inCodeBlock) {
            outLines.push(line);
            continue;
        }

        if (!inTable) {
            // テーブルヘッダーとセパレーターの検出
            if (line.match(/^\|.*\|$/) && i + 1 < lines.length) {
                let nextLine = lines[i + 1].replace(/\r$/, '');
                if (nextLine.match(/^\|[\s\-\|:]+\|$/)) {
                    inTable = true;
                    outLines.push(line);
                    outLines.push(nextLine);
                    i++; // セパレーター行をスキップ
                    continue;
                }
            }
            outLines.push(line);
        } else {
            // テーブル構造内の処理
            if (line.trim() === '' && currentRow === '') {
                // 空行でテーブル終了と判定
                inTable = false;
                outLines.push(line);
                continue;
            }

            if (currentRow === '') {
                currentRow = line;
            } else {
                // セル内の改行が連続する場合、文字列を結合
                // 必要に応じてスペースを挟む
                currentRow += (line ? ' ' : '') + line;
            }

            // 現在の行が '|' で終わっていれば1行のテーブル行として完了
            if (currentRow.trim().endsWith('|')) {
                outLines.push(currentRow);
                currentRow = '';
            }
        }
    }

    if (currentRow) {
        outLines.push(currentRow);
    }

    return outLines.join('\n');
}


// イベントリスナー
document.addEventListener('DOMContentLoaded', () => {
    document.getElementById('add-task-btn').addEventListener('click', openAddTaskModal);
    document.getElementById('recover-task-draft').addEventListener('click', restorePendingTask);
    document.getElementById('discard-task-draft').addEventListener('click', () => {
        const pending = getPendingTask();
        if (!pending || !confirm(`「${pending.record.title}」の下書きを破棄しますか？`)) return;
        try {
            localStorage.removeItem(pending.key);
            updatePendingTaskButton();
        } catch {
            showToast('下書きを破棄できませんでした。', 'warning');
        }
    });
    updatePendingTaskButton();
    document.getElementById('save-task').addEventListener('click', saveTask);
    document.getElementById('hide-completed').addEventListener('change', renderTasks);
    document.getElementById('filter-category').addEventListener('change', renderTasks);
    for (const button of document.querySelectorAll('#due-filters [data-due]')) {
        button.addEventListener('click', () => {
            if (taskDueFilter === button.dataset.due) return;
            taskDueFilter = button.dataset.due;
            renderTasks();
        });
    }
    document.addEventListener('visibilitychange', refreshTaskDay);
    window.addEventListener('pageshow', refreshTaskDay);
    window.addEventListener('focus', refreshTaskDay);
    refreshTaskDay();
    document.getElementById('task-search').addEventListener('input', () => {
        clearTimeout(taskSearchTimer);
        if (needsTaskDetailsForSearch()) {
            taskSearchTimer = setTimeout(loadTasks, 220);
        } else {
            renderTasks();
        }
    });
    document.getElementById('task-details').addEventListener('input', scheduleTaskDetailsPreview);

    document.querySelectorAll('.task-details-tab').forEach(tab => {
        tab.addEventListener('click', () => {
            setTaskDetailsMode(tab.dataset.taskDetailsMode);
        });
    });
    document.querySelector('.task-details-tabs').addEventListener('keydown', handleTaskDetailsTabKeydown);

    document.getElementById('task-modal').addEventListener('modalbeforeclose', event => {
        if (!isTaskEditorDirty()) {
            clearTaskPreviewTimer();
            return;
        }

        if (!window.confirm('未保存の変更があります。破棄して閉じますか？')) {
            event.preventDefault();
            return;
        }
        clearTaskPreviewTimer();
    });

    // ソートUIの初期化
    const sortSelect = document.getElementById('sort-tasks');
    if (sortSelect) {
        const savedSort = localStorage.getItem('task_sort') || 'default';
        sortSelect.value = savedSort;
        sortSelect.addEventListener('change', (e) => {
            localStorage.setItem('task_sort', e.target.value);
            renderTasks();
        });
    }
});
