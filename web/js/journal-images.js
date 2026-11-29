const JournalImages = (() => {
    const maxBytes = 8 * 1024 * 1024;
    const imageTypes = new Set(['image/png', 'image/jpeg', 'image/webp']);
    const validId = id => typeof id === 'string' && /^[0-9a-f]{32}$/.test(id);
    const scope = gasAPI.url;
    const staged = new Map();
    const uploaded = new Set();
    const thumbnails = new Map();
    let database;
    let attachments = [];
    let editNumber = 0;
    let pickerEdit;

    function draftStore(mode, operation) {
        database ??= new Promise((resolve, reject) => {
            const open = indexedDB.open('mp-logmanager-journal-images', 1);
            open.onupgradeneeded = () => open.result.createObjectStore('drafts');
            open.onsuccess = () => resolve(open.result);
            open.onerror = () => reject(open.error);
        });
        return database.then(db => new Promise((resolve, reject) => {
            const transaction = db.transaction('drafts', mode);
            const request = operation(transaction.objectStore('drafts'));
            transaction.oncomplete = () => resolve(request.result);
            transaction.onabort = () => reject(transaction.error);
        }));
    }

    function storeKey(id) {
        return JSON.stringify([scope, id]);
    }

    function imageStatus(message) {
        document.getElementById('journal-image-status').textContent = message;
    }

    function addFiles(files) {
        const errors = new Set();
        let added = false;
        for (const file of files) {
            if (!imageTypes.has(file.type)) {
                errors.add('PNG、JPEG、WebP の画像を選択してください。');
                continue;
            }
            if (!file.size || file.size > maxBytes) {
                errors.add('画像は1枚あたり8 MiBまでです。');
                continue;
            }
            const id = Array.from(crypto.getRandomValues(new Uint8Array(16)), byte => byte.toString(16).padStart(2, '0')).join('');
            staged.set(id, file);
            attachments.push({ id, pending: true });
            added = true;
            const editor = editNumber;
            draftStore('readwrite', store => store.put(file, storeKey(id)))
                .then(() => staged.delete(id))
                .catch(() => {
                    if (editor === editNumber && attachments.some(attachment => attachment.id === id)) {
                        imageStatus('画像の下書きを端末に保存できません。画面を閉じる前に日報を保存してください。');
                    }
                });
        }
        imageStatus([...errors].join(' '));
        if (added) {
            render();
            saveDraft();
        }
    }

    function getLocal(id) {
        return staged.get(id) || draftStore('readonly', store => store.get(storeKey(id))).catch(() => null);
    }

    async function getBlob(attachment) {
        if (attachment.pending) {
            const local = await getLocal(attachment.id);
            if (local) return local;
        }
        const { base64, mime } = await DataAPI.getJournalImage(attachment.id);
        if (!imageTypes.has(mime) || typeof base64 !== 'string'
            || base64.length > Math.ceil(maxBytes / 3) * 4) throw new Error('Unsupported Journal image.');
        const bytes = Uint8Array.from(atob(base64), character => character.charCodeAt(0));
        if (!bytes.length || bytes.length > maxBytes) throw new Error('Unsupported Journal image.');
        return new Blob([bytes], { type: mime });
    }

    function release(thumbnail) {
        if (thumbnail.url) URL.revokeObjectURL(thumbnail.url);
    }

    function reset(ids = [], pending = []) {
        editNumber += 1;
        document.getElementById('journal-image-viewer').close();
        thumbnails.forEach(release);
        thumbnails.clear();
        document.getElementById('journal-images').replaceChildren();
        const pendingIds = new Set(Array.isArray(pending) ? pending : []);
        attachments = [...new Set(Array.isArray(ids) ? ids.filter(validId) : [])]
            .map(id => ({ id, pending: pendingIds.has(id) }));
        imageStatus('');
        render();
    }

    function makeThumbnail(attachment) {
        const frame = document.createElement('div');
        frame.className = 'journal-image';
        const open = document.createElement('button');
        open.type = 'button';
        open.className = 'journal-image-open';
        open.textContent = '読み込み中…';
        open.disabled = true;
        const remove = document.createElement('button');
        remove.type = 'button';
        remove.className = 'journal-image-remove';
        remove.textContent = '×';
        remove.setAttribute('aria-label', '添付画像を取り外す');
        frame.append(open, remove);

        const thumbnail = { frame, url: null, blob: getBlob(attachment) };
        const unavailable = () => {
            open.textContent = '画像を表示できません';
            open.disabled = true;
        };
        const load = thumbnail.blob.then(async blob => {
            if (thumbnails.get(attachment.id) !== thumbnail) return;
            thumbnail.url = URL.createObjectURL(blob);
            const image = new Image();
            image.alt = '添付画像を拡大';
            image.src = thumbnail.url;
            await image.decode();
            open.replaceChildren(image);
            open.disabled = false;
        });
        load.catch(unavailable);
        open.addEventListener('click', () => {
            const viewer = document.getElementById('journal-image-viewer');
            viewer.querySelector('img').src = thumbnail.url;
            viewer.showModal();
        });
        remove.addEventListener('click', () => {
            attachments = attachments.filter(item => item.id !== attachment.id);
            thumbnails.delete(attachment.id);
            release(thumbnail);
            frame.remove();
            saveDraft();
            if (attachment.pending) discardUnusedJournalImageDraft(attachment.id);
        });
        return thumbnail;
    }

    function render() {
        if (!document.getElementById('journal-view').classList.contains('active')) return;
        const gallery = document.getElementById('journal-images');
        gallery.replaceChildren(...attachments.map(attachment => {
            if (!thumbnails.has(attachment.id)) thumbnails.set(attachment.id, makeThumbnail(attachment));
            return thumbnails.get(attachment.id).frame;
        }));
    }

    function asBase64(blob) {
        return new Promise((resolve, reject) => {
            const reader = new FileReader();
            reader.onload = () => resolve(reader.result.slice(reader.result.indexOf(',') + 1));
            reader.onerror = () => reject(reader.error);
            reader.readAsDataURL(blob);
        });
    }

    async function upload(snapshot) {
        for (const { id, pending } of snapshot) {
            if (!pending || uploaded.has(id)) continue;
            const local = await getLocal(id);
            if (local) {
                const url = URL.createObjectURL(local);
                try {
                    const image = new Image();
                    image.src = url;
                    await image.decode();
                } finally {
                    URL.revokeObjectURL(url);
                }
                await DataAPI.uploadJournalImage(id, local.type, await asBase64(local));
            } else {
                // Another save may already have moved this draft image to Drive.
                await getBlob({ id });
            }
            uploaded.add(id);
        }
    }

    function forget(id) {
        staged.delete(id);
        uploaded.delete(id);
        draftStore('readwrite', store => store.delete(storeKey(id))).catch(() => {});
    }

    function commit(snapshot) {
        for (const { id, pending } of snapshot) {
            if (!pending) continue;
            const attachment = attachments.find(item => item.id === id);
            if (attachment) attachment.pending = false;
            forget(id);
        }
    }

    async function printInto(target, snapshot, urls) {
        const slots = snapshot.map(() => document.createElement('div'));
        target.append(...slots);
        await Promise.all(snapshot.map(async (attachment, index) => {
            try {
                const image = new Image();
                const blob = await (thumbnails.get(attachment.id)?.blob ?? getBlob(attachment));
                const url = URL.createObjectURL(blob);
                urls.push(url);
                image.alt = '添付画像';
                image.src = url;
                await image.decode();
                slots[index].append(image);
            } catch {
                slots[index].textContent = '画像を表示できません';
            }
        }));
    }

    function init() {
        const picker = document.getElementById('journal-image-picker');
        document.getElementById('add-journal-image').addEventListener('click', () => {
            pickerEdit = editNumber;
            picker.click();
        });
        picker.addEventListener('change', () => {
            if (pickerEdit === editNumber) addFiles(picker.files);
            picker.value = '';
        });
        document.querySelector('.journal-editor').addEventListener('paste', event => {
            const clipboard = event.clipboardData;
            const candidates = clipboard?.files.length ? [...clipboard.files]
                : [...(clipboard?.items ?? [])].filter(item => item.kind === 'file').map(item => item.getAsFile());
            const files = candidates.filter(file => file?.type.startsWith('image/'));
            if (!files.length) return;
            event.preventDefault();
            addFiles(files);
        }, { capture: true });
        const viewer = document.getElementById('journal-image-viewer');
        viewer.addEventListener('close', () => viewer.querySelector('img').removeAttribute('src'));
    }

    return { init, reset, render, upload, commit, forget, printInto, snapshot: () => attachments.map(attachment => ({ ...attachment })) };
})();
