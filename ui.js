window.focusedPersonId = window.focusedPersonId ?? null;
let extraEmptyRows = 0;
let searchAbortController = null;
let canvasPanBound = false;

function getFocusedPersonId() {
    return window.focusedPersonId ?? null;
}

function setFocusedPersonId(val) {
    window.focusedPersonId = val;
}

function getSafePeopleMap() {
    if (typeof currentPeopleMap !== 'undefined' && currentPeopleMap && typeof currentPeopleMap === 'object') {
        return currentPeopleMap;
    }
    return {};
}

function getSafeRelationships() {
    if (typeof currentRelationships !== 'undefined' && Array.isArray(currentRelationships)) {
        return currentRelationships;
    }
    return [];
}

function getSafeUnions() {
    if (typeof currentUnions !== 'undefined' && Array.isArray(currentUnions)) {
        return currentUnions;
    }
    return [];
}

function formatFullName(p) {
    if (!p) return '';
    const first = (p.first_name || '').trim();
    const last = (p.last_name || '').trim();
    const maiden = (p.maiden_name || '').trim();
    const base = [first, last].filter(Boolean).join(' ').trim();
    if (maiden) {
        return base ? (base + ' (' + maiden + ')') : maiden;
    }
    return base || ('רשומה #' + (p.person_id ?? ''));
}

function addExtraGenerationRow() {
    extraEmptyRows += 1;
    if (typeof renderCurrentTree === 'function') {
        renderCurrentTree();
    }
}

function focusOnBranch() {
    setFocusedPersonId(typeof contextTargetPersonId !== 'undefined' ? contextTargetPersonId : null);
    const menu = document.getElementById('contextMenu');
    if (menu) menu.style.display = 'none';
    const resetBtn = document.getElementById('btnResetFocus');
    if (resetBtn) resetBtn.style.display = 'inline-block';
    if (typeof renderCurrentTree === 'function') {
        renderCurrentTree();
    }
}

function resetBranchFocus() {
    setFocusedPersonId(null);
    const resetBtn = document.getElementById('btnResetFocus');
    if (resetBtn) resetBtn.style.display = 'none';
    if (typeof renderCurrentTree === 'function') {
        renderCurrentTree();
    }
}

function highlightConnections(personId) {
    const pidStr = String(personId ?? '').trim();
    if (!pidStr) return;
    document.querySelectorAll('.tree-edge').forEach(function (el) {
        const linked = (el.dataset.nodes || '').split(',').map(function (s) { return s.trim(); });
        const isLinked = linked.includes(pidStr);
        el.style.opacity = isLinked ? '1' : '0.14';
        if (isLinked) {
            el.setAttribute('stroke-width', '3.5');
        }
    });
}

function clearHighlights() {
    document.querySelectorAll('.tree-edge').forEach(function (el) {
        el.style.opacity = '0.92';
        const isSiblingBus = el.getAttribute('stroke') === '#2563eb' && Number(el.getAttribute('x2')) > Number(el.getAttribute('x1'));
        el.setAttribute('stroke-width', isSiblingBus ? '2.5' : '2.2');
    });
}

function getBranchSubset(rootId, peopleMap, relationships, unionsList) {
    const rootStr = String(rootId ?? '').trim();
    const keep = new Set([rootStr]);

    (relationships || []).forEach(function (r) {
        if (!r) return;
        if (String(r.child_id ?? '').trim() === rootStr) keep.add(String(r.parent_id ?? '').trim());
    });
    (unionsList || []).forEach(function (u) {
        if (!u) return;
        if (String(u.partner_1_id ?? '').trim() === rootStr) keep.add(String(u.partner_2_id ?? '').trim());
        if (String(u.partner_2_id ?? '').trim() === rootStr) keep.add(String(u.partner_1_id ?? '').trim());
    });

    let added = true;
    while (added) {
        added = false;
        (relationships || []).forEach(function (r) {
            if (!r) return;
            const pId = String(r.parent_id ?? '').trim();
            const cId = String(r.child_id ?? '').trim();
            if (keep.has(pId) && !keep.has(cId)) {
                keep.add(cId);
                added = true;
            }
        });
        (unionsList || []).forEach(function (u) {
            if (!u) return;
            const u1 = String(u.partner_1_id ?? '').trim();
            const u2 = String(u.partner_2_id ?? '').trim();
            if (keep.has(u1) && !keep.has(u2)) {
                keep.add(u2);
                added = true;
            }
            if (keep.has(u2) && !keep.has(u1)) {
                keep.add(u1);
                added = true;
            }
        });
    }

    const subMap = {};
    Object.keys(peopleMap || {}).forEach(function (id) {
        const cleanId = String(id).trim();
        if (keep.has(cleanId)) subMap[cleanId] = peopleMap[id];
    });
    return subMap;
}

function escapeSearchHtml(str) {
    return String(str ?? '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;');
}

function escapeCssAttr(str) {
    return String(str ?? '').replace(/"/g, '\\"').replace(/\\/g, '\\\\');
}

function highlightSearchedCardInDom(personId) {
    const pidStr = String(personId ?? '').trim();
    document.querySelectorAll('.node-card.search-matched').forEach(function (el) {
        el.classList.remove('search-matched');
    });

    const targetCard = document.querySelector('.node-card[data-person-id="' + escapeCssAttr(pidStr) + '"]');
    if (targetCard) {
        targetCard.classList.add('search-matched');
        targetCard.scrollIntoView({
            behavior: 'smooth',
            block: 'center',
            inline: 'center'
        });
    }
}

function focusOnPersonCard(personId) {
    const pidStr = String(personId ?? '').trim();
    window.activeSearchHighlightPersonId = pidStr;

    const currentFocusId = getFocusedPersonId();
    const peopleMap = getSafePeopleMap();
    if (currentFocusId && peopleMap[pidStr]) {
        const subset = getBranchSubset(
            currentFocusId,
            peopleMap,
            getSafeRelationships(),
            getSafeUnions()
        );
        if (!subset[pidStr]) {
            resetBranchFocus();
            return;
        }
    }

    highlightSearchedCardInDom(pidStr);
}

function formatSearchResultLabel(item) {
    const parts = [
        item.first_name,
        item.last_name,
        item.maiden_name ? ('(לפני נישואין: ' + item.maiden_name + ')') : ''
    ].filter(Boolean);

    const mainText = parts.join(' ').trim() || ('רשומה #' + item.person_id);
    const metaParts = [];
    if (item.tree_title) metaParts.push('אילן: ' + item.tree_title);
    else if (item.tree_id) metaParts.push('אילן: ' + item.tree_id);
    if (item.occupation) metaParts.push(item.occupation);

    return {
        mainText: mainText,
        metaText: metaParts.join(' · ')
    };
}

function initRecordSearchUI() {
    const inputEl = document.getElementById('treeSearchInput');
    const resultsEl = document.getElementById('treeSearchResults');
    const clearBtn = document.getElementById('treeSearchClearBtn');

    if (!inputEl || !resultsEl || inputEl.dataset.searchBound === 'true') return;
    inputEl.dataset.searchBound = 'true';

    let debounceTimer = null;
    let currentItems = [];
    let selectedIndex = -1;

    function closeDropdown() {
        resultsEl.innerHTML = '';
        resultsEl.classList.remove('is-open');
        currentItems = [];
        selectedIndex = -1;
    }

    function updateActiveOption(buttons) {
        buttons.forEach(function (btn, idx) {
            const active = idx === selectedIndex;
            btn.classList.toggle('is-active', active);
            if (active) {
                btn.scrollIntoView({ block: 'nearest' });
            }
        });
    }

    function renderDropdown(items) {
        currentItems = items || [];
        selectedIndex = -1;

        if (!currentItems.length) {
            resultsEl.innerHTML = '<div class="search-dropdown-empty">לא נמצאו תוצאות מתאימות</div>';
            resultsEl.classList.add('is-open');
            return;
        }

        resultsEl.innerHTML = currentItems.map(function (item, idx) {
            const formatted = formatSearchResultLabel(item);
            return '<button type="button" class="search-dropdown-item" data-search-idx="' + idx + '">' +
                '<span class="search-item-main">' + escapeSearchHtml(formatted.mainText) + '</span>' +
                '<span class="search-item-meta">' + escapeSearchHtml(formatted.metaText) + '</span>' +
                '</button>';
        }).join('');

        resultsEl.classList.add('is-open');
    }

    async function executeSearch() {
        const query = inputEl.value.trim();
        if (!query) {
            closeDropdown();
            return;
        }

        const localResults = typeof searchLoadedPeople === 'function'
            ? searchLoadedPeople(query, 25)
            : [];

        renderDropdown(localResults);

        if (searchAbortController) {
            searchAbortController.abort();
        }
        searchAbortController = new AbortController();

        try {
            if (typeof searchAllTreesRemote === 'function' && typeof mergeSearchResults === 'function') {
                const remoteResults = await searchAllTreesRemote(query, 25, searchAbortController.signal);
                if (inputEl.value.trim() === query) {
                    const merged = mergeSearchResults(localResults, remoteResults, 25);
                    renderDropdown(merged);
                }
            }
        } catch (err) {
            if (err && err.name !== 'AbortError') {
                console.warn('[Search] remote fallback:', err.message);
            }
        }
    }

    inputEl.addEventListener('input', function () {
        if (clearBtn) {
            clearBtn.style.display = inputEl.value.trim() ? 'inline-flex' : 'none';
        }
        clearTimeout(debounceTimer);
        debounceTimer = setTimeout(executeSearch, 200);
    });

    inputEl.addEventListener('keydown', function (e) {
        const buttons = resultsEl.querySelectorAll('.search-dropdown-item');
        if (!buttons.length || !resultsEl.classList.contains('is-open')) {
            if (e.key === 'Escape') closeDropdown();
            return;
        }

        if (e.key === 'ArrowDown') {
            e.preventDefault();
            selectedIndex = (selectedIndex + 1) % buttons.length;
            updateActiveOption(buttons);
        } else if (e.key === 'ArrowUp') {
            e.preventDefault();
            selectedIndex = (selectedIndex - 1 + buttons.length) % buttons.length;
            updateActiveOption(buttons);
        } else if (e.key === 'Enter' && selectedIndex >= 0) {
            e.preventDefault();
            buttons[selectedIndex].click();
        } else if (e.key === 'Escape') {
            closeDropdown();
        }
    });

    resultsEl.addEventListener('click', async function (e) {
        const btn = e.target.closest('.search-dropdown-item');
        if (!btn) return;
        const idx = Number(btn.dataset.searchIdx);
        const chosen = currentItems[idx];
        if (!chosen) return;

        const formatted = formatSearchResultLabel(chosen);
        inputEl.value = formatted.mainText;
        closeDropdown();

        if (typeof selectSearchResult === 'function') {
            await selectSearchResult(chosen);
        }
    });

    if (clearBtn) {
        clearBtn.addEventListener('click', function () {
            inputEl.value = '';
            clearBtn.style.display = 'none';
            window.activeSearchHighlightPersonId = null;
            document.querySelectorAll('.node-card.search-matched').forEach(function (el) {
                el.classList.remove('search-matched');
            });
            closeDropdown();
            inputEl.focus();
        });
    }

    document.addEventListener('click', function (e) {
        if (!inputEl.contains(e.target) && !resultsEl.contains(e.target) && (!clearBtn || !clearBtn.contains(e.target))) {
            closeDropdown();
        }
    });
}

function initCanvasPanning() {
    const canvasEl = document.querySelector('.tree-canvas');
    if (!canvasEl) return;

    canvasEl.classList.add('pan-ready');
    if (canvasPanBound) return;
    canvasPanBound = true;

    let isPointerDown = false;
    let isDragging = false;
    let startX = 0;
    let startY = 0;
    let startScrollLeft = 0;
    let startScrollTop = 0;
    let suppressNextCardClick = false;

    canvasEl.addEventListener('pointerdown', function (e) {
        if (e.button !== 0) return;
        if (e.target.closest('.node-card, button, input, select, textarea, .popup-menu')) {
            return;
        }

        isPointerDown = true;
        isDragging = false;
        startX = e.clientX;
        startY = e.clientY;
        startScrollLeft = canvasEl.scrollLeft;
        startScrollTop = canvasEl.scrollTop;
        suppressNextCardClick = false;

        try {
            canvasEl.setPointerCapture(e.pointerId);
        } catch (_) {}
    });

    canvasEl.addEventListener('pointermove', function (e) {
        if (!isPointerDown) return;

        const dx = e.clientX - startX;
        const dy = e.clientY - startY;

        if (!isDragging && (Math.abs(dx) > 4 || Math.abs(dy) > 4)) {
            isDragging = true;
            suppressNextCardClick = true;
            canvasEl.classList.add('pan-active');
        }

        if (isDragging) {
            canvasEl.scrollLeft = startScrollLeft - dx;
            canvasEl.scrollTop = startScrollTop - dy;
            e.preventDefault();
        }
    });

    function finishPan(e) {
        if (!isPointerDown) return;
        isPointerDown = false;
        canvasEl.classList.remove('pan-active');

        if (e && e.pointerId !== undefined) {
            try {
                if (canvasEl.hasPointerCapture(e.pointerId)) {
                    canvasEl.releasePointerCapture(e.pointerId);
                }
            } catch (_) {}
        }

        if (isDragging) {
            isDragging = false;
            setTimeout(function () {
                suppressNextCardClick = false;
            }, 0);
        }
    }

    canvasEl.addEventListener('pointerup', finishPan);
    canvasEl.addEventListener('pointercancel', finishPan);

    canvasEl.addEventListener('click', function (e) {
        if (!suppressNextCardClick) return;
        if (e.target.closest('.node-card')) {
            e.preventDefault();
            e.stopPropagation();
        }
    }, true);
}

function computeExactGenerations(people, rels, unionsList) {
    const gen = {};
    const ids = (people || []).map(function (p) { return String(p.person_id ?? p.id).trim(); });

    (people || []).forEach(function (p) {
        const idStr = String(p.person_id ?? p.id).trim();
        const rawManual = Number(p.manual_gen);
        if (p.manual_gen !== null && p.manual_gen !== undefined && p.manual_gen !== '' && !Number.isNaN(rawManual)) {
            gen[idStr] = Math.max(0, Math.min(24, Math.floor(rawManual) - 1));
        } else {
            gen[idStr] = 0;
        }
    });

    const maxIterations = Math.max(10, ids.length * 4);
    for (let iter = 0; iter < maxIterations; iter++) {
        let changed = false;

        (rels || []).forEach(function (r) {
            if (!r) return;
            const pId = String(r.parent_id ?? '').trim();
            const cId = String(r.child_id ?? '').trim();
            if (!gen.hasOwnProperty(pId) || !gen.hasOwnProperty(cId)) return;

            const parentObj = (people || []).find(function (p) { return String(p.person_id ?? p.id).trim() === pId; });
            const childObj = (people || []).find(function (p) { return String(p.person_id ?? p.id).trim() === cId; });
            const parentManual = parentObj ? parentObj.manual_gen : null;
            const childManual = childObj ? childObj.manual_gen : null;

            const hasParentManual = parentManual !== null && parentManual !== undefined && parentManual !== '' && !Number.isNaN(Number(parentManual));
            const hasChildManual = childManual !== null && childManual !== undefined && childManual !== '' && !Number.isNaN(Number(childManual));

            if (!hasChildManual && gen[cId] < gen[pId] + 1) {
                gen[cId] = Math.min(24, gen[pId] + 1);
                changed = true;
            } else if (!hasParentManual && gen[cId] > 0 && gen[pId] < gen[cId] - 1) {
                gen[pId] = Math.max(0, Math.min(24, gen[cId] - 1));
                changed = true;
            } else if (!hasParentManual && gen[cId] > 0 && gen[pId] > gen[cId] - 1) {
                gen[pId] = Math.max(0, gen[cId] - 1);
                changed = true;
            }
        });

        (unionsList || []).forEach(function (u) {
            if (!u) return;
            const u1 = String(u.partner_1_id ?? '').trim();
            const u2 = String(u.partner_2_id ?? '').trim();
            if (!gen.hasOwnProperty(u1) || !gen.hasOwnProperty(u2)) return;

            const p1Obj = (people || []).find(function (p) { return String(p.person_id ?? p.id).trim() === u1; });
            const p2Obj = (people || []).find(function (p) { return String(p.person_id ?? p.id).trim() === u2; });
            const p1Manual = p1Obj ? p1Obj.manual_gen : null;
            const p2Manual = p2Obj ? p2Obj.manual_gen : null;
            const has1 = p1Manual !== null && p1Manual !== undefined && p1Manual !== '' && !Number.isNaN(Number(p1Manual));
            const has2 = p2Manual !== null && p2Manual !== undefined && p2Manual !== '' && !Number.isNaN(Number(p2Manual));

            if (!has2 && gen[u2] !== gen[u1]) {
                gen[u2] = gen[u1];
                changed = true;
            } else if (!has1 && gen[u1] !== gen[u2]) {
                gen[u1] = gen[u2];
                changed = true;
            }
        });

        if (!changed) break;
    }

    const vals = Object.values(gen);
    const minVal = vals.length > 0 ? Math.min(...vals) : 0;
    const shift = 1 - minVal;
    Object.keys(gen).forEach(function (k) {
        gen[k] = Math.max(1, gen[k] + shift);
    });

    return gen;
}

if (typeof document !== 'undefined') {
    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', initCanvasPanning);
    } else {
        setTimeout(initCanvasPanning, 0);
    }
}
