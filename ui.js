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
        const strokeColor = isDivorced ? '#dc2626' : '#475569';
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

    // מיון קבוצות לפי מיקום אופקי כדי לחלק גבהי מסלול נקיים (lanes) באותו רווח בין דורות
    const sortedGroups = Array.from(groupsByParentKey.values()).sort(function (a, b) {
        const aMin = Math.min.apply(null, a.childIds.filter(function (id) { return Boolean(pos[id]); }).map(function (id) { return pos[id].x; }));
        const bMin = Math.min.apply(null, b.childIds.filter(function (id) { return Boolean(pos[id]); }).map(function (id) { return pos[id].x; }));
        return aMin - bMin;
    });

    const groupCounterPerBand = new Map();

    sortedGroups.forEach(function (group) {
        const parentIds = group.parentIds;
        const childIds = Array.from(new Set(group.childIds));
        const parentPositions = parentIds.map(function (pid) { return pos[pid]; }).filter(Boolean);
        const childPositions = childIds
            .map(function (cid) { return { cid: cid, p: pos[cid] }; })
            .filter(function (item) { return Boolean(item.p); })
            .sort(function (a, b) { return a.p.x - b.p.x; });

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

        const maxParentBottom = Math.max.apply(
            null,
            parentPositions.map(function (p) { return p.y + cardH; })
        );
        const firstChildTopY = Math.min.apply(
            null,
            childPositions.map(function (item) { return item.p.y; })
        );

        // גובה נקי בתוך המרווח שבין ההורים לילדים, עם הפרדת נתיבים (lane) בין קבוצות באותו מרווח
        const gapStart = maxParentBottom + 14;
        const gapEnd = Math.max(gapStart + 18, firstChildTopY - 14);
        const bandKey = Math.round(maxParentBottom / 40) + '_' + Math.round(firstChildTopY / 40);
        const laneIdx = groupCounterPerBand.get(bandKey) || 0;
        groupCounterPerBand.set(bandKey, laneIdx + 1);

        const usableSpan = Math.max(16, gapEnd - gapStart);
        const laneRatio = ((laneIdx % 3) + 1) / 4; // 0.25, 0.5, 0.75 בתוך המרווח
        const midY = Math.round(gapStart + usableSpan * laneRatio);

        const parentAndGroupNodes = childIds.concat(parentIds).join(',');

        // 1. ירידה מההורה/זוג אל גובה המסלול הייחודי של הקבוצה
        elements.push(
            '<line class="tree-edge" data-nodes="' + escapeSearchHtml(parentAndGroupNodes) + '" x1="' + anchorX + '" y1="' + anchorY + '" x2="' + anchorX + '" y2="' + midY + '" stroke="#64748b" stroke-width="2.2" opacity="0.9"></line>'
        );

        if (childPositions.length === 1) {
            const singleChildX = childPositions[0].p.x + cardW / 2;
            const singleChildY = childPositions[0].p.y;
            const d = 'M ' + anchorX + ' ' + midY + ' L ' + singleChildX + ' ' + midY + ' L ' + singleChildX + ' ' + singleChildY;
            elements.push(
                '<path class="tree-edge" data-nodes="' + escapeSearchHtml(parentAndGroupNodes) + '" d="' + d + '" fill="none" stroke="#64748b" stroke-width="2.2" opacity="0.9"></path>'
            );
        } else {
            // 2. פס אחים אופקי מדויק: מחבר רק בין הילדים של קבוצת ההורים הזו בלבד
            const childXs = childPositions.map(function (item) { return item.p.x + cardW / 2; });
            const siblingMinX = Math.min.apply(null, childXs);
            const siblingMaxX = Math.max.apply(null, childXs);
            const siblingNodesAttr = childPositions.map(function (item) { return item.cid; }).join(',');

            if (siblingMaxX > siblingMinX) {
                elements.push(
                    '<line class="tree-edge" data-nodes="' + escapeSearchHtml(siblingNodesAttr) + '" x1="' + siblingMinX + '" y1="' + midY + '" x2="' + siblingMaxX + '" y2="' + midY + '" stroke="#2563eb" stroke-width="2.4" opacity="0.95"></line>'
                );
            }

            // 3. קישור מקומי קצר מ-anchorX אל פס האחים של אותה קבוצה רק אם anchorX מחוץ לטווח הילדים
            if (anchorX < siblingMinX) {
                elements.push(
                    '<line class="tree-edge" data-nodes="' + escapeSearchHtml(parentAndGroupNodes) + '" x1="' + anchorX + '" y1="' + midY + '" x2="' + siblingMinX + '" y2="' + midY + '" stroke="#64748b" stroke-width="2" opacity="0.88"></line>'
                );
            } else if (anchorX > siblingMaxX) {
                elements.push(
                    '<line class="tree-edge" data-nodes="' + escapeSearchHtml(parentAndGroupNodes) + '" x1="' + siblingMaxX + '" y1="' + midY + '" x2="' + anchorX + '" y2="' + midY + '" stroke="#64748b" stroke-width="2" opacity="0.88"></line>'
                );
            }

            // 4. קו אנכי לכל ילד מקבוצת ההורים הזו אל הכרטיס שלו
            childPositions.forEach(function (item) {
                const cx = item.p.x + cardW / 2;
                const cy = item.p.y;
                const nodePair = item.cid + ',' + parentIds.join(',');
                elements.push(
                    '<line class="tree-edge" data-nodes="' + escapeSearchHtml(nodePair) + '" x1="' + cx + '" y1="' + midY + '" x2="' + cx + '" y2="' + cy + '" stroke="#64748b" stroke-width="2.2" opacity="0.9"></line>'
                );
            });
        }
    });

    return '<svg width="' + maxW + '" height="' + totalH + '" viewBox="0 0 ' + maxW + ' ' + totalH + '" style="position:absolute; top:0; left:0; pointer-events:none; z-index:8;">' + elements.join('') + '</svg>';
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

    const normalizedPeople = people.map(function (p) {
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
        Object.keys(gen).forEach(function (id) {
            lastComputedGen[id] = gen[id];
        });
    }

    const byGen = {};
    normalizedPeople.forEach(function (p) {
        const g = gen[p.person_id] ?? 0;
        if (!byGen[g]) byGen[g] = [];
        byGen[g].push(p.person_id);
    });

    const parentsByChild = {};
    safeRels.forEach(function (r) {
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
        const pIds = (parentsByChild[childId] || []).filter(function (pid) { return Boolean(pos[pid]); });
        if (pIds.length === 0) return 999999;
        if (pIds.length >= 2) return (pos[pIds[0]].x + pos[pIds[1]].x + cardW) / 2;
        return pos[pIds[0]].x + cardW / 2;
    }

    const genValues = Object.values(gen);
    const maxGenIndex = (genValues.length > 0 ? Math.max.apply(null, genValues.concat([0])) : 0) + extraEmptyRows;

    for (let g = 0; g <= maxGenIndex; g++) {
        const ids = byGen[g] || [];
        const ordered = [];
        const sortedIds = ids.slice().sort(function (a, b) {
            const ax = getAnchorX(a), bx = getAnchorX(b);
            if (ax !== bx) return ax - bx;
            return safeUnions.filter(function (u) { return String(u.partner_1_id) === b || String(u.partner_2_id) === b; }).length -
                   safeUnions.filter(function (u) { return String(u.partner_1_id) === a || String(u.partner_2_id) === a; }).length;
        });

        sortedIds.forEach(function (id) {
            if (globalPlaced.has(id)) return;
            const myUnions = safeUnions.filter(function (u) {
                const u1 = String(u.partner_1_id);
                const u2 = String(u.partner_2_id);
                return (u1 === id || u2 === id) && peopleMap[u1] && peopleMap[u2];
            });
            const divorced = Array.from(new Set(myUnions.filter(function (u) { return u.union_status === 'divorced'; }).map(function (u) { return String(u.partner_1_id) === id ? String(u.partner_2_id) : String(u.partner_1_id); })));
            const married = Array.from(new Set(myUnions.filter(function (u) { return u.union_status !== 'divorced'; }).map(function (u) { return String(u.partner_1_id) === id ? String(u.partner_2_id) : String(u.partner_1_id); })));

            divorced.forEach(function (did) {
                if (ids.includes(did) && !globalPlaced.has(did)) {
                    ordered.push(did);
                    globalPlaced.add(did);
                }
            });
            if (!globalPlaced.has(id)) {
                ordered.push(id);
                globalPlaced.add(id);
            }
            married.forEach(function (mid) {
                if (ids.includes(mid) && !globalPlaced.has(mid)) {
                    ordered.push(mid);
                    globalPlaced.add(mid);
                }
            });
        });

        const rowW = ordered.length * cardW + Math.max(0, ordered.length - 1) * gapX;
        if (rowW > maxRowW) maxRowW = rowW;
        ordered.forEach(function (id, idx) {
            pos[id] = { x: leftMargin + idx * (cardW + gapX), y: 24 + g * rowStepY, rowW: rowW };
        });
    }

    const maxW = Math.max(760, maxRowW + labelW + leftMargin * 2);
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
        .filter(function (p) { return Boolean(pos[p.person_id]); })
        .map(function (p) { return buildPersonCardHTML(p, pos[p.person_id].x, pos[p.person_id].y); })
        .join('');

    return '<div class="svg-board" style="position:relative; width:' + maxW + 'px; height:' + totalH + 'px;">' + bandsHtml + svg + cardsHtml + '</div>';
}

function showPersonDetails(personId) {
    const peopleMap = getSafePeopleMap();
    const p = (peopleMap && (peopleMap[personId] || peopleMap[String(personId)])) || null;
    if (!p) return;

    const modal = document.getElementById('bioModal');
    const titleEl = document.getElementById('bioTitle');
    const contentEl = document.getElementById('bioContent');
    const editBtn = document.getElementById('btnEditFromBio');

    if (titleEl) titleEl.textContent = formatFullName(p);

    const lines = [];
    if (p.occupation) lines.push('עיסוק: ' + p.occupation);
    if (p.birth_date_approx) lines.push('לידה: ' + p.birth_date_approx);
    if (p.birth_place) lines.push('מקום לידה: ' + p.birth_place);
    if (p.is_living === false) {
        lines.push('פטירה: ' + (p.death_date_approx || 'נפטר/ה'));
        if (p.burial_place) lines.push('מקום קבורה: ' + p.burial_place);
    }
    if (p.link_1) lines.push('קישור 1: ' + p.link_1);
    if (p.link_2) lines.push('קישור 2: ' + p.link_2);
    if (p.notes) lines.push('\nהערות וסיפור חיים:\n' + p.notes);

    if (contentEl) {
        contentEl.textContent = lines.length > 0 ? lines.join('\n') : 'אין פרטים נוספים רשומים.';
    }

    if (editBtn) {
        editBtn.onclick = function () {
            if (modal) modal.style.display = 'none';
            if (typeof startEditPerson === 'function') {
                startEditPerson(p.person_id);
            }
        };
    }

    if (modal) modal.style.display = 'flex';
}

async function deletePerson(personId) {
    if (!personId) return;
    const confirmed = window.confirm('האם למחוק רשומה זו מהאילן?');
    if (!confirmed) return;

    try {
        const res = await fetch('/api/individuals/' + encodeURIComponent(personId), {
            method: 'DELETE'
        });
        const data = await res.json().catch(function () { return {}; });
        if (!res.ok) {
            throw new Error(data.error || ('שגיאה במחיקת הרשומה (' + res.status + ')'));
        }
        if (typeof resetPersonForm === 'function') resetPersonForm();
        if (typeof loadTreeData === 'function') await loadTreeData();
    } catch (err) {
        console.error('[deletePerson]', err);
        alert('שגיאה במחיקת הרשומה: ' + (err && err.message ? err.message : 'שגיאה לא ידועה'));
    }
}

window.updateFloatingGenerationBadge = function () {
    const badge = document.getElementById('floatingGenBadge');
    const canvas = document.querySelector('.tree-canvas');
    if (!badge || !canvas) return;

    const rowStepY = 185;
    const currentGen = Math.max(1, Math.floor((canvas.scrollTop + 60) / rowStepY) + 1);
    badge.textContent = 'דור ' + currentGen;
};

function getCustomSurnames() {
    try {
        const raw = localStorage.getItem('custom_family_surnames_v1');
        const parsed = raw ? JSON.parse(raw) : [];
        return Array.isArray(parsed) ? parsed.filter(function (s) { return s && !String(s).includes('?'); }) : [];
    } catch (_) {
        return [];
    }
}

function saveCustomSurname(name) {
    const clean = String(name || '').trim();
    if (!clean || clean.includes('?')) return;
    const list = getCustomSurnames();
    if (!list.includes(clean)) {
        list.push(clean);
        localStorage.setItem('custom_family_surnames_v1', JSON.stringify(list));
    }
}

async function openTreesSummaryModal() {
    const modal = document.getElementById('treesSummaryModal');
    const statsEl = document.getElementById('treesSummaryStats');
    const countContainer = document.getElementById('treesCountContainer');
    const surnamesEl = document.getElementById('surnamesListContainer');

    if (modal) modal.style.display = 'flex';
    if (statsEl) statsEl.textContent = 'טוען נתוני סיכום...';
    if (countContainer) countContainer.innerHTML = '';

    let treesList = [];
    let serverSurnames = [];
    let totalIndividuals = 0;

    try {
        const res = await fetch('/api/trees/summary', { cache: 'no-store' });
        if (res.ok) {
            const summaryData = await res.json();
            treesList = Array.isArray(summaryData.trees) ? summaryData.trees : [];
            serverSurnames = Array.isArray(summaryData.surnames) ? summaryData.surnames : [];
            totalIndividuals = Number(summaryData.total_individuals ?? 0);
        } else {
            const treesRes = await fetch('/api/trees', { cache: 'no-store' });
            if (treesRes.ok) {
                const tData = await treesRes.json();
                treesList = Array.isArray(tData) ? tData : [];
            }
        }
    } catch (err) {
        console.warn('[openTreesSummaryModal]', err);
    }

    if (!treesList.length) {
        const selectEl = document.getElementById('treeSelect');
        treesList = selectEl
            ? Array.from(selectEl.options).filter(function (o) { return o.value; }).map(function (o) {
                return {
                    tree_id: o.value,
                    title: o.textContent,
                    people_count: 0
                };
            })
            : [];
    }

    const computedTotalPeople = treesList.reduce(function (acc, t) {
        const c = Number(t.people_count ?? t.records_count ?? t.total_people ?? t.count ?? 0);
        return acc + (Number.isFinite(c) ? c : 0);
    }, 0);

    const finalTotalPeople = totalIndividuals > 0 ? totalIndividuals : computedTotalPeople;

    if (statsEl) {
        statsEl.textContent = 'סה"כ אילנות: ' + treesList.length + ' | סה"כ רשומות: ' + finalTotalPeople;
    }

    if (countContainer) {
        if (treesList.length === 0) {
            countContainer.innerHTML = '<p>אין אילנות להצגה.</p>';
        } else {
            countContainer.innerHTML =
                '<table class="summary-table"><thead><tr><th>שם האילן</th><th>כמות רשומות</th><th>פתיחה</th></tr></thead><tbody>' +
                treesList.map(function (t) {
                    const tid = String(t.tree_id ?? t.id ?? '');
                    const title = t.title || ('אילן #' + tid);
                    const count = Number(t.people_count ?? t.records_count ?? t.total_people ?? t.count ?? 0);
                    const safeCount = Number.isFinite(count) ? count : 0;
                    const escapedTid = escapeSearchHtml(tid).replace(/'/g, "\\'");
                    return '<tr>' +
                        '<td>' + escapeSearchHtml(title) + '</td>' +
                        '<td><strong>' + safeCount + '</strong></td>' +
                        '<td><button type="button" class="tree-access-link" onclick="document.getElementById(\'treesSummaryModal\').style.display=\'none\'; document.getElementById(\'treeSelect\').value=\'' + escapedTid + '\'; document.getElementById(\'treeSelect\').dispatchEvent(new Event(\'change\'));">פתח אילן</button></td>' +
                        '</tr>';
                }).join('') +
                '</tbody></table>';
        }
    }

    if (surnamesEl) {
        const surnamesMap = new Map();

        serverSurnames.forEach(function (item) {
            const name = String(item && item.surname ? item.surname : '').trim();
            if (name && !name.includes('?')) {
                const cnt = Number(item.count || 0);
                surnamesMap.set(name, (surnamesMap.get(name) || 0) + (Number.isFinite(cnt) ? cnt : 0));
            }
        });

        Object.values(getSafePeopleMap()).forEach(function (p) {
            const ln = (p && p.last_name ? String(p.last_name) : '').trim();
            if (ln && !ln.includes('?') && !surnamesMap.has(ln)) {
                surnamesMap.set(ln, 1);
            }
        });

        getCustomSurnames().forEach(function (s) {
            if (!surnamesMap.has(s)) {
                surnamesMap.set(s, 0);
            }
        });

        const sortedSurnames = Array.from(surnamesMap.entries())
            .sort(function (a, b) { return b[1] - a[1] || a[0].localeCompare(b[0], 'he'); });

        surnamesEl.innerHTML = sortedSurnames.length > 0
            ? sortedSurnames.map(function (entry) {
                const name = entry[0];
                const cnt = entry[1];
                const countSuffix = cnt > 0 ? (' (' + cnt + ')') : '';
                return '<span class="surname-chip">' + escapeSearchHtml(name) + countSuffix + '</span>';
            }).join('')
            : '<span>אין שמות משפחה להצגה.</span>';
    }
}

function initCanvasPanAndBadge() {
    const canvas = document.querySelector('.tree-canvas');
    if (canvas && canvas.dataset.panBound !== 'true') {
        canvas.dataset.panBound = 'true';
        let isPanning = false;
        let startX = 0;
        let startY = 0;
        let scrollLeft = 0;
        let scrollTop = 0;

        canvas.addEventListener('mousedown', function (e) {
            if (e.button !== 0) return;
            if (e.target.closest('.node-card')) return;
            isPanning = true;
            canvas.classList.add('pan-active');
            startX = e.pageX - canvas.offsetLeft;
            startY = e.pageY - canvas.offsetTop;
            scrollLeft = canvas.scrollLeft;
            scrollTop = canvas.scrollTop;
        });

        window.addEventListener('mouseup', function () {
            if (!isPanning) return;
            isPanning = false;
            canvas.classList.remove('pan-active');
        });

        canvas.addEventListener('mousemove', function (e) {
            if (!isPanning) return;
            e.preventDefault();
            const x = e.pageX - canvas.offsetLeft;
            const y = e.pageY - canvas.offsetTop;
            canvas.scrollLeft = scrollLeft - (x - startX);
            canvas.scrollTop = scrollTop - (y - startY);
        });

        canvas.addEventListener('scroll', window.updateFloatingGenerationBadge, { passive: true });
    }

    document.addEventListener('click', function (e) {
        const menu = document.getElementById('contextMenu');
        if (menu && menu.style.display !== 'none' && !menu.contains(e.target) && !e.target.closest('.node-card')) {
            menu.style.display = 'none';
        }
    });

    const summaryBtn = document.getElementById('btnOpenSummaryModal');
    if (summaryBtn && summaryBtn.dataset.bound !== 'true') {
        summaryBtn.dataset.bound = 'true';
        summaryBtn.addEventListener('click', openTreesSummaryModal);
    }

    const addSurnameBtn = document.getElementById('btnAddCustomSurname');
    const surnameInput = document.getElementById('customSurnameInput');
    if (addSurnameBtn && addSurnameBtn.dataset.bound !== 'true') {
        addSurnameBtn.dataset.bound = 'true';
        addSurnameBtn.addEventListener('click', function () {
            if (!surnameInput) return;
            const val = surnameInput.value.trim();
            if (!val || val.includes('?')) {
                alert('נא להזין שם משפחה תקין ללא סימן שאלה (?)');
                return;
            }
            saveCustomSurname(val);
            surnameInput.value = '';
            openTreesSummaryModal();
        });
    }

    initRecordSearchUI();
    window.updateFloatingGenerationBadge();
}

document.addEventListener('DOMContentLoaded', initCanvasPanAndBadge);
