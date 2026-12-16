import React, { useEffect, useState } from 'react';
import {
  LayoutDashboard,
  Package,
  Warehouse,
  Boxes,
  ShoppingCart,
  TrendingUp,
  FileSpreadsheet,
  Users,
  Database,
  LogOut,
  Menu,
  X,
  AlertCircle,
  CheckCircle2,
} from 'lucide-react';
import { apiRequest, setAuthToken } from './api';
import { AuthUser, NavSection, UserRole } from './types';
import { LoginView } from './components/LoginView';
import { DashboardView } from './components/DashboardView';
import { ProductsView } from './components/ProductsView';
import { WarehousesView } from './components/WarehousesView';
import { InventoryView } from './components/InventoryView';
import { SalesView } from './components/SalesView';
import { PredictionsView } from './components/PredictionsView';
import { ReportsView } from './components/ReportsView';
import { UsersView } from './components/UsersView';
import { DbmsView } from './components/DbmsView';

interface NavItem {
  id: NavSection;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
  roles: UserRole[];
}

const NAV_ITEMS: NavItem[] = [
  { id: 'dashboard', label: 'Dashboard', icon: LayoutDashboard, roles: ['Admin', 'Inventory Manager', 'Cashier'] },
  { id: 'products', label: 'Products', icon: Package, roles: ['Admin', 'Inventory Manager', 'Cashier'] },
  { id: 'warehouses', label: 'Warehouses', icon: Warehouse, roles: ['Admin', 'Inventory Manager'] },
  { id: 'inventory', label: 'Inventory & Transfers', icon: Boxes, roles: ['Admin', 'Inventory Manager'] },
  { id: 'sales', label: 'Sales & POS', icon: ShoppingCart, roles: ['Admin', 'Inventory Manager', 'Cashier'] },
  { id: 'predictions', label: 'ML Demand & Risk', icon: TrendingUp, roles: ['Admin', 'Inventory Manager'] },
  { id: 'reports', label: 'Reports & CSV', icon: FileSpreadsheet, roles: ['Admin', 'Inventory Manager'] },
  { id: 'users', label: 'Users & RBAC', icon: Users, roles: ['Admin'] },
  { id: 'dbms', label: 'DBMS & Setup', icon: Database, roles: ['Admin', 'Inventory Manager'] },
];

export default function App() {
  const [checkingStatus, setCheckingStatus] = useState(true);
  const [needsSetup, setNeedsSetup] = useState(false);
  const [user, setUser] = useState<AuthUser | null>(null);
  const [activeSection, setActiveSection] = useState<NavSection>('dashboard');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [toast, setToast] = useState<{ type: 'success' | 'error'; message: string } | null>(null);

  useEffect(() => {
    apiRequest<{ needsSetup: boolean }>('/api/auth/status')
      .then((res) => setNeedsSetup(res.needsSetup))
      .catch(() => {})
      .finally(() => setCheckingStatus(false));
  }, []);

  const notify = (type: 'success' | 'error', message: string) => {
    setToast({ type, message });
    setTimeout(() => {
      setToast((prev) => (prev?.message === message ? null : prev));
    }, 5500);
  };

  const handleLogout = () => {
    setAuthToken(null);
    setUser(null);
    setActiveSection('dashboard');
    setNeedsSetup(false);
  };

  if (checkingStatus) {
    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center">
        <p className="text-sm text-slate-600">Initializing OptiChain DBMS...</p>
      </div>
    );
  }

  if (!user) {
    return (
      <LoginView
        needsSetup={needsSetup}
        onAuthenticated={(u) => {
          setUser(u);
          setNeedsSetup(false);
          setActiveSection('dashboard');
        }}
      />
    );
  }

  const permittedNav = NAV_ITEMS.filter((item) => item.roles.includes(user.role));
  const currentNav = permittedNav.find((n) => n.id === activeSection) || permittedNav[0];

  const handleSelectNav = (id: NavSection) => {
    const allowed = permittedNav.some((n) => n.id === id);
    if (!allowed) return;
    setActiveSection(id);
    setMobileMenuOpen(false);
  };

  return (
    <div className="min-h-screen bg-slate-50 flex">
      {/* Mobile Backdrop */}
      {mobileMenuOpen && (
        <div
          className="fixed inset-0 z-30 bg-slate-900/40 lg:hidden"
          onClick={() => setMobileMenuOpen(false)}
        />
      )}

      {/* Sidebar Navigation */}
      <aside
        className={`fixed inset-y-0 left-0 z-40 w-64 bg-white border-r border-slate-200 flex flex-col justify-between transition-transform duration-200 lg:static lg:translate-x-0 ${
          mobileMenuOpen ? 'translate-x-0' : '-translate-x-full'
        }`}
      >
        <div>
          <div className="h-16 px-5 border-b border-slate-200 flex items-center justify-between">
            <div className="flex items-center gap-2.5">
              <div className="w-8 h-8 rounded-lg bg-blue-600 flex items-center justify-center shrink-0">
                <Database className="w-4 h-4 text-white" />
              </div>
              <span className="font-display font-bold text-base tracking-tight text-slate-900 whitespace-nowrap">
                OptiChain DBMS
              </span>
            </div>
            <button
              onClick={() => setMobileMenuOpen(false)}
              className="lg:hidden p-1 text-slate-500 hover:text-slate-700"
              aria-label="Close sidebar"
            >
              <X className="w-5 h-5" />
            </button>
          </div>

          <nav className="p-3 space-y-1">
            {permittedNav.map((item) => {
              const Icon = item.icon;
              const isActive = currentNav.id === item.id;
              return (
                <button
                  key={item.id}
                  onClick={() => handleSelectNav(item.id)}
                  className={`w-full flex items-center gap-3 px-3.5 py-2.5 rounded-lg text-sm font-medium transition-colors whitespace-nowrap ${
                    isActive
                      ? 'bg-blue-50 text-blue-700'
                      : 'text-slate-600 hover:bg-slate-50 hover:text-slate-900'
                  }`}
                >
                  <Icon className={`w-4 h-4 shrink-0 ${isActive ? 'text-blue-600' : 'text-slate-400'}`} />
                  <span className="truncate">{item.label}</span>
                </button>
              );
            })}
          </nav>
        </div>

        <div className="p-4 border-t border-slate-200 text-xs text-slate-500 space-y-1">
          <p className="font-medium text-slate-700">BZU Multan – CASPAM</p>
          <p>Rashid Akram · BSE 24 (23-14)</p>
        </div>
      </aside>

      {/* Main Content Area */}
      <div className="flex-1 flex flex-col min-w-0">
        {/* Top Bar Contract: Breadcrumb Left / Action Right */}
        <header className="h-16 bg-white border-b border-slate-200 px-4 sm:px-6 flex items-center justify-between gap-4 shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            <button
              onClick={() => setMobileMenuOpen(true)}
              className="lg:hidden p-2 text-slate-600 hover:text-slate-900 rounded-lg hover:bg-slate-100"
              aria-label="Open menu"
            >
              <Menu className="w-5 h-5" />
            </button>
            <div className="flex items-center gap-2 text-sm truncate">
              <span className="text-slate-500 hidden sm:inline">OptiChain</span>
              <span className="text-slate-300 hidden sm:inline">/</span>
              <span className="font-semibold text-slate-900 truncate">{currentNav.label}</span>
            </div>
          </div>

          <div className="flex items-center gap-4 shrink-0">
            <div className="text-right hidden sm:block">
              <p className="text-sm font-medium text-slate-900 leading-tight">{user.fullName}</p>
              <p className="text-xs text-slate-500">{user.role}</p>
            </div>
            <button
              onClick={handleLogout}
              className="inline-flex items-center gap-2 px-3.5 py-2 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg transition-colors whitespace-nowrap shrink-0"
            >
              <LogOut className="w-3.5 h-3.5" />
              <span>Sign Out</span>
            </button>
          </div>
        </header>

        {/* Feedback Banner */}
        {toast && (
          <div className="px-4 sm:px-6 pt-4">
            <div
              role="status"
              className={`rounded-lg border px-4 py-3 text-sm flex items-center justify-between gap-3 ${
                toast.type === 'error'
                  ? 'bg-red-50 border-red-200 text-red-800'
                  : 'bg-emerald-50 border-emerald-200 text-emerald-800'
              }`}
            >
              <div className="flex items-center gap-2.5">
                {toast.type === 'error' ? (
                  <AlertCircle className="w-4 h-4 shrink-0 text-red-600" />
                ) : (
                  <CheckCircle2 className="w-4 h-4 shrink-0 text-emerald-600" />
                )}
                <span>{toast.message}</span>
              </div>
              <button
                onClick={() => setToast(null)}
                className="p-1 opacity-70 hover:opacity-100"
                aria-label="Dismiss notification"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>
        )}

        {/* Active Module Viewport */}
        <main className="flex-1 p-4 sm:p-6 max-w-7xl w-full mx-auto">
          {currentNav.id === 'dashboard' && (
            <DashboardView role={user.role} onNavigate={handleSelectNav} onNotify={notify} />
          )}
          {currentNav.id === 'products' && <ProductsView role={user.role} onNotify={notify} />}
          {currentNav.id === 'warehouses' && <WarehousesView role={user.role} onNotify={notify} />}
          {currentNav.id === 'inventory' && <InventoryView role={user.role} onNotify={notify} />}
          {currentNav.id === 'sales' && <SalesView onNotify={notify} />}
          {currentNav.id === 'predictions' && <PredictionsView onNotify={notify} />}
          {currentNav.id === 'reports' && <ReportsView onNotify={notify} />}
          {currentNav.id === 'users' && <UsersView currentUserId={user.userId} onNotify={notify} />}
          {currentNav.id === 'dbms' && <DbmsView onNotify={notify} />}
        </main>
      </div>
    </div>
  );
}
