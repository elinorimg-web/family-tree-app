/**
 * חישוב דורות (1-based) שמונע העלאה שגויה של אנשים לדור 1:
 * 1. שורשים (ללא הורים) מתחילים בדור 1.
 * 2. כל ילד מקבל לפחות (דור ההורה הגבוה ביותר שלו + 1).
 * 3. אם לאדם אין הורים משלו ויש לו בן/בת זוג בדור גבוה מ-1, הוא יתאים לדור של בן/בת הזוג
 *    (ולא ייעצר בדור 1 אם בן/בת הזוג בדור עמוק יותר).
 * 4. בסיום, אם מסיבה כלשהי הדור המינימלי גבוה מ-1, נזיז את כל העץ למעלה כך שדור 1 תמיד יתחיל מ-1.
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
    const spousesOf = new Map();

    allIds.forEach(function (id) {
        parentsOf.set(id, new Set());
        spousesOf.set(id, new Set());
    });

    rels.forEach(function (r) {
        if (!r) return;
        const pId = String(r.parent_id ?? '').trim();
        const cId = String(r.child_id ?? '').trim();
        if (!idSet.has(pId) || !idSet.has(cId) || pId === cId) return;
        parentsOf.get(cId).add(pId);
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

    // אתחול: שורשים ללא הורים מתחילים בדור 1, ומי שיש לו הורים מתחיל לפחות ב-2
    allIds.forEach(function (id) {
        if (parentsOf.get(id).size === 0) {
            gen.set(id, 1);
        } else {
            gen.set(id, 2);
        }
    });

    const maxSteps = Math.max(40, allIds.length * 5);
    for (let step = 0; step < maxSteps; step++) {
        let changed = false;

        // 1. אכיפת כלל הורה -> ילד: דור הילד >= דור ההורה + 1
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

        // 2. אם לאדם אין הורים משלו, ובן/בת זוגו נמצא בדור גבוה יותר, נתאים אותו לדור הגבוה
        // (כך בן זוג שנוסף לא יישאר בדור 1 כשבן הזוג שלו בדור 2/3)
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

    // נרמול כך שדור 1 תמיד יתחיל מ-1 אם כל הרשומות הוזזו
    let minFound = Infinity;
    allIds.forEach(function (id) {
        const gVal = gen.get(id);
        if (typeof gVal === 'number' && gVal < minFound) {
            minFound = gVal;
        }
    });

    const shift = Number.isFinite(minFound) && minFound > 1 ? -(minFound - 1) : 0;
    const result = {};
    allIds.forEach(function (id) {
        const val = (gen.get(id) ?? 1) + shift;
        result[id] = Math.max(1, Math.floor(val));
    });

    return result;
}
