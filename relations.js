function normalizeEntityId(id) {
    if (id === null || id === undefined || id === '') return null;
    if (typeof id === 'number' && Number.isFinite(id)) return id;
    const str = String(id).trim();
    if (!str) return null;
    if (/^\d+$/.test(str)) return Number(str);
    return str;
}

function openContextMenu(e, personId) {
    if (e && typeof e.preventDefault === 'function') {
        e.preventDefault();
    }
    contextTargetPersonId = normalizeEntityId(personId);
    const p = (typeof currentPeopleMap === 'object' && currentPeopleMap)
        ? currentPeopleMap[contextTargetPersonId] || currentPeopleMap[personId]
        : null;

    const headerEl = document.getElementById('ctxHeader');
    if (headerEl) {
        const nameText = p
            ? (typeof formatFullName === 'function' ? formatFullName(p) : (p.first_name || ''))
            : '';
        headerEl.textContent = 'קרובים עבור: ' + nameText;
    }

    const menu = document.getElementById('contextMenu');
    if (menu) {
        menu.style.display = 'block';
        const clientX = e && typeof e.clientX === 'number' ? e.clientX : 120;
        const clientY = e && typeof e.clientY === 'number' ? e.clientY : 120;
        menu.style.left = Math.min(clientX, window.innerWidth - 240) + 'px';
        menu.style.top = Math.min(clientY, window.innerHeight - 380) + 'px';
    }
}

function startRelativeAdd(relType) {
    const targetId = normalizeEntityId(contextTargetPersonId);
    const target = (typeof currentPeopleMap === 'object' && currentPeopleMap && targetId !== null)
        ? (currentPeopleMap[targetId] || currentPeopleMap[contextTargetPersonId])
        : null;

    if (!target || targetId === null) {
        alert('לא נבחר אדם יעד לחיבור.');
        return;
    }

    if (typeof cancelEdit === 'function') {
        cancelEdit();
    }

    pendingRelation = {
        type: relType,
        targetId: targetId
    };

    console.log('[pendingRelation set]', pendingRelation);

    const sel = document.getElementById('existingPersonSelect');
    if (sel) {
        sel.innerHTML = '<option value="">-- בחרי אדם קיים מהאילן --</option>';
        Object.values(currentPeopleMap).forEach(p => {
            if (String(p.person_id) !== String(targetId)) {
                const label = typeof formatFullName === 'function' ? formatFullName(p) : (p.first_name || '');
                sel.innerHTML += '<option value="' + p.person_id + '">' + label + '</option>';
            }
        });
    }

    const existingBox = document.getElementById('existingPersonBox');
    if (existingBox) existingBox.style.display = 'block';

    const genderEl = document.getElementById('gender');
    if (genderEl) {
        if (['father', 'brother', 'son'].includes(relType)) {
            genderEl.value = 'male';
        } else if (['mother', 'sister', 'daughter'].includes(relType)) {
            genderEl.value = 'female';
        } else if (relType === 'child') {
            genderEl.value = 'unknown';
        } else {
            genderEl.value = target.gender === 'male' ? 'female' : 'male';
        }
    }

    const lastNameEl = document.getElementById('lastName');
    if (lastNameEl && target.last_name && !['mother', 'spouse_married', 'spouse_divorced'].includes(relType)) {
        lastNameEl.value = target.last_name;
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

    const targetName = typeof formatFullName === 'function' ? formatFullName(target) : (target.first_name || '');
    const titleEl = document.getElementById('formTitle');
    if (titleEl) {
        titleEl.textContent = (labels[relType] || 'הוספת קרוב') + ' עבור: ' + targetName;
    }

    const addBtn = document.getElementById('btnAddPerson');
    if (addBtn) {
        addBtn.textContent = '💾 שמור אדם חדש וחבר';
        addBtn.style.background = '#059669';
    }

    const cancelBtn = document.getElementById('btnCancelEdit');
    if (cancelBtn) cancelBtn.style.display = 'inline-block';

    const formBox = document.getElementById('personFormBox');
    if (formBox) formBox.scrollIntoView({ behavior: 'smooth' });
}

async function sendRelationRequest(url, method, payload) {
    console.log('[Relation API ->]', method, url, 'payload:', payload);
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
    console.log('[Relation API <-]', method, url, 'status:', res.status, 'response:', data);
    if (!res.ok) {
        throw new Error(data.error || data.message || ('קוד שגיאה ' + res.status));
    }
    return data;
}

async function applyRelationBetween(relType, rawTargetId, rawOtherPersonId) {
    const treeId = normalizeEntityId(currentTreeId);
    const targetId = normalizeEntityId(rawTargetId);
    const otherPersonId = normalizeEntityId(rawOtherPersonId);

    console.log('[applyRelationBetween]', { relType, treeId, targetId, otherPersonId });

    if (!treeId || targetId === null || otherPersonId === null) {
        alert('חסרים נתונים תקינים לחיבור הקשר (אילן או מזהי אנשים).');
        return false;
    }

    if (String(targetId) === String(otherPersonId)) {
        alert('לא ניתן לחבר אדם אל עצמו.');
        return false;
    }

    const genMap = (typeof lastComputedGen === 'object' && lastComputedGen) ? lastComputedGen : {};
    const targetGen = typeof genMap[targetId] === 'number'
        ? genMap[targetId]
        : (typeof genMap[String(targetId)] === 'number' ? genMap[String(targetId)] : 0);

    try {
        if (relType === 'father' || relType === 'mother') {
            await sendRelationRequest('/api/trees/' + treeId + '/relationships', 'POST', {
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
            await sendRelationRequest('/api/trees/' + treeId + '/relationships', 'POST', {
                parent_id: targetId,
                child_id: otherPersonId
            });
            await sendRelationRequest('/api/individuals/' + otherPersonId + '/gen', 'PATCH', {
                manual_gen: targetGen + 1
            });
        } else if (relType === 'brother' || relType === 'sister') {
            const rels = Array.isArray(currentRelationships) ? currentRelationships : [];
            const parents = rels
                .filter(r => String(r.child_id) === String(targetId))
                .map(r => normalizeEntityId(r.parent_id));

            if (parents.length === 0) {
                alert('לאדם זה עדיין לא הוגדרו הורים, ולכן לא ניתן לקשר אחים אוטומטית.');
            } else if (parents.length === 1) {
                await sendRelationRequest('/api/trees/' + treeId + '/relationships', 'POST', {
                    parent_id: parents[0],
                    child_id: otherPersonId
                });
            } else {
                const p1 = currentPeopleMap[parents[0]];
                const p2 = currentPeopleMap[parents[1]];
                const n1 = typeof formatFullName === 'function' ? formatFullName(p1) : (p1?.first_name || '');
                const n2 = typeof formatFullName === 'function' ? formatFullName(p2) : (p2?.first_name || '');
                const choice = prompt(
                    'למי מהורי ' + (currentPeopleMap[targetId]?.first_name || '') + ' לשייך?\n1: ' +
                    n1 + '\n2: ' + n2 + '\n3: שניהם',
                    '3'
                );
                const selected = choice === '1' ? [parents[0]] : (choice === '2' ? [parents[1]] : parents);
                for (const pid of selected) {
                    await sendRelationRequest('/api/trees/' + treeId + '/relationships', 'POST', {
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
            const unionPayload = {
                partner_1_id: targetId,
                partner_2_id: otherPersonId,
                union_status: status
            };
            console.log('[Creating Union]', unionPayload, 'targetGen:', targetGen);
            await sendRelationRequest('/api/trees/' + treeId + '/unions', 'POST', unionPayload);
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
    const sel = document.getElementById('existingPersonSelect');
    const existingId = normalizeEntityId(sel ? sel.value : '');
    if (!existingId || !pendingRelation) return alert('נא לבחור אדם מהרשימה');
    const ok = await applyRelationBetween(pendingRelation.type, pendingRelation.targetId, existingId);
    if (ok) {
        if (typeof cancelEdit === 'function') cancelEdit();
        if (typeof loadTreeData === 'function') await loadTreeData();
    }
}
