(function initRelativeAddController() {
    function getActiveContextPersonId() {
        const candidates = [
            window.contextMenuPersonId,
            window.ctxPersonId,
            window.selectedContextPersonId,
            window.selectedPersonId,
            window.currentPersonId,
            window.editingPersonId
        ];
        for (let i = 0; i < candidates.length; i++) {
            const val = candidates[i];
            if (val !== undefined && val !== null && String(val).trim() !== '') {
                return String(val).trim();
            }
        }
        const menu = document.getElementById('contextMenu');
        if (menu && menu.dataset && menu.dataset.personId && String(menu.dataset.personId).trim() !== '') {
            return String(menu.dataset.personId).trim();
        }
        return '';
    }

    function hideContextMenuPopup() {
        const menu = document.getElementById('contextMenu');
        if (!menu) return;
        menu.style.display = 'none';
        menu.classList.remove('open', 'show', 'visible', 'active');
    }

    function getRelationLabelHe(relType) {
        const map = {
            spouse_married: 'בן/בת זוג (נשואים)',
            spouse_divorced: 'גרוש/ה',
            father: 'אבא',
            mother: 'אמא',
            brother: 'אח',
            sister: 'אחות',
            son: 'בן',
            daughter: 'בת',
            child: 'צאצא'
        };
        return map[relType] || 'קרוב/ת משפחה';
    }

    function populateExistingPersonDropdown(targetPersonId) {
        const select = document.getElementById('existingPersonSelect');
        const box = document.getElementById('existingPersonBox');
        if (!select) return;

        const sourceMap =
            (typeof peopleMap !== 'undefined' && peopleMap && typeof peopleMap === 'object') ? peopleMap :
            (typeof currentPeopleMap !== 'undefined' && currentPeopleMap && typeof currentPeopleMap === 'object') ? currentPeopleMap :
            (window.peopleMap && typeof window.peopleMap === 'object') ? window.peopleMap :
            null;

        select.innerHTML = '<option value="">-- בחרי אדם קיים מהרשימה --</option>';

        if (!sourceMap) {
            if (box) box.style.display = 'block';
            return;
        }

        const entries = Object.values(sourceMap)
            .filter(function (p) {
                if (!p) return false;
                const pid = String(p.person_id ?? p.id ?? '').trim();
                return pid !== '' && pid !== String(targetPersonId || '').trim();
            })
            .sort(function (a, b) {
                const nameA = typeof formatFullName === 'function'
                    ? formatFullName(a)
                    : ([a.first_name, a.last_name].filter(Boolean).join(' ').trim() || String(a.person_id ?? a.id));
                const nameB = typeof formatFullName === 'function'
                    ? formatFullName(b)
                    : ([b.first_name, b.last_name].filter(Boolean).join(' ').trim() || String(b.person_id ?? b.id));
                return String(nameA).localeCompare(String(nameB), 'he');
            });

        entries.forEach(function (p) {
            const pid = String(p.person_id ?? p.id ?? '').trim();
            const label = typeof formatFullName === 'function'
                ? formatFullName(p)
                : ([p.first_name, p.last_name].filter(Boolean).join(' ').trim() || ('רשומה #' + pid));
            const opt = document.createElement('option');
            opt.value = pid;
            opt.textContent = label + ' (#' + pid + ')';
            select.appendChild(opt);
        });

        if (box) {
            box.style.display = 'block';
        }
    }

    function startRelativeAdd(relType) {
        hideContextMenuPopup();

        const normalizedType = String(relType || 'child').trim();
        const targetPersonId = getActiveContextPersonId();

        window.pendingRelativeRelation = normalizedType;
        window.pendingRelativeTargetId = targetPersonId;

        const formBox = document.getElementById('personFormBox');
        const formTitle = document.getElementById('formTitle');
        const genderSelect = document.getElementById('gender');
        const firstNameInput = document.getElementById('firstName');
        const btnCancelEdit = document.getElementById('btnCancelEdit');
        const btnDeleteEditingPerson = document.getElementById('btnDeleteEditingPerson');

        if (typeof window.editingPersonId !== 'undefined') {
            window.editingPersonId = null;
        }
        if (btnDeleteEditingPerson) {
            btnDeleteEditingPerson.style.display = 'none';
        }
        if (btnCancelEdit) {
            btnCancelEdit.style.display = 'inline-block';
        }

        const relLabel = getRelationLabelHe(normalizedType);
        let targetName = targetPersonId ? ('עבור #' + targetPersonId) : '';
        const sourceMap =
            (typeof peopleMap !== 'undefined' && peopleMap && typeof peopleMap === 'object') ? peopleMap :
            (typeof currentPeopleMap !== 'undefined' && currentPeopleMap && typeof currentPeopleMap === 'object') ? currentPeopleMap :
            (window.peopleMap && typeof window.peopleMap === 'object') ? window.peopleMap :
            null;

        if (targetPersonId && sourceMap && sourceMap[targetPersonId]) {
            const tp = sourceMap[targetPersonId];
            targetName = typeof formatFullName === 'function'
                ? formatFullName(tp)
                : ([tp.first_name, tp.last_name].filter(Boolean).join(' ').trim() || ('#' + targetPersonId));
        }

        if (formTitle) {
            formTitle.textContent = targetName
                ? ('2. הוספת / חיבור ' + relLabel + ' עבור: ' + targetName)
                : ('2. הוספת / חיבור ' + relLabel);
        }

        if (genderSelect) {
            if (normalizedType === 'father' || normalizedType === 'brother' || normalizedType === 'son') {
                genderSelect.value = 'male';
            } else if (normalizedType === 'mother' || normalizedType === 'sister' || normalizedType === 'daughter') {
                genderSelect.value = 'female';
            } else if (normalizedType === 'child') {
                genderSelect.value = 'unknown';
            }
        }

        populateExistingPersonDropdown(targetPersonId);

        if (typeof window.onRelativeAddModeStarted === 'function') {
            window.onRelativeAddModeStarted({
                relType: normalizedType,
                targetPersonId: targetPersonId
            });
        }

        if (formBox) {
            formBox.scrollIntoView({ behavior: 'smooth', block: 'start' });
        }
        if (firstNameInput) {
            setTimeout(function () {
                firstNameInput.focus();
            }, 120);
        }
    }

    window.startRelativeAdd = startRelativeAdd;
    if (typeof globalThis !== 'undefined') {
        globalThis.startRelativeAdd = startRelativeAdd;
    }
})();
