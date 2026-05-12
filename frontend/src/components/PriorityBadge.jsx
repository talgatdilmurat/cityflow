// Colored badge for priority levels — critical has a pulse animation
const PRIORITY_STYLES = {
  low:      'bg-green-100 text-green-700 border-green-300',
  medium:   'bg-blue-100 text-blue-700 border-blue-300',
  high:     'bg-orange-100 text-orange-700 border-orange-300',
  critical: 'bg-red-100 text-red-700 border-red-300 badge-critical',
};

export default function PriorityBadge({ priority, size = 'sm' }) {
  const style = PRIORITY_STYLES[priority] || 'bg-gray-100 text-gray-600 border-gray-300';
  const label = priority ? priority.charAt(0).toUpperCase() + priority.slice(1) : '—';
  const padding = size === 'lg' ? 'px-3 py-1 text-sm' : 'px-2 py-0.5 text-xs';

  return (
    <span className={`inline-flex items-center border rounded-full font-medium ${style} ${padding}`}>
      {label}
    </span>
  );
}
