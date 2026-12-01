let currentTreeId = null;
let currentPeopleMap = {};
let currentRelationships = [];
let currentUnions = [];
let lastComputedGen = {};
let pendingRelation = null;
let contextTargetPersonId = null;
window.activeSearchHighlightPersonId = null;
window.editingPersonId = null;
let isSavingPerson = false;

function pickFirstDefined(obj, keys) {
    if (!obj || typeof obj !== 'object') return '';
    for (let i = 0; i < keys.length; i++) {
        const k = keys[i];
        if (obj[k] !== undefined && obj[k] !== null) {
            return String(obj[k]);
        }
    }
    return '';
}

function normalizeSearchText(value) {
    const raw = (value !== undefined && value !== null) ? String(value) : '';
    return raw
        .replace(/["'״׳]/g, '')
        .trim()
        .toLowerCase();
}

function getPersonSearchFields(person) {
    if (!person || typeof person !== 'object') {
        return {
            firstName: '',
            lastName: '',
            maidenName: ''
        };
    }

    const firstName = pickFirstDefined(person, ['first_name', 'firstName', 'given_name']);
    const lastName = pickFirstDefined(person, ['last_name', 'lastName', 'surname']);
    const maidenName = pickFirstDefined(person, [
        'maiden_name',
        'maidenName',
        'birth_name',
        'birthName',
        'married_last_name'
    ]);

    return {
        firstName: firstName,
        lastName: lastName,
        maidenName: maidenName
    };
}

function matchPersonByNameQuery(person, query) {
    const q = normalizeSearchText(query);
    if (!q || !person) return false;

    const fields = getPersonSearchFields(person);
    const fullCombo = fields.firstName + ' ' + fields.lastName + ' ' + fields.maidenName;

    const candidates = [
        fields.firstName,
        fields.lastName,
        fields.maidenName,
        fullCombo
    ].map(normalizeSearchText);

    return candidates.some(function (field) {
        return field.indexOf(q) !== -1;
    });
}

function searchLoadedPeople(query, limit) {
    const maxResults = (typeof limit === 'number' && limit > 0) ? limit : 25;
    const q = normalizeSearchText(query);
    if (!q) return [];

    const peopleList = Object.values(currentPeopleMap || {});
    const matches = [];

    for (let i = 0; i < peopleList.length; i++) {
        const person = peopleList[i];
        if (!person) continue;
        if (matchPersonByNameQuery(person, q)) {
            const fields = getPersonSearchFields(person);
            const resolvedTreeId = (person.tree_id !== undefined && person.tree_id !== null)
                ? person.tree_id
                : currentTreeId;

            matches.push({
                person_id: person.person_id,
                tree_id: resolvedTreeId,
                first_name: fields.firstName,
                last_name: fields.lastName,
                maiden_name: fields.maidenName,
                raw: person,
                source: 'current_tree'
            });

            if (matches.length >= maxResults) break;
        }
    }

    return matches;
}

async function searchAllTreesRemote(query, limit, signal) {
    const maxResults = (typeof limit === 'number' && limit > 0) ? limit : 25;
    const q = (query !== undefined && query !== null) ? String(query).trim() : '';
    if (!q) return [];

    const params = new URLSearchParams({
        q: q,
        fields: 'first_name,last_name,maiden_name',
        limit: String(maxResults)
    });

    const fetchOptions = { cache: 'no-store' };
    if (signal) {
        fetchOptions.signal = signal;
    }

    let res = await fetch('/api/people/search?' + params.toString(), fetchOptions);
    if (res.status === 404) {
        res = await fetch('/api/search?q=' + encodeURIComponent(q) + '&limit=' + encodeURIComponent(maxResults), fetchOptions);
    }

    if (res.status === 404) {
        return [];
    }

    if (!res.ok) {
        throw new Error('שגיאה בחיפוש רשומות (' + res.status + ')');
    }

    const data = await res.json();
    let list = [];
    if (Array.isArray(data)) {
        list = data;
    } else if (data && Array.isArray(data.results)) {
        list = data.results;
    }

    return list.map(function (item) {
        const fields = getPersonSearchFields(item);
        const personId = (item.person_id !== undefined && item.person_id !== null) ? item.person_id : item.id;
        let treeId = null;
        if (item.tree_id !== undefined && item.tree_id !== null) {
            treeId = item.tree_id;
        } else if (item.treeId !== undefined && item.treeId !== null) {
            treeId = item.treeId;
        }

        return {
            person_id: personId,
            tree_id: treeId,
            first_name: fields.firstName,
            last_name: fields.lastName,
            maiden_name: fields.maidenName,
            raw: item,
            source: 'server'
        };
    });
}

function mergeSearchResults(localList, remoteList, limit) {
    const maxResults = (typeof limit === 'number' && limit > 0) ? limit : 25;
    const seen = new Set();
    const combined = [];
    const allItems = [].concat(localList || [], remoteList || []);

    for (let i = 0; i < allItems.length; i++) {
        const item = allItems[i];
        if (!item || item.person_id === undefined || item.person_id === null) continue;
        const treePart = (item.tree_id !== undefined && item.tree_id !== null) ? String(item.tree_id) : '';
        const key = treePart + '::' + String(item.person_id);
        if (seen.has(key)) continue;
        seen.add(key);
        combined.push(item);
        if (combined.length >= maxResults) break;
    }

    return combined;
}

async function selectSearchResult(item) {
    if (!item || item.person_id === undefined || item.person_id === null) return;

    const targetPersonId = String(item.person_id);
    let targetTreeId = null;
    if (item.tree_id !== undefined && item.tree_id !== null && String(item.tree_id) !== '') {
        targetTreeId = String(item.tree_id);
    } else if (currentTreeId !== undefined && currentTreeId !== null && String(currentTreeId) !== '') {
        targetTreeId = String(currentTreeId);
    }

    if (targetTreeId && String(currentTreeId) !== targetTreeId) {
        currentTreeId = targetTreeId;
        const selectEl = document.getElementById('treeSelect');
        if (selectEl) {
            selectEl.value = targetTreeId;
        }
        await loadTreeData();
    } else if (!currentPeopleMap[targetPersonId] && currentTreeId) {
        await loadTreeData();
    }

    if (typeof focusOnPersonCard === 'function') {
        focusOnPersonCard(targetPersonId);
    }
}

async function loadTreesList(selectedId) {
    const selectEl = document.getElementById('treeSelect');
    if (!selectEl) return;

    try {
        const res = await fetch('/api/trees', { cache: 'no-store' });
        const trees = await res.json();
        if (!res.ok || !Array.isArray(trees)) return;

        selectEl.innerHTML = '<option value="">-- בחרי אילן קיים --</option>';
        trees.forEach(function (tree) {
            const opt = document.createElement('option');
            opt.value = tree.tree_id;
            opt.textContent = tree.title || ('אילן #' + tree.tree_id);
            selectEl.appendChild(opt);
        });

        if (selectedId && trees.some(function (t) { return String(t.tree_id) === String(selectedId); })) {
            selectEl.value = String(selectedId);
            currentTreeId = String(selectedId);
            await loadTreeData();
        } else if (trees.length > 0 && !currentTreeId) {
            selectEl.value = String(trees[0].tree_id);
            currentTreeId = String(trees[0].tree_id);
            await loadTreeData();
        }
    } catch (err) {
        console.error('שגיאה בטעינת רשימת האילנות:', err);
    }
}

async function createNewTree() {
    const emailEl = document.getElementById('userEmail');
    const titleEl = document.getElementById('treeTitle');
    const title = titleEl ? titleEl.value.trim() : '';
    const email = emailEl ? emailEl.value.trim() : '';

    if (!title) {
        alert('נא להזין שם לאילן החדש');
        return;
    }

    try {
        const res = await fetch('/api/trees', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                email: email || 'user@example.com',
                title: title
            })
        });
        const data = await res.json();
        if (!res.ok) {
            throw new Error(data.error || ('שגיאה ביצירת אילן (' + res.status + ')'));
        }

        if (titleEl) titleEl.value = '';
        await loadTreesList(data.tree_id);
    } catch (err) {
        console.error('שגיאה ביצירת אילן:', err);
        alert('לא ניתן ליצור אילן חדש: ' + (err && err.message ? err.message : 'שגיאה לא ידועה'));
    }
}

async function deleteCurrentTree() {
    if (!currentTreeId) return;
    const confirmed = window.confirm('האם למחוק את האילן הנוכחי וכל הרשומות שבו? פעולה זו אינה ניתנת לביטול.');
    if (!confirmed) return;

    try {
        const res = await fetch('/api/trees/' + encodeURIComponent(currentTreeId), {
            method: 'DELETE'
        });
        const data = await res.json();
        if (!res.ok) {
            throw new Error(data.error || ('שגיאה במחיקת האילן (' + res.status + ')'));
        }

        currentTreeId = null;
        currentPeopleMap = {};
        currentRelationships = [];
        currentUnions = [];
        const workspaceEl = document.getElementById('workspace');
        if (workspaceEl) workspaceEl.style.display = 'none';
        const delBtn = document.getElementById('btnDeleteTree');
        if (delBtn) delBtn.style.display = 'none';

        await loadTreesList();
    } catch (err) {
        console.error('שגיאה במחיקת אילן:', err);
        alert('לא ניתן למחוק את האילן: ' + (err && err.message ? err.message : 'שגיאה לא ידועה'));
    }
}

function getPersonFormPayload() {
    const firstName = (document.getElementById('firstName')?.value || '').trim();
    const lastName = (document.getElementById('lastName')?.value || '').trim();
    const maidenName = (document.getElementById('maidenName')?.value || '').trim();
    const gender = document.getElementById('gender')?.value || 'unknown';
    const occupation = (document.getElementById('occupation')?.value || '').trim();
    const birthDateApprox = (document.getElementById('birthApprox')?.value || '').trim();
    const birthPlace = (document.getElementById('birthPlace')?.value || '').trim();
    const isDeceased = Boolean(document.getElementById('isDeceased')?.checked);
    const deathType = document.getElementById('deathType')?.value || 'regular';
    const deathDateApprox = (document.getElementById('deathApprox')?.value || '').trim();
    const burialPlace = (document.getElementById('burialPlace')?.value || '').trim();
    const link1 = (document.getElementById('link1')?.value || '').trim();
    const link2 = (document.getElementById('link2')?.value || '').trim();
    const notes = (document.getElementById('personNotes')?.value || '').trim();

    return {
        first_name: firstName,
        last_name: lastName || null,
        maiden_name: maidenName || null,
        gender: gender,
        occupation: occupation || null,
        birth_date_approx: birthDateApprox || null,
        birth_place: birthPlace || null,
        is_living: !isDeceased,
        death_type: isDeceased ? deathType : 'regular',
        death_date_approx: isDeceased ? (deathDateApprox || null) : null,
        burial_place: isDeceased ? (burialPlace || null) : null,
        link_1: link1 || null,
        link_2: link2 || null,
        notes: notes || null
    };
}

function resetPersonForm() {
    window.editingPersonId = null;
    pendingRelation = null;

    const idsToClear = [
        'firstName', 'lastName', 'maidenName', 'occupation',
        'birthApprox', 'birthPlace', 'deathApprox', 'burialPlace',
        'link1', 'link2', 'personNotes'
    ];
    idsToClear.forEach(function (id) {
        const el = document.getElementById(id);
        if (el) el.value = '';
    });

    const genderEl = document.getElementById('gender');
    if (genderEl) genderEl.value = 'male';

    const deceasedEl = document.getElementById('isDeceased');
    if (deceasedEl) deceasedEl.checked = false;

    const deathContainer = document.getElementById('deathFieldContainer');
    if (deathContainer) deathContainer.style.display = 'none';

    const deathTypeEl = document.getElementById('deathType');
    if (deathTypeEl) deathTypeEl.value = 'regular';

    const existingBox = document.getElementById('existingPersonBox');
    if (existingBox) existingBox.style.display = 'none';

    const formTitle = document.getElementById('formTitle');
    if (formTitle) formTitle.textContent = '2. הוספת אדם לאילן';

    const addBtn = document.getElementById('btnAddPerson');
    if (addBtn) {
        addBtn.textContent = '+ הוסף אדם לאילן';
        addBtn.style.background = '';
    }

    const cancelBtn = document.getElementById('btnCancelEdit');
    if (cancelBtn) cancelBtn.style.display = 'none';

    const delEditBtn = document.getElementById('btnDeleteEditingPerson');
    if (delEditBtn) delEditBtn.style.display = 'none';
}

function cancelEdit() {
    resetPersonForm();
}

function startEditPerson(personId) {
    const p = currentPeopleMap[String(personId)];
    if (!p) return;

    window.editingPersonId = String(personId);
    pendingRelation = null;

    const setVal = function (id, val) {
        const el = document.getElementById(id);
        if (el) el.value = val ?? '';
    };

    setVal('firstName', p.first_name);
    setVal('lastName', p.last_name);
    setVal('maidenName', p.maiden_name);
    setVal('gender', p.gender || 'unknown');
    setVal('occupation', p.occupation);
    setVal('birthApprox', p.birth_date_approx);
    setVal('birthPlace', p.birth_place);
    setVal('deathType', p.death_type || 'regular');
    setVal('deathApprox', p.death_date_approx);
    setVal('burialPlace', p.burial_place);
    setVal('link1', p.link_1);
    setVal('link2', p.link_2);
    setVal('personNotes', p.notes);

    const isDec = p.is_living === false;
    const decCheckbox = document.getElementById('isDeceased');
    if (decCheckbox) decCheckbox.checked = isDec;

    const deathContainer = document.getElementById('deathFieldContainer');
    if (deathContainer) deathContainer.style.display = isDec ? 'block' : 'none';

    const formTitle = document.getElementById('formTitle');
    if (formTitle) formTitle.textContent = 'עריכת: ' + (typeof formatFullName === 'function' ? formatFullName(p) : (p.first_name || ''));

    const addBtn = document.getElementById('btnAddPerson');
    if (addBtn) addBtn.textContent = '💾 שמור שינויים';

    const cancelBtn = document.getElementById('btnCancelEdit');
    if (cancelBtn) cancelBtn.style.display = 'inline-block';

    const delEditBtn = document.getElementById('btnDeleteEditingPerson');
    if (delEditBtn) delEditBtn.style.display = 'inline-block';

    const formBox = document.getElementById('personFormBox');
    if (formBox) formBox.scrollIntoView({ behavior: 'smooth' });
}

async function attachPendingRelation(newPersonId, relInfo) {
    if (!relInfo || !relInfo.type || !relInfo.targetId || !currentTreeId) return false;

    if (typeof applyRelationBetween === 'function') {
        return await applyRelationBetween(relInfo.type, relInfo.targetId, newPersonId);
    }

    const relType = relInfo.type;
    const targetId = relInfo.targetId;

    if (relType === 'spouse_married' || relType === 'spouse_divorced') {
        const unionStatus = relType === 'spouse_divorced' ? 'divorced' : 'married';
        const unionRes = await fetch('/api/trees/' + encodeURIComponent(currentTreeId) + '/unions', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                partner_1_id: targetId,
                partner_2_id: newPersonId,
                union_status: unionStatus
            })
        });
        if (!unionRes.ok) {
            const errData = await unionRes.json().catch(function () { return {}; });
            throw new Error(errData.error || 'שגיאה ביצירת קשר זוגיות');
        }
        return true;
    }

    let parentId = null;
    let childId = null;

    if (relType === 'father' || relType === 'mother') {
        parentId = newPersonId;
        childId = targetId;
    } else if (relType === 'son' || relType === 'daughter' || relType === 'child') {
        parentId = targetId;
        childId = newPersonId;
    } else if (relType === 'brother' || relType === 'sister') {
        const parentRel = (currentRelationships || []).find(function (r) {
            return String(r.child_id) === String(targetId);
        });
        if (parentRel) {
            parentId = parentRel.parent_id;
            childId = newPersonId;
        }
    }

    if (parentId && childId) {
        const relRes = await fetch('/api/trees/' + encodeURIComponent(currentTreeId) + '/relationships', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                parent_id: parentId,
                child_id: childId
            })
        });
        if (!relRes.ok) {
            const errData = await relRes.json().catch(function () { return {}; });
            throw new Error(errData.error || 'שגיאה ביצירת קשר הורה-ילד');
        }
    }
    return true;
}

async function handleSavePerson() {
    if (isSavingPerson) return;

    if (!currentTreeId) {
        alert('נא לבחור או ליצור אילן קודם לשמירת רשומה');
        return;
    }

    const payload = getPersonFormPayload();
    if (!payload.first_name) {
        alert('נא להזין שם פרטי *');
        const firstInput = document.getElementById('firstName');
        if (firstInput) firstInput.focus();
        return;
    }

    isSavingPerson = true;
    const addBtn = document.getElementById('btnAddPerson');
    if (addBtn) addBtn.disabled = true;

    try {
        const activeRelation = pendingRelation ? Object.assign({}, pendingRelation) : null;

        if (window.editingPersonId) {
            const editId = window.editingPersonId;
            const res = await fetch('/api/individuals/' + encodeURIComponent(editId), {
                method: 'PUT',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(payload)
            });
            const data = await res.json().catch(function () { return {}; });
            if (!res.ok) {
                throw new Error(data.error || ('שגיאה בעדכון הרשומה (' + res.status + ')'));
            }
            resetPersonForm();
            await loadTreeData();
            if (typeof focusOnPersonCard === 'function') {
                focusOnPersonCard(editId);
            }
        } else {
            const res = await fetch('/api/trees/' + encodeURIComponent(currentTreeId) + '/individuals', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(payload)
            });
            const created = await res.json().catch(function () { return {}; });
            if (!res.ok) {
                throw new Error(created.error || ('שגיאה בשמירת רשומה חדשה (' + res.status + ')'));
            }

            if (activeRelation && created && created.person_id) {
                await attachPendingRelation(created.person_id, activeRelation);
            }

            resetPersonForm();
            await loadTreeData();
            if (created && created.person_id && typeof focusOnPersonCard === 'function') {
                focusOnPersonCard(created.person_id);
            }
        }
    } catch (err) {
        console.error('שגיאה בשמירת רשומה:', err);
        alert('שגיאה בשמירה: ' + (err && err.message ? err.message : 'שגיאה לא ידועה'));
    } finally {
        isSavingPerson = false;
        if (addBtn) addBtn.disabled = false;
    }
}

async function loadTreeData() {
    if (!currentTreeId) return;

    const workspaceEl = document.getElementById('workspace');
    if (workspaceEl) {
        workspaceEl.style.display = 'block';
    }

    const delTreeBtn = document.getElementById('btnDeleteTree');
    if (delTreeBtn) {
        delTreeBtn.style.display = 'inline-block';
    }

    const selectEl = document.getElementById('treeSelect');
    const titleEl = document.getElementById('printTreeTitle');
    if (titleEl && selectEl) {
        const selectedOption = selectEl.options[selectEl.selectedIndex];
        const treeName = selectedOption ? selectedOption.textContent : '';
        titleEl.textContent = treeName ? ('🖼️ תרשים אילן היוחסין - ' + treeName) : '🖼️ תרשים אילן היוחסין';
    }

    const url = '/api/trees/' + encodeURIComponent(currentTreeId) + '/full?t=' + Date.now();
    const res = await fetch(url, { cache: 'no-store' });
    const data = await res.json();

    if (!res.ok) {
        throw new Error(data.error || ('שגיאה בטעינת נתוני האילן (' + res.status + ')'));
    }

    const peopleList = Array.isArray(data.people) ? data.people : [];
    const nextPeopleMap = {};
    peopleList.forEach(function (p) {
        if (p && p.person_id !== undefined && p.person_id !== null) {
            nextPeopleMap[String(p.person_id)] = p;
        }
    });

    currentPeopleMap = nextPeopleMap;
    currentRelationships = Array.isArray(data.relationships) ? data.relationships : [];
    currentUnions = Array.isArray(data.unions) ? data.unions : [];

    console.log('[loadTreeData] loaded:', {
        treeId: currentTreeId,
        peopleCount: peopleList.length,
        relationshipsCount: currentRelationships.length,
        unionsCount: currentUnions.length,
        unions: currentUnions
    });

    renderCurrentTree();
}

function renderCurrentTree() {
    const diagramEl = document.getElementById('treeDiagram');
    if (!diagramEl) return;

    if (typeof drawExactTree === 'function') {
        diagramEl.innerHTML = drawExactTree(
            currentPeopleMap || {},
            currentRelationships || [],
            currentUnions || []
        );
    }

    if (window.activeSearchHighlightPersonId && typeof highlightSearchedCardInDom === 'function') {
        highlightSearchedCardInDom(window.activeSearchHighlightPersonId);
    }
}

document.addEventListener('DOMContentLoaded', function () {
    const treeSelectEl = document.getElementById('treeSelect');
    if (treeSelectEl) {
        treeSelectEl.addEventListener('change', async function () {
            currentTreeId = this.value || null;
            resetPersonForm();
            if (currentTreeId) {
                await loadTreeData();
            } else {
                const ws = document.getElementById('workspace');
                if (ws) ws.style.display = 'none';
                const delBtn = document.getElementById('btnDeleteTree');
                if (delBtn) delBtn.style.display = 'none';
            }
        });
    }

    const createTreeBtn = document.getElementById('btnCreateTree');
    if (createTreeBtn) {
        createTreeBtn.addEventListener('click', createNewTree);
    }

    const deleteTreeBtn = document.getElementById('btnDeleteTree');
    if (deleteTreeBtn) {
        deleteTreeBtn.addEventListener('click', deleteCurrentTree);
    }

    const deceasedCheckbox = document.getElementById('isDeceased');
    if (deceasedCheckbox) {
        deceasedCheckbox.addEventListener('change', function () {
            const deathContainer = document.getElementById('deathFieldContainer');
            if (deathContainer) {
                deathContainer.style.display = this.checked ? 'block' : 'none';
            }
        });
    }

    const addPersonBtn = document.getElementById('btnAddPerson');
    if (addPersonBtn) {
        addPersonBtn.addEventListener('click', handleSavePerson);
    }

    const linkExistingBtn = document.getElementById('btnLinkExisting');
    if (linkExistingBtn && typeof linkExistingPerson === 'function') {
        linkExistingBtn.addEventListener('click', linkExistingPerson);
    }

    const cancelEditBtn = document.getElementById('btnCancelEdit');
    if (cancelEditBtn) {
        cancelEditBtn.addEventListener('click', cancelEdit);
    }

    loadTreesList();
});
