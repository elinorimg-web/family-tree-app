function computeExactGenerations(people, relationships, unionsList) {
    const gen = {};
    const peopleMap = {};
    people.forEach(p => {
        peopleMap[p.person_id] = p;
        gen[p.person_id] = null;
    });

    const parentsOf = {};
    const childrenOf = {};
    const spousesOf = {};

    people.forEach(p => {
        parentsOf[p.person_id] = [];
        childrenOf[p.person_id] = [];
        spousesOf[p.person_id] = [];
    });

    (relationships || []).forEach(r => {
        if (!peopleMap[r.parent_id] || !peopleMap[r.child_id]) return;
        if (!parentsOf[r.child_id].includes(r.parent_id)) parentsOf[r.child_id].push(r.parent_id);
        if (!childrenOf[r.parent_id].includes(r.child_id)) childrenOf[r.parent_id].push(r.child_id);
    });

    (unionsList || []).forEach(u => {
        if (!peopleMap[u.partner_1_id] || !peopleMap[u.partner_2_id]) return;
        const status = u.union_status || 'married';
        if (!spousesOf[u.partner_1_id].some(s => s.id === u.partner_2_id && s.status === status)) {
            spousesOf[u.partner_1_id].push({ id: u.partner_2_id, status });
        }
        if (!spousesOf[u.partner_2_id].some(s => s.id === u.partner_1_id && s.status === status)) {
            spousesOf[u.partner_2_id].push({ id: u.partner_1_id, status });
        }
    });

    // שלב 1: אתחול דורות מוגדרים ידנית (manual_gen) או שורשים שאין להם הורים
    people.forEach(p => {
        if (typeof p.manual_gen === 'number' && !Number.isNaN(p.manual_gen)) {
            gen[p.person_id] = p.manual_gen;
        }
    });

    people.forEach(p => {
        if (gen[p.person_id] === null && parentsOf[p.person_id].length === 0) {
            gen[p.person_id] = 0;
        }
    });

    // שלב 2: סנכרון איטרטיבי בין הורים לילדים ובין בני זוג
    let changed = true;
    let guard = 0;
    while (changed && guard < 200) {
        changed = false;
        guard += 1;

        // ילד צריך להיות לפחות דור אחד מתחת להורה בעל הדור הגבוה ביותר
        people.forEach(p => {
            const pGen = gen[p.person_id];
            if (pGen === null) return;

            childrenOf[p.person_id].forEach(cid => {
                const parentGens = parentsOf[cid]
                    .map(pid => gen[pid])
                    .filter(g => g !== null);
                const neededChildGen = parentGens.length > 0 ? Math.max(...parentGens) + 1 : pGen + 1;

                if (gen[cid] === null || gen[cid] < neededChildGen) {
                    const childObj = peopleMap[cid];
                    const hasManual = childObj && typeof childObj.manual_gen === 'number' && !Number.isNaN(childObj.manual_gen);
                    if (!hasManual || neededChildGen > childObj.manual_gen) {
                        gen[cid] = neededChildGen;
                        changed = true;
                    }
                }
            });

            // בני זוג מיושרים לאותו דור (אם לא נקבע לבן הזוג manual_gen מפורש שגבוה יותר)
            spousesOf[p.person_id].forEach(sp => {
                const spObj = peopleMap[sp.id];
                const spHasManual = spObj && typeof spObj.manual_gen === 'number' && !Number.isNaN(spObj.manual_gen);
                if (gen[sp.id] === null) {
                    gen[sp.id] = pGen;
                    changed = true;
                } else if (!spHasManual && gen[sp.id] !== pGen) {
                    const maxSpGen = Math.max(gen[sp.id], pGen);
                    if (gen[sp.id] !== maxSpGen) {
                        gen[sp.id] = maxSpGen;
                        changed = true;
                    }
                }
            });
        });
    }

    // שלב 3: מיפוי לכל אדם שעדיין נשאר ללא דור
    people.forEach(p => {
        if (gen[p.person_id] === null) gen[p.person_id] = 0;
    });

    // שלב 4: נרמול כך שהדור המינימלי תמיד 0
    const values = Object.values(gen);
    const minGen = values.length > 0 ? Math.min(...values) : 0;
    if (minGen !== 0) {
        Object.keys(gen).forEach(id => {
            gen[id] = gen[id] - minGen;
        });
    }

    return gen;
}

/**
 * סידור אופקי חכם של רשימת אנשים באותו דור:
 * מרכז אדם שיש לו מספר בני זוג בין בני הזוג שלו (למשל גרושים משמאל, נשואים מימין)
 * כדי למנוע חפיפות וקווים ארוכים כשיש ריבוי נישואין.
 */
function orderGenerationSpouses(genIds, unionsList, peopleMap) {
    const idSet = new Set(genIds);
    const placed = new Set();
    const result = [];

    function getPartnersInSameGen(personId) {
        const partners = [];
        const seen = new Set();
        (unionsList || []).forEach(u => {
            let otherId = null;
            if (u.partner_1_id === personId && idSet.has(u.partner_2_id)) otherId = u.partner_2_id;
            if (u.partner_2_id === personId && idSet.has(u.partner_1_id)) otherId = u.partner_1_id;
            if (otherId && !seen.has(otherId)) {
                seen.add(otherId);
                partners.push({ id: otherId, status: u.union_status || 'married' });
            }
        });
        return partners;
    }

    genIds.forEach(id => {
        if (placed.has(id)) return;
        const partners = getPartnersInSameGen(id).filter(p => !placed.has(p.id));

        if (partners.length <= 1) {
            result.push(id);
            placed.add(id);
            partners.forEach(p => {
                if (!placed.has(p.id)) {
                    result.push(p.id);
                    placed.add(p.id);
                }
            });
            return;
        }

        // כשיש 2+ בני זוג: שמים חלק משמאל וחלק מימין כדי שהאדם המרכזי יישב באמצע
        const leftGroup = [];
        const rightGroup = [];
        partners.forEach((p, idx) => {
            if (p.status === 'divorced' && leftGroup.length <= rightGroup.length) {
                leftGroup.push(p.id);
            } else if (idx % 2 === 0) {
                leftGroup.push(p.id);
            } else {
                rightGroup.push(p.id);
            }
        });

        [...leftGroup, id, ...rightGroup].forEach(pid => {
            if (!placed.has(pid)) {
                result.push(pid);
                placed.add(pid);
            }
        });
    });

    genIds.forEach(id => {
        if (!placed.has(id)) {
            result.push(id);
            placed.add(id);
        }
    });

    return result;
}

async function shiftAllDownExcept(exceptId) {
    const updates = [];
    Object.keys(currentPeopleMap).forEach(pid => {
        if (pid === exceptId) return;
        const oldG = lastComputedGen[pid] !== undefined ? lastComputedGen[pid] : 0;
        updates.push(
            fetch('/api/individuals/' + pid + '/gen', {
                method: 'PATCH',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ manual_gen: oldG + 1 })
            })
        );
    });
    await Promise.all(updates);
}
