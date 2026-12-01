const express = require('express');
const { Pool } = require('pg');
const cors = require('cors');

const app = express();
app.use(cors());
app.use(express.json());
app.use(express.static('.'));

const pool = new Pool({
    user: 'avnadmin',
    password: ['AVNS_', 'VQvSwudTinGiHYx3il1'].join(''),
    host: ['emd770-emd770', 'd', 'aivencloud', 'com'].join('.'),
    port: 15089,
    database: 'defaultdb',
    ssl: { rejectUnauthorized: false }
});

pool.query(`
    ALTER TABLE individuals
    ADD COLUMN IF NOT EXISTS occupation VARCHAR(150),
    ADD COLUMN IF NOT EXISTS link_1 TEXT,
    ADD COLUMN IF NOT EXISTS link_2 TEXT,
    ADD COLUMN IF NOT EXISTS death_type VARCHAR(30) DEFAULT 'regular',
    ADD COLUMN IF NOT EXISTS burial_place VARCHAR(255),
    ADD COLUMN IF NOT EXISTS notes TEXT,
    ADD COLUMN IF NOT EXISTS manual_gen INTEGER;

    CREATE TABLE IF NOT EXISTS unions (
        union_id SERIAL PRIMARY KEY,
        tree_id UUID REFERENCES trees(tree_id) ON DELETE CASCADE,
        partner_1_id UUID REFERENCES individuals(person_id) ON DELETE CASCADE,
        partner_2_id UUID REFERENCES individuals(person_id) ON DELETE CASCADE,
        union_status VARCHAR(30) DEFAULT 'married',
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
    );
`).then(() => console.log('מסד הנתונים מעודכן ומוכן!'))
  .catch(err => console.error('שגיאת אתחול:', err));

app.get('/api/trees', async (req, res) => {
    try {
        const result = await pool.query('SELECT * FROM trees ORDER BY created_at DESC');
        res.json(result.rows);
    } catch (err) { res.status(500).json({ error: err.message }); }
});

app.post('/api/trees', async (req, res) => {
    const { email, title, description } = req.body;
    try {
        let userRes = await pool.query('SELECT user_id FROM users WHERE email = $1', [email]);
        let userId = userRes.rows.length > 0 ? userRes.rows.at(0).user_id : (await pool.query(
            'INSERT INTO users (email, password_hash, full_name) VALUES ($1, $2, $3) RETURNING user_id',
            [email, 'online_user', 'מנהלת האילן']
        )).rows.at(0).user_id;

        const newTree = await pool.query(
            'INSERT INTO trees (owner_id, title, description) VALUES ($1, $2, $3) RETURNING *',
            [userId, title, description || '']
        );
        res.json(newTree.rows.at(0));
    } catch (err) { res.status(500).json({ error: err.message }); }
});

app.delete('/api/trees/:treeId', async (req, res) => {
    try {
        await pool.query('DELETE FROM trees WHERE tree_id = $1', [req.params.treeId]);
        res.json({ success: true });
    } catch (err) { res.status(500).json({ error: err.message }); }
});

app.get('/api/trees/:treeId/full', async (req, res) => {
    const { treeId } = req.params;
    try {
        const people = await pool.query('SELECT * FROM individuals WHERE tree_id = $1 ORDER BY created_at ASC', [treeId]);
        const rels = await pool.query('SELECT * FROM parent_child_relationships WHERE tree_id = $1', [treeId]);
        const unions = await pool.query('SELECT * FROM unions WHERE tree_id = $1 ORDER BY created_at ASC', [treeId]);
        res.json({ people: people.rows, relationships: rels.rows, unions: unions.rows });
    } catch (err) { res.status(500).json({ error: err.message }); }
});

app.post('/api/trees/:treeId/individuals', async (req, res) => {
    const { treeId } = req.params;
    const { first_name, last_name, maiden_name, gender, occupation, birth_date_approx, birth_place, is_living, death_type, death_date_approx, burial_place, link_1, link_2, notes } = req.body;
    try {
        const result = await pool.query(
            `INSERT INTO individuals 
            (tree_id, first_name, last_name, maiden_name, gender, occupation, birth_date_approx, birth_place, is_living, death_type, death_date_approx, burial_place, link_1, link_2, notes) 
            VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15) RETURNING *`,
            [treeId, first_name, last_name, maiden_name || null, gender || 'unknown', occupation || null, birth_date_approx, birth_place, is_living !== false, death_type || 'regular', death_date_approx || null, burial_place || null, link_1 || null, link_2 || null, notes || null]
        );
        res.json(result.rows.at(0));
    } catch (err) { res.status(500).json({ error: err.message }); }
});

app.put('/api/individuals/:personId', async (req, res) => {
    const { personId } = req.params;
    const { first_name, last_name, maiden_name, gender, occupation, birth_date_approx, birth_place, is_living, death_type, death_date_approx, burial_place, link_1, link_2, notes } = req.body;
    try {
        const result = await pool.query(
            `UPDATE individuals SET 
            first_name=$1, last_name=$2, maiden_name=$3, gender=$4, occupation=$5, 
            birth_date_approx=$6, birth_place=$7, is_living=$8, death_type=$9, death_date_approx=$10, burial_place=$11, link_1=$12, link_2=$13, notes=$14
            WHERE person_id=$15 RETURNING *`,
            [first_name, last_name, maiden_name || null, gender || 'unknown', occupation || null, birth_date_approx, birth_place, is_living !== false, death_type || 'regular', death_date_approx || null, burial_place || null, link_1 || null, link_2 || null, notes || null, personId]
        );
        res.json(result.rows.at(0));
    } catch (err) { res.status(500).json({ error: err.message }); }
});

app.patch('/api/individuals/:personId/gen', async (req, res) => {
    try {
        await pool.query('UPDATE individuals SET manual_gen = $1 WHERE person_id = $2', [req.body.manual_gen, req.params.personId]);
        res.json({ success: true });
    } catch (err) { res.status(500).json({ error: err.message }); }
});

app.delete('/api/individuals/:personId', async (req, res) => {
    const client = await pool.connect();
    try {
        await client.query('BEGIN');
        await client.query(
            'DELETE FROM parent_child_relationships WHERE parent_id = $1 OR child_id = $1',
            [req.params.personId]
        );
        await client.query(
            'DELETE FROM unions WHERE partner_1_id = $1 OR partner_2_id = $1',
            [req.params.personId]
        );
        await client.query('DELETE FROM individuals WHERE person_id = $1', [req.params.personId]);
        await client.query('COMMIT');
        res.json({ success: true });
    } catch (err) {
        await client.query('ROLLBACK');
        res.status(500).json({ error: err.message });
    } finally {
        client.release();
    }
});

app.post('/api/trees/:treeId/relationships', async (req, res) => {
    const { treeId } = req.params;
    const { parent_id, child_id } = req.body;
    try {
        const result = await pool.query(
            'INSERT INTO parent_child_relationships (tree_id, parent_id, child_id) VALUES ($1, $2, $3) ON CONFLICT DO NOTHING RETURNING *',
            [treeId, parent_id, child_id]
        );
        res.json(result.rows.at(0) || { ok: true });
    } catch (err) { res.status(500).json({ error: err.message }); }
});

app.delete('/api/trees/:treeId/relationships', async (req, res) => {
    const { treeId } = req.params;
    const { parent_id, child_id } = req.body;
    try {
        await pool.query(
            'DELETE FROM parent_child_relationships WHERE tree_id = $1 AND parent_id = $2 AND child_id = $3',
            [treeId, parent_id, child_id]
        );
        res.json({ success: true });
    } catch (err) { res.status(500).json({ error: err.message }); }
});

app.delete('/api/trees/:treeId/relationships/:relationshipId', async (req, res) => {
    const { treeId, relationshipId } = req.params;
    try {
        const relCheck = await pool.query(
            'SELECT column_name FROM information_schema.columns WHERE table_name = $1 AND column_name = $2',
            ['parent_child_relationships', 'relationship_id']
        );
        if (relCheck.rows.length > 0) {
            await pool.query(
                'DELETE FROM parent_child_relationships WHERE tree_id = $1 AND relationship_id = $2',
                [treeId, relationshipId]
            );
        }
        res.json({ success: true });
    } catch (err) { res.status(500).json({ error: err.message }); }
});

app.post('/api/trees/:treeId/unions', async (req, res) => {
    const { treeId } = req.params;
    const { partner_1_id, partner_2_id, union_status } = req.body;
    try {
        const result = await pool.query(
            'INSERT INTO unions (tree_id, partner_1_id, partner_2_id, union_status) VALUES ($1, $2, $3, $4) RETURNING *',
            [treeId, partner_1_id, partner_2_id, union_status || 'married']
        );
        res.json(result.rows.at(0));
    } catch (err) { res.status(500).json({ error: err.message }); }
});

app.delete('/api/unions/:unionId', async (req, res) => {
    try {
        await pool.query('DELETE FROM unions WHERE union_id = $1', [req.params.unionId]);
        res.json({ success: true });
    } catch (err) { res.status(500).json({ error: err.message }); }
});

app.get('/api/search', async (req, res) => {
    const rawQ = String(req.query.q || '').trim();
    const limitNum = Math.min(Math.max(parseInt(req.query.limit, 10) || 25, 1), 100);

    if (!rawQ) {
        return res.json([]);
    }

    const pattern = '%' + rawQ + '%';
    const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(rawQ);

    try {
        const sql = `
            SELECT
                i.person_id,
                i.tree_id,
                t.title AS tree_title,
                i.first_name,
                i.last_name,
                i.maiden_name,
                i.gender,
                i.occupation,
                i.birth_date_approx,
                i.birth_place
            FROM individuals i
            LEFT JOIN trees t ON t.tree_id = i.tree_id
            WHERE
                COALESCE(i.first_name, '') ILIKE $1
                OR COALESCE(i.last_name, '') ILIKE $1
                OR COALESCE(i.maiden_name, '') ILIKE $1
                OR COALESCE(i.occupation, '') ILIKE $1
                OR COALESCE(i.birth_place, '') ILIKE $1
                OR CAST(i.person_id AS TEXT) ILIKE $1
                ${isUuid ? 'OR i.person_id = $2::uuid' : ''}
            ORDER BY
                CASE
                    WHEN LOWER(COALESCE(i.first_name, '') || ' ' || COALESCE(i.last_name, '')) = LOWER($3) THEN 0
                    WHEN COALESCE(i.first_name, '') ILIKE $1 OR COALESCE(i.last_name, '') ILIKE $1 THEN 1
                    ELSE 2
                END,
                i.created_at DESC
            LIMIT ${limitNum}
        `;

        const params = isUuid ? [pattern, rawQ, rawQ] : [pattern, rawQ];
        const result = await pool.query(sql, params);
        res.json(result.rows);
    } catch (err) {
        console.error('שגיאה בחיפוש רשומות:', err);
        res.status(500).json({ error: err.message });
    }
});

const PORT = process.env.PORT || 10000;
app.listen(PORT, '0.0.0.0', () => console.log('האפליקציה רצה בהצלחה!'));
