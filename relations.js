async function applyRelationBetween(relType, targetId, otherPersonId) {
    if (!currentTreeId || !targetId || !otherPersonId) {
        alert('חסרים נתונים לחיבור הקשר (אילן או מזהי אנשים).');
        return false;
    }

    const genMap = (typeof lastComputedGen === 'object' && lastComputedGen) ? lastComputedGen : {};
    const targetGen = typeof genMap[targetId] === 'number' ? genMap[targetId] : 0;

    try {
        if (relType === 'father' || relType === 'mother') {
            await sendRelationRequest('/api/trees/' + currentTreeId + '/relationships', 'POST', {
                parent_id: otherPersonId,
                child_id: targetId
            });
            if (targetGen === 0 && typeof shiftAllDownExcept === 'function') {
                await shiftAllDownExcept(otherPersonId);
            } else {
                await sendRelationRequest('/api/individuals/' + otherPersonId + '/gen', 'PATCH', {
                    manual_gen: targetGen - 1
                });
            }
        } else if (relType === 'son' || relType === 'daughter' || relType === 'child') {
            await sendRelationRequest('/api/trees/' + currentTreeId + '/relationships', 'POST', {
                parent_id: targetId,
                child_id: otherPersonId
            });
            await sendRelationRequest('/api/individuals/' + otherPersonId + '/gen', 'PATCH', {
                manual_gen: targetGen + 1
            });
        } else if (relType === 'brother' || relType === 'sister') {
            const parents = currentRelationships
                .filter(r => String(r.child_id) === String(targetId))
                .map(r => r.parent_id);

            if (parents.length === 0) {
                alert('לאדם זה עדיין לא הוגדרו הורים, ולכן לא ניתן לקשר אחים אוטומטית.');
            } else if (parents.length === 1) {
                await sendRelationRequest('/api/trees/' + currentTreeId + '/relationships', 'POST', {
                    parent_id: parents[0],
                    child_id: otherPersonId
                });
            } else {
                const p1 = currentPeopleMap[parents[0]];
                const p2 = currentPeopleMap[parents[1]];
                const choice = prompt(
                    'למי מהורי ' + (currentPeopleMap[targetId]?.first_name || '') + ' לשייך?\n1: ' +
                    formatFullName(p1) + '\n2: ' + formatFullName(p2) + '\n3: שניהם',
                    '3'
                );
                const selected = choice === '1' ? [parents[0]] : (choice === '2' ? [parents[1]] : parents);
                for (const pid of selected) {
                    await sendRelationRequest('/api/trees/' + currentTreeId + '/relationships', 'POST', {
                        parent_id: pid,
                        child_id: otherPersonId
                    });
                }
            }

            await sendRelationRequest('/api/individuals/' + otherPersonId + '/gen', 'PATCH', {
                manual_gen: targetGen
            });
        } else if (relType === 'spouse_married' || relType === 'spouse_divorced') {
            const status = relType === 'spouse_divorced' ? 'divorced' : 'married';
            await sendRelationRequest('/api/trees/' + currentTreeId + '/unions', 'POST', {
                partner_1_id: targetId,
                partner_2_id: otherPersonId,
                union_status: status
            });
            await sendRelationRequest('/api/individuals/' + otherPersonId + '/gen', 'PATCH', {
                manual_gen: targetGen
            });
        }

        return true;
    } catch (err) {
        console.error('שגיאה בחיבור הקשר:', err);
        alert('האדם נשמר, אך החיבור נכשל: ' + err.message);
        return false;
    }
}
