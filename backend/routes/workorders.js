// Work order CRUD + status transition routes
const express = require('express');
const router = express.Router();
const pool = require('../db');

// Valid status transitions — prevents nonsensical jumps
const VALID_TRANSITIONS = {
  open: ['assigned', 'in_progress', 'on_hold', 'closed'],
  assigned: ['in_progress', 'on_hold', 'open', 'closed'],
  in_progress: ['on_hold', 'resolved', 'closed'],
  on_hold: ['in_progress', 'assigned', 'open', 'closed'],
  resolved: ['closed', 'open'],
  closed: ['open'],
};

// GET /api/workorders — list with joins, optional filters
router.get('/', async (req, res) => {
  try {
    const { status, priority, type, asset_id } = req.query;
    const conditions = [];
    const params = [];

    if (status) { params.push(status); conditions.push(`wo.status = $${params.length}`); }
    if (priority) { params.push(priority); conditions.push(`wo.priority = $${params.length}`); }
    if (type) { params.push(type); conditions.push(`wo.type = $${params.length}`); }
    if (asset_id) { params.push(asset_id); conditions.push(`wo.asset_id = $${params.length}`); }

    const where = conditions.length ? `WHERE ${conditions.join(' AND ')}` : '';

    const result = await pool.query(
      `SELECT wo.*,
              a.name AS asset_name, a.type AS asset_type, a.address AS asset_address,
              s.name AS assigned_to_name
       FROM work_orders wo
       LEFT JOIN assets a ON wo.asset_id = a.id
       LEFT JOIN staff s ON wo.assigned_to = s.id
       ${where}
       ORDER BY wo.created_at DESC`,
      params
    );
    res.json(result.rows);
  } catch (err) {
    console.error('[workorders] GET /', err.message);
    res.status(500).json({ error: err.message });
  }
});

// POST /api/workorders — create new work order
router.post('/', async (req, res) => {
  const client = await pool.connect();
  try {
    const { asset_id, title, description, type, priority, assigned_to, estimated_hours } = req.body;
    await client.query('BEGIN');

    const result = await client.query(
      `INSERT INTO work_orders (asset_id, title, description, type, priority, assigned_to, estimated_hours, status)
       VALUES ($1, $2, $3, $4, $5, $6, $7, 'open')
       RETURNING *`,
      [asset_id || null, title, description, type, priority || 'medium', assigned_to || null, estimated_hours || null]
    );

    const wo = result.rows[0];

    // Log creation in history
    await client.query(
      `INSERT INTO work_order_history (work_order_id, old_status, new_status, notes)
       VALUES ($1, NULL, 'open', 'Work order created')`,
      [wo.id]
    );

    await client.query('COMMIT');
    res.status(201).json(wo);
  } catch (err) {
    await client.query('ROLLBACK');
    console.error('[workorders] POST /', err.message);
    res.status(500).json({ error: err.message });
  } finally {
    client.release();
  }
});

// GET /api/workorders/:id — full detail with asset, staff, and history
router.get('/:id', async (req, res) => {
  try {
    const { id } = req.params;

    const wo = await pool.query(
      `SELECT wo.*,
              a.name AS asset_name, a.type AS asset_type, a.address AS asset_address,
              a.lat AS asset_lat, a.lng AS asset_lng, a.ward AS asset_ward,
              s.name AS assigned_to_name, s.email AS assigned_to_email
       FROM work_orders wo
       LEFT JOIN assets a ON wo.asset_id = a.id
       LEFT JOIN staff s ON wo.assigned_to = s.id
       WHERE wo.id = $1`,
      [id]
    );

    if (!wo.rows.length) return res.status(404).json({ error: 'Work order not found' });

    const history = await pool.query(
      `SELECT woh.*, s.name AS changed_by_name
       FROM work_order_history woh
       LEFT JOIN staff s ON woh.changed_by = s.id
       WHERE woh.work_order_id = $1
       ORDER BY woh.changed_at ASC`,
      [id]
    );

    res.json({ ...wo.rows[0], history: history.rows });
  } catch (err) {
    console.error('[workorders] GET /:id', err.message);
    res.status(500).json({ error: err.message });
  }
});

// PUT /api/workorders/:id/status — status transition with validation
router.put('/:id/status', async (req, res) => {
  const client = await pool.connect();
  try {
    const { id } = req.params;
    const { new_status, notes, changed_by } = req.body;

    await client.query('BEGIN');

    const current = await client.query('SELECT status FROM work_orders WHERE id = $1', [id]);
    if (!current.rows.length) {
      await client.query('ROLLBACK');
      return res.status(404).json({ error: 'Work order not found' });
    }

    const old_status = current.rows[0].status;
    const allowed = VALID_TRANSITIONS[old_status] || [];

    if (!allowed.includes(new_status)) {
      await client.query('ROLLBACK');
      return res.status(400).json({
        error: `Cannot transition from '${old_status}' to '${new_status}'`,
        allowed_transitions: allowed,
      });
    }

    // Set resolved_at when resolving
    const resolvedAt = new_status === 'resolved' ? 'NOW()' : 'resolved_at';
    const result = await client.query(
      `UPDATE work_orders
       SET status = $1, resolved_at = ${resolvedAt === 'NOW()' ? 'NOW()' : 'resolved_at'}
       WHERE id = $2
       RETURNING *`,
      [new_status, id]
    );

    await client.query(
      `INSERT INTO work_order_history (work_order_id, old_status, new_status, changed_by, notes)
       VALUES ($1, $2, $3, $4, $5)`,
      [id, old_status, new_status, changed_by || null, notes || null]
    );

    await client.query('COMMIT');
    res.json(result.rows[0]);
  } catch (err) {
    await client.query('ROLLBACK');
    console.error('[workorders] PUT /:id/status', err.message);
    res.status(500).json({ error: err.message });
  } finally {
    client.release();
  }
});

// PUT /api/workorders/:id — update general fields
router.put('/:id', async (req, res) => {
  try {
    const { id } = req.params;
    const { title, description, priority, assigned_to, estimated_hours, actual_hours, resolution_notes } = req.body;

    const result = await pool.query(
      `UPDATE work_orders
       SET title = COALESCE($1, title),
           description = COALESCE($2, description),
           priority = COALESCE($3, priority),
           assigned_to = COALESCE($4, assigned_to),
           estimated_hours = COALESCE($5, estimated_hours),
           actual_hours = COALESCE($6, actual_hours),
           resolution_notes = COALESCE($7, resolution_notes)
       WHERE id = $8
       RETURNING *`,
      [title, description, priority, assigned_to, estimated_hours, actual_hours, resolution_notes, id]
    );

    if (!result.rows.length) return res.status(404).json({ error: 'Work order not found' });
    res.json(result.rows[0]);
  } catch (err) {
    console.error('[workorders] PUT /:id', err.message);
    res.status(500).json({ error: err.message });
  }
});

module.exports = router;
