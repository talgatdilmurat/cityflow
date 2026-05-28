// Service request routes with AI triage via Anthropic API
const express = require('express');
const router = express.Router();
const pool = require('../db');
const Anthropic = require('@anthropic-ai/sdk');

const anthropic = new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY });

// GET /api/servicerequests — list all with optional status filter
router.get('/', async (req, res) => {
  try {
    const { status } = req.query;
    const params = [];
    const where = status ? (params.push(status), 'WHERE status = $1') : '';

    const result = await pool.query(
      `SELECT * FROM service_requests ${where} ORDER BY created_at DESC`,
      params
    );
    res.json(result.rows);
  } catch (err) {
    console.error('[servicerequests] GET /', err.message);
    res.status(500).json({ error: err.message });
  }
});

// POST /api/servicerequests — create a new citizen request
router.post('/', async (req, res) => {
  try {
    const { title, description, submitter_name, submitter_email, lat, lng, address } = req.body;

    const result = await pool.query(
      `INSERT INTO service_requests (title, description, submitter_name, submitter_email, lat, lng, address)
       VALUES ($1, $2, $3, $4, $5, $6, $7)
       RETURNING *`,
      [title, description, submitter_name || null, submitter_email || null, lat || null, lng || null, address || null]
    );
    res.status(201).json(result.rows[0]);
  } catch (err) {
    console.error('[servicerequests] POST /', err.message);
    res.status(500).json({ error: err.message });
  }
});

// Mock AI triage — used when no API key is configured
function mockTriage(title, description) {
  const text = (title + ' ' + description).toLowerCase();
  const category =
    text.includes('pothole') || text.includes('road') || text.includes('pavement') ? 'pothole' :
    text.includes('light') || text.includes('lamp') || text.includes('dark') ? 'broken_light' :
    text.includes('graffiti') || text.includes('vandal') || text.includes('spray') ? 'vandalism' :
    text.includes('flood') || text.includes('water') || text.includes('drain') ? 'flooding' :
    text.includes('tree') || text.includes('branch') || text.includes('fell') ? 'fallen_tree' :
    text.includes('dump') || text.includes('garbage') || text.includes('waste') ? 'illegal_dumping' :
    text.includes('noise') || text.includes('loud') || text.includes('construction') ? 'noise' : 'other';

  const priority =
    text.includes('emergency') || text.includes('danger') || text.includes('critical') || text.includes('block') ? 'high' :
    text.includes('week') || text.includes('month') ? 'low' : 'medium';

  return {
    category,
    priority,
    summary: `A ${category.replace('_', ' ')} issue has been reported by a resident in the service area. The issue may affect public safety or city infrastructure and warrants staff review.`,
    recommended_action: `Dispatch the appropriate city crew to inspect and address the reported ${category.replace('_', ' ')} within standard service timelines.`,
  };
}

// POST /api/servicerequests/:id/triage — AI-powered triage via Anthropic (falls back to mock if no key)
router.post('/:id/triage', async (req, res) => {
  try {
    const { id } = req.params;
    const sr = await pool.query('SELECT * FROM service_requests WHERE id = $1', [id]);
    if (!sr.rows.length) return res.status(404).json({ error: 'Service request not found' });

    const { title, description } = sr.rows[0];
    let aiResult;

    if (!process.env.ANTHROPIC_API_KEY) {
      // No API key — use keyword-based mock triage so the app is fully runnable without one
      console.log('[triage] No API key set — using mock triage');
      aiResult = mockTriage(title, description);
    } else {
      const message = await anthropic.messages.create({
        model: 'claude-haiku-4-5-20251001',
        max_tokens: 512,
        messages: [
          {
            role: 'user',
            content: `You are a municipal operations triage system. A citizen has submitted a service request.
Analyze it and respond ONLY with a valid JSON object, no other text, no markdown.

Service Request Title: ${title}
Service Request Description: ${description}

Respond with exactly this JSON structure:
{
  "category": "one of: pothole, broken_light, vandalism, flooding, fallen_tree, illegal_dumping, graffiti, noise, other",
  "priority": "one of: low, medium, high, critical",
  "summary": "2 sentence plain English summary of the issue and its impact",
  "recommended_action": "1 sentence describing what city staff should do"
}`,
          },
        ],
      });

      const raw = message.content[0].text.trim();
      try {
        aiResult = JSON.parse(raw);
      } catch {
        const match = raw.match(/\{[\s\S]*\}/);
        if (!match) throw new Error('AI returned non-JSON response');
        aiResult = JSON.parse(match[0]);
      }
    }

    const result = await pool.query(
      `UPDATE service_requests
       SET ai_category = $1, ai_priority = $2, ai_summary = $3, ai_recommended_action = $4, status = 'triaged'
       WHERE id = $5
       RETURNING *`,
      [aiResult.category, aiResult.priority, aiResult.summary, aiResult.recommended_action, id]
    );

    res.json(result.rows[0]);
  } catch (err) {
    console.error('[servicerequests] POST /:id/triage', err.message);
    res.status(500).json({ error: err.message });
  }
});

// POST /api/servicerequests/:id/link — link to existing or new work order
router.post('/:id/link', async (req, res) => {
  const client = await pool.connect();
  try {
    const { id } = req.params;
    const { work_order_id, new_work_order } = req.body;

    await client.query('BEGIN');

    let woId = work_order_id;

    if (!woId && new_work_order) {
      // Create a new work order and get its id
      const woResult = await client.query(
        `INSERT INTO work_orders (asset_id, title, description, type, priority, assigned_to, estimated_hours, status)
         VALUES ($1, $2, $3, $4, $5, $6, $7, 'open')
         RETURNING id`,
        [
          new_work_order.asset_id || null,
          new_work_order.title,
          new_work_order.description,
          new_work_order.type || 'maintenance',
          new_work_order.priority || 'medium',
          new_work_order.assigned_to || null,
          new_work_order.estimated_hours || null,
        ]
      );
      woId = woResult.rows[0].id;

      await client.query(
        `INSERT INTO work_order_history (work_order_id, old_status, new_status, notes)
         VALUES ($1, NULL, 'open', 'Created from service request')`,
        [woId]
      );
    }

    const result = await client.query(
      `UPDATE service_requests SET linked_work_order_id = $1, status = 'linked' WHERE id = $2 RETURNING *`,
      [woId, id]
    );

    await client.query('COMMIT');
    res.json(result.rows[0]);
  } catch (err) {
    await client.query('ROLLBACK');
    console.error('[servicerequests] POST /:id/link', err.message);
    res.status(500).json({ error: err.message });
  } finally {
    client.release();
  }
});

module.exports = router;
