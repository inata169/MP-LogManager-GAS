/**
 * Google Calendar 同期ロジック (最適化版)
 */
function syncCalendar(tasks) {
  const calendar = CalendarApp.getDefaultCalendar();
  const prefix = '[MP-Log]';
  const now = new Date();
  const start = new Date(now.getTime() - (30 * 24 * 60 * 60 * 1000));
  const end = new Date(now.getTime() + (365 * 24 * 60 * 60 * 1000));
  const existingEvents = calendar.getEvents(start, end, { search: prefix });

  const processedIds = new Set();

  tasks.forEach(task => {
    // [Optimization] DONE や 期限なしはスキップ (フロントエンドでも除去済みだが念のため)
    if (!task.due_date || task.status === 'DONE') return;

    const title = `${prefix} ${task.title}`;
    const startDate = new Date(task.due_date);

    // 既存イベントを検索 (タイトルで紐付け)
    const existing = existingEvents.find(e => e.getTitle() === title);

    if (existing) {
      processedIds.add(existing.getId());
      // [Optimization] 日付が同じなら更新スキップしてクォータ節約
      if (existing.getAllDayStartDate().getTime() !== startDate.getTime()) {
        existing.setAllDayDate(startDate);
      }
      // 詳細(details)の更新が必要な場合はここに追加可能
    } else {
      const newEvent = calendar.createAllDayEvent(title, startDate, { description: task.details || '' });
      processedIds.add(newEvent.getId());
    }
  });

  // [Sync] リストにない [MP-Log] イベントを削除 (完了済みや削除されたタスクのクリーンアップ)
  existingEvents.forEach(e => {
    if (!processedIds.has(e.getId())) {
      e.deleteEvent();
    }
  });

  return { status: 'calendar_synced', updated: tasks.length };
}

/**
 * Google Tasks 同期ロジック (最適化版)
 */
function syncGTasks(tasks) {
  const listName = 'MP-LogManager';
  let taskListId = null;
  const lists = Tasks.Tasklists.list().items;
  const existingList = lists ? lists.find(l => l.title === listName) : null;

  if (existingList) {
    taskListId = existingList.id;
  } else {
    const newList = Tasks.Tasklists.insert({ title: listName });
    taskListId = newList.id;
  }

  const gTasksItems = Tasks.Tasks.list(taskListId).items || [];
  const processedGIds = new Set();

  tasks.forEach(task => {
    if (task.status === 'DONE') return; // フロントエンドで除外済み

    const existing = gTasksItems.find(t => t.title === task.title);
    const status = 'needsAction';
    const notes = task.details || '';
    const due = task.due_date ? new Date(task.due_date).toISOString() : null;

    if (existing) {
      processedGIds.add(existing.id);
      // [Optimization] 変更がある場合のみ patch 実行
      const hasChange = (existing.notes || '') !== notes ||
                        (existing.due || '').split('T')[0] !== (due || '').split('T')[0];

      if (hasChange) {
        Tasks.Tasks.patch({ notes: notes, due: due, status: status }, taskListId, existing.id);
      }
    } else {
      const newTask = Tasks.Tasks.insert({ title: task.title, notes: notes, due: due, status: status }, taskListId);
      processedGIds.add(newTask.id);
    }
  });

  // [Sync] 送信リストにないタスクを「完了」にする (または削除)
  gTasksItems.forEach(gt => {
    if (gt.status !== 'completed' && !processedGIds.has(gt.id)) {
      Tasks.Tasks.patch({ status: 'completed' }, taskListId, gt.id);
    }
  });

  return { status: 'gtasks_synced', updated: tasks.length };
}

function testSyncAuth() {
  CalendarApp.getDefaultCalendar().getId();
  Tasks.Tasklists.list({ maxResults: 1 });
}
