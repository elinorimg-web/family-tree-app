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
    return base || ('רשומה #' + (p.person_id ?? p.id ?? ''));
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
        el.style.opacity = '0.9';
        const baseW = Number(el.getAttribute('data-base-width') || '2');
        el.setAttribute('stroke-width', String(baseW));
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

    const mainText = parts.join(' ').trim() || ('רשומה #' + (item.person_id ?? item.id ?? ''));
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

function hasManualGenValue(person) {
    if (!person) return false;
    const raw = person.manual_gen;
    return raw !== null && raw !== undefined && String(raw).trim() !== '' && !Number.isNaN(Number(raw));
}

function computeExactGenerations(people, rels, unionsList) {
    const list = Array.isArray(people) ? people : [];
    const relations = Array.isArray(rels) ? rels : [];
    const unions = Array.isArray(unionsList) ? unionsList : [];

    const personById = {};
    const ids = [];
    list.forEach(function (p) {
        if (!p) return;
        const idStr = String(p.person_id ?? p.id ?? '').trim();
        if (!idStr || personById[idStr]) return;
        personById[idStr] = p;
        ids.push(idStr);
    });

    const parentsOf = {};
    const childrenOf = {};
    const siblingsOf = {};
    ids.forEach(function (id) {
        parentsOf[id] = [];
        childrenOf[id] = [];
        siblingsOf[id] = [];
    });

    relations.forEach(function (r) {
        if (!r) return;
        const pId = String(r.parent_id ?? '').trim();
        const cId = String(r.child_id ?? '').trim();
        if (!personById[pId] || !personById[cId] || pId === cId) return;
        if (!parentsOf[cId].includes(pId)) parentsOf[cId].push(pId);
        if (!childrenOf[pId].includes(cId)) childrenOf[pId].push(cId);
    });

    Object.keys(childrenOf).forEach(function (pId) {
        const kids = childrenOf[pId];
        for (let i = 0; i < kids.length; i++) {
            for (let j = i + 1; j < kids.length; j++) {
                const a = kids[i];
                const b = kids[j];
                if (!siblingsOf[a].includes(b)) siblingsOf[a].push(b);
                if (!siblingsOf[b].includes(a)) siblingsOf[b].push(a);
            }
        }
    });

    const gen = {};
    ids.forEach(function (id) {
        const p = personById[id];
        if (hasManualGenValue(p)) {
            gen[id] = Math.max(1, Math.min(25, Math.floor(Number(p.manual_gen))));
        } else {
            gen[id] = 1;
        }
    });

    const maxIterations = Math.max(40, ids.length * 6);
    for (let iter = 0; iter < maxIterations; iter++) {
        let changed = false;

        relations.forEach(function (r) {
            if (!r) return;
            const pId = String(r.parent_id ?? '').trim();
            const cId = String(r.child_id ?? '').trim();
            if (!gen.hasOwnProperty(pId) || !gen.hasOwnProperty(cId)) return;

            if (!hasManualGenValue(personById[cId]) && gen[cId] < gen[pId] + 1) {
                gen[cId] = Math.min(25, gen[pId] + 1);
                changed = true;
            }
        });

        Object.keys(siblingsOf).forEach(function (id) {
            if (hasManualGenValue(personById[id])) return;
            let bestSib = gen[id];
            siblingsOf[id].forEach(function (sibId) {
                if (typeof gen[sibId] === 'number' && gen[sibId] > bestSib) {
                    bestSib = gen[sibId];
                }
            });
            if (bestSib > gen[id]) {
                gen[id] = bestSib;
                changed = true;
            }
        });

        unions.forEach(function (u) {
            if (!u) return;
            const u1 = String(u.partner_1_id ?? '').trim();
            const u2 = String(u.partner_2_id ?? '').trim();
            if (!gen.hasOwnProperty(u1) || !gen.hasOwnProperty(u2)) return;

            const has1 = hasManualGenValue(personById[u1]);
            const has2 = hasManualGenValue(personById[u2]);

            if (!has2 && parentsOf[u2].length === 0 && gen[u2] !== gen[u1]) {
                gen[u2] = gen[u1];
                changed = true;
            } else if (!has1 && parentsOf[u1].length === 0 && gen[u1] !== gen[u2]) {
                gen[u1] = gen[u2];
                changed = true;
            }
        });

        if (!changed) break;
    }

    ids.forEach(function (pId) {
        if (hasManualGenValue(personById[pId])) return;
        if (parentsOf[pId].length > 0) return;

        let maxChildGen = 0;
        childrenOf[pId].forEach(function (cId) {
            if (typeof gen[cId] === 'number' && gen[cId] > maxChildGen) {
                maxChildGen = gen[cId];
            }
        });

        if (maxChildGen > 1) {
            gen[pId] = Math.max(1, maxChildGen - 1);
        }
    });

    return gen;
}

window.computeExactGenerations = computeExactGenerations;

function getCardPalette(p) {
    const isDeceased = p && p.is_living === false;
    const gender = p && p.gender ? String(p.gender).toLowerCase() : 'unknown';

    if (gender === 'female') {
        return {
            bg: isDeceased ? '#fdf2f8' : '#fce7f3',
            border: isDeceased ? '#db2777' : '#ec4899'
        };
    }
    if (gender === 'male') {
        return {
            bg: isDeceased ? '#eff6ff' : '#dbeafe',
            border: isDeceased ? '#2563eb' : '#3b82f6'
        };
    }
    return {
        bg: isDeceased ? '#f1f5f9' : '#f8fafc',
        border: '#94a3b8'
    };
}

function renderPersonCardHtml(p, genNum) {
    const pid = String(p.person_id ?? p.id ?? '').trim();
    const fullName = escapeSearchHtml(formatFullName(p));
    const genderClass = p.gender === 'female' ? 'female' : (p.gender === 'male' ? 'male' : 'unknown');
    const deceasedClass = p.is_living === false ? ' deceased' : '';
    const palette = getCardPalette(p);

    const datesParts = [];
    if (p.birth_date_approx) datesParts.push('נ׳ ' + escapeSearchHtml(p.birth_date_approx));
    if (p.is_living === false && p.death_date_approx) datesParts.push('נפ׳ ' + escapeSearchHtml(p.death_date_approx));
    const datesLine = datesParts.length
        ? '<div class="node-dates" style="font-size:11px; color:#334155; margin-top:3px;">' + datesParts.join(' · ') + '</div>'
        : '';
    const occLine = p.occupation
        ? '<div class="node-occ" style="font-size:11px; color:#475569; margin-top:2px;">' + escapeSearchHtml(p.occupation) + '</div>'
        : '';

    return '<div class="node-card ' + genderClass + deceasedClass + '" data-person-id="' + escapeSearchHtml(pid) + '" ' +
        'style="position:relative; flex:0 0 auto; min-width:170px; max-width:225px; padding:10px 12px; border-radius:10px; border:1.5px solid ' + palette.border + '; background:' + palette.bg + '; box-sizing:border-box; text-align:center; cursor:pointer; box-shadow:0 1px 3px rgba(15,23,42,0.08);" ' +
        'oncontextmenu="event.preventDefault(); if (typeof setContextTargetPersonId === \'function\') setContextTargetPersonId(\'' + escapeSearchHtml(pid) + '\'); const m = document.getElementById(\'contextMenu\'); if (m) { m.style.display = \'block\'; m.style.left = event.pageX + \'px\'; m.style.top = event.pageY + \'px\'; }" ' +
        'onmouseenter="highlightConnections(\'' + escapeSearchHtml(pid) + '\')" ' +
        'onmouseleave="clearHighlights()">' +
        '<div class="node-gen-tag" style="position:static; display:inline-block; margin-bottom:4px; font-size:10px; font-weight:700; color:#475569; background:rgba(255,255,255,0.75); padding:1px 7px; border-radius:999px;">דור ' + genNum + '</div>' +
        '<div class="node-name" style="font-weight:700; font-size:13.5px; line-height:1.35; color:#0f172a; word-break:break-word;">' + fullName + '</div>' +
        datesLine +
        occLine +
        '</div>';
}

function drawExactTree(peopleMap, relationships, unionsList) {
    const mapObj = (peopleMap && typeof peopleMap === 'object') ? peopleMap : {};
    const peopleList = Object.values(mapObj).filter(function (p) {
        return p && String(p.person_id ?? p.id ?? '').trim() !== '';
    });

    const focusId = String(getFocusedPersonId() || '').trim();
    let workingMap = mapObj;
    let workingList = peopleList;

    if (focusId && mapObj[focusId]) {
        workingMap = getBranchSubset(focusId, mapObj, relationships || [], unionsList || []);
        workingList = Object.values(workingMap).filter(function (p) {
            return p && String(p.person_id ?? p.id ?? '').trim() !== '';
        });
    }

    if (workingList.length === 0) {
        return '<div class="empty-tree-msg" style="padding:24px; text-align:center; color:#64748b;">אין דמויות להצגה באילן זה. הוסיפי דמות חדשה למעלה.</div>';
    }

    const genMap = computeExactGenerations(workingList, relationships || [], unionsList || []);
    if (typeof lastComputedGen !== 'undefined') {
        lastComputedGen = genMap;
    }

    const rowsByGen = new Map();
    let maxGen = 1;

    workingList.forEach(function (p) {
        const pid = String(p.person_id ?? p.id ?? '').trim();
        const g = Math.max(1, Number(genMap[pid] || 1));
        if (g > maxGen) maxGen = g;
        if (!rowsByGen.has(g)) rowsByGen.set(g, []);
        rowsByGen.get(g).push(p);
    });

    const totalRows = maxGen + Math.max(0, Number(extraEmptyRows || 0));
    let rowsHtml = '';

    for (let g = 1; g <= totalRows; g++) {
        const rowPeople = rowsByGen.get(g) || [];
        rowPeople.sort(function (a, b) {
            return formatFullName(a).localeCompare(formatFullName(b), 'he');
        });
        const cardsHtml = rowPeople.map(function (p) {
            return renderPersonCardHtml(p, g);
        }).join('');

        rowsHtml += '<div class="gen-row" data-gen="' + g + '" style="display:flex; align-items:flex-start; gap:16px; margin-bottom:32px; width:max-content; min-width:100%;">' +
            '<div class="gen-label" style="flex:0 0 76px; font-weight:700; color:#334155; background:#e2e8f0; padding:6px 10px; border-radius:8px; text-align:center; position:sticky; right:0; z-index:3;">דור ' + g + '</div>' +
            '<div class="gen-nodes" style="display:flex; flex-wrap:nowrap; align-items:flex-start; gap:16px;">' + cardsHtml + '</div>' +
            '</div>';
    }

    const html = '<div class="tree-wrapper" style="position:relative; display:inline-block; min-width:100%; padding:16px;">' +
        '<svg class="tree-edges-svg" style="position:absolute; inset:0; width:100%; height:100%; pointer-events:none; z-index:1;"></svg>' +
        '<div class="tree-generations" style="position:relative; z-index:2;">' + rowsHtml + '</div>' +
        '</div>';

    requestAnimationFrame(function () {
        drawTreeConnectorLines(workingMap, relationships || [], unionsList || []);
    });

    return html;
}

function drawTreeConnectorLines(peopleMap, relationships, unionsList) {
    const wrapper = document.querySelector('#treeDiagram .tree-wrapper');
    const svg = document.querySelector('#treeDiagram .tree-edges-svg');
    if (!wrapper || !svg) return;

    const wRect = wrapper.getBoundingClientRect();
    if (wRect.width === 0 || wRect.height === 0) return;

    svg.setAttribute('width', String(wRect.width));
    svg.setAttribute('height', String(wRect.height));
    svg.setAttribute('viewBox', '0 0 ' + wRect.width + ' ' + wRect.height);

    const cardBoxes = new Map();
    wrapper.querySelectorAll('.node-card[data-person-id]').forEach(function (card) {
        const pid = String(card.getAttribute('data-person-id') || '').trim();
        const r = card.getBoundingClientRect();
        cardBoxes.set(pid, {
            left: r.left - wRect.left,
            right: r.right - wRect.left,
            top: r.top - wRect.top,
            bottom: r.bottom - wRect.top,
            centerX: r.left + r.width / 2 - wRect.left,
            centerY: r.top + r.height / 2 - wRect.top
        });
    });

    let linesMarkup = '';

    (relationships || []).forEach(function (rel) {
        if (!rel) return;
        const pId = String(rel.parent_id ?? '').trim();
        const cId = String(rel.child_id ?? '').trim();
        if (!peopleMap[pId] || !peopleMap[cId]) return;
        const pBox = cardBoxes.get(pId);
        const cBox = cardBoxes.get(cId);
        if (!pBox || !cBox) return;

        const midY = (pBox.bottom + cBox.top) / 2;
        const d = 'M ' + pBox.centerX + ' ' + pBox.bottom +
            ' L ' + pBox.centerX + ' ' + midY +
            ' L ' + cBox.centerX + ' ' + midY +
            ' L ' + cBox.centerX + ' ' + cBox.top;

        linesMarkup += '<path class="tree-edge" data-nodes="' + escapeSearchHtml(pId + ',' + cId) + '" ' +
            'data-base-width="2" d="' + d + '" fill="none" stroke="#64748b" stroke-width="2" style="opacity:0.9;" />';
    });

    (unionsList || []).forEach(function (u) {
        if (!u) return;
        const u1 = String(u.partner_1_id ?? '').trim();
        const u2 = String(u.partner_2_id ?? '').trim();
        if (!peopleMap[u1] || !peopleMap[u2]) return;
        const b1 = cardBoxes.get(u1);
        const b2 = cardBoxes.get(u2);
        if (!b1 || !b2) return;

        const leftBox = b1.centerX <= b2.centerX ? b1 : b2;
        const rightBox = b1.centerX <= b2.centerX ? b2 : b1;
        const status = String(u.union_status || u.status || 'married').toLowerCase();
        const isDivorced = status.includes('divorc');
        const strokeColor = isDivorced ? '#dc2626' : '#e11d48';
        const dashAttr = isDivorced ? ' stroke-dasharray="6,4"' : '';
        const yPos = (leftBox.centerY + rightBox.centerY) / 2;

        linesMarkup += '<line class="tree-edge" data-nodes="' + escapeSearchHtml(u1 + ',' + u2) + '" ' +
            'data-base-width="2.2" x1="' + leftBox.right + '" y1="' + yPos + '" ' +
            'x2="' + rightBox.left + '" y2="' + yPos + '" stroke="' + strokeColor + '" ' +
            'stroke-width="2.2"' + dashAttr + ' style="opacity:0.9;" />';
    });

    svg.innerHTML = linesMarkup;
}

window.drawExactTree = drawExactTree;

if (typeof document !== 'undefined') {
    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', initCanvasPanning);
    } else {
        setTimeout(initCanvasPanning, 0);
    }
}
