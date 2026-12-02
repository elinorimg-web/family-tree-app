function normalizeGenId(id) {
    if (id === null || id === undefined || id === '') return null;
    return String(id).trim();
}

function findPersonByGenId(id) {
    const key = normalizeGenId(id);
    if (!key || !currentPeopleMap) return null;
    return currentPeopleMap[key] || currentPeopleMap[id] || null;
}

function getGenDisplayName(person) {
    if (!person) return '';
    if (typeof formatFullName === 'function') {
        const formatted = formatFullName(person);
        if (formatted) return formatted;
    }
    return [person.first_name, person.last_name].filter(Boolean).join(' ').trim();
}

async function patchPersonGeneration(personId, manualGen) {
    const res = await fetch('/api/individuals/' + encodeURIComponent(personId) + '/gen', {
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

    for (const other of allPeople) {
        if (!other || other.person_id === undefined || other.person_id === null) continue;
        const otherKey = normalizeGenId(other.person_id);
        if (otherKey === topKey) continue;

        const otherG =
            lastComputedGen && lastComputedGen[otherKey] !== undefined
                ? lastComputedGen[otherKey]
                : (lastComputedGen && lastComputedGen[other.person_id] !== undefined
                    ? lastComputedGen[other.person_id]
                    : 0);

        tasks.push(patchPersonGeneration(other.person_id, otherG + 1));
    }

    if (topPersonId !== null && topPersonId !== undefined && topPersonId !== '') {
        tasks.push(patchPersonGeneration(topPersonId, 0));
    }

    await Promise.all(tasks);
}

async function movePersonGeneration(delta) {
    const pid = contextTargetPersonId;
    if (!findPersonByGenId(pid)) return;

    const pidKey = normalizeGenId(pid);

    try {
        if (delta === 0) {
            await patchPersonGeneration(pid, null);
            await loadTreeData();
            return;
        }

        const currentGen =
            lastComputedGen && lastComputedGen[pidKey] !== undefined
                ? lastComputedGen[pidKey]
                : (lastComputedGen && lastComputedGen[pid] !== undefined
                    ? lastComputedGen[pid]
                    : 0);

        if (delta < 0 && currentGen === 0) {
            await shiftAllDownExcept(pid);
            await loadTreeData();
            return;
        }

        await patchPersonGeneration(pid, Math.max(0, currentGen + delta));
        await loadTreeData();
    } catch (err) {
        console.error('[movePersonGeneration]', err);
        alert('שגיאה בשינוי דור: ' + (err && err.message ? err.message : 'שגיאה לא ידועה'));
    }
}

async function setDirectGeneration(pid, val) {
    try {
        const nextGen = (val === '' || val === null || val === undefined) ? null : Number(val);
        await patchPersonGeneration(pid, nextGen);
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
    const person = findPersonByGenId(pid);
    if (!person) return;

    const pidKey = normalizeGenId(pid);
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
        if (other) {
            const statusIcon = u.union_status === 'divorced' ? '💔' : '💍';
            list.innerHTML +=
                '<div class="rel-row"><span>' + statusIcon + ' זוגיות עם: <strong>' + getGenDisplayName(other) + '</strong></span>' +
                '<button type="button" onclick="removeUnion(' + JSON.stringify(u.union_id) + ')" style="background:#dc2626; padding:4px 10px; font-size:12px;">נתק</button></div>';
        }
    });

    (currentRelationships || []).forEach(function (r) {
        if (!r) return;
        if (normalizeGenId(r.child_id) !== pidKey) return;

        const parent = findPersonByGenId(r.parent_id);
        if (parent) {
            list.innerHTML +=
                '<div class="rel-row"><span>⬆️ הורה: <strong>' + getGenDisplayName(parent) + '</strong></span>' +
                '<button type="button" onclick="removeRel(' + JSON.stringify(r.parent_id) + ', ' + JSON.stringify(pid) + ', ' + JSON.stringify(r.relationship_id || null) + ')" style="background:#dc2626; padding:4px 10px; font-size:12px;">נתק</button></div>';
        }
    });

    (currentRelationships || []).forEach(function (r) {
        if (!r) return;
        if (normalizeGenId(r.parent_id) !== pidKey) return;

        const child = findPersonByGenId(r.child_id);
        if (child) {
            list.innerHTML +=
                '<div class="rel-row"><span>⬇️ ילד/ה: <strong>' + getGenDisplayName(child) + '</strong></span>' +
                '<button type="button" onclick="removeRel(' + JSON.stringify(pid) + ', ' + JSON.stringify(r.child_id) + ', ' + JSON.stringify(r.relationship_id || null) + ')" style="background:#dc2626; padding:4px 10px; font-size:12px;">נתק</button></div>';
        }
    });

    if (!list.innerHTML) {
        list.innerHTML = '<p>אין קשרים מחוברים לאדם זה.</p>';
    }

    const modal = document.getElementById('disconnectModal');
    if (modal) modal.style.display = 'flex';
}

async function removeUnion(unionId) {
    try {
        const res = await fetch('/api/unions/' + encodeURIComponent(unionId), { method: 'DELETE' });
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
    try {
        let res = await fetch('/api/trees/' + encodeURIComponent(currentTreeId) + '/relationships', {
            method: 'DELETE',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ parent_id: parentId, child_id: childId })
        });

        if (res.status === 404 && relationshipId) {
            res = await fetch('/api/relationships/' + encodeURIComponent(relationshipId), {
                method: 'DELETE'
            });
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
