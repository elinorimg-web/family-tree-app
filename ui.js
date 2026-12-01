let focusedPersonId = null;
let extraEmptyRows = 0;
let searchAbortController = null;

function addExtraGenerationRow() {
    extraEmptyRows += 1;
    renderCurrentTree();
}

function focusOnBranch() {
    focusedPersonId = contextTargetPersonId;
    const resetBtn = document.getElementById('btnResetFocus');
    if (resetBtn) resetBtn.style.display = 'inline-block';
    renderCurrentTree();
}

function resetBranchFocus() {
    focusedPersonId = null;
    const resetBtn = document.getElementById('btnResetFocus');
    if (resetBtn) resetBtn.style.display = 'none';
    renderCurrentTree();
}

function highlightConnections(personId) {
    const pidStr = String(personId);
    document.querySelectorAll('.tree-edge').forEach(el => {
        const linked = (el.dataset.nodes || '').split(',').map(s => s.trim());
        const isLinked = linked.includes(pidStr);
        el.style.opacity = isLinked ? '1' : '0.1';
        if (isLinked) el.setAttribute('stroke-width', '3.5');
    });
}

function clearHighlights() {
    document.querySelectorAll('.tree-edge').forEach(el => {
        el.style.opacity = '0.9';
        el.setAttribute('stroke-width', '2.2');
    });
}

function getBranchSubset(rootId, peopleMap, relationships, unionsList) {
    const rootStr = String(rootId);
    const keep = new Set([rootStr]);

    (relationships || []).forEach(r => {
        if (String(r.child_id) === rootStr) keep.add(String(r.parent_id));
    });
    (unionsList || []).forEach(u => {
        if (String(u.partner_1_id) === rootStr) keep.add(String(u.partner_2_id));
        if (String(u.partner_2_id) === rootStr) keep.add(String(u.partner_1_id));
    });

    let added = true;
    while (added) {
        added = false;
        (relationships || []).forEach(r => {
            const pId = String(r.parent_id);
            const cId = String(r.child_id);
            if (keep.has(pId) && !keep.has(cId)) {
                keep.add(cId);
                added = true;
            }
        });
        (unionsList || []).forEach(u => {
            const u1 = String(u.partner_1_id);
            const u2 = String(u.partner_2_id);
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
    Object.keys(peopleMap || {}).forEach(id => {
        if (keep.has(String(id))) subMap[id] = peopleMap[id];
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

function highlightSearchedCardInDom(personId) {
    const pidStr = String(personId);
    document.querySelectorAll('.node-card.search-matched').forEach(el => {
        el.classList.remove('search-matched');
    });

    const targetCard = document.querySelector(`.node-card[data-person-id="${CSS.escape(pidStr)}"]`);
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
    const pidStr = String(personId);
    window.activeSearchHighlightPersonId = pidStr;

    if (focusedPersonId && typeof currentPeopleMap === 'object' && currentPeopleMap[pidStr]) {
        const subset = getBranchSubset(
            focusedPersonId,
            currentPeopleMap,
            typeof currentRelationships !== 'undefined' ? currentRelationships : [],
            typeof currentUnions !== 'undefined' ? currentUnions : []
        );
        if (!subset[pidStr]) {
            resetBranchFocus();
            return;
        }
    }

    highlightSearchedCardInDom(pidStr);
}

function searchLoadedPeople(query, limit = 25) {
    const q = String(query || '').trim().toLowerCase();
    if (!q || typeof currentPeopleMap !== 'object' || !currentPeopleMap) return [];

    const activeTreeId = typeof currentTreeId !== 'undefined' ? currentTreeId : null;
    const matches = [];

    for (const p of Object.values(currentPeopleMap)) {
        if (!p) continue;
        const fields = [
            p.first_name,
            p.last_name,
            p.maiden_name,
            p.occupation,
            p.birth_place,
            p.person_id
        ]
            .filter(Boolean)
            .map(v => String(v).toLowerCase());

        if (fields.some(f => f.includes(q))) {
            matches.push({
                person_id: p.person_id,
                tree_id: p.tree_id || activeTreeId,
                first_name: p.first_name,
                last_name: p.last_name,
                maiden_name: p.maiden_name,
                gender: p.gender,
                occupation: p.occupation,
                birth_date_approx: p.birth_date_approx,
                birth_place: p.birth_place
            });
            if (matches.length >= limit) break;
        }
    }

    return matches;
}

async function searchAllTreesRemote(query, limit = 25, signal) {
    const q = String(query || '').trim();
    if (!q) return [];

    const url = `/api/search?q=${encodeURIComponent(q)}&limit=${encodeURIComponent(limit)}`;
    const res = await fetch(url, { signal });
    if (!res.ok) {
        throw new Error(`שגיאת חיפוש מהשרת (${res.status})`);
    }
    const data = await res.json();
    return Array.isArray(data) ? data : [];
}

function mergeSearchResults(localResults = [], remoteResults = [], limit = 25) {
    const seen = new Set();
    const merged = [];

    for (const item of [...localResults, ...remoteResults]) {
        if (!item || item.person_id === undefined || item.person_id === null) continue;
        const key = `${String(item.tree_id ?? '')}::${String(item.person_id)}`;
        if (seen.has(key)) continue;
        seen.add(key);
        merged.push(item);
        if (merged.length >= limit) break;
    }

    return merged;
}

async function selectSearchResult(chosen) {
    if (!chosen || chosen.person_id === undefined || chosen.person_id === null) return;

    const targetPersonId = String(chosen.person_id);
    const targetTreeId = chosen.tree_id ? String(chosen.tree_id) : null;
    const activeTreeId = (typeof currentTreeId !== 'undefined' && currentTreeId !== null)
        ? String(currentTreeId)
        : null;

    if (targetTreeId && targetTreeId !== activeTreeId) {
        if (typeof currentTreeId !== 'undefined') {
            currentTreeId = targetTreeId;
        }
        const treeSelect = document.getElementById('treeSelect');
        if (treeSelect && Array.from(treeSelect.options).some(opt => String(opt.value) === targetTreeId)) {
            treeSelect.value = targetTreeId;
        }
        window.activeSearchHighlightPersonId = targetPersonId;
        if (typeof loadTreeData === 'function') {
            await loadTreeData();
        }
        highlightSearchedCardInDom(targetPersonId);
        return;
    }

    focusOnPersonCard(targetPersonId);
}

function formatSearchResultLabel(item) {
    const parts = [
        item.first_name,
        item.last_name,
        item.maiden_name ? `(לפני נישואין: ${item.maiden_name})` : ''
    ].filter(Boolean);

    const mainText = parts.join(' ').trim() || `רשומה #${item.person_id}`;
    const metaParts = [];
    if (item.tree_title) metaParts.push(`אילן: ${item.tree_title}`);
    else if (item.tree_id) metaParts.push(`אילן: ${item.tree_id}`);
    if (item.occupation) metaParts.push(item.occupation);

    return {
        mainText,
        metaText: metaParts.join(' · ')
    };
}

function initRecordSearchUI() {
    const inputEl = document.getElementById('treeSearchInput');
    const resultsEl = document.getElementById('treeSearchResults');
    const clearBtn = document.getElementById('treeSearchClearBtn');

    if (!inputEl || !resultsEl) return;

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
        buttons.forEach((btn, idx) => {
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

        resultsEl.innerHTML = currentItems.map((item, idx) => {
            const { mainText, metaText } = formatSearchResultLabel(item);
            return `
                <button type="button" class="search-dropdown-item" data-search-idx="${idx}">
                    <span class="search-item-main">${escapeSearchHtml(mainText)}</span>
                    <span class="search-item-meta">${escapeSearchHtml(metaText)}</span>
                </button>
            `;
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

    inputEl.addEventListener('input', () => {
        if (clearBtn) {
            clearBtn.style.display = inputEl.value.trim() ? 'inline-flex' : 'none';
        }
        clearTimeout(debounceTimer);
        debounceTimer = setTimeout(executeSearch, 200);
    });

    inputEl.addEventListener('keydown', (e) => {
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

    resultsEl.addEventListener('click', async (e) => {
        const btn = e.target.closest('.search-dropdown-item');
        if (!btn) return;
        const idx = Number(btn.dataset.searchIdx);
        const chosen = currentItems[idx];
        if (!chosen) return;

        const { mainText } = formatSearchResultLabel(chosen);
        inputEl.value = mainText;
        closeDropdown();

        if (typeof selectSearchResult === 'function') {
            await selectSearchResult(chosen);
        }
    });

    if (clearBtn) {
        clearBtn.addEventListener('click', () => {
            inputEl.value = '';
            clearBtn.style.display = 'none';
            window.activeSearchHighlightPersonId = null;
            document.querySelectorAll('.node-card.search-matched').forEach(el => {
                el.classList.remove('search-matched');
            });
            closeDropdown();
            inputEl.focus();
        });
    }

    document.addEventListener('click', (e) => {
        if (!inputEl.contains(e.target) && !resultsEl.contains(e.target) && (!clearBtn || !clearBtn.contains(e.target))) {
            closeDropdown();
        }
    });
}

document.addEventListener('DOMContentLoaded', () => {
    initRecordSearchUI();
});

function buildPersonCardHTML(p, x, y) {
    const isDeceased = p.is_living === false;
    let statusClass = '';
    if (isDeceased) {
        if (p.death_type === 'holocaust') statusClass = 'holocaust';
        else if (p.death_type === 'idf') statusClass = 'idf';
        else statusClass = 'deceased';
    }
    const genderClass = p.gender === 'female' ? 'female' : (p.gender === 'unknown' ? 'unknown-gender' : 'male');
    const focusRing = String(p.person_id) === String(focusedPersonId) ? 'outline: 3px solid #d97706;' : '';
    const isSearched = window.activeSearchHighlightPersonId && String(p.person_id) === String(window.activeSearchHighlightPersonId);
    const searchedClass = isSearched ? ' search-matched' : '';

    return '<div data-person-id="' + escapeSearchHtml(p.person_id) + '" onmouseenter="highlightConnections(\'' + p.person_id + '\')" onmouseleave="clearHighlights()" onclick="showPersonDetails(\'' + p.person_id + '\')" oncontextmenu="openContextMenu(event, \'' + p.person_id + '\')" class="node-card ' + genderClass + ' ' + statusClass + searchedClass + '" style="left:' + x + 'px; top:' + y + 'px;' + focusRing + '">' +
        '<div class="node-name">' + formatFullName(p) + '</div></div>';
}

function drawExactTree(allPeopleMap, relationships, unionsList) {
    const safePeopleMap = allPeopleMap || {};
    const safeRels = Array.isArray(relationships) ? relationships : [];
    const safeUnions = Array.isArray(unionsList) ? unionsList : [];

    const peopleMap = (focusedPersonId && safePeopleMap[focusedPersonId])
        ? getBranchSubset(focusedPersonId, safePeopleMap, safeRels, safeUnions)
        : safePeopleMap;

    const people = Object.values(peopleMap);
    if (people.length === 0) return '<p style="direction:rtl;">אין אנשים להצגה.</p>';

    const normalizedPeople = people.map(p => {
        const parsedManual = (p.manual_gen !== null && p.manual_gen !== undefined && p.manual_gen !== '' && !Number.isNaN(Number(p.manual_gen)))
            ? Number(p.manual_gen)
            : p.manual_gen;
        return Object.assign({}, p, { manual_gen: parsedManual });
    });

    const gen = computeExactGenerations(normalizedPeople, safeRels, safeUnions);

    if (typeof lastComputedGen === 'object' && lastComputedGen) {
        Object.keys(gen).forEach(id => {
            lastComputedGen[id] = gen[id];
        });
    }

    const byGen = {};
    normalizedPeople.forEach(p => {
        const g = gen[p.person_id] ?? 0;
        if (!byGen[g]) byGen[g] = [];
        byGen[g].push(p.person_id);
    });

    const parentsByChild = {};
    safeRels.forEach(r => {
        if (!peopleMap[r.parent_id] || !peopleMap[r.child_id]) return;
        if (!parentsByChild[r.child_id]) parentsByChild[r.child_id] = [];
        if (!parentsByChild[r.child_id].includes(r.parent_id)) parentsByChild[r.child_id].push(r.parent_id);
    });

    const cardW = 165, cardH = 58, gapX = 75, rowStepY = 185, labelW = 95;
    const pos = {};
    let maxW = 720;
    const globalPlaced = new Set();

    function getAnchorX(childId) {
        const pIds = (parentsByChild[childId] || []).filter(pid => pos[pid]);
        if (pIds.length === 0) return 999999;
        if (pIds.length >= 2) return (pos[pIds.at(0)].x + pos[pIds.at(1)].x + cardW) / 2;
        return pos[pIds.at(0)].x + cardW / 2;
    }

    const genValues = Object.values(gen);
    const maxGenIndex = (genValues.length > 0 ? Math.max(...genValues, 0) : 0) + extraEmptyRows;

    for (let g = 0; g <= maxGenIndex; g++) {
        const ids = byGen[g] || [];
        const ordered = [];
        const sortedIds = [...ids].sort((a, b) => {
            const ax = getAnchorX(a), bx = getAnchorX(b);
            if (ax !== bx) return ax - bx;
            return safeUnions.filter(u => u.partner_1_id === b || u.partner_2_id === b).length -
                   safeUnions.filter(u => u.partner_1_id === a || u.partner_2_id === a).length;
        });

        sortedIds.forEach(id => {
            if (globalPlaced.has(id)) return;
            const myUnions = safeUnions.filter(u =>
                (u.partner_1_id === id || u.partner_2_id === id) &&
                peopleMap[u.partner_1_id] &&
                peopleMap[u.partner_2_id]
            );
            const divorced = [...new Set(myUnions.filter(u => u.union_status === 'divorced').map(u => u.partner_1_id === id ? u.partner_2_id : u.partner_1_id))];
            const married = [...new Set(myUnions.filter(u => u.union_status !== 'divorced').map(u => u.partner_1_id === id ? u.partner_2_id : u.partner_1_id))];

            divorced.forEach(did => {
                if (ids.includes(did) && !globalPlaced.has(did)) {
                    ordered.push(did);
                    globalPlaced.add(did);
                }
            });
            if (!globalPlaced.has(id)) {
                ordered.push(id);
                globalPlaced.add(id);
            }
            married.forEach(mid => {
                if (ids.includes(mid) && !globalPlaced.has(mid)) {
                    ordered.push(mid);
                    globalPlaced.add(mid);
                }
            });
        });

        const rowW = ordered.length * cardW + Math.max(0, ordered.length - 1) * gapX;
        if (rowW + labelW + 100 > maxW) maxW = rowW + labelW + 100;
        ordered.forEach((id, idx) => {
            pos[id] = { x: 40 + idx * (cardW + gapX), y: 24 + g * rowStepY, rowW };
        });
    }

    const contentAreaW = maxW - labelW - 40;
    Object.values(pos).forEach(p => { p.x += (contentAreaW - p.rowW) / 2; });
    const totalRows = maxGenIndex + 1;
    const totalH = totalRows * rowStepY + 20;

    let bandsHtml = '';
    for (let g = 0; g < totalRows; g++) {
        const bandTop = g * rowStepY;
        const bg = g % 2 === 0 ? '#f8fafc' : '#ffffff';
        bandsHtml += '<div class="gen-band" style="top:' + bandTop + 'px; height:' + rowStepY + 'px; width:' + maxW + 'px; background:' + bg + ';">' +
            '<div class="gen-label">דור ' + (g + 1) + '</div></div>';
    }

    const svg = renderTreeSvg(maxW, totalH, pos, cardW, cardH, safeUnions, parentsByChild);
    const cardsHtml = normalizedPeople
        .filter(p => pos[p.person_id])
        .map(p => buildPersonCardHTML(p, pos[p.person_id].x, pos[p.person_id].y))
        .join('');

    return '<div class="svg-board" style="width:' + maxW + 'px; height:' + totalH + 'px;">' + bandsHtml + svg + cardsHtml + '</div>';
}
