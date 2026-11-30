function renderTreeSvg(maxW, totalH, pos, cardW, cardH, unionsList, parentsByChild) {
    let svgLines = '';

    // 1. קווי זוגיות (נישואין = קו מלא, גירושין = קו מקווקו) באותו דור
    const drawnUnions = new Set();
    unionsList.forEach(u => {
        const p1 = pos[u.partner_1_id];
        const p2 = pos[u.partner_2_id];
        if (!p1 || !p2) return;

        const pairKey = [u.partner_1_id, u.partner_2_id].sort().join('__') + '__' + (u.union_status || 'married');
        if (drawnUnions.has(pairKey)) return;
        drawnUnions.add(pairKey);

        const leftCard = p1.x < p2.x ? p1 : p2;
        const rightCard = p1.x < p2.x ? p2 : p1;
        const yMid = leftCard.y + cardH / 2;
        const xStart = leftCard.x + cardW;
        const xEnd = rightCard.x;

        const isDivorced = u.union_status === 'divorced';
        const dashAttr = isDivorced ? ' stroke-dasharray="6,5"' : '';
        const strokeColor = isDivorced ? '#dc2626' : '#334155';
        const nodesAttr = u.partner_1_id + ',' + u.partner_2_id;

        if (xEnd >= xStart) {
            svgLines += '<line class="tree-edge" data-nodes="' + nodesAttr + '" x1="' + xStart + '" y1="' + yMid + '" x2="' + xEnd + '" y2="' + yMid + '" stroke="' + strokeColor + '" stroke-width="2.2"' + dashAttr + ' />';
        } else {
            // אם בני הזוג מרוחקים ולא סמוכים - קו מעל הכרטיסים כדי לא לחצות כרטיסים באמצע
            const arcY = Math.min(leftCard.y, rightCard.y) - 12;
            const c1x = leftCard.x + cardW / 2;
            const c2x = rightCard.x + cardW / 2;
            svgLines += '<path class="tree-edge" data-nodes="' + nodesAttr + '" fill="none" stroke="' + strokeColor + '" stroke-width="2.2"' + dashAttr + ' d="M ' + c1x + ' ' + leftCard.y + ' L ' + c1x + ' ' + arcY + ' L ' + c2x + ' ' + arcY + ' L ' + c2x + ' ' + rightCard.y + '" />';
        }
    });

    // 2. קיבוץ ילדים לפי קבוצת ההורים שלהם כדי שכל משפחה תקבל נתיב אופקי נפרד
    const familyGroups = new Map();
    Object.keys(parentsByChild).forEach(childId => {
        if (!pos[childId]) return;
        const pIds = (parentsByChild[childId] || []).filter(pid => pos[pid]).sort();
        if (pIds.length === 0) return;
        const famKey = pIds.join('+');
        if (!familyGroups.has(famKey)) {
            familyGroups.set(famKey, { parentIds: pIds, childIds: [] });
        }
        familyGroups.get(famKey).childIds.push(childId);
    });

    // מיון קבוצות המשפחה לפי מיקום X כדי לתת להן מרווחי גובה מדורגים (lanes) בין הדורות
    const groupsList = Array.from(familyGroups.values()).sort((a, b) => {
        const ax = Math.min(...a.parentIds.map(id => pos[id].x));
        const bx = Math.min(...b.parentIds.map(id => pos[id].x));
        return ax - bx;
    });

    const laneTrackerByBand = new Map();

    groupsList.forEach(group => {
        const parentCentersX = group.parentIds.map(id => pos[id].x + cardW / 2);
        const parentBottomY = Math.max(...group.parentIds.map(id => pos[id].y + cardH));
        const parentOriginX = parentCentersX.length >= 2
            ? (Math.min(...parentCentersX) + Math.max(...parentCentersX)) / 2
            : parentCentersX[0];

        const validChildren = group.childIds
            .map(cid => ({ id: cid, centerX: pos[cid].x + cardW / 2, topY: pos[cid].y }))
            .sort((a, b) => a.centerX - b.centerX);

        if (validChildren.length === 0) return;

        const minChildTopY = Math.min(...validChildren.map(c => c.topY));
        const bandKey = Math.round(parentBottomY) + '_' + Math.round(minChildTopY);
        const usedLanes = laneTrackerByBand.get(bandKey) || 0;
        laneTrackerByBand.set(bandKey, usedLanes + 1);

        const availableSpace = Math.max(36, minChildTopY - parentBottomY);
        const laneStep = Math.min(18, Math.max(10, availableSpace / 6));
        const busY = Math.min(
            minChildTopY - 12,
            parentBottomY + 14 + (usedLanes % 4) * laneStep
        );

        const allXs = [parentOriginX, ...validChildren.map(c => c.centerX)];
        const busMinX = Math.min(...allXs);
        const busMaxX = Math.max(...allXs);
        const allLinkedNodes = [...group.parentIds, ...validChildren.map(c => c.id)].join(',');

        // קו יורד מההורה/זוג אל פס החלוקה האופקי
        svgLines += '<line class="tree-edge" data-nodes="' + allLinkedNodes + '" x1="' + parentOriginX + '" y1="' + parentBottomY + '" x2="' + parentOriginX + '" y2="' + busY + '" stroke="#475569" stroke-width="2.2" />';

        // קו אופקי שמחבר את הצאצאים של אותה קבוצת הורים
        if (busMaxX > busMinX) {
            svgLines += '<line class="tree-edge" data-nodes="' + allLinkedNodes + '" x1="' + busMinX + '" y1="' + busY + '" x2="' + busMaxX + '" y2="' + busY + '" stroke="#475569" stroke-width="2.2" />';
        }

        // קווים יורדים לכל ילד בקבוצה
        validChildren.forEach(child => {
            const childNodes = [...group.parentIds, child.id].join(',');
            svgLines += '<line class="tree-edge" data-nodes="' + childNodes + '" x1="' + child.centerX + '" y1="' + busY + '" x2="' + child.centerX + '" y2="' + child.topY + '" stroke="#475569" stroke-width="2.2" />';
        });
    });

    return '<svg class="tree-svg" width="' + maxW + '" height="' + totalH + '" viewBox="0 0 ' + maxW + ' ' + totalH + '">' + svgLines + '</svg>';
}
