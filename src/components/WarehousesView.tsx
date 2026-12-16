import React, { useEffect, useState } from 'react';
import { Plus, Pencil, Warehouse as WarehouseIcon, X } from 'lucide-react';
import { apiRequest } from '../api';
import { UserRole, Warehouse } from '../types';

interface WarehousesViewProps {
  role: UserRole;
  onNotify: (type: 'success' | 'error', msg: string) => void;
}

interface WarehouseStockResponse {
  warehouse: Warehouse;
  items: Array<{
    Stock_ID: number;
    Product_Name: string;
    Category: string;
    Quantity_On_Hand: number;
    Reorder_Threshold: number;
    Batch_Code: string | null;
    Expiry_Date: string | null;
  }>;
}

export const WarehousesView: React.FC<WarehousesViewProps> = ({ role, onNotify }) => {
  const [warehouses, setWarehouses] = useState<Warehouse[]>([]);
  const [loading, setLoading] = useState(true);
  const [selectedDetail, setSelectedDetail] = useState<WarehouseStockResponse | null>(null);

  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<Warehouse | null>(null);
  const [location, setLocation] = useState('');
  const [capacity, setCapacity] = useState('');

  const loadWarehouses = async () => {
    setLoading(true);
    try {
      const rows = await apiRequest<Warehouse[]>('/api/warehouses');
      setWarehouses(rows);
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Failed to load warehouses.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadWarehouses();
  }, []);

  const openCreate = () => {
    setEditing(null);
    setLocation('');
    setCapacity('5000');
    setModalOpen(true);
  };

  const openEdit = (w: Warehouse) => {
    setEditing(w);
    setLocation(w.Location);
    setCapacity(String(w.Max_Capacity_M3));
    setModalOpen(true);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      if (editing) {
        await apiRequest(`/api/warehouses/${editing.Warehouse_ID}`, {
          method: 'PUT',
          body: JSON.stringify({ Location: location, Max_Capacity_M3: Number(capacity) }),
        });
        onNotify('success', `Warehouse "${location}" updated.`);
      } else {
        await apiRequest('/api/warehouses', {
          method: 'POST',
          body: JSON.stringify({ Location: location, Max_Capacity_M3: Number(capacity) }),
        });
        onNotify('success', `Warehouse "${location}" added.`);
      }
      setModalOpen(false);
      await loadWarehouses();
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Failed to save warehouse.');
    }
  };

  const inspectWarehouse = async (w: Warehouse) => {
    try {
      const res = await apiRequest<WarehouseStockResponse>(`/api/warehouses/${w.Warehouse_ID}/stock`);
      setSelectedDetail(res);
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Failed to fetch warehouse inventory.');
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h2 className="text-xl font-bold text-slate-900">Warehouse Network</h2>
          <p className="text-sm text-slate-600">
            Manage regional warehouse locations, volumetric capacity ($m^3$), and stocked SKUs
          </p>
        </div>
        {role === 'Admin' && (
          <button
            onClick={openCreate}
            className="inline-flex items-center gap-2 px-4 py-2 bg-blue-600 hover:bg-blue-700 text-white text-sm font-medium rounded-lg transition-colors whitespace-nowrap shrink-0 self-start sm:self-auto"
          >
            <Plus className="w-4 h-4" />
            <span>Add Warehouse</span>
          </button>
        )}
      </div>

      {loading ? (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {Array.from({ length: 4 }).map((_, i) => (
            <div key={i} className="h-44 bg-white border border-slate-200 rounded-xl animate-pulse" />
          ))}
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
          {warehouses.map((w) => {
            const units = w.Total_Units ?? 0;
            const utilization = Math.min(100, Math.round((units / Math.max(1, w.Max_Capacity_M3 * 0.25)) * 100));
            return (
              <div key={w.Warehouse_ID} className="bg-white border border-slate-200 rounded-xl p-6 flex flex-col justify-between">
                <div>
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex items-center gap-3">
                      <div className="w-10 h-10 rounded-lg bg-blue-50 text-blue-600 flex items-center justify-center shrink-0">
                        <WarehouseIcon className="w-5 h-5" />
                      </div>
                      <div>
                        <h3 className="text-base font-semibold text-slate-900">{w.Location}</h3>
                        <p className="text-xs text-slate-500 font-mono tabular-nums">
                          Warehouse #{w.Warehouse_ID} · Capacity {Number(w.Max_Capacity_M3).toLocaleString()} m³
                        </p>
                      </div>
                    </div>
                    {(role === 'Admin' || role === 'Inventory Manager') && (
                      <button
                        onClick={() => openEdit(w)}
                        className="p-1.5 text-slate-500 hover:text-blue-600 hover:bg-blue-50 rounded-md transition-colors"
                        title="Edit Warehouse"
                      >
                        <Pencil className="w-4 h-4" />
                      </button>
                    )}
                  </div>

                  <div className="grid grid-cols-3 gap-4 mt-5 pt-4 border-t border-slate-100">
                    <div>
                      <p className="text-xs text-slate-500">SKUs Stored</p>
                      <p className="text-lg font-bold font-mono tabular-nums text-slate-900">
                        {w.Product_Count ?? 0}
                      </p>
                    </div>
                    <div>
                      <p className="text-xs text-slate-500">Total Units</p>
                      <p className="text-lg font-bold font-mono tabular-nums text-slate-900">
                        {units.toLocaleString()}
                      </p>
                    </div>
                    <div>
                      <p className="text-xs text-slate-500">Cost Value</p>
                      <p className="text-lg font-bold font-mono tabular-nums text-slate-900">
                        ${Number(w.Inventory_Value ?? 0).toLocaleString()}
                      </p>
                    </div>
                  </div>

                  <div className="mt-4">
                    <div className="flex justify-between text-xs text-slate-600 mb-1">
                      <span>Estimated Volume Utilization</span>
                      <span className="font-mono tabular-nums">{utilization}%</span>
                    </div>
                    <div className="w-full h-2 bg-slate-100 rounded-full overflow-hidden">
                      <div
                        className={`h-full rounded-full ${utilization > 85 ? 'bg-amber-600' : 'bg-blue-600'}`}
                        style={{ width: `${utilization}%` }}
                      />
                    </div>
                  </div>
                </div>

                <div className="mt-5 pt-4 border-t border-slate-100 flex justify-end">
                  <button
                    onClick={() => inspectWarehouse(w)}
                    className="px-4 py-2 text-xs font-medium text-blue-700 bg-blue-50 hover:bg-blue-100 rounded-lg transition-colors"
                  >
                    Monitor Stored Products
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Selected Warehouse Products Table */}
      {selectedDetail && (
        <div className="bg-white border border-slate-200 rounded-xl p-6">
          <div className="flex items-center justify-between mb-4">
            <div>
              <h3 className="text-base font-semibold text-slate-900">
                Stock Inside {selectedDetail.warehouse.Location}
              </h3>
              <p className="text-xs text-slate-500">
                Showing {selectedDetail.items.length} products linked via Foreign Key Warehouse_ID
              </p>
            </div>
            <button
              onClick={() => setSelectedDetail(null)}
              className="p-1.5 text-slate-400 hover:text-slate-600"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-sm">
              <thead>
                <tr className="border-b border-slate-200 text-xs text-slate-500">
                  <th className="py-2 pr-4">Product</th>
                  <th className="py-2 px-4">Category</th>
                  <th className="py-2 px-4">Batch / Expiry</th>
                  <th className="py-2 px-4 text-right">On Hand</th>
                  <th className="py-2 pl-4 text-right">Threshold</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {selectedDetail.items.map((item) => (
                  <tr key={item.Stock_ID}>
                    <td className="py-2.5 pr-4 font-medium text-slate-900">{item.Product_Name}</td>
                    <td className="py-2.5 px-4 text-slate-600">{item.Category}</td>
                    <td className="py-2.5 px-4 font-mono text-xs text-slate-500">
                      {item.Batch_Code || '—'}
                      {item.Expiry_Date ? ` · ${item.Expiry_Date}` : ''}
                    </td>
                    <td
                      className={`py-2.5 px-4 text-right font-mono tabular-nums font-semibold ${
                        item.Quantity_On_Hand <= item.Reorder_Threshold ? 'text-red-600' : 'text-slate-900'
                      }`}
                    >
                      {item.Quantity_On_Hand}
                    </td>
                    <td className="py-2.5 pl-4 text-right font-mono tabular-nums text-slate-600">
                      {item.Reorder_Threshold}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Add/Edit Modal */}
      {modalOpen && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
          <div className="bg-white rounded-xl border border-slate-200 max-w-md w-full p-6">
            <div className="flex items-center justify-between mb-4">
              <h3 className="text-lg font-semibold text-slate-900">
                {editing ? 'Update Warehouse' : 'Add Warehouse'}
              </h3>
              <button onClick={() => setModalOpen(false)} className="p-1 text-slate-400 hover:text-slate-600">
                <X className="w-5 h-5" />
              </button>
            </div>
            <form onSubmit={handleSave} className="space-y-4">
              <div>
                <label className="block text-sm font-medium text-slate-700 mb-1">Location Name</label>
                <input
                  type="text"
                  required
                  value={location}
                  onChange={(e) => setLocation(e.target.value)}
                  placeholder="e.g., Faisalabad Logistics Park"
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
                />
              </div>
              <div>
                <label className="block text-sm font-medium text-slate-700 mb-1">Max Capacity (m³)</label>
                <input
                  type="number"
                  min="1"
                  step="1"
                  required
                  value={capacity}
                  onChange={(e) => setCapacity(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg font-mono focus:outline-none focus:ring-2 focus:ring-blue-600"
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
                  {editing ? 'Save Changes' : 'Create Warehouse'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
