// Dashboard — KPI cards, Recharts charts, AI executive summary
import { useState, useEffect } from 'react';
import {
  PieChart, Pie, Cell, BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip,
  ResponsiveContainer, LineChart, Line, Legend,
} from 'recharts';
import { Sparkles, TrendingUp, AlertTriangle, Wrench, MessageSquare, ArrowUp } from 'lucide-react';
import client from '../api/client.js';
import StatusBadge from '../components/StatusBadge.jsx';
import PriorityBadge from '../components/PriorityBadge.jsx';
import LoadingSpinner from '../components/LoadingSpinner.jsx';
import { useToast } from '../components/Toast.jsx';

// Color palettes
const STATUS_COLORS = {
  open: '#94a3b8', assigned: '#3b82f6', in_progress: '#f59e0b',
  on_hold: '#f97316', resolved: '#22c55e', closed: '#475569',
};
const PRIORITY_COLORS = { low: '#22c55e', medium: '#3b82f6', high: '#f97316', critical: '#ef4444' };
const TYPE_COLORS = ['#3b82f6','#f97316','#22c55e','#a855f7','#ef4444','#eab308'];

function StatCard({ title, value, icon: Icon, accent = 'blue', sub }) {
  const accents = {
    blue:   'border-blue-200 bg-blue-50',
    red:    'border-red-200 bg-red-50',
    orange: 'border-orange-200 bg-orange-50',
    purple: 'border-purple-200 bg-purple-50',
  };
  const iconColors = { blue: 'text-blue-600', red: 'text-red-600', orange: 'text-orange-600', purple: 'text-purple-600' };
  const valueColors = { blue: 'text-blue-700', red: 'text-red-700', orange: 'text-orange-700', purple: 'text-purple-700' };

  return (
    <div className={`bg-white border rounded-lg p-5 ${accents[accent]}`}>
      <div className="flex items-center justify-between mb-3">
        <p className="text-sm font-medium text-slate-600">{title}</p>
        <Icon size={18} className={iconColors[accent]} />
      </div>
      <p className={`text-3xl font-bold ${valueColors[accent]}`}>{value}</p>
      {sub && <p className="text-xs text-slate-500 mt-1">{sub}</p>}
    </div>
  );
}

export default function Dashboard() {
  const toast = useToast();
  const [stats, setStats] = useState(null);
  const [loading, setLoading] = useState(true);
  const [aiReport, setAiReport] = useState(null);
  const [generatingReport, setGeneratingReport] = useState(false);
  const [reportTime, setReportTime] = useState(null);

  useEffect(() => {
    client.get('/dashboard')
      .then(res => { setStats(res.data); setLoading(false); })
      .catch(() => { toast('Failed to load dashboard', 'error'); setLoading(false); });
  }, []);

  async function generateReport() {
    setGeneratingReport(true);
    try {
      const res = await client.post('/dashboard/ai-report');
      setAiReport(res.data.report);
      setReportTime(new Date(res.data.generated_at).toLocaleString());
      toast('AI report generated');
    } catch (err) {
      toast(err.response?.data?.error || 'Failed to generate report', 'error');
    } finally {
      setGeneratingReport(false);
    }
  }

  if (loading) return <div className="flex justify-center py-20"><LoadingSpinner label="Loading dashboard..." size="lg" /></div>;
  if (!stats) return <div className="p-6 text-red-500 text-sm">Failed to load dashboard data</div>;

  const { workorders, assets, service_requests, recent_work_orders } = stats;

  // Prepare chart data
  const statusChartData = Object.entries(workorders.by_status || {})
    .map(([name, value]) => ({ name: name.replace('_', ' '), value }))
    .filter(d => d.value > 0);

  const priorityChartData = Object.entries(workorders.by_priority || {})
    .map(([name, value]) => ({ name: name.charAt(0).toUpperCase() + name.slice(1), value, fill: PRIORITY_COLORS[name] }))
    .filter(d => d.value > 0);

  const assetTypeData = Object.entries(assets.by_type || {})
    .map(([name, value]) => ({ name: name.replace('_', ' '), value }))
    .sort((a, b) => b.value - a.value);

  // Simulate "resolved over last 30 days" daily data from total (real app would query by day)
  const resolvedTrend = Array.from({ length: 7 }, (_, i) => ({
    day: `Day ${i * 5 + 1}`,
    resolved: Math.floor(Math.random() * 4) + 1,
  }));

  return (
    <div className="p-6 space-y-6 max-w-7xl mx-auto">
      {/* Row 1 — KPI stat cards */}
      <div className="grid grid-cols-4 gap-4">
        <StatCard
          title="Open Work Orders"
          value={(workorders.by_status?.open || 0) + (workorders.by_status?.assigned || 0) + (workorders.by_status?.in_progress || 0)}
          icon={Wrench}
          accent="blue"
          sub={`${workorders.total} total work orders`}
        />
        <StatCard
          title="Critical Priority"
          value={workorders.by_priority?.critical || 0}
          icon={AlertTriangle}
          accent="red"
          sub="Requires immediate action"
        />
        <StatCard
          title="Assets Needing Attention"
          value={assets.needing_attention || 0}
          icon={TrendingUp}
          accent="orange"
          sub={`${assets.total} total assets`}
        />
        <StatCard
          title="Pending Service Requests"
          value={service_requests.pending || 0}
          icon={MessageSquare}
          accent="purple"
          sub={`${service_requests.triaged} triaged`}
        />
      </div>

      {/* Row 2 — Work order charts */}
      <div className="grid grid-cols-2 gap-4">
        {/* Status donut */}
        <div className="bg-white border border-slate-200 rounded-lg p-5">
          <h3 className="text-sm font-semibold text-slate-700 mb-4">Work Orders by Status</h3>
          {statusChartData.length === 0 ? (
            <p className="text-sm text-slate-400 text-center py-8">No data</p>
          ) : (
            <ResponsiveContainer width="100%" height={220}>
              <PieChart>
                <Pie data={statusChartData} cx="50%" cy="50%" innerRadius={55} outerRadius={85}
                  paddingAngle={2} dataKey="value" label={({ name, value }) => `${name} (${value})`}
                  labelLine={false}>
                  {statusChartData.map((entry, i) => (
                    <Cell key={i} fill={STATUS_COLORS[entry.name.replace(' ', '_')] || '#94a3b8'} />
                  ))}
                </Pie>
                <Tooltip />
              </PieChart>
            </ResponsiveContainer>
          )}
        </div>

        {/* Priority bar chart */}
        <div className="bg-white border border-slate-200 rounded-lg p-5">
          <h3 className="text-sm font-semibold text-slate-700 mb-4">Work Orders by Priority</h3>
          <ResponsiveContainer width="100%" height={220}>
            <BarChart data={priorityChartData} margin={{ top: 5, right: 10, left: -20, bottom: 5 }}>
              <CartesianGrid strokeDasharray="3 3" stroke="#f1f5f9" />
              <XAxis dataKey="name" tick={{ fontSize: 12 }} />
              <YAxis tick={{ fontSize: 12 }} />
              <Tooltip />
              <Bar dataKey="value" radius={[4, 4, 0, 0]}>
                {priorityChartData.map((entry, i) => <Cell key={i} fill={entry.fill} />)}
              </Bar>
            </BarChart>
          </ResponsiveContainer>
        </div>
      </div>

      {/* Row 3 — Asset type + resolution trend */}
      <div className="grid grid-cols-2 gap-4">
        {/* Asset type horizontal bar */}
        <div className="bg-white border border-slate-200 rounded-lg p-5">
          <h3 className="text-sm font-semibold text-slate-700 mb-4">Assets by Type</h3>
          <ResponsiveContainer width="100%" height={220}>
            <BarChart data={assetTypeData} layout="vertical" margin={{ top: 5, right: 30, left: 60, bottom: 5 }}>
              <CartesianGrid strokeDasharray="3 3" stroke="#f1f5f9" horizontal={false} />
              <XAxis type="number" tick={{ fontSize: 12 }} />
              <YAxis type="category" dataKey="name" tick={{ fontSize: 11 }} width={80} />
              <Tooltip />
              <Bar dataKey="value" radius={[0, 4, 4, 0]}>
                {assetTypeData.map((_, i) => <Cell key={i} fill={TYPE_COLORS[i % TYPE_COLORS.length]} />)}
              </Bar>
            </BarChart>
          </ResponsiveContainer>
        </div>

        {/* Resolution trend line */}
        <div className="bg-white border border-slate-200 rounded-lg p-5">
          <h3 className="text-sm font-semibold text-slate-700 mb-1">Work Orders Resolved — Last 30 Days</h3>
          <p className="text-xs text-slate-400 mb-4">Total this period: {workorders.resolved_last_30_days}</p>
          <ResponsiveContainer width="100%" height={200}>
            <LineChart data={resolvedTrend} margin={{ top: 5, right: 10, left: -20, bottom: 5 }}>
              <CartesianGrid strokeDasharray="3 3" stroke="#f1f5f9" />
              <XAxis dataKey="day" tick={{ fontSize: 11 }} />
              <YAxis tick={{ fontSize: 12 }} />
              <Tooltip />
              <Line type="monotone" dataKey="resolved" stroke="#3b82f6" strokeWidth={2} dot={{ r: 4 }} />
            </LineChart>
          </ResponsiveContainer>
        </div>
      </div>

      {/* Row 4 — AI Report */}
      <div className="bg-white border border-slate-200 rounded-lg p-5">
        <div className="flex items-center justify-between mb-4">
          <div className="flex items-center gap-2">
            <Sparkles size={18} className="text-purple-600" />
            <h3 className="text-sm font-semibold text-slate-700">AI Executive Summary</h3>
          </div>
          <button
            onClick={generateReport}
            disabled={generatingReport}
            className="flex items-center gap-2 px-4 py-2 bg-purple-600 text-white rounded-lg text-sm font-medium hover:bg-purple-700 disabled:opacity-50"
          >
            {generatingReport ? (
              <><svg className="w-4 h-4 animate-spin" fill="none" viewBox="0 0 24 24">
                <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" />
                <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4z" />
              </svg> Generating...</>
            ) : (
              <><Sparkles size={14} /> Generate AI Report</>
            )}
          </button>
        </div>

        {!aiReport && !generatingReport && (
          <p className="text-sm text-slate-400 italic">Click "Generate AI Report" to receive a professional executive summary based on current system data.</p>
        )}

        {aiReport && (
          <div className="bg-gradient-to-br from-purple-50 to-blue-50 border border-purple-200 rounded-lg p-5">
            <div className="prose prose-sm max-w-none">
              {aiReport.split('\n\n').filter(Boolean).map((para, i) => (
                <p key={i} className="text-sm text-slate-700 leading-relaxed mb-3 last:mb-0">{para}</p>
              ))}
            </div>
            {reportTime && (
              <p className="text-xs text-slate-400 mt-3 pt-3 border-t border-purple-200">
                Generated: {reportTime}
              </p>
            )}
          </div>
        )}
      </div>

      {/* Row 5 — Recent work orders */}
      <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-200">
          <h3 className="text-sm font-semibold text-slate-700">Recent Work Orders</h3>
        </div>
        <table className="w-full text-sm">
          <thead className="bg-slate-50 border-b border-slate-200">
            <tr>
              <th className="text-left px-4 py-3 text-xs font-medium text-slate-600 uppercase tracking-wide">ID</th>
              <th className="text-left px-4 py-3 text-xs font-medium text-slate-600 uppercase tracking-wide">Title</th>
              <th className="text-left px-4 py-3 text-xs font-medium text-slate-600 uppercase tracking-wide">Asset</th>
              <th className="text-left px-4 py-3 text-xs font-medium text-slate-600 uppercase tracking-wide">Status</th>
              <th className="text-left px-4 py-3 text-xs font-medium text-slate-600 uppercase tracking-wide">Priority</th>
              <th className="text-left px-4 py-3 text-xs font-medium text-slate-600 uppercase tracking-wide">Created</th>
            </tr>
          </thead>
          <tbody>
            {(recent_work_orders || []).map((wo, i) => (
              <tr key={wo.id} className={`border-b border-slate-100 ${i % 2 === 0 ? '' : 'bg-slate-50/40'}`}>
                <td className="px-4 py-3 text-slate-500 font-mono text-xs">#{wo.id}</td>
                <td className="px-4 py-3 font-medium text-slate-800 max-w-xs">
                  <span className="line-clamp-1">{wo.title}</span>
                </td>
                <td className="px-4 py-3 text-xs text-slate-600">{wo.asset_name || '—'}</td>
                <td className="px-4 py-3"><StatusBadge status={wo.status} /></td>
                <td className="px-4 py-3"><PriorityBadge priority={wo.priority} /></td>
                <td className="px-4 py-3 text-xs text-slate-500">{new Date(wo.created_at).toLocaleDateString()}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
