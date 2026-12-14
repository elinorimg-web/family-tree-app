/**
 * חישוב דורות (1-based):
 * 1. מכבד manual_gen אם הוגדר לרשומה.
 * 2. שורשים (ללא הורים) מתחילים בדור 1, וכל ילד מקבל לפחות (דור ההורה הגבוה ביותר שלו + 1).
 * 3. אם לילד יש דור > 1 ולהורה שלו (ללא הורים משלו וללא manual_gen) דור נמוך מ-(דור הילד - 1),
 *    ממקמים את ההורה ב-(דור הילד - 1) (למשל דור 6 עבור ילד בדור 7).
 * 4. בני זוג ללא הורים משלהם וללא manual_gen מסתנכרנים עם בן/בת הזוג.
 */
function computeExactGenerations(people, relationships, unionsList) {
    const list = Array.isArray(people) ? people : [];
    const rels = Array.isArray(relationships) ? relationships : [];
    const unions = Array.isArray(unionsList) ? unionsList : [];

    const personById = new Map();
    const allIds = [];

    list.forEach(function (p) {
        if (!p) return;
        const pid = String(p.person_id ?? p.id ?? '').trim();
        if (!pid) return;
        personById.set(pid, p);
        allIds.push(pid);
    });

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

    function getManualGen(id) {
        const p = personById.get(id);
        if (!p) return null;
        const raw = p.manual_gen;
        if (raw === null || raw === undefined || String(raw).trim() === '') return null;
        const num = Number(raw);
        if (!Number.isFinite(num)) return null;
        return Math.max(1, Math.min(25, Math.floor(num)));
    }

    const gen = new Map();
    const anchoredParents = new Set();

    allIds.forEach(function (id) {
        const manual = getManualGen(id);
        if (manual !== null) {
            gen.set(id, manual);
        } else {
            gen.set(id, 1);
        }
    });

    const maxSteps = Math.max(50, allIds.length * 6);
    for (let step = 0; step < maxSteps; step++) {
        let changed = false;

        // 1. מיקום הורה (ללא הורים משלו וללא manual_gen) בדור (דור הילד - 1) כאשר הילד בדור > 1
        allIds.forEach(function (childId) {
            const cg = gen.get(childId);
            if (typeof cg !== 'number' || cg <= 1) return;

            const pSet = parentsOf.get(childId);
            if (!pSet || pSet.size === 0) return;

            const desiredParentGen = cg - 1;
            pSet.forEach(function (pid) {
                if (getManualGen(pid) !== null) return;
                if (parentsOf.get(pid).size === 0) {
                    const currentPg = gen.get(pid);
                    if (currentPg !== desiredParentGen) {
                        gen.set(pid, desiredParentGen);
                        anchoredParents.add(pid);
                        changed = true;
                    }
                    spousesOf.get(pid).forEach(function (sid) {
                        if (getManualGen(sid) !== null) return;
                        if (parentsOf.get(sid).size === 0 && gen.get(sid) !== desiredParentGen) {
                            gen.set(sid, desiredParentGen);
                            anchoredParents.add(sid);
                            changed = true;
                        }
                    });
                }
            });
        });

        // 2. דחיפת ילדים כלפי מטה לפי הורים (אם אין לילד manual_gen)
        allIds.forEach(function (id) {
            if (getManualGen(id) !== null) return;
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
                const requiredChildGen = Math.min(25, maxParentGen + 1);
                const currentGen = gen.get(id) ?? 1;
                if (currentGen < requiredChildGen) {
                    gen.set(id, requiredChildGen);
                    changed = true;
                }
            }
        });

        // 3. סנכרון בני זוג שאין להם הורים משלהם ואין להם manual_gen
        allIds.forEach(function (id) {
            if (getManualGen(id) !== null) return;
            if (parentsOf.get(id).size > 0 || anchoredParents.has(id)) return;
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

    const result = {};
    allIds.forEach(function (id) {
        const val = gen.get(id) ?? 1;
        result[id] = Math.max(1, Math.min(25, Math.floor(val)));
    });

    return result;
}

window.computeExactGenerations = computeExactGenerations;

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
