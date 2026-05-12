// Colored badge for work order status values
const STATUS_STYLES = {
  open:        'bg-slate-100 text-slate-700 border-slate-300',
  assigned:    'bg-blue-100 text-blue-700 border-blue-300',
  in_progress: 'bg-amber-100 text-amber-700 border-amber-300',
  on_hold:     'bg-orange-100 text-orange-700 border-orange-300',
  resolved:    'bg-green-100 text-green-700 border-green-300',
  closed:      'bg-slate-200 text-slate-600 border-slate-400',
  // Service request statuses
  pending:     'bg-yellow-100 text-yellow-700 border-yellow-300',
  triaged:     'bg-purple-100 text-purple-700 border-purple-300',
  linked:      'bg-blue-100 text-blue-700 border-blue-300',
  rejected:    'bg-red-100 text-red-700 border-red-300',
};

const STATUS_LABELS = {
  open: 'Open',
  assigned: 'Assigned',
  in_progress: 'In Progress',
  on_hold: 'On Hold',
  resolved: 'Resolved',
  closed: 'Closed',
  pending: 'Pending',
  triaged: 'Triaged',
  linked: 'Linked',
  rejected: 'Rejected',
};

export default function StatusBadge({ status, size = 'sm' }) {
  const style = STATUS_STYLES[status] || 'bg-gray-100 text-gray-600 border-gray-300';
  const label = STATUS_LABELS[status] || status;
  const padding = size === 'lg' ? 'px-3 py-1 text-sm' : 'px-2 py-0.5 text-xs';

  return (
    <span className={`inline-flex items-center border rounded-full font-medium ${style} ${padding}`}>
      {label}
    </span>
  );
}
