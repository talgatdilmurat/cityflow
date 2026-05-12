// App root — React Router layout shell with persistent sidebar
import { BrowserRouter, Routes, Route, Navigate } from 'react-router-dom';
import Sidebar from './components/Sidebar.jsx';
import MapView from './pages/MapView.jsx';
import WorkOrders from './pages/WorkOrders.jsx';
import WorkOrderDetail from './pages/WorkOrderDetail.jsx';
import ServiceRequests from './pages/ServiceRequests.jsx';
import Assets from './pages/Assets.jsx';
import Dashboard from './pages/Dashboard.jsx';

const PAGE_TITLES = {
  '/map': 'Map View',
  '/workorders': 'Work Orders',
  '/servicerequests': 'Service Requests',
  '/assets': 'Asset Registry',
  '/dashboard': 'Dashboard',
};

function Layout({ children, title }) {
  return (
    <div className="flex h-screen bg-slate-100 overflow-hidden">
      <Sidebar />
      <div className="flex flex-col flex-1 min-w-0">
        {/* Top bar */}
        <header className="bg-white border-b border-slate-200 px-6 py-3 flex items-center flex-shrink-0">
          <h1 className="text-lg font-semibold text-slate-800">{title}</h1>
        </header>
        <main className="flex-1 overflow-auto">
          {children}
        </main>
      </div>
    </div>
  );
}

export default function App() {
  return (
    <BrowserRouter>
      <Routes>
        <Route path="/" element={<Navigate to="/map" replace />} />
        <Route path="/map" element={
          <Layout title="Map View"><MapView /></Layout>
        } />
        <Route path="/workorders" element={
          <Layout title="Work Orders"><WorkOrders /></Layout>
        } />
        <Route path="/workorders/:id" element={
          <Layout title="Work Order Detail"><WorkOrderDetail /></Layout>
        } />
        <Route path="/servicerequests" element={
          <Layout title="Service Requests"><ServiceRequests /></Layout>
        } />
        <Route path="/assets" element={
          <Layout title="Asset Registry"><Assets /></Layout>
        } />
        <Route path="/dashboard" element={
          <Layout title="Dashboard"><Dashboard /></Layout>
        } />
      </Routes>
    </BrowserRouter>
  );
}
