let focusedPersonId = null;

function getSafePeopleMap() {
    if (typeof currentPeopleMap !== 'undefined' && currentPeopleMap) {
        return currentPeopleMap;
    }
    if (typeof peopleMap !== 'undefined' && peopleMap) {
        return peopleMap;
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

function escapeSearchHtml(str) {
    return String(str || '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');
}

function normalizePerson(raw) {
    if (!raw) return null;
    const id = raw.person_id ?? raw.id;
    if (id === undefined || id === null) return null;
    return {
        ...raw,
        person_id: String(id),
        first_name: raw.first_name || '',
        last_name: raw.last_name || '',
        maiden_name: raw.maiden_name || '',
        gender: raw.gender || 'unknown',
        is_living: raw.is_living !== undefined ? Boolean(raw.is_living) : true,
        death_type: raw.death_type || 'regular',
        manual_gen: raw.manual_gen !== undefined && raw.manual_gen !== null ? Number(raw.manual_gen) : null
    };
}

function formatFullName(p) {
    if (!p) return '';
    const first = (p.first_name || '').trim();
    const last = (p.last_name || '').trim();
    const maiden = (p.maiden_name || '').trim();
    const base = [first, last].filter(Boolean).join(' ');
    if (maiden && maiden !== last) {
        return `${base} (${maiden})`.trim();
    }
    return base || `#${p.person_id}`;
}

function formatLifeDates(p) {
    if (!p) return '';
    const birth = (p.birth_date_approx || '').trim();
    if (p.is_living !== false) {
        return birth ? `נ. ${birth}` : '';
    }
    const death = (p.death_date_approx || '').trim();
    if (birth && death) return `${birth} - ${death}`;
    if (birth) return `נ. ${birth}`;
    if (death) return `נפ. ${death}`;
    return 'נפטר/ה';
}

function buildPersonCardHTML(p, x, y) {
    const isFocused = focusedPersonId && String(focusedPersonId) === String(p.person_id);
    const genderClass = p.gender === 'male' ? 'gender-male' : (p.gender === 'female' ? 'gender-female' : 'gender-unknown');
    const deceasedClass = p.is_living === false ? 'is-deceased' : '';
    const memorialClass = p.is_living === false && p.death_type === 'memorial' ? 'is-memorial' : '';
    const focusClass = isFocused ? 'is-focused' : '';

    const fullName = escapeSearchHtml(formatFullName(p));
    const datesText = escapeSearchHtml(formatLifeDates(p));
    const genBadge = p.manual_gen !== null && p.manual_gen !== undefined && !Number.isNaN(p.manual_gen)
        ? `<span class="gen-tag" title="דור ידני">ד${p.manual_gen + 1}</span>`
        : '';

    return `
        <div class="node-card ${genderClass} ${deceasedClass} ${memorialClass} ${focusClass}"
             data-person-id="${escapeSearchHtml(p.person_id)}"
             style="left:${Math.round(x)}px; top:${Math.round(y)}px;"
             onclick="if(typeof handleCardClick === 'function'){ handleCardClick(event, '${escapeSearchHtml(p.person_id)}'); } else { showPersonDetails('${escapeSearchHtml(p.person_id)}'); }"
             oncontextmenu="openContextMenu(event, '${escapeSearchHtml(p.person_id)}'); return false;">
            <div class="node-header">
                <span class="node-name">${fullName}</span>
                ${genBadge}
            </div>
            ${datesText ? `<div class="node-dates">${datesText}</div>` : ''}
        </div>
    `;
}

function renderTreeSvg(maxW, totalH, pos, cardW, cardH, safeUnions, parentsByChild) {
    const lines = [];

    (safeUnions || []).forEach(function (u) {
        const p1 = pos[String(u.partner_1_id)];
        const p2 = pos[String(u.partner_2_id)];
        if (!p1 || !p2) return;

        const leftPos = p1.x <= p2.x ? p1 : p2;
        const rightPos = p1.x <= p2.x ? p2 : p1;

        const x1 = leftPos.x + cardW;
        const x2 = rightPos.x;
        const y = leftPos.y + cardH / 2;

        const isDivorced = u.union_status === 'divorced';
        const strokeColor = isDivorced ? '#dc2626' : '#334155';
        const dashAttr = isDivorced ? ' stroke-dasharray="6,4"' : '';

        lines.push(
            `<line class="tree-edge union-edge" x1="${Math.round(x1)}" y1="${Math.round(y)}" x2="${Math.round(x2)}" y2="${Math.round(y)}" stroke="${strokeColor}" stroke-width="2.2" opacity="0.92"${dashAttr} />`
        );
    });

    Object.entries(parentsByChild || {}).forEach(function ([childId, parentIds]) {
        const childPos = pos[String(childId)];
        if (!childPos || !Array.isArray(parentIds) || parentIds.length === 0) return;

        const validParentPos = parentIds
            .map(function (pid) { return pos[String(pid)]; })
            .filter(Boolean);

        if (validParentPos.length === 0) return;

        const parentCenterX = validParentPos.reduce(function (sum, pp) {
            return sum + pp.x + cardW / 2;
        }, 0) / validParentPos.length;

        const parentBottomY = Math.max.apply(null, validParentPos.map(function (pp) {
            return pp.y + cardH;
        }));

        const childTopY = childPos.y;
        const childCenterX = childPos.x + cardW / 2;
        const midY = parentBottomY + (childTopY - parentBottomY) / 2;

        const d = `M ${Math.round(parentCenterX)} ${Math.round(parentBottomY)} L ${Math.round(parentCenterX)} ${Math.round(midY)} L ${Math.round(childCenterX)} ${Math.round(midY)} L ${Math.round(childCenterX)} ${Math.round(childTopY)}`;

        lines.push(
            `<path class="tree-edge parent-child-edge" d="${d}" fill="none" stroke="#475569" stroke-width="2" opacity="0.9" />`
        );
    });

    return `<svg class="tree-svg" width="${Math.round(maxW)}" height="${Math.round(totalH)}" viewBox="0 0 ${Math.round(maxW)} ${Math.round(totalH)}" style="position:absolute; top:0; left:0; z-index:8; pointer-events:none;">${lines.join('')}</svg>`;
}

function drawExactTree(peopleInput, relationshipsInput, unionsInput, extraEmptyRows) {
    const emptyRows = Number.isFinite(Number(extraEmptyRows)) ? Math.max(0, Number(extraEmptyRows)) : 0;

    const rawPeopleList = Array.isArray(peopleInput)
        ? peopleInput
        : Object.values(peopleInput || getSafePeopleMap());

    const normalizedPeople = rawPeopleList
        .map(normalizePerson)
        .filter(Boolean);

    const peopleMap = {};
    normalizedPeople.forEach(function (p) {
        peopleMap[p.person_id] = p;
    });

    const safeRels = Array.isArray(relationshipsInput) ? relationshipsInput : getSafeRelationships();
    const safeUnions = Array.isArray(unionsInput) ? unionsInput : getSafeUnions();

    const gen = {};
    normalizedPeople.forEach(function (p) {
        if (p.manual_gen !== null && p.manual_gen !== undefined && !Number.isNaN(p.manual_gen)) {
            gen[p.person_id] = Math.max(0, Number(p.manual_gen));
        } else {
            gen[p.person_id] = 0;
        }
    });

    let changed = true;
    let guard = 0;
    while (changed && guard < 100) {
        changed = false;
        guard++;

        safeRels.forEach(function (r) {
            const pId = String(r.parent_id);
            const cId = String(r.child_id);
            if (!peopleMap[pId] || !peopleMap[cId]) return;

            const pGen = gen[pId] ?? 0;
            const cGen = gen[cId] ?? 0;
            const cManual = peopleMap[cId].manual_gen !== null && peopleMap[cId].manual_gen !== undefined;

            if (!cManual && cGen <= pGen) {
                gen[cId] = pGen + 1;
                changed = true;
            }
        });

        safeUnions.forEach(function (u) {
            const u1 = String(u.partner_1_id);
            const u2 = String(u.partner_2_id);
            if (!peopleMap[u1] || !peopleMap[u2]) return;

            const g1 = gen[u1] ?? 0;
            const g2 = gen[u2] ?? 0;
            const m1 = peopleMap[u1].manual_gen !== null && peopleMap[u1].manual_gen !== undefined;
            const m2 = peopleMap[u2].manual_gen !== null && peopleMap[u2].manual_gen !== undefined;

            if (g1 !== g2) {
                if (!m2 && g1 > g2) {
                    gen[u2] = g1;
                    changed = true;
                } else if (!m1 && g2 > g1) {
                    gen[u1] = g2;
                    changed = true;
                }
            }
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
    const maxGenIndex = (genValues.length > 0 ? Math.max.apply(null, genValues.concat([0])) : 0) + emptyRows;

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

function openContextMenu(event, personId) {
    if (event) {
        event.preventDefault();
        event.stopPropagation();
    }

    const menu = document.getElementById('contextMenu');
    if (!menu) return;

    window.contextTargetPersonId = personId;
    if (typeof contextTargetPersonId !== 'undefined') {
        try {
            contextTargetPersonId = personId;
        } catch (_) {}
    }

    menu.style.position = 'fixed';
    menu.style.zIndex = '9999';
    menu.style.maxHeight = 'calc(100vh - 24px)';
    menu.style.overflowY = 'auto';
    menu.style.display = 'block';
    menu.style.visibility = 'hidden';
    menu.style.left = '0px';
    menu.style.top = '0px';

    const rect = menu.getBoundingClientRect();
    const pad = 12;
    const clientX = event && typeof event.clientX === 'number' ? event.clientX : window.innerWidth / 2;
    const clientY = event && typeof event.clientY === 'number' ? event.clientY : window.innerHeight / 2;

    let left = clientX;
    let top = clientY;

    if (left + rect.width > window.innerWidth - pad) {
        left = window.innerWidth - rect.width - pad;
    }
    if (left < pad) {
        left = pad;
    }

    if (top + rect.height > window.innerHeight - pad) {
        top = window.innerHeight - rect.height - pad;
    }
    if (top < pad) {
        top = pad;
    }

    menu.style.left = Math.round(left) + 'px';
    menu.style.top = Math.round(top) + 'px';
    menu.style.visibility = 'visible';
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

function initRecordSearchUI() {
    const input = document.getElementById('recordSearchInput');
    const resultsBox = document.getElementById('recordSearchResults');
    if (!input || !resultsBox || input.dataset.searchBound === 'true') return;
    input.dataset.searchBound = 'true';

    let timer = null;

    input.addEventListener('input', function () {
        const q = input.value.trim();
        clearTimeout(timer);
        if (!q) {
            resultsBox.innerHTML = '';
            resultsBox.style.display = 'none';
            return;
        }
        timer = setTimeout(async function () {
            try {
                const res = await fetch('/api/people/search?q=' + encodeURIComponent(q) + '&limit=20');
                if (!res.ok) return;
                const data = await res.json();
                const list = Array.isArray(data.results) ? data.results : [];
                if (list.length === 0) {
                    resultsBox.innerHTML = '<div class="search-empty">לא נמצאו רשומות</div>';
                    resultsBox.style.display = 'block';
                    return;
                }
                resultsBox.innerHTML = list.map(function (item) {
                    const name = escapeSearchHtml([item.first_name, item.last_name].filter(Boolean).join(' ') || ('#' + item.person_id));
                    const treeTitle = escapeSearchHtml(item.tree_title || item.tree_id || '');
                    const tid = escapeSearchHtml(String(item.tree_id || ''));
                    const pid = escapeSearchHtml(String(item.person_id || ''));
                    return '<div class="search-item" data-tree-id="' + tid + '" data-person-id="' + pid + '">' +
                        '<strong>' + name + '</strong>' +
                        (treeTitle ? ' <span class="search-tree">' + treeTitle + '</span>' : '') +
                        '</div>';
                }).join('');
                resultsBox.style.display = 'block';
            } catch (_) {}
        }, 200);
    });

    resultsBox.addEventListener('click', function (e) {
        const item = e.target.closest('.search-item');
        if (!item) return;
        const tid = item.dataset.treeId;
        const pid = item.dataset.personId;
        resultsBox.style.display = 'none';
        const selectEl = document.getElementById('treeSelect');
        if (tid && selectEl && selectEl.value !== tid) {
            selectEl.value = tid;
            selectEl.dispatchEvent(new Event('change'));
        }
        if (pid) {
            focusedPersonId = pid;
            if (typeof loadTreeData === 'function') {
                loadTreeData();
            }
        }
    });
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
