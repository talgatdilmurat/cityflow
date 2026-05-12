// Dashboard aggregation routes + AI executive summary
const express = require('express');
const router = express.Router();
const pool = require('../db');
const Anthropic = require('@anthropic-ai/sdk');

const anthropic = new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY });

// Helper: fetch all dashboard stats in parallel
async function getDashboardStats() {
  const [
    woTotal,
    woByStatus,
    woByPriority,
    woByType,
    woAvgResolution,
    woResolvedLast30,
    assetTotal,
    assetByStatus,
    assetByType,
    srStats,
    recentWO,
  ] = await Promise.all([
    pool.query('SELECT COUNT(*) FROM work_orders'),
    pool.query("SELECT status, COUNT(*) as count FROM work_orders GROUP BY status"),
    pool.query("SELECT priority, COUNT(*) as count FROM work_orders GROUP BY priority"),
    pool.query("SELECT type, COUNT(*) as count FROM work_orders GROUP BY type"),
    pool.query("SELECT AVG(actual_hours) as avg FROM work_orders WHERE actual_hours IS NOT NULL"),
    pool.query("SELECT COUNT(*) FROM work_orders WHERE status = 'resolved' AND resolved_at >= NOW() - INTERVAL '30 days'"),
    pool.query('SELECT COUNT(*) FROM assets'),
    pool.query("SELECT status, COUNT(*) as count FROM assets GROUP BY status"),
    pool.query("SELECT type, COUNT(*) as count FROM assets GROUP BY type"),
    pool.query("SELECT COUNT(*) FILTER (WHERE status = 'pending') as pending, COUNT(*) FILTER (WHERE status = 'triaged') as triaged, COUNT(*) as total FROM service_requests"),
    pool.query(
      `SELECT wo.id, wo.title, wo.status, wo.priority, wo.created_at, a.name AS asset_name
       FROM work_orders wo LEFT JOIN assets a ON wo.asset_id = a.id
       ORDER BY wo.created_at DESC LIMIT 5`
    ),
  ]);

  const toMap = (rows) => rows.reduce((acc, r) => { acc[r.status || r.priority || r.type] = parseInt(r.count); return acc; }, {});

  return {
    workorders: {
      total: parseInt(woTotal.rows[0].count),
      by_status: toMap(woByStatus.rows),
      by_priority: toMap(woByPriority.rows),
      by_type: toMap(woByType.rows),
      avg_resolution_hours: parseFloat(woAvgResolution.rows[0].avg) || 0,
      resolved_last_30_days: parseInt(woResolvedLast30.rows[0].count),
    },
    assets: {
      total: parseInt(assetTotal.rows[0].count),
      by_status: toMap(assetByStatus.rows),
      by_type: toMap(assetByType.rows),
      needing_attention: (assetByStatus.rows.find(r => r.status === 'needs_inspection') ? parseInt(assetByStatus.rows.find(r => r.status === 'needs_inspection').count) : 0) +
                         (assetByStatus.rows.find(r => r.status === 'under_repair') ? parseInt(assetByStatus.rows.find(r => r.status === 'under_repair').count) : 0),
    },
    service_requests: {
      total: parseInt(srStats.rows[0].total),
      pending: parseInt(srStats.rows[0].pending),
      triaged: parseInt(srStats.rows[0].triaged),
    },
    recent_work_orders: recentWO.rows,
  };
}

// GET /api/dashboard — full stats payload
router.get('/', async (req, res) => {
  try {
    const stats = await getDashboardStats();
    res.json(stats);
  } catch (err) {
    console.error('[dashboard] GET /', err.message);
    res.status(500).json({ error: err.message });
  }
});

// POST /api/dashboard/ai-report — AI executive summary (mock fallback when no API key)
router.post('/ai-report', async (req, res) => {
  try {
    const stats = await getDashboardStats();
    let report;

    if (!process.env.ANTHROPIC_API_KEY) {
      // Mock report using real stats — fully readable without an API key
      console.log('[dashboard] No API key set — using mock report');
      const open = (stats.workorders.by_status.open || 0) + (stats.workorders.by_status.in_progress || 0) + (stats.workorders.by_status.assigned || 0);
      const critical = stats.workorders.by_priority.critical || 0;
      const attention = stats.assets.needing_attention || 0;
      report = `The CityFlow system is currently managing ${stats.workorders.total} work orders across ${stats.assets.total} registered city assets. Of these, ${open} work orders remain active (open, assigned, or in progress), and ${stats.workorders.resolved_last_30_days} have been resolved in the past 30 days. Service request intake stands at ${stats.service_requests.total} total submissions, with ${stats.service_requests.pending} awaiting triage.

Immediate attention is required on ${critical} critical-priority work order${critical !== 1 ? 's' : ''} that may represent public safety risks. Additionally, ${attention} asset${attention !== 1 ? 's' : ''} are currently flagged as needing inspection or under repair — these should be reviewed by supervisors today to ensure no service interruptions occur. Any pending service requests should be triaged before end of day.

It is recommended that field supervisors conduct a morning briefing to assign the backlog of unassigned open work orders before new requests are accepted. A review of assets flagged "needs_inspection" should be scheduled within the next 48 hours to prevent escalation to emergency repair status. Continued use of AI triage for incoming service requests will help maintain response time targets.`;
    } else {
      const message = await anthropic.messages.create({
        model: 'claude-sonnet-4-6',
        max_tokens: 1024,
        messages: [
          {
            role: 'user',
            content: `You are a municipal operations analyst. Based on the following system statistics, write a 3-paragraph executive summary suitable for a city manager's morning briefing. Be direct and professional. Highlight what needs immediate attention.

Stats: ${JSON.stringify(stats, null, 2)}

Paragraph 1: Overall system health and key numbers.
Paragraph 2: Urgent items that need attention today.
Paragraph 3: One or two operational recommendations.`,
          },
        ],
      });
      report = message.content[0].text;
    }

    res.json({ report, generated_at: new Date().toISOString() });
  } catch (err) {
    console.error('[dashboard] POST /ai-report', err.message);
    res.status(500).json({ error: err.message });
  }
});

module.exports = router;
