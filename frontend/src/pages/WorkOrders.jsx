// Work order list page — filterable table with new work order modal
import { useState, useEffect } from 'react';
import { useNavigate, useSearchParams, Link } from 'react-router-dom';
import { Plus, ExternalLink, Search, X } from 'lucide-react';
import client from '../api/client.js';
import StatusBadge from '../components/StatusBadge.jsx';
import PriorityBadge from '../components/PriorityBadge.jsx';
import LoadingSpinner from '../components/LoadingSpinner.jsx';
import { useToast } from '../components/Toast.jsx';

const STATUSES = ['open', 'assigned', 'in_progress', 'on_hold', 'resolved', 'closed'];
const PRIORITIES = ['low', 'medium', 'high', 'critical'];
const TYPES = ['maintenance', 'repair', 'inspection', 'emergency', 'replacement'];

function NewWorkOrderModal({ onClose, onCreated }) {
  const toast = useToast();
  const [assets, setAssets] = useState([]);
  const [staff, setStaff] = useState([]);
  const [form, setForm] = useState({
    asset_id: '', title: '', type: 'maintenance', priority: 'medium',
    description: '', assigned_to: '', estimated_hours: '',
  });
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    Promise.all([client.get('/assets'), client.get('/staff')])
      .then(([aRes, sRes]) => {
        setAssets(aRes.data);
        setStaff(sRes.data);
      })
      .catch(() => {});
  }, []);

  async function handleSubmit(e) {
    e.preventDefault();
    setSubmitting(true);
    try {
      await client.post('/workorders', {
        ...form,
        asset_id: form.asset_id || null,
        assigned_to: form.assigned_to || null,
        estimated_hours: form.estimated_hours || null,
      });
      toast('Work order created successfully');
      onCreated();
      onClose();
    } catch (err) {
      toast(err.response?.data?.error || 'Failed to create work order', 'error');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="fixed inset-0 bg-black/40 z-50 flex items-center justify-center p-4">
      <div className="bg-white rounded-xl shadow-2xl w-full max-w-lg">
        <div className="flex items-center justify-between px-5 py-4 border-b">
          <h2 className="font-semibold text-slate-800">New Work Order</h2>
          <button onClick={onClose} className="text-slate-400 hover:text-slate-600"><X size={18} /></button>
        </div>
        <form onSubmit={handleSubmit} className="px-5 py-4 space-y-3 max-h-[70vh] overflow-y-auto">
          <div>
            <label className="block text-xs font-medium text-slate-600 mb-1">Asset (optional)</label>
            <select className="w-full border border-slate-300 rounded-md px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
              value={form.asset_id} onChange={e => setForm(f => ({ ...f, asset_id: e.target.value }))}>
              <option value="">No specific asset</option>
              {assets.map(a => <option key={a.id} value={a.id}>{a.name} — {a.address}</option>)}
            </select>
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-600 mb-1">Title *</label>
            <input required className="w-full border border-slate-300 rounded-md px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
              value={form.title} onChange={e => setForm(f => ({ ...f, title: e.target.value }))}
              placeholder="Brief description of work required" />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-slate-600 mb-1">Type</label>
              <select className="w-full border border-slate-300 rounded-md px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
                value={form.type} onChange={e => setForm(f => ({ ...f, type: e.target.value }))}>
                {TYPES.map(t => <option key={t} value={t}>{t.charAt(0).toUpperCase()+t.slice(1)}</option>)}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600 mb-1">Priority</label>
              <select className="w-full border border-slate-300 rounded-md px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
                value={form.priority} onChange={e => setForm(f => ({ ...f, priority: e.target.value }))}>
                {PRIORITIES.map(p => <option key={p} value={p}>{p.charAt(0).toUpperCase()+p.slice(1)}</option>)}
              </select>
            </div>
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-600 mb-1">Description</label>
            <textarea className="w-full border border-slate-300 rounded-md px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500 resize-none"
              rows={3} value={form.description} onChange={e => setForm(f => ({ ...f, description: e.target.value }))}
              placeholder="Detailed description of the work required" />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-slate-600 mb-1">Assign To</label>
              <select className="w-full border border-slate-300 rounded-md px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
                value={form.assigned_to} onChange={e => setForm(f => ({ ...f, assigned_to: e.target.value }))}>
                <option value="">Unassigned</option>
                {staff.map(s => <option key={s.id} value={s.id}>{s.name}</option>)}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600 mb-1">Est. Hours</label>
              <input type="number" min="0" step="0.5"
                className="w-full border border-slate-300 rounded-md px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
                value={form.estimated_hours} onChange={e => setForm(f => ({ ...f, estimated_hours: e.target.value }))}
                placeholder="0.0" />
            </div>
          </div>
          <div className="flex gap-2 pt-2">
            <button type="button" onClick={onClose}
              className="flex-1 px-4 py-2 border border-slate-300 rounded-md text-sm text-slate-700 hover:bg-slate-50">
              Cancel
            </button>
            <button type="submit" disabled={submitting}
              className="flex-1 px-4 py-2 bg-blue-600 text-white rounded-md text-sm font-medium hover:bg-blue-700 disabled:opacity-50">
              {submitting ? 'Creating...' : 'Create Work Order'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

export default function WorkOrders() {
  const [searchParams] = useSearchParams();
  const [workOrders, setWorkOrders] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [showModal, setShowModal] = useState(false);
  const [filters, setFilters] = useState({
    status: '',
    priority: '',
    type: '',
    search: '',
    asset_id: searchParams.get('asset_id') || '',
  });

  async function load() {
    setLoading(true);
    try {
      const params = {};
      if (filters.status) params.status = filters.status;
      if (filters.priority) params.priority = filters.priority;
      if (filters.type) params.type = filters.type;
      if (filters.asset_id) params.asset_id = filters.asset_id;
      const res = await client.get('/workorders', { params });
      setWorkOrders(res.data);
      setError(null);
    } catch (err) {
      setError('Failed to load work orders');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => { load(); }, [filters.status, filters.priority, filters.type, filters.asset_id]);

  const displayed = workOrders.filter(wo =>
    !filters.search || wo.title.toLowerCase().includes(filters.search.toLowerCase())
  );

  function setFilter(key, val) {
    setFilters(f => ({ ...f, [key]: val }));
  }

  return (
    <div className="p-6">
      {/* Header */}
      <div className="flex items-center justify-between mb-5">
        <div>
          <h2 className="text-xl font-semibold text-slate-800">Work Orders</h2>
          <p className="text-sm text-slate-500 mt-0.5">{displayed.length} records</p>
        </div>
        <button onClick={() => setShowModal(true)}
          className="flex items-center gap-2 px-4 py-2 bg-blue-600 text-white rounded-lg text-sm font-medium hover:bg-blue-700">
          <Plus size={16} />
          New Work Order
        </button>
      </div>

      {/* Filters */}
      <div className="bg-white border border-slate-200 rounded-lg p-4 mb-5 flex flex-wrap gap-3 items-center">
        <div className="flex items-center gap-2 flex-1 min-w-48">
          <Search size={15} className="text-slate-400" />
          <input className="flex-1 text-sm border-none outline-none placeholder:text-slate-400"
            placeholder="Search by title..."
            value={filters.search} onChange={e => setFilter('search', e.target.value)} />
        </div>
        <select className="border border-slate-300 rounded-md px-3 py-1.5 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
          value={filters.status} onChange={e => setFilter('status', e.target.value)}>
          <option value="">All Statuses</option>
          {STATUSES.map(s => <option key={s} value={s}>{s.replace('_', ' ').replace(/\b\w/g, c => c.toUpperCase())}</option>)}
        </select>
        <select className="border border-slate-300 rounded-md px-3 py-1.5 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
          value={filters.priority} onChange={e => setFilter('priority', e.target.value)}>
          <option value="">All Priorities</option>
          {PRIORITIES.map(p => <option key={p} value={p}>{p.charAt(0).toUpperCase()+p.slice(1)}</option>)}
        </select>
        <select className="border border-slate-300 rounded-md px-3 py-1.5 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
          value={filters.type} onChange={e => setFilter('type', e.target.value)}>
          <option value="">All Types</option>
          {TYPES.map(t => <option key={t} value={t}>{t.charAt(0).toUpperCase()+t.slice(1)}</option>)}
        </select>
        {(filters.asset_id || filters.status || filters.priority || filters.type || filters.search) && (
          <button onClick={() => setFilters({ status: '', priority: '', type: '', search: '', asset_id: '' })}
            className="text-xs text-slate-500 hover:text-slate-700 flex items-center gap-1">
            <X size={12} /> Clear
          </button>
        )}
      </div>

      {/* Table */}
      {loading ? (
        <LoadingSpinner label="Loading work orders..." />
      ) : error ? (
        <div className="text-center py-12 text-red-500 text-sm">{error}</div>
      ) : displayed.length === 0 ? (
        <div className="text-center py-12 text-slate-400 text-sm">No work orders found</div>
      ) : (
        <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
          <table className="w-full text-sm">
            <thead>
              <tr className="bg-slate-50 border-b border-slate-200">
                <th className="text-left px-4 py-3 font-medium text-slate-600 text-xs uppercase tracking-wide">ID</th>
                <th className="text-left px-4 py-3 font-medium text-slate-600 text-xs uppercase tracking-wide">Title</th>
                <th className="text-left px-4 py-3 font-medium text-slate-600 text-xs uppercase tracking-wide">Asset</th>
                <th className="text-left px-4 py-3 font-medium text-slate-600 text-xs uppercase tracking-wide">Type</th>
                <th className="text-left px-4 py-3 font-medium text-slate-600 text-xs uppercase tracking-wide">Priority</th>
                <th className="text-left px-4 py-3 font-medium text-slate-600 text-xs uppercase tracking-wide">Status</th>
                <th className="text-left px-4 py-3 font-medium text-slate-600 text-xs uppercase tracking-wide">Assigned To</th>
                <th className="text-left px-4 py-3 font-medium text-slate-600 text-xs uppercase tracking-wide">Created</th>
                <th className="px-4 py-3"></th>
              </tr>
            </thead>
            <tbody>
              {displayed.map((wo, i) => (
                <tr key={wo.id} className={`border-b border-slate-100 hover:bg-slate-50 ${i % 2 === 0 ? '' : 'bg-slate-50/40'}`}>
                  <td className="px-4 py-3 text-slate-500 font-mono text-xs">#{wo.id}</td>
                  <td className="px-4 py-3 font-medium text-slate-800 max-w-xs">
                    <span className="line-clamp-2">{wo.title}</span>
                  </td>
                  <td className="px-4 py-3 text-slate-600 text-xs">
                    {wo.asset_name || <span className="text-slate-400 italic">No asset</span>}
                  </td>
                  <td className="px-4 py-3 text-slate-600 capitalize text-xs">{wo.type}</td>
                  <td className="px-4 py-3"><PriorityBadge priority={wo.priority} /></td>
                  <td className="px-4 py-3"><StatusBadge status={wo.status} /></td>
                  <td className="px-4 py-3 text-slate-600 text-xs">{wo.assigned_to_name || <span className="text-slate-400">—</span>}</td>
                  <td className="px-4 py-3 text-slate-500 text-xs">{new Date(wo.created_at).toLocaleDateString()}</td>
                  <td className="px-4 py-3">
                    <Link to={`/workorders/${wo.id}`}
                      className="inline-flex items-center gap-1 text-xs text-blue-600 hover:text-blue-800 font-medium">
                      <ExternalLink size={12} />
                      View
                    </Link>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {showModal && <NewWorkOrderModal onClose={() => setShowModal(false)} onCreated={load} />}
    </div>
  );
}
