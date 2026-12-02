(function initRelationNameSearch() {
    const INPUT_CLASS = 'relation-name-search-input';
    const WRAPPER_CLASS = 'relation-name-search-wrap';

    function normalizeText(str) {
        return String(str || '')
            .toLowerCase()
            .replace(/["'״׳()[\]]/g, ' ')
            .replace(/\s+/g, ' ')
            .trim();
    }

    function compareAlphabetical(aText, bText) {
        const cleanA = String(aText || '').replace(/^[^א-תa-zA-Z]+/, '').trim() || String(aText || '').trim();
        const cleanB = String(bText || '').replace(/^[^א-תa-zA-Z]+/, '').trim() || String(bText || '').trim();
        return cleanA.localeCompare(cleanB, ['he', 'en'], { sensitivity: 'base' });
    }

    function isPlaceholderOption(item, index) {
        if (index !== 0) return false;
        if (!item.value) return true;
        const t = normalizeText(item.text);
        return t.startsWith('בחר') || t.startsWith('select') || t.startsWith('--');
    }

    function isPersonSelect(selectEl) {
        if (!selectEl || selectEl.tagName !== 'SELECT') return false;
        if (selectEl.id === 'treeSelect') return false;

        const hint = normalizeText([
            selectEl.id,
            selectEl.name,
            selectEl.className,
            selectEl.getAttribute('aria-label'),
            selectEl.dataset.role
        ].join(' '));

        if (
            hint.includes('person') ||
            hint.includes('parent') ||
            hint.includes('child') ||
            hint.includes('partner') ||
            hint.includes('spouse') ||
            hint.includes('union') ||
            hint.includes('relation') ||
            hint.includes('relative') ||
            hint.includes('individual')
        ) {
            return true;
        }

        const options = Array.from(selectEl.options || []);
        return options.length >= 4;
    }

    function isInsideRelationUI(selectEl) {
        if (!selectEl) return false;
        const container = selectEl.closest(
            '.modal, [role="dialog"], .dialog, .panel, .drawer, form, #relationModal, #unionModal, #linkModal, #contextMenu'
        );
        if (!container) return true;

        const text = normalizeText(container.textContent || '');
        const hasRelationWords =
            text.includes('הורה') ||
            text.includes('ילד') ||
            text.includes('בן זוג') ||
            text.includes('בת זוג') ||
            text.includes('זוגיות') ||
            text.includes('איחוד') ||
            text.includes('קשר') ||
            text.includes('חיבור') ||
            text.includes('parent') ||
            text.includes('child') ||
            text.includes('partner') ||
            text.includes('spouse') ||
            text.includes('union') ||
            text.includes('relation');

        return hasRelationWords || isPersonSelect(selectEl);
    }

    function snapshotOptions(selectEl) {
        if (!selectEl.dataset.originalOptions) {
            const rawItems = Array.from(selectEl.options).map(function (opt) {
                return {
                    value: opt.value,
                    text: opt.textContent,
                    disabled: opt.disabled
                };
            });

            const placeholders = [];
            const peopleItems = [];

            rawItems.forEach(function (item, idx) {
                if (isPlaceholderOption(item, idx)) {
                    placeholders.push(item);
                } else {
                    peopleItems.push(item);
                }
            });

            peopleItems.sort(function (a, b) {
                return compareAlphabetical(a.text, b.text);
            });

            const sortedAll = placeholders.concat(peopleItems);
            selectEl.dataset.originalOptions = JSON.stringify(sortedAll);
        }

        try {
            return JSON.parse(selectEl.dataset.originalOptions);
        } catch (_) {
            return Array.from(selectEl.options).map(function (opt) {
                return {
                    value: opt.value,
                    text: opt.textContent,
                    disabled: opt.disabled
                };
            });
        }
    }

    function applyFilter(selectEl, query) {
        const allItems = snapshotOptions(selectEl);
        const q = normalizeText(query);
        const currentVal = selectEl.value;

        const filtered = !q
            ? allItems
            : allItems.filter(function (item, idx) {
                if (isPlaceholderOption(item, idx)) {
                    return true;
                }
                return normalizeText(item.text).includes(q);
            });

        selectEl.dataset.updatingFilter = 'true';
        selectEl.innerHTML = '';

        if (filtered.length === 0) {
            const emptyOpt = document.createElement('option');
            emptyOpt.value = '';
            emptyOpt.textContent = 'לא נמצאו התאמות לשם זה';
            emptyOpt.disabled = true;
            emptyOpt.selected = true;
            selectEl.appendChild(emptyOpt);
            selectEl.dataset.updatingFilter = 'false';
            return;
        }

        filtered.forEach(function (item) {
            const opt = document.createElement('option');
            opt.value = item.value;
            opt.textContent = item.text;
            opt.disabled = Boolean(item.disabled);
            if (item.value === currentVal) {
                opt.selected = true;
            }
            selectEl.appendChild(opt);
        });

        const stillExists = filtered.some(function (item) {
            return item.value === currentVal;
        });
        if (!stillExists && q) {
            const firstSelectable = Array.from(selectEl.options).find(function (o) {
                return !o.disabled && o.value !== '';
            });
            if (firstSelectable) {
                firstSelectable.selected = true;
                selectEl.dispatchEvent(new Event('change', { bubbles: true }));
            }
        }
        selectEl.dataset.updatingFilter = 'false';
    }

    function attachSearchToSelect(selectEl) {
        if (!selectEl || selectEl.dataset.relationSearchAttached === 'true') return;
        if (!isPersonSelect(selectEl) || !isInsideRelationUI(selectEl)) return;

        selectEl.dataset.relationSearchAttached = 'true';
        applyFilter(selectEl, '');

        const wrap = document.createElement('div');
        wrap.className = WRAPPER_CLASS;
        wrap.style.marginBottom = '6px';
        wrap.style.display = 'flex';
        wrap.style.gap = '4px';
        wrap.style.alignItems = 'center';

        const input = document.createElement('input');
        input.type = 'text';
        input.className = INPUT_CLASS;
        input.placeholder = 'חיפוש לפי שם פרטי / משפחה / נעורים...';
        input.autocomplete = 'off';
        input.style.flex = '1';
        input.style.padding = '6px 10px';
        input.style.border = '1px solid #94a3b8';
        input.style.borderRadius = '6px';
        input.style.fontSize = '13px';
        input.style.boxSizing = 'border-box';

        const clearBtn = document.createElement('button');
        clearBtn.type = 'button';
        clearBtn.textContent = '✕';
        clearBtn.title = 'נקה חיפוש';
        clearBtn.style.padding = '5px 8px';
        clearBtn.style.border = '1px solid #cbd5e1';
        clearBtn.style.borderRadius = '6px';
        clearBtn.style.background = '#f8fafc';
        clearBtn.style.cursor = 'pointer';
        clearBtn.style.fontSize = '12px';

        input.addEventListener('input', function () {
            applyFilter(selectEl, input.value);
        });

        input.addEventListener('keydown', function (e) {
            if (e.key === 'Escape') {
                input.value = '';
                applyFilter(selectEl, '');
            }
        });

        clearBtn.addEventListener('click', function () {
            input.value = '';
            applyFilter(selectEl, '');
            input.focus();
        });

        wrap.appendChild(input);
        wrap.appendChild(clearBtn);

        if (selectEl.parentNode) {
            selectEl.parentNode.insertBefore(wrap, selectEl);
        }

        const optObserver = new MutationObserver(function () {
            if (selectEl.dataset.updatingFilter === 'true') return;
            selectEl.dataset.originalOptions = '';
            applyFilter(selectEl, input.value);
        });

        optObserver.observe(selectEl, { childList: true });
    }

    function scanAllSelects() {
        document.querySelectorAll('select').forEach(function (sel) {
            attachSearchToSelect(sel);
        });
    }

    const domObserver = new MutationObserver(function () {
        scanAllSelects();
    });

    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', function () {
            scanAllSelects();
            domObserver.observe(document.body, { childList: true, subtree: true });
        });
    } else {
        scanAllSelects();
        domObserver.observe(document.body, { childList: true, subtree: true });
    }
})();
