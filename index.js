const express = require('express');
const path = require('path');
const cors = require('cors');
const crypto = require('crypto');
const { Pool } = require('pg');

const app = express();
const PORT = process.env.PORT || 3000;

app.use(cors());
app.use(express.json());
app.use(express.static(__dirname));

function stripSslQueryParams(rawUrl) {
    try {
        const parsed = new URL(rawUrl);
        parsed.searchParams.delete('sslmode');
        parsed.searchParams.delete('sslrootcert');
        parsed.searchParams.delete('sslcert');
        parsed.searchParams.delete('sslkey');
        return parsed.toString();
    } catch (_) {
        return rawUrl
            .replace(/([?&])(sslmode|sslrootcert|sslcert|sslkey)=[^&]*/gi, '$1')
            .replace(/[?&]$/, '');
    }
}

function buildPoolConfigFromUrl(rawInput) {
    if (!rawInput || typeof rawInput !== 'string') return null;

    let s = rawInput.trim();
    s = s.replace(/^DATABASE_URL\s*=\s*/i, '').replace(/^psql\s+/i, '').trim();
    s = s.replace(/^["'`]+|["'`]+$/g, '').trim();

    const schemeMatch = s.match(/postgres(?:ql)?:\/\/[^\s"'`]+/i);
    if (schemeMatch) {
        s = schemeMatch[0];
    }

    if (!s) return null;

    const cleanUrl = stripSslQueryParams(s);
    const useSsl =
        s.includes('sslmode=require') ||
        s.includes('aivencloud.com') ||
        s.includes('render.com') ||
        process.env.PGSSLMODE === 'require' ||
        process.env.NODE_ENV === 'production';

    return {
        connectionString: cleanUrl,
        ssl: useSsl ? { rejectUnauthorized: false } : false
    };
}

const poolConfig = buildPoolConfigFromUrl(process.env.DATABASE_URL);
if (!poolConfig) {
    console.warn('[WARN] DATABASE_URL אינו מוגדר או ריק במשתני הסביבה.');
}

const pool = new Pool(
    poolConfig || {
        connectionString: process.env.DATABASE_URL || ''
    }
);

function parseId(raw) {
    if (raw === undefined || raw === null) return null;
    const str = String(raw).trim();
    if (!str) return null;
    return str;
}

const columnMetaCache = new Map();

async function getColumnMeta(tableName, columnName) {
    const key = `${tableName}.${columnName}`;
    if (columnMetaCache.has(key)) return columnMetaCache.get(key);

    const res = await pool.query(
        `SELECT data_type, udt_name
         FROM information_schema.columns
         WHERE table_schema = 'public' AND table_name = $1 AND column_name = $2
         LIMIT 1`,
        [tableName, columnName]
    );

    const row = res.rows[0] || null;
    const meta = row
        ? {
              dataType: String(row.data_type || '').toLowerCase(),
              udtName: String(row.udt_name || '').toLowerCase()
          }
        : null;

    columnMetaCache.set(key, meta);
    return meta;
}

async function getSqlKeyType(tableName, columnName, fallback = 'TEXT') {
    const meta = await getColumnMeta(tableName, columnName);
    if (!meta) return fallback;
    if (meta.udtName === 'uuid' || meta.dataType === 'uuid') return 'UUID';
    if (meta.udtName === 'int4' || meta.dataType === 'integer') return 'INTEGER';
    if (meta.udtName === 'int8' || meta.dataType === 'bigint') return 'BIGINT';
    return 'TEXT';
}

async function coerceParam(val, tableName, columnName) {
    if (val === null || val === undefined) return null;
    const meta = await getColumnMeta(tableName, columnName);
    if (!meta) return String(val);
    if (meta.udtName === 'int4' || meta.udtName === 'int2' || meta.dataType === 'integer' || meta.dataType === 'smallint') {
        const n = Number(val);
        return Number.isFinite(n) ? n : val;
    }
    return String(val);
}

async function ensureRelationalTables(clientOrPool = pool) {
    const treeIdSqlType = await getSqlKeyType('trees', 'tree_id', 'TEXT');
    const personIdSqlType = await getSqlKeyType('individuals', 'person_id', 'TEXT');

    await clientOrPool.query(`
        CREATE TABLE IF NOT EXISTS relationships (
            relationship_id SERIAL PRIMARY KEY,
            tree_id ${treeIdSqlType} NOT NULL REFERENCES trees(tree_id) ON DELETE CASCADE,
            parent_id ${personIdSqlType} NOT NULL REFERENCES individuals(person_id) ON DELETE CASCADE,
            child_id ${personIdSqlType} NOT NULL REFERENCES individuals(person_id) ON DELETE CASCADE,
            created_at TIMESTAMP DEFAULT NOW(),
            UNIQUE(tree_id, parent_id, child_id)
        );
    `);

    await clientOrPool.query(`
        CREATE TABLE IF NOT EXISTS unions (
            union_id SERIAL PRIMARY KEY,
            tree_id ${treeIdSqlType} NOT NULL REFERENCES trees(tree_id) ON DELETE CASCADE,
            partner_1_id ${personIdSqlType} NOT NULL REFERENCES individuals(person_id) ON DELETE CASCADE,
            partner_2_id ${personIdSqlType} NOT NULL REFERENCES individuals(person_id) ON DELETE CASCADE,
            union_status TEXT DEFAULT 'married',
            created_at TIMESTAMP DEFAULT NOW()
        );
    `);
}

async function ensureSchema() {
    if (!poolConfig) {
        console.warn('[WARN] Skipping schema init: DATABASE_URL is missing.');
        return;
    }

    const client = await pool.connect();
    try {
        await client.query(`
            CREATE TABLE IF NOT EXISTS trees (
                tree_id TEXT PRIMARY KEY,
                owner_email TEXT,
                title TEXT NOT NULL,
                created_at TIMESTAMP DEFAULT NOW()
            );
        `);

        const treeIdSqlType = await getSqlKeyType('trees', 'tree_id', 'TEXT');

        await client.query(`
            CREATE TABLE IF NOT EXISTS individuals (
                person_id TEXT PRIMARY KEY,
                tree_id ${treeIdSqlType} NOT NULL REFERENCES trees(tree_id) ON DELETE CASCADE,
                first_name TEXT NOT NULL,
                last_name TEXT,
                maiden_name TEXT,
                gender TEXT DEFAULT 'unknown',
                occupation TEXT,
                birth_date_approx TEXT,
                birth_place TEXT,
                is_living BOOLEAN DEFAULT TRUE,
                death_type TEXT DEFAULT 'regular',
                death_date_approx TEXT,
                burial_place TEXT,
                link_1 TEXT,
                link_2 TEXT,
                notes TEXT,
                manual_gen INTEGER,
                created_at TIMESTAMP DEFAULT NOW()
            );
        `);

        await client.query(`
            ALTER TABLE individuals ADD COLUMN IF NOT EXISTS maiden_name TEXT;
            ALTER TABLE individuals ADD COLUMN IF NOT EXISTS occupation TEXT;
            ALTER TABLE individuals ADD COLUMN IF NOT EXISTS birth_date_approx TEXT;
            ALTER TABLE individuals ADD COLUMN IF NOT EXISTS birth_place TEXT;
            ALTER TABLE individuals ADD COLUMN IF NOT EXISTS is_living BOOLEAN DEFAULT TRUE;
            ALTER TABLE individuals ADD COLUMN IF NOT EXISTS death_type TEXT DEFAULT 'regular';
            ALTER TABLE individuals ADD COLUMN IF NOT EXISTS death_date_approx TEXT;
            ALTER TABLE individuals ADD COLUMN IF NOT EXISTS burial_place TEXT;
            ALTER TABLE individuals ADD COLUMN IF NOT EXISTS link_1 TEXT;
            ALTER TABLE individuals ADD COLUMN IF NOT EXISTS link_2 TEXT;
            ALTER TABLE individuals ADD COLUMN IF NOT EXISTS notes TEXT;
            ALTER TABLE individuals ADD COLUMN IF NOT EXISTS manual_gen INTEGER;
        `);

        await ensureRelationalTables(client);
    } finally {
        client.release();
    }
}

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

async function safeQueryTreeRows(tableName, rawTreeId, orderByClause) {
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

    const meta = await getColumnMeta(tableName, 'tree_id');
    const isUuid = meta && (meta.udtName === 'uuid' || meta.dataType === 'uuid');
    const whereClause = isUuid
        ? 'WHERE tree_id = $1::uuid'
        : 'WHERE tree_id::text = $1::text';

    const sql = `SELECT * FROM ${tableName} ${whereClause} ${orderByClause ? `ORDER BY ${orderByClause}` : ''}`;
    return pool.query(sql, [String(rawTreeId)]);
}

async function queryTreesWithCounts() {
    const colsRes = await pool.query(`
        SELECT column_name
        FROM information_schema.columns
        WHERE table_schema = 'public' AND table_name = 'trees'
    `);
    const cols = colsRes.rows.map(r => r.column_name);

    const idCol = cols.includes('tree_id') ? 'tree_id' : (cols.includes('id') ? 'id' : null);
    const emailCol = cols.includes('owner_email')
        ? 'owner_email'
        : (cols.includes('email') ? 'email' : null);

    const selectParts = ['t.*'];
    if (idCol && idCol !== 'tree_id') {
        selectParts.push(`t.${idCol} AS tree_id`);
    }
    if (emailCol && emailCol !== 'owner_email') {
        selectParts.push(`t.${emailCol} AS owner_email`);
    }

    const joinKey = idCol ? `t.${idCol}::text = i.tree_id::text` : 'FALSE';
    selectParts.push(`COUNT(i.person_id)::int AS people_count`);
    selectParts.push(`COUNT(i.person_id)::int AS records_count`);
    selectParts.push(`COUNT(i.person_id)::int AS count`);
    selectParts.push(`COUNT(i.person_id)::int AS total_people`);

    const groupByParts = cols.map(c => `t.${c}`);
    const orderSql = idCol ? `ORDER BY t.${idCol} DESC` : '';

    const sql = `
        SELECT ${selectParts.join(', ')}
        FROM trees t
        LEFT JOIN individuals i ON ${joinKey}
        ${groupByParts.length > 0 ? `GROUP BY ${groupByParts.join(', ')}` : ''}
        ${orderSql}
    `;

    const result = await pool.query(sql);
    return result.rows;
}

app.get('/api/health', async (req, res) => {
    try {
        if (!poolConfig) {
            return res.status(500).json({
                ok: false,
                error: 'DATABASE_URL אינו מוגדר בהגדרות השרת'
            });
        }
        await pool.query('SELECT 1');
        res.json({ ok: true });
    } catch (err) {
        console.error('[GET /api/health]', err);
        res.status(500).json({
            ok: false,
            error: err.message || 'Database connection error',
            code: err.code || null
        });
    }
});

app.get('/api/trees', async (req, res) => {
    try {
        if (!poolConfig) {
            return res.status(500).json({
                error: 'שגיאה בטעינת רשימת האילנות',
                details: 'DATABASE_URL חסר בהגדרות השרת'
            });
        }

        const rows = await queryTreesWithCounts();
        res.json(rows);
    } catch (err) {
        console.error('[GET /api/trees]', err);
        res.status(500).json({
            error: 'שגיאה בטעינת רשימת האילנות',
            details: err && err.message ? err.message : String(err),
            code: err && err.code ? err.code : null
        });
    }
});

app.get('/api/trees/summary', async (req, res) => {
    try {
        if (!poolConfig) {
            return res.status(500).json({ error: 'DATABASE_URL חסר בהגדרות השרת' });
        }

        const treesRows = await queryTreesWithCounts();
        const surnamesRes = await pool.query(`
            SELECT
                TRIM(surname) AS surname,
                COUNT(*)::int AS count
            FROM (
                SELECT COALESCE(NULLIF(TRIM(last_name), ''), NULLIF(TRIM(maiden_name), '')) AS surname
                FROM individuals
            ) sub
            WHERE surname IS NOT NULL AND surname <> ''
            GROUP BY TRIM(surname)
            ORDER BY count DESC, surname ASC
        `);

        const totalIndividualsRes = await pool.query('SELECT COUNT(*)::int AS total FROM individuals');
        const totalIndividuals = totalIndividualsRes.rows[0]?.total ?? 0;

        res.json({
            trees: treesRows,
            surnames: surnamesRes.rows,
            total_trees: treesRows.length,
            total_individuals: totalIndividuals
        });
    } catch (err) {
        console.error('[GET /api/trees/summary]', err);
        res.status(500).json({ error: 'שגיאה בטעינת סיכום האילנות', details: err.message });
    }
});

app.post('/api/trees', async (req, res) => {
    try {
        if (!poolConfig) {
            return res.status(500).json({ error: 'DATABASE_URL חסר בהגדרות השרת' });
        }

        const title = (req.body && req.body.title ? String(req.body.title) : '').trim();
        const email = (req.body && req.body.email ? String(req.body.email) : '').trim() || null;
        const ownerIdInput = (req.body && req.body.owner_id !== undefined && req.body.owner_id !== null && String(req.body.owner_id).trim() !== '')
            ? String(req.body.owner_id).trim()
            : null;

        if (!title) {
            return res.status(400).json({ error: 'יש להזין שם לאילן' });
        }

        const colsRes = await pool.query(`
            SELECT column_name, is_nullable, data_type, udt_name
            FROM information_schema.columns
            WHERE table_schema = 'public' AND table_name = 'trees'
        `);
        const colsMeta = new Map(colsRes.rows.map(r => [r.column_name, r]));
        const hasCol = (name) => colsMeta.has(name);

        const emailCol = hasCol('owner_email')
            ? 'owner_email'
            : (hasCol('email') ? 'email' : null);

        const idMeta = colsMeta.get('tree_id') || colsMeta.get('id');
        const idUdt = String(idMeta?.udt_name || idMeta?.data_type || '').toLowerCase();
        const isIntId = idUdt === 'int4' || idUdt === 'int8' || idUdt === 'integer' || idUdt === 'bigint';
        const generatedId = isIntId ? null : crypto.randomUUID();

        const insertCols = [];
        const insertVals = [];

        if (hasCol('tree_id') && generatedId) {
            insertCols.push('tree_id');
            insertVals.push(generatedId);
        }

        if (hasCol('owner_id')) {
            const ownerMeta = colsMeta.get('owner_id');
            const ownerUdt = String(ownerMeta?.udt_name || ownerMeta?.data_type || '').toLowerCase();
            const isIntOwner = ownerUdt === 'int4' || ownerUdt === 'int8' || ownerUdt === 'integer' || ownerUdt === 'bigint';
            const resolvedOwnerId = ownerIdInput || email || (isIntOwner ? 1 : 'default_owner');
            insertCols.push('owner_id');
            insertVals.push(isIntOwner ? Number(resolvedOwnerId) : resolvedOwnerId);
        }

        if (emailCol) {
            insertCols.push(emailCol);
            insertVals.push(email);
        }

        insertCols.push('title');
        insertVals.push(title);

        const placeholders = insertVals.map((_, idx) => `$${idx + 1}`).join(', ');
        const result = await pool.query(
            `INSERT INTO trees (${insertCols.join(', ')}) VALUES (${placeholders}) RETURNING *`,
            insertVals
        );

        const row = result.rows[0] || {};
        if (row.tree_id === undefined && row.id !== undefined) {
            row.tree_id = row.id;
        }
        row.people_count = 0;
        row.records_count = 0;
        row.count = 0;
        row.total_people = 0;
        res.status(201).json(row);
    } catch (err) {
        console.error('[POST /api/trees]', err);
        res.status(500).json({ error: 'שגיאה ביצירת אילן חדש', details: err.message });
    }
});

app.delete('/api/trees/:treeId', async (req, res) => {
    try {
        const rawTreeId = parseId(req.params.treeId);
        if (!rawTreeId) {
            return res.status(400).json({ error: 'מזהה אילן לא תקין' });
        }

        const treeIdParam = await coerceParam(rawTreeId, 'trees', 'tree_id');
        const result = await pool.query(
            'DELETE FROM trees WHERE tree_id = $1 RETURNING tree_id',
            [treeIdParam]
        );
        if (result.rowCount === 0) {
            return res.status(404).json({ error: 'האילן לא נמצא' });
        }
        res.json({ ok: true, deleted_tree_id: rawTreeId });
    } catch (err) {
        console.error('[DELETE /api/trees/:treeId]', err);
        res.status(500).json({ error: 'שגיאה במחיקת האילן', details: err.message });
    }
});

app.get('/api/trees/:treeId/full', async (req, res) => {
    try {
        const rawTreeId = parseId(req.params.treeId);
        if (!rawTreeId) {
            return res.status(400).json({ error: 'מזהה אילן לא תקין' });
        }

        await ensureRelationalTables(pool);

        const treeMeta = await getColumnMeta('trees', 'tree_id');
        const isTreeUuid = treeMeta && (treeMeta.udtName === 'uuid' || treeMeta.dataType === 'uuid');
        const treeWhere = isTreeUuid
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

app.post('/api/trees/:treeId/individuals', async (req, res) => {
    try {
        const rawTreeId = parseId(req.params.treeId);
        if (!rawTreeId) {
            return res.status(400).json({ error: 'מזהה אילן לא תקין' });
        }

        const body = req.body || {};
        const firstName = (body.first_name || '').trim();
        if (!firstName) {
            return res.status(400).json({ error: 'שם פרטי הוא שדה חובה' });
        }

        const treeIdParam = await coerceParam(rawTreeId, 'individuals', 'tree_id');
        const personIdMeta = await getColumnMeta('individuals', 'person_id');
        const isIntPersonId = personIdMeta && (personIdMeta.udtName === 'int4' || personIdMeta.udtName === 'int8' || personIdMeta.dataType === 'integer' || personIdMeta.dataType === 'bigint');
        const generatedPersonId = isIntPersonId ? undefined : crypto.randomUUID();

        const cols = [
            ...(generatedPersonId ? ['person_id'] : []),
            'tree_id', 'first_name', 'last_name', 'maiden_name', 'gender',
            'occupation', 'birth_date_approx', 'birth_place', 'is_living',
            'death_type', 'death_date_approx', 'burial_place',
            'link_1', 'link_2', 'notes', 'manual_gen'
        ];
        const vals = [
            ...(generatedPersonId ? [generatedPersonId] : []),
            treeIdParam,
            firstName,
            body.last_name ? String(body.last_name).trim() : null,
            body.maiden_name ? String(body.maiden_name).trim() : null,
            body.gender || 'unknown',
            body.occupation ? String(body.occupation).trim() : null,
            body.birth_date_approx ? String(body.birth_date_approx).trim() : null,
            body.birth_place ? String(body.birth_place).trim() : null,
            body.is_living !== undefined ? Boolean(body.is_living) : true,
            body.death_type || 'regular',
            body.death_date_approx ? String(body.death_date_approx).trim() : null,
            body.burial_place ? String(body.burial_place).trim() : null,
            body.link_1 ? String(body.link_1).trim() : null,
            body.link_2 ? String(body.link_2).trim() : null,
            body.notes ? String(body.notes).trim() : null,
            body.manual_gen !== undefined && body.manual_gen !== null ? Number(body.manual_gen) : null
        ];
        const placeholders = vals.map((_, i) => `$${i + 1}`).join(', ');

        const result = await pool.query(
            `INSERT INTO individuals (${cols.join(', ')}) VALUES (${placeholders}) RETURNING *`,
            vals
        );

        res.status(201).json(result.rows[0]);
    } catch (err) {
        console.error('[POST /api/trees/:treeId/individuals]', err);
        res.status(500).json({ error: 'שגיאה בשמירת רשומה חדשה', details: err.message });
    }
});

app.put('/api/individuals/:personId', async (req, res) => {
    try {
        const rawPersonId = parseId(req.params.personId);
        if (!rawPersonId) {
            return res.status(400).json({ error: 'מזהה רשומה לא תקין' });
        }

        const body = req.body || {};
        const firstName = (body.first_name || '').trim();
        if (!firstName) {
            return res.status(400).json({ error: 'שם פרטי הוא שדה חובה' });
        }

        const personIdParam = await coerceParam(rawPersonId, 'individuals', 'person_id');

        const result = await pool.query(
            `UPDATE individuals SET
                first_name = $1,
                last_name = $2,
                maiden_name = $3,
                gender = $4,
                occupation = $5,
                birth_date_approx = $6,
                birth_place = $7,
                is_living = $8,
                death_type = $9,
                death_date_approx = $10,
                burial_place = $11,
                link_1 = $12,
                link_2 = $13,
                notes = $14
             WHERE person_id = $15
             RETURNING *`,
            [
                firstName,
                body.last_name ? String(body.last_name).trim() : null,
                body.maiden_name ? String(body.maiden_name).trim() : null,
                body.gender || 'unknown',
                body.occupation ? String(body.occupation).trim() : null,
                body.birth_date_approx ? String(body.birth_date_approx).trim() : null,
                body.birth_place ? String(body.birth_place).trim() : null,
                body.is_living !== undefined ? Boolean(body.is_living) : true,
                body.death_type || 'regular',
                body.death_date_approx ? String(body.death_date_approx).trim() : null,
                body.burial_place ? String(body.burial_place).trim() : null,
                body.link_1 ? String(body.link_1).trim() : null,
                body.link_2 ? String(body.link_2).trim() : null,
                body.notes ? String(body.notes).trim() : null,
                personIdParam
            ]
        );

        if (result.rowCount === 0) {
            return res.status(404).json({ error: 'הרשומה לא נמצאה' });
        }
        res.json(result.rows[0]);
    } catch (err) {
        console.error('[PUT /api/individuals/:personId]', err);
        res.status(500).json({ error: 'שגיאה בעדכון הרשומה', details: err.message });
    }
});

app.patch('/api/individuals/:personId/gen', async (req, res) => {
    try {
        const rawPersonId = parseId(req.params.personId);
        if (!rawPersonId) {
            return res.status(400).json({ error: 'מזהה רשומה לא תקין' });
        }

        const personIdParam = await coerceParam(rawPersonId, 'individuals', 'person_id');
        const manualGen = (req.body && req.body.manual_gen !== undefined && req.body.manual_gen !== null)
            ? Number(req.body.manual_gen)
            : null;

        const result = await pool.query(
            'UPDATE individuals SET manual_gen = $1 WHERE person_id = $2 RETURNING *',
            [manualGen, personIdParam]
        );

        if (result.rowCount === 0) {
            return res.status(404).json({ error: 'הרשומה לא נמצאה' });
        }
        res.json(result.rows[0]);
    } catch (err) {
        console.error('[PATCH /api/individuals/:personId/gen]', err);
        res.status(500).json({ error: 'שגיאה בעדכון דור הרשומה', details: err.message });
    }
});

app.delete('/api/individuals/:personId', async (req, res) => {
    try {
        const rawPersonId = parseId(req.params.personId);
        if (!rawPersonId) {
            return res.status(400).json({ error: 'מזהה רשומה לא תקין' });
        }

        const personIdParam = await coerceParam(rawPersonId, 'individuals', 'person_id');
        const result = await pool.query(
            'DELETE FROM individuals WHERE person_id = $1 RETURNING person_id',
            [personIdParam]
        );
        if (result.rowCount === 0) {
            return res.status(404).json({ error: 'הרשומה לא נמצאה' });
        }
        res.json({ ok: true, deleted_person_id: rawPersonId });
    } catch (err) {
        console.error('[DELETE /api/individuals/:personId]', err);
        res.status(500).json({ error: 'שגיאה במחיקת הרשומה', details: err.message });
    }
});

app.post('/api/trees/:treeId/relationships', async (req, res) => {
    try {
        const rawTreeId = parseId(req.params.treeId);
        const rawParentId = parseId(req.body && req.body.parent_id);
        const rawChildId = parseId(req.body && req.body.child_id);

        if (!rawTreeId || !rawParentId || !rawChildId) {
            return res.status(400).json({ error: 'חסרים מזהי אילן, הורה או ילד' });
        }
        if (String(rawParentId) === String(rawChildId)) {
            return res.status(400).json({ error: 'אדם לא יכול להיות הורה של עצמו' });
        }

        await ensureRelationalTables(pool);

        const treeIdParam = await coerceParam(rawTreeId, 'relationships', 'tree_id');
        const parentIdParam = await coerceParam(rawParentId, 'relationships', 'parent_id');
        const childIdParam = await coerceParam(rawChildId, 'relationships', 'child_id');

        const result = await pool.query(
            `INSERT INTO relationships (tree_id, parent_id, child_id)
             VALUES ($1, $2, $3)
             ON CONFLICT (tree_id, parent_id, child_id) DO NOTHING
             RETURNING *`,
            [treeIdParam, parentIdParam, childIdParam]
        );

        if (result.rowCount === 0) {
            const existing = await pool.query(
                'SELECT * FROM relationships WHERE tree_id = $1 AND parent_id = $2 AND child_id = $3',
                [treeIdParam, parentIdParam, childIdParam]
            );
            return res.status(200).json(existing.rows[0]);
        }

        res.status(201).json(result.rows[0]);
    } catch (err) {
        console.error('[POST /api/trees/:treeId/relationships]', err);
        res.status(500).json({ error: 'שגיאה ביצירת קשר הורה-ילד', details: err.message });
    }
});

app.delete('/api/trees/:treeId/relationships', async (req, res) => {
    try {
        const rawTreeId = parseId(req.params.treeId);
        const rawParentId = parseId(req.body && req.body.parent_id);
        const rawChildId = parseId(req.body && req.body.child_id);

        if (!rawTreeId || !rawParentId || !rawChildId) {
            return res.status(400).json({ error: 'חסרים מזהי אילן, הורה או ילד' });
        }

        await ensureRelationalTables(pool);

        const treeIdParam = await coerceParam(rawTreeId, 'relationships', 'tree_id');
        const parentIdParam = await coerceParam(rawParentId, 'relationships', 'parent_id');
        const childIdParam = await coerceParam(rawChildId, 'relationships', 'child_id');

        const result = await pool.query(
            'DELETE FROM relationships WHERE tree_id = $1 AND parent_id = $2 AND child_id = $3 RETURNING relationship_id',
            [treeIdParam, parentIdParam, childIdParam]
        );

        if (result.rowCount === 0) {
            return res.status(404).json({ error: 'הקשר לא נמצא' });
        }

        res.json({ ok: true, deleted_relationship_id: result.rows[0].relationship_id });
    } catch (err) {
        console.error('[DELETE /api/trees/:treeId/relationships]', err);
        res.status(500).json({ error: 'שגיאה במחיקת הקשר', details: err.message });
    }
});

app.delete('/api/relationships/:relationshipId', async (req, res) => {
    try {
        const relId = parseId(req.params.relationshipId);
        if (!relId) {
            return res.status(400).json({ error: 'מזהה קשר לא תקין' });
        }
        const relIdParam = await coerceParam(relId, 'relationships', 'relationship_id');
        const result = await pool.query(
            'DELETE FROM relationships WHERE relationship_id = $1 RETURNING relationship_id',
            [relIdParam]
        );
        if (result.rowCount === 0) {
            return res.status(404).json({ error: 'הקשר לא נמצא' });
        }
        res.json({ ok: true, deleted_relationship_id: relId });
    } catch (err) {
        console.error('[DELETE /api/relationships/:relationshipId]', err);
        res.status(500).json({ error: 'שגיאה במחיקת הקשר', details: err.message });
    }
});

app.post('/api/trees/:treeId/unions', async (req, res) => {
    try {
        const rawTreeId = parseId(req.params.treeId);
        const rawP1 = parseId(req.body && req.body.partner_1_id);
        const rawP2 = parseId(req.body && req.body.partner_2_id);
        const unionStatus = (req.body && req.body.union_status === 'divorced') ? 'divorced' : 'married';

        if (!rawTreeId || !rawP1 || !rawP2) {
            return res.status(400).json({ error: 'חסרים מזהי אילן או בני זוג' });
        }
        if (String(rawP1) === String(rawP2)) {
            return res.status(400).json({ error: 'לא ניתן ליצור איחוד זוגיות של אדם עם עצמו' });
        }

        await ensureRelationalTables(pool);

        const treeIdParam = await coerceParam(rawTreeId, 'unions', 'tree_id');
        const p1Param = await coerceParam(rawP1, 'unions', 'partner_1_id');
        const p2Param = await coerceParam(rawP2, 'unions', 'partner_2_id');

        const existing = await pool.query(
            `SELECT * FROM unions
             WHERE tree_id = $1
               AND ((partner_1_id = $2 AND partner_2_id = $3) OR (partner_1_id = $3 AND partner_2_id = $2))
             LIMIT 1`,
            [treeIdParam, p1Param, p2Param]
        );

        if (existing.rowCount > 0) {
            const updated = await pool.query(
                'UPDATE unions SET union_status = $1 WHERE union_id = $2 RETURNING *',
                [unionStatus, existing.rows[0].union_id]
            );
            return res.status(200).json(updated.rows[0]);
        }

        const result = await pool.query(
            `INSERT INTO unions (tree_id, partner_1_id, partner_2_id, union_status)
             VALUES ($1, $2, $3, $4)
             RETURNING *`,
            [treeIdParam, p1Param, p2Param, unionStatus]
        );

        res.status(201).json(result.rows[0]);
    } catch (err) {
        console.error('[POST /api/trees/:treeId/unions]', err);
        res.status(500).json({ error: 'שגיאה ביצירת איחוד זוגיות', details: err.message });
    }
});

app.delete('/api/unions/:unionId', async (req, res) => {
    try {
        const unionId = parseId(req.params.unionId);
        if (!unionId) {
            return res.status(400).json({ error: 'מזהה איחוד לא תקין' });
        }
        const unionIdParam = await coerceParam(unionId, 'unions', 'union_id');
        const result = await pool.query(
            'DELETE FROM unions WHERE union_id = $1 RETURNING union_id',
            [unionIdParam]
        );
        if (result.rowCount === 0) {
            return res.status(404).json({ error: 'האיחוד לא נמצא' });
        }
        res.json({ ok: true, deleted_union_id: unionId });
    } catch (err) {
        console.error('[DELETE /api/unions/:unionId]', err);
        res.status(500).json({ error: 'שגיאה במחיקת האיחוד', details: err.message });
    }
});

async function handlePeopleSearch(req, res) {
    try {
        const q = (req.query && req.query.q ? String(req.query.q) : '').trim();
        const parsedLimit = Number(req.query && req.query.limit);
        const limit = Number.isFinite(parsedLimit) && parsedLimit > 0 ? Math.min(parsedLimit, 100) : 25;

        if (!q) {
            return res.json({ results: [] });
        }

        const pattern = '%' + q.replace(/["'״׳]/g, '') + '%';
        const result = await pool.query(
            `SELECT
                i.person_id,
                i.tree_id,
                t.title AS tree_title,
                i.first_name,
                i.last_name,
                i.maiden_name,
                i.birth_date_approx,
                i.birth_place
             FROM individuals i
             LEFT JOIN trees t ON t.tree_id::text = i.tree_id::text
             WHERE
                COALESCE(i.first_name, '') ILIKE $1
                OR COALESCE(i.last_name, '') ILIKE $1
                OR COALESCE(i.maiden_name, '') ILIKE $1
                OR (COALESCE(i.first_name, '') || ' ' || COALESCE(i.last_name, '') || ' ' || COALESCE(i.maiden_name, '')) ILIKE $1
             ORDER BY i.person_id DESC
             LIMIT $2`,
            [pattern, limit]
        );

        res.json({ results: result.rows });
    } catch (err) {
        console.error('[GET /api/people/search]', err);
        res.status(500).json({ error: 'שגיאה בחיפוש רשומות' });
    }
}

app.get('/api/people/search', handlePeopleSearch);
app.get('/api/search', handlePeopleSearch);

app.get('*', (req, res) => {
    res.sendFile(path.join(__dirname, 'index.html'));
});

ensureSchema()
    .then(() => {
        app.listen(PORT, () => {
            console.log(`Server running on port ${PORT}`);
        });
    })
    .catch((err) => {
        console.error('[Schema init error]', err);
        app.listen(PORT, () => {
            console.log(`Server running on port ${PORT} (schema init warning)`);
        });
    });
