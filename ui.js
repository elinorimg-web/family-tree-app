window.focusedPersonId = window.focusedPersonId ?? null;
let extraEmptyRows = 0;
let searchAbortController = null;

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
    const pidStr = String(personId);
    document.querySelectorAll('.tree-edge').forEach(function (el) {
        const linked = (el.dataset.nodes || '').split(',').map(function (s) { return s.trim(); });
        const isLinked = linked.includes(pidStr);
        el.style.opacity = isLinked ? '1' : '0.12';
        if (isLinked) el.setAttribute('stroke-width', '3.5');
    });
}

function clearHighlights() {
    document.querySelectorAll('.tree-edge').forEach(function (el) {
        el.style.opacity = '0.92';
        el.setAttribute('stroke-width', '2.4');
    });
}

function getBranchSubset(rootId, peopleMap, relationships, unionsList) {
    const rootStr = String(rootId);
    const keep = new Set([rootStr]);

    (relationships || []).forEach(function (r) {
        if (String(r.child_id) === rootStr) keep.add(String(r.parent_id));
    });
    (unionsList || []).forEach(function (u) {
        if (String(u.partner_1_id) === rootStr) keep.add(String(u.partner_2_id));
        if (String(u.partner_2_id) === rootStr) keep.add(String(u.partner_1_id));
    });

    let added = true;
    while (added) {
        added = false;
        (relationships || []).forEach(function (r) {
            const pId = String(r.parent_id);
            const cId = String(r.child_id);
            if (keep.has(pId) && !keep.has(cId)) {
                keep.add(cId);
                added = true;
            }
        });
        (unionsList || []).forEach(function (u) {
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
    Object.keys(peopleMap || {}).forEach(function (id) {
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

function escapeCssAttr(str) {
    return String(str ?? '').replace(/"/g, '\\"').replace(/\\/g, '\\\\');
}

function highlightSearchedCardInDom(personId) {
    const pidStr = String(personId);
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
    const pidStr = String(personId);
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

function computeExactGenerations(people, rels, unionsList) {
    const gen = {};
    const ids = (people || []).map(function (p) { return String(p.person_id); });

    (people || []).forEach(function (p) {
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

        (rels || []).forEach(function (r) {
            const pId = String(r.parent_id);
            const cId = String(r.child_id);
            if (!gen.hasOwnProperty(pId) || !gen.hasOwnProperty(cId)) return;

            const parentObj = (people || []).find(function (p) { return String(p.person_id) === pId; });
            const childObj = (people || []).find(function (p) { return String(p.person_id) === cId; });
            const parentManual = parentObj ? parentObj.manual_gen : null;
            const childManual = childObj ? childObj.manual_gen : null;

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

        (unionsList || []).forEach(function (u) {
            const u1 = String(u.partner_1_id);
            const u2 = String(u.partner_2_id);
            if (!gen.hasOwnProperty(u1) || !gen.hasOwnProperty(u2)) return;

            const p1Obj = (people || []).find(function (p) { return String(p.person_id) === u1; });
            const p2Obj = (people || []).find(function (p) { return String(p.person_id) === u2; });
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

    const minVal = Math.min(0, ...Object.values(gen));
    if (minVal < 0) {
        const shift = Math.abs(minVal);
        Object.keys(gen).forEach(function (k) {
            gen[k] += shift;
        });
    }

    return gen;
}

function renderTreeSvg(maxW, totalH, pos, cardW, cardH, unionsList, parentsByChild) {
    const elements = [];

    // 1. קווי זוגיות (נישואין = קו מלא, גירושין = קו מקווקו אדום)
    (unionsList || []).forEach(function (u) {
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
        const strokeColor = isDivorced ? '#dc2626' : '#334155';
        const nodesAttr = String(u.partner_1_id) + ',' + String(u.partner_2_id);

        elements.push(
            '<line class="tree-edge" data-nodes="' + escapeSearchHtml(nodesAttr) + '" x1="' + x1 + '" y1="' + y + '" x2="' + x2 + '" y2="' + y + '" stroke="' + strokeColor + '" stroke-width="2.4" opacity="0.92"' + dashAttr + '></line>'
        );
    });

    // 2. קיבוץ ילדים לפי קבוצת ההורים המדויקת שלהם
    const groupsByParentKey = new Map();
    Object.entries(parentsByChild || {}).forEach(function (entry) {
        const childId = entry[0];
        const pIds = entry[1];
        const cPos = pos[String(childId)];
        if (!cPos || !pIds || pIds.length === 0) return;
        const validParents = pIds
            .map(function (pid) { return String(pid); })
            .filter(function (pid) { return Boolean(pos[pid]); });
        if (validParents.length === 0) return;

        const sortedKey = validParents.slice().sort().join('|');
        if (!groupsByParentKey.has(sortedKey)) {
            groupsByParentKey.set(sortedKey, {
                parentIds: validParents,
                childIds: []
            });
        }
        groupsByParentKey.get(sortedKey).childIds.push(String(childId));
    });

    const sortedGroups = Array.from(groupsByParentKey.values()).sort(function (a, b) {
        const aChildXs = a.childIds.filter(function (id) { return Boolean(pos[id]); }).map(function (id) { return pos[id].x; });
        const bChildXs = b.childIds.filter(function (id) { return Boolean(pos[id]); }).map(function (id) { return pos[id].x; });
        const aMin = aChildXs.length ? Math.min.apply(null, aChildXs) : 0;
        const bMin = bChildXs.length ? Math.min.apply(null, bChildXs) : 0;
        return aMin - bMin;
    });

    const groupIndexPerBand = new Map();

    sortedGroups.forEach(function (group) {
        const parentIds = group.parentIds;
        const childIds = Array.from(new Set(group.childIds));
        const parentPositions = parentIds.map(function (pid) { return pos[pid]; }).filter(Boolean);
        const childPositions = childIds
            .map(function (cid) { return { cid: cid, p: pos[cid] }; })
            .filter(function (item) { return Boolean(item.p); })
            .sort(function (a, b) { return a.p.x - b.p.x; });

        if (parentPositions.length === 0 || childPositions.length === 0) return;

        const maxParentBottom = Math.max.apply(
            null,
            parentPositions.map(function (p) { return p.y + cardH; })
        );
        const minChildTopY = Math.min.apply(
            null,
            childPositions.map(function (item) { return item.p.y; })
        );

        let parentX;
        let parentY;
        if (parentPositions.length >= 2) {
            const pA = parentPositions[0];
            const pB = parentPositions[1];
            parentX = (pA.x + pB.x + cardW) / 2;
            parentY = maxParentBottom;
        } else {
            const single = parentPositions[0];
            parentX = single.x + cardW / 2;
            parentY = single.y + cardH;
        }

        const gapStart = maxParentBottom + 16;
        const gapEnd = Math.max(gapStart + 26, minChildTopY - 14);
        const bandKey = Math.round(maxParentBottom / 50) + '_' + Math.round(minChildTopY / 50);
        const laneIdx = groupIndexPerBand.get(bandKey) || 0;
        groupIndexPerBand.set(bandKey, laneIdx + 1);

        const siblingBusY = Math.round(gapEnd - 8 - (laneIdx % 3) * 5);

        const childXs = childPositions.map(function (item) { return item.p.x + cardW / 2; });
        const siblingMinX = Math.min.apply(null, childXs);
        const siblingMaxX = Math.max.apply(null, childXs);
        const groupTargetX = (siblingMinX + siblingMaxX) / 2;
        const parentAndGroupNodes = childIds.concat(parentIds).join(',');

        elements.push(
            '<line class="tree-edge" data-nodes="' + escapeSearchHtml(parentAndGroupNodes) + '" x1="' + parentX + '" y1="' + parentY + '" x2="' + parentX + '" y2="' + siblingBusY + '" stroke="#94a3b8" stroke-width="1.8" opacity="0.72"></line>'
        );

        if (Math.abs(parentX - groupTargetX) > 1) {
            elements.push(
                '<line class="tree-edge" data-nodes="' + escapeSearchHtml(parentAndGroupNodes) + '" x1="' + parentX + '" y1="' + siblingBusY + '" x2="' + groupTargetX + '" y2="' + siblingBusY + '" stroke="#94a3b8" stroke-width="1.8" opacity="0.72"></line>'
            );
        }

        if (childPositions.length >= 2 && siblingMaxX > siblingMinX) {
            const siblingNodesAttr = childPositions.map(function (item) { return item.cid; }).join(',');
            elements.push(
                '<line class="tree-edge" data-nodes="' + escapeSearchHtml(siblingNodesAttr) + '" x1="' + siblingMinX + '" y1="' + siblingBusY + '" x2="' + siblingMaxX + '" y2="' + siblingBusY + '" stroke="#2563eb" stroke-width="2.6" opacity="0.96"></line>'
            );
        }

        childPositions.forEach(function (item) {
            const cx = item.p.x + cardW / 2;
            const cy = item.p.y;
            const nodePair = item.cid + ',' + parentIds.join(',');
            elements.push(
                '<line class="tree-edge" data-nodes="' + escapeSearchHtml(nodePair) + '" x1="' + cx + '" y1="' + siblingBusY + '" x2="' + cx + '" y2="' + cy + '" stroke="#2563eb" stroke-width="2.2" opacity="0.95"></line>'
            );
            elements.push(
                '<circle cx="' + cx + '" cy="' + siblingBusY + '" r="3" fill="#2563eb" opacity="0.95"></circle>'
            );
        });
    });

    return '<svg width="' + maxW + '" height="' + totalH + '" viewBox="0 0 ' + maxW + ' ' + totalH + '" style="position:absolute; top:0; left:0; z-index:1; pointer-events:none; overflow:visible;">' + elements.join('') + '</svg>';
}
