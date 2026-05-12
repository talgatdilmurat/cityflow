// Service requests — two-panel layout with AI triage and work order linking
import { useState, useEffect } from 'react';
import { Sparkles, Link2, X, AlertTriangle } from 'lucide-react';
import client from '../api/client.js';
import StatusBadge from '../components/StatusBadge.jsx';
import PriorityBadge from '../components/PriorityBadge.jsx';
import LoadingSpinner from '../components/LoadingSpinner.jsx';
import { useToast } from '../components/Toast.jsx';

function AiResultPanel({ sr }) {
  return (
    <div className="bg-gradient-to-br from-purple-50 to-blue-50 border border-purple-200 rounded-lg p-4 space-y-3">
      <div className="flex items-center gap-2">
        <Sparkles size={16} className="text-purple-600" />
        <span className="text-sm font-semibold text-purple-800">AI Triage Results</span>
      </div>
      <div className="flex gap-2">
        {sr.ai_category && (
          <span className="px-2.5 py-0.5 bg-purple-100 text-purple-700 border border-purple-300 rounded-full text-xs font-medium capitalize">
            {sr.ai_category.replace('_', ' ')}
          </span>
        )}
        {sr.ai_priority && <PriorityBadge priority={sr.ai_priority} />}
      </div>
      {sr.ai_summary && (
        <div>
          <p className="text-xs font-medium text-slate-600 uppercase tracking-wide mb-1">Summary</p>
          <p className="text-sm text-slate-700 leading-relaxed">{sr.ai_summary}</p>
        </div>
      )}
      {sr.ai_recommended_action && (
        <div className="bg-white border border-blue-200 rounded-md p-3">
          <p className="text-xs font-medium text-blue-700 uppercase tracking-wide mb-1">Recommended Action</p>
          <p className="text-sm text-slate-700">{sr.ai_recommended_action}</p>
        </div>
      )}
    </div>
  );
}

function LinkWorkOrderModal({ srId, onClose, onLinked }) {
  const toast = useToast();
  const [workOrders, setWorkOrders] = useState([]);
  const [tab, setTab] = useState('existing'); // 'existing' | 'new'
  const [selectedWoId, setSelectedWoId] = useState('');
  const [newWo, setNewWo] = useState({ title: '', type: 'maintenance', priority: 'medium', description: '' });
  const [submitting, setSubmitting] = useState(false);
  const [search, setSearch] = useState('');

  useEffect(() => {
    client.get('/workorders').then(r => setWorkOrders(r.data)).catch(() => {});
  }, []);

  const filtered = workOrders.filter(wo =>
    wo.title.toLowerCase().includes(search.toLowerCase()) && ['open', 'assigned'].includes(wo.status)
  );

  async function handleSubmit() {
    setSubmitting(true);
    try {
      const body = tab === 'existing' ? { work_order_id: selectedWoId } : { new_work_order: newWo };
      await client.post(`/servicerequests/${srId}/link`, body);
      toast('Service request linked to work order');
      onLinked();
      onClose();
    } catch (err) {
      toast(err.response?.data?.error || 'Failed to link', 'error');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="fixed inset-0 bg-black/40 z-50 flex items-center justify-center p-4">
      <div className="bg-white rounded-xl shadow-2xl w-full max-w-md">
        <div className="flex items-center justify-between px-5 py-4 border-b">
          <h2 className="font-semibold text-slate-800">Link to Work Order</h2>
          <button onClick={onClose} className="text-slate-400 hover:text-slate-600"><X size={18} /></button>
        </div>
        <div className="px-5 py-4">
          <div className="flex gap-2 mb-4">
            <button onClick={() => setTab('existing')}
              className={`flex-1 py-2 text-sm rounded-md font-medium ${tab === 'existing' ? 'bg-blue-600 text-white' : 'border border-slate-300 text-slate-700'}`}>
              Link Existing
            </button>
            <button onClick={() => setTab('new')}
              className={`flex-1 py-2 text-sm rounded-md font-medium ${tab === 'new' ? 'bg-blue-600 text-white' : 'border border-slate-300 text-slate-700'}`}>
              Create New
            </button>
          </div>

          {tab === 'existing' ? (
            <div className="space-y-3">
              <input className="w-full border border-slate-300 rounded-md px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
                placeholder="Search open work orders..." value={search} onChange={e => setSearch(e.target.value)} />
              <div className="max-h-48 overflow-y-auto space-y-1">
                {filtered.length === 0
                  ? <p className="text-sm text-slate-400 text-center py-4">No open work orders found</p>
                  : filtered.map(wo => (
                    <label key={wo.id} className={`flex items-start gap-3 p-2.5 rounded-md cursor-pointer border ${selectedWoId == wo.id ? 'border-blue-400 bg-blue-50' : 'border-slate-200 hover:bg-slate-50'}`}>
                      <input type="radio" name="wo" value={wo.id} checked={selectedWoId == wo.id}
                        onChange={e => setSelectedWoId(e.target.value)} className="mt-0.5" />
                      <div>
                        <p className="text-xs font-medium text-slate-800">#{wo.id} — {wo.title}</p>
                        <div className="flex gap-1 mt-0.5">
                          <StatusBadge status={wo.status} />
                          <PriorityBadge priority={wo.priority} />
                        </div>
                      </div>
                    </label>
                  ))
                }
              </div>
            </div>
          ) : (
            <div className="space-y-3">
              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1">Title *</label>
                <input className="w-full border border-slate-300 rounded-md px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
                  value={newWo.title} onChange={e => setNewWo(f => ({ ...f, title: e.target.value }))} placeholder="Work order title" />
              </div>
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="block text-xs font-medium text-slate-600 mb-1">Type</label>
                  <select className="w-full border border-slate-300 rounded-md px-2 py-1.5 text-sm focus:outline-none"
                    value={newWo.type} onChange={e => setNewWo(f => ({ ...f, type: e.target.value }))}>
                    {['maintenance','repair','inspection','emergency','replacement'].map(t => <option key={t} value={t}>{t}</option>)}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-600 mb-1">Priority</label>
                  <select className="w-full border border-slate-300 rounded-md px-2 py-1.5 text-sm focus:outline-none"
                    value={newWo.priority} onChange={e => setNewWo(f => ({ ...f, priority: e.target.value }))}>
                    {['low','medium','high','critical'].map(p => <option key={p} value={p}>{p}</option>)}
                  </select>
                </div>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1">Description</label>
                <textarea className="w-full border border-slate-300 rounded-md px-3 py-2 text-sm resize-none focus:outline-none"
                  rows={2} value={newWo.description} onChange={e => setNewWo(f => ({ ...f, description: e.target.value }))} />
              </div>
            </div>
          )}

          <div className="flex gap-2 mt-4">
            <button onClick={onClose} className="flex-1 py-2 border border-slate-300 rounded-md text-sm text-slate-700">Cancel</button>
            <button
              onClick={handleSubmit}
              disabled={submitting || (tab === 'existing' && !selectedWoId) || (tab === 'new' && !newWo.title)}
              className="flex-1 py-2 bg-blue-600 text-white rounded-md text-sm font-medium disabled:opacity-40 hover:bg-blue-700"
            >
              {submitting ? 'Linking...' : 'Confirm Link'}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

export default function ServiceRequests() {
  const toast = useToast();
  const [requests, setRequests] = useState([]);
  const [selected, setSelected] = useState(null);
  const [loading, setLoading] = useState(true);
  const [triaging, setTriaging] = useState(false);
  const [linkModal, setLinkModal] = useState(false);
  const [statusFilter, setStatusFilter] = useState('');

  async function load() {
    setLoading(true);
    try {
      const params = statusFilter ? { status: statusFilter } : {};
      const res = await client.get('/servicerequests', { params });
      setRequests(res.data);
      if (selected) {
        const updated = res.data.find(r => r.id === selected.id);
        if (updated) setSelected(updated);
      }
    } catch {
      toast('Failed to load service requests', 'error');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => { load(); }, [statusFilter]);

  async function handleTriage(id) {
    setTriaging(true);
    try {
      const res = await client.post(`/servicerequests/${id}/triage`);
      toast('AI triage complete');
      setSelected(res.data);
      setRequests(prev => prev.map(r => r.id === id ? res.data : r));
    } catch (err) {
      toast(err.response?.data?.error || 'AI triage failed', 'error');
    } finally {
      setTriaging(false);
    }
  }

  return (
    <div className="flex h-full">
      {/* Left panel — request list */}
      <div className="w-80 flex-shrink-0 border-r border-slate-200 bg-white flex flex-col">
        <div className="p-4 border-b border-slate-200">
          <select className="w-full border border-slate-300 rounded-md px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
            value={statusFilter} onChange={e => setStatusFilter(e.target.value)}>
            <option value="">All Requests</option>
            <option value="pending">Pending</option>
            <option value="triaged">Triaged</option>
            <option value="linked">Linked</option>
            <option value="resolved">Resolved</option>
            <option value="rejected">Rejected</option>
          </select>
        </div>
        <div className="flex-1 overflow-y-auto custom-scroll">
          {loading ? (
            <LoadingSpinner label="Loading requests..." />
          ) : requests.length === 0 ? (
            <p className="text-sm text-slate-400 text-center py-8">No requests</p>
          ) : (
            requests.map(sr => (
              <button
                key={sr.id}
                onClick={() => setSelected(sr)}
                className={`w-full text-left px-4 py-3 border-b border-slate-100 hover:bg-slate-50 transition-colors ${selected?.id === sr.id ? 'bg-blue-50 border-l-2 border-l-blue-500' : ''}`}
              >
                <p className="text-sm font-medium text-slate-800 line-clamp-1">{sr.title}</p>
                <p className="text-xs text-slate-500 mt-0.5">{sr.submitter_name || 'Anonymous'}</p>
                {sr.address && <p className="text-xs text-slate-400 mt-0.5 line-clamp-1">{sr.address}</p>}
                <div className="flex items-center gap-1.5 mt-1.5">
                  <StatusBadge status={sr.status} />
                  {sr.ai_priority && <PriorityBadge priority={sr.ai_priority} />}
                </div>
                <p className="text-xs text-slate-400 mt-1">{new Date(sr.created_at).toLocaleDateString()}</p>
              </button>
            ))
          )}
        </div>
      </div>

      {/* Right panel — detail */}
      <div className="flex-1 overflow-y-auto custom-scroll bg-slate-50">
        {!selected ? (
          <div className="flex items-center justify-center h-full text-slate-400 text-sm">
            Select a request to view details
          </div>
        ) : (
          <div className="p-6 space-y-5 max-w-2xl">
            {/* Header */}
            <div>
              <div className="flex items-start gap-3 mb-2">
                <div className="flex-1">
                  <h2 className="text-lg font-semibold text-slate-800">{selected.title}</h2>
                  <div className="flex items-center gap-2 mt-1">
                    <StatusBadge status={selected.status} />
                    {selected.ai_priority && <PriorityBadge priority={selected.ai_priority} />}
                  </div>
                </div>
              </div>
            </div>

            {/* Details */}
            <div className="bg-white border border-slate-200 rounded-lg p-5 space-y-4">
              <div>
                <p className="text-xs font-medium text-slate-500 uppercase tracking-wide mb-1">Description</p>
                <p className="text-sm text-slate-700 leading-relaxed">{selected.description}</p>
              </div>
              <div className="grid grid-cols-2 gap-4">
                {selected.submitter_name && (
                  <div>
                    <p className="text-xs font-medium text-slate-500 uppercase tracking-wide mb-1">Submitted By</p>
                    <p className="text-sm text-slate-800">{selected.submitter_name}</p>
                    {selected.submitter_email && <p className="text-xs text-slate-500">{selected.submitter_email}</p>}
                  </div>
                )}
                {selected.address && (
                  <div>
                    <p className="text-xs font-medium text-slate-500 uppercase tracking-wide mb-1">Location</p>
                    <p className="text-sm text-slate-800">{selected.address}</p>
                  </div>
                )}
              </div>
              <div>
                <p className="text-xs text-slate-400">Received: {new Date(selected.created_at).toLocaleString()}</p>
              </div>
            </div>

            {/* AI triage section */}
            {selected.status === 'pending' && (
              <div className="bg-white border border-slate-200 rounded-lg p-5">
                <div className="flex items-center gap-2 mb-3">
                  <AlertTriangle size={16} className="text-amber-500" />
                  <p className="text-sm font-medium text-slate-700">This request has not been triaged yet</p>
                </div>
                {triaging ? (
                  <div className="flex items-center gap-3 py-4 text-purple-600">
                    <svg className="w-5 h-5 animate-spin" fill="none" viewBox="0 0 24 24">
                      <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" />
                      <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4z" />
                    </svg>
                    <span className="text-sm font-medium">AI is analyzing this request...</span>
                  </div>
                ) : (
                  <button
                    onClick={() => handleTriage(selected.id)}
                    className="flex items-center gap-2 px-4 py-2 bg-purple-600 text-white rounded-lg text-sm font-medium hover:bg-purple-700"
                  >
                    <Sparkles size={16} />
                    Triage with AI
                  </button>
                )}
              </div>
            )}

            {/* AI results */}
            {selected.ai_summary && <AiResultPanel sr={selected} />}

            {/* Link to work order */}
            {['triaged', 'pending'].includes(selected.status) && (
              <div className="bg-white border border-slate-200 rounded-lg p-4">
                <button
                  onClick={() => setLinkModal(true)}
                  className="flex items-center gap-2 text-sm text-blue-600 hover:text-blue-800 font-medium"
                >
                  <Link2 size={15} />
                  Link to Work Order
                </button>
              </div>
            )}

            {selected.linked_work_order_id && (
              <div className="bg-green-50 border border-green-200 rounded-lg p-4">
                <p className="text-sm text-green-700">
                  Linked to Work Order #{selected.linked_work_order_id}
                </p>
              </div>
            )}
          </div>
        )}
      </div>

      {linkModal && selected && (
        <LinkWorkOrderModal
          srId={selected.id}
          onClose={() => setLinkModal(false)}
          onLinked={load}
        />
      )}
    </div>
  );
}
