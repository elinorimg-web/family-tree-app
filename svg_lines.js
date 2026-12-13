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

    const unionsWithChildren = new Set();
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
        if (pIds.length >= 2) {
            unionsWithChildren.add(getUnionPairKey(pIds[0], pIds[1]));
        }
    });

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
        const pairKey = getUnionPairKey(id1, id2);
        const drawKey = pairKey + '__' + status;
        if (drawnUnions.has(drawKey)) return;
        drawnUnions.add(drawKey);

        const isDivorced = status === 'divorced';
        const dashAttr = isDivorced ? ' stroke-dasharray="6,5"' : '';
        const strokeColor = isDivorced ? '#dc2626' : '#334155';
        const nodesAttr = escapeSvgAttr(id1 + ',' + id2);
        const hasKids = unionsWithChildren.has(pairKey);

        const leftCard = p1.x < p2.x ? p1 : p2;
        const rightCard = p1.x < p2.x ? p2 : p1;
        const yMid = leftCard.y + cardH / 2;
        const xStart = leftCard.x + cardW;
        const xEnd = rightCard.x;

        if (xEnd >= xStart) {
            const midX = (xStart + xEnd) / 2;
            svgLines += '<line class="tree-edge" data-nodes="' + nodesAttr + '" x1="' + xStart + '" y1="' + yMid + '" x2="' + xEnd + '" y2="' + yMid + '" stroke="' + strokeColor + '" stroke-width="2.2" opacity="0.95"' + dashAttr + ' />';
            if (hasKids) {
                svgLines += '<circle class="tree-edge" data-nodes="' + nodesAttr + '" cx="' + midX + '" cy="' + yMid + '" r="3.4" fill="#ffffff" stroke="' + strokeColor + '" stroke-width="1.9" />';
            }
            unionLineMids.set(pairKey, {
                x: midX,
                y: yMid
            });
        } else {
            const arcY = Math.min(leftCard.y, rightCard.y) - 14;
            const c1x = leftCard.x + cardW / 2;
            const c2x = rightCard.x + cardW / 2;
            const midX = (c1x + c2x) / 2;
            svgLines += '<path class="tree-edge" data-nodes="' + nodesAttr + '" fill="none" stroke="' + strokeColor + '" stroke-width="2.2" opacity="0.95"' + dashAttr + ' d="M ' + c1x + ' ' + leftCard.y + ' L ' + c1x + ' ' + arcY + ' L ' + c2x + ' ' + arcY + ' L ' + c2x + ' ' + rightCard.y + '" />';
            if (hasKids) {
                svgLines += '<circle class="tree-edge" data-nodes="' + nodesAttr + '" cx="' + midX + '" cy="' + arcY + '" r="3.4" fill="#ffffff" stroke="' + strokeColor + '" stroke-width="1.9" />';
            }
            unionLineMids.set(pairKey, {
                x: midX,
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

    const groupsByGap = new Map();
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
        const gapKey = Math.round(maxParentBottom / 190) + '_' + Math.round(minChildTopY / 190);

        if (!groupsByGap.has(gapKey)) {
            groupsByGap.set(gapKey, []);
        }
        groupsByGap.get(gapKey).push({
            group: group,
            validChildren: validChildren,
            maxParentBottom: maxParentBottom,
            minChildTopY: minChildTopY
        });
    });

    groupsByGap.forEach(function (gapItems) {
        const totalInGap = gapItems.length;
        gapItems.forEach(function (item, gIdx) {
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

            const gapTop = maxParentBottom + 16;
            const gapBottom = minChildTopY - 16;
            const gapSpan = Math.max(24, gapBottom - gapTop);
            const laneRatio = totalInGap > 1 ? (gIdx / (totalInGap - 1)) : 0.5;
            const busY = Math.round(gapTop + laneRatio * gapSpan);

            const childXs = validChildren.map(function (c) { return c.centerX; });
            const minSpanX = Math.min(originX, ...childXs);
            const maxSpanX = Math.max(originX, ...childXs);
            const allGroupIds = group.parentIds.concat(validChildren.map(function (c) { return c.id; }));
            const linkedNodes = escapeSvgAttr(allGroupIds.join(','));

            svgLines += '<line class="tree-edge" data-nodes="' + linkedNodes + '" x1="' + originX + '" y1="' + originY + '" x2="' + originX + '" y2="' + busY + '" stroke="#2563eb" stroke-width="2" opacity="0.9" />';

            if (maxSpanX > minSpanX) {
                svgLines += '<line class="tree-edge" data-nodes="' + linkedNodes + '" x1="' + minSpanX + '" y1="' + busY + '" x2="' + maxSpanX + '" y2="' + busY + '" stroke="#2563eb" stroke-width="2" opacity="0.9" />';
            }

            validChildren.forEach(function (child) {
                const childNodes = escapeSvgAttr(group.parentIds.concat([child.id]).join(','));
                svgLines += '<line class="tree-edge" data-nodes="' + childNodes + '" x1="' + child.centerX + '" y1="' + busY + '" x2="' + child.centerX + '" y2="' + child.topY + '" stroke="#2563eb" stroke-width="2" opacity="0.92" />';
                svgLines += '<circle class="tree-edge" data-nodes="' + childNodes + '" cx="' + child.centerX + '" cy="' + child.topY + '" r="2.4" fill="#1d4ed8" opacity="0.92" />';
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
    const adj = {};

    people.forEach(function (p) {
        const id = String(p.person_id ?? p.id).trim();
        parentsByChild[id] = [];
        childrenByParent[id] = [];
        adj[id] = new Set();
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
        adj[pId].add(cId);
        adj[cId].add(pId);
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
        adj[u1].add(u2);
        adj[u2].add(u1);
    });

    // זיהוי רכיבים קשירים נפרדים (אשכולות/משפחות שאינן מחוברות זו לזו)
    const componentById = {};
    let compCounter = 0;
    Object.keys(adj).forEach(function (startId) {
        if (componentById[startId] !== undefined) return;
        compCounter += 1;
        const compId = compCounter;
        const queue = [startId];
        componentById[startId] = compId;
        while (queue.length > 0) {
            const curr = queue.shift();
            adj[curr].forEach(function (nxt) {
                if (componentById[nxt] === undefined) {
                    componentById[nxt] = compId;
                    queue.push(nxt);
                }
            });
        }
    });

    const genById = {};
    people.forEach(function (p) {
        const id = String(p.person_id ?? p.id).trim();
        const rawG = Number(computedGen[id]);
        genById[id] = Number.isFinite(rawG) ? Math.max(1, Math.floor(rawG)) : 1;
    });

    const minGen = 1;
    const extraRows = typeof extraEmptyRows === 'number' && extraEmptyRows > 0 ? extraEmptyRows : 0;
    const maxGen = Math.max(minGen, ...Object.values(genById)) + extraRows;

    const cardW = 165;
    const cardH = 62;
    const spouseGap = 54;
    const siblingGap = 42;
    const clusterGap = 135;
    const rowHeight = 192;
    const topOffset = 24;
    const leftOffset = 28;

    const pos = {};
    const orderedIds = [];
    const placed = new Set();
    const rightCursorByGen = new Map();

    function allocateNonOverlappingX(g, desiredLeft, width, isNewCluster) {
        const minLeft = rightCursorByGen.get(g) ?? leftOffset;
        const extra = isNewCluster && minLeft > leftOffset ? clusterGap : 0;
        const finalLeft = Math.max(minLeft + extra, desiredLeft);
        rightCursorByGen.set(g, finalLeft + width + siblingGap);
        return finalLeft;
    }

    function placeFamilyUnit(rootId, desiredCenterX, isNewCluster) {
        if (!genById[rootId] || placed.has(rootId)) return;
        const g = genById[rootId];
        const rowY = topOffset + (g - minGen) * rowHeight;

        const partners = (spouseMap[rootId] || []).filter(function (sid) {
            return !placed.has(sid) && genById[sid] === g;
        });
        const unitIds = [rootId].concat(partners);
        const unitW = unitIds.length * cardW + Math.max(0, unitIds.length - 1) * spouseGap;

        const desiredLeft = (desiredCenterX !== undefined && desiredCenterX !== null)
            ? (desiredCenterX - unitW / 2)
            : (rightCursorByGen.get(g) ?? leftOffset);

        const startX = allocateNonOverlappingX(g, desiredLeft, unitW, Boolean(isNewCluster));

        unitIds.forEach(function (uid, idx) {
            if (placed.has(uid)) return;
            placed.add(uid);
            pos[uid] = {
                x: startX + idx * (cardW + spouseGap),
                y: rowY,
                gen: g
            };
            orderedIds.push(uid);
        });

        const childSet = new Set();
        unitIds.forEach(function (uid) {
            (childrenByParent[uid] || []).forEach(function (cid) {
                if (!placed.has(cid) && genById[cid] > g) {
                    childSet.add(cid);
                }
            });
        });

        const children = Array.from(childSet).sort(function (a, b) {
            return String(a).localeCompare(String(b), undefined, { numeric: true });
        });

        if (children.length > 0) {
            const childWidth = cardW;
            const totalChildrenW = children.length * childWidth + Math.max(0, children.length - 1) * siblingGap;
            const unitCenterX = startX + unitW / 2;
            let cursorX = unitCenterX - totalChildrenW / 2;

            children.forEach(function (cid) {
                const childCenterX = cursorX + childWidth / 2;
                placeFamilyUnit(cid, childCenterX, false);
                cursorX += childWidth + siblingGap;
            });
        }
    }

    const sortedAll = Object.keys(genById).sort(function (a, b) {
        if (componentById[a] !== componentById[b]) return componentById[a] - componentById[b];
        if (genById[a] !== genById[b]) return genById[a] - genById[b];
        return String(a).localeCompare(String(b), undefined, { numeric: true });
    });

    const seenComponents = new Set();

    sortedAll.forEach(function (id) {
        if (placed.has(id)) return;
        const hasParent = (parentsByChild[id] || []).some(function (pid) { return Boolean(genById[pid]); });
        if (!hasParent) {
            const compId = componentById[id];
            const isNewCluster = !seenComponents.has(compId);
            seenComponents.add(compId);
            placeFamilyUnit(id, null, isNewCluster);
        }
    });

    sortedAll.forEach(function (id) {
        if (!placed.has(id)) {
            const compId = componentById[id];
            const isNewCluster = !seenComponents.has(compId);
            seenComponents.add(compId);
            placeFamilyUnit(id, null, isNewCluster);
        }
    });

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
