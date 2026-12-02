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

async function safeQueryTreeRows(tableName, treeIdVal, orderByClause) {
    const tableExistsRes = await pool.query(
        `SELECT EXISTS (
            SELECT 1 FROM information_schema.tables
            WHERE table_schema = 'public' AND table_name = $1
        ) AS exists`,
        [tableName]
    );
    if (!tableExistsRes.rows[0]?.exists) {
        return { rows: [] };
    }

    const colTypeRes = await pool.query(
        `SELECT data_type
         FROM information_schema.columns
         WHERE table_schema = 'public' AND table_name = $1 AND column_name = 'tree_id'
         LIMIT 1`,
        [tableName]
    );
    const colType = String(colTypeRes.rows[0]?.data_type || '').toLowerCase();

    const whereClause = colType === 'uuid'
        ? 'WHERE tree_id = $1::uuid'
        : 'WHERE tree_id::text = $1::text';

    const sql = `SELECT * FROM ${tableName} ${whereClause} ${orderByClause ? `ORDER BY ${orderByClause}` : ''}`;
    return pool.query(sql, [String(treeIdVal)]);
}

app.get('/api/trees/:treeId/full', async (req, res) => {
    try {
        const rawTreeId = parseId(req.params.treeId);
        if (!rawTreeId) {
            return res.status(400).json({ error: 'מזהה אילן לא תקין' });
        }

        const treeIdTypeRes = await pool.query(
            `SELECT data_type
             FROM information_schema.columns
             WHERE table_schema = 'public' AND table_name = 'trees' AND column_name = 'tree_id'
             LIMIT 1`
        );
        const treeIdType = String(treeIdTypeRes.rows[0]?.data_type || '').toLowerCase();
        const treeWhere = treeIdType === 'uuid'
            ? 'WHERE tree_id = $1::uuid'
            : 'WHERE tree_id::text = $1::text';

        const treeCheck = await pool.query(`SELECT * FROM trees ${treeWhere} LIMIT 1`, [String(rawTreeId)]);
        if (treeCheck.rowCount === 0) {
            return res.status(404).json({ error: 'האילן לא נמצא' });
        }

        const [peopleOrder, relsOrder, unionsOrder] = await Promise.all([
            resolveOrderByColumn('individuals', 'person_id'),
            resolveOrderByColumn('relationships', 'relationship_id'),
            resolveOrderByColumn('unions', 'union_id')
        ]);

        const [peopleRes, relsRes, unionsRes] = await Promise.all([
            safeQueryTreeRows('individuals', rawTreeId, peopleOrder),
            safeQueryTreeRows('relationships', rawTreeId, relsOrder),
            safeQueryTreeRows('unions', rawTreeId, unionsOrder)
        ]);

        res.json({
            tree: treeCheck.rows[0],
            people: peopleRes.rows,
            relationships: relsRes.rows,
            unions: unionsRes.rows
        });
    } catch (err) {
        console.error('[GET /api/trees/:treeId/full]', err);
        res.status(500).json({
            error: 'שגיאה בטעינת נתוני האילן',
            details: err && err.message ? err.message : String(err),
            code: err && err.code ? err.code : null
        });
    }
});
