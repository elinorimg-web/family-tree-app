function normalizeGenId(id) {
    if (id === null || id === undefined || id === '') return null;
    const str = String(id).trim();
    return str || null;
}

function closeGenContextMenu() {
    const menu = document.getElementById('contextMenu');
    if (menu) menu.style.display = 'none';
}

function findPersonByGenId(id) {
    const key = normalizeGenId(id);
    if (!key || !currentPeopleMap || typeof currentPeopleMap !== 'object') return null;
    if (currentPeopleMap[key]) return currentPeopleMap[key];
    if (id !== undefined && id !== null && currentPeopleMap[id]) return currentPeopleMap[id];

    const values = Object.values(currentPeopleMap);
    for (let i = 0; i < values.length; i++) {
        const p = values[i];
        if (!p) continue;
        const pid = normalizeGenId(p.person_id ?? p.id);
        if (pid === key) return p;
    }
    return null;
}

function getGenDisplayName(person) {
    if (!person) return 'ללא שם';
    if (typeof formatFullName === 'function') {
        const formatted = formatFullName(person);
        if (formatted) return formatted;
    }
    const full = [person.first_name, person.last_name]
        .filter(function (part) { return part !== undefined && part !== null && String(part).trim() !== ''; })
        .join(' ')
        .trim();
    return full || 'ללא שם';
}

function getComputedGenForPerson(personId, rawId) {
    const key = normalizeGenId(personId);
    if (key && lastComputedGen && lastComputedGen[key] !== undefined && lastComputedGen[key] !== null) {
        const n = Number(lastComputedGen[key]);
        if (Number.isFinite(n)) return n;
    }
    if (rawId !== undefined && rawId !== null && lastComputedGen && lastComputedGen[rawId] !== undefined && lastComputedGen[rawId] !== null) {
        const n = Number(lastComputedGen[rawId]);
        if (Number.isFinite(n)) return n;
    }
    return 0;
}

async function patchPersonGeneration(personId, manualGen) {
    const pid = normalizeGenId(personId);
    if (!pid) return;

    const res = await fetch('/api/individuals/' + encodeURIComponent(pid) + '/gen', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ manual_gen: manualGen })
    });

    if (!res.ok) {
        const errData = await res.json().catch(function () { return {}; });
        throw new Error(errData.error || ('שגיאה בעדכון דור (' + res.status + ')'));
    }
}

async function shiftAllDownExcept(topPersonId) {
    const topKey = normalizeGenId(topPersonId);
    const allPeople = Object.values(currentPeopleMap || {});
    const tasks = [];

    for (let i = 0; i < allPeople.length; i++) {
        const other = allPeople[i];
        if (!other) continue;
        const rawOtherId = other.person_id ?? other.id;
        const otherKey = normalizeGenId(rawOtherId);
        if (!otherKey || otherKey === topKey) continue;

        const otherG = getComputedGenForPerson(otherKey, rawOtherId);
        tasks.push(patchPersonGeneration(otherKey, otherG + 1));
    }

    if (topKey) {
        tasks.push(patchPersonGeneration(topKey, 0));
    }

    await Promise.all(tasks);
}

async function movePersonGeneration(delta) {
    const pid = contextTargetPersonId;
    closeGenContextMenu();
    const person = findPersonByGenId(pid);
    const pidKey = normalizeGenId(person ? (person.person_id ?? person.id) : pid);
    if (!person || !pidKey) return;

    try {
        if (delta === 0) {
            await patchPersonGeneration(pidKey, null);
            await loadTreeData();
            return;
        }

        const currentGen = getComputedGenForPerson(pidKey, pid);
        const step = Number(delta);
        const validStep = Number.isFinite(step) ? step : 0;

        if (validStep < 0 && currentGen === 0) {
            await shiftAllDownExcept(pidKey);
            await loadTreeData();
            return;
        }

        const nextGen = Math.max(0, currentGen + validStep);
        await patchPersonGeneration(pidKey, nextGen);
        await loadTreeData();
    } catch (err) {
        console.error('[movePersonGeneration]', err);
        alert('שגיאה בשינוי דור: ' + (err && err.message ? err.message : 'שגיאה לא ידועה'));
    }
}

async function setDirectGeneration(pid, val) {
    const person = findPersonByGenId(pid);
    const pidKey = normalizeGenId(person ? (person.person_id ?? person.id) : pid);
    if (!pidKey) return;

    try {
        let nextGen = null;
        if (val !== '' && val !== null && val !== undefined) {
            const parsed = Number(val);
            if (!Number.isFinite(parsed)) {
                alert('נא להזין מספר דור תקין');
                return;
            }
            nextGen = Math.max(0, Math.floor(parsed));
        }

        await patchPersonGeneration(pidKey, nextGen);
        const bioModal = document.getElementById('bioModal');
        if (bioModal) bioModal.style.display = 'none';
        await loadTreeData();
    } catch (err) {
        console.error('[setDirectGeneration]', err);
        alert('שגיאה בהגדרת דור ישיר: ' + (err && err.message ? err.message : 'שגיאה לא ידועה'));
    }
}

function openDisconnectModal() {
    const pid = contextTargetPersonId;
    closeGenContextMenu();
    const person = findPersonByGenId(pid);
    if (!person) return;

    const pidKey = normalizeGenId(person.person_id ?? person.id);
    const titleEl = document.getElementById('discTitle');
    if (titleEl) {
        titleEl.textContent = '✂️ ניתוק קשרים עבור: ' + getGenDisplayName(person);
    }

    const list = document.getElementById('discList');
    if (!list) return;
    list.innerHTML = '';

    (currentUnions || []).forEach(function (u) {
        if (!u) return;
        const p1Key = normalizeGenId(u.partner_1_id);
        const p2Key = normalizeGenId(u.partner_2_id);
        if (p1Key !== pidKey && p2Key !== pidKey) return;

        const otherId = p1Key === pidKey ? u.partner_2_id : u.partner_1_id;
        const other = findPersonByGenId(otherId);
        const unionId = normalizeGenId(u.union_id ?? u.id);
        if (other && unionId) {
            const statusIcon = u.union_status === 'divorced' ? '💔' : '💍';
            list.innerHTML +=
                '<div class="rel-row">' +
                '<span>' + statusIcon + ' זוגיות עם: <strong>' + getGenDisplayName(other) + '</strong></span>' +
                '<button type="button" onclick="removeUnion(' + JSON.stringify(unionId) + ')" style="background:#dc2626; padding:4px 10px; font-size:12px;">נתק</button>' +
                '</div>';
        }
    });

    (currentRelationships || []).forEach(function (r) {
        if (!r) return;
        const parentKey = normalizeGenId(r.parent_id);
        const childKey = normalizeGenId(r.child_id);
        if (childKey !== pidKey || !parentKey) return;

        const parent = findPersonByGenId(parentKey);
        if (parent) {
            const relId = normalizeGenId(r.relationship_id ?? r.id) || null;
            list.innerHTML +=
                '<div class="rel-row">' +
                '<span>⬆️ הורה: <strong>' + getGenDisplayName(parent) + '</strong></span>' +
                '<button type="button" onclick="removeRel(' + JSON.stringify(parentKey) + ', ' + JSON.stringify(pidKey) + ', ' + JSON.stringify(relId) + ')" style="background:#dc2626; padding:4px 10px; font-size:12px;">נתק</button>' +
                '</div>';
        }
    });

    (currentRelationships || []).forEach(function (r) {
        if (!r) return;
        const parentKey = normalizeGenId(r.parent_id);
        const childKey = normalizeGenId(r.child_id);
        if (parentKey !== pidKey || !childKey) return;

        const child = findPersonByGenId(childKey);
        if (child) {
            const relId = normalizeGenId(r.relationship_id ?? r.id) || null;
            list.innerHTML +=
                '<div class="rel-row">' +
                '<span>⬇️ ילד/ה: <strong>' + getGenDisplayName(child) + '</strong></span>' +
                '<button type="button" onclick="removeRel(' + JSON.stringify(pidKey) + ', ' + JSON.stringify(childKey) + ', ' + JSON.stringify(relId) + ')" style="background:#dc2626; padding:4px 10px; font-size:12px;">נתק</button>' +
                '</div>';
        }
    });

    if (!list.innerHTML) {
        list.innerHTML = '<p>אין קשרים מחוברים לאדם זה.</p>';
    }

    const modal = document.getElementById('disconnectModal');
    if (modal) modal.style.display = 'flex';
}

async function removeUnion(unionId) {
    const uid = normalizeGenId(unionId);
    if (!uid) return;

    try {
        const res = await fetch('/api/unions/' + encodeURIComponent(uid), { method: 'DELETE' });
        if (!res.ok) {
            const errData = await res.json().catch(function () { return {}; });
            throw new Error(errData.error || ('שגיאה בניתוק זוגיות (' + res.status + ')'));
        }
        const modal = document.getElementById('disconnectModal');
        if (modal) modal.style.display = 'none';
        await loadTreeData();
    } catch (err) {
        console.error('[removeUnion]', err);
        alert('שגיאה בניתוק הזוגיות: ' + (err && err.message ? err.message : 'שגיאה לא ידועה'));
    }
}

async function removeRel(parentId, childId, relationshipId) {
    const treeId = normalizeGenId(currentTreeId);
    const pKey = normalizeGenId(parentId);
    const cKey = normalizeGenId(childId);
    const relKey = normalizeGenId(relationshipId);

    try {
        let res = null;
        if (treeId && pKey && cKey) {
            res = await fetch('/api/trees/' + encodeURIComponent(treeId) + '/relationships', {
                method: 'DELETE',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ parent_id: pKey, child_id: cKey })
            });
        }

        if ((!res || res.status === 404) && relKey) {
            res = await fetch('/api/relationships/' + encodeURIComponent(relKey), {
                method: 'DELETE'
            });
        }

        if (!res) {
            throw new Error('חסרים מזהי קשר למחיקה');
        }

        if (!res.ok) {
            const errData = await res.json().catch(function () { return {}; });
            throw new Error(errData.error || ('שגיאה בניתוק קשר (' + res.status + ')'));
        }

        const modal = document.getElementById('disconnectModal');
        if (modal) modal.style.display = 'none';
        await loadTreeData();
    } catch (err) {
        console.error('[removeRel]', err);
        alert('שגיאה בניתוק הקשר: ' + (err && err.message ? err.message : 'שגיאה לא ידועה'));
    }
}
