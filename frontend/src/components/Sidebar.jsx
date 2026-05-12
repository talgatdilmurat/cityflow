// Persistent left sidebar — navigation + logged-in user display
import { NavLink } from 'react-router-dom';
import { Map, ClipboardList, MessageSquare, Layers, BarChart2, Building2 } from 'lucide-react';

const NAV_ITEMS = [
  { to: '/map',             icon: Map,           label: 'Map View' },
  { to: '/workorders',      icon: ClipboardList, label: 'Work Orders' },
  { to: '/servicerequests', icon: MessageSquare, label: 'Service Requests' },
  { to: '/assets',          icon: Layers,        label: 'Assets' },
  { to: '/dashboard',       icon: BarChart2,     label: 'Dashboard' },
];

export default function Sidebar() {
  return (
    <aside className="w-60 flex-shrink-0 bg-slate-900 flex flex-col h-full">
      {/* Logo / App name */}
      <div className="px-5 py-5 border-b border-slate-700">
        <div className="flex items-center gap-2">
          <Building2 className="text-blue-400" size={22} />
          <span className="text-white font-bold text-lg tracking-tight">CityFlow</span>
        </div>
        <p className="text-slate-400 text-xs mt-1">Municipal Asset Management</p>
      </div>

      {/* Nav links */}
      <nav className="flex-1 px-3 py-4 space-y-1">
        {NAV_ITEMS.map(({ to, icon: Icon, label }) => (
          <NavLink
            key={to}
            to={to}
            className={({ isActive }) =>
              `flex items-center gap-3 px-3 py-2.5 rounded-md text-sm font-medium transition-colors ${
                isActive
                  ? 'bg-blue-600 text-white'
                  : 'text-slate-300 hover:bg-slate-800 hover:text-white'
              }`
            }
          >
            <Icon size={17} />
            {label}
          </NavLink>
        ))}
      </nav>

      {/* Logged-in user */}
      <div className="px-4 py-4 border-t border-slate-700">
        <div className="flex items-center gap-3">
          <div className="w-8 h-8 rounded-full bg-blue-500 flex items-center justify-center text-white text-sm font-bold flex-shrink-0">
            TD
          </div>
          <div className="min-w-0">
            <p className="text-white text-sm font-medium truncate">Talgat Dilmurat</p>
            <p className="text-slate-400 text-xs">Admin</p>
          </div>
        </div>
      </div>
    </aside>
  );
}
