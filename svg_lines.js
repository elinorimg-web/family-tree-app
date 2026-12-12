function getUnionPairKey(a, b) {
    return [String(a ?? '').trim(), String(b ?? '').trim()].sort().join('__');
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
        const nodesAttr = id1 + ',' + id2;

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
            const arcY = Math.min(leftCard.y, rightCard.y) - 12;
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

    const laneCountPerGap = new Map();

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

        const minChildTopY = Math.min.apply(null, validChildren.map(function (c) { return c.topY; }));
        const gapTop = maxParentBottom + 12;
        const gapBottom = minChildTopY - 12;
        const gapSpan = Math.max(16, gapBottom - gapTop);
        const gapKey = Math.round(maxParentBottom / 40) + '_' + Math.round(minChildTopY / 40);
        const laneIndex = laneCountPerGap.get(gapKey) || 0;
        laneCountPerGap.set(gapKey, laneIndex + 1);

        const laneStep = Math.min(14, gapSpan / 5);
        const busY = Math.min(gapBottom, gapTop + ((laneIndex % 4) * laneStep));

        const childXs = validChildren.map(function (c) { return c.centerX; });
        const siblingMinX = Math.min.apply(null, childXs);
        const siblingMaxX = Math.max.apply(null, childXs);
        const allGroupIds = group.parentIds.concat(validChildren.map(function (c) { return c.id; }));
        const linkedNodes = allGroupIds.join(',');

        // קו יורד מההורים/זוג אל פס החיבור של המשפחה
        svgLines += '<line class="tree-edge" data-nodes="' + linkedNodes + '" x1="' + originX + '" y1="' + originY + '" x2="' + originX + '" y2="' + busY + '" stroke="#475569" stroke-width="2.2" opacity="0.92" />';

        // קו אחים אופקי מדויק בין הילדים של אותה משפחה בלבד
        if (validChildren.length >= 2 && siblingMaxX > siblingMinX) {
            const siblingNodes = validChildren.map(function (c) { return c.id; }).join(',');
            svgLines += '<line class="tree-edge" data-nodes="' + siblingNodes + '" x1="' + siblingMinX + '" y1="' + busY + '" x2="' + siblingMaxX + '" y2="' + busY + '" stroke="#2563eb" stroke-width="2.4" opacity="0.95" />';
        }

        // חיבור אופקי מנקודת ההורים אל טווח הילדים של הקבוצה אם originX מחוץ לטווח
        if (originX < siblingMinX) {
            svgLines += '<line class="tree-edge" data-nodes="' + linkedNodes + '" x1="' + originX + '" y1="' + busY + '" x2="' + siblingMinX + '" y2="' + busY + '" stroke="#475569" stroke-width="2" opacity="0.92" />';
        } else if (originX > siblingMaxX) {
            svgLines += '<line class="tree-edge" data-nodes="' + linkedNodes + '" x1="' + siblingMaxX + '" y1="' + busY + '" x2="' + originX + '" y2="' + busY + '" stroke="#475569" stroke-width="2" opacity="0.92" />';
        }

        // קו אנכי לכל ילד מקבוצת ההורים הזו מהמסדרון אל ראש הכרטיס שלו + נקודת צומת קטנה
        validChildren.forEach(function (child) {
            const childNodes = group.parentIds.concat([child.id]).join(',');
            svgLines += '<line class="tree-edge" data-nodes="' + childNodes + '" x1="' + child.centerX + '" y1="' + busY + '" x2="' + child.centerX + '" y2="' + child.topY + '" stroke="#2563eb" stroke-width="2.2" opacity="0.95" />';
            if (validChildren.length >= 2) {
                svgLines += '<circle cx="' + child.centerX + '" cy="' + busY + '" r="3" fill="#2563eb" opacity="0.95" />';
            }
        });
    });

    return '<svg xmlns="http://www.w3.org/2000/svg" class="tree-svg" width="' + maxW + '" height="' + totalH + '" viewBox="0 0 ' + maxW + ' ' + totalH + '" style="position:absolute; top:0; left:0; z-index:1; pointer-events:none; overflow:visible;">' + svgLines + '</svg>';
}
