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
    const fullCombo = `${firstName}${lastName} ${maidenName}`;  const candidates = [firstName, lastName, maidenName, fullCombo].map(normalizeSearchText); return candidates.some(field => field.includes(q)); }  function searchLoadedPeople(query, limit = 25) { const q = normalizeSearchText(query); if (!q) return [];  const peopleList = Object.values(currentPeopleMap \vert{}\vert{} {}); const matches = [];  for (const person of peopleList) { if (!person) continue; if (matchPersonByNameQuery(person, q)) { const { firstName, lastName, maidenName } = getPersonSearchFields(person); matches.push({ person_id: person.person_id, tree_id: person.tree_id ?? currentTreeId, first_name: firstName, last_name: lastName, maiden_name: maidenName, raw: person, source: 'current_tree' }); if (matches.length >= limit) break; } }  return matches; }  async function searchAllTreesRemote(query, limit = 25, signal = null) { const q = String(query ?? '').trim(); if (!q) return [];  const params = new URLSearchParams({ q, fields: 'first_name,last_name,maiden_name', limit: String(limit) });  const res = await fetch('/api/people/search?' + params.toString(), { cache: 'no-store', signal });  if (res.status === 404) { return []; }  if (!res.ok) { throw new Error('שגיאה בחיפוש רשומות (' + res.status + ')'); }  const data = await res.json(); const list = Array.isArray(data) ? data : (Array.isArray(data.results) ? data.results : []);  return list.map(item => { const { firstName, lastName, maidenName } = getPersonSearchFields(item); return { person_id: item.person_id ?? item.id, tree_id: item.tree_id ?? item.treeId ?? null, first_name: firstName, last_name: lastName, maiden_name: maidenName, raw: item, source: 'server' }; }); }  function mergeSearchResults(localList, remoteList, limit = 25) { const seen = new Set(); const combined = [];  for (const item of [...(localList \vert{}\vert{} []), ...(remoteList \vert{}\vert{} [])]) { if (!item \vert{}\vert{} item.person_id === undefined \vert{}\vert{} item.person_id === null) continue; const key = String(item.tree_id ?? '') + '::' + String(item.person_id); if (seen.has(key)) continue; seen.add(key); combined.push(item); if (combined.length >= limit) break; }  return combined; }  async function selectSearchResult(item) { if (!item \vert{}\vert{} item.person_id === undefined \vert{}\vert{} item.person_id === null) return;  const targetPersonId = String(item.person_id); const targetTreeId = item.tree_id ? String(item.tree_id) : (currentTreeId ? String(currentTreeId) : null);  if (targetTreeId && String(currentTreeId) !== targetTreeId) { currentTreeId = targetTreeId; const selectEl = document.getElementById('treeSelect'); if (selectEl) { selectEl.value = targetTreeId; } await loadTreeData(); } else if (!currentPeopleMap[targetPersonId] && currentTreeId) { await loadTreeData(); }  if (typeof focusOnPersonCard === 'function') { focusOnPersonCard(targetPersonId); } }  async function loadTreeData() { if (!currentTreeId) return;  const workspaceEl = document.getElementById('workspace'); if (workspaceEl) { workspaceEl.style.display = 'block'; }  const delTreeBtn = document.getElementById('btnDeleteTree'); if (delTreeBtn) { delTreeBtn.style.display = 'inline-block'; }  const selectEl = document.getElementById('treeSelect'); const titleEl = document.getElementById('printTreeTitle'); if (titleEl && selectEl) { const selectedOption = selectEl.options[selectEl.selectedIndex]; const treeName = selectedOption ? selectedOption.textContent : ''; titleEl.textContent = treeName ? ('🖼️ תרשים אילן היוחסין - ' + treeName) : '🖼️ תרשים אילן היוחסין'; }  const url = '/api/trees/' + encodeURIComponent(currentTreeId) + '/full?t=' + Date.now(); const res = await fetch(url, { cache: 'no-store' }); const data = await res.json();  if (!res.ok) { throw new Error(data.error \vert{}\vert{} ('שגיאה בטעינת נתוני האילן (' + res.status + ')')); }  const peopleList = Array.isArray(data.people) ? data.people : []; const nextPeopleMap = {}; peopleList.forEach(p => { if (p && p.person_id !== undefined && p.person_id !== null) { nextPeopleMap[String(p.person_id)] = p; } });  currentPeopleMap = nextPeopleMap; currentRelationships = Array.isArray(data.relationships) ? data.relationships : []; currentUnions = Array.isArray(data.unions) ? data.unions : [];  console.log('[loadTreeData] loaded:', { treeId: currentTreeId, peopleCount: peopleList.length, relationshipsCount: currentRelationships.length, unionsCount: currentUnions.length, unions: currentUnions });  renderCurrentTree(); }  function renderCurrentTree() { const diagramEl = document.getElementById('treeDiagram'); if (!diagramEl) return;  if (typeof drawExactTree === 'function') { diagramEl.innerHTML = drawExactTree( currentPeopleMap \vert{}\vert{} {}, currentRelationships \vert{}\vert{} [], currentUnions \vert{}\vert{} [] ); }  if (activeSearchHighlightPersonId && typeof highlightSearchedCardInDom === 'function') { highlightSearchedCardInDom(activeSearchHighlightPersonId); } } ```  ---  ### `ui.js` (קוד מלא להחלפה)  ```javascript let focusedPersonId = null; let extraEmptyRows = 0; let searchAbortController = null;  function addExtraGenerationRow() { extraEmptyRows += 1; renderCurrentTree(); }  function focusOnBranch() { focusedPersonId = contextTargetPersonId; const resetBtn = document.getElementById('btnResetFocus'); if (resetBtn) resetBtn.style.display = 'inline-block'; renderCurrentTree(); }  function resetBranchFocus() { focusedPersonId = null; const resetBtn = document.getElementById('btnResetFocus'); if (resetBtn) resetBtn.style.display = 'none'; renderCurrentTree(); }  function highlightConnections(personId) { const pidStr = String(personId); document.querySelectorAll('.tree-edge').forEach(el => { const linked = (el.dataset.nodes \vert{}\vert{} '').split(',').map(s => s.trim()); const isLinked = linked.includes(pidStr); el.style.opacity = isLinked ? '1' : '0.1'; if (isLinked) el.setAttribute('stroke-width', '3.5'); }); }  function clearHighlights() { document.querySelectorAll('.tree-edge').forEach(el => { el.style.opacity = '0.9'; el.setAttribute('stroke-width', '2.2'); }); }  function getBranchSubset(rootId, peopleMap, relationships, unionsList) { const rootStr = String(rootId); const keep = new Set([rootStr]);  (relationships \vert{}\vert{} []).forEach(r => { if (String(r.child_id) === rootStr) keep.add(String(r.parent_id)); }); (unionsList \vert{}\vert{} []).forEach(u => { if (String(u.partner_1_id) === rootStr) keep.add(String(u.partner_2_id)); if (String(u.partner_2_id) === rootStr) keep.add(String(u.partner_1_id)); });  let added = true; while (added) { added = false; (relationships \vert{}\vert{} []).forEach(r => { const pId = String(r.parent_id); const cId = String(r.child_id); if (keep.has(pId) && !keep.has(cId)) { keep.add(cId); added = true; } }); (unionsList \vert{}\vert{} []).forEach(u => { const u1 = String(u.partner_1_id); const u2 = String(u.partner_2_id); if (keep.has(u1) && !keep.has(u2)) { keep.add(u2); added = true; } if (keep.has(u2) && !keep.has(u1)) { keep.add(u1); added = true; } }); }  const subMap = {}; Object.keys(peopleMap \vert{}\vert{} {}).forEach(id => { if (keep.has(String(id))) subMap[id] = peopleMap[id]; }); return subMap; }  function escapeSearchHtml(str) { return String(str ?? '') .replace(/&/g, '&amp;') .replace(/</g, '&lt;') .replace(/>/g, '&gt;') .replace(/"/g, '&quot;'); }  function highlightSearchedCardInDom(personId) { const pidStr = String(personId); document.querySelectorAll('.node-card.search-matched').forEach(el => { el.classList.remove('search-matched'); });  const targetCard = document.querySelector(`.node-card[data-person-id="${CSS.escape(pidStr)}"]`);
    if (targetCard) {
        targetCard.classList.add('search-matched');
        targetCard.scrollIntoView({
            behavior: 'smooth',
            block: 'center',
            inline: 'center'
        });
    }
}

function focusOnPersonCard(personId) {
    const pidStr = String(personId);
    activeSearchHighlightPersonId = pidStr;

    if (focusedPersonId && typeof currentPeopleMap === 'object' && currentPeopleMap[pidStr]) {
        const subset = getBranchSubset(
            focusedPersonId,
            currentPeopleMap,
            typeof currentRelationships !== 'undefined' ? currentRelationships : [],
            typeof currentUnions !== 'undefined' ? currentUnions : []
        );
        if (!subset[pidStr]) {
            resetBranchFocus();
            return;
        }
    }

    highlightSearchedCardInDom(pidStr);
}

function formatSearchResultLabel(item) {
    const parts = [
        item.first_name,
        item.last_name,
        item.maiden_name ? `(לפני נישואין: ${item.maiden_name})` : '' ].filter(Boolean);  const mainText = parts.join(' ').trim() \vert{}\vert{} `רשומה #${item.person_id}`;
    const metaParts = [];
    if (item.tree_id) metaParts.push(`אילן: ${item.tree_id}`); metaParts.push(`מזהה: ${item.person_id}`);

    return {
        mainText,
        metaText: metaParts.join(' · ')
    };
}

function initRecordSearchUI() {
    const inputEl = document.getElementById('treeSearchInput');
    const resultsEl = document.getElementById('treeSearchResults');
    const clearBtn = document.getElementById('treeSearchClearBtn');

    if (!inputEl || !resultsEl) return;

    let debounceTimer = null;
    let currentItems = [];
    let selectedIndex = -1;

    function closeDropdown() {
        resultsEl.innerHTML = '';
        resultsEl.classList.remove('is-open');
        currentItems = [];
        selectedIndex = -1;
    }

    function updateActiveOption(buttons) {
        buttons.forEach((btn, idx) => {
            const active = idx === selectedIndex;
            btn.classList.toggle('is-active', active);
            if (active) {
                btn.scrollIntoView({ block: 'nearest' });
            }
        });
    }

    function renderDropdown(items) {
        currentItems = items || [];
        selectedIndex = -1;

        if (!currentItems.length) {
            resultsEl.innerHTML = '<div class="search-dropdown-empty">לא נמצאו תוצאות מתאימות</div>';
            resultsEl.classList.add('is-open');
            return;
        }

        resultsEl.innerHTML = currentItems.map((item, idx) => {
            const { mainText, metaText } = formatSearchResultLabel(item);
            return `
                <button type="button" class="search-dropdown-item" data-search-idx="${idx}">
                    <span class="search-item-main">${escapeSearchHtml(mainText)}</span>
                    <span class="search-item-meta
