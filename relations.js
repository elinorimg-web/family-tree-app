function openContextMenu(e, personId) {
    e.preventDefault();
    contextTargetPersonId = personId;
    const p = currentPeopleMap[personId];
    const headerEl = document.getElementById('ctxHeader');
    if (headerEl) {
        headerEl.textContent = 'קרובים עבור: ' + (p ? formatFullName(p) : '');
    }
    const menu = document.getElementById('contextMenu');
    if (menu) {
        menu.style.display = 'block';
        menu.style.left = Math.min(e.clientX, window.innerWidth - 230) + 'px';
        menu.style.top = Math.min(e.clientY, window.innerHeight - 380) + 'px';
    }
}

function startRelativeAdd(relType) {
    const target = currentPeopleMap[contextTargetPersonId];
    if (!target) {
        alert('לא נבחר אדם יעד לחיבור.');
        return;
    }

    cancelEdit();
    pendingRelation = {
        type: relType,
        targetId: contextTargetPersonId
    };

    const sel = document.getElementById('existingPersonSelect');
    if (sel) {
        sel.innerHTML = '<option value="">-- בחרי אדם קיים מהאילן --</option>';
        Object.values(currentPeopleMap).forEach(p => {
            if (String(p.person_id) !== String(contextTargetPersonId)) {
                sel.innerHTML += '<option value="' + p.person_id + '">' + formatFullName(p) + '</option>';
            }
        });
    }

    const existingBox = document.getElementById('existingPersonBox');
    if (existingBox) existingBox.style.display = 'block';

    if (['father', 'brother', 'son'].includes(relType)) {
        document.getElementById('gender').value = 'male';
    } else if (['mother', 'sister', 'daughter'].includes(relType)) {
        document.getElementById('gender').value = 'female';
    } else if (relType === 'child') {
        document.getElementById('gender').value = 'unknown';
    } else {
        document.getElementById('gender').value = target.gender === 'male' ? 'female' : 'male';
    }

    if (target.last_name && !['mother', 'spouse_married', 'spouse_divorced'].includes(relType)) {
        document.getElementById('lastName').value = target.last_name;
    }

    const labels = {
        spouse_married: '💍 הוספת/חיבור בן/בת זוג',
        spouse_divorced: '💔 הוספת/חבר גרוש/ה',
        father: '👨 הוספת/חבר אבא',
        mother: '👩 הוספת/חבר אמא',
        brother: '👦 הוספת/חבר אח',
        sister: '👧 הוספת/חבר אחות',
        son: '👶 הוספת/חבר בן',
        daughter: '👧 הוספת/חבר בת',
        child: '👶 הוספת צאצא (מין לא ידוע)'
    };

    document.getElementById('formTitle').textContent = (labels[relType] || 'הוספת קרוב') + ' עבור: ' + formatFullName(target);
    document.getElementById('btnAddPerson').textContent = '💾 שמור אדם חדש וחבר';
    document.getElementById('btnAddPerson').style.background = '#059669';
    document.getElementById('btnCancelEdit').style.display = 'inline-block';
    document.getElementById('personFormBox').scrollIntoView({ behavior: 'smooth' });
}

async function sendRelationRequest(url, method, payload) {
    const res = await fetch(url, {
        method,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload)
    });
    const text = await res.text();
    let data = {};
    try {
        data = text ? JSON.parse(text) : {};
    } catch (_) {
        data = { raw: text };
    }
    console.log('[Relation API]', method, url, 'status:', res.status, 'response:', data);
    if (!res.ok) {
        throw new Error(data.error || data.message || ('קוד שגיאה ' + res.status));
    }
    return data;
}

async function applyRelationBetween(relType, targetId, otherPersonId) {
    if (!currentTreeId) {
        alert('לא נבחר אילן פעיל.');
        return false;
    }
    if (!targetId || !otherPersonId) {
        alert('חסר מזהה אדם לחיבור הקשר.');
        return false;
    }

    const genMap = (typeof lastComputedGen === 'object' && lastComputedGen) ? lastComputedGen : {};
    const targetGen = genMap[targetId] !== undefined ? genMap[targetId] : 0;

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

async function linkExistingPerson() {
    const existingId = document.getElementById('existingPersonSelect').value;
    if (!existingId || !pendingRelation) return alert('נא לבחור אדם מהרשימה');
    const ok = await applyRelationBetween(pendingRelation.type, pendingRelation.targetId, existingId);
    if (ok) {
        cancelEdit();
        await loadTreeData();
    }
}
