import React, { useState } from 'react';
import { Lock, Mail, User, ShieldCheck, Database, ArrowRight } from 'lucide-react';
import { apiRequest, setAuthToken } from '../api';
import { AuthUser } from '../types';

interface LoginViewProps {
  needsSetup: boolean;
  onAuthenticated: (user: AuthUser) => void;
}

export const LoginView: React.FC<LoginViewProps> = ({ needsSetup, onAuthenticated }) => {
  const [setupMode, setSetupMode] = useState(needsSetup);
  const [fullName, setFullName] = useState('Rashid Akram');
  const [email, setEmail] = useState(needsSetup ? 'admin@optichain.edu.pk' : '');
  const [password, setPassword] = useState('');
  const [createDemoRoles, setCreateDemoRoles] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setLoading(true);
    try {
      if (setupMode) {
        const res = await apiRequest<{ token: string; user: AuthUser }>('/api/auth/setup', {
          method: 'POST',
          body: JSON.stringify({ fullName, email, password, createDemoRoles }),
        });
        setAuthToken(res.token);
        onAuthenticated(res.user);
      } else {
        const res = await apiRequest<{ token: string; user: AuthUser }>('/api/auth/login', {
          method: 'POST',
          body: JSON.stringify({ email, password }),
        });
        setAuthToken(res.token);
        onAuthenticated(res.user);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Authentication failed.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-slate-50 flex flex-col justify-center py-10 px-4 sm:px-6 lg:px-8">
      <div className="max-w-5xl w-full mx-auto grid grid-cols-1 lg:grid-cols-12 gap-8 items-stretch">
        {/* Left Institutional Context Panel */}
        <div className="lg:col-span-6 bg-blue-950 text-white rounded-xl p-8 sm:p-10 flex flex-col justify-between border border-blue-900">
          <div>
            <div className="flex items-center gap-3 mb-8">
              <div className="w-10 h-10 rounded-lg bg-blue-600 flex items-center justify-center shrink-0">
                <Database className="w-5 h-5 text-white" />
              </div>
              <div>
                <h1 className="text-xl font-bold tracking-tight text-white">OptiChain DBMS</h1>
                <p className="text-xs text-blue-200">Supply Chain &amp; Inventory Optimization</p>
              </div>
            </div>

            <h2 className="text-2xl sm:text-3xl font-semibold tracking-tight leading-tight text-white mb-4" style={{ textWrap: 'balance' }}>
              Predictive Supply Chain &amp; Inventory Optimization System
            </h2>
            <p className="text-sm text-blue-100 leading-relaxed mb-8">
              A relational database management and supervised machine learning platform combining normalized inventory tracking, multi-warehouse operations, and Random Forest weekly demand forecasting.
            </p>

            <div className="space-y-4 border-t border-blue-800/80 pt-6">
              <div className="flex items-start gap-3">
                <ShieldCheck className="w-5 h-5 text-blue-400 shrink-0 mt-0.5" />
                <div>
                  <p className="text-sm font-medium text-white">Role-Based Access Control</p>
                  <p className="text-xs text-blue-200">
                    Scoped permissions for Admin, Inventory Manager, and Cashier workflows.
                  </p>
                </div>
              </div>
              <div className="flex items-start gap-3">
                <Database className="w-5 h-5 text-blue-400 shrink-0 mt-0.5" />
                <div>
                  <p className="text-sm font-medium text-white">Relational Integrity &amp; ML Forecasting</p>
                  <p className="text-xs text-blue-200">
                    Foreign keys, CHECK constraints, ACID sales transactions, and Python Random Forest RMSE evaluation.
                  </p>
                </div>
              </div>
            </div>
          </div>

          <div className="mt-10 pt-6 border-t border-blue-800/80 text-xs text-blue-200 space-y-1">
            <p className="font-medium text-white">Bahauddin Zakariya University, Multan – CASPAM</p>
            <p>Course: Database Management Systems (DBMS)</p>
            <p className="tabular-nums">Student: Rashid Akram · Program: BSE 24 · Roll No: 23-14</p>
          </div>
        </div>

        {/* Right Form Panel */}
        <div className="lg:col-span-6 bg-white rounded-xl border border-slate-200 p-8 sm:p-10 flex flex-col justify-center">
          <div className="mb-6">
            <p className="text-xs font-medium text-blue-600 mb-1">
              {setupMode ? 'First-Run Workspace Initialization' : 'Authorized Personnel Sign In'}
            </p>
            <h3 className="text-2xl font-bold text-slate-900">
              {setupMode ? 'Create Initial Admin Account' : 'Sign in to your account'}
            </h3>
            <p className="text-sm text-slate-600 mt-1">
              {setupMode
                ? 'Choose a password to provision your Admin account in the database before accessing the workspace.'
                : 'Enter your registered email and password to access your role-permitted modules.'}
            </p>
          </div>

          {error && (
            <div className="mb-5 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700" role="alert">
              {error}
            </div>
          )}

          <form onSubmit={handleSubmit} className="space-y-4">
            {setupMode && (
              <div>
                <label className="block text-sm font-medium text-slate-700 mb-1.5" htmlFor="setup-fullname">
                  Full Name
                </label>
                <div className="relative">
                  <User className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                  <input
                    id="setup-fullname"
                    type="text"
                    required
                    value={fullName}
                    onChange={(e) => setFullName(e.target.value)}
                    placeholder="Rashid Akram"
                    className="w-full pl-10 pr-4 py-2.5 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600 focus:border-blue-600"
                  />
                </div>
              </div>
            )}

            <div>
              <label className="block text-sm font-medium text-slate-700 mb-1.5" htmlFor="login-email">
                Email Address
              </label>
              <div className="relative">
                <Mail className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                <input
                  id="login-email"
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="name@optichain.edu.pk"
                  className="w-full pl-10 pr-4 py-2.5 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600 focus:border-blue-600"
                />
              </div>
            </div>

            <div>
              <label className="block text-sm font-medium text-slate-700 mb-1.5" htmlFor="login-password">
                Password
              </label>
              <div className="relative">
                <Lock className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                <input
                  id="login-password"
                  type="password"
                  required
                  minLength={setupMode ? 8 : 1}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder={setupMode ? 'Minimum 8 characters' : 'Enter your password'}
                  className="w-full pl-10 pr-4 py-2.5 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600 focus:border-blue-600"
                />
              </div>
            </div>

            {setupMode && (
              <label className="flex items-start gap-2.5 pt-1 cursor-pointer">
                <input
                  type="checkbox"
                  checked={createDemoRoles}
                  onChange={(e) => setCreateDemoRoles(e.target.checked)}
                  className="mt-1 rounded border-slate-300 text-blue-600 focus:ring-blue-600"
                />
                <span className="text-xs text-slate-600 leading-relaxed">
                  Also create demonstration <strong className="text-slate-800">Inventory Manager</strong> (<span className="font-mono">manager@optichain.edu.pk</span>) and <strong className="text-slate-800">Cashier</strong> (<span className="font-mono">cashier@optichain.edu.pk</span>) accounts using this password so all three RBAC roles can be tested immediately.
                </span>
              </label>
            )}

            <button
              type="submit"
              disabled={loading}
              className="w-full mt-2 inline-flex items-center justify-center gap-2 py-2.5 px-4 bg-blue-600 hover:bg-blue-700 disabled:bg-blue-400 text-white text-sm font-medium rounded-lg transition-colors whitespace-nowrap"
            >
              <span>{loading ? 'Processing...' : setupMode ? 'Initialize Workspace & Sign In' : 'Sign In'}</span>
              <ArrowRight className="w-4 h-4" />
            </button>
          </form>

          {!setupMode && (
            <div className="mt-6 pt-5 border-t border-slate-200">
              <p className="text-xs font-medium text-slate-700 mb-2">Role Email Quick-Fill</p>
              <div className="grid grid-cols-3 gap-2">
                {[
                  { label: 'Admin', mail: 'admin@optichain.edu.pk' },
                  { label: 'Manager', mail: 'manager@optichain.edu.pk' },
                  { label: 'Cashier', mail: 'cashier@optichain.edu.pk' },
                ].map((item) => (
                  <button
                    key={item.label}
                    type="button"
                    onClick={() => setEmail(item.mail)}
                    className="px-3 py-2 text-xs font-medium text-slate-700 bg-slate-50 hover:bg-blue-50 hover:text-blue-700 border border-slate-200 rounded-lg transition-colors whitespace-nowrap"
                  >
                    {item.label}
                  </button>
                ))}
              </div>
            </div>
          )}

          {needsSetup && (
            <div className="mt-4 text-center">
              <button
                type="button"
                onClick={() => setSetupMode(!setupMode)}
                className="text-xs text-blue-600 hover:underline"
              >
                {setupMode ? 'Already initialized? Switch to Sign In' : 'Need initial setup? Create Admin account'}
              </button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
