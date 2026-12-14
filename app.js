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
let isConnectingTwoExisting = false;

function normalizeId(val) {
    if (val === undefined || val === null) return '';
    return String(val).trim();
}

function resolveContextPersonId(explicitId) {
    const direct = normalizeId(explicitId);
    if (direct) return direct;

    const candidates = [
        window.contextMenuPersonId,
        contextTargetPersonId,
        window.contextTargetPersonId,
        window.ctxPersonId,
        window.selectedContextPersonId,
        window.selectedPersonId,
        window.currentPersonId
    ];

    for (let i = 0; i < candidates.length; i++) {
        const val = normalizeId(candidates[i]);
        if (val) return val;
    }

    const menu = document.getElementById('contextMenu');
    if (menu && menu.dataset && normalizeId(menu.dataset.personId)) {
        return normalizeId(menu.dataset.personId);
    }

    return '';
}

function setContextTargetPersonId(personId) {
    const pid = normalizeId(personId);
    if (!pid) return;
    contextTargetPersonId = pid;
    window.contextTargetPersonId = pid;
    window.contextMenuPersonId = pid;
    const menu = document.getElementById('contextMenu');
    if (menu && menu.dataset) {
        menu.dataset.personId = pid;
    }
}

document.addEventListener('contextmenu', function (event) {
    const card = event.target && event.target.closest ? event.target.closest('.node-card') : null;
    if (!card) return;
    const pid = normalizeId(card.getAttribute('data-person-id') || card.dataset.personId);
    if (pid) {
        setContextTargetPersonId(pid);
    }
}, true);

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
            const resolvedTreeId = normalizeId(person.tree_id) || normalizeId(currentTreeId);
            const resolvedPersonId = normalizeId(person.person_id ?? person.id);

            matches.push({
                person_id: resolvedPersonId,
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
        const personId = normalizeId(item.person_id ?? item.id);
        const treeId = normalizeId(item.tree_id ?? item.treeId) || null;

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
        const pid = normalizeId(item && (item.person_id ?? item.id));
        if (!item || !pid) continue;
        const treePart = normalizeId(item.tree_id);
        const key = treePart + '::' + pid;
        if (seen.has(key)) continue;
        seen.add(key);
        combined.push(Object.assign({}, item, { person_id: pid, tree_id: treePart || null }));
        if (combined.length >= maxResults) break;
    }

    return combined;
}

async function selectSearchResult(item) {
    if (!item) return;
    const targetPersonId = normalizeId(item.person_id ?? item.id);
    if (!targetPersonId) return;

    const targetTreeId = normalizeId(item.tree_id) || normalizeId(currentTreeId);

    if (targetTreeId && normalizeId(currentTreeId) !== targetTreeId) {
        currentTreeId = targetTreeId;
        const selectEl = document.getElementById('treeSelect');
        if (selectEl) {
            selectEl.value = targetTreeId;
        }
        await loadTreeData();
    } else if (!currentPeopleMap[targetPersonId] && currentTreeId) {
        await loadTreeData();
    }

    window.activeSearchHighlightPersonId = targetPersonId;

    if (typeof focusOnPersonCard === 'function') {
        focusOnPersonCard(targetPersonId);
    } else if (typeof highlightSearchedCardInDom === 'function') {
        highlightSearchedCardInDom(targetPersonId);
    }
}

async function loadTreesList(selectedId) {
    const selectEl = document.getElementById('treeSelect');
    if (!selectEl) return;

    try {
        const res = await fetch('/api/trees', { cache: 'no-store' });
        const trees = await res.json();
        if (!res.ok || !Array.isArray(trees)) {
            console.error('שגיאה בטעינת רשימת האילנות:', trees);
            return;
        }

        selectEl.innerHTML = '<option value="">-- בחרי אילן קיים --</option>';
        trees.forEach(function (tree) {
            const tid = normalizeId(tree.tree_id ?? tree.id);
            const opt = document.createElement('option');
            opt.value = tid;
            opt.textContent = tree.title || ('אילן #' + tid);
            selectEl.appendChild(opt);
        });

        const preferredId = normalizeId(selectedId) || normalizeId(currentTreeId);
        if (preferredId && trees.some(function (t) { return normalizeId(t.tree_id ?? t.id) === preferredId; })) {
            selectEl.value = preferredId;
            currentTreeId = preferredId;
            await loadTreeData();
        } else if (trees.length > 0 && !currentTreeId) {
            const firstId = normalizeId(trees[0].tree_id ?? trees[0].id);
            selectEl.value = firstId;
            currentTreeId = firstId;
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
        await loadTreesList(normalizeId(data.tree_id ?? data.id));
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
        lastComputedGen = {};
        window.activeSearchHighlightPersonId = null;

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

function getSortedPeopleEntries() {
    return Object.values(currentPeopleMap || {})
        .filter(function (p) { return p && normalizeId(p.person_id ?? p.id); })
        .sort(function (a, b) {
            const nameA = typeof formatFullName === 'function'
                ? formatFullName(a)
                : ([a.first_name, a.last_name].filter(Boolean).join(' ').trim() || String(a.person_id ?? a.id));
            const nameB = typeof formatFullName === 'function'
                ? formatFullName(b)
                : ([b.first_name, b.last_name].filter(Boolean).join(' ').trim() || String(b.person_id ?? b.id));
            return String(nameA).localeCompare(String(nameB), 'he');
        });
}

function fillSelectWithPeople(selectEl, placeholderText, preferredValue) {
    if (!selectEl) return;
    const prevVal = preferredValue !== undefined ? normalizeId(preferredValue) : normalizeId(selectEl.value);
    selectEl.innerHTML = '<option value="">' + placeholderText + '</option>';

    const entries = getSortedPeopleEntries();
    entries.forEach(function (p) {
        const pid = normalizeId(p.person_id ?? p.id);
        const label = typeof formatFullName === 'function'
            ? formatFullName(p)
            : ([p.first_name, p.last_name].filter(Boolean).join(' ').trim() || ('רשומה #' + pid));
        const opt = document.createElement('option');
        opt.value = pid;
        opt.textContent = label + ' (#' + pid + ')';
        selectEl.appendChild(opt);
    });

    if (prevVal && currentPeopleMap && currentPeopleMap[prevVal]) {
        selectEl.value = prevVal;
    }
}

function populateQuickRelationSelectors(selectedRelType, selectedTargetId) {
    const typeSelect = document.getElementById('quickRelationType');
    const targetSelect = document.getElementById('quickRelationTargetSelect');
    const quickBox = document.getElementById('quickRelationBox');
    const directSourceSelect = document.getElementById('directLinkSourceSelect');
    const directTargetSelect = document.getElementById('directLinkTargetSelect');
    const directBox = document.getElementById('directLinkBetweenExistingBox');

    if (quickBox) {
        quickBox.style.display = window.editingPersonId ? 'none' : 'block';
    }
    if (directBox) {
        directBox.style.display = window.editingPersonId ? 'none' : 'block';
    }

    fillSelectWithPeople(targetSelect, '-- בחרי דמות קיימת באילן --', selectedTargetId);
    fillSelectWithPeople(directSourceSelect, '-- דמות ראשונה --');
    fillSelectWithPeople(directTargetSelect, '-- דמות שנייה --');

    if (typeSelect && selectedRelType !== undefined) {
        typeSelect.value = String(selectedRelType || '').trim();
    }
}

function applyGenderFromRelationType(relType) {
    const genderSelect = document.getElementById('gender');
    if (!genderSelect) return;
    if (relType === 'father' || relType === 'brother' || relType === 'son') {
        genderSelect.value = 'male';
    } else if (relType === 'mother' || relType === 'sister' || relType === 'daughter') {
        genderSelect.value = 'female';
    } else if (relType === 'child') {
        genderSelect.value = 'unknown';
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
    window.pendingRelativeRelation = null;
    window.pendingRelativeTargetId = null;

    if (typeof hideSiblingParentSelectorUI === 'function') {
        hideSiblingParentSelectorUI();
    }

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

    const quickTypeEl = document.getElementById('quickRelationType');
    if (quickTypeEl) quickTypeEl.value = '';
    const quickTargetEl = document.getElementById('quickRelationTargetSelect');
    if (quickTargetEl) quickTargetEl.value = '';

    const directSourceEl = document.getElementById('directLinkSourceSelect');
    if (directSourceEl) directSourceEl.value = '';
    const directRelEl = document.getElementById('directLinkRelationType');
    if (directRelEl) directRelEl.value = '';
    const directTargetEl = document.getElementById('directLinkTargetSelect');
    if (directTargetEl) directTargetEl.value = '';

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

    populateQuickRelationSelectors('', '');
}

function cancelEdit() {
    resetPersonForm();
}

function startEditPerson(personId) {
    const pid = normalizeId(personId);
    const p = currentPeopleMap[pid];
    if (!p) return;

    window.editingPersonId = pid;
    pendingRelation = null;

    const quickBox = document.getElementById('quickRelationBox');
    if (quickBox) quickBox.style.display = 'none';

    const directBox = document.getElementById('directLinkBetweenExistingBox');
    if (directBox) directBox.style.display = 'none';

    if (typeof hideSiblingParentSelectorUI === 'function') {
        hideSiblingParentSelectorUI();
    }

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

window.onRelativeAddModeStarted = function (info) {
    if (!info) return;
    const tId = resolveContextPersonId(info.targetPersonId);
    const rType = String(info.relType || '').trim();
    if (tId) {
        setContextTargetPersonId(tId);
    }
    if (rType && tId) {
        pendingRelation = {
            type: rType,
            targetId: tId
        };
        window.pendingRelativeRelation = rType;
        window.pendingRelativeTargetId = tId;
        populateQuickRelationSelectors(rType, tId);
    }
};

async function postFirstAvailableEndpoint(endpoints, payloads) {
    const payloadList = Array.isArray(payloads) ? payloads : [payloads];
    let lastErr = null;

    for (let i = 0; i < endpoints.length; i++) {
        const url = endpoints[i];
        for (let j = 0; j < payloadList.length; j++) {
            const bodyObj = payloadList[j];
            try {
                const res = await fetch(url, {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify(bodyObj)
                });
                if (res.status === 404) {
                    lastErr = new Error('Endpoint not found: ' + url);
                    break;
                }
                const data = await res.json().catch(function () { return {}; });
                if (!res.ok) {
                    lastErr = new Error(data.error || ('שגיאה בשמירת הקשר (' + res.status + ')'));
                    continue;
                }
                return data;
            } catch (err) {
                lastErr = err;
            }
        }
    }

    throw lastErr || new Error('לא נמצאה נקודת קצה תקינה לשמירת קשר');
}

/**
 * יצירת קשר בין targetPersonId (דמות היעד באילן) לבין relativePersonId (הדמות הקרובה/החדשה):
 * - father / mother: relativePersonId הוא ההורה של targetPersonId
 * - son / daughter / child: targetPersonId הוא ההורה של relativePersonId
 * - spouse_married / spouse_divorced: זוגיות בין targetPersonId ל-relativePersonId
 * - brother / sister: מחבר את relativePersonId להורים של targetPersonId, או אם אין ל-targetPersonId הורים,
 *   מסנכרן אחים קיימים של targetPersonId או מקשר לאותו הורה אם קיים.
 */
async function applyRelationBetween(relType, targetPersonId, relativePersonId) {
    const rType = String(relType || '').trim();
    const targetId = normalizeId(targetPersonId);
    const relId = normalizeId(relativePersonId);

    if (!currentTreeId || !rType || !targetId || !relId || targetId === relId) {
        return false;
    }

    if (rType === 'spouse_married' || rType === 'spouse_divorced') {
        const status = rType === 'spouse_divorced' ? 'divorced' : 'married';
        await postFirstAvailableEndpoint(
            [
                '/api/trees/' + encodeURIComponent(currentTreeId) + '/unions',
                '/api/unions'
            ],
            [
                {
                    tree_id: currentTreeId,
                    partner_1_id: targetId,
                    partner_2_id: relId,
                    union_status: status,
                    status: status
                },
                {
                    tree_id: currentTreeId,
                    person_1_id: targetId,
                    person_2_id: relId,
                    union_status: status,
                    status: status
                }
            ]
        );
        return true;
    }

    if (rType === 'father' || rType === 'mother') {
        await postFirstAvailableEndpoint(
            [
                '/api/trees/' + encodeURIComponent(currentTreeId) + '/relationships',
                '/api/relationships'
            ],
            [
                {
                    tree_id: currentTreeId,
                    parent_id: relId,
                    child_id: targetId,
                    relation_type: rType
                }
            ]
        );
        return true;
    }

    if (rType === 'son' || rType === 'daughter' || rType === 'child') {
        await postFirstAvailableEndpoint(
            [
                '/api/trees/' + encodeURIComponent(currentTreeId) + '/relationships',
                '/api/relationships'
            ],
            [
                {
                    tree_id: currentTreeId,
                    parent_id: targetId,
                    child_id: relId,
                    relation_type: rType
                }
            ]
        );
        return true;
    }

    if (rType === 'brother' || rType === 'sister') {
        const parentIds = currentRelationships
            .filter(function (r) { return normalizeId(r.child_id) === targetId; })
            .map(function (r) { return normalizeId(r.parent_id); })
            .filter(Boolean);

        if (parentIds.length > 0) {
            for (let i = 0; i < parentIds.length; i++) {
                await postFirstAvailableEndpoint(
                    [
                        '/api/trees/' + encodeURIComponent(currentTreeId) + '/relationships',
                        '/api/relationships'
                    ],
                    [
                        {
                            tree_id: currentTreeId,
                            parent_id: parentIds[i],
                            child_id: relId,
                            relation_type: 'child'
                        }
                    ]
                );
            }
            return true;
        }

        // אם ל-targetId אין הורה רשום, ננסה ליצור קשר גם עם דור/הורה משותף אם קיים או לקשר דרך הורה חדש רק אם נדרש
        return false;
    }

    return false;
}

/**
 * חיבור ישיר בין שתי דמויות קיימות באילן:
 * sourceId = הדמות הראשונה שנבחרה
 * relType = סוג הקירבה של דמות א' אל דמות ב' (targetId)
 * targetId = הדמות השנייה שנבחרה
 */
async function connectTwoExistingPeople() {
    if (isConnectingTwoExisting) return;

    if (!currentTreeId) {
        alert('נא לבחור או ליצור אילן קודם');
        return;
    }

    const sourceId = normalizeId(document.getElementById('directLinkSourceSelect')?.value || '');
    const relType = String(document.getElementById('directLinkRelationType')?.value || '').trim();
    const targetId = normalizeId(document.getElementById('directLinkTargetSelect')?.value || '');

    if (!sourceId || !relType || !targetId) {
        alert('נא לבחור דמות ראשונה, סוג קירבה ודמות שנייה');
        return;
    }

    if (sourceId === targetId) {
        alert('לא ניתן לחבר דמות לעצמה');
        return;
    }

    isConnectingTwoExisting = true;
    const btn = document.getElementById('btnConnectTwoExisting');
    if (btn) btn.disabled = true;

    try {
        let connected = false;

        if (relType === 'father' || relType === 'mother' || relType === 'spouse_married' || relType === 'spouse_divorced' || relType === 'brother' || relType === 'sister') {
            // כאן sourceId הוא הקרוב (אבא/אמא/בן זוג/אח/אחות) ו-targetId הוא היעד
            connected = await applyRelationBetween(relType, targetId, sourceId);
        } else if (relType === 'son' || relType === 'daughter' || relType === 'child') {
            // כאן sourceId הוא הילד/ה של targetId (ההורה)
            connected = await applyRelationBetween('child', targetId, sourceId);
        }

        if (!connected) {
            alert('לא ניתן היה ליצור את הקשר (למשל אם נבחר אח/אחות ואין להורה/יעד הורה משותף באילן).');
            return;
        }

        const relEl = document.getElementById('directLinkRelationType');
        if (relEl) relEl.value = '';

        await loadTreeData();
        if (typeof focusOnPersonCard === 'function') {
            focusOnPersonCard(sourceId);
        }
    } catch (err) {
        console.error('[connectTwoExistingPeople] error:', err);
        alert('שגיאה בחיבור שתי הדמויות: ' + (err && err.message ? err.message : 'שגיאה לא ידועה'));
    } finally {
        isConnectingTwoExisting = false;
        if (btn) btn.disabled = false;
    }
}

function getCurrentPendingRelation() {
    const quickType = String(document.getElementById('quickRelationType')?.value || '').trim();
    const quickTarget = normalizeId(document.getElementById('quickRelationTargetSelect')?.value || '');

    if (quickType && quickTarget) {
        return {
            type: quickType,
            targetId: quickTarget
        };
    }

    const resolvedTarget = resolveContextPersonId(
        (pendingRelation && pendingRelation.targetId) || window.pendingRelativeTargetId
    );
    const resolvedType = String(
        (pendingRelation && pendingRelation.type) || window.pendingRelativeRelation || ''
    ).trim();

    if (!resolvedType || !resolvedTarget) return null;
    return {
        type: resolvedType,
        targetId: resolvedTarget
    };
}

async function linkExistingPerson() {
    const selectEl = document.getElementById('existingPersonSelect');
    const selectedId = normalizeId(selectEl ? selectEl.value : '');
    const activeRel = getCurrentPendingRelation();

    if (!selectedId) {
        alert('נא לבחור אדם קיים מהרשימה');
        return;
    }
    if (!activeRel || !activeRel.type || !activeRel.targetId) {
        alert('לא נבחר קשר לחיבור');
        return;
    }

    const attached = await applyRelationBetween(activeRel.type, activeRel.targetId, selectedId);
    if (!attached) {
        alert('לא הצלחתי לחבר את הקשר (' + activeRel.type + ') עבור רשומה #' + activeRel.targetId);
        return;
    }

    resetPersonForm();
    await loadTreeData();
    if (typeof focusOnPersonCard === 'function') {
        focusOnPersonCard(selectedId);
    }
}

async function attachPendingRelation(newPersonId, relInfo) {
    if (!relInfo || !relInfo.type || !relInfo.targetId || !currentTreeId) return false;
    return await applyRelationBetween(relInfo.type, normalizeId(relInfo.targetId), normalizeId(newPersonId));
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
        const activeRelation = getCurrentPendingRelation();

        if (window.editingPersonId) {
            const editId = normalizeId(window.editingPersonId);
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

            const createdId = normalizeId(
                created && (
                    created.person_id ??
                    created.id ??
                    (created.person && (created.person.person_id ?? created.person.id)) ??
                    (created.individual && (created.individual.person_id ?? created.individual.id))
                )
            );

            if (activeRelation && createdId) {
                const attached = await attachPendingRelation(createdId, activeRelation);
                if (!attached) {
                    alert('הרשומה נוצרה, אך הקשר (' + activeRelation.type + ') לא נוצר אוטומטית.');
                }
            }

            resetPersonForm();
            await loadTreeData();
            if (createdId && typeof focusOnPersonCard === 'function') {
                focusOnPersonCard(createdId);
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

    try {
        const url = '/api/trees/' + encodeURIComponent(currentTreeId) + '/full?t=' + Date.now();
        const res = await fetch(url, { cache: 'no-store' });
        const data = await res.json().catch(function () { return {}; });

        if (!res.ok) {
            throw new Error(data.error || ('שגיאה בטעינת נתוני האילן (' + res.status + ')'));
        }

        const peopleList = Array.isArray(data.people) ? data.people : [];
        const nextPeopleMap = {};
        peopleList.forEach(function (p) {
            const pid = normalizeId(p && (p.person_id ?? p.id));
            if (p && pid) {
                const normalizedPerson = Object.assign({}, p, {
                    person_id: pid,
                    tree_id: normalizeId(p.tree_id) || normalizeId(currentTreeId)
                });
                nextPeopleMap[pid] = normalizedPerson;
            }
        });

        currentPeopleMap = nextPeopleMap;
        currentRelationships = (Array.isArray(data.relationships) ? data.relationships : []).map(function (r) {
            return Object.assign({}, r, {
                parent_id: normalizeId(r.parent_id),
                child_id: normalizeId(r.child_id),
                tree_id: normalizeId(r.tree_id) || normalizeId(currentTreeId)
            });
        });
        currentUnions = (Array.isArray(data.unions) ? data.unions : []).map(function (u) {
            return Object.assign({}, u, {
                partner_1_id: normalizeId(u.partner_1_id),
                partner_2_id: normalizeId(u.partner_2_id),
                tree_id: normalizeId(u.tree_id) || normalizeId(currentTreeId)
            });
        });

        populateQuickRelationSelectors();

        console.log('[loadTreeData] loaded:', {
            treeId: currentTreeId,
            peopleCount: Object.keys(currentPeopleMap).length,
            relationshipsCount: currentRelationships.length,
            unionsCount: currentUnions.length,
            unions: currentUnions
        });

        renderCurrentTree();
    } catch (err) {
        console.error('[loadTreeData] error:', err);
        const diagramEl = document.getElementById('treeDiagram');
        if (diagramEl) {
            diagramEl.innerHTML = '<div style="padding:16px; color:#dc2626; font-weight:700;">לא ניתן לטעון את נתוני האילן: ' +
                (typeof escapeSearchHtml === 'function' ? escapeSearchHtml(err && err.message ? err.message : 'שגיאת רשת') : (err && err.message ? err.message : 'שגיאת רשת')) +
                '</div>';
        }
    }
}

function renderCurrentTree() {
    const diagramEl = document.getElementById('treeDiagram');
    if (!diagramEl) return;

    try {
        if (typeof drawExactTree === 'function') {
            diagramEl.innerHTML = drawExactTree(
                currentPeopleMap || {},
                currentRelationships || [],
                currentUnions || []
            );
        }
    } catch (err) {
        console.error('[renderCurrentTree] drawExactTree error:', err);
        diagramEl.innerHTML = '<div style="padding:16px; color:#dc2626; font-weight:700;">שגיאה בציור התרשים — בדקי את ה-Console.</div>';
    }

    if (window.activeSearchHighlightPersonId && typeof highlightSearchedCardInDom === 'function') {
        try {
            highlightSearchedCardInDom(window.activeSearchHighlightPersonId);
        } catch (err) {
            console.error('[renderCurrentTree] highlight error:', err);
        }
    }

    if (typeof window.updateFloatingGenerationBadge === 'function') {
        requestAnimationFrame(window.updateFloatingGenerationBadge);
    }
}

function bindAppEvents() {
    const treeSelectEl = document.getElementById('treeSelect');
    if (treeSelectEl && treeSelectEl.dataset.bound !== 'true') {
        treeSelectEl.dataset.bound = 'true';
        treeSelectEl.addEventListener('change', async function () {
            currentTreeId = normalizeId(this.value) || null;
            window.activeSearchHighlightPersonId = null;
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
    if (createTreeBtn && createTreeBtn.dataset.bound !== 'true') {
        createTreeBtn.dataset.bound = 'true';
        createTreeBtn.addEventListener('click', createNewTree);
    }

    const deleteTreeBtn = document.getElementById('btnDeleteTree');
    if (deleteTreeBtn && deleteTreeBtn.dataset.bound !== 'true') {
        deleteTreeBtn.dataset.bound = 'true';
        deleteTreeBtn.addEventListener('click', deleteCurrentTree);
    }

    const quickTypeEl = document.getElementById('quickRelationType');
    if (quickTypeEl && quickTypeEl.dataset.bound !== 'true') {
        quickTypeEl.dataset.bound = 'true';
        quickTypeEl.addEventListener('change', function () {
            applyGenderFromRelationType(this.value);
        });
    }

    const connectTwoBtn = document.getElementById('btnConnectTwoExisting');
    if (connectTwoBtn && connectTwoBtn.dataset.bound !== 'true') {
        connectTwoBtn.dataset.bound = 'true';
        connectTwoBtn.addEventListener('click', async function (e) {
            e.preventDefault();
            await connectTwoExistingPeople();
        });
    }

    const deceasedCheckbox = document.getElementById('isDeceased');
    if (deceasedCheckbox && deceasedCheckbox.dataset.bound !== 'true') {
        deceasedCheckbox.dataset.bound = 'true';
        deceasedCheckbox.addEventListener('change', function () {
            const deathContainer = document.getElementById('deathFieldContainer');
            if (deathContainer) {
                deathContainer.style.display = this.checked ? 'block' : 'none';
            }
        });
    }

    const addPersonBtn = document.getElementById('btnAddPerson');
    if (addPersonBtn && addPersonBtn.dataset.bound !== 'true') {
        addPersonBtn.dataset.bound = 'true';
        addPersonBtn.addEventListener('click', handleSavePerson);
    }

    const linkExistingBtn = document.getElementById('btnLinkExisting');
    if (linkExistingBtn && linkExistingBtn.dataset.bound !== 'true') {
        linkExistingBtn.dataset.bound = 'true';
        linkExistingBtn.addEventListener('click', async function (e) {
            e.preventDefault();
            await linkExistingPerson();
        });
    }

    const cancelEditBtn = document.getElementById('btnCancelEdit');
    if (cancelEditBtn && cancelEditBtn.dataset.bound !== 'true') {
        cancelEditBtn.dataset.bound = 'true';
        cancelEditBtn.addEventListener('click', cancelEdit);
    }

    if (typeof initRecordSearchUI === 'function') {
        initRecordSearchUI();
    }
}

document.addEventListener('DOMContentLoaded', function () {
    bindAppEvents();
    loadTreesList();
});

bindAppEvents();
