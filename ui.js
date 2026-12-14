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

function openNodeContextMenu(event, pid) {
    if (event) {
        event.preventDefault();
        event.stopPropagation();
    }
    const cleanPid = String(pid ?? '').trim();
    window.contextTargetPersonId = cleanPid;
    if (typeof contextTargetPersonId !== 'undefined') {
        try { contextTargetPersonId = cleanPid; } catch (_) {}
    }
    if (typeof setContextTargetPersonId === 'function') {
        try { setContextTargetPersonId(cleanPid); } catch (_) {}
    }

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
        if (!menu.contains(e.target) && !e.target.closest('.node-card')) {
            menu.style.display = 'none';
        }
    });

    document.addEventListener('keydown', function (e) {
        if (e.key === 'Escape') {
            const menu = document.getElementById('contextMenu');
            if (menu) menu.style.display = 'none';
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
    const menu = document.getElementById('contextMenu');
    if (menu) menu.style.display = 'none';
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
        const u1 = String(u.partner_1_id ?? '').trim();
        const u2 = String(u.partner_2_id ?? '').trim();
        if (u1 === rootStr) keep.add(u2);
        if (u2 === rootStr) keep.add(u1);
    });
    let added = true;
    while (added) {
        added = false;
        (relationships || []).forEach(function (r) {
            if (!r) return;
            const pId = String(r.parent_id ?? '').trim();
            const cId = String(r.child_id ?? '').trim();
            if (keep.has(pId) && !keep.has(cId)) { keep.add(cId); added = true; }
        });
        (unionsList || []).forEach(function (u) {
            if (!u) return;
            const u1 = String(u.partner_1_id ?? '').trim();
            const u2 = String(u.partner_2_id ?? '').trim();
            if (keep.has(u1) && !keep.has(u2)) { keep.add(u2); added = true; }
            if (keep.has(u2) && !keep.has(u1)) { keep.add(u1); added = true; }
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
            const u1 = String(u.partner_1_id ?? '').trim();
            const u2 = String(u.partner_2_id ?? '').trim();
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
        'style="position:relative !important; left:auto !important; right:auto !important; top:auto !important; flex:0 0 180px; width:180px; min-width:180px; max-width:180px; padding:7px 8px; border-radius:9px; border:1.5px solid ' + palette.border + '; background:' + palette.bg + '; box-sizing:border-box; cursor:pointer; overflow-wrap:break-word; word-break:normal; z-index:2; transition:opacity 0.15s ease, box-shadow 0.15s ease;" ' +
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

// בונה ענף עבור דמות: אם יש לה הורה שטרם הוצג, מציג את ההורה (וזוגו) מעליה כדי שיישבו צמוד/סמוך
function renderNodeWithAncestorsAndDescendants(personId, byId, spouseOf, parentsOfChild, childrenOfParent, genMap, visited, depth) {
    const pid = String(personId || '').trim();
    if (!pid || !byId.has(pid) || visited.has(pid) || depth > 25) return '';

    const unvisitedParents = (parentsOfChild.get(pid) || []).filter(function (parId) {
        return byId.has(parId) && !visited.has(parId);
    });

    // אם לדמות יש הורה שעוד לא הוצג, נציג את ההורה מעל הדמות הנוכחית
    if (unvisitedParents.length > 0 && depth < 24) {
        const primaryParentId = unvisitedParents[0];
        const parentGroup = [byId.get(primaryParentId)];
        visited.add(primaryParentId);

        const pSpId = spouseOf.get(primaryParentId);
        if (pSpId && byId.has(pSpId) && !visited.has(pSpId)) {
            visited.add(pSpId);
            const a = byId.get(primaryParentId);
            const b = byId.get(pSpId);
            if (String(b.gender || '').toLowerCase() === 'male' && String(a.gender || '').toLowerCase() === 'female') {
                parentGroup.unshift(b);
            } else {
                parentGroup.push(b);
            }
        }

        const parentRowHtml = '<div class="branch-parents" style="display:inline-flex; flex-wrap:nowrap; align-items:flex-start; justify-content:center; gap:8px;">' +
            parentGroup.map(function (pr) {
                const g = Math.max(1, Number(genMap[String(pr.person_id ?? pr.id).trim()] || 1));
                return renderPersonCardHtml(pr, g);
            }).join('') +
            '</div>';

        const childBranchHtml = renderNodeWithAncestorsAndDescendants(
            pid, byId, spouseOf, parentsOfChild, childrenOfParent, genMap, visited, depth + 1
        );

        return '<div class="tree-branch" style="display:inline-flex; flex-direction:column; align-items:center; vertical-align:top;">' +
            parentRowHtml +
            (childBranchHtml ? '<div class="branch-children" style="display:flex; flex-wrap:nowrap; align-items:flex-start; justify-content:center; gap:18px; margin-top:34px;">' + childBranchHtml + '</div>' : '') +
            '</div>';
    }

    const selfGroup = [byId.get(pid)];
    visited.add(pid);

    const spId = spouseOf.get(pid);
    if (spId && byId.has(spId) && !visited.has(spId)) {
        visited.add(spId);
        const p1 = byId.get(pid);
        const p2 = byId.get(spId);
        if (String(p2.gender || '').toLowerCase() === 'male' && String(p1.gender || '').toLowerCase() === 'female') {
            selfGroup.unshift(p2);
        } else {
            selfGroup.push(p2);
        }
    }

    const childIds = [];
    selfGroup.forEach(function (pr) {
        const prId = String(pr.person_id ?? pr.id).trim();
        (childrenOfParent.get(prId) || []).forEach(function (cid) {
            if (byId.has(cid) && !visited.has(cid) && !childIds.includes(cid)) {
                childIds.push(cid);
            }
        });
    });

    childIds.sort(function (a, b) {
        return formatFullName(byId.get(a)).localeCompare(formatFullName(byId.get(b)), 'he');
    });

    const selfHtml = '<div class="branch-parents" style="display:inline-flex; flex-wrap:nowrap; align-items:flex-start; justify-content:center; gap:8px;">' +
        selfGroup.map(function (pr) {
            const g = Math.max(1, Number(genMap[String(pr.person_id ?? pr.id).trim()] || 1));
            return renderPersonCardHtml(pr, g);
        }).join('') +
        '</div>';

    let childrenHtml = '';
    if (childIds.length > 0) {
        const subBranches = childIds.map(function (cid) {
            return renderNodeWithAncestorsAndDescendants(cid, byId, spouseOf, parentsOfChild, childrenOfParent, genMap, visited, depth + 1);
        }).filter(Boolean).join('');

        if (subBranches) {
            childrenHtml = '<div class="branch-children" style="display:flex; flex-wrap:nowrap; align-items:flex-start; justify-content:center; gap:18px; margin-top:34px;">' +
                subBranches +
                '</div>';
        }
    }

    return '<div class="tree-branch" style="display:inline-flex; flex-direction:column; align-items:center; vertical-align:top;">' +
        selfHtml +
        childrenHtml +
        '</div>';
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

    const byId = new Map();
    workingList.forEach(function (p) {
        const id = String(p.person_id ?? p.id ?? '').trim();
        if (id) byId.set(id, p);
    });

    const spouseOf = new Map();
    (unionsList || []).forEach(function (u) {
        if (!u) return;
        const u1 = String(u.partner_1_id ?? '').trim();
        const u2 = String(u.partner_2_id ?? '').trim();
        if (byId.has(u1) && byId.has(u2) && u1 !== u2) {
            if (!spouseOf.has(u1)) spouseOf.set(u1, u2);
            if (!spouseOf.has(u2)) spouseOf.set(u2, u1);
        }
    });

    const childrenOfParent = new Map();
    const parentsOfChild = new Map();
    const hasParent = new Set();

    (relationships || []).forEach(function (r) {
        if (!r) return;
        const pId = String(r.parent_id ?? '').trim();
        const cId = String(r.child_id ?? '').trim();
        if (!byId.has(pId) || !byId.has(cId) || pId === cId) return;
        if (!childrenOfParent.has(pId)) childrenOfParent.set(pId, []);
        if (!childrenOfParent.get(pId).includes(cId)) childrenOfParent.get(pId).push(cId);
        if (!parentsOfChild.has(cId)) parentsOfChild.set(cId, []);
        if (!parentsOfChild.get(cId).includes(pId)) parentsOfChild.get(cId).push(pId);
        hasParent.add(cId);
    });

    const roots = Array.from(byId.keys())
        .filter(function (id) { return !hasParent.has(id); })
        .sort(function (a, b) {
            const ga = genMap[a] || 1;
            const gb = genMap[b] || 1;
            if (ga !== gb) return ga - gb;
            return formatFullName(byId.get(a)).localeCompare(formatFullName(byId.get(b)), 'he');
        });

    const visited = new Set();
    const forestHtmlParts = [];

    roots.forEach(function (rootId) {
        if (!visited.has(rootId)) {
            const html = renderNodeWithAncestorsAndDescendants(rootId, byId, spouseOf, parentsOfChild, childrenOfParent, genMap, visited, 1);
            if (html) forestHtmlParts.push(html);
        }
    });

    Array.from(byId.keys()).sort(function (a, b) {
        return formatFullName(byId.get(a)).localeCompare(formatFullName(byId.get(b)), 'he');
    }).forEach(function (id) {
        if (!visited.has(id)) {
            const html = renderNodeWithAncestorsAndDescendants(id, byId, spouseOf, parentsOfChild, childrenOfParent, genMap, visited, 1);
            if (html) forestHtmlParts.push(html);
        }
    });

    const extraRows = Math.max(0, Number(extraEmptyRows || 0));
    let extraHtml = '';
    for (let i = 0; i < extraRows; i++) {
        extraHtml += '<div style="margin-top:24px; padding:10px 14px; border:1px dashed #cbd5e1; border-radius:10px; color:#64748b; font-size:12px;">שורת דור נוספת</div>';
    }

    requestAnimationFrame(function () {
        drawTreeConnectorLines(workingMap, relationships || [], unionsList || []);
    });

    return '<div class="tree-wrapper" style="position:relative; display:inline-block; min-width:100%; padding:18px;">' +
        '<svg class="tree-edges-svg" style="position:absolute; inset:0; width:100%; height:100%; pointer-events:none; z-index:0;"></svg>' +
        '<div class="tree-generations" style="position:relative; z-index:2; display:flex; flex-wrap:nowrap; align-items:flex-start; gap:28px;">' +
        forestHtmlParts.join('') +
        '</div>' +
        extraHtml +
        '</div>';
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

    (unionsList || []).forEach(function (u) {
        if (!u) return;
        const u1 = String(u.partner_1_id ?? '').trim();
        const u2 = String(u.partner_2_id ?? '').trim();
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

        if (!sameRow || gap < -2 || gap > 18) return;

        const isDiv = String(u.union_status || u.status || '').toLowerCase().includes('divorc');
        const y = (left.cy + right.cy) / 2;
        lines += '<line class="tree-edge" data-nodes="' + escapeSearchHtml(u1 + ',' + u2) + '" data-base-width="2" data-base-opacity="0.85" ' +
            'x1="' + left.right + '" y1="' + y + '" x2="' + right.left + '" y2="' + y + '" ' +
            'stroke="' + (isDiv ? '#dc2626' : '#e11d48') + '" stroke-width="2"' + (isDiv ? ' stroke-dasharray="4,3"' : '') + ' style="opacity:0.85;" />';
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
