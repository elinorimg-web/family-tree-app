function renderTreeSvg(maxW, totalH, pos, cardW, cardH, unionsList, parentsByChild) {
    let svgLines = '';

    if (!pos || typeof pos !== 'object') {
        return '';
    }

    function getUnionKey(a, b) {
        return [String(a), String(b)].sort().join('__');
    }

    // שומרים את נקודת האמצע המדויקת של קו הזוגיות (yMid) לכל זוג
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

    // 2. קיבוץ ילדים לפי קבוצת ההורים שלהם ושרטוט הקווים בין השורות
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
        // המסדרון האופקי יושב תמיד ברווח שבין תחתית שורת ההורים לראש שורת הילדים
        const gapTop = maxParentBottom + 10;
        const gapBottom = minChildTopY - 10;
        const gapSpan = Math.max(12, gapBottom - gapTop);

        const gapKey = Math.round(maxParentBottom) + '_' + Math.round(minChildTopY);
        const laneIndex = laneCountPerGap.get(gapKey) || 0;
        laneCountPerGap.set(gapKey, laneIndex + 1);

        const laneStep = Math.min(12, gapSpan / 5);
        const busY = Math.min(gapBottom, gapTop + ((laneIndex % 4) * laneStep));

        const allXs = [originX, ...validChildren.map(c => c.centerX)];
        const busMinX = Math.min(...allXs);
        const busMaxX = Math.max(...allXs);
        const linkedNodes = [...group.parentIds, ...validChildren.map(c => c.id)].join(',');

        // קו יורד מנקודת החיבור של ההורים/זוג ישירות אל המסדרון שבין השורות
        svgLines += '<line class="tree-edge" data-nodes="' + linkedNodes + '" x1="' + originX + '" y1="' + originY + '" x2="' + originX + '" y2="' + busY + '" stroke="#475569" stroke-width="2.2" />';

        // קו אופקי של הקרבה המשפחתית בתוך הרווח שבין השורות
        if (busMaxX > busMinX) {
            svgLines += '<line class="tree-edge" data-nodes="' + linkedNodes + '" x1="' + busMinX + '" y1="' + busY + '" x2="' + busMaxX + '" y2="' + busY + '" stroke="#475569" stroke-width="2.2" />';
        }

        // קו יורד לכל ילד מהמסדרון שבין השורות אל הכרטיס שלו
        validChildren.forEach(child => {
            const childNodes = [...group.parentIds, child.id].join(',');
            svgLines += '<line class="tree-edge" data-nodes="' + childNodes + '" x1="' + child.centerX + '" y1="' + busY + '" x2="' + child.centerX + '" y2="' + child.topY + '" stroke="#475569" stroke-width="2.2" />';
        });
    });

    return '<svg xmlns="http://www.w3.org/2000/svg" class="tree-svg" width="' + maxW + '" height="' + totalH + '" viewBox="0 0 ' + maxW + ' ' + totalH + '" style="position:absolute; top:0; left:0; z-index:1; pointer-events:none; overflow:visible;">' + svgLines + '</svg>';
}
