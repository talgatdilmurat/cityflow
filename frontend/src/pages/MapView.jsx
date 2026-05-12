// Interactive Leaflet map — asset pins + service request markers + work order modal
import { useState, useEffect, useRef } from 'react';
import { useNavigate } from 'react-router-dom';
import { MapContainer, TileLayer, CircleMarker, Popup, useMap } from 'react-leaflet';
import { X, Filter } from 'lucide-react';
import client from '../api/client.js';
import StatusBadge from '../components/StatusBadge.jsx';
import LoadingSpinner from '../components/LoadingSpinner.jsx';
import { useToast } from '../components/Toast.jsx';

// Asset type → marker color
const TYPE_COLORS = {
  fire_hydrant:   '#ef4444',
  streetlight:    '#eab308',
  bench:          '#22c55e',
  road_sign:      '#3b82f6',
  storm_drain:    '#6b7280',
  traffic_signal: '#f97316',
};

// Asset status → opacity
const STATUS_OPACITY = {
  active:           1.0,
  needs_inspection: 0.7,
  under_repair:     0.5,
  decommissioned:   0.3,
};

const TYPE_LABELS = {
  fire_hydrant: 'Fire Hydrant',
  streetlight: 'Streetlight',
  bench: 'Bench',
  road_sign: 'Road Sign',
  storm_drain: 'Storm Drain',
  traffic_signal: 'Traffic Signal',
};

const ALL_TYPES = Object.keys(TYPE_COLORS);
const ALL_STATUSES = ['active', 'needs_inspection', 'under_repair', 'decommissioned'];

function CreateWorkOrderModal({ asset, staff, onClose, onCreated }) {
  const toast = useToast();
  const [form, setForm] = useState({
    title: '',
    type: 'maintenance',
    priority: 'medium',
    description: '',
    assigned_to: '',
    estimated_hours: '',
  });
  const [submitting, setSubmitting] = useState(false);

  async function handleSubmit(e) {
    e.preventDefault();
    if (!form.title.trim()) return;
    setSubmitting(true);
    try {
      await client.post('/workorders', {
        ...form,
        asset_id: asset.id,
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
    <div className="fixed inset-0 bg-black/40 z-[9999] flex items-center justify-center p-4">
      <div className="bg-white rounded-xl shadow-2xl w-full max-w-md">
        <div className="flex items-center justify-between px-5 py-4 border-b">
          <h2 className="font-semibold text-slate-800">New Work Order — {asset.name}</h2>
          <button onClick={onClose} className="text-slate-400 hover:text-slate-600"><X size={18} /></button>
        </div>
        <form onSubmit={handleSubmit} className="px-5 py-4 space-y-3">
          <div>
            <label className="block text-xs font-medium text-slate-600 mb-1">Title *</label>
            <input
              className="w-full border border-slate-300 rounded-md px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
              value={form.title}
              onChange={e => setForm(f => ({ ...f, title: e.target.value }))}
              placeholder="Brief description of work required"
              required
            />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-slate-600 mb-1">Type</label>
              <select className="w-full border border-slate-300 rounded-md px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
                value={form.type} onChange={e => setForm(f => ({ ...f, type: e.target.value }))}>
                {['maintenance','repair','inspection','emergency','replacement'].map(t => (
                  <option key={t} value={t}>{t.charAt(0).toUpperCase()+t.slice(1)}</option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600 mb-1">Priority</label>
              <select className="w-full border border-slate-300 rounded-md px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
                value={form.priority} onChange={e => setForm(f => ({ ...f, priority: e.target.value }))}>
                {['low','medium','high','critical'].map(p => (
                  <option key={p} value={p}>{p.charAt(0).toUpperCase()+p.slice(1)}</option>
                ))}
              </select>
            </div>
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-600 mb-1">Description</label>
            <textarea
              className="w-full border border-slate-300 rounded-md px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500 resize-none"
              rows={3}
              value={form.description}
              onChange={e => setForm(f => ({ ...f, description: e.target.value }))}
              placeholder="Detailed description of the work required"
            />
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
                value={form.estimated_hours}
                onChange={e => setForm(f => ({ ...f, estimated_hours: e.target.value }))}
                placeholder="0.0"
              />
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

export default function MapView() {
  const navigate = useNavigate();
  const [assets, setAssets] = useState([]);
  const [serviceRequests, setServiceRequests] = useState([]);
  const [staff, setStaff] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [modalAsset, setModalAsset] = useState(null);
  const [showFilters, setShowFilters] = useState(false);
  const [typeFilter, setTypeFilter] = useState(new Set(ALL_TYPES));
  const [statusFilter, setStatusFilter] = useState(new Set(ALL_STATUSES));
  const toast = useToast();

  useEffect(() => {
    async function load() {
      try {
        const [aRes, srRes, sRes] = await Promise.all([
          client.get('/assets'),
          client.get('/servicerequests', { params: { status: 'pending' } }),
          client.get('/staff'),
        ]);
        setAssets(aRes.data);
        setServiceRequests(srRes.data);
        setStaff(sRes.data);
      } catch (err) {
        setError('Failed to load map data. Is the backend running?');
      } finally {
        setLoading(false);
      }
    }
    load();
  }, []);

  const toggleType = (t) => setTypeFilter(prev => {
    const next = new Set(prev);
    next.has(t) ? next.delete(t) : next.add(t);
    return next;
  });

  const toggleStatus = (s) => setStatusFilter(prev => {
    const next = new Set(prev);
    next.has(s) ? next.delete(s) : next.add(s);
    return next;
  });

  const visibleAssets = assets.filter(a => typeFilter.has(a.type) && statusFilter.has(a.status));

  if (loading) return <div className="flex items-center justify-center h-full"><LoadingSpinner label="Loading map data..." size="lg" /></div>;
  if (error) return <div className="flex items-center justify-center h-full text-red-500 text-sm">{error}</div>;

  return (
    <div className="relative h-full">
      {/* Filter panel toggle */}
      <div className="absolute top-4 right-4 z-10 flex flex-col gap-2">
        <button
          onClick={() => setShowFilters(f => !f)}
          className="flex items-center gap-2 bg-white border border-slate-200 rounded-lg px-3 py-2 text-sm font-medium text-slate-700 shadow-sm hover:bg-slate-50"
        >
          <Filter size={15} />
          Filters
        </button>

        {showFilters && (
          <div className="bg-white border border-slate-200 rounded-lg shadow-lg p-4 w-56">
            <p className="text-xs font-semibold text-slate-500 uppercase mb-2">Asset Type</p>
            <div className="space-y-1.5 mb-4">
              {ALL_TYPES.map(t => (
                <label key={t} className="flex items-center gap-2 cursor-pointer">
                  <input type="checkbox" checked={typeFilter.has(t)} onChange={() => toggleType(t)}
                    className="rounded" />
                  <span className="w-3 h-3 rounded-full flex-shrink-0" style={{ background: TYPE_COLORS[t] }} />
                  <span className="text-xs text-slate-700">{TYPE_LABELS[t]}</span>
                </label>
              ))}
            </div>
            <p className="text-xs font-semibold text-slate-500 uppercase mb-2">Status</p>
            <div className="space-y-1.5">
              {ALL_STATUSES.map(s => (
                <label key={s} className="flex items-center gap-2 cursor-pointer">
                  <input type="checkbox" checked={statusFilter.has(s)} onChange={() => toggleStatus(s)}
                    className="rounded" />
                  <span className="text-xs text-slate-700 capitalize">{s.replace('_', ' ')}</span>
                </label>
              ))}
            </div>

            {/* Legend */}
            <div className="mt-4 pt-3 border-t border-slate-100">
              <p className="text-xs font-semibold text-slate-500 uppercase mb-2">Legend</p>
              {ALL_TYPES.map(t => (
                <div key={t} className="flex items-center gap-2 mb-1">
                  <span className="w-3 h-3 rounded-full flex-shrink-0" style={{ background: TYPE_COLORS[t] }} />
                  <span className="text-xs text-slate-600">{TYPE_LABELS[t]}</span>
                </div>
              ))}
              <div className="flex items-center gap-2 mt-2">
                <span className="w-3 h-3 rounded-full flex-shrink-0 bg-purple-500" />
                <span className="text-xs text-slate-600">Pending Service Request</span>
              </div>
            </div>
          </div>
        )}
      </div>

      <MapContainer
        center={[43.0, -81.25]}
        zoom={13}
        style={{ height: '100%', width: '100%' }}
        zoomControl={true}
      >
        <TileLayer
          attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>'
          url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png"
        />

        {/* Asset pins */}
        {visibleAssets.map(asset => (
          <CircleMarker
            key={asset.id}
            center={[parseFloat(asset.lat), parseFloat(asset.lng)]}
            radius={10}
            pathOptions={{
              color: TYPE_COLORS[asset.type] || '#666',
              fillColor: TYPE_COLORS[asset.type] || '#666',
              fillOpacity: STATUS_OPACITY[asset.status] ?? 1,
              weight: 2,
            }}
          >
            <Popup maxWidth={260}>
              <div className="text-sm space-y-2 py-1">
                <div className="font-semibold text-slate-800">{asset.name}</div>
                <div className="flex items-center gap-2">
                  <span className="text-xs text-slate-500 capitalize">{asset.type.replace('_', ' ')}</span>
                  <StatusBadge status={asset.status} />
                </div>
                {asset.address && <div className="text-xs text-slate-600">{asset.address}</div>}
                {asset.ward && <div className="text-xs text-slate-500">{asset.ward}</div>}
                {asset.last_inspected && (
                  <div className="text-xs text-slate-500">
                    Last inspected: {new Date(asset.last_inspected).toLocaleDateString()}
                  </div>
                )}
                <div className="flex gap-2 pt-1">
                  <button
                    onClick={() => navigate(`/workorders?asset_id=${asset.id}`)}
                    className="flex-1 text-xs px-2 py-1.5 border border-slate-300 rounded text-slate-700 hover:bg-slate-50"
                  >
                    View Work Orders
                  </button>
                  <button
                    onClick={() => setModalAsset(asset)}
                    className="flex-1 text-xs px-2 py-1.5 bg-blue-600 text-white rounded hover:bg-blue-700"
                  >
                    Create Work Order
                  </button>
                </div>
              </div>
            </Popup>
          </CircleMarker>
        ))}

        {/* Pending service request markers */}
        {serviceRequests.filter(sr => sr.lat && sr.lng).map(sr => (
          <CircleMarker
            key={`sr-${sr.id}`}
            center={[parseFloat(sr.lat), parseFloat(sr.lng)]}
            radius={8}
            pathOptions={{
              color: '#7c3aed',
              fillColor: '#8b5cf6',
              fillOpacity: 0.8,
              weight: 2,
            }}
          >
            <Popup maxWidth={240}>
              <div className="text-sm space-y-2 py-1">
                <div className="font-semibold text-slate-800">{sr.title}</div>
                <div className="text-xs text-slate-600 line-clamp-3">{sr.description}</div>
                {sr.submitter_name && <div className="text-xs text-slate-500">From: {sr.submitter_name}</div>}
                <StatusBadge status={sr.status} />
                <button
                  onClick={() => navigate('/servicerequests')}
                  className="w-full text-xs px-2 py-1.5 bg-purple-600 text-white rounded hover:bg-purple-700 mt-1"
                >
                  View & Triage with AI →
                </button>
              </div>
            </Popup>
          </CircleMarker>
        ))}
      </MapContainer>

      {/* Work order creation modal */}
      {modalAsset && (
        <CreateWorkOrderModal
          asset={modalAsset}
          staff={staff}
          onClose={() => setModalAsset(null)}
          onCreated={() => {}}
        />
      )}
    </div>
  );
}
