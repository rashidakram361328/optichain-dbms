import React, { useEffect, useState } from 'react';
import {
  Plus,
  ArrowLeftRight,
  Clock,
  Search,
  Pencil,
  X,
} from 'lucide-react';
import { apiRequest } from '../api';
import {
  ExpiryAlert,
  InventoryItem,
  Product,
  TransferSuggestion,
  UserRole,
  Warehouse,
} from '../types';

interface InventoryViewProps {
  role: UserRole;
  onNotify: (type: 'success' | 'error', msg: string) => void;
}

export const InventoryView: React.FC<InventoryViewProps> = ({ role, onNotify }) => {
  const [subTab, setSubTab] = useState<'stock' | 'transfers' | 'expiry'>('stock');
  const [items, setItems] = useState<InventoryItem[]>([]);
  const [warehouses, setWarehouses] = useState<Warehouse[]>([]);
  const [products, setProducts] = useState<Product[]>([]);
  const [suggestions, setSuggestions] = useState<TransferSuggestion[]>([]);
  const [expiryAlerts, setExpiryAlerts] = useState<ExpiryAlert[]>([]);

  const [warehouseFilter, setWarehouseFilter] = useState('');
  const [lowOnly, setLowOnly] = useState(false);
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(true);

  const [addModalOpen, setAddModalOpen] = useState(false);
  const [editItem, setEditItem] = useState<InventoryItem | null>(null);
  const [addForm, setAddForm] = useState({
    Warehouse_ID: '',
    Product_ID: '',
    Quantity_On_Hand: '50',
    Batch_Code: '',
    Expiry_Date: '',
  });
  const [editForm, setEditForm] = useState({
    Quantity_On_Hand: '0',
    Batch_Code: '',
    Expiry_Date: '',
  });

  const loadData = async () => {
    setLoading(true);
    try {
      const params = new URLSearchParams();
      if (warehouseFilter) params.set('warehouseId', warehouseFilter);
      if (lowOnly) params.set('lowOnly', 'true');
      if (search.trim()) params.set('search', search.trim());

      const [stockRows, whRows, prodRows] = await Promise.all([
        apiRequest<InventoryItem[]>(`/api/inventory?${params.toString()}`),
        apiRequest<Warehouse[]>('/api/warehouses'),
        apiRequest<Product[]>('/api/products'),
      ]);
      setItems(stockRows);
      setWarehouses(whRows);
      setProducts(prodRows);

      if (role !== 'Cashier') {
        const [sugRows, expRows] = await Promise.all([
          apiRequest<TransferSuggestion[]>('/api/inventory/transfer-suggestions'),
          apiRequest<ExpiryAlert[]>('/api/inventory/expiry-alerts'),
        ]);
        setSuggestions(sugRows);
        setExpiryAlerts(expRows);
      }
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Failed to load inventory.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadData();
  }, [warehouseFilter, lowOnly]);

  const handleAddStock = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await apiRequest('/api/inventory', {
        method: 'POST',
        body: JSON.stringify({
          Warehouse_ID: Number(addForm.Warehouse_ID),
          Product_ID: Number(addForm.Product_ID),
          Quantity_On_Hand: Number(addForm.Quantity_On_Hand),
          Batch_Code: addForm.Batch_Code || null,
          Expiry_Date: addForm.Expiry_Date || null,
        }),
      });
      onNotify('success', 'Inventory stock record updated in database.');
      setAddModalOpen(false);
      await loadData();
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Failed to add stock.');
    }
  };

  const handleUpdateStock = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editItem) return;
    try {
      await apiRequest(`/api/inventory/${editItem.Stock_ID}`, {
        method: 'PUT',
        body: JSON.stringify({
          Quantity_On_Hand: Number(editForm.Quantity_On_Hand),
          Batch_Code: editForm.Batch_Code || null,
          Expiry_Date: editForm.Expiry_Date || null,
        }),
      });
      onNotify('success', `Updated quantity for ${editItem.Product_Name}.`);
      setEditItem(null);
      await loadData();
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Failed to update stock.');
    }
  };

  const executeTransfer = async (s: TransferSuggestion) => {
    try {
      await apiRequest('/api/inventory/transfer', {
        method: 'POST',
        body: JSON.stringify({
          productId: s.Product_ID,
          fromWarehouseId: s.From_Warehouse_ID,
          toWarehouseId: s.To_Warehouse_ID,
          quantity: s.Suggested_Transfer_Qty,
        }),
      });
      onNotify(
        'success',
        `Transferred ${s.Suggested_Transfer_Qty} units of "${s.Product_Name}" from ${s.From_Warehouse} to ${s.To_Warehouse}.`
      );
      await loadData();
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Transfer failed.');
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h2 className="text-xl font-bold text-slate-900">Inventory &amp; Multi-Warehouse Transfers</h2>
          <p className="text-sm text-slate-600">
            Real-time stock balances, atomic warehouse transfers, and batch expiry monitoring
          </p>
        </div>

        <div className="flex items-center gap-2">
          <div className="inline-flex p-1 bg-slate-100 rounded-lg">
            <button
              onClick={() => setSubTab('stock')}
              className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                subTab === 'stock' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Stock Ledger
            </button>
            <button
              onClick={() => setSubTab('transfers')}
              className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                subTab === 'transfers' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Transfer Suggestions ({suggestions.length})
            </button>
            <button
              onClick={() => setSubTab('expiry')}
              className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                subTab === 'expiry' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Expiry &amp; Slow-Moving
            </button>
          </div>

          {role !== 'Cashier' && (
            <button
              onClick={() => {
                setAddForm({
                  Warehouse_ID: warehouses[0]?.Warehouse_ID ? String(warehouses[0].Warehouse_ID) : '',
                  Product_ID: products[0]?.Product_ID ? String(products[0].Product_ID) : '',
                  Quantity_On_Hand: '50',
                  Batch_Code: '',
                  Expiry_Date: '',
                });
                setAddModalOpen(true);
              }}
              className="inline-flex items-center gap-2 px-4 py-2 bg-blue-600 hover:bg-blue-700 text-white text-sm font-medium rounded-lg transition-colors whitespace-nowrap shrink-0"
            >
              <Plus className="w-4 h-4" />
              <span>Add Stock</span>
            </button>
          )}
        </div>
      </div>

      {subTab === 'stock' && (
        <>
          <div className="bg-white border border-slate-200 rounded-xl p-4 flex flex-col md:flex-row gap-3 items-stretch md:items-center justify-between">
            <form
              onSubmit={(e) => {
                e.preventDefault();
                loadData();
              }}
              className="flex items-center gap-2 flex-1 max-w-md"
            >
              <div className="relative flex-1">
                <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Search product, warehouse, or batch..."
                  className="w-full pl-9 pr-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
                />
              </div>
              <button
                type="submit"
                className="px-4 py-2 text-sm font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg"
              >
                Filter
              </button>
            </form>

            <div className="flex flex-wrap items-center gap-3">
              <select
                value={warehouseFilter}
                onChange={(e) => setWarehouseFilter(e.target.value)}
                className="px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-blue-600"
              >
                <option value="">All Warehouses</option>
                {warehouses.map((w) => (
                  <option key={w.Warehouse_ID} value={w.Warehouse_ID}>
                    {w.Location}
                  </option>
                ))}
              </select>

              <label className="inline-flex items-center gap-2 text-sm text-slate-700 cursor-pointer">
                <input
                  type="checkbox"
                  checked={lowOnly}
                  onChange={(e) => setLowOnly(e.target.checked)}
                  className="rounded border-slate-300 text-blue-600 focus:ring-blue-600"
                />
                <span>Low Stock Only</span>
              </label>
            </div>
          </div>

          <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="bg-slate-50 border-b border-slate-200 text-xs font-medium text-slate-600">
                    <th className="py-3 px-4">Product</th>
                    <th className="py-3 px-4">Warehouse</th>
                    <th className="py-3 px-4">Batch / Expiry</th>
                    <th className="py-3 px-4 text-right">On Hand</th>
                    <th className="py-3 px-4 text-right">Threshold</th>
                    <th className="py-3 px-4">Risk Status</th>
                    <th className="py-3 px-4 text-right">Edit</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-sm">
                  {loading ? (
                    <tr>
                      <td colSpan={7} className="py-10 text-center text-slate-500">
                        Loading inventory records...
                      </td>
                    </tr>
                  ) : items.length === 0 ? (
                    <tr>
                      <td colSpan={7} className="py-10 text-center text-slate-500">
                        No inventory records match the selected filters.
                      </td>
                    </tr>
                  ) : (
                    items.map((item) => {
                      const low = item.Quantity_On_Hand <= item.Reorder_Threshold;
                      return (
                        <tr key={item.Stock_ID} className="hover:bg-slate-50">
                          <td className="py-3 px-4">
                            <div className="font-medium text-slate-900">{item.Product_Name}</div>
                            <div className="text-xs text-slate-500">{item.Category}</div>
                          </td>
                          <td className="py-3 px-4 text-slate-700">{item.Warehouse_Location}</td>
                          <td className="py-3 px-4 font-mono text-xs text-slate-500">
                            {item.Batch_Code || 'Standard'}
                            {item.Expiry_Date ? ` · Exp ${item.Expiry_Date}` : ''}
                          </td>
                          <td
                            className={`py-3 px-4 text-right font-mono tabular-nums font-semibold ${
                              low ? 'text-red-600' : 'text-slate-900'
                            }`}
                          >
                            {item.Quantity_On_Hand}
                          </td>
                          <td className="py-3 px-4 text-right font-mono tabular-nums text-slate-600">
                            {item.Reorder_Threshold}
                          </td>
                          <td className="py-3 px-4 text-xs font-medium">
                            {item.Risk_Tier === 1 || low ? (
                              <span className="text-red-700">Tier 1: High Stockout Risk</span>
                            ) : item.Risk_Tier === 2 ? (
                              <span className="text-amber-700">Tier 2: High Overstock Risk</span>
                            ) : (
                              <span className="text-emerald-700">Tier 0: Normal</span>
                            )}
                          </td>
                          <td className="py-3 px-4 text-right">
                            {role !== 'Cashier' && (
                              <button
                                onClick={() => {
                                  setEditItem(item);
                                  setEditForm({
                                    Quantity_On_Hand: String(item.Quantity_On_Hand),
                                    Batch_Code: item.Batch_Code || '',
                                    Expiry_Date: item.Expiry_Date || '',
                                  });
                                }}
                                className="p-1.5 text-slate-600 hover:text-blue-600 hover:bg-blue-50 rounded-md transition-colors"
                                title="Adjust Stock"
                              >
                                <Pencil className="w-4 h-4" />
                              </button>
                            )}
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </>
      )}

      {subTab === 'transfers' && (
        <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-4">
          <div className="flex items-start gap-3">
            <ArrowLeftRight className="w-5 h-5 text-blue-600 mt-0.5 shrink-0" />
            <div>
              <h3 className="text-base font-semibold text-slate-900">
                Multi-Warehouse Transfer Suggestions
              </h3>
              <p className="text-xs text-slate-600">
                Self-join SQL query matching warehouses below Reorder_Threshold with peer warehouses holding surplus (&ge; 2.5× threshold). Executing a transfer runs an ACID transaction.
              </p>
            </div>
          </div>

          {suggestions.length === 0 ? (
            <p className="text-sm text-slate-500 py-6">
              All warehouse deficits are currently resolved or no surplus donor warehouses exist.
            </p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-sm">
                <thead>
                  <tr className="border-b border-slate-200 text-xs font-medium text-slate-500">
                    <th className="py-2.5 pr-4">Product</th>
                    <th className="py-2.5 px-4">Donor Warehouse (Surplus)</th>
                    <th className="py-2.5 px-4">Destination (Low Stock)</th>
                    <th className="py-2.5 px-4 text-right">Suggested Qty</th>
                    <th className="py-2.5 pl-4 text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {suggestions.map((s) => (
                    <tr key={`${s.Product_ID}-${s.From_Warehouse_ID}-${s.To_Warehouse_ID}`}>
                      <td className="py-3 pr-4">
                        <div className="font-medium text-slate-900">{s.Product_Name}</div>
                        <div className="text-xs text-slate-500">Threshold: {s.Reorder_Threshold}</div>
                      </td>
                      <td className="py-3 px-4">
                        <div className="text-slate-800">{s.From_Warehouse}</div>
                        <div className="text-xs font-mono tabular-nums text-emerald-700">
                          {s.From_Current_Qty} units available
                        </div>
                      </td>
                      <td className="py-3 px-4">
                        <div className="text-slate-800">{s.To_Warehouse}</div>
                        <div className="text-xs font-mono tabular-nums text-red-600">
                          {s.To_Current_Qty} units on hand
                        </div>
                      </td>
                      <td className="py-3 px-4 text-right font-mono tabular-nums font-semibold text-blue-700">
                        {s.Suggested_Transfer_Qty}
                      </td>
                      <td className="py-3 pl-4 text-right">
                        <button
                          onClick={() => executeTransfer(s)}
                          className="px-3 py-1.5 text-xs font-medium text-white bg-blue-600 hover:bg-blue-700 rounded-lg transition-colors whitespace-nowrap"
                        >
                          Execute Transfer
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {subTab === 'expiry' && (
        <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-4">
          <div className="flex items-start gap-3">
            <Clock className="w-5 h-5 text-blue-600 mt-0.5 shrink-0" />
            <div>
              <h3 className="text-base font-semibold text-slate-900">
                Expiry &amp; Slow-Moving Stock Monitor
              </h3>
              <p className="text-xs text-slate-600">
                Uses optional extended columns <span className="font-mono">Batch_Code</span> and <span className="font-mono">Expiry_Date</span> on <span className="font-mono">Inventory_Stock</span> to flag perishable batches expiring soon or excess slow-moving inventory (&gt; 4× weekly demand).
              </p>
            </div>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-sm">
              <thead>
                <tr className="border-b border-slate-200 text-xs font-medium text-slate-500">
                  <th className="py-2.5 pr-4">Product</th>
                  <th className="py-2.5 px-4">Warehouse</th>
                  <th className="py-2.5 px-4">Batch Code</th>
                  <th className="py-2.5 px-4">Expiry Date</th>
                  <th className="py-2.5 px-4 text-right">On Hand</th>
                  <th className="py-2.5 pl-4">Assessment</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {expiryAlerts.map((e) => {
                  const expiringSoon = e.Days_To_Expiry !== null && e.Days_To_Expiry <= 45;
                  const slowMoving = e.Quantity_On_Hand > Math.max(e.Weekly_Demand * 4, 100);
                  return (
                    <tr key={e.Stock_ID}>
                      <td className="py-3 pr-4 font-medium text-slate-900">{e.Product_Name}</td>
                      <td className="py-3 px-4 text-slate-700">{e.Warehouse_Location}</td>
                      <td className="py-3 px-4 font-mono text-xs text-slate-600">{e.Batch_Code || '—'}</td>
                      <td className="py-3 px-4 font-mono tabular-nums text-xs text-slate-700">
                        {e.Expiry_Date ? `${e.Expiry_Date} (${e.Days_To_Expiry}d)` : 'Non-perishable'}
                      </td>
                      <td className="py-3 px-4 text-right font-mono tabular-nums font-semibold text-slate-900">
                        {e.Quantity_On_Hand}
                      </td>
                      <td className="py-3 pl-4 text-xs font-medium">
                        {expiringSoon ? (
                          <span className="text-red-700">Expiring within {e.Days_To_Expiry} days — Prioritize dispatch</span>
                        ) : slowMoving ? (
                          <span className="text-amber-700">Slow-moving stock ({e.Weekly_Demand}/wk avg)</span>
                        ) : (
                          <span className="text-slate-600">Standard shelf life</span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Add Stock Modal */}
      {addModalOpen && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
          <div className="bg-white rounded-xl border border-slate-200 max-w-md w-full p-6">
            <div className="flex items-center justify-between mb-4">
              <h3 className="text-lg font-semibold text-slate-900">Add / Replenish Stock</h3>
              <button onClick={() => setAddModalOpen(false)} className="p-1 text-slate-400 hover:text-slate-600">
                <X className="w-5 h-5" />
              </button>
            </div>
            <form onSubmit={handleAddStock} className="space-y-4">
              <div>
                <label className="block text-sm font-medium text-slate-700 mb-1">Warehouse</label>
                <select
                  required
                  value={addForm.Warehouse_ID}
                  onChange={(e) => setAddForm({ ...addForm, Warehouse_ID: e.target.value })}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
                >
                  {warehouses.map((w) => (
                    <option key={w.Warehouse_ID} value={w.Warehouse_ID}>
                      {w.Location}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-sm font-medium text-slate-700 mb-1">Product</label>
                <select
                  required
                  value={addForm.Product_ID}
                  onChange={(e) => setAddForm({ ...addForm, Product_ID: e.target.value })}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
                >
                  {products.map((p) => (
                    <option key={p.Product_ID} value={p.Product_ID}>
                      {p.Product_Name}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-sm font-medium text-slate-700 mb-1">Quantity to Add</label>
                <input
                  type="number"
                  min="0"
                  required
                  value={addForm.Quantity_On_Hand}
                  onChange={(e) => setAddForm({ ...addForm, Quantity_On_Hand: e.target.value })}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg font-mono"
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Batch Code (Optional)</label>
                  <input
                    type="text"
                    value={addForm.Batch_Code}
                    onChange={(e) => setAddForm({ ...addForm, Batch_Code: e.target.value })}
                    placeholder="e.g. BATCH-2612"
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg font-mono"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Expiry Date (Optional)</label>
                  <input
                    type="date"
                    value={addForm.Expiry_Date}
                    onChange={(e) => setAddForm({ ...addForm, Expiry_Date: e.target.value })}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg font-mono"
                  />
                </div>
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setAddModalOpen(false)}
                  className="px-4 py-2 text-sm font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="px-4 py-2 text-sm font-medium text-white bg-blue-600 hover:bg-blue-700 rounded-lg"
                >
                  Save Stock
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Edit Quantity Modal */}
      {editItem && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
          <div className="bg-white rounded-xl border border-slate-200 max-w-md w-full p-6">
            <div className="flex items-center justify-between mb-4">
              <div>
                <h3 className="text-lg font-semibold text-slate-900">Update Stock Quantity</h3>
                <p className="text-xs text-slate-500">
                  {editItem.Product_Name} · {editItem.Warehouse_Location}
                </p>
              </div>
              <button onClick={() => setEditItem(null)} className="p-1 text-slate-400 hover:text-slate-600">
                <X className="w-5 h-5" />
              </button>
            </div>
            <form onSubmit={handleUpdateStock} className="space-y-4">
              <div>
                <label className="block text-sm font-medium text-slate-700 mb-1">New Quantity On Hand</label>
                <input
                  type="number"
                  min="0"
                  required
                  value={editForm.Quantity_On_Hand}
                  onChange={(e) => setEditForm({ ...editForm, Quantity_On_Hand: e.target.value })}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg font-mono"
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Batch Code</label>
                  <input
                    type="text"
                    value={editForm.Batch_Code}
                    onChange={(e) => setEditForm({ ...editForm, Batch_Code: e.target.value })}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg font-mono"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Expiry Date</label>
                  <input
                    type="date"
                    value={editForm.Expiry_Date}
                    onChange={(e) => setEditForm({ ...editForm, Expiry_Date: e.target.value })}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg font-mono"
                  />
                </div>
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setEditItem(null)}
                  className="px-4 py-2 text-sm font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="px-4 py-2 text-sm font-medium text-white bg-blue-600 hover:bg-blue-700 rounded-lg"
                >
                  Update Quantity
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
