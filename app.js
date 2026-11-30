let currentTreeId = null;
let currentPeopleMap = {};
let currentRelationships = [];
let currentUnions = [];
let lastComputedGen = {};
let pendingRelation = null;
let contextTargetPersonId = null;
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
}
