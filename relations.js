/**
 * חישוב דורות (1-based):
 * 1. שורשים (ללא הורים) מתחילים בדור 1, וכל ילד מקבל לפחות (דור ההורה הגבוה ביותר שלו + 1).
 * 2. אם לילד יש דור > 1 ולהורה שלו דור גבוה מ-(דור הילד - 1), מושכים את ההורה ל-(דור הילד - 1)
 *    (כך שהורה שנוסף לדמות בדור 7 ימוקם בדור 6 ולא בדור 1).
 * 3. בני זוג ללא הורים משלהם מסתנכרנים עם בן/בת הזוג.
 * 4. אם נוצר דור < 1, מזיזים את כל העץ למעלה באותו הפרש כך שדור 1 תמיד יהיה המינימלי.
 */
function computeExactGenerations(people, relationships, unionsList) {
    const list = Array.isArray(people) ? people : [];
    const rels = Array.isArray(relationships) ? relationships : [];
    const unions = Array.isArray(unionsList) ? unionsList : [];

    const allIds = list
        .map(function (p) { return String(p?.person_id ?? p?.id ?? '').trim(); })
        .filter(Boolean);

    const idSet = new Set(allIds);
    const parentsOf = new Map();
    const childrenOf = new Map();
    const spousesOf = new Map();

    allIds.forEach(function (id) {
        parentsOf.set(id, new Set());
        childrenOf.set(id, new Set());
        spousesOf.set(id, new Set());
    });

    rels.forEach(function (r) {
        if (!r) return;
        const pId = String(r.parent_id ?? '').trim();
        const cId = String(r.child_id ?? '').trim();
        if (!idSet.has(pId) || !idSet.has(cId) || pId === cId) return;
        parentsOf.get(cId).add(pId);
        childrenOf.get(pId).add(cId);
    });

    unions.forEach(function (u) {
        if (!u) return;
        const u1 = String(u.partner_1_id ?? '').trim();
        const u2 = String(u.partner_2_id ?? '').trim();
        if (!idSet.has(u1) || !idSet.has(u2) || u1 === u2) return;
        spousesOf.get(u1).add(u2);
        spousesOf.get(u2).add(u1);
    });

    const gen = new Map();

    allIds.forEach(function (id) {
        if (parentsOf.get(id).size === 0) {
            gen.set(id, 1);
        } else {
            gen.set(id, 2);
        }
    });

    const maxSteps = Math.max(50, allIds.length * 6);
    for (let step = 0; step < maxSteps; step++) {
        let changed = false;

        // 1. ילד חייב להיות לפחות (דור ההורה הגבוה ביותר שלו + 1)
        allIds.forEach(function (id) {
            const pSet = parentsOf.get(id);
            if (!pSet || pSet.size === 0) return;

            let maxParentGen = 0;
            pSet.forEach(function (pid) {
                const pg = gen.get(pid);
                if (typeof pg === 'number' && pg > maxParentGen) {
                    maxParentGen = pg;
                }
            });

            if (maxParentGen > 0) {
                const requiredChildGen = maxParentGen + 1;
                const currentGen = gen.get(id) ?? 1;
                if (currentGen < requiredChildGen) {
                    gen.set(id, requiredChildGen);
                    changed = true;
                }
            }
        });

        // 2. אם לילד יש דור > 1, ההורה שלו אמור להיות לפחות (דור הילד - 1)
        allIds.forEach(function (childId) {
            const cg = gen.get(childId);
            if (typeof cg !== 'number' || cg <= 1) return;

            const pSet = parentsOf.get(childId);
            if (!pSet || pSet.size === 0) return;

            const desiredParentGen = cg - 1;
            pSet.forEach(function (pid) {
                const pg = gen.get(pid);
                if (typeof pg === 'number' && pg > desiredParentGen) {
                    gen.set(pid, desiredParentGen);
                    changed = true;
                }
            });
        });

        // 3. סנכרון בני זוג שאין להם הורים משלהם
        allIds.forEach(function (id) {
            if (parentsOf.get(id).size > 0) return;
            const sSet = spousesOf.get(id);
            if (!sSet || sSet.size === 0) return;

            let highestSpouseGen = gen.get(id) ?? 1;
            sSet.forEach(function (sid) {
                const sg = gen.get(sid);
                if (typeof sg === 'number' && sg > highestSpouseGen) {
                    highestSpouseGen = sg;
                }
            });

            if (highestSpouseGen > (gen.get(id) ?? 1)) {
                gen.set(id, highestSpouseGen);
                changed = true;
            }
        });

        if (!changed) break;
    }

    // נרמול כך שהדור המינימלי בכל העץ יהיה תמיד 1 (ללא הזזה אם המינימום כבר 1)
    let minFound = Infinity;
    allIds.forEach(function (id) {
        const gVal = gen.get(id);
        if (typeof gVal === 'number' && gVal < minFound) {
            minFound = gVal;
        }
    });

    const shift = Number.isFinite(minFound) && minFound !== 1 ? (1 - minFound) : 0;
    const result = {};
    allIds.forEach(function (id) {
        const val = (gen.get(id) ?? 1) + shift;
        result[id] = Math.max(1, Math.floor(val));
    });

    return result;
}

(function initRelativeAddController() {
    function getActiveContextPersonId() {
        const candidates = [
            window.contextMenuPersonId,
            window.contextTargetPersonId,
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
