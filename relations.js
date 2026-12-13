/**
 * מחשב דורות (1-based) מלמעלה למטה:
 * - מי שאין לו הורים מתחיל בדור 1.
 * - כל ילד מקבל לפחות (דור ההורה הגבוה ביותר שלו + 1).
 * - בן/בת זוג ללא הורים מקבל את הדור של בן הזוג שלו, כך שאם מוסיפים הורה
 *   למישהו שהיה בדור 1, ההורה החדש יקבל דור 1 והילד (וכל צאצאיו) יעברו לדור 2 ומטה.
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

    // שורשים ללא הורים מתחילים בדור 1
    allIds.forEach(function (id) {
        if (parentsOf.get(id).size === 0) {
            gen.set(id, 1);
        }
    });

    const maxIterations = Math.max(25, allIds.length * 4);
    for (let iter = 0; iter < maxIterations; iter++) {
        let changed = false;

        // 1. דחיפת דורות כלפי מטה: כל ילד חייב להיות לפחות (דור הורה מקסימלי + 1)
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
                const currentGen = gen.get(id);
                if (currentGen === undefined || currentGen < requiredChildGen) {
                    gen.set(id, requiredChildGen);
                    changed = true;
                }
            }
        });

        // 2. סנכרון דור לבן/בת זוג שאין להם הורים משלהם
        allIds.forEach(function (id) {
            if (parentsOf.get(id).size > 0) return;
            const sSet = spousesOf.get(id);
            if (!sSet || sSet.size === 0) return;

            let targetSpouseGen = null;
            sSet.forEach(function (sid) {
                const sg = gen.get(sid);
                if (typeof sg === 'number' && sg >= 1) {
                    if (targetSpouseGen === null || sg < targetSpouseGen) {
                        targetSpouseGen = sg;
                    }
                }
            });

            if (targetSpouseGen !== null) {
                const currentGen = gen.get(id);
                if (currentGen === undefined || currentGen !== targetSpouseGen) {
                    gen.set(id, targetSpouseGen);
                    changed = true;
                }
            }
        });

        // 3. רשומות מנותקות שעדיין לא קיבלו דור מקבלות דור 1
        allIds.forEach(function (id) {
            if (gen.get(id) === undefined) {
                gen.set(id, 1);
                changed = true;
            }
        });

        if (!changed) break;
    }

    // נרמול כך שהדור הנמוך ביותר בתרשים יהיה תמיד 1
    let minFound = Infinity;
    gen.forEach(function (gVal) {
        if (typeof gVal === 'number' && gVal < minFound) {
            minFound = gVal;
        }
    });

    const shift = Number.isFinite(minFound) && minFound < 1 ? (1 - minFound) : 0;
    const result = {};
    allIds.forEach(function (id) {
        const val = (gen.get(id) ?? 1) + shift;
        result[id] = Math.max(1, Math.floor(val));
    });

    return result;
}
