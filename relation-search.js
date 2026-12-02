(function initRelationNameSearch() {
    const INPUT_CLASS = 'relation-name-search-input';
    const WRAPPER_CLASS = 'relation-name-search-wrap';

    let scanScheduled = false;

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
            '.modal, [role="dialog"], .dialog, .panel, .drawer, form, #relationModal, #unionModal, #linkModal'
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

    function buildSortedOptions(selectEl) {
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

        return placeholders.concat(peopleItems);
    }

    function getCachedOptions(selectEl, forceRefresh) {
        if (!forceRefresh && selectEl._sortedRelationOptions) {
            return selectEl._sortedRelationOptions;
        }
        const sorted = buildSortedOptions(selectEl);
        selectEl._sortedRelationOptions = sorted;
        return sorted;
    }

    function applyFilter(selectEl, query, optionsConfig) {
        const cfg = optionsConfig || {};
        if (selectEl._isFiltering) return;
        selectEl._isFiltering = true;

        try {
            const allItems = getCachedOptions(selectEl, Boolean(cfg.forceRefresh));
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

            const fragment = document.createDocumentFragment();

            if (filtered.length === 0) {
                const emptyOpt = document.createElement('option');
                emptyOpt.value = '';
                emptyOpt.textContent = 'לא נמצאו התאמות לשם זה';
                emptyOpt.disabled = true;
                emptyOpt.selected = true;
                fragment.appendChild(emptyOpt);
                selectEl.replaceChildren(fragment);
                return;
            }

            let matchedCurrent = false;
            filtered.forEach(function (item) {
                const opt = document.createElement('option');
                opt.value = item.value;
                opt.textContent = item.text;
                opt.disabled = Boolean(item.disabled);
                if (item.value === currentVal && !item.disabled) {
                    opt.selected = true;
                    matchedCurrent = true;
                }
                fragment.appendChild(opt);
            });

            selectEl.replaceChildren(fragment);

            if (!matchedCurrent && q && cfg.userTyped) {
                const firstSelectable = Array.from(selectEl.options).find(function (o) {
                    return !o.disabled && o.value !== '';
                });
                if (firstSelectable) {
                    selectEl.value = firstSelectable.value;
                }
            }
        } finally {
            setTimeout(function () {
                selectEl._isFiltering = false;
            }, 0);
        }
    }

    function attachSearchToSelect(selectEl) {
        if (!selectEl || selectEl._relationSearchAttached) return;
        if (!isPersonSelect(selectEl) || !isInsideRelationUI(selectEl)) return;

        selectEl._relationSearchAttached = true;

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
            applyFilter(selectEl, input.value, { userTyped: true });
        });

        input.addEventListener('keydown', function (e) {
            if (e.key === 'Escape') {
                input.value = '';
                applyFilter(selectEl, '', { userTyped: false });
            }
        });

        clearBtn.addEventListener('click', function () {
            input.value = '';
            applyFilter(selectEl, '', { userTyped: false });
            input.focus();
        });

        if (selectEl.parentNode) {
            selectEl.parentNode.insertBefore(wrap, selectEl);
            wrap.appendChild(input);
            wrap.appendChild(clearBtn);
        }

        if (selectEl.options.length > 0) {
            applyFilter(selectEl, '', { forceRefresh: true, userTyped: false });
        }

        const optObserver = new MutationObserver(function () {
            if (selectEl._isFiltering) return;
            if (selectEl.options.length === 0) return;
            applyFilter(selectEl, input.value, { forceRefresh: true, userTyped: false });
        });

        optObserver.observe(selectEl, { childList: true });
    }

    function scanAllSelects() {
        scanScheduled = false;
        const selects = document.querySelectorAll('select');
        for (let i = 0; i < selects.length; i++) {
            const sel = selects[i];
            if (!sel._relationSearchAttached) {
                attachSearchToSelect(sel);
            }
        }
    }

    function scheduleScan() {
        if (scanScheduled) return;
        scanScheduled = true;
        requestAnimationFrame(scanAllSelects);
    }

    const domObserver = new MutationObserver(function (mutations) {
        for (let i = 0; i < mutations.length; i++) {
            const target = mutations[i].target;
            if (target && target.closest && target.closest('.' + WRAPPER_CLASS)) {
                continue;
            }
            if (target && target._isFiltering) {
                continue;
            }
            scheduleScan();
            break;
        }
    });

    function start() {
        scanAllSelects();
        if (document.body) {
            domObserver.observe(document.body, { childList: true, subtree: true });
        }
    }

    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', start);
    } else {
        start();
    }
})();
