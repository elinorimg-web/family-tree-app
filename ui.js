let focusedPersonId = null;
let extraEmptyRows = 0;
let searchAbortController = null;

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
    focusedPersonId = typeof contextTargetPersonId !== 'undefined' ? contextTargetPersonId : null;
    const menu = document.getElementById('contextMenu');
    if (menu) menu.style.display = 'none';
    const resetBtn = document.getElementById('btnResetFocus');
    if (resetBtn) resetBtn.style.display = 'inline-block';
    if (typeof renderCurrentTree === 'function') {
        renderCurrentTree();
    }
}

function resetBranchFocus() {
    focusedPersonId = null;
    const resetBtn = document.getElementById('btnResetFocus');
    if (resetBtn) resetBtn.style.display = 'none';
    if (typeof renderCurrentTree === 'function') {
        renderCurrentTree();
    }
}

function highlightConnections(personId) {
    const pidStr = String(personId);
    document.querySelectorAll('.tree-edge').forEach(el => {
        const linked = (el.dataset.nodes || '').split(',').map(s => s.trim());
        const isLinked = linked.includes(pidStr);
        el.style.opacity = isLinked ? '1' : '0.12';
        if (isLinked) el.setAttribute('stroke-width', '3.5');
    });
}

function clearHighlights() {
    document.querySelectorAll('.tree-edge').forEach(el => {
        el.style.opacity = '0.92';
        el.setAttribute('stroke-width', '2.4');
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

    const peopleMap = getSafePeopleMap();
    if (focusedPersonId && peopleMap[pidStr]) {
        const subset = getBranchSubset(
            focusedPersonId,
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

function computeExactGenerations(people, rels, unionsList) {
    const gen = {};
    const ids = (people || []).map(p => String(p.person_id));

    (people || []).forEach(p => {
        const idStr = String(p.person_id);
        const rawManual = Number(p.manual_gen);
        if (p.manual_gen !== null && p.manual_gen !== undefined && p.manual_gen !== '' && !Number.isNaN(rawManual)) {
            gen[idStr] = Math.max(0, Math.min(25, Math.floor(rawManual)));
        } else {
            gen[idStr] = 0;
        }
    });

    const maxIterations = Math.max(10, ids.length * 4);
    for (let iter = 0; iter < maxIterations; iter++) {
        let changed = false;

        (rels || []).forEach(r => {
            const pId = String(r.parent_id);
            const cId = String(r.child_id);
            if (!gen.hasOwnProperty(pId) || !gen.hasOwnProperty(cId)) return;

            const parentManual = (people || []).find(p => String(p.person_id) === pId)?.manual_gen;
            const childManual = (people || []).find(p => String(p.person_id) === cId)?.manual_gen;

            const hasParentManual = parentManual !== null && parentManual !== undefined && parentManual !== '' && !Number.isNaN(Number(parentManual));
            const hasChildManual = childManual !== null && childManual !== undefined && childManual !== '' && !Number.isNaN(Number(childManual));

            if (!hasChildManual && gen[cId] < gen[pId] + 1) {
                gen[cId] = Math.min(25, gen[pId] + 1);
                changed = true;
            } else if (!hasParentManual && gen[cId] > 0 && gen[pId] > gen[cId] - 1) {
                gen[pId] = Math.max(0, gen[cId] - 1);
                changed = true;
            }
        });

        (unionsList || []).forEach(u => {
            const u1 = String(u.partner_1_id);
            const u2 = String(u.partner_2_id);
            if (!gen.hasOwnProperty(u1) || !gen.hasOwnProperty(u2)) return;

            const p1Manual = (people || []).find(p => String(p.person_id) === u1)?.manual_gen;
            const p2Manual = (people || []).find(p => String(p.person_id) === u2)?.manual_gen;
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

    const minVal = Math.min(0, ...Object.values(gen));
    if (minVal < 0) {
        const shift = Math.abs(minVal);
        Object.keys(gen).forEach(k => {
            gen[k] += shift;
        });
    }

    return gen;
}

function renderTreeSvg(maxW, totalH, pos, cardW, cardH, unionsList, parentsByChild) {
    const elements = [];

    (unionsList || []).forEach(u => {
        const p1 = pos[String(u.partner_1_id)];
        const p2 = pos[String(u.partner_2_id)];
        if (!p1 || !p2) return;

        const left = p1.x < p2.x ? p1 : p2;
        const right = p1.x < p2.x ? p2 : p1;
        const x1 = left.x + cardW;
        const x2 = right.x;
        const y = left.y + cardH / 2;
        const isDivorced = u.union_status === 'divorced';
        const dashAttr = isDivorced ? ' stroke-dasharray="6,4"' : '';
        const strokeColor = isDivorced ? '#dc2626' : '#475569';
        const nodesAttr = `${u.partner_1_id},${u.partner_2_id}`;

        elements.push(
            `<line class="tree-edge" data-nodes="${escapeSearchHtml(nodesAttr)}" x1="${x1}" y1="${y}" x2="${x2}" y2="${y}" stroke="${strokeColor}" stroke-width="2.4" opacity="0.92"${dashAttr}></line>`
        );
    });

    const groupsByParentKey = new Map();
    Object.entries(parentsByChild || {}).forEach(([childId, pIds]) => {
        const cPos = pos[String(childId)];
        if (!cPos || !pIds || pIds.length === 0) return;
        const validParents = pIds.map(pid => String(pid)).filter(pid => pos[pid]);
        if (validParents.length === 0) return;

        const sortedKey = [...validParents].sort().join('|');
        if (!groupsByParentKey.has(sortedKey)) {
            groupsByParentKey.set(sortedKey, {
                parentIds: validParents,
                childIds: []
            });
        }
        groupsByParentKey.get(sortedKey).childIds.push(String(childId));
    });

    groupsByParentKey.forEach(group => {
        const { parentIds, childIds } = group;
        const parentPositions = parentIds.map(pid => pos[pid]).filter(Boolean);
        const childPositions = childIds
            .map(cid => ({ cid, p: pos[cid] }))
            .filter(item => item.p)
            .sort((a, b) => a.p.x - b.p.x);

        if (parentPositions.length === 0 || childPositions.length === 0) return;

        let anchorX;
        let anchorY;
        if (parentPositions.length >= 2) {
            const pA = parentPositions[0];
            const pB = parentPositions[1];
            anchorX = (pA.x + pB.x + cardW) / 2;
            anchorY = Math.max(pA.y, pB.y) + cardH / 2;
        } else {
            const single = parentPositions[0];
            anchorX = single.x + cardW / 2;
            anchorY = single.y + cardH;
        }

        const firstChildTopY = childPositions[0].p.y;
        const midY = (anchorY + firstChildTopY) / 2;
        const allNodesAttr = [...childIds, ...parentIds].join(',');

        elements.push(
            `<line class="tree-edge" data-nodes="${escapeSearchHtml(allNodesAttr)}" x1="${anchorX}" y1="${anchorY}" x2="${anchorX}" y2="${midY}" stroke="#64748b" stroke-width="2.4" opacity="0.92"></line>`
        );

        if (childPositions.length === 1) {
            const singleChildX = childPositions[0].p.x + cardW / 2;
            const singleChildY = childPositions[0].p.y;
            const d = `M ${anchorX} ${midY} L ${singleChildX} ${midY} L ${singleChildX} ${singleChildY}`;
            elements.push(
                `<path class="tree-edge" data-nodes="${escapeSearchHtml(allNodesAttr)}" d="${d}" fill="none" stroke="#64748b" stroke-width="2.4" opacity="0.92"></path>`
            );
        } else {
            const childXs = childPositions.map(item => item.p.x + cardW / 2);
            const minChildX = Math.min(...childXs, anchorX);
            const maxChildX = Math.max(...childXs, anchorX);

            elements.push(
                `<line class="tree-edge" data-nodes="${escapeSearchHtml(allNodesAttr)}" x1="${minChildX}" y1="${midY}" x2="${maxChildX}" y2="${midY}" stroke="#64748b" stroke-width="2.4" opacity="0.92"></line>`
            );

            childPositions.forEach(item => {
                const cx = item.p.x + cardW / 2;
                const cy = item.p.y;
                const nodePair = `${item.cid},${parentIds.join(',')}`;
                elements.push(
                    `<line class="tree-edge" data-nodes="${escapeSearchHtml(nodePair)}" x1="${cx}" y1="${midY}" x2="${cx}" y2="${cy}" stroke="#64748b" stroke-width="2.4" opacity="0.92"></line>`
                );
            });
        }
    });

    return `<svg width="${maxW}" height="${totalH}" viewBox="0 0 ${maxW} ${totalH}" style="position:absolute; top:0; left:0; pointer-events:none; z-index:8;">${elements.join('')}</svg>`;
}

function buildPersonCardHTML(p, x, y) {
    const pidStr = String(p.person_id);
    const isDeceased = p.is_living === false;
    let statusClass = '';
    if (isDeceased) {
        if (p.death_type === 'holocaust') statusClass = 'holocaust';
        else if (p.death_type === 'idf') statusClass = 'idf';
        else statusClass = 'deceased';
    }
    const genderClass = p.gender === 'female' ? 'female' : (p.gender === 'unknown' ? 'unknown-gender' : 'male');
    const focusRing = pidStr === String(focusedPersonId) ? 'outline: 3px solid #d97706;' : '';
    const isSearched = window.activeSearchHighlightPersonId && pidStr === String(window.activeSearchHighlightPersonId);
    const searchedClass = isSearched ? ' search-matched' : '';

    return '<div data-person-id="' + escapeSearchHtml(pidStr) + '" onmouseenter="highlightConnections(\'' + pidStr.replace(/'/g, "\\'") + '\')" onmouseleave="clearHighlights()" onclick="showPersonDetails(\'' + pidStr.replace(/'/g, "\\'") + '\')" oncontextmenu="if (typeof openContextMenu === \'function\') openContextMenu(event, \'' + pidStr.replace(/'/g, "\\'") + '\')" class="node-card ' + genderClass + ' ' + statusClass + searchedClass + '" style="left:' + Math.round(x) + 'px; top:' + Math.round(y) + 'px;' + focusRing + '">' +
        '<div class="node-name">' + escapeSearchHtml(formatFullName(p)) + '</div></div>';
}

function drawExactTree(allPeopleMap, relationships, unionsList) {
    const safePeopleMap = allPeopleMap || {};
    const safeRels = Array.isArray(relationships) ? relationships : [];
    const safeUnions = Array.isArray(unionsList) ? unionsList : [];

    const peopleMap = (focusedPersonId && safePeopleMap[focusedPersonId])
        ? getBranchSubset(focusedPersonId, safePeopleMap, safeRels, safeUnions)
        : safePeopleMap;

    const people = Object.values(peopleMap);
    if (people.length === 0) return '<p style="direction:rtl; padding:16px;">אין אנשים להצגה.</p>';

    const normalizedPeople = people.map(p => {
        const parsedManual = (p.manual_gen !== null && p.manual_gen !== undefined && p.manual_gen !== '' && !Number.isNaN(Number(p.manual_gen)))
            ? Number(p.manual_gen)
            : p.manual_gen;
        return Object.assign({}, p, {
            person_id: String(p.person_id),
            manual_gen: parsedManual
        });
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
        const pId = String(r.parent_id);
        const cId = String(r.child_id);
        if (!peopleMap[pId] || !peopleMap[cId]) return;
        if (!parentsByChild[cId]) parentsByChild[cId] = [];
        if (!parentsByChild[cId].includes(pId)) parentsByChild[cId].push(pId);
    });

    const cardW = 165, cardH = 58, gapX = 75, rowStepY = 185, labelW = 95, leftMargin = 40;
    const pos = {};
    let maxRowW = 600;
    const globalPlaced = new Set();

    function getAnchorX(childId) {
        const pIds = (parentsByChild[childId] || []).filter(pid => pos[pid]);
        if (pIds.length === 0) return 999999;
        if (pIds.length >= 2) return (pos[pIds[0]].x + pos[pIds[1]].x + cardW) / 2;
        return pos[pIds[0]].x + cardW / 2;
    }

    const genValues = Object.values(gen);
    const maxGenIndex = (genValues.length > 0 ? Math.max(...genValues, 0) : 0) + extraEmptyRows;

    for (let g = 0; g <= maxGenIndex; g++) {
        const ids = byGen[g] || [];
        const ordered = [];
        const sortedIds = [...ids].sort((a, b) => {
            const ax = getAnchorX(a), bx = getAnchorX(b);
            if (ax !== bx) return ax - bx;
            return safeUnions.filter(u => String(u.partner_1_id) === b || String(u.partner_2_id) === b).length -
                   safeUnions.filter(u => String(u.partner_1_id) === a || String(u.partner_2_id) === a).length;
        });

        sortedIds.forEach(id => {
            if (globalPlaced.has(id)) return;
            const myUnions = safeUnions.filter(u => {
                const u1 = String(u.partner_1_id);
                const u2 = String(u.partner_2_id);
                return (u1 === id || u2 === id) && peopleMap[u1] && peopleMap[u2];
            });
            const divorced = [...new Set(myUnions.filter(u => u.union_status === 'divorced').map(u => String(u.partner_1_id) === id ? String(u.partner_2_id) : String(u.partner_1_id)))];
            const married = [...new Set(myUnions.
