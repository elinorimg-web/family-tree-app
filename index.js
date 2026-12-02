const express = require('express');
const path = require('path');
const cors = require('cors');
const { Pool } = require('pg');

const app = express();
const PORT = process.env.PORT || 3000;

app.use(cors());
app.use(express.json());
app.use(express.static(__dirname));

function buildPoolConfigFromUrl(rawInput) {
    if (!rawInput || typeof rawInput !== 'string') return null;

    let s = rawInput.trim();
    // הסרת קידומת כמו "DATABASE_URL=" או "psql " אם הועתקה בטעות
    s = s.replace(/^DATABASE_URL\s*=\s*/i, '').replace(/^psql\s+/i, '').trim();
    s = s.replace(/^["'`]+|["'`]+$/g, '').trim();

    // חילוץ מחרוזת postgres:// או postgresql:// אם יש טקסט סביבה
    const schemeMatch = s.match(/postgres(?:ql)?:\/\/[^\s"'`]+/i);
    if (schemeMatch) {
        s = schemeMatch[0];
    }

    if (!s) return null;

    // ניסיון פרסינג רגיל
    try {
        const parsed = new URL(s);
        const useSsl =
            parsed.searchParams.get('sslmode') === 'require' ||
            parsed.hostname.includes('render.com') ||
            process.env.PGSSLMODE === 'require' ||
            process.env.NODE_ENV === 'production';

        return {
            connectionString: s,
            ssl: useSsl ? { rejectUnauthorized: false } : false
        };
    } catch (_) {
        // ניסיון חילוץ ידני של user:password@host:port/db (מטפל בסיסמאות עם תווים מיוחדים)
        const manualMatch = s.match(/^postgres(?:ql)?:\/\/([^:\/@]+):([^@]+)@([^:\/?#]+)(?::(\d+))?\/([^?]+)(?:\?(.*))?$/i);
        if (manualMatch) {
            const [, rawUser, rawPass, host, rawPort, dbName, queryStr] = manualMatch;
            const user = decodeURIComponent(rawUser);
            let password = rawPass;
            try {
                password = decodeURIComponent(rawPass);
            } catch (_) {
                password = rawPass;
            }
            const port = rawPort ? Number(rawPort) : 5432;
            const database = decodeURIComponent(dbName);
            const useSsl =
                (queryStr && queryStr.includes('sslmode=require')) ||
                host.includes('render.com') ||
                process.env.PGSSLMODE === 'require' ||
                process.env.NODE_ENV === 'production';

            return {
                user,
                password,
                host,
                port,
                database,
                ssl: useSsl ? { rejectUnauthorized: false } : false
            };
        }

        return {
            connectionString: s,
            ssl: { rejectUnauthorized: false }
        };
    }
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
    if (/^\d+$/.test(str)) return Number(str);
    return str;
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
            details: err && err.message ? err.message : String(err),
            code: err && err.code ? err.code : null
        });
    }
});

app.post('/api/trees', async (req, res) => {
    try {
        if (!poolConfig) {
            return res.status(500).json({ error: 'DATABASE_URL חסר בהגדרות השרת' });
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

        const result = await pool.query(
            'DELETE FROM individuals WHERE person_id = $1 RETURNING person_id',
            [personId]
        );
        if (result.rowCount === 0) {
            return res.status(404).json({ error: 'הרשומה לא נמצאה' });
        }
        res.json({ ok: true, deleted_person_id: personId });
    } catch (err) {
        console.error('[DELETE /api/individuals/:personId]', err);
        res.status(500).json({ error: 'שגיאה במחיקת הרשומה' });
    }
});

app.post('/api/trees/:treeId/relationships', async (req, res) => {
    try {
        const treeId = parseId(req.params.treeId);
        const parentId = parseId(req.body && req.body.parent_id);
        const childId = parseId(req.body && req.body.child_id);

        if (!treeId || !parentId || !childId) {
            return res.status(400).json({ error: 'חסרים מזהי אילן, הורה או ילד' });
        }
        if (String(parentId) === String(childId)) {
            return res.status(400).json({ error: 'אדם לא יכול להיות הורה של עצמו' });
        }

        const result = await pool.query(
            `INSERT INTO relationships (tree_id, parent_id, child_id)
             VALUES ($1, $2, $3)
             ON CONFLICT (tree_id, parent_id, child_id) DO NOTHING
             RETURNING *`,
            [treeId, parentId, childId]
        );

        if (result.rowCount === 0) {
            const existing = await pool.query(
                'SELECT * FROM relationships WHERE tree_id = $1 AND parent_id = $2 AND child_id = $3',
                [treeId, parentId, childId]
            );
            return res.status(200).json(existing.rows[0]);
        }

        res.status(201).json(result.rows[0]);
    } catch (err) {
        console.error('[POST /api/trees/:treeId/relationships]', err);
        res.status(500).json({ error: 'שגיאה ביצירת קשר הורה-ילד' });
    }
});

app.delete('/api/trees/:treeId/relationships', async (req, res) => {
    try {
        const treeId = parseId(req.params.treeId);
        const parentId = parseId(req.body && req.body.parent_id);
        const childId = parseId(req.body && req.body.child_id);

        if (!treeId || !parentId || !childId) {
            return res.status(400).json({ error: 'חסרים מזהי אילן, הורה או ילד' });
        }

        const result = await pool.query(
            'DELETE FROM relationships WHERE tree_id = $1 AND parent_id = $2 AND child_id = $3 RETURNING relationship_id',
            [treeId, parentId, childId]
        );

        if (result.rowCount === 0) {
            return res.status(404).json({ error: 'הקשר לא נמצא' });
        }

        res.json({ ok: true, deleted_relationship_id: result.rows[0].relationship_id });
    } catch (err) {
        console.error('[DELETE /api/trees/:treeId/relationships]', err);
        res.status(500).json({ error: 'שגיאה במחיקת הקשר' });
    }
});

app.delete('/api/relationships/:relationshipId', async (req, res) => {
    try {
        const relId = parseId(req.params.relationshipId);
        if (!relId) {
            return res.status(400).json({ error: 'מזהה קשר לא תקין' });
        }
        const result = await pool.query(
            'DELETE FROM relationships WHERE relationship_id = $1 RETURNING relationship_id',
            [relId]
        );
        if (result.rowCount === 0) {
            return res.status(404).json({ error: 'הקשר לא נמצא' });
        }
        res.json({ ok: true, deleted_relationship_id: relId });
    } catch (err) {
        console.error('[DELETE /api/relationships/:relationshipId]', err);
        res.status(500).json({ error: 'שגיאה במחיקת הקשר' });
    }
});

app.post('/api/trees/:treeId/unions', async (req, res) => {
    try {
        const treeId = parseId(req.params.treeId);
        const p1 = parseId(req.body && req.body.partner_1_id);
        const p2 = parseId(req.body && req.body.partner_2_id);
        const unionStatus = (req.body && req.body.union_status === 'divorced') ? 'divorced' : 'married';

        if (!treeId || !p1 || !p2) {
            return res.status(400).json({ error: 'חסרים מזהי אילן או בני זוג' });
        }
        if (String(p1) === String(p2)) {
            return res.status(400).json({ error: 'לא ניתן ליצור איחוד זוגיות של אדם עם עצמו' });
        }

        const existing = await pool.query(
            `SELECT * FROM unions
             WHERE tree_id = $1
               AND ((partner_1_id = $2 AND partner_2_id = $3) OR (partner_1_id = $3 AND partner_2_id = $2))
             LIMIT 1`,
            [treeId, p1, p2]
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
            [treeId, p1, p2, unionStatus]
        );

        res.status(201).json(result.rows[0]);
    } catch (err) {
        console.error('[POST /api/trees/:treeId/unions]', err);
        res.status(500).json({ error: 'שגיאה ביצירת איחוד זוגיות' });
    }
});

app.delete('/api/unions/:unionId', async (req, res) => {
    try {
        const unionId = parseId(req.params.unionId);
        if (!unionId) {
            return res.status(400).json({ error: 'מזהה איחוד לא תקין' });
        }
        const result = await pool.query(
            'DELETE FROM unions WHERE union_id = $1 RETURNING union_id',
            [unionId]
        );
        if (result.rowCount === 0) {
            return res.status(404).json({ error: 'האיחוד לא נמצא' });
        }
        res.json({ ok: true, deleted_union_id: unionId });
    } catch (err) {
        console.error('[DELETE /api/unions/:unionId]', err);
        res.status(500).json({ error: 'שגיאה במחיקת האיחוד' });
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
             LEFT JOIN trees t ON t.tree_id = i.tree_id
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
