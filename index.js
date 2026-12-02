const express = require('express');
const path = require('path');
const { Pool } = require('pg');

const app = express();
const PORT = process.env.PORT || 3000;

app.use(express.json());
app.use(express.static(__dirname));

function resolveDatabaseConfig() {
    const raw = process.env.DATABASE_URL;
    if (!raw || typeof raw !== 'string') {
        return null;
    }

    const cleaned = raw.trim().replace(/^["']+|["']+$/g, '');
    if (!cleaned) {
        return null;
    }

    const parsed = new URL(cleaned);
    const useSsl =
        parsed.searchParams.get('sslmode') === 'require' ||
        parsed.hostname.includes('render.com') ||
        process.env.PGSSLMODE === 'require';

    return {
        connectionString: cleaned,
        ssl: useSsl ? { rejectUnauthorized: false } : false
    };
}

let dbConfig = null;
try {
    dbConfig = resolveDatabaseConfig();
} catch (urlErr) {
    console.error('[DB URL ERROR] DATABASE_URL אינו תקין:', urlErr.message);
}

const pool = new Pool(
    dbConfig || {
        connectionString: process.env.DATABASE_URL || ''
    }
);

function parseId(raw) {
    if (raw === undefined || raw === null) return null;
    const str = String(raw).trim();
    if (!str) return null;
    if (/^\d+$/.test(str)) return Number(str);
    return str;
}

async function ensureSchema() {
    if (!dbConfig) {
        console.warn('[WARN] Skipping schema init: DATABASE_URL is missing or invalid.');
        return;
    }

    const client = await pool.connect();
    try {
        await client.query(`
            CREATE TABLE IF NOT EXISTS trees (
                tree_id SERIAL PRIMARY KEY,
                owner_email TEXT,
                title TEXT NOT NULL,
                created_at TIMESTAMP DEFAULT NOW()
            );
        `);

        await client.query(`
            CREATE TABLE IF NOT EXISTS individuals (
                person_id SERIAL PRIMARY KEY,
                tree_id INTEGER NOT NULL REFERENCES trees(tree_id) ON DELETE CASCADE,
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

        await client.query(`
            CREATE TABLE IF NOT EXISTS relationships (
                relationship_id SERIAL PRIMARY KEY,
                tree_id INTEGER NOT NULL REFERENCES trees(tree_id) ON DELETE CASCADE,
                parent_id INTEGER NOT NULL REFERENCES individuals(person_id) ON DELETE CASCADE,
                child_id INTEGER NOT NULL REFERENCES individuals(person_id) ON DELETE CASCADE,
                created_at TIMESTAMP DEFAULT NOW(),
                UNIQUE(tree_id, parent_id, child_id)
            );
        `);

        await client.query(`
            CREATE TABLE IF NOT EXISTS unions (
                union_id SERIAL PRIMARY KEY,
                tree_id INTEGER NOT NULL REFERENCES trees(tree_id) ON DELETE CASCADE,
                partner_1_id INTEGER NOT NULL REFERENCES individuals(person_id) ON DELETE CASCADE,
                partner_2_id INTEGER NOT NULL REFERENCES individuals(person_id) ON DELETE CASCADE,
                union_status TEXT DEFAULT 'married',
                created_at TIMESTAMP DEFAULT NOW()
            );
        `);
    } finally {
        client.release();
    }
}

app.get('/api/health', async (req, res) => {
    try {
        if (!dbConfig) {
            return res.status(500).json({ ok: false, error: 'DATABASE_URL אינו מוגדר או אינו תקין' });
        }
        await pool.query('SELECT 1');
        res.json({ ok: true });
    } catch (err) {
        console.error('[GET /api/health]', err);
        res.status(500).json({ ok: false, error: err.message || 'Database connection error' });
    }
});

// רשימת אילנות ויצירת אילן חדש
app.get('/api/trees', async (req, res) => {
    try {
        if (!dbConfig) {
            return res.status(500).json({
                error: 'שגיאה בטעינת רשימת האילנות: DATABASE_URL חסר או לא תקין בהגדרות השרת'
            });
        }

        const colsRes = await pool.query(`
            SELECT column_name
            FROM information_schema.columns
            WHERE table_schema = 'public' AND table_name = 'trees'
        `);
        const cols = colsRes.rows.map(r => r.column_name);

        const idCol = cols.includes('tree_id') ? 'tree_id' : (cols.includes('id') ? 'id' : null);
        const titleCol = cols.includes('title') ? 'title' : null;
        const emailCol = cols.includes('owner_email')
            ? 'owner_email'
            : (cols.includes('email') ? 'email' : null);
        const createdCol = cols.includes('created_at') ? 'created_at' : null;

        const selectParts = [];
        if (idCol) {
            selectParts.push(idCol === 'tree_id' ? 'tree_id' : `${idCol} AS tree_id`);
        }
        if (emailCol) {
            selectParts.push(emailCol === 'owner_email' ? 'owner_email' : `${emailCol} AS owner_email`);
        }
        if (titleCol) {
            selectParts.push('title');
        }
        if (createdCol) {
            selectParts.push('created_at');
        }

        const selectSql = selectParts.length > 0 ? selectParts.join(', ') : '*';
        const orderSql = idCol ? `ORDER BY ${idCol} DESC` : '';

        const result = await pool.query(`SELECT ${selectSql} FROM trees ${orderSql}`);
        res.json(result.rows);
    } catch (err) {
        console.error('[GET /api/trees]', err);
        res.status(500).json({
            error: 'שגיאה בטעינת רשימת האילנות',
            details: err && err.message ? err.message : String(err)
        });
    }
});

app.post('/api/trees', async (req, res) => {
    try {
        if (!dbConfig) {
            return res.status(500).json({ error: 'DATABASE_URL חסר או לא תקין בהגדרות השרת' });
        }

        const title = (req.body && req.body.title ? String(req.body.title) : '').trim();
        const email = (req.body && req.body.email ? String(req.body.email) : '').trim() || null;

        if (!title) {
            return res.status(400).json({ error: 'יש להזין שם לאילן' });
        }

        const colsRes = await pool.query(`
            SELECT column_name
            FROM information_schema.columns
            WHERE table_schema = 'public' AND table_name = 'trees'
        `);
        const cols = colsRes.rows.map(r => r.column_name);
        const emailCol = cols.includes('owner_email')
            ? 'owner_email'
            : (cols.includes('email') ? 'email' : null);

        let result;
        if (emailCol) {
            result = await pool.query(
                `INSERT INTO trees (${emailCol}, title) VALUES ($1, $2) RETURNING *`,
                [email, title]
            );
        } else {
            result = await pool.query(
                'INSERT INTO trees (title) VALUES ($1) RETURNING *',
                [title]
            );
        }

        const row = result.rows[0] || {};
        if (row.tree_id === undefined && row.id !== undefined) {
            row.tree_id = row.id;
        }
        res.status(201).json(row);
    } catch (err) {
        console.error('[POST /api/trees]', err);
        res.status(500).json({ error: 'שגיאה ביצירת אילן חדש' });
    }
});

app.delete('/api/trees/:treeId', async (req, res) => {
    try {
        const treeId = parseId(req.params.treeId);
        if (!treeId) {
            return res.status(400).json({ error: 'מזהה אילן לא תקין' });
        }

        const result = await pool.query(
            'DELETE FROM trees WHERE tree_id = $1 RETURNING tree_id',
            [treeId]
        );
        if (result.rowCount === 0) {
            return res.status(404).json({ error: 'האילן לא נמצא' });
        }
        res.json({ ok: true, deleted_tree_id: treeId });
    } catch (err) {
        console.error('[DELETE /api/trees/:treeId]', err);
        res.status(500).json({ error: 'שגיאה במחיקת האילן' });
    }
});

// טעינת אילן מלא כולל אנשים, קשרים ואיחודים
app.get('/api/trees/:treeId/full', async (req, res) => {
    try {
        const treeId = parseId(req.params.treeId);
        if (!treeId) {
            return res.status(400).json({ error: 'מזהה אילן לא תקין' });
        }

        const treeCheck = await pool.query('SELECT * FROM trees WHERE tree_id = $1', [treeId]);
        if (treeCheck.rowCount === 0) {
            return res.status(404).json({ error: 'האילן לא נמצא' });
        }

        const [peopleRes, relsRes, unionsRes] = await Promise.all([
            pool.query('SELECT * FROM individuals WHERE tree_id = $1 ORDER BY person_id ASC', [treeId]),
            pool.query('SELECT * FROM relationships WHERE tree_id = $1 ORDER BY relationship_id ASC', [treeId]),
            pool.query('SELECT * FROM unions WHERE tree_id = $1 ORDER BY union_id ASC', [treeId])
        ]);

        res.json({
            tree: treeCheck.rows[0],
            people: peopleRes.rows,
            relationships: relsRes.rows,
            unions: unionsRes.rows
        });
    } catch (err) {
        console.error('[GET /api/trees/:treeId/full]', err);
        res.status(500).json({ error: 'שגיאה בטעינת נתוני האילן' });
    }
});

// הוספה, עדכון ומחיקה של אדם
app.post('/api/trees/:treeId/individuals', async (req, res) => {
    try {
        const treeId = parseId(req.params.treeId);
        if (!treeId) {
            return res.status(400).json({ error: 'מזהה אילן לא תקין' });
        }

        const body = req.body || {};
        const firstName = (body.first_name || '').trim();
        if (!firstName) {
            return res.status(400).json({ error: 'שם פרטי הוא שדה חובה' });
        }

        const result = await pool.query(
            `INSERT INTO individuals (
                tree_id, first_name, last_name, maiden_name, gender,
                occupation, birth_date_approx, birth_place, is_living,
                death_type, death_date_approx, burial_place,
                link_1, link_2, notes, manual_gen
            ) VALUES (
                $1, $2, $3, $4, $5,
                $6, $7, $8, $9,
                $10, $11, $12,
                $13, $14, $15, $16
            ) RETURNING *`,
            [
                treeId,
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
            ]
        );

        res.status(201).json(result.rows[0]);
    } catch (err) {
        console.error('[POST /api/trees/:treeId/individuals]', err);
        res.status(500).json({ error: 'שגיאה בשמירת רשומה חדשה' });
    }
});

app.put('/api/individuals/:personId', async (req, res) => {
    try {
        const personId = parseId(req.params.personId);
        if (!personId) {
            return res.status(400).json({ error: 'מזהה רשומה לא תקין' });
        }

        const body = req.body || {};
        const firstName = (body.first_name || '').trim();
        if (!firstName) {
            return res.status(400).json({ error: 'שם פרטי הוא שדה חובה' });
        }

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
                personId
            ]
        );

        if (result.rowCount === 0) {
            return res.status(404).json({ error: 'הרשומה לא נמצאה' });
        }
        res.json(result.rows[0]);
    } catch (err) {
        console.error('[PUT /api/individuals/:personId]', err);
        res.status(500).json({ error: 'שגיאה בעדכון הרשומה' });
    }
});

app.patch('/api/individuals/:personId/gen', async (req, res) => {
    try {
        const personId = parseId(req.params.personId);
        if (!personId) {
            return res.status(400).json({ error: 'מזהה רשומה לא תקין' });
        }

        const manualGen = (req.body && req.body.manual_gen !== undefined && req.body.manual_gen !== null)
            ? Number(req.body.manual_gen)
            : null;

        const result = await pool.query(
            'UPDATE individuals SET manual_gen = $1 WHERE person_id = $2 RETURNING *',
            [manualGen, personId]
        );

        if (result.rowCount === 0) {
            return res.status(404).json({ error: 'הרשומה לא נמצאה' });
        }
        res.json(result.rows[0]);
    } catch (err) {
        console.error('[PATCH /api/individuals/:personId/gen]', err);
        res.status(500).json({ error: 'שגיאה בעדכון דור הרשומה' });
    }
});

app.delete('/api/individuals/:personId', async (req, res) => {
    try {
        const personId = parseId(req.params.personId);
        if (!personId) {
            return res.status(400).json({ error: 'מזהה רשומה לא תקין' });
        }

        const result
