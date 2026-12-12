function getUnionPairKey(a, b) {
    return [String(a ?? '').trim(), String(b ?? '').trim()].sort().join('__');
}

function escapeSvgAttr(val) {
    return String(val ?? '')
        .replace(/&/g, '&amp;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;');
}

function getCardClasses(person) {
    const classes = ['node-card'];
    if (person.gender === 'male') {
        classes.push('male');
    } else if (person.gender === 'female') {
        classes.push('female');
    } else {
        classes.push('unknown-gender');
    }

    if (person.is_living === false) {
        if (person.death_type === 'holocaust') {
            classes.push('holocaust');
        } else if (person.death_type === 'idf') {
            classes.push('idf');
        } else if (person.death_type === 'ww2_missing') {
            classes.push('ww2-missing');
        } else {
            classes.push('deceased');
        }
    }

    return classes.join(' ');
}

function buildPersonCardHtml(person, x, y, cardW, cardH) {
    const pid = String(person.person_id ?? person.id ?? '').trim();
    const safePidAttr = escapeSvgAttr(pid);
    const safePidJs = pid.replace(/\\/g, '\\\\').replace(/'/g, "\\'");
    const displayName = typeof formatFullName === 'function'
        ? formatFullName(person)
        : ([person.first_name, person.last_name].filter(Boolean).join(' ').trim() || ('רשומה #' + pid));

    let suffix = '';
    if (person.is_living === false) {
        if (person.death_type === 'holocaust') suffix = ' (הי״ד)';
        else if (person.death_type === 'idf') suffix = ' (חלל צה״ל ז״ל)';
        else if (person.death_type === 'ww2_missing') suffix = '';
        else suffix = ' (ז״ל)';
    }

    const classAttr = getCardClasses(person);
    const styleAttr = 'left:' + Math.round(x) + 'px; top:' + Math.round(y) + 'px; width:' + cardW + 'px; min-height:' + cardH + 'px;';

    return '<div class="' + classAttr + '" ' +
        'data-person-id="' + safePidAttr + '" ' +
        'style="' + styleAttr + '" ' +
        'onmouseenter="if (typeof highlightConnections === \'function\') highlightConnections(\'' + safePidJs + '\');" ' +
        'onmouseleave="if (typeof clearHighlights === \'function\') clearHighlights();" ' +
        'onclick="if (typeof showPersonDetails === \'function\') showPersonDetails(\'' + safePidJs + '\');" ' +
        'oncontextmenu="if (typeof openContextMenu === \'function\') openContextMenu(event, \'' + safePidJs + '\');">' +
        '<div class="node-name">' + escapeSvgAttr(displayName + suffix) + '</div>' +
        '</div>';
}

function renderTreeSvg(maxW, totalH, pos, cardW, cardH, unionsList, parentsByChild) {
    let svgLines = '';
    if (!pos || typeof pos !== 'object') {
        return '';
    }

    const unionLineMids = new Map();
    const drawnUnions = new Set();

    // 1. קווי זוגיות (נישואין = קו מלא, גירושין = קו מקווקו אדום)
    (unionsList || []).forEach(function (u) {
        if (!u) return;
        const id1 = String(u.partner_1_id ?? '').trim();
        const id2 = String(u.partner_2_id ?? '').trim();
        const p1 = pos[id1];
        const p2 = pos[id2];
        if (!p1 || !p2) return;

        const status = u.union_status || 'married';
        const pairKey = getUnionPairKey(id1, id2) + '__' + status;
        if (drawnUnions.has(pairKey)) return;
        drawnUnions.add(pairKey);

        const isDivorced = status === 'divorced';
        const dashAttr = isDivorced ? ' stroke-dasharray="6,5"' : '';
        const strokeColor = isDivorced ? '#dc2626' : '#334155';
        const nodesAttr = escapeSvgAttr(id1 + ',' + id2);

        const leftCard = p1.x < p2.x ? p1 : p2;
        const rightCard = p1.x < p2.x ? p2 : p1;
        const yMid = leftCard.y + cardH / 2;
        const xStart = leftCard.x + cardW;
        const xEnd = rightCard.x;

        if (xEnd >= xStart) {
            svgLines += '<line class="tree-edge" data-nodes="' + nodesAttr + '" x1="' + xStart + '" y1="' + yMid + '" x2="' + xEnd + '" y2="' + yMid + '" stroke="' + strokeColor + '" stroke-width="2.4" opacity="0.95"' + dashAttr + ' />';
            unionLineMids.set(getUnionPairKey(id1, id2), {
                x: (xStart + xEnd) / 2,
                y: yMid
            });
        } else {
            const arcY = Math.min(leftCard.y, rightCard.y) - 14;
            const c1x = leftCard.x + cardW / 2;
            const c2x = rightCard.x + cardW / 2;
            svgLines += '<path class="tree-edge" data-nodes="' + nodesAttr + '" fill="none" stroke="' + strokeColor + '" stroke-width="2.4" opacity="0.95"' + dashAttr + ' d="M ' + c1x + ' ' + leftCard.y + ' L ' + c1x + ' ' + arcY + ' L ' + c2x + ' ' + arcY + ' L ' + c2x + ' ' + rightCard.y + '" />';
            unionLineMids.set(getUnionPairKey(id1, id2), {
                x: (c1x + c2x) / 2,
                y: arcY
            });
        }
    });

    // 2. קיבוץ ילדים לפי קבוצת ההורים המדויקת שלהם
    const familyGroups = new Map();
    Object.keys(parentsByChild || {}).forEach(function (childId) {
        const cid = String(childId ?? '').trim();
        if (!pos[cid]) return;

        const pIds = Array.from(
            new Set(
                (parentsByChild[childId] || [])
                    .map(function (pid) { return String(pid ?? '').trim(); })
                    .filter(function (pid) { return Boolean(pos[pid]); })
            )
        ).sort();

        if (pIds.length === 0) return;

        const famKey = pIds.join('+');
        if (!familyGroups.has(famKey)) {
            familyGroups.set(famKey, { parentIds: pIds, childIds: [] });
        }
        if (!familyGroups.get(famKey).childIds.includes(cid)) {
            familyGroups.get(famKey).childIds.push(cid);
        }
    });

    const groupsList = Array.from(familyGroups.values()).sort(function (a, b) {
        const ax = Math.min.apply(null, a.parentIds.map(function (id) { return pos[id].x; }));
        const bx = Math.min.apply(null, b.parentIds.map(function (id) { return pos[id].x; }));
        return ax - bx;
    });

    // חלוקת הקבוצות לפי מרווח דורות משוער כדי לתת גובה נפרד לכל קבוצה במרווח
    const groupsByBand = new Map();
    groupsList.forEach(function (group) {
        const validChildren = group.childIds
            .map(function (cid) {
                return {
                    id: cid,
                    centerX: pos[cid].x + cardW / 2,
                    topY: pos[cid].y
                };
            })
            .sort(function (a, b) { return a.centerX - b.centerX; });

        if (validChildren.length === 0) return;

        const maxParentBottom = Math.max.apply(
            null,
            group.parentIds.map(function (id) { return pos[id].y + cardH; })
        );
        const minChildTopY = Math.min.apply(null, validChildren.map(function (c) { return c.topY; }));
        const bandKey = Math.round(maxParentBottom / 160) + '_' + Math.round(minChildTopY / 160);

        if (!groupsByBand.has(bandKey)) {
            groupsByBand.set(bandKey, []);
        }
        groupsByBand.get(bandKey).push({
            group: group,
            validChildren: validChildren,
            maxParentBottom: maxParentBottom,
            minChildTopY: minChildTopY
        });
    });

    groupsByBand.forEach(function (bandItems) {
        const countInBand = bandItems.length;
        bandItems.forEach(function (item, idxInBand) {
            const group = item.group;
            const validChildren = item.validChildren;
            const maxParentBottom = item.maxParentBottom;
            const minChildTopY = item.minChildTopY;

            let originX;
            let originY;
            if (group.parentIds.length >= 2) {
                const pairMid = unionLineMids.get(getUnionPairKey(group.parentIds[0], group.parentIds[1]));
                if (pairMid) {
                    originX = pairMid.x;
                    originY = pairMid.y;
                } else {
                    const xs = group.parentIds.map(function (id) { return pos[id].x + cardW / 2; });
                    originX = (Math.min.apply(null, xs) + Math.max.apply(null, xs)) / 2;
                    originY = maxParentBottom;
                }
            } else {
                const pid = group.parentIds[0];
                originX = pos[pid].x + cardW / 2;
                originY = pos[pid].y + cardH;
            }

            const gapTop = maxParentBottom + 14;
            const gapBottom = minChildTopY - 14;
            const usableSpan = Math.max(16, gapBottom - gapTop);
            const ratio = countInBand > 1 ? (idxInBand / (countInBand - 1)) : 0.5;
            const busY = Math.round(gapTop + ratio * usableSpan);

            const childXs = validChildren.map(function (c) { return c.centerX; });
            const siblingMinX = Math.min.apply(null, childXs);
            const siblingMaxX = Math.max.apply(null, childXs);
            const allGroupIds = group.parentIds.concat(validChildren.map(function (c) { return c.id; }));
            const linkedNodes = escapeSvgAttr(allGroupIds.join(','));

            // קו אנכי יחיד מההורה/זוג אל פס החיבור של המשפחה הזו
            svgLines += '<line class="tree-edge" data-nodes="' + linkedNodes + '" x1="' + originX + '" y1="' + originY + '" x2="' + originX + '" y2="' + busY + '" stroke="#475569" stroke-width="2.2" opacity="0.92" />';

            // חיבור אופקי של הקבוצה הזו (מה-originX ועד טווח הילדים של הקבוצה הזו בלבד)
            const minSpanX = Math.min(originX, siblingMinX);
            const maxSpanX = Math.max(originX, siblingMaxX);
            if (maxSpanX > minSpanX) {
                svgLines += '<line class="tree-edge" data-nodes="' + linkedNodes + '" x1="' + minSpanX + '" y1="' + busY + '" x2="' + maxSpanX + '" y2="' + busY + '" stroke="#2563eb" stroke-width="2.4" opacity="0.95" />';
            }

            // קו אנכי לכל ילד מקבוצת ההורים הזו בלבד
            validChildren.forEach(function (child) {
                const childNodes = escapeSvgAttr(group.parentIds.concat([child.id]).join(','));
                svgLines += '<line class="tree-edge" data-nodes="' + childNodes + '" x1="' + child.centerX + '" y1="' + busY + '" x2="' + child.centerX + '" y2="' + child.topY + '" stroke="#2563eb" stroke-width="2.2" opacity="0.95" />';
                if (validChildren.length >= 2) {
                    svgLines += '<circle cx="' + child.centerX + '" cy="' + busY + '" r="3" fill="#2563eb" opacity="0.95" />';
                }
            });
        });
    });

    return '<svg xmlns="http://www.w3.org/2000/svg" class="tree-svg" width="' + maxW + '" height="' + totalH + '" viewBox="0 0 ' + maxW + ' ' + totalH + '" style="position:absolute; top:0; left:0; z-index:1; pointer-events:none; overflow:visible;">' + svgLines + '</svg>';
}

function drawExactTree(peopleMap, relationships, unionsList) {
    let workingMap = peopleMap && typeof peopleMap === 'object' ? peopleMap : {};
    let workingRels = Array.isArray(relationships) ? relationships : [];
    let workingUnions = Array.isArray(unionsList) ? unionsList : [];

    const focusedId = typeof getFocusedPersonId === 'function' ? getFocusedPersonId() : null;
    if (focusedId && workingMap[String(focusedId)] && typeof getBranchSubset === 'function') {
        workingMap = getBranchSubset(focusedId, workingMap, workingRels, workingUnions);
        const allowedIds = new Set(Object.keys(workingMap).map(String));
        workingRels = workingRels.filter(function (r) {
            return allowedIds.has(String(r.parent_id)) && allowedIds.has(String(r.child_id));
        });
        workingUnions = workingUnions.filter(function (u) {
            return allowedIds.has(String(u.partner_1_id)) && allowedIds.has(String(u.partner_2_id));
        });
    }

    const people = Object.values(workingMap).filter(function (p) {
        return p && String(p.person_id ?? p.id ?? '').trim() !== '';
    });

    if (people.length === 0) {
        return '<div style="padding:24px; color:#64748b; text-align:center;">אין רשומות להצגה באילן זה.</div>';
    }

    const computedGen = typeof computeExactGenerations === 'function'
        ? computeExactGenerations(people, workingRels, workingUnions)
        : {};

    if (typeof lastComputedGen !== 'undefined' && lastComputedGen && typeof lastComputedGen === 'object') {
        Object.keys(lastComputedGen).forEach(function (k) {
            delete lastComputedGen[k];
        });
        Object.assign(lastComputedGen, computedGen);
    }

    const parentsByChild = {};
    const childrenByParent = {};

    people.forEach(function (p) {
        const id = String(p.person_id ?? p.id).trim();
        parentsByChild[id] = [];
        childrenByParent[id] = [];
    });

    workingRels.forEach(function (r) {
        if (!r) return;
        const pId = String(r.parent_id ?? '').trim();
        const cId = String(r.child_id ?? '').trim();
        if (!parentsByChild[cId] || !childrenByParent[pId]) return;
        if (!parentsByChild[cId].includes(pId)) {
            parentsByChild[cId].push(pId);
        }
        if (!childrenByParent[pId].includes(cId)) {
            childrenByParent[pId].push(cId);
        }
    });

    const spouseMap = {};
    workingUnions.forEach(function (u) {
        if (!u) return;
        const u1 = String(u.partner_1_id ?? '').trim();
        const u2 = String(u.partner_2_id ?? '').trim();
        if (!parentsByChild[u1] || !parentsByChild[u2]) return;
        if (!spouseMap[u1]) spouseMap[u1] = [];
        if (!spouseMap[u2]) spouseMap[u2] = [];
        if (!spouseMap[u1].includes(u2)) spouseMap[u1].push(u2);
        if (!spouseMap[u2].includes(u1)) spouseMap[u2].push(u1);
    });

    const genLevels = new Map();
    people.forEach(function (p) {
        const id = String(p.person_id ?? p.id).trim();
        const rawG = Number(computedGen[id]);
        const g = Number.isFinite(rawG) ? Math.max(1, Math.floor(rawG)) : 1;
        if (!genLevels.has(g)) genLevels.set(g, []);
        genLevels.get(g).push(id);
    });

    const minGen = 1;
    const extraRows = typeof extraEmptyRows === 'number' && extraEmptyRows > 0 ? extraEmptyRows : 0;
    const maxGen = Math.max(minGen, ...Array.from(genLevels.keys())) + extraRows;

    const cardW = 165;
    const cardH = 62;
    const colGap = 44;
    const familyExtraGap = 34;
    const rowHeight = 168;
    const topOffset = 24;
    const leftOffset = 28;
    const stepX = cardW + colGap;

    const pos = {};
    const orderedIds = [];

    for (let g = minGen; g <= maxGen; g++) {
        const rowIndex = g - minGen;
        const rowY = topOffset + rowIndex * rowHeight;
        const idsInGen = (genLevels.get(g) || []).slice().sort(function (a, b) {
            const pA = (parentsByChild[a] || []).filter(function (pid) { return pos[pid] && pos[pid].gen < g; });
            const pB = (parentsByChild[b] || []).filter(function (pid) { return pos[pid] && pos[pid].gen < g; });
            const anchorA = pA.length
                ? pA.reduce(function (s, pid) { return s + pos[pid].x; }, 0) / pA.length
                : Infinity;
            const anchorB = pB.length
                ? pB.reduce(function (s, pid) { return s + pos[pid].x; }, 0) / pB.length
                : Infinity;
            if (anchorA !== anchorB) return anchorA - anchorB;
            return String(a).localeCompare(String(b), undefined, { numeric: true });
        });

        const rowSequence = [];
        const placedInGen = new Set();

        function insertPersonAt(id, insertIndex) {
            if (placedInGen.has(id) || !idsInGen.includes(id)) return;
            placedInGen.add(id);
            const idx = Math.max(0, Math.min(rowSequence.length, insertIndex));
            rowSequence.splice(idx, 0, id);

            let offset = 1;
            const partners = (spouseMap[id] || []).filter(function (sid) {
                return !placedInGen.has(sid) && idsInGen.includes(sid);
            });
            partners.forEach(function (sid) {
                placedInGen.add(sid);
                rowSequence.splice(idx + offset, 0, sid);
                offset += 1;
            });
        }

        idsInGen.forEach(function (id) {
            if (placedInGen.has(id)) return;
            const pIds = (parentsByChild[id] || []).filter(function (pid) { return pos[pid] && pos[pid].gen < g; });
            let desiredIdx = rowSequence.length;
            if (pIds.length > 0) {
                const avgParentX = pIds.reduce(function (s, pid) { return s + pos[pid].x; }, 0) / pIds.length;
                const approxSlot = Math.max(0, Math.round((avgParentX - leftOffset) / stepX));
                desiredIdx = Math.min(rowSequence.length, approxSlot);
            }
            insertPersonAt(id, desiredIdx);
        });

        let currentX = leftOffset;
        rowSequence.forEach(function (id, slotIdx) {
            if (slotIdx > 0) {
                const prevId = rowSequence[slotIdx - 1];
                const areSpouses = (spouseMap[prevId] || []).includes(id);
                const prevParents = (parentsByChild[prevId] || []).sort().join(',');
                const currParents = (parentsByChild[id] || []).sort().join(',');
                const sameFamilyUnit = areSpouses || (prevParents && prevParents === currParents);
                currentX += sameFamilyUnit ? stepX : (stepX + familyExtraGap);
            }
            pos[id] = {
                x: currentX,
                y: rowY,
                gen: g
            };
            orderedIds.push(id);
        });
    }

    const totalRowsCount = maxGen - minGen + 1;
    let maxRight = leftOffset + cardW + 120;
    Object.values(pos).forEach(function (pt) {
        const rightEdge = pt.x + cardW + 80;
        if (rightEdge > maxRight) maxRight = rightEdge;
    });

    const maxW = Math.max(960, Math.round(maxRight));
    const totalH = Math.max(480, Math.round(topOffset + totalRowsCount * rowHeight + 40));

    let bandsHtml = '';
    for (let g = minGen; g <= maxGen; g++) {
        const rowIndex = g - minGen;
        const bandTop = rowIndex * rowHeight;
        bandsHtml += '<div class="gen-band" style="top:' + bandTop + 'px; left:0; width:' + maxW + 'px; height:' + rowHeight + 'px;">' +
            '<span class="gen-label">דור ' + g + '</span>' +
            '</div>';
    }

    let cardsHtml = '';
    orderedIds.forEach(function (id) {
        const person = workingMap[id];
        const pt = pos[id];
        if (!person || !pt) return;
        cardsHtml += buildPersonCardHtml(person, pt.x, pt.y, cardW, cardH);
    });

    const svgHtml = renderTreeSvg(maxW, totalH, pos, cardW, cardH, workingUnions, parentsByChild);

    if (typeof initCanvasPanning === 'function') {
        setTimeout(initCanvasPanning, 0);
    }

    return '<div class="svg-board" style="position:relative; width:' + maxW + 'px; height:' + totalH + 'px;">' +
        bandsHtml +
        svgHtml +
        cardsHtml +
        '</div>';
}
