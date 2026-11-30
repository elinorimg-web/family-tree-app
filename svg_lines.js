function renderTreeSvg(maxW, totalH, pos, cardW, cardH, unionsList, parentsByChild) {
    let svgLines = '';

    if (!pos || typeof pos !== 'object') {
        return '';
    }

    function getUnionKey(a, b) {
        return [String(a), String(b)].sort().join('__');
    }

    const unionAnchors = new Map();

    // 1. קווי זוגיות בתוך אותו דור (נשואין = קו מלא, גירושין = קו מקווקו)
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

        const sameRow = Math.abs(p1.y - p2.y) < 10;
        const leftCard = p1.x < p2.x ? p1 : p2;
        const rightCard = p1.x < p2.x ? p2 : p1;

        if (sameRow && rightCard.x >= leftCard.x + cardW) {
            // בני זוג סמוכים באותה שורה: קו אופקי ביניהם ונקודת מוצא תחתונה לילדים
            const yMid = leftCard.y + cardH / 2;
            const xStart = leftCard.x + cardW;
            const xEnd = rightCard.x;
            const midX = (xStart + xEnd) / 2;

            svgLines += '<line class="tree-edge" data-nodes="' + nodesAttr + '" x1="' + xStart + '" y1="' + yMid + '" x2="' + xEnd + '" y2="' + yMid + '" stroke="' + strokeColor + '" stroke-width="2.2"' + dashAttr + ' />';
            unionAnchors.set(getUnionKey(u.partner_1_id, u.partner_2_id), {
                x: midX,
                y: leftCard.y + cardH
            });
        } else {
            // בני זוג באותה שורה שאינם סמוכים: גשר עילי נקי מעל הכרטיסים של השורה
            const c1x = leftCard.x + cardW / 2;
            const c2x = rightCard.x + cardW / 2;
            const topY = Math.min(leftCard.y, rightCard.y) - 10;

            svgLines += '<path class="tree-edge" data-nodes="' + nodesAttr + '" fill="none" stroke="' + strokeColor + '" stroke-width="2.2"' + dashAttr + ' d="M ' + c1x + ' ' + leftCard.y + ' L ' + c1x + ' ' + topY + ' L ' + c2x + ' ' + topY + ' L ' + c2x + ' ' + rightCard.y + '" />';
            unionAnchors.set(getUnionKey(u.partner_1_id, u.partner_2_id), {
                x: (c1x + c2x) / 2,
                y: Math.max(leftCard.y, rightCard.y) + cardH
            });
        }
    });

    // 2. קווי קרבת משפחה (הורים -> ילדים) בתוך הרווח שבין השורות בלבד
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

        let originX;
        let startY;

        if (group.parentIds.length >= 2) {
            const pairAnchor = unionAnchors.get(getUnionKey(group.parentIds[0], group.parentIds[1]));
            const maxBottom = Math.max(...group.parentIds.map(id => pos[id].y + cardH));
            if (pairAnchor) {
                originX = pairAnchor.x;
                startY = maxBottom;
            } else {
                const xs = group.parentIds.map(id => pos[id].x + cardW / 2);
                originX = (Math.min(...xs) + Math.max(...xs)) / 2;
                startY = maxBottom;
            }
        } else {
            const pid = group.parentIds[0];
            originX = pos[pid].x + cardW / 2;
            startY = pos[pid].y + cardH;
        }

        const minChildTopY = Math.min(...validChildren.map(c => c.topY));
        const gapHeight = Math.max(24, minChildTopY - startY);
        const gapKey = Math.round(startY) + '_' + Math.round(minChildTopY);
        const laneIndex = laneCountPerGap.get(gapKey) || 0;
        laneCountPerGap.set(gapKey, laneIndex + 1);

        // מסדרון אופקי בתוך הרווח שבין השורות (בין startY ל-minChildTopY)
        const padTop = Math.min(12, gapHeight * 0.2);
        const padBottom = Math.min(12, gapHeight * 0.2);
        const usableSpan = Math.max(8, gapHeight - padTop - padBottom);
        const laneStep = Math.min(14, usableSpan / 5);
        const busY = startY + padTop + ((laneIndex % 4) * laneStep);

        const allXs = [originX, ...validChildren.map(c => c.centerX)];
        const busMinX = Math.min(...allXs);
        const busMaxX = Math.max(...allXs);
        const linkedNodes = [...group.parentIds, ...validChildren.map(c => c.id)].join(',');

        // אנך מהחלק התחתון של ההורה/זוג אל המסדרון שבין השורות
        svgLines += '<line class="tree-edge" data-nodes="' + linkedNodes + '" x1="' + originX + '" y1="' + startY + '" x2="' + originX + '" y2="' + busY + '" stroke="#475569" stroke-width="2.2" />';

        // קו אופקי של הקרבה המשפחתית בתוך הרווח שבין השורות
        if (busMaxX > busMinX) {
            svgLines += '<line class="tree-edge" data-nodes="' + linkedNodes + '" x1="' + busMinX + '" y1="' + busY + '" x2="' + busMaxX + '" y2="' + busY + '" stroke="#475569" stroke-width="2.2" />';
        }

        // אנך לכל ילד מהמסדרון שבין השורות אל החלק העליון של הכרטיס שלו
        validChildren.forEach(child => {
            const childNodes = [...group.parentIds, child.id].join(',');
            svgLines += '<line class="tree-edge" data-nodes="' + childNodes + '" x1="' + child.centerX + '" y1="' + busY + '" x2="' + child.centerX + '" y2="' + child.topY + '" stroke="#475569" stroke-width="2.2" />';
        });
    });

    return '<svg xmlns="http://www.w3.org/2000/svg" class="tree-svg" width="' + maxW + '" height="' + totalH + '" viewBox="0 0 ' + maxW + ' ' + totalH + '" style="position:absolute; top:0; left:0; z-index:1; pointer-events:none; overflow:visible;">' + svgLines + '</svg>';
}
