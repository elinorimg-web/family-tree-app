let currentTreeId = null;
let editingPersonId = null;
let currentPeopleMap = {};
let currentRelationships = [];
let currentUnions = [];
let contextTargetPersonId = null;
let pendingRelation = null;

document.addEventListener('click', () => { document.getElementById('contextMenu').style.display = 'none'; });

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
    const res = await fetch('/api/trees');
    const trees = await res.json();
    const select = document.getElementById('treeSelect');
    select.innerHTML = '<option value="">-- בחרי אילן קיים --</option>';
    trees.forEach(t => {
        const opt = document.createElement('option');
        opt.value = t.tree_id; opt.textContent = t.title;
        select.appendChild(opt);
    });
    if (currentTreeId) select.value = currentTreeId;
}

async function createTree() {
    const email = document.getElementById('userEmail').value || 'admin@family.com';
    const title = document.getElementById('treeTitle').value;
    if (!title) return alert('נא להזין שם לאילן');
    const res = await fetch('/api/trees', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email, title }) });
    const tree = await res.json();
    currentTreeId = tree.tree_id;
    document.getElementById('treeTitle').value = '';
    await loadTrees(); loadTreeData();
}

async function deleteCurrentTree() {
    if (!currentTreeId) return;
    if (!confirm('למחוק לצמיתות את האילן הנבחר?')) return;
    await fetch('/api/trees/' + currentTreeId, { method: 'DELETE' });
    currentTreeId = null;
    document.getElementById('workspace').style.display = 'none';
    document.getElementById('btnDeleteTree').style.display = 'none';
    await loadTrees();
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
    document.getElementById('personFormBox').scrollIntoView({ behavior: 'smooth' });
}

function cancelEdit() {
    editingPersonId = null; pendingRelation = null;
    document.getElementById('existingPersonBox').style.display = 'none';
    ['firstName','lastName','maidenName','occupation','birthApprox','birthPlace','link1','link2','deathApprox','burialPlace','personNotes'].forEach(id => document.getElementById(id).value = '');
    document.getElementById('isDeceased').checked = false;
    document.getElementById('deathType').value = 'regular';
    document.getElementById('deathFieldContainer').style.display = 'none';
    document.getElementById('formTitle').textContent = '2. הוספת אדם לאילן';
    document.getElementById('btnAddPerson').textContent = '+ הוסף אדם לאילן';
    document.getElementById('btnAddPerson').style.background = '#1a56db';
    document.getElementById('btnCancelEdit').style.display = 'none';
}

async function deletePerson(personId) {
    const p = currentPeopleMap[personId];
    if (!p || !confirm('למחוק את "' + formatFullName(p) + '"?')) return;
    await fetch('/api/individuals/' + personId, { method: 'DELETE' });
    if (editingPersonId === personId) cancelEdit();
    loadTreeData();
}

async function loadTreeData() {
    const select = document.getElementById('treeSelect');
    currentTreeId = select.value;
    const deleteBtn = document.getElementById('btnDeleteTree');
    if (!currentTreeId) { document.getElementById('workspace').style.display = 'none'; deleteBtn.style.display = 'none'; return; }
    
    focusedPersonId = null;
    document.getElementById('btnResetFocus').style.display = 'none';
    document.getElementById('workspace').style.display = 'block';
    deleteBtn.style.display = 'inline-block';
    document.getElementById('printTreeTitle').textContent = '🌳 אילן יוחסין: ' + select.options[select.selectedIndex].text;

    const res = await fetch('/api/trees/' + currentTreeId + '/full');
    const data = await res.json();
    currentPeopleMap = {};
    currentRelationships
