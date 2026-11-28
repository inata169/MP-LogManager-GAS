/**
 * Untrusted text / Markdown rendering boundary.
 *
 * Markdown is the only supported route to dynamic HTML. When marked or
 * DOMPurify is unavailable, unsupported, or throws, content is rendered as
 * literal text instead of falling back to unsanitized HTML.
 */
(function initializeSafeRender(globalObject) {
    'use strict';

    const MARKDOWN_SANITIZE_CONFIG = Object.freeze({
        USE_PROFILES: { html: true },
        FORBID_TAGS: ['script', 'style', 'form', 'button', 'textarea', 'select', 'option', 'iframe', 'object', 'embed', 'link', 'meta', 'img', 'picture', 'audio', 'video', 'source', 'track'],
        FORBID_ATTR: ['style'],
        ALLOW_ARIA_ATTR: false,
        ALLOW_DATA_ATTR: false,
        SANITIZE_NAMED_PROPS: true
    });

    function escapeText(text) {
        return text.replace(/&/g, '&amp;')
            .replace(/</g, '&lt;')
            .replace(/>/g, '&gt;')
            .replace(/"/g, '&quot;')
            .replace(/'/g, '&#39;');
    }

    function renderJournalHtml(text, markedObject, purifier) {
        const katex = globalObject.katex;
        if (!markedObject.Marked) {
            return String(purifier.sanitize(markedObject.parse(text, { breaks: true }), MARKDOWN_SANITIZE_CONFIG));
        }

        const nonce = globalObject.crypto.getRandomValues(new Uint32Array(4)).join('-');
        const marker = 'journal-math-' + nonce;
        const formulas = [];
        function renderToken(token) {
            formulas.push(token);
            return '<span class="' + marker + ' math-index-' + (formulas.length - 1) + '"></span>';
        }
        const parser = new markedObject.Marked({
            breaks: true,
            extensions: [{
                name: 'journalDisplayMath',
                level: 'block',
                start: source => source.search(/^ {0,3}\$\$/m),
                tokenizer(source) {
                    const match = /^ {0,3}\$\$[ \t]*\n([\s\S]*?)\n {0,3}\$\$[ \t]*(?:\n|$)/.exec(source)
                        || /^ {0,3}\$\$[ \t]*([^\n]*?\S)[ \t]*\$\$[ \t]*(?:\n|$)/.exec(source);
                    if (match) return { type: 'journalDisplayMath', raw: match[0], tex: match[1], display: true };
                },
                renderer: renderToken
            }, {
                name: 'journalInlineMath',
                level: 'inline',
                start: source => source.indexOf('$'),
                tokenizer(source) {
                    const match = /^\$(?![$\s])((?:\\[^\n]|[^\\$`\n])+?)\$(?![$\d])/.exec(source);
                    if (match && !/\s$/.test(match[1])) {
                        return { type: 'journalInlineMath', raw: match[0], tex: match[1], display: false };
                    }
                },
                renderer: renderToken
            }]
        });
        const parsed = parser.parse(text);
        const fragment = purifier.sanitize(parsed, { ...MARKDOWN_SANITIZE_CONFIG, RETURN_DOM_FRAGMENT: true });
        // Each marker was created by a math token. Replacing it after HTML sanitization keeps
        // original MathML, SVG and spoofed static marker classes out of the generated math path.
        fragment.querySelectorAll('.' + marker).forEach(placeholder => {
            const formula = formulas[Number(placeholder.classList.item(1).slice('math-index-'.length))];
            try {
                if (!katex?.renderToString || formula.tex.length > 6000) throw new Error('Formula cannot be rendered.');
                const output = katex.renderToString(formula.tex, {
                    output: 'mathml',
                    displayMode: formula.display,
                    throwOnError: true,
                    trust: false,
                    maxExpand: 300,
                    maxSize: 30
                });
                const math = purifier.sanitize(output, {
                    USE_PROFILES: { html: true, mathMl: true },
                    FORBID_TAGS: ['annotation-xml'],
                    FORBID_ATTR: ['href', 'xlink:href', 'src', 'style'],
                    RETURN_DOM_FRAGMENT: true
                });
                if (!math.querySelector('math')) throw new Error('No MathML generated.');
                placeholder.className = formula.display ? 'journal-math-display' : 'journal-math-inline';
                placeholder.replaceChildren(math);
            } catch {
                placeholder.replaceWith(globalObject.document.createTextNode(formula.raw.trimEnd()));
            }
        });
        const container = globalObject.document.createElement('div');
        container.append(fragment);
        return container.innerHTML;
    }

    function markdownToSafeHtml(source, options = {}) {
        const text = source == null ? '' : String(source);
        const preprocess = typeof options.preprocess === 'function'
            ? options.preprocess
            : value => value;

        try {
            const markedObject = globalObject.marked;
            const purifier = globalObject.DOMPurify;
            if (!markedObject || typeof markedObject.parse !== 'function'
                || !purifier || purifier.isSupported !== true
                || typeof purifier.sanitize !== 'function') {
                throw new Error('Marked or DOMPurify is unavailable or unsupported.');
            }

            const prepared = String(preprocess(text));
            if (options.journalMath) {
                return { html: renderJournalHtml(prepared, markedObject, purifier), mode: 'html' };
            }
            const parsed = markedObject.parse(prepared, { breaks: true });
            const sanitized = purifier.sanitize(parsed, MARKDOWN_SANITIZE_CONFIG);
            return { html: String(sanitized), mode: 'html' };
        } catch (error) {
            console.error('Safe Markdown rendering failed. Displaying literal text.', error);
            const escaped = escapeText(text).replace(/\r?\n/g, '<br>');
            return { html: escaped, mode: 'text' };
        }
    }

    function renderMarkdownInto(target, source, options = {}) {
        if (!(target instanceof Element)) {
            throw new TypeError('SafeRender target must be a DOM Element.');
        }

        const result = markdownToSafeHtml(source, options);
        target.classList.toggle('safe-render-fallback', result.mode === 'text');
        target.innerHTML = result.html;
        return { mode: result.mode, hasContent: target.childNodes.length > 0 };
    }

    globalObject.SafeRender = Object.freeze({
        markdownToSafeHtml,
        renderMarkdownInto
    });
}(window));
