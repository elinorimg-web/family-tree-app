async function resolveOrderByColumn(tableName, preferredCol) {
    const res = await pool.query(
        `SELECT column_name
         FROM information_schema.columns
         WHERE table_schema = 'public' AND table_name = $1`,
        [tableName]
    );
    const cols = res.rows.map(r => r.column_name);
    if (cols.includes(preferredCol)) return `${preferredCol} ASC`;
    if (cols.includes('id')) return 'id ASC';
    return null;
}

app.get('/api/trees/:treeId/full', async (req, res) => {
    try {
        const rawTreeId = parseId(req.params.treeId);
        if (!rawTreeId) {
            return res.status(400).json({ error: 'מזהה אילן לא תקין' });
        }

        const treeIdType = await getColumnDataType('trees', 'tree_id');
        const indTreeIdType = await getColumnDataType('individuals', 'tree_id');
        const relTreeIdType = await getColumnDataType('relationships', 'tree_id');
        const unionTreeIdType = await getColumnDataType('unions', 'tree_id');

        const treeIdParam = coerceParamForType(rawTreeId, treeIdType);
        const indTreeIdParam = coerceParamForType(rawTreeId, indTreeIdType);
        const relTreeIdParam = coerceParamForType(rawTreeId, relTreeIdType);
        const unionTreeIdParam = coerceParamForType(rawTreeId, unionTreeIdType);

        const treeCheck = await pool.query('SELECT * FROM trees WHERE tree_id = $1', [treeIdParam]);
        if (treeCheck.rowCount === 0) {
            return res.status(404).json({ error: 'האילן לא נמצא' });
        }

        const [peopleOrder, relsOrder, unionsOrder] = await Promise.all([
            resolveOrderByColumn('individuals', 'person_id'),
            resolveOrderByColumn('relationships', 'relationship_id'),
            resolveOrderByColumn('unions', 'union_id')
        ]);

        const peopleSql = `SELECT * FROM individuals WHERE tree_id = $1 ${peopleOrder ? `ORDER BY ${peopleOrder}` : ''}`;
        const relsSql = `SELECT * FROM relationships WHERE tree_id = $1 ${relsOrder ? `ORDER BY ${relsOrder}` : ''}`;
        const unionsSql = `SELECT * FROM unions WHERE tree_id = $1 ${unionsOrder ? `ORDER BY ${unionsOrder}` : ''}`;

        const [peopleRes, relsRes, unionsRes] = await Promise.all([
            pool.query(peopleSql, [indTreeIdParam]),
            pool.query(relsSql, [relTreeIdParam]),
            pool.query(unionsSql, [unionTreeIdParam])
        ]);

        res.json({
            tree: treeCheck.rows[0],
            people: peopleRes.rows,
            relationships: relsRes.rows,
            unions: unionsRes.rows
        });
    } catch (err) {
        console.error('[GET /api/trees/:treeId/full]', err);
        res.status(500).json({ error: 'שגיאה בטעינת נתוני האילן', details: err.message });
    }
});
