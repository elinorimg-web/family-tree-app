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

function addExtraGenerationRow() {
    extraEmptyRows += 1;
    if (typeof renderCurrentTree === 'function') renderCurrentTree();
}

function focusOnBranch() {
    setFocusedPersonId(typeof contextTargetPersonId !== 'undefined' ? contextTargetPersonId : null);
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
    document.querySelectorAll('.tree-edge').forEach(function (el) {
        const linked = (el.dataset.nodes || '').split(',').map(function (s) { return s.trim(); });
        const isLinked = linked.includes(pidStr);
        el.style.opacity = isLinked ? '1' : '0.12';
        if (isLinked) el.setAttribute('stroke-width', '3');
    });
}

function clearHighlights() {
    document.querySelectorAll('.tree-edge').forEach(function (el) {
        el.style.opacity = el.getAttribute('data-base-opacity') || '0.65';
        el.setAttribute('stroke-width', el.getAttribute('data-base-width') || '1.8');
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
        parentsOf[id] = []; childrenOf[id] = []; siblingsOf[id] = [];
        gen[id] = hasManualGenValue(personById[id]) ? Math.max(1, Math.min(25, Math.floor(Number(personById[id].manual_gen)))) : 1;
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

    const maxIter = Math.max(40, ids.length * 6);
    for (let iter = 0; iter < maxIter; iter++) {
        let changed = false;
        relations.forEach(function (r) {
            if (!r) return;
            const pId = String(r.parent_id ?? '').trim();
            const cId = String(r.child_id ?? '').trim();
            if (gen[pId] && gen[cId] && !hasManualGenValue(personById[cId]) && gen[cId] < gen[pId] + 1) {
                gen[cId] = Math.min(25, gen[pId] + 1);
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
            if (!hasManualGenValue(personById[u2]) && parentsOf[u2].length === 0 && gen[u2] !== gen[u1]) {
                gen[u2] = gen[u1]; changed = true;
            } else if (!hasManualGenValue(personById[u1]) && parentsOf[u1].length === 0 && gen[u1] !== gen[u2]) {
                gen[u1] = gen[u2]; changed = true;
            }
        });
        if (!changed) break;
    }

    ids.forEach(function (pId) {
        if (hasManualGenValue(personById[pId]) || parentsOf[pId].length > 0) return;
        let maxC = 0;
        childrenOf[pId].forEach(function (c) { if (gen[c] > maxC) maxC = gen[c]; });
        if (maxC > 1) gen[pId] = Math.max(1, maxC - 1);
    });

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
        'style="position:relative !important; left:auto !important; right:auto !important; top:auto !important; flex:0 0 186px; width:186px; min-width:186px; max-width:186px; padding:9px 9px; border-radius:10px; border:1.5px solid ' + palette.border + '; background:' + palette.bg + '; box-sizing:border-box; cursor:pointer; overflow-wrap:break-word; word-break:normal; z-index:2;" ' +
        'oncontextmenu="event.preventDefault(); if (typeof setContextTargetPersonId === \'function\') setContextTargetPersonId(\'' + escapeSearchHtml(pid) + '\'); const m = document.getElementById(\'contextMenu\'); if (m) { m.style.display = \'block\'; m.style.left = event.pageX + \'px\'; m.style.top = event.pageY + \'px\'; }" ' +
        'onmouseenter="highlightConnections(\'' + escapeSearchHtml(pid) + '\')" ' +
        'onmouseleave="clearHighlights()">' +
        '<div style="display:flex; flex-direction:column; align-items:center; justify-content:center; gap:3px; text-align:center;">' +
        '<div class="node-name" dir="auto" style="position:static !important; float:none !important; unicode-bidi:isolate; font-weight:700; font-size:13px; line-height:1.3; color:#0f172a;">' + fullName + '</div>' +
        '<div class="node-gen-tag" dir="auto" style="position:static !important; float:none !important; unicode-bidi:isolate; font-size:10px; font-weight:700; color:#334155; background:rgba(255,255,255,0.85); padding:1px 7px; border-radius:999px;">דור ' + genNum + '</div>' +
        (dates.length ? '<div class="node-dates" dir="auto" style="position:static !important; float:none !important; unicode-bidi:isolate; font-size:10.5px; color:#334155;">' + dates.join(' · ') + '</div>' : '') +
        (p.occupation ? '<div class="node-occ" dir="auto" style="position:static !important; float:none !important; unicode-bidi:isolate; font-size:10.5px; color:#475569;">' + escapeSearchHtml(p.occupation) + '</div>' : '') +
        '</div>' +
        '</div>';
}

// בונה בלוקים של הורים (זוג צמוד או הורה יחיד) והילדים שלהם מתחתיהם
function buildParentChildClusters(workingList, relationships, unionsList, genMap) {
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
    (relationships || []).forEach(function (r) {
        if (!r) return;
        const pId = String(r.parent_id ?? '').trim();
        const cId = String(r.child_id ?? '').trim();
        if (!byId.has(pId) || !byId.has(cId) || pId === cId) return;
        if (!childrenOfParent.has(pId)) childrenOfParent.set(pId, []);
        if (!childrenOfParent.get(pId).includes(cId)) childrenOfParent.get(pId).push(cId);
        if (!parentsOfChild.has(cId)) parentsOfChild.set(cId, []);
        if (!parentsOfChild.get(cId).includes(pId)) parentsOfChild.get(cId).push(pId);
    });

    const usedAsChild = new Set();
    const placedPeople = new Set();
    const clusters = [];

    // מזהים דמויות שיש להן ילדים כדי לייצר בלוק "הורים מעל + ילדים מתחת"
    const allIdsSorted = Array.from(byId.keys()).sort(function (a, b) {
        const ga = genMap[a] || 1;
        const gb = genMap[b] || 1;
        if (ga !== gb) return ga - gb;
        return formatFullName(byId.get(a)).localeCompare(formatFullName(byId.get(b)), 'he');
    });

    allIdsSorted.forEach(function (pid) {
        const kidsA = childrenOfParent.get(pid) || [];
        const spId = spouseOf.get(pid);
        const kidsB = spId ? (childrenOfParent.get(spId) || []) : [];
        const combinedKids = Array.from(new Set(kidsA.concat(kidsB))).filter(function (cid) {
            return byId.has(cid) && !usedAsChild.has(cid);
        });

        if (combinedKids.length > 0 && !placedPeople.has(pid)) {
            const parents = [byId.get(pid)];
            placedPeople.add(pid);

            if (spId && byId.has(spId) && !placedPeople.has(spId)) {
                // ממקמים בעל ואישה זה לצד זה (גבר ואישה / סדר קבוע)
                const p1 = byId.get(pid);
                const p2 = byId.get(spId);
                if (String(p2.gender || '').toLowerCase() === 'male' && String(p1.gender || '').toLowerCase() === 'female') {
                    parents.unshift(p2);
                } else {
                    parents.push(p2);
                }
                placedPeople.add(spId);
            }

            const sortedKids = combinedKids.sort(function (a, b) {
                return formatFullName(byId.get(a)).localeCompare(formatFullName(byId.get(b)), 'he');
            }).map(function (cid) {
                usedAsChild.add(cid);
                placedPeople.add(cid);
                return byId.get(cid);
            });

            clusters.push({
                topGen: Math.min.apply(null, parents.map(function (pr) { return genMap[String(pr.person_id ?? pr.id).trim()] || 1; })),
                parents: parents,
                children: sortedKids
            });
        }
    });

    // דמויות בודדות / זוגות ללא ילדים מוצגים מסודרים לפי דור וזוגיות צמודה
    const leftovers = allIdsSorted.filter(function (id) { return !placedPeople.has(id); });
    const visitedLeft = new Set();
    const standaloneByGen = new Map();

    leftovers.forEach(function (id) {
        if (visitedLeft.has(id)) return;
        const p = byId.get(id);
        const g = genMap[id] || 1;
        const pair = [p];
        visitedLeft.add(id);

        const spId = spouseOf.get(id);
        if (spId && byId.has(spId) && !visitedLeft.has(spId)) {
            const sp = byId.get(spId);
            if (String(sp.gender || '').toLowerCase() === 'male' && String(p.gender || '').toLowerCase() === 'female') {
                pair.unshift(sp);
            } else {
                pair.push(sp);
            }
            visitedLeft.add(spId);
        }

        if (!standaloneByGen.has(g)) standaloneByGen.set(g, []);
        standaloneByGen.get(g).push(pair);
    });

    return { clusters: clusters, standaloneByGen: standaloneByGen, genMap: genMap };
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

    const built = buildParentChildClusters(workingList, relationships || [], unionsList || [], genMap);
    let maxGen = 1;
    workingList.forEach(function (p) {
        const g = Math.max(1, Number(genMap[String(p.person_id ?? p.id).trim()] || 1));
        if (g > maxGen) maxGen = g;
    });

    let blocksHtml = '';

    // מציירים כל יחידת משפחה (הורים מעל + ילדים מתחתיהם)
    built.clusters.forEach(function (cl) {
        const parentsHtml = cl.parents.map(function (pr) {
            const g = Math.max(1, Number(genMap[String(pr.person_id ?? pr.id).trim()] || cl.topGen));
            return renderPersonCardHtml(pr, g);
        }).join('');

        const kidsHtml = cl.children.map(function (ch) {
            const g = Math.max(1, Number(genMap[String(ch.person_id ?? ch.id).trim()] || cl.topGen + 1));
            return renderPersonCardHtml(ch, g);
        }).join('');

        blocksHtml += '<div class="family-cluster" style="display:inline-flex; flex-direction:column; align-items:center; gap:34px; padding:14px 18px; background:rgba(255,255,255,0.65); border:1px solid #e2e8f0; border-radius:14px; vertical-align:top;">' +
            '<div class="cluster-parents" style="display:flex; flex-wrap:nowrap; align-items:flex-start; justify-content:center; gap:14px;">' + parentsHtml + '</div>' +
            '<div class="cluster-children" style="display:flex; flex-wrap:wrap; align-items:flex-start; justify-content:center; gap:14px; max-width:820px;">' + kidsHtml + '</div>' +
            '</div>';
    });

    // מוסיפים זוגות / דמויות ללא ילדים לפי דור
    const extraRows = Math.max(0, Number(extraEmptyRows || 0));
    const totalGens = maxGen + extraRows;
    for (let g = 1; g <= totalGens; g++) {
        const pairs = built.standaloneByGen.get(g) || [];
        if (!pairs.length && g <= maxGen) continue;
        const pairsHtml = pairs.map(function (pair) {
            return '<div style="display:inline-flex; flex-wrap:nowrap; align-items:flex-start; gap:14px;">' +
                pair.map(function (person) { return renderPersonCardHtml(person, g); }).join('') +
                '</div>';
        }).join('');

        blocksHtml += '<div class="standalone-gen-group" style="display:inline-flex; flex-direction:column; align-items:flex-start; gap:10px; padding:12px 16px; background:rgba(248,250,252,0.8); border:1px dashed #cbd5e1; border-radius:12px; vertical-align:top;">' +
            '<div style="font-size:12px; font-weight:700; color:#475569; background:#e2e8f0; padding:3px 10px; border-radius:999px;">דור ' + g + '</div>' +
            '<div style="display:flex; flex-wrap:wrap; align-items:flex-start; gap:16px; max-width:780px;">' + (pairsHtml || '<div style="color:#94a3b8; font-size:12px;">שורת דור ריקה</div>') + '</div>' +
            '</div>';
    }

    requestAnimationFrame(function () {
        drawTreeConnectorLines(workingMap, relationships || [], unionsList || []);
    });

    return '<div class="tree-wrapper" style="position:relative; display:inline-block; min-width:100%; padding:18px;">' +
        '<svg class="tree-edges-svg" style="position:absolute; inset:0; width:100%; height:100%; pointer-events:none; z-index:0;"></svg>' +
        '<div class="tree-generations" style="position:relative; z-index:2; display:flex; flex-wrap:wrap; align-items:flex-start; gap:20px;">' + blocksHtml + '</div></div>';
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

    // קו זוגיות אדום רק בין בני זוג אמיתיים שיושבים צמודים זה ליד זה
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

        if (!sameRow || gap < -2 || gap > 24) return;

        const isDiv = String(u.union_status || u.status || '').toLowerCase().includes('divorc');
        const y = (left.cy + right.cy) / 2;
        lines += '<line class="tree-edge" data-nodes="' + escapeSearchHtml(u1 + ',' + u2) + '" data-base-width="2" data-base-opacity="0.85" ' +
            'x1="' + left.right + '" y1="' + y + '" x2="' + right.left + '" y2="' + y + '" ' +
            'stroke="' + (isDiv ? '#dc2626' : '#e11d48') + '" stroke-width="2"' + (isDiv ? ' stroke-dasharray="4,3"' : '') + ' style="opacity:0.85;" />';
    });

    // קווי הורה-ילד נקיים מהורה מעל אל ילד מתחתיו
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
        if (cBox.top <= pBox.bottom - 5) return;

        const midY = (pBox.bottom + cBox.top) / 2;
        lines += '<path class="tree-edge" data-nodes="' + escapeSearchHtml(pId + ',' + cId) + '" data-base-width="1.6" data-base-opacity="0.55" ' +
            'd="M ' + pBox.cx + ' ' + pBox.bottom + ' L ' + pBox.cx + ' ' + midY + ' L ' + cBox.cx + ' ' + midY + ' L ' + cBox.cx + ' ' + cBox.top + '" ' +
            'fill="none" stroke="#64748b" stroke-width="1.6" style="opacity:0.55;" />';
    });

    svg.innerHTML = lines;
}

window.drawExactTree = drawExactTree;
if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', initCanvasPanning);
else setTimeout(initCanvasPanning, 0);
