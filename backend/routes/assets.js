// Asset CRUD routes — city infrastructure registry
const express = require('express');
const router = express.Router();
const pool = require('../db');

// GET /api/assets — list all assets with optional filtering
router.get('/', async (req, res) => {
  try {
    const { type, status, ward } = req.query;
    const conditions = [];
    const params = [];

    if (type) { params.push(type); conditions.push(`type = $${params.length}`); }
    if (status) { params.push(status); conditions.push(`status = $${params.length}`); }
    if (ward) { params.push(ward); conditions.push(`ward = $${params.length}`); }

    const where = conditions.length ? `WHERE ${conditions.join(' AND ')}` : '';
    const result = await pool.query(
      `SELECT * FROM assets ${where} ORDER BY created_at DESC`,
      params
    );
    res.json(result.rows);
  } catch (err) {
    console.error('[assets] GET /', err.message);
    res.status(500).json({ error: err.message });
  }
});

// GET /api/assets/:id — single asset with its last 5 work orders
router.get('/:id', async (req, res) => {
  try {
    const { id } = req.params;
    const asset = await pool.query('SELECT * FROM assets WHERE id = $1', [id]);
    if (!asset.rows.length) return res.status(404).json({ error: 'Asset not found' });

    const workOrders = await pool.query(
      `SELECT wo.*, s.name AS assigned_to_name
       FROM work_orders wo
       LEFT JOIN staff s ON wo.assigned_to = s.id
       WHERE wo.asset_id = $1
       ORDER BY wo.created_at DESC
       LIMIT 5`,
      [id]
    );

    res.json({ ...asset.rows[0], recent_work_orders: workOrders.rows });
  } catch (err) {
    console.error('[assets] GET /:id', err.message);
    res.status(500).json({ error: err.message });
  }
});

// PUT /api/assets/:id — update asset status, notes, last_inspected
router.put('/:id', async (req, res) => {
  try {
    const { id } = req.params;
    const { status, notes, last_inspected } = req.body;

    const result = await pool.query(
      `UPDATE assets
       SET status = COALESCE($1, status),
           notes = COALESCE($2, notes),
           last_inspected = COALESCE($3, last_inspected)
       WHERE id = $4
       RETURNING *`,
      [status, notes, last_inspected, id]
    );

    if (!result.rows.length) return res.status(404).json({ error: 'Asset not found' });
    res.json(result.rows[0]);
  } catch (err) {
    console.error('[assets] PUT /:id', err.message);
    res.status(500).json({ error: err.message });
  }
});

module.exports = router;
