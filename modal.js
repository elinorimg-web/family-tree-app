let modalTargetPersonId = null;
let isDeletingPerson = false;

function formatFullName(p) {
    if (!p) return '';
    const parts = [p.first_name, p.last_name].filter(Boolean);
    const full = parts.join(' ').trim();
    if (p.maiden_name) {
        return full + ' (' + p.maiden_name + ')';
    }
    return full;
}

async function deletePersonFromModal(personId) {
    if (isDeletingPerson) return;
    const pid = personId || modalTargetPersonId;
    if (!pid) return;

    const p = currentPeopleMap[pid];
    const displayName = p ? formatFullName(p) : ('רשומה #' + pid);
    const confirmed = window.confirm(
        'האם את בטוחה שברצונך למחוק את הרשומה "' + displayName + '"? פעולה זו אינה ניתנת לביטול.'
    );
    if (!confirmed) return;

    isDeletingPerson = true;
    const deleteBtn = document.getElementById('btnDeleteFromBio');
    if (deleteBtn) deleteBtn.disabled = true;

    try {
        const res = await fetch('/api/individuals/' + encodeURIComponent(pid), {
            method: 'DELETE'
        });

        let data = {};
        try {
            data = await res.json();
        } catch (_) {
            data = {};
        }

        if (!res.ok) {
            throw new Error(data.error || ('שגיאה במחיקת הרשומה (' + res.status + ')'));
        }

        if (window.activeSearchHighlightPersonId && String(window.activeSearchHighlightPersonId) === String(pid)) {
            window.activeSearchHighlightPersonId = null;
        }
        if (typeof editingPersonId !== 'undefined' && String(editingPersonId) === String(pid)) {
            if (typeof cancelEdit === 'function') {
                cancelEdit();
            }
        }
        if (modalTargetPersonId === pid) {
            modalTargetPersonId = null;
        }

        const bioModal = document.getElementById('bioModal');
        if (bioModal) {
            bioModal.style.display = 'none';
        }

        if (typeof loadTreeData === 'function') {
            await loadTreeData();
        } else if (typeof renderCurrentTree === 'function') {
            delete currentPeopleMap[pid];
            renderCurrentTree();
        }
    } catch (err) {
        console.error('שגיאה במחיקת אדם:', err);
        alert('לא ניתן היה למחוק את הרשומה: ' + (err && err.message ? err.message : 'שגיאה לא ידועה'));
    } finally {
        isDeletingPerson = false;
        if (deleteBtn) deleteBtn.disabled = false;
    }
}

function showPersonDetails(personId) {
    const p = currentPeopleMap[personId];
    if (!p) return;

    modalTargetPersonId = personId;
    document.getElementById('bioTitle').textContent = formatFullName(p);

    const lines = [];
    if (p.gender === 'male') lines.push('מין: זכר');
    else if (p.gender === 'female') lines.push('מין: נקבה');
    else lines.push('מין: לא ידוע');

    if (p.occupation) lines.push('עיסוק: ' + p.occupation);
    if (p.birth_date_approx) lines.push('לידה: ' + p.birth_date_approx);
    if (p.birth_place) lines.push('מקום לידה: ' + p.birth_place);

    if (p.is_living === false) {
        let deathLabel = 'נפטר/ה';
        if (p.death_type === 'holocaust') deathLabel = 'נספה בשואה הי״ד';
        else if (p.death_type === 'idf') deathLabel = 'חלל צה״ל ז״ל';
        else if (p.death_type === 'ww2_missing') deathLabel = 'יצא למלחמת העולם השנייה ולא חזר';
        lines.push('סטטוס: ' + deathLabel);
        if (p.death_date_approx) lines.push('פטירה: ' + p.death_date_approx);
        if (p.burial_place) lines.push('מקום קבורה: ' + p.burial_place);
    } else {
        lines.push('סטטוס: בחיים');
    }

    if (p.link_1) lines.push('קישור 1: ' + p.link_1);
    if (p.link_2) lines.push('קישור 2: ' + p.link_2);
    if (p.notes) lines.push('\nהערות וסיפור חיים:\n' + p.notes);

    document.getElementById('bioContent').textContent = lines.join('\n');

    const actionsEl = document.getElementById('bioActions');
    let deleteBtn = document.getElementById('btnDeleteFromBio');
    if (!deleteBtn && actionsEl) {
        deleteBtn = document.createElement('button');
        deleteBtn.type = 'button';
        deleteBtn.id = 'btnDeleteFromBio';
        deleteBtn.textContent = '🗑️ מחק רשומה';
        deleteBtn.style.background = '#dc2626';
        deleteBtn.style.marginRight = 'auto';
        actionsEl.insertBefore(deleteBtn, actionsEl.firstChild);
    }
    if (deleteBtn) {
        deleteBtn.disabled = isDeletingPerson;
        deleteBtn.onclick = function () {
            deletePersonFromModal(personId);
        };
    }

    const editBtn = document.getElementById('btnEditFromBio');
    if (editBtn) {
        editBtn.onclick = function () {
            document.getElementById('bioModal').style.display = 'none';
            if (typeof startEditPerson === 'function') {
                startEditPerson(personId);
            }
        };
    }

    document.getElementById('bioModal').style.display = 'flex';
}

function openDisconnectModal() {
    const personId = contextTargetPersonId;
    const p = currentPeopleMap[personId];
    if (!p) return;

    const modal = document.getElementById('disconnectModal');
    const titleEl = document.getElementById('discTitle');
    const listEl = document.getElementById('discList');
    if (!modal || !titleEl || !listEl) return;

    titleEl.textContent = 'ניתוק קשרים עבור: ' + formatFullName(p);
    listEl.innerHTML = '';

    const items = [];

    currentRelationships.forEach(r => {
        if (r.child_id === personId && currentPeopleMap[r.parent_id]) {
            items.push({
                label: 'הורה: ' + formatFullName(currentPeopleMap[r.parent_id]),
                onDisconnect: async () => {
                    await fetch('/api/trees/' + currentTreeId + '/relationships/' + r.relationship_id, { method: 'DELETE' });
                }
            });
        } else if (r.parent_id === personId && currentPeopleMap[r.child_id]) {
            items.push({
                label: 'ילד/ה: ' + formatFullName(currentPeopleMap[r.child_id]),
                onDisconnect: async () => {
                    await fetch('/api/trees/' + currentTreeId + '/relationships/' + r.relationship_id, { method: 'DELETE' });
                }
            });
        }
    });

    currentUnions.forEach(u => {
        const otherId = u.partner_1_id === personId ? u.partner_2_id : (u.partner_2_id === personId ? u.partner_1_id : null);
        if (otherId && currentPeopleMap[otherId]) {
            const statusText = u.union_status === 'divorced' ? 'גרוש/ה' : 'בן/בת זוג';
            items.push({
                label: statusText + ': ' + formatFullName(currentPeopleMap[otherId]),
                onDisconnect: async () => {
                    await fetch('/api/trees/' + currentTreeId + '/unions/' + u.union_id, { method: 'DELETE' });
                }
            });
        }
    });

    if (items.length === 0) {
        listEl.innerHTML = '<p style="color:#64748b;">אין קשרים פעילים לניתוק עבור אדם זה.</p>';
    } else {
        items.forEach(item => {
            const row = document.createElement('div');
            row.style.cssText = 'display:flex; justify-content:space-between; align-items:center; padding:8px; border-bottom:1px solid #e2e8f0; gap:10px;';
            const span = document.createElement('span');
            span.textContent = item.label;
            const btn = document.createElement('button');
            btn.type = 'button';
            btn.textContent = 'נתק';
            btn.style.background = '#dc2626';
            btn.onclick = async () => {
                await item.onDisconnect();
                modal.style.display = 'none';
                loadTreeData();
            };
            row.appendChild(span);
            row.appendChild(btn);
            listEl.appendChild(row);
        });
    }

    modal.style.display = 'flex';
}
