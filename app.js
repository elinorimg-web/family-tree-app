const DELETE_TREE_PASSWORD = '1234'; // שני כאן את הסיסמה הרצויה למחיקת אילן

let currentTreeId = null;
let editingPersonId = null;
let currentPeopleMap = {};
let currentRelationships = [];
let currentUnions = [];
let contextTargetPersonId = null;
let pendingRelation = null;

function syncEditingControls() {
    const deleteEditBtn = document.getElementById('btnDeleteEditingPerson');
    if (deleteEditBtn) {
        deleteEditBtn.style.display = editingPersonId ? 'inline-block' : 'none';
    }
}

document.addEventListener('click', () => {
    const ctx = document.getElementById('contextMenu');
    if (ctx) ctx.style.display = 'none';
});

document.getElementById('isDeceased').addEventListener('change', function() {
    document.getElementById('deathFieldContainer').style.display = this.checked ? 'block' : 'none';
    if (!this.checked) {
        document.getElementById('deathApprox').value = '';
        document.getElementById('burialPlace').value = '';
        document.getElementById('deathType').value = 'regular';
    }
});

function renderCurrentTree() {
    document.getElementById('treeDiagram').innerHTML = drawExactTree(currentPeopleMap, currentRelationships, currentUnions);
}

async function loadTrees() {
    try {
        const res = await fetch('/api/trees');
        const data = await res.json();
        if (!res.ok) {
            console.error('שגיאה בטעינת אילנות:', data);
            alert('שגיאה בטעינת רשימת האילנות: ' + (data.error || res.status));
            return;
        }
        const trees = Array.isArray(data) ? data : [];
        const select = document.getElementById('treeSelect');
        select.innerHTML = '<option value="">-- בחרי אילן קיים --</option>';
        trees.forEach(t => {
            const opt = document.createElement('option');
            opt.value = t.tree_id;
            opt.textContent = t.title;
            select.appendChild(opt);
        });
        if (currentTreeId) select.value = currentTreeId;
    } catch (err) {
        console.error('כשל בתקשורת מול /api/trees:', err);
        alert('לא ניתן להתחבר לשרת כדי לטעון את האילנות.');
    }
}

async function createTree() {
    const email = document.getElementById('userEmail').value || 'admin@family.com';
    const title = document.getElementById('treeTitle').value;
    if (!title) return alert('נא להזין שם לאילן');
    try {
        const res = await fetch('/api/trees', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ email, title })
        });
        const tree = await res.json();
        if (!res.ok) {
            alert('שגיאה ביצירת אילן: ' + (tree.error || res.status));
            return;
        }
        currentTreeId = tree.tree_id;
        document.getElementById('treeTitle').value = '';
        await loadTrees();
        await loadTreeData();
    } catch (err) {
        console.error('שגיאה ביצירת אילן:', err);
        alert('שגיאת תקשורת ביצירת האילן.');
    }
}

async function deleteCurrentTree() {
    if (!currentTreeId) return;

    const enteredPassword = prompt('למחיקת האילן לצמיתות, יש להקיש סיסמה:');
    if (enteredPassword === null) return;
    if (enteredPassword !== DELETE_TREE_PASSWORD) {
        return alert('סיסמה שגויה. המחיקה בוטלה.');
    }

    if (!confirm('למחוק לצמיתות את האילן הנבחר?')) return;

    const res = await fetch('/api/trees/' + currentTreeId, { method: 'DELETE' });
    if (!res.ok) {
        const errData = await res.json().catch(() => ({}));
        return alert('שגיאה במחיקת אילן: ' + (errData.error || res.status));
    }
    currentTreeId = null;
    document.getElementById('workspace').style.display = 'none';
    document.getElementById('btnDeleteTree').style.display = 'none';
    await loadTrees();
}

function resetFormFieldsOnly() {
    editingPersonId = null;
    document.getElementById('existingPersonBox').style.display = 'none';
    ['firstName','lastName','maidenName','occupation','birthApprox','birthPlace','link1','link2','deathApprox','burialPlace','personNotes'].forEach(id => {
        const el = document.getElementById(id);
        if (el) el.value = '';
    });
    document.getElementById('gender').value = 'male';
    document.getElementById('isDeceased').checked = false;
    document.getElementById('deathType').value = 'regular';
    document.getElementById('deathFieldContainer').style.display = 'none';
    document.getElementById('formTitle').textContent = '2. הוספת אדם לאילן';
    document.getElementById('btnAddPerson').textContent = '+ הוסף אדם לאילן';
    document.getElementById('btnAddPerson').style.background = '#1a56db';
    document.getElementById('btnCancelEdit').style.display = 'none';
    syncEditingControls();
}

function startEditPerson(personId) {
    const p = currentPeopleMap[personId];
    if (!p) return;
    cancelEdit();
    editingPersonId = personId;
    document.getElementById('firstName').value = p.first_name || '';
    document.getElementById('lastName').value = p.last_name || '';
    document.getElementById('maidenName').value = p.maiden_name || '';
    document.getElementById('gender').value = p.gender || 'unknown';
    document.getElementById('occupation').value = p.occupation || '';
    document.getElementById('birthApprox').value = p.birth_date_approx || '';
    document.getElementById('birthPlace').value = p.birth_place || '';
    const isDeceased = p.is_living === false;
    document.getElementById('isDeceased').checked = isDeceased;
    document.getElementById('deathFieldContainer').style.display = isDeceased ? 'block' : 'none';
    document.getElementById('deathType').value = p.death_type || 'regular';
    document.getElementById('deathApprox').value = p.death_date_approx || '';
    document.getElementById('burialPlace').value = p.burial_place || '';
    document.getElementById('link1').value = p.link_1 || '';
    document.getElementById('link2').value = p.link_2 || '';
    document.getElementById('personNotes').value = p.notes || '';
    document.getElementById('formTitle').textContent = '✏️ עריכת: ' + formatFullName(p);
    document.getElementById('btnAddPerson').textContent = '💾 שמור שינויים';
    document.getElementById('btnAddPerson').style.background = '#059669';
    document.getElementById('btnCancelEdit').style.display = 'inline-block';
    syncEditingControls();
    document.getElementById('personFormBox').scrollIntoView({ behavior: 'smooth' });
}

function cancelEdit() {
    pendingRelation = null;
    resetFormFieldsOnly();
}

async function deletePerson(personId) {
    const p = currentPeopleMap[personId];
    if (!p || !confirm('למחוק את "' + formatFullName(p) + '"?')) return;
    const res = await fetch('/api/individuals/' + personId, { method: 'DELETE' });
    if (!res.ok) {
        const errData = await res.json().catch(() => ({}));
        return alert('שגיאה במחיקת אדם: ' + (errData.error || res.status));
    }
    if (editingPersonId === personId) cancelEdit();
    loadTreeData();
}

async function loadTreeData() {
    const select = document.getElementById('treeSelect');
    currentTreeId = select.value;
    const deleteBtn = document.getElementById('btnDeleteTree');
    if (!currentTreeId) {
        document.getElementById('workspace').style.display = 'none';
        deleteBtn.style.display = 'none';
        return;
    }

    focusedPersonId = null;
    document.getElementById('btnResetFocus').style.display = 'none';
    document.getElementById('workspace').style.display = 'block';
    deleteBtn.style.display = 'inline-block';
    document.getElementById('printTreeTitle').textContent = '🌳 אילן יוחסין: ' + select.options[select.selectedIndex].text;

    try {
        const res = await fetch('/api/trees/' + currentTreeId + '/full');
        const data = await res.json();
        if (!res.ok) {
            alert('שגיאה בטעינת נתוני האילן: ' + (data.error || res.status));
            return;
        }
        currentPeopleMap = {};
        currentRelationships = Array.isArray(data.relationships) ? data.relationships : [];
        currentUnions = Array.isArray(data.unions) ? data.unions : [];
        (Array.isArray(data.people) ? data.people : []).forEach(p => {
            currentPeopleMap[p.person_id] = p;
        });
        renderCurrentTree();
    } catch (err) {
        console.error('שגיאה בטעינת נתוני האילן:', err);
        alert('שגיאת תקשורת בעת טעינת האילן.');
    }
}

async function savePerson() {
    const activeRelation = pendingRelation ? { ...pendingRelation } : null;
    const activeEditId = editingPersonId;

    const isDeceased = document.getElementById('isDeceased').checked;
    const body = {
        first_name: document.getElementById('firstName').value,
        last_name: document.getElementById('lastName').value,
        maiden_name: document.getElementById('maidenName').value,
        gender: document.getElementById('gender').value,
        occupation: document.getElementById('occupation').value,
        birth_date_approx: document.getElementById('birthApprox').value,
        birth_place: document.getElementById('birthPlace').value,
        is_living: !isDeceased,
        death_type: isDeceased ? document.getElementById('deathType').value : 'regular',
        death_date_approx: isDeceased ? document.getElementById('deathApprox').value : null,
        burial_place: isDeceased ? document.getElementById('burialPlace').value : null,
        link_1: document.getElementById('link1').value,
        link_2: document.getElementById('link2').value,
        notes: document.getElementById('personNotes').value
    };

    if (!body.first_name) return alert('חובה להזין שם פרטי');

    const url = activeEditId
        ? '/api/individuals/' + activeEditId
        : '/api/trees/' + currentTreeId + '/individuals';

    const res = await fetch(url, {
        method: activeEditId ? 'PUT' : 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body)
    });

    const savedData = await res.json().catch(() => ({}));
    if (!res.ok) {
        return alert('שגיאה בשמירת האדם: ' + (savedData.error || res.status));
    }

    const savedPerson = savedData.person || savedData.individual || savedData;
    const newPersonId = savedPerson.person_id || savedPerson.id || activeEditId;

    if (activeRelation && newPersonId) {
        if (typeof applyRelationBetween === 'function') {
            await applyRelationBetween(activeRelation.type, activeRelation.targetId, newPersonId);
        }
    }

    cancelEdit();
    await loadTreeData();
}

document.getElementById('treeSelect').addEventListener('change', () => { cancelEdit(); loadTreeData(); });
document.getElementById('btnCreateTree').addEventListener('click', createTree);
document.getElementById('btnDeleteTree').addEventListener('click', deleteCurrentTree);
document.getElementById('btnAddPerson').addEventListener('click', savePerson);
document.getElementById('btnLinkExisting').addEventListener('click', linkExistingPerson);
document.getElementById('btnCancelEdit').addEventListener('click', cancelEdit);
syncEditingControls();
loadTrees();
