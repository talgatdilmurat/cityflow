// Full work order detail page — status history, editable fields, status transitions
import { useState, useEffect } from 'react';
import { useParams, Link } from 'react-router-dom';
import { ArrowLeft, Clock, User, MapPin, CheckCircle, AlertCircle } from 'lucide-react';
import client from '../api/client.js';
import StatusBadge from '../components/StatusBadge.jsx';
import PriorityBadge from '../components/PriorityBadge.jsx';
import LoadingSpinner from '../components/LoadingSpinner.jsx';
import { useToast } from '../components/Toast.jsx';

const STATUSES = ['open', 'assigned', 'in_progress', 'on_hold', 'resolved', 'closed'];

function HistoryTimeline({ history }) {
  if (!history.length) return <p className="text-sm text-slate-400 italic">No history recorded yet.</p>;
  return (
    <div className="space-y-4">
      {history.map((entry, i) => (
        <div key={entry.id} className="flex gap-3">
          <div className="flex flex-col items-center">
            <div className={`w-3 h-3 rounded-full border-2 mt-0.5 flex-shrink-0 ${i === history.length - 1 ? 'bg-blue-600 border-blue-600' : 'bg-white border-slate-300'}`} />
            {i < history.length - 1 && <div className="w-0.5 flex-1 bg-slate-200 mt-1" />}
          </div>
          <div className="pb-4">
            <div className="flex items-center gap-2 mb-0.5">
              {entry.old_status
                ? <><StatusBadge status={entry.old_status} /> <span className="text-xs text-slate-400">→</span> <StatusBadge status={entry.new_status} /></>
                : <StatusBadge status={entry.new_status} />
              }
            </div>
            {entry.notes && <p className="text-xs text-slate-600 mt-1">{entry.notes}</p>}
            <p className="text-xs text-slate-400 mt-1">
              {entry.changed_by_name && `${entry.changed_by_name} · `}
              {new Date(entry.changed_at).toLocaleString()}
            </p>
          </div>
        </div>
      ))}
    </div>
  );
}

export default function WorkOrderDetail() {
  const { id } = useParams();
  const toast = useToast();
  const [wo, setWo] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [newStatus, setNewStatus] = useState('');
  const [statusNotes, setStatusNotes] = useState('');
  const [updatingStatus, setUpdatingStatus] = useState(false);
  const [editMode, setEditMode] = useState(false);
  const [editForm, setEditForm] = useState({});
  const [staff, setStaff] = useState([]);

  async function load() {
    try {
      const res = await client.get(`/workorders/${id}`);
      setWo(res.data);
      setNewStatus(res.data.status);
      setEditForm({
        title: res.data.title,
        description: res.data.description || '',
        priority: res.data.priority,
        assigned_to: res.data.assigned_to || '',
        estimated_hours: res.data.estimated_hours || '',
        actual_hours: res.data.actual_hours || '',
        resolution_notes: res.data.resolution_notes || '',
      });
      setError(null);
    } catch {
      setError('Work order not found');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    load();
    client.get('/staff').then(r => setStaff(r.data)).catch(() => {});
  }, [id]);

  async function handleStatusUpdate() {
    if (newStatus === wo.status) return;
    setUpdatingStatus(true);
    try {
      await client.put(`/workorders/${id}/status`, {
        new_status: newStatus,
        notes: statusNotes,
        changed_by: 1, // Maria Santos (admin) — hardcoded for demo
      });
      toast(`Status updated to ${newStatus}`);
      setStatusNotes('');
      load();
    } catch (err) {
      toast(err.response?.data?.error || 'Failed to update status', 'error');
    } finally {
      setUpdatingStatus(false);
    }
  }

  async function handleSaveEdit() {
    try {
      await client.put(`/workorders/${id}`, {
        ...editForm,
        assigned_to: editForm.assigned_to || null,
        estimated_hours: editForm.estimated_hours || null,
        actual_hours: editForm.actual_hours || null,
      });
      toast('Work order updated');
      setEditMode(false);
      load();
    } catch (err) {
      toast(err.response?.data?.error || 'Failed to update', 'error');
    }
  }

  if (loading) return <div className="flex justify-center py-20"><LoadingSpinner label="Loading work order..." /></div>;
  if (error || !wo) return <div className="p-6 text-red-500 text-sm">{error}</div>;

  return (
    <div className="p-6 max-w-6xl mx-auto">
      {/* Back link */}
      <Link to="/workorders" className="inline-flex items-center gap-1.5 text-sm text-slate-500 hover:text-slate-700 mb-5">
        <ArrowLeft size={14} /> Back to Work Orders
      </Link>

      <div className="flex gap-6">
        {/* Left column — main content */}
        <div className="flex-1 min-w-0 space-y-5">
          {/* Title & description */}
          <div className="bg-white border border-slate-200 rounded-lg p-5">
            <div className="flex items-start justify-between gap-4 mb-3">
              {editMode ? (
                <input className="flex-1 border border-slate-300 rounded-md px-3 py-2 text-sm font-semibold focus:outline-none focus:ring-2 focus:ring-blue-500"
                  value={editForm.title} onChange={e => setEditForm(f => ({ ...f, title: e.target.value }))} />
              ) : (
                <h2 className="text-lg font-semibold text-slate-800 flex-1">{wo.title}</h2>
              )}
              <span className="text-xs text-slate-400 font-mono flex-shrink-0">#{wo.id}</span>
            </div>
            {editMode ? (
              <textarea className="w-full border border-slate-300 rounded-md px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500 resize-none"
                rows={4} value={editForm.description} onChange={e => setEditForm(f => ({ ...f, description: e.target.value }))} />
            ) : (
              <p className="text-sm text-slate-600 leading-relaxed">{wo.description || <span className="italic text-slate-400">No description</span>}</p>
            )}
          </div>

          {/* Asset card */}
          {wo.asset_name && (
            <div className="bg-white border border-slate-200 rounded-lg p-5">
              <h3 className="text-xs font-semibold text-slate-500 uppercase tracking-wide mb-3">Related Asset</h3>
              <div className="flex items-start gap-3">
                <MapPin size={16} className="text-slate-400 mt-0.5 flex-shrink-0" />
                <div>
                  <p className="text-sm font-medium text-slate-800">{wo.asset_name}</p>
                  <p className="text-xs text-slate-500 capitalize mt-0.5">{wo.asset_type?.replace('_', ' ')} · {wo.asset_ward}</p>
                  {wo.asset_address && <p className="text-xs text-slate-500">{wo.asset_address}</p>}
                </div>
              </div>
            </div>
          )}

          {/* Status timeline */}
          <div className="bg-white border border-slate-200 rounded-lg p-5">
            <h3 className="text-xs font-semibold text-slate-500 uppercase tracking-wide mb-4">Status History</h3>
            <HistoryTimeline history={wo.history || []} />
          </div>

          {/* Resolution notes */}
          {(wo.status === 'resolved' || wo.status === 'closed' || editMode) && (
            <div className="bg-white border border-slate-200 rounded-lg p-5">
              <h3 className="text-xs font-semibold text-slate-500 uppercase tracking-wide mb-3">Resolution Notes</h3>
              {editMode ? (
                <textarea className="w-full border border-slate-300 rounded-md px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500 resize-none"
                  rows={3} value={editForm.resolution_notes}
                  onChange={e => setEditForm(f => ({ ...f, resolution_notes: e.target.value }))}
                  placeholder="Describe how the issue was resolved..." />
              ) : (
                <p className="text-sm text-slate-600">{wo.resolution_notes || <span className="italic text-slate-400">No resolution notes</span>}</p>
              )}
            </div>
          )}

          {/* Edit actions */}
          {editMode && (
            <div className="flex gap-2">
              <button onClick={() => setEditMode(false)}
                className="px-4 py-2 border border-slate-300 rounded-lg text-sm text-slate-700 hover:bg-slate-50">
                Cancel
              </button>
              <button onClick={handleSaveEdit}
                className="px-4 py-2 bg-blue-600 text-white rounded-lg text-sm font-medium hover:bg-blue-700">
                Save Changes
              </button>
            </div>
          )}
        </div>

        {/* Right column — metadata & controls */}
        <div className="w-72 flex-shrink-0 space-y-4">
          {/* Status control */}
          <div className="bg-white border border-slate-200 rounded-lg p-4">
            <h3 className="text-xs font-semibold text-slate-500 uppercase tracking-wide mb-3">Status</h3>
            <div className="mb-3">
              <StatusBadge status={wo.status} size="lg" />
            </div>
            <select className="w-full border border-slate-300 rounded-md px-3 py-2 text-sm mb-2 focus:outline-none focus:ring-2 focus:ring-blue-500"
              value={newStatus} onChange={e => setNewStatus(e.target.value)}>
              {STATUSES.map(s => <option key={s} value={s}>{s.replace('_', ' ').replace(/\b\w/g, c => c.toUpperCase())}</option>)}
            </select>
            <textarea className="w-full border border-slate-300 rounded-md px-3 py-2 text-xs mb-2 resize-none focus:outline-none focus:ring-2 focus:ring-blue-500"
              rows={2} placeholder="Notes about this status change (optional)"
              value={statusNotes} onChange={e => setStatusNotes(e.target.value)} />
            <button
              onClick={handleStatusUpdate}
              disabled={updatingStatus || newStatus === wo.status}
              className="w-full py-2 bg-blue-600 text-white rounded-md text-sm font-medium hover:bg-blue-700 disabled:opacity-40"
            >
              {updatingStatus ? 'Updating...' : 'Update Status'}
            </button>
          </div>

          {/* Details */}
          <div className="bg-white border border-slate-200 rounded-lg p-4 space-y-3">
            <h3 className="text-xs font-semibold text-slate-500 uppercase tracking-wide">Details</h3>
            <div>
              <p className="text-xs text-slate-500 mb-1">Priority</p>
              {editMode ? (
                <select className="w-full border border-slate-300 rounded-md px-2 py-1.5 text-sm focus:outline-none"
                  value={editForm.priority} onChange={e => setEditForm(f => ({ ...f, priority: e.target.value }))}>
                  {['low','medium','high','critical'].map(p => <option key={p} value={p}>{p.charAt(0).toUpperCase()+p.slice(1)}</option>)}
                </select>
              ) : (
                <PriorityBadge priority={wo.priority} size="lg" />
              )}
            </div>
            <div>
              <p className="text-xs text-slate-500 mb-1">Type</p>
              <p className="text-sm text-slate-800 capitalize">{wo.type}</p>
            </div>
            <div>
              <p className="text-xs text-slate-500 mb-1">Assigned To</p>
              {editMode ? (
                <select className="w-full border border-slate-300 rounded-md px-2 py-1.5 text-sm focus:outline-none"
                  value={editForm.assigned_to} onChange={e => setEditForm(f => ({ ...f, assigned_to: e.target.value }))}>
                  <option value="">Unassigned</option>
                  {staff.map(s => <option key={s.id} value={s.id}>{s.name}</option>)}
                </select>
              ) : (
                <div className="flex items-center gap-1.5">
                  <User size={13} className="text-slate-400" />
                  <span className="text-sm text-slate-800">{wo.assigned_to_name || <span className="text-slate-400">Unassigned</span>}</span>
                </div>
              )}
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <p className="text-xs text-slate-500 mb-1">Est. Hours</p>
                {editMode ? (
                  <input type="number" min="0" step="0.5" className="w-full border border-slate-300 rounded-md px-2 py-1.5 text-sm focus:outline-none"
                    value={editForm.estimated_hours} onChange={e => setEditForm(f => ({ ...f, estimated_hours: e.target.value }))} />
                ) : (
                  <p className="text-sm text-slate-800">{wo.estimated_hours ?? <span className="text-slate-400">—</span>}</p>
                )}
              </div>
              <div>
                <p className="text-xs text-slate-500 mb-1">Actual Hours</p>
                {editMode ? (
                  <input type="number" min="0" step="0.5" className="w-full border border-slate-300 rounded-md px-2 py-1.5 text-sm focus:outline-none"
                    value={editForm.actual_hours} onChange={e => setEditForm(f => ({ ...f, actual_hours: e.target.value }))} />
                ) : (
                  <p className="text-sm text-slate-800">{wo.actual_hours ?? <span className="text-slate-400">—</span>}</p>
                )}
              </div>
            </div>
          </div>

          {/* Dates */}
          <div className="bg-white border border-slate-200 rounded-lg p-4 space-y-2">
            <h3 className="text-xs font-semibold text-slate-500 uppercase tracking-wide mb-1">Timestamps</h3>
            <div className="flex items-center gap-2 text-xs text-slate-600">
              <Clock size={12} className="text-slate-400" />
              <span>Created: {new Date(wo.created_at).toLocaleString()}</span>
            </div>
            <div className="flex items-center gap-2 text-xs text-slate-600">
              <Clock size={12} className="text-slate-400" />
              <span>Updated: {new Date(wo.updated_at).toLocaleString()}</span>
            </div>
            {wo.resolved_at && (
              <div className="flex items-center gap-2 text-xs text-green-600">
                <CheckCircle size={12} />
                <span>Resolved: {new Date(wo.resolved_at).toLocaleString()}</span>
              </div>
            )}
          </div>

          {/* Edit button */}
          {!editMode && (
            <button onClick={() => setEditMode(true)}
              className="w-full py-2 border border-slate-300 rounded-lg text-sm text-slate-700 hover:bg-slate-50">
              Edit Work Order
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
