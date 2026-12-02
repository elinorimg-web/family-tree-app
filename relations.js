function normalizeEntityId(id) {
    if (id === null || id === undefined || id === '') return null;
    if (typeof id === 'number' && Number.isFinite(id)) return id;
    const str = String(id).trim();
    if (!str) return null;
    if (/^\d+$/.test(str)) return Number(str);
    return str;
}

function getPersonDisplayName(person) {
    if (!person) return '';
    if (typeof formatFullName === 'function') {
        const formatted = formatFullName(person);
        if (formatted) return formatted;
    }
    const parts = [person.first_name, person.last_name].filter(Boolean);
    return parts.join(' ').trim();
}

function getTargetParentsForSibling(targetId) {
    const rels = Array.isArray(currentRelationships) ? currentRelationships : [];
    const seen = new Set();
    const parents = [];

    rels.forEach(function (r) {
        if (!r) return;
        if (String(r.child_id) === String(targetId)) {
            const pid = normalizeEntityId(r.parent_id);
            if (pid !== null && !seen.has(String(pid))) {
                seen.add(String(pid));
                parents.push(pid);
            }
        }
    });

    return parents;
}

function getTargetGenValue(targetId) {
    const genMap = (typeof lastComputedGen === 'object' && lastComputedGen) ? lastComputedGen : {};
    if (typeof genMap[targetId] === 'number') return genMap[targetId];
    if (typeof genMap[String(targetId)] === 'number') return genMap[String(targetId)];
    return 0;
}

function ensureSiblingParentSelectorUI() {
    let box = document.getElementById('siblingParentSelectBox');
    if (box) return box;

    const formBox = document.getElementById('personFormBox');
    if (!formBox) return null;

    box = document.createElement('div');
    box.id = 'siblingParentSelectBox';
    box.style.display = 'none';
    box.style.background = '#f0fdf4';
    box.style.border = '1px solid #86efac';
    box.style.padding = '12px';
    box.style.borderRadius = '8px';
    box.style.marginBottom = '15px';

    box.innerHTML =
        '<div id="siblingParentTitle" style="font-weight:700; color:#166534; margin-bottom:8px;"></div>' +
        '<div id="siblingParentOptions" style="display:flex; flex-direction:column; gap:10px;"></div>';

    const existingBox = document.getElementById('existingPersonBox');
    if (existingBox && existingBox.parentNode === formBox) {
        existingBox.insertAdjacentElement('afterend', box);
    } else {
        const titleEl = document.getElementById('formTitle');
        if (titleEl && titleEl.parentNode === formBox) {
            titleEl.insertAdjacentElement('afterend', box);
        } else {
            formBox.prepend(box);
        }
    }

    return box;
}

function hideSiblingParentSelectorUI() {
    const box = document.getElementById('siblingParentSelectBox');
    if (box) {
        box.style.display = 'none';
        const opts = document.getElementById('siblingParentOptions');
        if (opts) opts.innerHTML = '';
    }
}

function renderSiblingParentSelector(targetId, relType) {
    const box = ensureSiblingParentSelectorUI();
    const optsContainer = document.getElementById('siblingParentOptions');
    const titleEl = document.getElementById('siblingParentTitle');
    if (!box || !optsContainer) return;

    const parents = getTargetParentsForSibling(targetId);
    const targetPerson = (currentPeopleMap && (currentPeopleMap[targetId] || currentPeopleMap[String(targetId)])) || null;
    const targetName = getPersonDisplayName(targetPerson) || 'האדם שנבחר';
    const relLabel = relType === 'sister' ? 'האחות' : 'האח';

    optsContainer.innerHTML = '';

    if (parents.length > 0) {
        if (titleEl) {
            titleEl.textContent =
                parents.length >= 2
                    ? ('👨‍👩‍👧 לאיזה מההורים של "' + targetName + '" לשייך את ' + relLabel + '? (אפשר לבחור הורה אחד או שניהם)')
                    : ('👨‍👧 שיוך ' + relLabel + ' של "' + targetName + '" להורה הרשום:');
        }

        const checksRow = document.createElement('div');
        checksRow.style.display = 'flex';
        checksRow.style.flexWrap = 'wrap';
        checksRow.style.gap = '10px';

        parents.forEach(function (pid, idx) {
            const parentObj = currentPeopleMap && (currentPeopleMap[pid] || currentPeopleMap[String(pid)]);
            const parentName = getPersonDisplayName(parentObj) || ('הורה ' + (idx + 1));

            const labelEl = document.createElement('label');
            labelEl.style.display = 'inline-flex';
            labelEl.style.alignItems = 'center';
            labelEl.style.gap = '6px';
            labelEl.style.cursor = 'pointer';
            labelEl.style.background = '#ffffff';
            labelEl.style.border = '1px solid #bbf7d0';
            labelEl.style.padding = '6px 10px';
            labelEl.style.borderRadius = '8px';
            labelEl.style.fontWeight = '600';

            const cb = document.createElement('input');
            cb.type = 'checkbox';
            cb.className = 'sibling-parent-checkbox';
            cb.value = String(pid);
            cb.checked = true;

            const span = document.createElement('span');
            span.textContent = parentName;

            labelEl.appendChild(cb);
            labelEl.appendChild(span);
            checksRow.appendChild(labelEl);
        });

        optsContainer.appendChild(checksRow);
        box.style.display = 'block';
        return;
    }

    if (titleEl) {
        titleEl.textContent = '🌱 ל-"' + targetName + '" אין עדיין הורים רשומים באילן — בחרי כיצד לחבר את ' + relLabel + ':';
    }

    const modeCreateRow = document.createElement('label');
    modeCreateRow.style.display = 'flex';
    modeCreateRow.style.alignItems = 'center';
    modeCreateRow.style.gap = '8px';
    modeCreateRow.style.cursor = 'pointer';
    modeCreateRow.style.background = '#ffffff';
    modeCreateRow.style.border = '1px solid #bbf7d0';
    modeCreateRow.style.padding = '8px 10px';
    modeCreateRow.style.borderRadius = '8px';
    modeCreateRow.style.fontWeight = '600';

    const radioCreate = document.createElement('input');
    radioCreate.type = 'radio';
    radioCreate.name = 'noParentSiblingMode';
    radioCreate.value = 'create_parent';
    radioCreate.checked = true;

    const createText = document.createElement('span');
    createText.textContent = 'צור הורה משותף חדש וחבר אותו גם ל-"' + targetName + '" וגם ל' + relLabel;

    modeCreateRow.appendChild(radioCreate);
    modeCreateRow.appendChild(createText);

    const parentFieldsWrap = document.createElement('div');
    parentFieldsWrap.id = 'newSharedParentFields';
    parentFieldsWrap.style.display = 'flex';
    parentFieldsWrap.style.flexWrap = 'wrap';
    parentFieldsWrap.style.gap = '8px';
    parentFieldsWrap.style.paddingRight = '22px';

    const parentFirstInput = document.createElement('input');
    parentFirstInput.type = 'text';
    parentFirstInput.id = 'sharedParentFirstName';
    parentFirstInput.placeholder = 'שם פרטי של ההורה המשותף *';
    parentFirstInput.style.marginBottom = '0';
    parentFirstInput.style.flex = '1';
    parentFirstInput.style.minWidth = '170px';

    const parentLastInput = document.createElement('input');
    parentLastInput.type = 'text';
    parentLastInput.id = 'sharedParentLastName';
    parentLastInput.placeholder = 'שם משפחה של ההורה';
    parentLastInput.value = targetPerson && targetPerson.last_name ? targetPerson.last_name : '';
    parentLastInput.style.marginBottom = '0';
    parentLastInput.style.flex = '1';
    parentLastInput.style.minWidth = '160px';

    const parentGenderSelect = document.createElement('select');
    parentGenderSelect.id = 'sharedParentGender';
    parentGenderSelect.style.marginBottom = '0';
    parentGenderSelect.innerHTML =
        '<option value="male">אב (זכר)</option>' +
        '<option value="female">אם (נקבה)</option>';

    parentFieldsWrap.appendChild(parentFirstInput);
    parentFieldsWrap.appendChild(parentLastInput);
    parentFieldsWrap.appendChild(parentGenderSelect);

    const modeExistingRow = document.createElement('label');
    modeExistingRow.style.display = 'flex';
    modeExistingRow.style.alignItems = 'center';
    modeExistingRow.style.gap = '8px';
    modeExistingRow.style.cursor = 'pointer';
    modeExistingRow.style.background = '#ffffff';
    modeExistingRow.style.border = '1px solid #bbf7d0';
    modeExistingRow.style.
