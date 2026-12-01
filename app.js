let currentTreeId = null;
let currentPeopleMap = {};
let currentRelationships = [];
let currentUnions = [];
let lastComputedGen = {};
let pendingRelation = null;
let contextTargetPersonId = null;
let activeSearchHighlightPersonId = null;

function normalizeSearchText(value) {
    return String(value ?? '')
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

    const firstName =
        person.first_name ??
        person.firstName ??
        person.given_name ??
        '';

    const lastName =
        person.last_name ??
        person.lastName ??
        person.surname ??
        '';

    const maidenName =
        person.maiden_name ??
        person.maidenName ??
        person.birth_name ??
        person.birthName ??
        person.married_last_name ??
        '';

    return {
        firstName: String(firstName),
        lastName: String(lastName),
        maidenName: String(maidenName)
    };
}

function matchPersonByNameQuery(person, query) {
    const q = normalizeSearchText(query);
    if (!q || !person) return false;

    const { firstName, lastName, maidenName } = getPersonSearchFields(person);
    const fullCombo = `${firstName} ${lastName} ${maidenName}`;

    const candidates = [firstName, lastName, maidenName, fullCombo].map(normalizeSearchText);
    return candidates.some(field => field.includes(q));
}

function searchLoadedPeople(query, limit = 25) {
    const q = normalizeSearchText(query);
    if (!q) return [];

    const peopleList = Object.values(currentPeopleMap || {});
    const matches = [];

    for (const person of peopleList) {
        if (!person) continue;
        if (matchPersonByNameQuery(person, q)) {
            const { firstName, lastName, maidenName } = getPersonSearchFields(person);
            matches.push({
                person_id: person.person_id,
                tree_id: person.tree_id ?? currentTreeId,
                first_name: firstName,
                last_name: lastName,
                maiden_name: maidenName,
                raw: person,
                source: 'current_tree'
            });
            if (matches.length >= limit) break;
        }
    }

    return matches;
}

async function searchAllTreesRemote(query, limit = 25, signal = null) {
    const q = String(query ?? '').trim();
    if (!q) return [];

    const params = new URLSearchParams({
        q,
        fields: 'first_name,last_name,maiden_name',
        limit: String(limit)
    });

    const res = await fetch('/api/people/search?' + params.toString(), {
        cache: 'no-store',
        signal
    });

    if (res.status === 404) {
        return [];
    }

    if (!res.ok) {
        throw new Error('שגיאה בחיפוש רשומות (' + res.status + ')');
    }

    const data = await res.json();
    const list = Array.isArray(data) ? data : (Array.isArray(data.results) ? data.results : []);

    return list.map(item => {
        const { firstName, lastName, maidenName } = getPersonSearchFields(item);
        return {
            person_id: item.person_id ?? item.id,
            tree_id: item.tree_id ?? item.treeId ?? null,
            first_name: firstName,
            last_name: lastName,
            maiden_name: maidenName,
            raw: item,
            source: 'server'
        };
    });
}

function mergeSearchResults(localList, remoteList, limit = 25) {
    const seen = new Set();
    const combined = [];

    for (const item of [...(localList || []), ...(remoteList || [])]) {
        if (!item || item.person_id === undefined || item.person_id === null) continue;
        const key = String(item.tree_id ?? '') + '::' + String(item.person_id);
        if (seen.has(key)) continue;
        seen.add(key);
        combined.push(item);
        if (combined.length >= limit) break;
    }

    return combined;
}

async function selectSearchResult(item) {
    if (!item || item.person_id === undefined || item.person_id === null) return;

    const targetPersonId = String(item.person_id);
    const targetTreeId = item.tree_id ? String(item.tree_id) : (currentTreeId ? String(currentTreeId) : null);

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
    peopleList.forEach(p => {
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

    if (activeSearchHighlightPersonId && typeof highlightSearchedCardInDom === 'function') {
        highlightSearchedCardInDom(activeSearchHighlightPersonId);
    }
}
