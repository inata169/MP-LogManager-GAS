/**
 * Journal管理モジュール
 */

const DEFAULT_JOURNAL_TITLE = 'Daily Log';
let journalsData = [];
let journalsSha = '';
let currentDate = formatLocalJournalDate(new Date());
let currentEditingEntryId = null;
let journalEditorRevision;
let journalEditorRecord;
let journalEntryRequest = 0;
let journalEntryLoading = false;
const journalHydratedRevisions = new WeakMap();
let loadedJournalDate = null;
let journalLoadDeferred = false;
let journalLoadSequence = 0;
let isCreatingJournalEntry = false;
let easyMDE = null;
let saveDraftTimeout = null;
let isJournalListOpen = false;
let journalWritePending = false;
let journalEditorKey = newJournalDraftKey();
let pendingJournalEntry = null;
let pendingJournalEditorKey = null;
let restoreJournalImagesFromRecord = false;
const failedJournalDrafts = new Map();

function newJournalDraftKey() {
    return crypto.getRandomValues(new Uint32Array(4)).join('-');
}

function formatLocalJournalDate(date) {
    const year = String(date.getFullYear()).padStart(4, '0');
    const month = String(date.getMonth() + 1).padStart(2, '0');
    const day = String(date.getDate()).padStart(2, '0');
    return `${year}-${month}-${day}`;
}

/**
 * iOSのネイティブな「すべてを選択」がJournal全文を対象にできるようにする。
 * EasyMDEはモバイルでcontenteditableを使い、CodeMirrorは通常、表示範囲の
 * 前後だけをDOMへ描画するため、iOSのDOM選択が途中で切れてしまう。
 */
function configureIOSNativeSelection(codeMirror, navigatorObject = navigator) {
    if (!codeMirror || !navigatorObject) return false;

    const userAgent = navigatorObject.userAgent || '';
    const platform = navigatorObject.platform || '';
    const isIOS = /iPad|iPhone|iPod/.test(userAgent)
        || (platform === 'MacIntel' && navigatorObject.maxTouchPoints > 1);

    if (!isIOS || codeMirror.getOption('inputStyle') !== 'contenteditable') {
        return false;
    }

    codeMirror.setOption('viewportMargin', Infinity);
    codeMirror.refresh();
    return true;
}

function updateJournalLayoutState() {
    const view = document.getElementById('journal-view');
    const toggle = document.getElementById('journal-list-toggle');
    if (!view) return;

    view.classList.toggle('entry-active', Boolean(currentEditingEntryId));
    view.classList.toggle('list-open', isJournalListOpen);

    if (toggle) {
        toggle.textContent = isJournalListOpen ? 'Edit' : 'List';
        toggle.setAttribute('aria-pressed', String(isJournalListOpen));
    }

    if (easyMDE) {
        setTimeout(() => easyMDE.codemirror.refresh(), 0);
    }
}

/**
 * Journals読み込み
 */
async function loadJournals() {
    if (journalWritePending) {
        journalLoadDeferred = true;
        return;
    }
    const sequence = ++journalLoadSequence;
    const query = document.getElementById('journal-search').value.trim();
    const date = query ? undefined : currentDate;
    const status = document.getElementById('journal-view').querySelector('[data-collection-loading]');
    status.textContent = 'ジャーナルを読み込み中…';
    status.hidden = false;
    try {
        const response = await DataAPI.getJournals(date, cached => {
            if (journalsData.length || sequence !== journalLoadSequence) return;
            journalsData = cached;
            renderJournals(false);
            status.textContent = '保存済みの一覧を表示しています。最新版を確認中…';
        });
        if (!response || sequence !== journalLoadSequence) return;
        const { journals, sha, isCache } = response;
        loadedJournalDate = response.date;
        const selectedId = currentEditingEntryId;
        const before = journalEditorRecord ?? journalsData.find(entry => entry.id === selectedId);
        const title = document.getElementById('journal-title').value;
        const content = getJournalContent();
        const preserveEditor = selectedId === null
            ? isCreatingJournalEntry || title !== DEFAULT_JOURNAL_TITLE || content !== '' || hasJournalImageEdits()
            : !before || title !== String(before.title ?? '') || content !== String(before.content ?? '') || hasJournalImageEdits();
        journalsData = journals || [];
        journalsSha = sha;
        if (restoreJournalImagesFromRecord && !isCache) {
            if (!JournalImages.snapshot().length) {
                const editorKey = journalEditorKey;
                const entry = journalsData.find(item => item.id === selectedId);
                const original = entry?.[RECORD_SUMMARY] ? (await DataAPI.getRecord('journals', selectedId)).record : entry;
                if (sequence !== journalLoadSequence || editorKey !== journalEditorKey) return;
                if (!JournalImages.snapshot().length) JournalImages.reset(original?.imageIds);
            }
            restoreJournalImagesFromRecord = false;
        }
        if (!preserveEditor && selectedId !== null) {
            if (journalsData.some(entry => entry.id === selectedId)) {
                loadJournalEntry(selectedId);
            } else {
                clearEditor();
            }
        }
        renderJournals(!preserveEditor && document.getElementById('journal-view').classList.contains('active'));

        setCollectionCacheFallback('journal', isCache);
    } catch (error) {
        if (sequence !== journalLoadSequence) return;
        console.error('Failed to load journals:', error);
        showToast(`Journalの読み込みに失敗しました: ${error.message}`, 'error');
    } finally {
        if (sequence === journalLoadSequence) status.hidden = true;
    }
}

function activateJournalView() {
    JournalImages.render();
    if (currentEditingEntryId === null && !isCreatingJournalEntry && !journalEntryLoading
        && document.getElementById('journal-title').value === DEFAULT_JOURNAL_TITLE && !getJournalContent()
        && !JournalImages.snapshot().length) renderJournals();
}

/**
 * Journals表示
 */
function renderJournals(selectDefault = true) {
    const container = document.getElementById('journal-entries');
    const searchQuery = document.getElementById('journal-search')?.value.toLowerCase() || '';
    
    let entries = [];
    if (searchQuery) {
        // 検索時は全期間から抽出
        entries = journalsData.filter(j =>
            String(j.title ?? '').toLowerCase().includes(searchQuery) ||
            String(j.content ?? '').toLowerCase().includes(searchQuery)
        ).sort((a, b) => new Date(b.date) - new Date(a.date)); // 日付順
    } else {
        // 通常時は日付フィルタ
        entries = journalsData.filter(j => j.date === currentDate);
    }

    if (entries.length === 0) {
        const emptyMessage = document.createElement('p');
        emptyMessage.className = 'journal-empty-message';
        emptyMessage.textContent = searchQuery ? '検索結果が見つかりません' : 'この日のエントリはありません';
        container.replaceChildren(emptyMessage);
        if (!searchQuery && selectDefault) clearEditor();
        updateJournalLayoutState();
        return;
    }

    const fragment = document.createDocumentFragment();
    entries.forEach(entry => fragment.appendChild(createJournalEntryElement(entry, Boolean(searchQuery))));
    container.replaceChildren(fragment);

    // 日付を開いたときだけ最初のエントリを選ぶ。
    if (selectDefault && currentEditingEntryId === null) {
        loadJournalEntry(entries[0].id);
    } else {
        updateJournalLayoutState();
    }
}

function createJournalEntryElement(entry, showDate) {
    const item = document.createElement('div');
    item.className = `journal-entry${currentEditingEntryId === entry.id ? ' active' : ''}`;
    item.dataset.id = String(entry.id ?? '');

    const info = document.createElement('div');
    info.className = 'journal-item-info';

    const title = document.createElement('div');
    title.className = 'journal-entry-title';
    if (showDate) {
        const dateLabel = document.createElement('span');
        dateLabel.className = 'search-date-label';
        dateLabel.textContent = String(entry.date ?? '');
        title.append(dateLabel, document.createTextNode(' '));
    }
    title.appendChild(document.createTextNode(String(entry.title ?? '')));

    const preview = document.createElement('div');
    preview.className = 'journal-entry-preview';
    preview.textContent = entry[RECORD_SUMMARY]
        ? (entry.preview ? entry.preview + '…' : entry.imageCount ? '画像 ' + entry.imageCount + ' 枚' : '')
        : entry.content
        ? String(entry.content).substring(0, 50) + '...'
        : (entry.imageIds?.length ? '画像 ' + entry.imageIds.length + ' 枚' : '');

    const deleteButton = document.createElement('button');
    deleteButton.type = 'button';
    deleteButton.disabled = journalWritePending;
    deleteButton.className = 'journal-delete-btn';
    deleteButton.title = '削除';
    deleteButton.setAttribute('aria-label', `削除: ${String(entry.title ?? '')}`);
    const trash = document.createElement('i');
    trash.className = 'fa fa-trash-o';
    trash.setAttribute('aria-hidden', 'true');
    deleteButton.appendChild(trash);
    deleteButton.addEventListener('click', event => {
        event.stopPropagation();
        deleteJournalEntry(entry.id);
    });

    info.append(title, preview);
    item.append(info, deleteButton);
    item.addEventListener('click', () => {
        preserveJournalDraftOnLeave();
        loadJournalEntry(entry.id);
    });
    return item;
}

/**
 * Journalエントリをエディタに読み込み
 */
async function loadJournalEntry(entryId) {
    const sequence = ++journalEntryRequest;
    let entry = journalsData.find(j => j.id === entryId);
    if (!entry) {
        journalEntryLoading = false;
        return;
    }
    let revision = journalHydratedRevisions.get(entry) ?? DataAPI.recordRevision('journals', entryId);
    journalEntryLoading = Boolean(entry[RECORD_SUMMARY]);
    if (journalEntryLoading) {
        const editorKey = journalEditorKey;
        try {
            const response = await DataAPI.getRecord('journals', entryId);
            if (sequence !== journalEntryRequest || editorKey !== journalEditorKey) return;
            preserveJournalDraftOnLeave();
            entry = response.record;
            revision = response.revision;
            journalHydratedRevisions.set(entry, revision);
            journalsData = journalsData.map(item => item.id === entryId ? entry : item);
        } catch (error) {
            if (sequence === journalEntryRequest) showJournalSaveFeedback(error.message, 'error');
            return;
        } finally {
            if (sequence === journalEntryRequest) journalEntryLoading = false;
        }
    }

    journalEditorKey = newJournalDraftKey();
    restoreJournalImagesFromRecord = false;
    currentEditingEntryId = entryId;
    journalEditorRevision = revision;
    journalEditorRecord = entry;
    isCreatingJournalEntry = false;
    isJournalListOpen = false;
    JournalImages.reset(entry.imageIds);
    document.getElementById('journal-title').value = String(entry.title ?? '');
    if (easyMDE) {
        easyMDE.value(String(entry.content ?? ''));
    } else {
        document.getElementById('journal-content').value = String(entry.content ?? '');
    }

    // アクティブ表示更新
    document.querySelectorAll('.journal-entry').forEach(el => {
        el.classList.toggle('active', el.dataset.id === String(entryId));
    });
    updateJournalLayoutState();
}

/**
 * エディタをクリア
 */
function clearEditor() {
    journalEntryRequest++;
    journalEntryLoading = false;
    journalEditorKey = newJournalDraftKey();
    restoreJournalImagesFromRecord = false;
    currentEditingEntryId = null;
    journalEditorRevision = undefined;
    journalEditorRecord = null;
    isCreatingJournalEntry = false;
    JournalImages.reset();
    document.getElementById('journal-title').value = DEFAULT_JOURNAL_TITLE;
    if (easyMDE) {
        easyMDE.value('');
    } else {
        document.getElementById('journal-content').value = '';
    }
    updateJournalLayoutState();
}

/**
 * 新規エントリ作成
 */
function createNewEntry() {
    preserveJournalDraftOnLeave();
    isJournalListOpen = false;
    clearEditor();
    if (!journalWritePending) showJournalSaveFeedback('');
    isCreatingJournalEntry = true;
    if (easyMDE) {
        easyMDE.codemirror.focus();
    } else {
        document.getElementById('journal-content').focus();
    }
}

function showJournalSaveFeedback(message, state = 'info', sizeWarning = '') {
    const feedback = document.getElementById('journal-save-feedback');
    if (!feedback) return;
    feedback.dataset.state = state;
    feedback.textContent = message;
    if (sizeWarning) {
        const details = document.createElement('details');
        const summary = document.createElement('summary');
        summary.textContent = '送信サイズの詳細';
        details.append(summary, document.createTextNode(sizeWarning));
        feedback.append(details);
    }
}

function guardJournalUnload(event) {
    event.preventDefault();
    event.returnValue = '';
}

function setJournalWritePending(pending) {
    journalWritePending = pending;
    const save = document.getElementById('save-journal');
    save.disabled = pending;
    save.textContent = pending ? '保存中…' : '保存';
    document.querySelectorAll('.journal-delete-btn, #refresh-btn, #save-settings')
        .forEach(button => { button.disabled = pending; });
    if (pending) window.addEventListener('beforeunload', guardJournalUnload);
    else {
        window.removeEventListener('beforeunload', guardJournalUnload);
        if (journalLoadDeferred) {
            journalLoadDeferred = false;
            setTimeout(loadJournals, 0);
        }
    }
}

/**
 * Journal保存
 */
async function saveJournal() {
    if (journalWritePending || journalEntryLoading) return;
    if (!DataAPI.canWrite('journals')) {
        showJournalSaveFeedback(DataAPI.readOnlyMessage('journals'), 'warning');
        saveDraft();
        return;
    }
    const titleInput = document.getElementById('journal-title');
    const rawTitle = titleInput.value;
    const rawContent = getJournalContent();
    const title = rawTitle.trim() || DEFAULT_JOURNAL_TITLE;
    const content = rawContent;
    const images = JournalImages.snapshot();
    if (!content.trim() && !images.length) {
        showJournalSaveFeedback('本文を入力するか、画像を追加してください。', 'warning');
        return;
    }

    const editingId = currentEditingEntryId;
    const editorKey = journalEditorKey;
    const indexed = DataAPI.usesRecords('journals');
    const expected = editingId === null ? null : journalEditorRevision;
    const previousAttempt = failedJournalDrafts.get(editorKey);
    let existing = !indexed && editingId === null && previousAttempt
        ? journalsData.find(entry => entry.id === previousAttempt.attemptedId && entry.created_at === previousAttempt.createdAt)
        : journalEditorRecord ?? journalsData.find(entry => entry.id === editingId);
    if (existing?.[RECORD_SUMMARY]) {
        const sequence = journalEntryRequest;
        journalEntryLoading = true;
        try {
            const response = await DataAPI.getRecord('journals', existing.id);
            if (editorKey !== journalEditorKey) return;
            if (response.revision !== expected) throw new Error('別の端末で記録が変更されました。下書きを保持しています。');
            existing = response.record;
        } catch (error) {
            if (editorKey === journalEditorKey) {
                saveDraft();
                showJournalSaveFeedback(error.message, 'error');
            }
            return;
        } finally {
            if (sequence === journalEntryRequest) journalEntryLoading = false;
        }
    }
    const date = existing?.date ?? currentDate;
    if (editingId !== null && !existing) {
        if (indexed) {
            showJournalSaveFeedback('元の記録を確認できません。下書きを保持したまま、その日付を読み込み直してください。', 'warning');
            saveDraft();
            return;
        }
        if (!confirm('元のエントリが見つかりません。この内容を選択中の日付に新規保存しますか？')) return;
    }
    const saved = existing ? { ...existing, title, content } : {
        id: indexed ? 'journal-' + editorKey : journalsData.reduce((max, entry) => Math.max(max, Number(entry.id) || 0), 0) + 1,
        date, title, content, created_at: previousAttempt?.createdAt ?? new Date().toISOString()
    };
    if (images.length || saved.imageIds) saved.imageIds = images.map(image => image.id);
    const nextEntries = journalsData.some(entry => entry.id === saved.id)
        ? journalsData.map(entry => entry.id === saved.id ? saved : entry)
        : [...journalsData, saved];

    pendingJournalEntry = saved;
    pendingJournalEditorKey = editorKey;
    const subject = `「${title}」`;
    const result = await saveJournals(nextEntries, subject, images, { id: saved.id, expected, record: saved });
    pendingJournalEntry = null;
    pendingJournalEditorKey = null;
    const sameEditor = journalEditorKey === editorKey;
    const detached = failedJournalDrafts.get(editorKey);
    if (!result || (images.length && DataAPI.isUnconfirmedSaveResult(result))) {
        const draft = sameEditor ? captureJournalDraft() : (detached ?? {
            entryId: editingId, title: rawTitle, content: rawContent, ...journalDraftImages(images)
        });
        Object.assign(draft, { date, attemptedId: saved.id, createdAt: saved.created_at, revision: expected });
        setFailedJournalDraft(editorKey, draft);
        if (result) reportJournalSaved(result, subject);
        return;
    }
    if (detached && !sameEditor && (detached.title !== rawTitle || detached.content !== rawContent
        || !sameJournalImages(detached.imageIds, saved.imageIds))) {
        setFailedJournalDraft(editorKey, { ...detached, entryId: saved.id, revision: result.revision });
    } else {
        setFailedJournalDraft(editorKey, null);
    }
    JournalImages.commit(images);
    discardJournalDraft(editingId, editorKey);
    let suffix = '';
    if (sameEditor) {
        currentEditingEntryId = saved.id;
        journalEditorRevision = result.revision;
        journalEditorRecord = saved;
        isCreatingJournalEntry = false;
        if (titleInput.value === rawTitle && getJournalContent() === rawContent && !hasJournalImageEdits()) {
            titleInput.value = title;
        } else {
            saveDraft();
            suffix = 'その後の編集は未保存です。';
        }
    }
    reportJournalSaved(result, sameEditor ? subject : '先ほどの' + subject, suffix);
    renderJournals(false);
}

/**
 * GAS に受け付けられた内容だけを一覧に反映する。
 */
async function saveJournals(nextEntries, subject, images, change) {
    setJournalWritePending(true);
    try {
        showJournalSaveFeedback(`${subject}を保存しています…` + (pendingJournalEntry ? ' ほかの作業を続けられます。' : ''));
        await JournalImages.upload(images);
        const result = await DataAPI.updateJournals(nextEntries, change);
        journalsData = nextEntries;
        if (result.content && result.content.sha) {
            journalsSha = result.content.sha;
        }
        return result;
    } catch (error) {
        console.error('Failed to save journals:', error);
        const message = `${subject}の保存に失敗しました。${error.message}`;
        showJournalSaveFeedback(message, 'error');
        if (!document.getElementById('journal-view').classList.contains('active')) showToast(message, 'error');
        return null;
    } finally {
        setJournalWritePending(false);
    }
}

function reportJournalSaved(result, subject, suffix = '') {
    const unconfirmed = DataAPI.isUnconfirmedSaveResult(result);
    const message = unconfirmed
        ? `${subject}の保存リクエストを送りました。更新ボタンで反映を確認してください。`
        : `${subject}を保存しました。`;
    showJournalSaveFeedback(message + suffix, unconfirmed ? 'warning' : 'success', DataAPI.getLargeDataWarning('journals'));
    if (unconfirmed && !document.getElementById('journal-view').classList.contains('active')) showToast(message, 'warning');
}

/**
 * 日付変更
 */
function changeDate(days) {
    preserveJournalDraftOnLeave();
    const date = new Date(`${currentDate}T12:00:00`);
    date.setDate(date.getDate() + days);
    currentDate = formatLocalJournalDate(date);
    document.getElementById('journal-date').value = currentDate;
    clearEditor();
    isJournalListOpen = false;
    refreshJournalDate();
}

/**
 * 日付入力変更
 */
function onDateChange() {
    const input = document.getElementById('journal-date');
    if (!input.value) {
        input.value = currentDate;
        return;
    }
    preserveJournalDraftOnLeave();
    currentDate = input.value;
    clearEditor();
    isJournalListOpen = false;
    refreshJournalDate();
}

function refreshJournalDate() {
    if (loadedJournalDate === undefined || loadedJournalDate === currentDate) renderJournals();
    else loadJournals();
}

function getJournalContent() {
    return easyMDE ? easyMDE.value() : document.getElementById('journal-content').value;
}

function journalDraftImages(images = JournalImages.snapshot()) {
    return { imageIds: images.map(image => image.id), pendingImageIds: images.filter(image => image.pending).map(image => image.id) };
}

function sameJournalImages(first, second) {
    return JSON.stringify(first ?? []) === JSON.stringify(second ?? []);
}

function hasJournalImageEdits() {
    const saved = journalEditorRecord ?? journalsData.find(entry => entry.id === currentEditingEntryId);
    return !sameJournalImages(journalDraftImages().imageIds, saved?.imageIds);
}

function captureJournalDraft() {
    const entry = journalEditorRecord ?? journalsData.find(item => item.id === currentEditingEntryId);
    return {
        title: document.getElementById('journal-title').value,
        content: getJournalContent(),
        date: entry?.date ?? currentDate,
        entryId: currentEditingEntryId,
        revision: journalEditorRevision,
        timestamp: Date.now(),
        recoveryKey: journalEditorKey,
        gasUrl: gasAPI.url,
        ...journalDraftImages()
    };
}

function preserveJournalDraftOnLeave() {
    const draft = captureJournalDraft();
    const sent = journalEditorKey === pendingJournalEditorKey ? pendingJournalEntry : null;
    const entry = journalEditorRecord ?? journalsData.find(item => item.id === draft.entryId);
    const changed = sent
        ? (draft.title.trim() || DEFAULT_JOURNAL_TITLE) !== sent.title || draft.content !== sent.content
            || !sameJournalImages(draft.imageIds, sent.imageIds)
        : draft.title !== (entry?.title ?? DEFAULT_JOURNAL_TITLE) || draft.content !== (entry?.content ?? '') || hasJournalImageEdits();
    if (changed) {
        setFailedJournalDraft(journalEditorKey, draft);
        discardJournalDraft(draft.entryId, journalEditorKey);
    }
}

function discardUnusedJournalImageDraft(id) {
    if (journalWritePending || JournalImages.snapshot().some(image => image.id === id)) return;
    if ([...failedJournalDrafts.values()].some(draft => draft.pendingImageIds?.includes(id))) return;
    JournalImages.forget(id);
}

// A failed submission may belong to an editor the user has already left.
// Keep it independently of the single autosave slot used by the current editor.
const failedDraftPrefix = 'journal_failed_draft:' + encodeURIComponent(gasAPI.url) + ':';

function setFailedJournalDraft(key, draft) {
    if (draft) failedJournalDrafts.set(key, draft);
    else if (!failedJournalDrafts.delete(key)) return;
    try {
        if (draft) localStorage.setItem(failedDraftPrefix + key, JSON.stringify(draft));
        else localStorage.removeItem(failedDraftPrefix + key);
    } catch (error) {
        console.warn('Could not store failed Journal submissions:', error);
        showToast('下書きはこの画面にあります。閉じる前に再保存してください。', 'warning');
    }
    renderFailedJournalDrafts();
}

function renderFailedJournalDrafts() {
    const container = document.getElementById('journal-failed-drafts');
    container.replaceChildren();
    for (const [key, draft] of failedJournalDrafts) {
        const button = document.createElement('button');
        button.type = 'button';
        button.className = 'btn btn-secondary';
        button.textContent = `未保存の下書きを開く（${draft.date}・${draft.title || DEFAULT_JOURNAL_TITLE}）`;
        button.addEventListener('click', () => {
            if (journalEditorKey !== key || document.getElementById('journal-title').value !== draft.title
                || getJournalContent() !== draft.content || !sameJournalImages(journalDraftImages().imageIds, draft.imageIds)) {
                const entry = journalsData.find(item => item.id === currentEditingEntryId);
                const dirty = document.getElementById('journal-title').value !== (entry?.title ?? DEFAULT_JOURNAL_TITLE)
                    || getJournalContent() !== (entry?.content ?? '') || hasJournalImageEdits();
                if (dirty && !confirm('編集中の内容を置き換えて下書きを開きますか？')) return;
                restoreJournalDraft(draft, key);
            }
            showJournalSaveFeedback('下書きを確認して、保存してください。');
        });
        const discard = document.createElement('button');
        discard.type = 'button';
        discard.className = 'btn btn-secondary';
        discard.textContent = '破棄';
        discard.setAttribute('aria-label', `${draft.title || DEFAULT_JOURNAL_TITLE} の下書きを破棄`);
        discard.addEventListener('click', () => {
            if (!confirm('この未保存の下書きを破棄しますか？')) return;
            setFailedJournalDraft(key, null);
            discardJournalDraft(draft.entryId, key);
            draft.pendingImageIds?.forEach(discardUnusedJournalImageDraft);
        });
        const row = document.createElement('div');
        row.append(button, discard);
        container.append(row);
    }
}

function discardJournalDraft(entryId, recoveryKey) {
    try {
        const draft = JSON.parse(localStorage.getItem('journal_draft'));
        if (draft && draft.entryId === entryId && (!recoveryKey || draft.recoveryKey === recoveryKey)) {
            localStorage.removeItem('journal_draft');
        }
    } catch (error) {
        console.warn('Could not clear journal draft:', error);
    }
}

function saveDraft() {
    const draft = captureJournalDraft();
    const { title, content } = draft;
    const entry = journalsData.find(item => item.id === currentEditingEntryId);
    if (!entry && !content && !draft.imageIds.length && (!title || title === DEFAULT_JOURNAL_TITLE)) {
        discardJournalDraft(currentEditingEntryId, journalEditorKey);
        return;
    }
    if (entry && title === entry.title && content === entry.content && sameJournalImages(draft.imageIds, entry.imageIds)) {
        discardJournalDraft(currentEditingEntryId, journalEditorKey);
        return;
    }

    try {
        localStorage.setItem('journal_draft', JSON.stringify(draft));
    } catch (error) {
        console.warn('Failed to store journal draft:', error);
        showToast('端末に下書きを保存できません。画面を閉じる前に本文をコピーしてください。', 'warning');
        return;
    }
    
    const status = document.getElementById('draft-status');
    if (status) {
        status.textContent = '下書き保存済み';
        status.style.display = 'inline';
        status.style.opacity = '1';
        
        if (saveDraftTimeout) clearTimeout(saveDraftTimeout);
        saveDraftTimeout = setTimeout(() => {
            status.style.opacity = '0';
            setTimeout(() => { status.style.display = 'none'; }, 500);
        }, 3000);
    }
}

/**
 * 印刷処理
 */
let printImageUrls = [];
async function printJournal() {
    // 印刷用エリアを取得
    const printArea = document.getElementById('print-area');
    if (!printArea) return;

    // 印刷用エリアを一旦リセット（古い内容の残分を完全に排除）
    const titleEl = document.createElement('h1');
    titleEl.id = 'print-title';
    const contentEl = document.createElement('div');
    contentEl.id = 'print-content';
    contentEl.className = 'markdown-body';
    const imageArea = document.createElement('div');
    imageArea.className = 'journal-print-images';
    printArea.replaceChildren(titleEl, imageArea, contentEl);
    
    // タイトルと内容を取得してサニタイズ
    const title = document.getElementById('journal-title').value.trim();
    const content = getJournalContent();
    
    titleEl.textContent = title || DEFAULT_JOURNAL_TITLE;
    
    SafeRender.renderMarkdownInto(contentEl, content, { journalMath: true });
    const button = document.getElementById('print-journal');
    try {
        button.disabled = true;
        printImageUrls.forEach(url => URL.revokeObjectURL(url));
        printImageUrls = [];
        await JournalImages.printInto(imageArea, JournalImages.snapshot(), printImageUrls);
        // Give iOS Safari time to lay out the loaded print content.
        await new Promise(resolve => requestAnimationFrame(() => setTimeout(resolve, 150)));
        window.print();
    } finally {
        button.disabled = false;
    }
}

/**
 * 下書きの確認と復元
 */
function restoreJournalDraft(draft, key = draft.recoveryKey ?? newJournalDraftKey()) {
    journalEntryRequest++;
    journalEntryLoading = false;
    journalEditorKey = key;
    document.getElementById('journal-title').value = draft.title ?? DEFAULT_JOURNAL_TITLE;
    if (easyMDE) easyMDE.value(draft.content);
    else document.getElementById('journal-content').value = draft.content;
    if (draft.date) {
        currentDate = draft.date;
        document.getElementById('journal-date').value = currentDate;
    }
    currentEditingEntryId = draft.entryId ?? null;
    journalEditorRevision = draft.revision;
    const entry = journalsData.find(item => item.id === currentEditingEntryId);
    journalEditorRecord = entry?.[RECORD_SUMMARY] ? null : entry;
    restoreJournalImagesFromRecord = draft.imageIds === undefined && currentEditingEntryId !== null && !entry;
    JournalImages.reset(draft.imageIds ?? entry?.imageIds, draft.pendingImageIds);
    isCreatingJournalEntry = currentEditingEntryId === null;
    isJournalListOpen = false;
    renderJournals(false);
    if (loadedJournalDate && loadedJournalDate !== currentDate && gasAPI.hasUrl()) loadJournals();
}

function checkDraft() {
    let draft;
    try {
        draft = JSON.parse(localStorage.getItem('journal_draft'));
    } catch (error) {
        console.warn('Could not read journal draft:', error);
        return;
    }
    if (!draft || (draft.gasUrl !== undefined && draft.gasUrl !== gasAPI.url)) return;
    const now = new Date().getTime();
    
    // 24時間以内の下書きがあれば確認
    if (now - draft.timestamp < 24 * 60 * 60 * 1000) {
        const timeStr = new Date(draft.timestamp).toLocaleTimeString();
        if (confirm(`未保存の下書き（${timeStr}）があります。復元しますか？`)) {
            restoreJournalDraft(draft);
            if (!draft.recoveryKey && !restoreJournalImagesFromRecord) saveDraft();
        } else {
            localStorage.removeItem('journal_draft');
        }
    }
}

// イベントリスナー
document.addEventListener('DOMContentLoaded', () => {
    document.getElementById('journal-title').value = DEFAULT_JOURNAL_TITLE;
    document.getElementById('journal-date').value = currentDate;
    document.getElementById('journal-date').addEventListener('change', onDateChange);
    document.getElementById('prev-day').addEventListener('click', () => changeDate(-1));
    document.getElementById('next-day').addEventListener('click', () => changeDate(1));
    document.getElementById('save-journal').addEventListener('click', saveJournal);
    document.getElementById('print-journal').addEventListener('click', printJournal);
    document.getElementById('new-entry').addEventListener('click', createNewEntry);
    JournalImages.init();
    window.addEventListener('afterprint', () => {
        printImageUrls.forEach(url => URL.revokeObjectURL(url));
        printImageUrls = [];
    });
    const listToggle = document.getElementById('journal-list-toggle');
    if (listToggle) {
        listToggle.addEventListener('click', () => {
            isJournalListOpen = !isJournalListOpen;
            updateJournalLayoutState();
        });
    }
    
    let autoSaveTimer;
    function scheduleDraft() {
        clearTimeout(autoSaveTimer);
        autoSaveTimer = setTimeout(saveDraft, 5000);
    }
    if (typeof EasyMDE !== 'undefined') {
        easyMDE = new EasyMDE({
            element: document.getElementById('journal-content'),
            spellChecker: false,
            autoDownloadFontAwesome: false,
            sideBySideFullscreen: false,
            hideIcons: ['guide'],
            showIcons: ['code', 'table', 'horizontal-rule', 'strikethrough'],
            status: false,
            minHeight: '250px',
            previewRender: text => SafeRender.markdownToSafeHtml(text, { journalMath: true }).html,
            renderingConfig: {
                singleLineBreaks: true,
                codeSyntaxHighlighting: true // highlight.js を有効化
            }
        });

        configureIOSNativeSelection(easyMDE.codemirror);

        // 変更を監視してオートセーブ (5秒ごと)
        easyMDE.codemirror.on('change', (editor, change) => {
            if (change.origin !== 'setValue') scheduleDraft();
        });
    } else {
        document.getElementById('journal-content').addEventListener('input', scheduleDraft);
    }
    document.getElementById('journal-title').addEventListener('input', scheduleDraft);
    try {
        for (const key of Object.keys(localStorage)) {
            if (key.startsWith(failedDraftPrefix)) {
                failedJournalDrafts.set(key.slice(failedDraftPrefix.length), JSON.parse(localStorage.getItem(key)));
            }
        }
        renderFailedJournalDrafts();
    } catch (error) {
        console.warn('Could not read failed Journal submissions:', error);
    }
    checkDraft();

    // 検索イベント
    const journalSearch = document.getElementById('journal-search');
    if (journalSearch) {
        let searchTimer;
        journalSearch.addEventListener('input', () => {
            clearTimeout(searchTimer);
            if (journalSearch.value.trim() && loadedJournalDate !== undefined) {
                searchTimer = setTimeout(loadJournals, 220);
            } else {
                renderJournals(false);
            }
        });
    }
});

/**
 * Journal削除
 */
async function deleteJournalEntry(entryId) {
    if (journalWritePending) return;
    if (!DataAPI.canWrite('journals')) {
        showJournalSaveFeedback(DataAPI.readOnlyMessage('journals'), 'warning');
        return;
    }
    if (!confirm('このエントリを削除してもよろしいですか？')) {
        return;
    }

    showLoading(true);
    try {
        const result = await saveJournals(journalsData.filter(entry => entry.id !== entryId), 'Journal の削除', [], {
            id: entryId, expected: DataAPI.recordRevision('journals', entryId), record: null
        });
        if (!result) return;
        reportJournalSaved(result, 'Journal の削除');
    } finally {
        showLoading(false);
    }
    discardJournalDraft(entryId);
    const deletedSelection = currentEditingEntryId === entryId;
    if (deletedSelection) {
        isJournalListOpen = true;
        clearEditor();
    }
    renderJournals(deletedSelection);
}
