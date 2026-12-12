function renderTreeSvg(maxW, totalH, pos, cardW, cardH, unionsList, parentsByChild) {
    let svgLines = '';

    if (!pos || typeof pos !== 'object') {
        return '';
    }

    function getUnionKey(a, b) {
        return [String(a), String(b)].sort().join('__');
    }

    // שומרים את נקודת האמצע המדויקת של קו הזוגיות (x, y) לכל זוג
    const unionLineMids = new Map();

    // 1. קווי זוגיות בתוך אותו דור (נישואין = קו מלא, גירושין = קו מקווקו)
    const drawnUnions = new Set();
    (unionsList || []).forEach(u => {
        const p1 = pos[u.partner_1_id];
        const p2 = pos[u.partner_2_id];
        if (!p1 || !p2) return;

        const status = u.union_status || 'married';
        const pairKey = getUnionKey(u.partner_1_id, u.partner_2_id) + '__' + status;
        if (drawnUnions.has(pairKey)) return;
        drawnUnions.add(pairKey);

        const isDivorced = status === 'divorced';
        const dashAttr = isDivorced ? ' stroke-dasharray="6,5"' : '';
        const strokeColor = isDivorced ? '#dc2626' : '#334155';
        const nodesAttr = u.partner_1_id + ',' + u.partner_2_id;

        const leftCard = p1.x < p2.x ? p1 : p2;
        const rightCard = p1.x < p2.x ? p2 : p1;
        const yMid = leftCard.y + cardH / 2;
        const xStart = leftCard.x + cardW;
        const xEnd = rightCard.x;

        if (xEnd >= xStart) {
            svgLines += '<line class="tree-edge" data-nodes="' + nodesAttr + '" x1="' + xStart + '" y1="' + yMid + '" x2="' + xEnd + '" y2="' + yMid + '" stroke="' + strokeColor + '" stroke-width="2.2"' + dashAttr + ' />';
            unionLineMids.set(getUnionKey(u.partner_1_id, u.partner_2_id), {
                x: (xStart + xEnd) / 2,
                y: yMid
            });
        } else {
            const arcY = Math.min(leftCard.y, rightCard.y) - 10;
            const c1x = leftCard.x + cardW / 2;
            const c2x = rightCard.x + cardW / 2;
            svgLines += '<path class="tree-edge" data-nodes="' + nodesAttr + '" fill="none" stroke="' + strokeColor + '" stroke-width="2.2"' + dashAttr + ' d="M ' + c1x + ' ' + leftCard.y + ' L ' + c1x + ' ' + arcY + ' L ' + c2x + ' ' + arcY + ' L ' + c2x + ' ' + rightCard.y + '" />';
            unionLineMids.set(getUnionKey(u.partner_1_id, u.partner_2_id), {
                x: (c1x + c2x) / 2,
                y: arcY
            });
        }
    });

    // 2. קיבוץ ילדים לפי קבוצת ההורים המדויקת שלהם (ללא ערבוב בין משפחות שונות באותו דור)
    const familyGroups = new Map();
    Object.keys(parentsByChild || {}).forEach(childId => {
        if (!pos[childId]) return;
        const pIds = (parentsByChild[childId] || []).filter(pid => pos[pid]).sort();
        if (pIds.length === 0) return;
        const famKey = pIds.join('+');
        if (!familyGroups.has(famKey)) {
            familyGroups.set(famKey, { parentIds: pIds, childIds: [] });
        }
        familyGroups.get(famKey).childIds.push(childId);
    });

    const groupsList = Array.from(familyGroups.values()).sort((a, b) => {
        const ax = Math.min(...a.parentIds.map(id => pos[id].x));
        const bx = Math.min(...b.parentIds.map(id => pos[id].x));
        return ax - bx;
    });

    const laneCountPerGap = new Map();
    const laneTotalsPerGap = new Map();

    groupsList.forEach(group => {
        const validChildren = group.childIds.filter(cid => pos[cid]);
        if (validChildren.length === 0) return;
        const maxParentBottom = Math.max(...group.parentIds.map(id => pos[id].y + cardH));
        const minChildTopY = Math.min(...validChildren.map(cid => pos[cid].y));
        const gapKey = Math.round(maxParentBottom) + '_' + Math.round(minChildTopY);
        laneTotalsPerGap.set(gapKey, (laneTotalsPerGap.get(gapKey) || 0) + 1);
    });

    groupsList.forEach(group => {
        const validChildren = group.childIds
            .map(cid => ({ id: cid, centerX: pos[cid].x + cardW / 2, topY: pos[cid].y }))
            .sort((a, b) => a.centerX - b.centerX);

        if (validChildren.length === 0) return;

        const maxParentBottom = Math.max(...group.parentIds.map(id => pos[id].y + cardH));
        let originX;
        let originY;

        if (group.parentIds.length >= 2) {
            const pairMid = unionLineMids.get(getUnionKey(group.parentIds[0], group.parentIds[1]));
            if (pairMid) {
                originX = pairMid.x;
                originY = pairMid.y;
            } else {
                const xs = group.parentIds.map(id => pos[id].x + cardW / 2);
                originX = (Math.min(...xs) + Math.max(...xs)) / 2;
                originY = maxParentBottom;
            }
        } else {
            const pid = group.parentIds[0];
            originX = pos[pid].x + cardW / 2;
            originY = pos[pid].y + cardH;
        }

        const minChildTopY = Math.min(...validChildren.map(c => c.topY));
        const gapTop = maxParentBottom + 10;
        const gapBottom = minChildTopY - 10;
        const gapSpan = Math.max(12, gapBottom - gapTop);

        const gapKey = Math.round(maxParentBottom) + '_' + Math.round(minChildTopY);
        const laneIndex = laneCountPerGap.get(gapKey) || 0;
        laneCountPerGap.set(gapKey, laneIndex + 1);
        const totalLanes = laneTotalsPerGap.get(gapKey) || 1;

        const laneStep = gapSpan / (totalLanes + 1);
        const busY = Math.min(gapBottom, Math.max(gapTop, gapTop + ((laneIndex + 1) * laneStep)));

        const childXs = validChildren.map(c => c.centerX);
        const siblingMinX = Math.min(...childXs);
        const siblingMaxX = Math.max(...childXs);
        const linkedNodes = [...group.parentIds, ...validChildren.map(c => c.id)].join(',');

        // א. קו יורד מנקודת ההורים/זוג אל גובה המסדרון של הקבוצה הזו בלבד
        svgLines += '<line class="tree-edge" data-nodes="' + linkedNodes + '" x1="' + originX + '" y1="' + originY + '" x2="' + originX + '" y2="' + busY + '" stroke="#475569" stroke-width="2.2" />';

        // ב. קו אחים אופקי: מחבר רק בין הילדים של קבוצת ההורים הזו (כשיש לפחות 2 ילדים)
        if (validChildren.length >= 2 && siblingMaxX > siblingMinX) {
            const siblingNodes = validChildren.map(c => c.id).join(',');
            svgLines += '<line class="tree-edge" data-nodes="' + siblingNodes + '" x1="' + siblingMinX + '" y1="' + busY + '" x2="' + siblingMaxX + '" y2="' + busY + '" stroke="#2563eb" stroke-width="2.2" />';
        }

        // ג. חיבור מקומי מ-originX אל פס האחים של הקבוצה הזו אם originX מחוץ לטווח הילדים
        if (validChildren.length >= 2) {
            if (originX < siblingMinX) {
                svgLines += '<line class="tree-edge" data-nodes="' + linkedNodes + '" x1="' + originX + '" y1="' + busY + '" x2="' + siblingMinX + '" y2="' + busY + '" stroke="#475569" stroke-width="1.8" />';
            } else if (originX > siblingMaxX) {
                svgLines += '<line class="tree-edge" data-nodes="' + linkedNodes + '" x1="' + siblingMaxX + '" y1="' + busY + '" x2="' + originX + '" y2="' + busY + '" stroke="#475569" stroke-width="1.8" />';
            }
        } else {
            // ילד יחיד בקבוצה: חיבור ישיר מ-originX אל מרכז הילד בגובה busY
            const onlyChildX = validChildren[0].centerX;
            if (Math.abs(originX - onlyChildX) > 0.5) {
                svgLines += '<line class="tree-edge" data-nodes="' + linkedNodes + '" x1="' + originX + '" y1="' + busY + '" x2="' + onlyChildX + '" y2="' + busY + '" stroke="#475569" stroke-width="1.8" />';
            }
        }

        // ד. קו אנכי לכל ילד מקבוצת ההורים הזו מהמסדרון אל ראש הכרטיס שלו
        validChildren.forEach(child => {
            const childNodes = [...group.parentIds, child.id].join(',');
            svgLines += '<line class="tree-edge" data-nodes="' + childNodes + '" x1="' + child.centerX + '" y1="' + busY + '" x2="' + child.centerX + '" y2="' + child.topY + '" stroke="#475569" stroke-width="2.2" />';
        });
    });

    return '<svg xmlns="http://www.w3.org/2000/svg" class="tree-svg" width="' + maxW + '" height="' + totalH + '" viewBox="0 0 ' + maxW + ' ' + totalH + '" style="position:absolute; top:0; left:0; z-index:1; pointer-events:none; overflow:visible;">' + svgLines + '</svg>';
}
