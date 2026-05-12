// Staff listing route — used by frontend dropdowns for assignment
const express = require('express');
const router = express.Router();
const pool = require('../db');

// GET /api/staff — list all staff for assignment dropdowns
router.get('/', async (req, res) => {
  try {
    const result = await pool.query('SELECT id, name, role, email FROM staff ORDER BY name');
    res.json(result.rows);
  } catch (err) {
    console.error('[staff] GET /', err.message);
    res.status(500).json({ error: err.message });
  }
});

module.exports = router;
