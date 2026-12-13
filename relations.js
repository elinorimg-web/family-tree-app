/**
 * חישוב דורות (1-based) ללא ערבוב דורות:
 * 1. כל מי שאין לו הורים מתחיל בדור 1.
 * 2. כל ילד מקבל לפחות (דור ההורה המקסימלי שלו + 1) — חד-כיווני מלמעלה למטה.
 *    לכן הוספת הורה למי שהיה בדור 1 מעבירה את ההורה לדור 1 ואת הילד (וצאצאיו) לדור 2 ומטה.
 * 3. רק לאחר שכל קשרי ההורה-ילד התייצבו, מי שאין לו הורים בכלל אבל יש לו בן/בת זוג
 *    שכבר קיבל דור, יקבל את הדור של בן/בת הזוג (אם הדבר לא מפר הורה-ילד).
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

    // שלב 1: כל מי שאין לו הורים מתחיל בדור 1
    allIds.forEach(function (id) {
        if (parentsOf.get(id).size === 0) {
            gen.set(id, 1);
        }
    });

    // שלב 2: דחיפה חד-כיוונית מלמעלה למטה לפי הורים בלבד
    const maxParentSteps = Math.max(30, allIds.length * 4);
    for (let step = 0; step < maxParentSteps; step++) {
        let changed = false;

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

        if (!changed) break;
    }

    // שלב 3: למי שאין הורים בכלל אבל יש לו בן/בת זוג עם דור, נתאים את הדור (תוך שמירה על הורה < ילד)
    for (let sStep = 0; sStep < 10; sStep++) {
        let sChanged = false;

        allIds.forEach(function (id) {
            if (parentsOf.get(id).size > 0) return;
            const sSet = spousesOf.get(id);
            if (!sSet || sSet.size === 0) return;

            let spouseGen = null;
            sSet.forEach(function (sid) {
                const sg = gen.get(sid);
                if (typeof sg === 'number' && sg >= 1) {
                    if (spouseGen === null || sg < spouseGen) {
                        spouseGen = sg;
                    }
                }
            });

            if (spouseGen !== null && gen.get(id) !== spouseGen) {
                gen.set(id, spouseGen);
                sChanged = true;
            }
        });

        // אם התאמת בן/בת זוג שינתה דור של הורה, נדחוף שוב ילדים כלפי מטה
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
                if ((gen.get(id) ?? 1) < requiredChildGen) {
                    gen.set(id, requiredChildGen);
                    sChanged = true;
                }
            }
        });

        if (!sChanged) break;
    }

    // שלב 4: רשומות מנותקות לגמרי מקבלות דור 1
    allIds.forEach(function (id) {
        if (gen.get(id) === undefined) {
            gen.set(id, 1);
        }
    });

    // נרמול כך שהדור המינימלי תמיד יהיה 1
    let minFound = Infinity;
    gen.forEach(function (gVal) {
        if (typeof gVal === 'number' && gVal < minFound) {
            minFound = gVal;
        }
    });

    const shift = Number.isFinite(minFound) && minFound < 1 ? (1 - minFound) : 0;
    const result = {};
    allIds.forEach(function (id) {
        result[id] = Math.max(1, Math.floor((gen.get(id) ?? 1) + shift));
    });

    return result;
}
