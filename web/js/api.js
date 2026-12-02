/**
 * API連携モジュール
 * データの実体（tasks, journals）は Google Apps Script (GAS) 経由で Google Drive に保存します。
 * GitHub API は、リポジトリ設定などの非機密情報の管理に使用します。
 */

const API_CONFIG = {
    // GAS設定
    gasUrl: localStorage.getItem('gas_url') || '', // デプロイしたウェブアプリのURL
    
    // GitHub設定（従来通り。設定や他の公開ファイルの管理に使用可能）
    owner: 'inata169',
    repo: 'MP-LogManager',
    branch: 'main',
    tasksPath: 'data/tasks.json',
    journalsPath: 'data/journals.json'
};

/**
 * リポジトリ設定を取得（localStorage or URLからの自動抽出）
 */
function getRepoConfig() {
    const storageOwner = localStorage.getItem('github_owner');
    const storageRepo = localStorage.getItem('github_repo');

    if (storageOwner && storageRepo) {
        return { owner: storageOwner, repo: storageRepo };
    }

    const host = window.location.host;
    const pathParts = window.location.pathname.split('/').filter(p => p);

    if (host.endsWith('.github.io')) {
        const owner = host.split('.')[0];
        const repo = pathParts[0] || API_CONFIG.repo;
        return { owner, repo };
    }

    return { owner: API_CONFIG.owner, repo: API_CONFIG.repo };
}

// 初期化時に設定を反映
const activeConfig = getRepoConfig();
API_CONFIG.owner = activeConfig.owner;
API_CONFIG.repo = activeConfig.repo;

/**
 * Google Apps Script API クラス
 */
class GasAPI {
    constructor(url = API_CONFIG.gasUrl) {
        this.url = url;
    }

    setUrl(url) {
        if (this.url !== url) DataAPI.collectionReads.clear();
        this.url = url;
        localStorage.setItem('gas_url', url);
        API_CONFIG.gasUrl = url;
    }

    hasUrl() {
        return !!this.url;
    }

    async fetchData(type, params = {}) {
        if (!this.hasUrl()) throw new Error('GAS URLが設定されていません');
        
        try {
            // 指数バックオフを伴うリトライを適用
            const query = new URLSearchParams({ ...params, type, t: Date.now() });
            const response = await this.fetchWithRetry(`${this.url}?${query}`);
            if (!response.ok) throw new Error(`HTTP Error: ${response.status}`);
            
            const data = await response.json();
            if (data && data.error) {
                throw new Error(`GAS Error: ${data.error}`);
            }
            return data;
        } catch (error) {
            console.error(`FetchData failed (${type}):`, error);
            if (error.message === 'Failed to fetch') {
                throw new Error('ネットワークエラーまたはGASのクォータ制限により、データ取得に失敗しました。');
            }
            throw error;
        }
    }

    async updateData(type, data) {
        if (!this.hasUrl()) throw new Error('GAS URLが設定されていません');
        const started = performance.now();
        const body = JSON.stringify({ type, data });
        const jsonBytes = DataAPI._byteLength(body);
        const sending = performance.now();
        let status = 'error';
        try {
            const result = await this.postData(type, body);
            status = result?.status || 'success';
            return result;
        } finally {
            const finished = performance.now();
            DataAPI._recordMetric({
                operation: 'save', type, status, itemCount: DataAPI._itemCount(data),
                jsonBytes, stringifyMs: sending - started, fetchMs: finished - sending,
                parseMs: 0, totalMs: finished - started
            });
        }
    }

    async postData(type, body) {
        const url = this.url;
        try {
            // 診断で CORS OK だったため、mode: 'cors' を試行してレスポンスを受け取れるようにする
            const response = await this.fetchWithTimeout(url, {
                method: 'POST',
                mode: 'cors', // no-cors から変更してレスポンスを読み取れるようにする
                headers: {
                    'Content-Type': 'text/plain' // GAS doPost は text/plain で受け取るのが安定
                },
                body
            }, 15000);

            if (!response.ok) {
                if (type === 'collection_record') throw new Error(`HTTP Error: ${response.status}`);
                // CORS で失敗した場合は no-cors で再試行（フォールバック）
                console.warn(`POST cors failed (${response.status}), retrying with no-cors...`);
                await this.fetchWithTimeout(url, {
                    method: 'POST',
                    mode: 'no-cors',
                    headers: { 'Content-Type': 'text/plain' },
                    body
                }, 15000);
                return { status: 'requested (fallback)' };
            }

            const result = await response.json();
            if (result && result.error) {
                throw new Error(`GAS Error: ${result.error}`);
            }
            return result;
        } catch (error) {
            console.error(`UpdateData failed (${type}):`, error);
            // エラー時も最小限の情報を返す
            if (error.name === 'TypeError' && error.message === 'Failed to fetch') {
                // おそらく CORS ブロック
                return { status: 'cors_blocked', message: 'CORSによりレスポンスを読み取れません。GASの権限承認を確認してください。' };
            }
            throw error;
        }
    }

    async ping() {
        if (!this.hasUrl()) return { ok: false, error: 'URL未設定' };
        try {
            const response = await this.fetchWithTimeout(`${this.url}?type=ping&t=${Date.now()}`, {}, 5000);
            if (!response.ok) return { ok: false, error: `HTTP ${response.status}` };
            
            const data = await response.json();
            if (data && data.error) return { ok: false, error: data.error };
            return { ok: true };
        } catch (e) {
            let msg = e.message;
            if (e.name === 'AbortError') msg = 'タイムアウト (5秒)';
            
            // クォータ超過や一般的なGASエラーの推測
            if (msg.includes('Failed to fetch') || msg.includes('NetworkError')) {
                msg = 'ネットワークエラーまたはクォータ制限の可能性があります';
            }
            
            console.error('Ping failed:', e);
            return { ok: false, error: msg, details: e.stack };
        }
    }

    /**
     * 詳細な診断を実行 (mode: 'cors' を試走)
     */
    async diagnose() {
        if (!this.hasUrl()) return { ok: false, error: 'URL未設定' };
        
        const results = {
            url: this.url,
            steps: []
        };

        // Step 1: Normal Ping (no-cors)
        results.steps.push({ name: 'Basic Connectivity (no-cors)', status: 'testing...' });
        const pingResult = await this.ping();
        results.steps[0].status = pingResult.ok ? 'OK' : 'Failed';
        results.steps[0].error = pingResult.error;

        // Step 2: CORS Check (may fail by design, but gives info)
        results.steps.push({ name: 'CORS Diagnostic (cors)', status: 'testing...' });
        try {
            const response = await this.fetchWithTimeout(`${this.url}?type=ping&t=${Date.now()}`, {
                mode: 'cors'
            }, 5000);
            results.steps[1].status = response.ok ? 'OK' : `HTTP ${response.status}`;
        } catch (e) {
            results.steps[1].status = 'Blocked/Error';
            results.steps[1].error = e.message;
            if (e.name === 'TypeError' && e.message === 'Failed to fetch') {
                results.steps[1].hint = 'CORS制約またはURLが無効です（GASのWebアプリ設定を確認してください）';
            }
        }

        // Step 3: Quota/Response Check (via Proxy if possible, but here we just check if it was ever successful)
        results.ok = pingResult.ok;
        return results;
    }

    /**
     * タイムアウト付きフェッチ
     */
    async fetchWithTimeout(resource, options = {}, timeout = 10000) {
        const controller = new AbortController();
        const id = setTimeout(() => controller.abort(), timeout);
        
        try {
            const response = await fetch(resource, {
                ...options,
                signal: controller.signal
            });
            clearTimeout(id);
            return response;
        } catch (error) {
            clearTimeout(id);
            throw error;
        }
    }

    /**
     * 指数バックオフを伴うオートリトライ付きフェッチ
     */
    async fetchWithRetry(resource, options = {}, retries = 3, backoff = 1000) {
        try {
            const response = await this.fetchWithTimeout(resource, options);
            if (response.ok) return response;
            
            if (retries > 0 && (response.status >= 500 || response.status === 408)) {
                await new Promise(resolve => setTimeout(resolve, backoff));
                return this.fetchWithRetry(resource, options, retries - 1, backoff * 2);
            }
            return response;
        } catch (error) {
            if (retries > 0 && error.name !== 'AbortError') {
                await new Promise(resolve => setTimeout(resolve, backoff));
                return this.fetchWithRetry(resource, options, retries - 1, backoff * 2);
            }
            throw error;
        }
    }
}

/**
 * 従来の GitHub API クラス (設定管理用)
 */
class GitHubAPI {
    constructor() {
        this.token = localStorage.getItem('github_token') || '';
        this.baseUrl = 'https://api.github.com';
    }

    setToken(token) {
        this.token = token;
        localStorage.setItem('github_token', token);
    }

    hasToken() {
        return !!this.token;
    }

    async request(endpoint, options = {}) {
        const url = `${this.baseUrl}${endpoint}`;
        const headers = {
            'Accept': 'application/vnd.github.v3+json',
            ...options.headers
        };

        if (this.token) {
            headers['Authorization'] = `token ${this.token}`;
        }

        const response = await fetch(url, {
            ...options,
            headers
        });

        if (!response.ok) {
            throw new Error(`GitHub API Error: ${response.status} ${response.statusText}`);
        }

        return response.json();
    }
}

// グローバルインスタンス
const githubAPI = new GitHubAPI();
const gasAPI = new GasAPI();

let collectionCacheDatabase;
const RECORD_SUMMARY = Symbol('record-summary');

function viewRecords(response) {
    return response.list ? response.records.map(record => ({ ...record, [RECORD_SUMMARY]: true })) : response.records;
}

async function useCollectionCache(key, value) {
    try {
        if (!collectionCacheDatabase) {
            collectionCacheDatabase = new Promise((resolve, reject) => {
                const request = indexedDB.open('mp-logmanager-collections', 1);
                request.onupgradeneeded = () => request.result.createObjectStore('views');
                request.onsuccess = () => resolve(request.result);
                request.onerror = () => reject(request.error);
                request.onblocked = () => reject(new Error('Collection cache is blocked.'));
            });
        }
        const db = await collectionCacheDatabase;
        const writing = value !== undefined;
        return await new Promise((resolve, reject) => {
            const transaction = db.transaction('views', writing ? 'readwrite' : 'readonly');
            const store = transaction.objectStore('views');
            const request = writing ? store.put(value, key) : store.get(key);
            transaction.oncomplete = () => resolve(request.result);
            transaction.onabort = () => reject(transaction.error);
        });
    } catch (error) {
        // Caching is optional. Writes always require validation with the active GAS endpoint.
        return undefined;
    }
}

/**
 * データの統合取得・更新関数（フロントエンドからはこれを呼ぶ）
 */
const DataAPI = {
    // キャッシュユーティリティ
    _setCache(key, data) {
        const cacheKey = `cache_${key}`;
        try {
            // Drop the previous snapshot first so a quota error cannot leave stale data behind.
            localStorage.removeItem(cacheKey);
            localStorage.setItem(cacheKey, JSON.stringify({
                url: gasAPI.url,
                data,
                timestamp: Date.now()
            }));
        } catch (error) {
            console.warn('Could not store the offline cache:', key, error.name);
        }
    },
    _getCache(key) {
        try {
            const raw = localStorage.getItem(`cache_${key}`);
            const cached = raw ? JSON.parse(raw) : null;
            return cached?.url === gasAPI.url && this._isRecordArray(cached.data) ? cached : null;
        } catch (error) {
            console.warn('Could not read the offline cache:', key, error.name);
            return null;
        }
    },
    
    lastError: null,
    
    _setLastError(error) {
        this.lastError = {
            message: error.message,
            timestamp: new Date().toISOString(),
            stack: error.stack
        };
        console.error('DataAPI Error logged:', error);
    },

    // A collection may only be replaced after reading it from the active deployment.
    collectionReads: new Map(),

    readOnlyMessage(type) {
        const label = type === 'tasks' ? 'タスク' : 'ジャーナル';
        return `${label}を保存・同期するには、接続を確認して更新ボタンで最新データを読み込んでください。`;
    },

    canWrite(type) {
        const read = this.collectionReads.get(type);
        return Boolean(read?.ready && read.url === gasAPI.url);
    },

    usesRecords(type) {
        return this.collectionReads.get(type)?.revisions instanceof Map;
    },

    recordRevision(type, id) {
        return this.collectionReads.get(type)?.revisions?.get(id);
    },

    _isRecordArray(data) {
        return Array.isArray(data) && data.every(item => item && typeof item === 'object' && !Array.isArray(item));
    },

    async _getCollection(type, date, showCached, list = false) {
        const read = { url: gasAPI.url, ready: false };
        this.collectionReads.set(type, read);
        const key = JSON.stringify([read.url, type, date ? 'day' : 'all', list]);
        const lookup = useCollectionCache(key);
        const cachedView = await Promise.race([lookup, new Promise(resolve => setTimeout(resolve, 120))]);
        if (this.collectionReads.get(type) !== read || gasAPI.url !== read.url) return null;
        const cached = cachedView?.date === (date ?? null) && /^[a-f0-9-]{36}$/i.test(cachedView.snapshot ?? '')
            && this._isRecordArray(cachedView.records) ? cachedView : null;
        if (cached && showCached) showCached(viewRecords(cached));
        try {
            let response = await gasAPI.fetchData(type, {
                format: 'records', ...(date ? { date } : {}), ...(list ? { view: 'list' } : {}), ...(cached ? { known: cached.snapshot } : {})
            });
            if (this.collectionReads.get(type) !== read) return null;
            if (response?.unchanged) {
                if (!cached || response.snapshot !== cached.snapshot || response.date !== cached.date) {
                    throw new Error('キャッシュとGASの版が一致しません。');
                }
                response = cached;
            }
            const recordsMode = response?.format === 'records';
            const data = recordsMode ? response.records : response;
            if (!this._isRecordArray(data)) {
                throw new Error('GAS が返したデータの形式を確認してください。');
            }
            if (recordsMode) {
                const revisions = new Map(response.revisions);
                if (response.date !== (date ?? null) || revisions.size !== data.length || data.some(record =>
                    !/^[a-f0-9]{64}$/.test(revisions.get(record.id) ?? '') || (date && record.date !== date))) {
                    throw new Error('GAS が返した記録の版を確認できません。');
                }
                read.revisions = revisions;
                if (response !== cached && /^[a-f0-9-]{36}$/i.test(response.snapshot ?? '')) useCollectionCache(key, response);
            }
            read.date = recordsMode ? date : undefined;
            read.list = recordsMode && response.list === true;
            if (!read.date && !read.list) this._setCache(type, data);
            read.ready = true;
            return { [type]: recordsMode ? viewRecords(response) : data, sha: null, isCache: false, date: read.date };
        } catch (error) {
            if (this.collectionReads.get(type) !== read) return null;
            this._setLastError(error);
            const offline = cached ? viewRecords(cached) : this._getCache(type)?.data;
            if (offline) {
                console.warn(`Using cached ${type} due to error:`, error);
                return { [type]: offline, sha: null, isCache: true, error: error.message, date: cached ? date : undefined };
            }
            throw error;
        }
    },

    async _updateCollection(type, data, change) {
        if (!this.canWrite(type)) throw new Error(this.readOnlyMessage(type));
        const read = this.collectionReads.get(type);
        const indexed = this.usesRecords(type);
        if (indexed && (!change || change.expected === undefined)) {
            throw new Error('編集開始時の版を確認できません。本文を控え、最新の記録を開き直してください。');
        }
        const result = indexed
            ? await gasAPI.updateData('collection_record', { collection: type, ...change })
            : await gasAPI.updateData(type, data);
        if (result.status === 'conflict') {
            throw new Error('別の端末で記録が変更または削除されました。編集中の内容を控え、最新の記録を確認してください。');
        }
        if (indexed && (result.status !== 'success' || !/^[a-f0-9]{64}$/.test(result.revision ?? ''))) {
            throw new Error('Driveへの保存を確認できません。同じ内容で再保存できます。');
        }
        if (this.collectionReads.get(type) === read && !this.isUnconfirmedSaveResult(result)) {
            if (indexed) {
                if (change.record === null) read.revisions.delete(change.id);
                else read.revisions.set(change.id, result.revision);
            }
            if (!read.date && !read.list) this._setCache(type, data);
        }
        return result;
    },

    getTasks(showCached, list = true) { return this._getCollection('tasks', undefined, showCached, list); },
    updateTasks(tasks, change) { return this._updateCollection('tasks', tasks, change); },
    getJournals(date, showCached) { return this._getCollection('journals', date, showCached, Boolean(date)); },
    updateJournals(journals, change) { return this._updateCollection('journals', journals, change); },
    async getRecord(type, id) {
        const url = gasAPI.url;
        const response = await gasAPI.fetchData(type, { format: 'record', id: JSON.stringify(id) });
        if (gasAPI.url !== url || response.status !== 'success' || response.record?.id !== id
            || !/^[a-f0-9]{64}$/.test(response.revision ?? '')) throw new Error('最新の記録を取得できません。');
        return response;
    },
    async tasksForSync(tasks) {
        if (!tasks.some(task => task[RECORD_SUMMARY])) return tasks;
        const url = gasAPI.url;
        const records = await gasAPI.fetchData('tasks');
        if (url !== gasAPI.url || !this._isRecordArray(records)) throw new Error('同期用のタスクを取得できません。');
        return records;
    },
    async getJournalImage(key) {
        const url = gasAPI.url;
        const image = await gasAPI.fetchData('journal_image', { key });
        if (url !== gasAPI.url || image?.key !== key) throw new Error('Journal image unavailable.');
        return image;
    },
    async uploadJournalImage(key, mime, base64) {
        if (!this.canWrite('journals')) throw new Error(this.readOnlyMessage('journals'));
        const result = await gasAPI.updateData('journal_image', { key, mime, base64 });
        if (result?.status !== 'success' || result.key !== key) {
            throw new Error('画像の保存を確認できませんでした。');
        }
    },

    // Sync
    async syncCalendar(tasks) {
        if (!this.canWrite('tasks')) throw new Error(this.readOnlyMessage('tasks'));
        // [Optimization] 個別に同期OFF設定されているタスク、および完了済みタスクを除外
        const syncTasks = tasks.filter(t => t.sync_calendar !== false && t.status !== 'DONE');
        return await gasAPI.updateData('sync_calendar', syncTasks);
    },
    async syncGTasks(tasks) {
        if (!this.canWrite('tasks')) throw new Error(this.readOnlyMessage('tasks'));
        // [Optimization] 同様にフィルタリング
        const activeTasks = tasks.filter(t => t.status !== 'DONE');
        return await gasAPI.updateData('sync_gtasks', activeTasks);
    }
};
DataAPI.SIZE_WARNING_BYTES = 500 * 1024;
DataAPI.SIZE_HIGH_WARNING_BYTES = 1.5 * 1024 * 1024;
DataAPI.SIZE_CRITICAL_BYTES = 3 * 1024 * 1024;
DataAPI.lastMetrics = null;

DataAPI._byteLength = function(text) {
    if (typeof TextEncoder !== 'undefined') {
        return new TextEncoder().encode(text || '').length;
    }
    return (text || '').length;
};

DataAPI._itemCount = function(data) {
    return Array.isArray(data) ? data.length : 0;
};

DataAPI._estimatePayload = function(data) {
    const started = performance.now();
    const json = JSON.stringify(data);
    return {
        bytes: this._byteLength(json),
        stringifyMs: performance.now() - started
    };
};

DataAPI._recordMetric = function(metric) {
    this.lastMetrics = {
        ...metric,
        jsonKB: Math.round((metric.jsonBytes / 1024) * 10) / 10,
        timestamp: new Date().toISOString()
    };
    console.info('[DataAPI metrics]', this.lastMetrics);
};

DataAPI.getLargeDataWarning = function(type) {
    const metric = this.lastMetrics;
    if (!metric || metric.type !== type || !metric.jsonBytes) return null;
    if (metric.jsonBytes >= this.SIZE_CRITICAL_BYTES) {
        return `${type} の送信データは約 ${metric.jsonKB} KB です。通信環境によっては保存や読み込みに時間がかかります。`;
    }
    if (metric.jsonBytes >= this.SIZE_HIGH_WARNING_BYTES) {
        return `${type} data is about ${metric.jsonKB} KB. Save/load may be noticeably slower.`;
    }
    if (metric.jsonBytes >= this.SIZE_WARNING_BYTES) {
        return `${type} data is about ${metric.jsonKB} KB. Save/load may slow down as data grows.`;
    }
    return null;
};

DataAPI.isUnconfirmedSaveResult = function(result) {
    return result?.status === 'cors_blocked' || result?.status === 'requested (fallback)';
};

const originalGasFetchData = gasAPI.fetchData.bind(gasAPI);
gasAPI.fetchData = async function(type, params) {
    if (type === 'journal_image') return originalGasFetchData(type, params);
    const started = performance.now();
    try {
        const data = await originalGasFetchData(type, params);
        const estimate = DataAPI._estimatePayload(data);
        DataAPI._recordMetric({
            operation: 'load',
            type,
            status: 'success',
            itemCount: DataAPI._itemCount(data?.records ?? data),
            jsonBytes: estimate.bytes,
            stringifyMs: estimate.stringifyMs,
            fetchMs: performance.now() - started,
            parseMs: 0,
            totalMs: performance.now() - started
        });
        return data;
    } catch (error) {
        DataAPI._recordMetric({
            operation: 'load',
            type,
            status: 'error',
            itemCount: 0,
            jsonBytes: 0,
            stringifyMs: 0,
            fetchMs: performance.now() - started,
            parseMs: 0,
            totalMs: performance.now() - started
        });
        throw error;
    }
};
