import React, { useEffect, useState } from 'react';
import { UserPlus, Pencil, Trash2, X } from 'lucide-react';
import { apiRequest } from '../api';
import { UserRecord, UserRole } from '../types';

interface UsersViewProps {
  currentUserId: number;
  onNotify: (type: 'success' | 'error', msg: string) => void;
}

export const UsersView: React.FC<UsersViewProps> = ({ currentUserId, onNotify }) => {
  const [users, setUsers] = useState<UserRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<UserRecord | null>(null);

  const [form, setForm] = useState({
    Full_Name: '',
    Email: '',
    Password: '',
    Role: 'Inventory Manager' as UserRole,
  });

  const loadUsers = async () => {
    setLoading(true);
    try {
      const rows = await apiRequest<UserRecord[]>('/api/users');
      setUsers(rows);
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Failed to load user accounts.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadUsers();
  }, []);

  const openCreate = () => {
    setEditing(null);
    setForm({ Full_Name: '', Email: '', Password: '', Role: 'Inventory Manager' });
    setModalOpen(true);
  };

  const openEdit = (u: UserRecord) => {
    setEditing(u);
    setForm({ Full_Name: u.Full_Name, Email: u.Email, Password: '', Role: u.Role });
    setModalOpen(true);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      if (editing) {
        await apiRequest(`/api/users/${editing.User_ID}`, {
          method: 'PUT',
          body: JSON.stringify({
            Full_Name: form.Full_Name,
            Role: form.Role,
            Password: form.Password || undefined,
          }),
        });
        onNotify('success', `Updated account for ${form.Full_Name}.`);
      } else {
        await apiRequest('/api/users', {
          method: 'POST',
          body: JSON.stringify(form),
        });
        onNotify('success', `Created ${form.Role} account for ${form.Full_Name}.`);
      }
      setModalOpen(false);
      await loadUsers();
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Failed to save user.');
    }
  };

  const handleDelete = async (u: UserRecord) => {
    try {
      await apiRequest(`/api/users/${u.User_ID}`, { method: 'DELETE' });
      onNotify('success', `Removed user ${u.Email}.`);
      await loadUsers();
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Failed to delete user.');
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h2 className="text-xl font-bold text-slate-900">User Accounts &amp; Role Permissions</h2>
          <p className="text-sm text-slate-600">
            Admin-only RBAC directory · Passwords are hashed server-side using salted scrypt
          </p>
        </div>
        <button
          onClick={openCreate}
          className="inline-flex items-center gap-2 px-4 py-2 bg-blue-600 hover:bg-blue-700 text-white text-sm font-medium rounded-lg transition-colors whitespace-nowrap shrink-0 self-start sm:self-auto"
        >
          <UserPlus className="w-4 h-4" />
          <span>Add User</span>
        </button>
      </div>

      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="bg-slate-50 border-b border-slate-200 text-xs font-medium text-slate-600">
                <th className="py-3 px-4">ID</th>
                <th className="py-3 px-4">Full Name</th>
                <th className="py-3 px-4">Email</th>
                <th className="py-3 px-4">Role</th>
                <th className="py-3 px-4">Created At</th>
                <th className="py-3 px-4 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-sm">
              {loading ? (
                <tr>
                  <td colSpan={6} className="py-10 text-center text-slate-500">
                    Loading user directory...
                  </td>
                </tr>
              ) : (
                users.map((u) => (
                  <tr key={u.User_ID} className="hover:bg-slate-50">
                    <td className="py-3 px-4 font-mono tabular-nums text-xs text-slate-500">
                      #{u.User_ID}
                    </td>
                    <td className="py-3 px-4 font-medium text-slate-900">{u.Full_Name}</td>
                    <td className="py-3 px-4 font-mono text-xs text-slate-600">{u.Email}</td>
                    <td className="py-3 px-4 font-medium text-blue-700">{u.Role}</td>
                    <td className="py-3 px-4 font-mono tabular-nums text-xs text-slate-500">
                      {u.Created_At}
                    </td>
                    <td className="py-3 px-4 text-right">
                      <div className="inline-flex items-center gap-1.5">
                        <button
                          onClick={() => openEdit(u)}
                          className="p-1.5 text-slate-600 hover:text-blue-600 hover:bg-blue-50 rounded-md"
                          title="Edit Role or Password"
                        >
                          <Pencil className="w-4 h-4" />
                        </button>
                        {u.User_ID !== currentUserId && (
                          <button
                            onClick={() => handleDelete(u)}
                            className="p-1.5 text-slate-600 hover:text-red-600 hover:bg-red-50 rounded-md"
                            title="Delete User"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {modalOpen && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
          <div className="bg-white rounded-xl border border-slate-200 max-w-md w-full p-6">
            <div className="flex items-center justify-between mb-4">
              <h3 className="text-lg font-semibold text-slate-900">
                {editing ? 'Edit User Account' : 'Create User Account'}
              </h3>
              <button onClick={() => setModalOpen(false)} className="p-1 text-slate-400 hover:text-slate-600">
                <X className="w-5 h-5" />
              </button>
            </div>
            <form onSubmit={handleSave} className="space-y-4">
              <div>
                <label className="block text-sm font-medium text-slate-700 mb-1">Full Name</label>
                <input
                  type="text"
                  required
                  value={form.Full_Name}
                  onChange={(e) => setForm({ ...form, Full_Name: e.target.value })}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                />
              </div>
              {!editing && (
                <div>
                  <label className="block text-sm font-medium text-slate-700 mb-1">Email</label>
                  <input
                    type="email"
                    required
                    value={form.Email}
                    onChange={(e) => setForm({ ...form, Email: e.target.value })}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                  />
                </div>
              )}
              <div>
                <label className="block text-sm font-medium text-slate-700 mb-1">Role</label>
                <select
                  value={form.Role}
                  onChange={(e) => setForm({ ...form, Role: e.target.value as UserRole })}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
                >
                  <option value="Admin">Admin</option>
                  <option value="Inventory Manager">Inventory Manager</option>
                  <option value="Cashier">Cashier</option>
                </select>
              </div>
              <div>
                <label className="block text-sm font-medium text-slate-700 mb-1">
                  {editing ? 'Reset Password (optional)' : 'Password (min 8 characters)'}
                </label>
                <input
                  type="password"
                  required={!editing}
                  minLength={editing ? 0 : 8}
                  value={form.Password}
                  onChange={(e) => setForm({ ...form, Password: e.target.value })}
                  placeholder={editing ? 'Leave blank to keep existing password' : 'Minimum 8 characters'}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                />
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setModalOpen(false)}
                  className="px-4 py-2 text-sm font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="px-4 py-2 text-sm font-medium text-white bg-blue-600 hover:bg-blue-700 rounded-lg"
                >
                  {editing ? 'Update User' : 'Create User'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
