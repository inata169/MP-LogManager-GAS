/**
 * Journal管理モジュール
 */

const DEFAULT_JOURNAL_TITLE = 'Daily Log';
let journalsData = [];
let journalsSha = '';
let currentDate = formatLocalJournalDate(new Date());
let currentEditingEntryId = null;
let isCreatingJournalEntry = false;
let easyMDE = null;
let saveDraftTimeout = null;
let isJournalListOpen = false;
let journalWritePending = false;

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
    try {
        showLoading(true);
        const { journals, sha, isCache, error } = await DataAPI.getJournals();
        const selectedId = currentEditingEntryId;
        const before = journalsData.find(entry => entry.id === selectedId);
        const title = document.getElementById('journal-title').value;
        const content = getJournalContent();
        const preserveEditor = selectedId === null
            ? isCreatingJournalEntry || title !== DEFAULT_JOURNAL_TITLE || content !== ''
            : !before || title !== String(before.title ?? '') || content !== String(before.content ?? '');
        journalsData = journals || [];
        journalsSha = sha;
        if (!preserveEditor && selectedId !== null) {
            if (journalsData.some(entry => entry.id === selectedId)) {
                loadJournalEntry(selectedId);
            } else {
                clearEditor();
            }
        }
        renderJournals(!preserveEditor);

        if (isCache) {
            // Tasks側と重複を避けるため、ここではクラス付与のみ行う
            document.getElementById('app-main').classList.add('cache-mode');
        }
    } catch (error) {
        console.error('Failed to load journals:', error);
        showToast(`Journalの読み込みに失敗しました: ${error.message}`, 'error');
    } finally {
        showLoading(false);
    }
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
    preview.textContent = `${String(entry.content ?? '').substring(0, 50)}...`;

    const deleteButton = document.createElement('button');
    deleteButton.type = 'button';
    deleteButton.className = 'journal-delete-btn';
    deleteButton.title = '削除';
    deleteButton.setAttribute('aria-label', `削除: ${String(entry.title ?? '')}`);
    deleteButton.textContent = '🗑️';
    deleteButton.addEventListener('click', event => {
        event.stopPropagation();
        deleteJournalEntry(entry.id);
    });

    info.append(title, preview);
    item.append(info, deleteButton);
    item.addEventListener('click', () => loadJournalEntry(entry.id));
    return item;
}

/**
 * Journalエントリをエディタに読み込み
 */
function loadJournalEntry(entryId) {
    const entry = journalsData.find(j => j.id === entryId);
    if (!entry) return;

    currentEditingEntryId = entryId;
    isCreatingJournalEntry = false;
    isJournalListOpen = false;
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
    currentEditingEntryId = null;
    isCreatingJournalEntry = false;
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
    isJournalListOpen = false;
    clearEditor();
    showJournalSaveFeedback('');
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
    feedback.textContent = sizeWarning ? `${message}\n${sizeWarning}` : message;
}

/**
 * Journal保存
 */
async function saveJournal() {
    if (journalWritePending) return;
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
    if (!content.trim()) {
        showJournalSaveFeedback('内容を入力してください', 'warning');
        return;
    }

    const editingId = currentEditingEntryId;
    const date = currentDate;
    const existing = journalsData.find(entry => entry.id === editingId);
    if (editingId !== null && !existing &&
        !confirm('元のエントリが見つかりません。この内容を選択中の日付に新規保存しますか？')) {
        return;
    }
    const saved = existing ? { ...existing, title, content } : {
        id: journalsData.reduce((max, entry) => Math.max(max, Number(entry.id) || 0), 0) + 1,
        date, title, content, created_at: new Date().toISOString()
    };
    const nextEntries = existing
        ? journalsData.map(entry => entry === existing ? saved : entry)
        : [...journalsData, saved];

    if (!await saveJournals(nextEntries)) {
        saveDraft();
        return;
    }
    if (currentEditingEntryId === editingId && currentDate === date) {
        currentEditingEntryId = saved.id;
        isCreatingJournalEntry = false;
        if (titleInput.value === rawTitle && getJournalContent() === rawContent) {
            titleInput.value = title;
            discardJournalDraft(editingId);
        } else {
            saveDraft();
        }
    }
    renderJournals(false);
}

/**
 * GAS に受け付けられた内容だけを一覧に反映する。
 */
async function saveJournals(nextEntries) {
    journalWritePending = true;
    try {
        showLoading(true);
        showJournalSaveFeedback('Journal を保存しています…');
        const result = await DataAPI.updateJournals(nextEntries);
        journalsData = nextEntries;
        if (result.content && result.content.sha) {
            journalsSha = result.content.sha;
        }
        const unconfirmed = DataAPI.isUnconfirmedSaveResult(result);
        const sizeWarning = DataAPI.getLargeDataWarning('journals') || '';
        const message = unconfirmed
            ? '保存リクエストを送りました。更新ボタンで反映を確認してください。'
            : 'Journal を保存しました。';
        showJournalSaveFeedback(message, unconfirmed || sizeWarning ? 'warning' : 'success', sizeWarning);
        return true;
    } catch (error) {
        console.error('Failed to save journals:', error);
        showJournalSaveFeedback('Journal の保存に失敗しました。', 'error');
        return false;
    } finally {
        journalWritePending = false;
        showLoading(false);
    }
}

/**
 * 日付変更
 */
function changeDate(days) {
    const date = new Date(`${currentDate}T12:00:00`);
    date.setDate(date.getDate() + days);
    currentDate = formatLocalJournalDate(date);
    document.getElementById('journal-date').value = currentDate;
    currentEditingEntryId = null;
    isJournalListOpen = false;
    renderJournals();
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
    currentDate = input.value;
    currentEditingEntryId = null;
    isJournalListOpen = false;
    renderJournals();
}

function getJournalContent() {
    return easyMDE ? easyMDE.value() : document.getElementById('journal-content').value;
}

function discardJournalDraft(entryId) {
    try {
        const draft = JSON.parse(localStorage.getItem('journal_draft'));
        if (draft && draft.entryId === entryId) localStorage.removeItem('journal_draft');
    } catch (error) {
        console.warn('Could not clear journal draft:', error);
    }
}

function saveDraft() {
    const title = document.getElementById('journal-title').value;
    const content = getJournalContent();
    const entry = journalsData.find(item => item.id === currentEditingEntryId);
    if (!content && (!title || (currentEditingEntryId === null && title === DEFAULT_JOURNAL_TITLE))) return;
    if (entry && title === entry.title && content === entry.content) {
        discardJournalDraft(currentEditingEntryId);
        return;
    }

    const draft = {
        title,
        content,
        date: currentDate,
        timestamp: new Date().getTime(),
        entryId: currentEditingEntryId
    };
    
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
function printJournal() {
    // 印刷用エリアを取得
    const printArea = document.getElementById('print-area');
    if (!printArea) return;

    // 印刷用エリアを一旦リセット（古い内容の残分を完全に排除）
    const titleEl = document.createElement('h1');
    titleEl.id = 'print-title';
    const contentEl = document.createElement('div');
    contentEl.id = 'print-content';
    contentEl.className = 'markdown-body';
    printArea.replaceChildren(titleEl, contentEl);
    
    // タイトルと内容を取得してサニタイズ
    const title = document.getElementById('journal-title').value.trim();
    const content = getJournalContent();
    
    titleEl.textContent = title || DEFAULT_JOURNAL_TITLE;
    
    SafeRender.renderMarkdownInto(contentEl, content, { journalMath: true });
    
    // iOS Safari のレンダリング遅延対策として、少し待機してから印刷
    requestAnimationFrame(() => {
        setTimeout(() => {
            window.print();
        }, 150); 
    });
}

/**
 * 下書きの確認と復元
 */
function checkDraft() {
    let draft;
    try {
        draft = JSON.parse(localStorage.getItem('journal_draft'));
    } catch (error) {
        console.warn('Could not read journal draft:', error);
        return;
    }
    if (!draft) return;
    const now = new Date().getTime();
    
    // 24時間以内の下書きがあれば確認
    if (now - draft.timestamp < 24 * 60 * 60 * 1000) {
        const timeStr = new Date(draft.timestamp).toLocaleTimeString();
        if (confirm(`未保存の下書き（${timeStr}）があります。復元しますか？`)) {
            document.getElementById('journal-title').value = draft.title ?? DEFAULT_JOURNAL_TITLE;
            if (easyMDE) easyMDE.value(draft.content);
            else document.getElementById('journal-content').value = draft.content;
            if (draft.date) {
                currentDate = draft.date;
                document.getElementById('journal-date').value = currentDate;
            }
            currentEditingEntryId = draft.entryId ?? null;
            isCreatingJournalEntry = currentEditingEntryId === null;
            isJournalListOpen = false;
            updateJournalLayoutState();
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
    checkDraft();

    // 検索イベント
    const journalSearch = document.getElementById('journal-search');
    if (journalSearch) {
        journalSearch.addEventListener('input', () => {
            renderJournals(false);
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

    if (!await saveJournals(journalsData.filter(entry => entry.id !== entryId))) return;
    discardJournalDraft(entryId);
    const deletedSelection = currentEditingEntryId === entryId;
    if (deletedSelection) {
        isJournalListOpen = true;
        clearEditor();
    }
    renderJournals(deletedSelection);
}
