function normalizeGenId(val) {
    if (val === undefined || val === null) return '';
    return String(val).trim();
}

function getGenPersonName(person) {
    if (!person) return '';
    if (typeof formatFullName === 'function') {
        return formatFullName(person);
    }
    return [person.first_name, person.last_name].filter(Boolean).join(' ').trim() || 'ללא שם';
}

function closeGenContextMenu() {
    const menu = document.getElementById('contextMenu');
    if (menu) menu.style.display = 'none';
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
    const topId = normalizeGenId(topPersonId);
    const allPeople = Object.values(currentPeopleMap || {});

    for (const other of allPeople) {
        const otherId = normalizeGenId(other && (other.person_id ?? other.id));
        if (!otherId || otherId === topId) continue;

        const otherG = lastComputedGen[otherId] !== undefined ? Number(lastComputedGen[otherId]) : 0;
        const baseGen = Number.isFinite(otherG) ? otherG : 0;
        await patchPersonGeneration(otherId, baseGen + 1);
    }

    if (topId) {
        await patchPersonGeneration(topId, 0);
    }
}

async function movePersonGeneration(delta) {
    const pid = normalizeGenId(contextTargetPersonId);
    closeGenContextMenu();
    if (!pid || !currentPeopleMap || !currentPeopleMap[pid]) return;

    try {
        if (delta === 0) {
            await patchPersonGeneration(pid, null);
            await loadTreeData();
            return;
        }

        const currentGenRaw = lastComputedGen[pid] !== undefined ? Number(lastComputedGen[pid]) : 0;
        const currentGen = Number.isFinite(currentGenRaw) ? currentGenRaw : 0;

        if (delta < 0 && currentGen === 0) {
            await shiftAllDownExcept(pid);
            await loadTreeData();
            return;
        }

        const nextGen = Math.max(0, currentGen + Number(delta || 0));
        await patchPersonGeneration(pid, nextGen);
        await loadTreeData();
    } catch (err) {
        console.error('[movePersonGeneration]', err);
        alert('שגיאה בשינוי דור: ' + (err && err.message ? err.message : 'שגיאה לא ידועה'));
    }
}

async function setDirectGeneration(personId, val) {
    const pid = normalizeGenId(personId);
    if (!pid) return;

    try {
        const parsedVal = (val === '' || val === null || val === undefined) ? null : Number(val);
        if (parsedVal !== null && !Number.isFinite(parsedVal)) {
            alert('נא להזין מספר דור תקין');
            return;
        }

        await patchPersonGeneration(pid, parsedVal);
        const bioModal = document.getElementById('bioModal');
        if (bioModal) bioModal.style.display = 'none';
        await loadTreeData();
    } catch (err) {
        console.error('[setDirectGeneration]', err);
        alert('שגיאה בהגדרת דור ישיר: ' + (err && err.message ? err.message : 'שגיאה לא ידועה'));
    }
}

function openDisconnectModal() {
    const pid = normalizeGenId(contextTargetPersonId);
    closeGenContextMenu();
    const person = currentPeopleMap && currentPeopleMap[pid];
    if (!person) return;

    const titleEl = document.getElementById('discTitle');
    if (titleEl) {
        titleEl.textContent = '✂️ ניתוק קשרים עבור: ' + getGenPersonName(person);
    }

    const list = document.getElementById('discList');
    if (!list) return;
    list.innerHTML = '';

    (currentUnions || []).forEach(function (u) {
        const p1 = normalizeGenId(u.partner_1_id);
        const p2 = normalizeGenId(u.partner_2_id);
        if (p1 !== pid && p2 !== pid) return;

        const otherId = p1 === pid ? p2 : p1;
        const other = currentPeopleMap[otherId];
        const unionId = normalizeGenId(u.union_id ?? u.id);
        if (other && unionId) {
            list.innerHTML +=
                '<div class="rel-row">' +
                '<span>💍/💔 זוגיות עם: <strong>' + getGenPersonName(other) + '</strong></span>' +
                '<button type="button" onclick="removeUnion(\'' + unionId.replace(/'/g, "\\'") + '\')" style="background:#dc2626; padding:4px 10px; font-size:12px;">נתק</button>' +
                '</div>';
        }
    });

    (currentRelationships || []).forEach(function (r) {
        const parentId = normalizeGenId(r.parent_id);
        const childId = normalizeGenId(r.child_id);
        if (childId !== pid) return;

        const parent = currentPeopleMap[parentId];
        if (parent) {
            list.innerHTML +=
                '<div class="rel-row">' +
                '<span>⬆️ הורה: <strong>' + getGenPersonName(parent) + '</strong></span>' +
                '<button type="button" onclick="removeRel(\'' + parentId.replace(/'/g, "\\'") + '\', \'' + pid.replace(/'/g, "\\'") + '\')" style="background:#dc2626; padding:4px 10px; font-size:12px;">נתק</button>' +
                '</div>';
        }
    });

    (currentRelationships || []).forEach(function (r) {
        const parentId = normalizeGenId(r.parent_id);
        const childId = normalizeGenId(r.child_id);
        if (parentId !== pid) return;

        const child = currentPeopleMap[childId];
        if (child) {
            list.innerHTML +=
                '<div class="rel-row">' +
                '<span>⬇️ ילד/ה: <strong>' + getGenPersonName(child) + '</strong></span>' +
                '<button type="button" onclick="removeRel(\'' + pid.replace(/'/g, "\\'") + '\', \'' + childId.replace(/'/g, "\\'") + '\')" style="background:#dc2626; padding:4px 10px; font-size:12px;">נתק</button>' +
                '</div>';
        }
    });

    if (!list.innerHTML) {
        list.innerHTML = '<p>אין קשרים מחוברים לאדם זה.</p>';
    }

    const discModal = document.getElementById('disconnectModal');
    if (discModal) discModal.style.display = 'flex';
}

async function removeUnion(unionId) {
    const uid = normalizeGenId(unionId);
    if (!uid) return;

    try {
        const res = await fetch('/api/unions/' + encodeURIComponent(uid), {
            method: 'DELETE'
        });
        if (!res.ok) {
            const errData = await res.json().catch(function () { return {}; });
            throw new Error(errData.error || ('שגיאה בניתוק זוגיות (' + res.status + ')'));
        }

        const discModal = document.getElementById('disconnectModal');
        if (discModal) discModal.style.display = 'none';
        await loadTreeData();
    } catch (err) {
        console.error('[removeUnion]', err);
        alert('שגיאה בניתוק זוגיות: ' + (err && err.message ? err.message : 'שגיאה לא ידועה'));
    }
}

async function removeRel(parentId, childId) {
    const treeId = normalizeGenId(currentTreeId);
    const pid = normalizeGenId(parentId);
    const cid = normalizeGenId(childId);
    if (!treeId || !pid || !cid) return;

    try {
        const res = await fetch('/api/trees/' + encodeURIComponent(treeId) + '/relationships', {
            method: 'DELETE',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ parent_id: pid, child_id: cid })
        });
        if (!res.ok) {
            const errData = await res.json().catch(function () { return {}; });
            throw new Error(errData.error || ('שגיאה בניתוק קשר (' + res.status + ')'));
        }

        const discModal = document.getElementById('disconnectModal');
        if (discModal) discModal.style.display = 'none';
        await loadTreeData();
    } catch (err) {
        console.error('[removeRel]', err);
        alert('שגיאה בניתוק קשר: ' + (err && err.message ? err.message : 'שגיאה לא ידועה'));
    }
}
