window.focusedPersonId = window.focusedPersonId ?? null;
window.contextTargetPersonId = window.contextTargetPersonId ?? null;
let extraEmptyRows = 0;
let searchAbortController = null;
let canvasPanBound = false;
let contextMenuCloseBound = false;

function getFocusedPersonId() {
    return window.focusedPersonId ?? null;
}

function setFocusedPersonId(val) {
    window.focusedPersonId = val;
}

function getSafePeopleMap() {
    return (typeof currentPeopleMap !== 'undefined' && currentPeopleMap) ? currentPeopleMap : {};
}

function getSafeRelationships() {
    return (typeof currentRelationships !== 'undefined' && Array.isArray(currentRelationships)) ? currentRelationships : [];
}

function getSafeUnions() {
    return (typeof currentUnions !== 'undefined' && Array.isArray(currentUnions)) ? currentUnions : [];
}

function formatFullName(p) {
    if (!p) return 'ללא שם';
    const first = String(p.first_name ?? p.firstName ?? '').trim();
    const last = String(p.last_name ?? p.lastName ?? '').trim();
    const maiden = String(p.maiden_name ?? p.maidenName ?? '').trim();

    const cleanFirst = first === '?' ? '' : first;
    const cleanLast = last === '?' ? '' : last;
    const base = [cleanFirst, cleanLast].filter(Boolean).join(' ').trim();

    if (maiden) {
        return base ? (base + ' (' + maiden + ')') : maiden;
    }
    return base || 'ללא שם';
}

function syncTargetPersonId(pid) {
    const cleanPid = pid ? String(pid).trim() : null;
    window.contextTargetPersonId = cleanPid;
    if (typeof contextTargetPersonId !== 'undefined') {
        try { contextTargetPersonId = cleanPid; } catch (_) {}
    }
    if (typeof setContextTargetPersonId === 'function') {
        try { setContextTargetPersonId(cleanPid); } catch (_) {}
    }
}

function hideContextMenuOnly() {
    const menu = document.getElementById('contextMenu');
    if (menu) {
        menu.style.display = 'none';
    }
}

function openNodeContextMenu(event, pid) {
    if (event) {
        event.preventDefault();
        event.stopPropagation();
    }
    const cleanPid = String(pid ?? '').trim();
    syncTargetPersonId(cleanPid);

    const menu = document.getElementById('contextMenu');
    if (!menu) return;

    const x = event ? event.clientX : 120;
    const y = event ? event.clientY : 120;

    menu.style.position = 'fixed';
    menu.style.zIndex = '9999';
    menu.style.display = 'block';
    menu.style.left = x + 'px';
    menu.style.top = y + 'px';
}

function initContextMenuDismiss() {
    if (contextMenuCloseBound) return;
    contextMenuCloseBound = true;

    document.addEventListener('click', function (e) {
        const menu = document.getElementById('contextMenu');
        if (!menu || menu.style.display === 'none') return;
        if (menu.contains(e.target) || e.target.closest('.node-card')) {
            return;
        }
        menu.style.display = 'none';
    });

    document.addEventListener('keydown', function (e) {
        if (e.key === 'Escape') {
            hideContextMenuOnly();
        }
    });
}

function addExtraGenerationRow() {
    extraEmptyRows += 1;
    if (typeof renderCurrentTree === 'function') renderCurrentTree();
}

function focusOnBranch() {
    const targetId = (typeof contextTargetPersonId !== 'undefined' && contextTargetPersonId)
        ? contextTargetPersonId
        : window.contextTargetPersonId;
    setFocusedPersonId(targetId ?? null);
    hideContextMenuOnly();
    const resetBtn = document.getElementById('btnResetFocus');
    if (resetBtn) resetBtn.style.display = 'inline-block';
    if (typeof renderCurrentTree === 'function') renderCurrentTree();
}

function resetBranchFocus() {
    setFocusedPersonId(null);
    const resetBtn = document.getElementById('btnResetFocus');
    if (resetBtn) resetBtn.style.display = 'none';
    if (typeof renderCurrentTree === 'function') renderCurrentTree();
}

function highlightConnections(personId) {
    const pidStr = String(personId ?? '').trim();
    if (!pidStr) return;

    const connectedPeople = new Set([pidStr]);
    document.querySelectorAll('.tree-edge').forEach(function (el) {
        const linked = (el.dataset.nodes || '').split(',').map(function (s) { return s.trim(); });
        const isLinked = linked.includes(pidStr);
        if (isLinked) {
            linked.forEach(function (id) { if (id) connectedPeople.add(id); });
            el.style.opacity = '1';
            el.setAttribute('stroke-width', '3');
        } else {
            el.style.opacity = '0.08';
            el.setAttribute('stroke-width', '1.4');
        }
    });

    document.querySelectorAll('.node-card[data-person-id]').forEach(function (card) {
        const cid = String(card.getAttribute('data-person-id') || '').trim();
        if (connectedPeople.has(cid)) {
            card.style.opacity = '1';
            card.style.boxShadow = '0 0 0 2px rgba(37, 99, 235, 0.35)';
        } else {
            card.style.opacity = '0.45';
            card.style.boxShadow = 'none';
        }
    });
}

function clearHighlights() {
    document.querySelectorAll('.tree-edge').forEach(function (el) {
        el.style.opacity = el.getAttribute('data-base-opacity') || '0.65';
        el.setAttribute('stroke-width', el.getAttribute('data-base-width') || '1.8');
    });
    document.querySelectorAll('.node-card[data-person-id]').forEach(function (card) {
        card.style.opacity = '1';
        card.style.boxShadow = 'none';
    });
}

function getBranchSubset(rootId, peopleMap, relationships, unionsList) {
    const rootStr = String(rootId ?? '').trim();
    const keep = new Set([rootStr]);
    (relationships || []).forEach(function (r) {
        if (r && String(r.child_id ?? '').trim() === rootStr) keep.add(String(r.parent_id ?? '').trim());
    });
    (unionsList || []).forEach(function (u) {
        if (!u) return;
        const u1 = String(u.partner_1_id ?? u.partner1_id ?? '').trim();
        const u2 = String(u.partner_2_id ?? u.partner2_id ?? '').trim();
        if (u1 === rootStr && u2) keep.add(u2);
        if (u2 === rootStr && u1) keep.add(u1);
    });
    let added = true;
    while (added) {
        added = false;
        (relationships || []).forEach(function (r) {
            if (!r) return;
            const pId = String(r.parent_id ?? '').trim();
            const cId = String(r.child_id ?? '').trim();
            if (keep.has(pId) && cId && !keep.has(cId)) { keep.add(cId); added = true; }
        });
        (unionsList || []).forEach(function (u) {
            if (!u) return;
            const u1 = String(u.partner_1_id ?? u.partner1_id ?? '').trim();
            const u2 = String(u.partner_2_id ?? u.partner2_id ?? '').trim();
            if (keep.has(u1) && u2 && !keep.has(u2)) { keep.add(u2); added = true; }
            if (keep.has(u2) && u1 && !keep.has(u1)) { keep.add(u1); added = true; }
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
    return String(str ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

function escapeCssAttr(str) {
    return String(str ?? '').replace(/"/g, '\\"').replace(/\\/g, '\\\\');
}

function highlightSearchedCardInDom(personId) {
    const pidStr = String(personId ?? '').trim();
    document.querySelectorAll('.node-card.search-matched').forEach(function (el) { el.classList.remove('search-matched'); });
    const targetCard = document.querySelector('.node-card[data-person-id="' + escapeCssAttr(pidStr) + '"]');
    if (targetCard) {
        targetCard.classList.add('search-matched');
        targetCard.scrollIntoView({ behavior: 'smooth', block: 'center', inline: 'center' });
    }
}

function focusOnPersonCard(personId) {
    const pidStr = String(personId ?? '').trim();
    window.activeSearchHighlightPersonId = pidStr;
    const focusId = getFocusedPersonId();
    const peopleMap = getSafePeopleMap();
    if (focusId && peopleMap[pidStr]) {
        const subset = getBranchSubset(focusId, peopleMap, getSafeRelationships(), getSafeUnions());
        if (!subset[pidStr]) { resetBranchFocus(); return; }
    }
    highlightSearchedCardInDom(pidStr);
}

function formatSearchResultLabel(item) {
    const mainText = formatFullName(item);
    const metaText = [item.tree_title ? 'אילן: ' + item.tree_title : (item.tree_id ? 'אילן: ' + item.tree_id : ''), item.occupation || ''].filter(Boolean).join(' · ');
    return { mainText: mainText, metaText: metaText };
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

    function renderDropdown(items) {
        currentItems = items || [];
        selectedIndex = -1;
        if (!currentItems.length) {
            resultsEl.innerHTML = '<div class="search-dropdown-empty">לא נמצאו תוצאות מתאימות</div>';
            resultsEl.classList.add('is-open');
            return;
        }
        resultsEl.innerHTML = currentItems.map(function (item, idx) {
            const f = formatSearchResultLabel(item);
            return '<button type="button" class="search-dropdown-item" data-search-idx="' + idx + '">' +
                '<span class="search-item-main">' + escapeSearchHtml(f.mainText) + '</span>' +
                '<span class="search-item-meta">' + escapeSearchHtml(f.metaText) + '</span></button>';
        }).join('');
        resultsEl.classList.add('is-open');
    }

    inputEl.addEventListener('input', function () {
        if (clearBtn) clearBtn.style.display = inputEl.value.trim() ? 'inline-flex' : 'none';
        clearTimeout(debounceTimer);
        debounceTimer = setTimeout(async function () {
            const q = inputEl.value.trim();
            if (!q) { closeDropdown(); return; }
            const localResults = typeof searchLoadedPeople === 'function' ? searchLoadedPeople(q, 25) : [];
            renderDropdown(localResults);
            if (searchAbortController) searchAbortController.abort();
            searchAbortController = new AbortController();
            try {
                if (typeof searchAllTreesRemote === 'function' && typeof mergeSearchResults === 'function') {
                    const remoteResults = await searchAllTreesRemote(q, 25, searchAbortController.signal);
                    if (inputEl.value.trim() === q) renderDropdown(mergeSearchResults(localResults, remoteResults, 25));
                }
            } catch (_) {}
        }, 200);
    });

    inputEl.addEventListener('keydown', function (e) {
        const buttons = resultsEl.querySelectorAll('.search-dropdown-item');
        if (!buttons.length || !resultsEl.classList.contains('is-open')) {
            if (e.key === 'Escape') closeDropdown();
            return;
        }
        if (e.key === 'ArrowDown') { e.preventDefault(); selectedIndex = (selectedIndex + 1) % buttons.length; }
        else if (e.key === 'ArrowUp') { e.preventDefault(); selectedIndex = (selectedIndex - 1 + buttons.length) % buttons.length; }
        else if (e.key === 'Enter' && selectedIndex >= 0) { e.preventDefault(); buttons[selectedIndex].click(); }
        else if (e.key === 'Escape') { closeDropdown(); }
    });

    resultsEl.addEventListener('click', async function (e) {
        const btn = e.target.closest('.search-dropdown-item');
        if (!btn) return;
        const chosen = currentItems[Number(btn.dataset.searchIdx)];
        if (!chosen) return;
        inputEl.value = formatSearchResultLabel(chosen).mainText;
        closeDropdown();
        if (typeof selectSearchResult === 'function') await selectSearchResult(chosen);
    });

    if (clearBtn) {
        clearBtn.addEventListener('click', function () {
            inputEl.value = '';
            clearBtn.style.display = 'none';
            window.activeSearchHighlightPersonId = null;
            document.querySelectorAll('.node-card.search-matched').forEach(function (el) { el.classList.remove('search-matched'); });
            closeDropdown();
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
    if (!canvasEl || canvasPanBound) return;
    canvasPanBound = true;
    let isDown = false, startX = 0, startY = 0, scrollL = 0, scrollT = 0;

    canvasEl.addEventListener('pointerdown', function (e) {
        if (e.button !== 0 || e.target.closest('.node-card, button, input, select, textarea, .popup-menu')) return;
        isDown = true;
        startX = e.clientX; startY = e.clientY;
        scrollL = canvasEl.scrollLeft; scrollT = canvasEl.scrollTop;
    });

    canvasEl.addEventListener('pointermove', function (e) {
        if (!isDown) return;
        canvasEl.scrollLeft = scrollL - (e.clientX - startX);
        canvasEl.scrollTop = scrollT - (e.clientY - startY);
    });

    window.addEventListener('pointerup', function () { isDown = false; });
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
        const idStr = String(p && (p.person_id ?? p.id) || '').trim();
        if (idStr && !personById[idStr]) { personById[idStr] = p; ids.push(idStr); }
    });

    const parentsOf = {}, childrenOf = {}, siblingsOf = {}, gen = {};
    ids.forEach(function (id) {
        parentsOf[id] = [];
        childrenOf[id] = [];
        siblingsOf[id] = [];
        gen[id] = hasManualGenValue(personById[id])
            ? Math.max(1, Math.min(25, Math.floor(Number(personById[id].manual_gen))))
            : 1;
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
                if (!siblingsOf[kids[i]].includes(kids[j])) siblingsOf[kids[i]].push(kids[j]);
                if (!siblingsOf[kids[j]].includes(kids[i])) siblingsOf[kids[j]].push(kids[i]);
            }
        }
    });

    relations.forEach(function (r) {
        if (!r) return;
        const pId = String(r.parent_id ?? '').trim();
        const cId = String(r.child_id ?? '').trim();
        if (!personById[pId] || !personById[cId] || pId === cId) return;
        if (!hasManualGenValue(personById[pId]) && gen[cId] > 1) {
            const targetParentGen = Math.max(1, gen[cId] - 1);
            if (targetParentGen > gen[pId]) {
                gen[pId] = targetParentGen;
            }
        }
    });

    const maxIter = Math.max(50, ids.length * 8);
    for (let iter = 0; iter < maxIter; iter++) {
        let changed = false;

        relations.forEach(function (r) {
            if (!r) return;
            const pId = String(r.parent_id ?? '').trim();
            const cId = String(r.child_id ?? '').trim();
            if (!gen[pId] || !gen[cId] || pId === cId) return;

            if (!hasManualGenValue(personById[cId]) && gen[cId] < gen[pId] + 1) {
                gen[cId] = Math.min(25, gen[pId] + 1);
                changed = true;
            } else if (!hasManualGenValue(personById[pId]) && gen[cId] > 1 && gen[pId] < gen[cId] - 1) {
                gen[pId] = Math.max(1, gen[cId] - 1);
                changed = true;
            }
        });

        Object.keys(siblingsOf).forEach(function (id) {
            if (hasManualGenValue(personById[id])) return;
            let best = gen[id];
            siblingsOf[id].forEach(function (s) { if (gen[s] > best) best = gen[s]; });
            if (best > gen[id]) { gen[id] = best; changed = true; }
        });

        unions.forEach(function (u) {
            if (!u) return;
            const u1 = String(u.partner_1_id ?? u.partner1_id ?? '').trim();
            const u2 = String(u.partner_2_id ?? u.partner2_id ?? '').trim();
            if (!gen[u1] || !gen[u2]) return;
            if (!hasManualGenValue(personById[u2]) && gen[u2] !== gen[u1]) {
                gen[u2] = gen[u1];
                changed = true;
            } else if (!hasManualGenValue(personById[u1]) && gen[u1] !== gen[u2]) {
                gen[u1] = gen[u2];
                changed = true;
            }
        });

        if (!changed) break;
    }

    return gen;
}

window.computeExactGenerations = computeExactGenerations;

function getCardPalette(p) {
    const isDec = p && p.is_living === false;
    const g = p && p.gender ? String(p.gender).toLowerCase() : 'unknown';
    if (g === 'female') return { bg: isDec ? '#fdf2f8' : '#fce7f3', border: isDec ? '#db2777' : '#ec4899' };
    if (g === 'male') return { bg: isDec ? '#eff6ff' : '#dbeafe', border: isDec ? '#2563eb' : '#3b82f6' };
    return { bg: isDec ? '#f1f5f9' : '#f8fafc', border: '#94a3b8' };
}

function renderPersonCardHtml(p, genNum) {
    const pid = String(p.person_id ?? p.id ?? '').trim();
    const fullName = escapeSearchHtml(formatFullName(p));
    const palette = getCardPalette(p);
    const dates = [];
    if (p.birth_date_approx) dates.push('נ׳ ' + escapeSearchHtml(p.birth_date_approx));
    if (p.is_living === false && p.death_date_approx) dates.push('נפ׳ ' + escapeSearchHtml(p.death_date_approx));

    return '<div class="node-card" data-person-id="' + escapeSearchHtml(pid) + '" ' +
        'style="position:relative !important; left:auto !important; right:auto !important; top:auto !important; flex:0 0 182px; width:182px; min-width:182px; max-width:182px; padding:7px 8px; border-radius:9px; border:1.5px solid ' + palette.border + '; background:' + palette.bg + '; box-sizing:border-box; cursor:pointer; overflow-wrap:break-word; word-break:normal; z-index:2; transition:opacity 0.15s ease, box-shadow 0.15s ease;" ' +
        'oncontextmenu="openNodeContextMenu(event, \'' + escapeSearchHtml(pid) + '\')" ' +
        'onmouseenter="highlightConnections(\'' + escapeSearchHtml(pid) + '\')" ' +
        'onmouseleave="clearHighlights()">' +
        '<div style="display:flex; flex-direction:column; align-items:center; justify-content:center; gap:2px; text-align:center;">' +
        '<div class="node-name" dir="auto" style="position:static !important; float:none !important; unicode-bidi:isolate; font-weight:700; font-size:13px; line-height:1.25; color:#0f172a;">' + fullName + '</div>' +
        '<div class="node-gen-tag" dir="auto" style="position:static !important; float:none !important; unicode-bidi:isolate; font-size:10px; font-weight:700; color:#334155; background:rgba(255,255,255,0.85); padding:1px 7px; border-radius:999px;">דור ' + genNum + '</div>' +
        (dates.length ? '<div class="node-dates" dir="auto" style="position:static !important; float:none !important; unicode-bidi:isolate; font-size:10px; color:#334155;">' + dates.join(' · ') + '</div>' : '') +
        (p.occupation ? '<div class="node-occ" dir="auto" style="position:static !important; float:none !important; unicode-bidi:isolate; font-size:10px; color:#475569;">' + escapeSearchHtml(p.occupation) + '</div>' : '') +
        '</div>' +
        '</div>';
}

function orderRowStrictGenerations(rowPeople, relationships, unionsList, prevRowOrderMap) {
    const byId = new Map();
    (rowPeople || []).forEach(function (p) {
        const id = String(p.person_id ?? p.id ?? '').trim();
        if (id) byId.set(id, p);
    });

    const spouseOf = new Map();
    (unionsList || []).forEach(function (u) {
        if (!u) return;
        const u1 = String(u.partner_1_id ?? u.partner1_id ?? '').trim();
        const u2 = String(u.partner_2_id ?? u.partner2_id ?? '').trim();
        if (byId.has(u1) && byId.has(u2) && u1 !== u2) {
            if (!spouseOf.has(u1)) spouseOf.set(u1, u2);
            if (!spouseOf.has(u2)) spouseOf.set(u2, u1);
        }
    });

    const parentsOf = new Map();
    (relationships || []).forEach(function (r) {
        if (!r) return;
        const pId = String(r.parent_id ?? '').trim();
        const cId = String(r.child_id ?? '').trim();
        if (!byId.has(cId) || !pId || pId === cId) return;
        if (!parentsOf.has(cId)) parentsOf.set(cId, []);
        if (!parentsOf.get(cId).includes(pId)) parentsOf.get(cId).push(pId);
    });

    function anchorScore(personId) {
        const pars = parentsOf.get(personId) || [];
        let sum = 0, cnt = 0;
        pars.forEach(function (pid) {
            if (prevRowOrderMap && prevRowOrderMap.has(pid)) { sum += prevRowOrderMap.get(pid); cnt += 1; }
            const sp = spouseOf.get(pid);
            if (sp && prevRowOrderMap && prevRowOrderMap.has(sp)) { sum += prevRowOrderMap.get(sp); cnt += 1; }
        });
        return cnt > 0 ? (sum / cnt) : Number.MAX_SAFE_INTEGER;
    }

    const items = Array.from(byId.values()).sort(function (a, b) {
        const idA = String(a.person_id ?? a.id).trim();
        const idB = String(b.person_id ?? b.id).trim();
        const sa = anchorScore(idA);
        const sb = anchorScore(idB);
        if (sa !== sb) return sa - sb;
        return formatFullName(a).localeCompare(formatFullName(b), 'he');
    });

    const visited = new Set();
    const ordered = [];
    items.forEach(function (p) {
        const pid = String(p.person_id ?? p.id ?? '').trim();
        if (!pid || visited.has(pid)) return;
        visited.add(pid);
        ordered.push(p);

        const spId = spouseOf.get(pid);
        if (spId && !visited.has(spId) && byId.has(spId)) {
            visited.add(spId);
            ordered.push(byId.get(spId));
        }
    });

    return ordered;
}

function drawExactTree(peopleMap, relationships, unionsList) {
    const mapObj = (peopleMap && typeof peopleMap === 'object') ? peopleMap : {};
    let workingList = Object.values(mapObj).filter(function (p) { return p && String(p.person_id ?? p.id ?? '').trim() !== ''; });
    const focusId = String(getFocusedPersonId() || '').trim();
    let workingMap = mapObj;

    if (focusId && mapObj[focusId]) {
        workingMap = getBranchSubset(focusId, mapObj, relationships || [], unionsList || []);
        workingList = Object.values(workingMap).filter(function (p) { return p && String(p.person_id ?? p.id ?? '').trim() !== ''; });
    }

    if (!workingList.length) {
        return '<div style="padding:24px; text-align:center; color:#64748b;">אין דמויות להצגה באילן זה.</div>';
    }

    const genMap = computeExactGenerations(workingList, relationships || [], unionsList || []);
    if (typeof lastComputedGen !== 'undefined') lastComputedGen = genMap;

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
    let prevOrderIndexMap = new Map();

    for (let g = 1; g <= totalRows; g++) {
        const rawRow = rowsByGen.get(g) || [];
        if (rawRow.length === 0 && g > maxGen) {
            rowsHtml += '<div class="gen-row" data-gen="' + g + '" style="display:flex; align-items:center; gap:14px; margin-bottom:18px; min-height:52px; width:max-content; min-width:100%;">' +
                '<div class="gen-label" style="flex:0 0 72px; font-weight:700; color:#334155; background:#e2e8f0; padding:5px 8px; border-radius:8px; text-align:center;">דור ' + g + '</div></div>';
            continue;
        }
        if (rawRow.length === 0) continue;

        const orderedRow = orderRowStrictGenerations(rawRow, relationships || [], unionsList || [], prevOrderIndexMap);
        const currentOrderIndexMap = new Map();
        orderedRow.forEach(function (person, idx) {
            currentOrderIndexMap.set(String(person.person_id ?? person.id).trim(), idx);
        });
        prevOrderIndexMap = currentOrderIndexMap;

        rowsHtml += '<div class="gen-row" data-gen="' + g + '" style="display:flex; align-items:flex-start; gap:14px; margin-bottom:36px; width:max-content; min-width:100%;">' +
            '<div class="gen-label" style="flex:0 0 72px; font-weight:700; color:#334155; background:#e2e8f0; padding:5px 8px; border-radius:8px; text-align:center; position:sticky; right:0; z-index:3;">דור ' + g + '</div>' +
            '<div class="gen-nodes" style="display:flex; flex-wrap:nowrap; align-items:flex-start; gap:14px;">' +
            orderedRow.map(function (p) { return renderPersonCardHtml(p, g); }).join('') +
            '</div></div>';
    }

    requestAnimationFrame(function () {
        drawTreeConnectorLines(workingMap, relationships || [], unionsList || []);
    });

    return '<div class="tree-wrapper" style="position:relative; display:inline-block; min-width:100%; padding:16px;">' +
        '<svg class="tree-edges-svg" style="position:absolute; inset:0; width:100%; height:100%; pointer-events:none; z-index:0;"></svg>' +
        '<div class="tree-generations" style="position:relative; z-index:2;">' + rowsHtml + '</div></div>';
}

function drawTreeConnectorLines(peopleMap, relationships, unionsList) {
    const wrapper = document.querySelector('#treeDiagram .tree-wrapper');
    const svg = document.querySelector('#treeDiagram .tree-edges-svg');
    if (!wrapper || !svg) return;
    const wRect = wrapper.getBoundingClientRect();
    if (!wRect.width || !wRect.height) return;

    svg.setAttribute('width', String(wRect.width));
    svg.setAttribute('height', String(wRect.height));
    svg.setAttribute('viewBox', '0 0 ' + wRect.width + ' ' + wRect.height);

    const boxes = new Map();
    wrapper.querySelectorAll('.node-card[data-person-id]').forEach(function (card) {
        const r = card.getBoundingClientRect();
        boxes.set(String(card.getAttribute('data-person-id') || '').trim(), {
            left: r.left - wRect.left, right: r.right - wRect.left,
            top: r.top - wRect.top, bottom: r.bottom - wRect.top,
            cx: r.left + r.width / 2 - wRect.left, cy: r.top + r.height / 2 - wRect.top
        });
    });

    let lines = '';
    const seenPairs = new Set();

    // ציור קווים רק לזוגות אמיתיים מ-unionsList (גם אם אינם סמוכים בשורה)
    (unionsList || []).forEach(function (u) {
        if (!u) return;
        const u1 = String(u.partner_1_id ?? u.partner1_id ?? '').trim();
        const u2 = String(u.partner_2_id ?? u.partner2_id ?? '').trim();
        if (!u1 || !u2 || u1 === u2 || !peopleMap[u1] || !peopleMap[u2]) return;
        const key = [u1, u2].sort().join('--');
        if (seenPairs.has(key)) return;
        seenPairs.add(key);

        const b1 = boxes.get(u1), b2 = boxes.get(u2);
        if (!b1 || !b2) return;

        const left = b1.cx <= b2.cx ? b1 : b2;
        const right = b1.cx <= b2.cx ? b2 : b1;
        const gap = right.left - left.right;
        const sameRow = Math.abs(left.cy - right.cy) < 35;
        const isDiv = String(u.union_status || u.status || '').toLowerCase().includes('divorc');
        const strokeColor = isDiv ? '#dc2626' : '#e11d48';
        const dashAttr = isDiv ? ' stroke-dasharray="4,3"' : '';

        if (sameRow && gap <= 36) {
            const y = (left.cy + right.cy) / 2;
            lines += '<line class="tree-edge" data-nodes="' + escapeSearchHtml(u1 + ',' + u2) + '" data-base-width="2.2" data-base-opacity="0.9" ' +
                'x1="' + left.right + '" y1="' + y + '" x2="' + right.left + '" y2="' + y + '" ' +
                'stroke="' + strokeColor + '" stroke-width="2.2"' + dashAttr + ' style="opacity:0.9;" />';
        } else if (sameRow) {
            // זוג באותה שורה שיש ביניהם כרטיסים אחרים - עוקף מתחת לתחתית הכרטיסים
            const routeY = Math.max(left.bottom, right.bottom) + 14;
            lines += '<path class="tree-edge" data-nodes="' + escapeSearchHtml(u1 + ',' + u2) + '" data-base-width="2" data-base-opacity="0.85" ' +
                'd="M ' + left.cx + ' ' + left.bottom + ' L ' + left.cx + ' ' + routeY + ' L ' + right.cx + ' ' + routeY + ' L ' + right.cx + ' ' + right.bottom + '" ' +
                'fill="none" stroke="' + strokeColor + '" stroke-width="2"' + dashAttr + ' style="opacity:0.85;" />';
        } else {
            const midX = (left.right + right.left) / 2;
            lines += '<path class="tree-edge" data-nodes="' + escapeSearchHtml(u1 + ',' + u2) + '" data-base-width="2" data-base-opacity="0.85" ' +
                'd="M ' + left.right + ' ' + left.cy + ' L ' + midX + ' ' + left.cy + ' L ' + midX + ' ' + right.cy + ' L ' + right.left + ' ' + right.cy + '" ' +
                'fill="none" stroke="' + strokeColor + '" stroke-width="2"' + dashAttr + ' style="opacity:0.85;" />';
        }
    });

    const seenRels = new Set();
    (relationships || []).forEach(function (rel) {
        if (!rel) return;
        const pId = String(rel.parent_id ?? '').trim();
        const cId = String(rel.child_id ?? '').trim();
        if (!pId || !cId || pId === cId || !peopleMap[pId] || !peopleMap[cId]) return;
        const relKey = pId + '->' + cId;
        if (seenRels.has(relKey)) return;
        seenRels.add(relKey);

        const pBox = boxes.get(pId), cBox = boxes.get(cId);
        if (!pBox || !cBox) return;

        const y1 = pBox.bottom;
        const y2 = cBox.top;
        const midY = (y1 + y2) / 2;

        lines += '<path class="tree-edge" data-nodes="' + escapeSearchHtml(pId + ',' + cId) + '" data-base-width="1.6" data-base-opacity="0.55" ' +
            'd="M ' + pBox.cx + ' ' + y1 + ' L ' + pBox.cx + ' ' + midY + ' L ' + cBox.cx + ' ' + midY + ' L ' + cBox.cx + ' ' + y2 + '" ' +
            'fill="none" stroke="#64748b" stroke-width="1.6" style="opacity:0.55;" />';
    });

    svg.innerHTML = lines;
}

window.drawExactTree = drawExactTree;
if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', function () {
        initCanvasPanning();
        initContextMenuDismiss();
    });
} else {
    setTimeout(function () {
        initCanvasPanning();
        initContextMenuDismiss();
    }, 0);
}
