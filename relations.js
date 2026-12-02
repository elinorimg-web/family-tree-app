function normalizeEntityId(id) {
    if (id === null || id === undefined || id === '') return null;
    if (typeof id === 'number' && Number.isFinite(id)) return id;
    const str = String(id).trim();
    if (!str) return null;
    if (/^\d+$/.test(str)) return Number(str);
    return str;
}

function getPersonDisplayName(person) {
    if (!person) return '';
    if (typeof formatFullName === 'function') {
        const formatted = formatFullName(person);
        if (formatted) return formatted;
    }
    const parts = [person.first_name, person.last_name].filter(Boolean);
    return parts.join(' ').trim();
}

function getTargetParentsForSibling(targetId) {
    const rels = Array.isArray(currentRelationships) ? currentRelationships : [];
    const seen = new Set();
    const parents = [];

    rels.forEach(function (r) {
        if (!r) return;
        if (String(r.child_id) === String(targetId)) {
            const pid = normalizeEntityId(r.parent_id);
            if (pid !== null && !seen.has(String(pid))) {
                seen.add(String(pid));
                parents.push(pid);
            }
        }
    });

    return parents;
}

function ensureSiblingParentSelectorUI() {
    let box = document.getElementById('siblingParentSelectBox');
    if (box) return box;

    const formBox = document.getElementById('personFormBox');
    if (!formBox) return null;

    box = document.createElement('div');
    box.id = 'siblingParentSelectBox';
    box.style.display = 'none';
    box.style.background = '#f0fdf4';
    box.style.border = '1px solid #86efac';
    box.style.padding = '12px';
    box.style.borderRadius = '8px';
    box.style.marginBottom = '15px';

    box.innerHTML =
        '<div id="siblingParentTitle" style="font-weight:700; color:#166534; margin-bottom:8px;">' +
            '👨‍👩‍👧 בחירת הורים לשיוך האח/האחות:' +
        '</div>' +
        '<div id="siblingParentOptions" style="display:flex; flex-wrap:wrap; gap:14px;"></div>';

    const existingBox = document.getElementById('existingPersonBox');
    if (existingBox && existingBox.parentNode === formBox) {
        existingBox.insertAdjacentElement('afterend', box);
    } else {
        const titleEl = document.getElementById('formTitle');
        if (titleEl && titleEl.parentNode === formBox) {
            titleEl.insertAdjacentElement('afterend', box);
        } else {
            formBox.prepend(box);
        }
    }

    return box;
}

function hideSiblingParentSelectorUI() {
    const box = document.getElementById('siblingParentSelectBox');
    if (box) {
        box.style.display = 'none';
        const opts = document.getElementById('siblingParentOptions');
        if (opts) opts.innerHTML = '';
    }
}

function renderSiblingParentSelector(targetId, relType) {
    const box = ensureSiblingParentSelectorUI();
    const optsContainer = document.getElementById('siblingParentOptions');
    const titleEl = document.getElementById('siblingParentTitle');
    if (!box || !optsContainer) return;

    const parents = getTargetParentsForSibling(targetId);
    const targetPerson = (currentPeopleMap && (currentPeopleMap[targetId] || currentPeopleMap[String(targetId)])) || null;
    const targetName = getPersonDisplayName(targetPerson) || 'האדם שנבחר';
    const relLabel = relType === 'sister' ? 'האחות' : 'האח';

    optsContainer.innerHTML = '';

    if (parents.length === 0) {
        if (titleEl) {
            titleEl.textContent = '⚠️ ל-"' + targetName + '" אין עדיין הורים רשומים באילן — לא ניתן לשייך ' + relLabel + ' דרך הורים.';
        }
        box.style.display = 'block';
        return;
    }

    if (titleEl) {
        titleEl.textContent =
            parents.length >= 2
                ? ('👨‍👩‍👧 לאיזה מההורים של "' + targetName + '" לשייך את ' + relLabel + '? (אפשר לבחור הורה אחד או שניהם)')
                : ('👨‍👧 שיוך ' + relLabel + ' של "' + targetName + '" להורה הרשום:');
    }

    parents.forEach(function (pid, idx) {
        const parentObj = currentPeopleMap && (currentPeopleMap[pid] || currentPeopleMap[String(pid)]);
        const parentName = getPersonDisplayName(parentObj) || ('הורה ' + (idx + 1));

        const labelEl = document.createElement('label');
        labelEl.style.display = 'inline-flex';
        labelEl.style.alignItems = 'center';
        labelEl.style.gap = '6px';
        labelEl.style.cursor = 'pointer';
        labelEl.style.background = '#ffffff';
        labelEl.style.border = '1px solid #bbf7d0';
        labelEl.style.padding = '6px 10px';
        labelEl.style.borderRadius = '8px';
        labelEl.style.fontWeight = '600';

        const cb = document.createElement('input');
        cb.type = 'checkbox';
        cb.className = 'sibling-parent-checkbox';
        cb.value = String(pid);
        cb.checked = true;

        const span = document.createElement('span');
        span.textContent = parentName;

        labelEl.appendChild(cb);
        labelEl.appendChild(span);
        optsContainer.appendChild(labelEl);
    });

    box.style.display = 'block';
}

function getSelectedSiblingParentsFromUI(targetId) {
    const box = document.getElementById('siblingParentSelectBox');
    const checkboxes = box ? Array.from(box.querySelectorAll('.sibling-parent-checkbox')) : [];

    if (checkboxes.length > 0) {
        const checkedIds = checkboxes
            .filter(function (cb) { return cb.checked; })
            .map(function (cb) { return normalizeEntityId(cb.value); })
            .filter(function (id) { return id !== null; });
        return checkedIds;
    }

    return getTargetParentsForSibling(targetId);
}

function openContextMenu(e, personId) {
    if (e && typeof e.preventDefault === 'function') {
        e.preventDefault();
    }

    contextTargetPersonId = normalizeEntityId(personId);
    const p = (typeof currentPeopleMap === 'object' && currentPeopleMap)
        ? (currentPeopleMap[contextTargetPersonId] || currentPeopleMap[String(personId)] || currentPeopleMap[personId])
        : null;

    const headerEl = document.getElementById('ctxHeader');
    if (headerEl) {
        headerEl.textContent = 'קרובים עבור: ' + getPersonDisplayName(p);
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
        ? (currentPeopleMap[targetId] || currentPeopleMap[String(targetId)] || currentPeopleMap[contextTargetPersonId])
        : null;

    if (!target || targetId === null) {
        alert('לא נבחר אדם יעד לחיבור.');
        return;
    }

    const menu = document.getElementById('contextMenu');
    if (menu) {
        menu.style.display = 'none';
    }

    if (typeof cancelEdit === 'function') {
        cancelEdit();
    }

    pendingRelation = {
        type: relType,
        targetId: targetId
    };

    console.log('[pendingRelation set]', pendingRelation);

    if (relType === 'brother' || relType === 'sister') {
        renderSiblingParentSelector(targetId, relType);
    } else {
        hideSiblingParentSelectorUI();
    }

    const sel = document.getElementById('existingPersonSelect');
    if (sel) {
        sel.innerHTML = '<option value="">-- בחרי אדם קיים מהאילן --</option>';
        Object.values(currentPeopleMap || {}).forEach(function (p) {
            if (!p || p.person_id === undefined || p.person_id === null) return;
            if (String(p.person_id) !== String(targetId)) {
                const label = getPersonDisplayName(p);
                const opt = document.createElement('option');
                opt.value = String(p.person_id);
                opt.textContent = label;
                sel.appendChild(opt);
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

    const targetName = getPersonDisplayName(target);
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
        method: method,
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
            const availableParents = getTargetParentsForSibling(targetId);
            if (availableParents.length === 0) {
                alert('לאדם זה עדיין לא הוגדרו הורים באילן, ולכן לא ניתן לקשר אח/אחות אוטומטית דרך הורים.');
                return false;
            }

            const selectedParents = getSelectedSiblingParentsFromUI(targetId);
            if (!selectedParents || selectedParents.length === 0) {
                alert('נא לבחור לפחות הורה אחד לשיוך האח/האחות.');
                return false;
            }

            for (let i = 0; i < selectedParents.length; i++) {
                await sendRelationRequest('/api/trees/' + treeId + '/relationships', 'POST', {
                    parent_id: selectedParents[i],
                    child_id: otherPersonId
                });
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
    if (!existingId || !pendingRelation) {
        alert('נא לבחור אדם מהרשימה');
        return;
    }

    const relType = pendingRelation.type;
    const targetId = pendingRelation.targetId;
    const ok = await applyRelationBetween(relType, targetId, existingId);
    if (ok) {
        if (typeof cancelEdit === 'function') cancelEdit();
        if (typeof loadTreeData === 'function') await loadTreeData();
    }
}
