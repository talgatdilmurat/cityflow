// Asset registry — searchable sortable table with slide-out detail panel
import { useState, useEffect } from 'react';
import { Search, X, ChevronRight, Edit2, Check } from 'lucide-react';
import { Link } from 'react-router-dom';
import client from '../api/client.js';
import StatusBadge from '../components/StatusBadge.jsx';
import LoadingSpinner from '../components/LoadingSpinner.jsx';
import { useToast } from '../components/Toast.jsx';

const TYPE_LABELS = {
  fire_hydrant: 'Fire Hydrant', streetlight: 'Streetlight', bench: 'Bench',
  road_sign: 'Road Sign', storm_drain: 'Storm Drain', traffic_signal: 'Traffic Signal',
};
const TYPES = Object.keys(TYPE_LABELS);
const STATUSES = ['active', 'needs_inspection', 'under_repair', 'decommissioned'];
const WARDS = ['Ward 4', 'Ward 5', 'Ward 6', 'Ward 7', 'Ward 9', 'Ward 13', 'Ward 14', 'Ward 15'];

export default function Assets() {
  const toast = useToast();
  const [assets, setAssets] = useState([]);
  const [loading, setLoading] = useState(true);
  const [selected, setSelected] = useState(null);
  const [selectedDetail, setSelectedDetail] = useState(null);
  const [loadingDetail, setLoadingDetail] = useState(false);
  const [editMode, setEditMode] = useState(false);
  const [editForm, setEditForm] = useState({});
  const [search, setSearch] = useState('');
  const [typeFilter, setTypeFilter] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [wardFilter, setWardFilter] = useState('');

  async function load() {
    setLoading(true);
    try {
      const params = {};
      if (typeFilter) params.type = typeFilter;
      if (statusFilter) params.status = statusFilter;
      if (wardFilter) params.ward = wardFilter;
      const res = await client.get('/assets', { params });
      setAssets(res.data);
    } catch {
      toast('Failed to load assets', 'error');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => { load(); }, [typeFilter, statusFilter, wardFilter]);

  async function loadDetail(id) {
    setLoadingDetail(true);
    try {
      const res = await client.get(`/assets/${id}`);
      setSelectedDetail(res.data);
      setEditForm({ status: res.data.status, notes: res.data.notes || '', last_inspected: res.data.last_inspected?.split('T')[0] || '' });
    } catch {
      toast('Failed to load asset details', 'error');
    } finally {
      setLoadingDetail(false);
    }
  }

  function handleRowClick(asset) {
    setSelected(asset);
    setEditMode(false);
    loadDetail(asset.id);
  }

  async function handleSave() {
    try {
      await client.put(`/assets/${selected.id}`, editForm);
      toast('Asset updated');
      setEditMode(false);
      load();
      loadDetail(selected.id);
    } catch (err) {
      toast(err.response?.data?.error || 'Update failed', 'error');
    }
  }

  const displayed = assets.filter(a =>
    !search || a.name.toLowerCase().includes(search.toLowerCase()) || a.address?.toLowerCase().includes(search.toLowerCase())
  );

  return (
    <div className="flex h-full">
      {/* Table panel */}
      <div className={`flex flex-col flex-1 min-w-0 transition-all ${selected ? 'mr-0' : ''}`}>
        {/* Filters */}
        <div className="p-4 border-b border-slate-200 bg-white">
          <div className="flex flex-wrap gap-3 items-center">
            <div className="flex items-center gap-2 border border-slate-300 rounded-md px-3 py-1.5 flex-1 min-w-40">
              <Search size={14} className="text-slate-400" />
              <input className="flex-1 text-sm outline-none placeholder:text-slate-400"
                placeholder="Search assets..." value={search} onChange={e => setSearch(e.target.value)} />
            </div>
            <select className="border border-slate-300 rounded-md px-3 py-1.5 text-sm focus:outline-none"
              value={typeFilter} onChange={e => setTypeFilter(e.target.value)}>
              <option value="">All Types</option>
              {TYPES.map(t => <option key={t} value={t}>{TYPE_LABELS[t]}</option>)}
            </select>
            <select className="border border-slate-300 rounded-md px-3 py-1.5 text-sm focus:outline-none"
              value={statusFilter} onChange={e => setStatusFilter(e.target.value)}>
              <option value="">All Statuses</option>
              {STATUSES.map(s => <option key={s} value={s}>{s.replace('_', ' ').replace(/\b\w/g, c => c.toUpperCase())}</option>)}
            </select>
            <select className="border border-slate-300 rounded-md px-3 py-1.5 text-sm focus:outline-none"
              value={wardFilter} onChange={e => setWardFilter(e.target.value)}>
              <option value="">All Wards</option>
              {WARDS.map(w => <option key={w} value={w}>{w}</option>)}
            </select>
            {(typeFilter || statusFilter || wardFilter || search) && (
              <button onClick={() => { setTypeFilter(''); setStatusFilter(''); setWardFilter(''); setSearch(''); }}
                className="text-xs text-slate-500 hover:text-slate-700 flex items-center gap-1">
                <X size={12} /> Clear
              </button>
            )}
          </div>
          <p className="text-xs text-slate-500 mt-2">{displayed.length} assets</p>
        </div>

        {/* Table */}
        {loading ? (
          <LoadingSpinner label="Loading assets..." />
        ) : (
          <div className="flex-1 overflow-auto">
            <table className="w-full text-sm">
              <thead className="sticky top-0 bg-slate-50 border-b border-slate-200 z-10">
                <tr>
                  <th className="text-left px-4 py-3 text-xs font-medium text-slate-600 uppercase tracking-wide">ID</th>
                  <th className="text-left px-4 py-3 text-xs font-medium text-slate-600 uppercase tracking-wide">Name</th>
                  <th className="text-left px-4 py-3 text-xs font-medium text-slate-600 uppercase tracking-wide">Type</th>
                  <th className="text-left px-4 py-3 text-xs font-medium text-slate-600 uppercase tracking-wide">Status</th>
                  <th className="text-left px-4 py-3 text-xs font-medium text-slate-600 uppercase tracking-wide">Ward</th>
                  <th className="text-left px-4 py-3 text-xs font-medium text-slate-600 uppercase tracking-wide">Address</th>
                  <th className="text-left px-4 py-3 text-xs font-medium text-slate-600 uppercase tracking-wide">Last Inspected</th>
                  <th className="px-4 py-3"></th>
                </tr>
              </thead>
              <tbody>
                {displayed.map((asset, i) => (
                  <tr
                    key={asset.id}
                    onClick={() => handleRowClick(asset)}
                    className={`border-b border-slate-100 cursor-pointer transition-colors
                      ${selected?.id === asset.id ? 'bg-blue-50' : i % 2 === 0 ? 'hover:bg-slate-50' : 'bg-slate-50/40 hover:bg-slate-100/60'}`}
                  >
                    <td className="px-4 py-3 text-slate-500 font-mono text-xs">#{asset.id}</td>
                    <td className="px-4 py-3 font-medium text-slate-800">{asset.name}</td>
                    <td className="px-4 py-3 text-xs text-slate-600">{TYPE_LABELS[asset.type] || asset.type}</td>
                    <td className="px-4 py-3"><StatusBadge status={asset.status} /></td>
                    <td className="px-4 py-3 text-xs text-slate-600">{asset.ward}</td>
                    <td className="px-4 py-3 text-xs text-slate-600 max-w-xs truncate">{asset.address}</td>
                    <td className="px-4 py-3 text-xs text-slate-500">
                      {asset.last_inspected ? new Date(asset.last_inspected).toLocaleDateString() : '—'}
                    </td>
                    <td className="px-4 py-3">
                      <ChevronRight size={14} className="text-slate-400" />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Slide-out detail panel */}
      {selected && (
        <div className="w-80 flex-shrink-0 border-l border-slate-200 bg-white flex flex-col overflow-hidden">
          <div className="flex items-center justify-between px-4 py-3 border-b border-slate-200">
            <h3 className="text-sm font-semibold text-slate-800 truncate">{selected.name}</h3>
            <div className="flex items-center gap-2">
              {!editMode
                ? <button onClick={() => setEditMode(true)} className="text-slate-400 hover:text-blue-600"><Edit2 size={14} /></button>
                : <button onClick={handleSave} className="text-green-600 hover:text-green-700"><Check size={14} /></button>
              }
              <button onClick={() => { setSelected(null); setSelectedDetail(null); setEditMode(false); }}
                className="text-slate-400 hover:text-slate-600"><X size={16} /></button>
            </div>
          </div>

          {loadingDetail ? (
            <LoadingSpinner label="Loading details..." />
          ) : selectedDetail ? (
            <div className="flex-1 overflow-y-auto custom-scroll p-4 space-y-4">
              <div>
                <p className="text-xs font-medium text-slate-500 uppercase tracking-wide mb-2">Asset Details</p>
                <div className="space-y-2">
                  <div>
                    <p className="text-xs text-slate-400">Type</p>
                    <p className="text-sm text-slate-800">{TYPE_LABELS[selectedDetail.type]}</p>
                  </div>
                  <div>
                    <p className="text-xs text-slate-400">Status</p>
                    {editMode ? (
                      <select className="w-full border border-slate-300 rounded px-2 py-1 text-sm mt-0.5 focus:outline-none"
                        value={editForm.status} onChange={e => setEditForm(f => ({ ...f, status: e.target.value }))}>
                        {STATUSES.map(s => <option key={s} value={s}>{s.replace('_', ' ').replace(/\b\w/g, c => c.toUpperCase())}</option>)}
                      </select>
                    ) : (
                      <div className="mt-0.5"><StatusBadge status={selectedDetail.status} /></div>
                    )}
                  </div>
                  <div>
                    <p className="text-xs text-slate-400">Ward</p>
                    <p className="text-sm text-slate-800">{selectedDetail.ward}</p>
                  </div>
                  <div>
                    <p className="text-xs text-slate-400">Address</p>
                    <p className="text-sm text-slate-800">{selectedDetail.address}</p>
                  </div>
                  <div>
                    <p className="text-xs text-slate-400">Installed</p>
                    <p className="text-sm text-slate-800">{selectedDetail.installed_date ? new Date(selectedDetail.installed_date).toLocaleDateString() : '—'}</p>
                  </div>
                  <div>
                    <p className="text-xs text-slate-400">Last Inspected</p>
                    {editMode ? (
                      <input type="date" className="w-full border border-slate-300 rounded px-2 py-1 text-sm mt-0.5 focus:outline-none"
                        value={editForm.last_inspected} onChange={e => setEditForm(f => ({ ...f, last_inspected: e.target.value }))} />
                    ) : (
                      <p className="text-sm text-slate-800">{selectedDetail.last_inspected ? new Date(selectedDetail.last_inspected).toLocaleDateString() : '—'}</p>
                    )}
                  </div>
                  <div>
                    <p className="text-xs text-slate-400">Notes</p>
                    {editMode ? (
                      <textarea className="w-full border border-slate-300 rounded px-2 py-1 text-sm mt-0.5 resize-none focus:outline-none"
                        rows={3} value={editForm.notes} onChange={e => setEditForm(f => ({ ...f, notes: e.target.value }))} />
                    ) : (
                      <p className="text-sm text-slate-700">{selectedDetail.notes || <span className="text-slate-400 italic">No notes</span>}</p>
                    )}
                  </div>
                </div>
              </div>

              {/* Recent work orders */}
              {selectedDetail.recent_work_orders?.length > 0 && (
                <div>
                  <p className="text-xs font-medium text-slate-500 uppercase tracking-wide mb-2">Recent Work Orders</p>
                  <div className="space-y-2">
                    {selectedDetail.recent_work_orders.map(wo => (
                      <Link key={wo.id} to={`/workorders/${wo.id}`}
                        className="block border border-slate-200 rounded-md p-2.5 hover:bg-slate-50 text-xs">
                        <p className="font-medium text-slate-800 line-clamp-1">#{wo.id} — {wo.title}</p>
                        <div className="flex gap-1 mt-1">
                          <StatusBadge status={wo.status} />
                        </div>
                        <p className="text-slate-400 mt-1">{new Date(wo.created_at).toLocaleDateString()}</p>
                      </Link>
                    ))}
                  </div>
                </div>
              )}
            </div>
          ) : null}
        </div>
      )}
    </div>
  );
}
