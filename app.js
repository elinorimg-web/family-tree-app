let currentTreeId = null;
let currentPeopleMap = {};
let currentRelationships = [];
let currentUnions = [];
let lastComputedGen = {};
let pendingRelation = null;
let contextTargetPersonId = null;
window.activeSearchHighlightPersonId = null;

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

    const res = await fetch('/api/people/search?' + params.toString(), fetchOptions);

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
