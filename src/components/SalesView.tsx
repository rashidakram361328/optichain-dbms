import React, { useEffect, useState } from 'react';
import { ShoppingCart, Search } from 'lucide-react';
import { apiRequest } from '../api';
import { InventoryItem, SaleRecord, Warehouse } from '../types';

interface SalesViewProps {
  onNotify: (type: 'success' | 'error', msg: string) => void;
}

export const SalesView: React.FC<SalesViewProps> = ({ onNotify }) => {
  const [sales, setSales] = useState<SaleRecord[]>([]);
  const [warehouses, setWarehouses] = useState<Warehouse[]>([]);
  const [inventory, setInventory] = useState<InventoryItem[]>([]);
  const [loading, setLoading] = useState(true);

  const [selectedWh, setSelectedWh] = useState('');
  const [selectedProd, setSelectedProd] = useState('');
  const [qty, setQty] = useState('1');
  const [promoActive, setPromoActive] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  const [filterWh, setFilterWh] = useState('');
  const [promoOnly, setPromoOnly] = useState(false);
  const [search, setSearch] = useState('');

  const loadSalesAndStock = async () => {
    setLoading(true);
    try {
      const params = new URLSearchParams();
      if (filterWh) params.set('warehouseId', filterWh);
      if (promoOnly) params.set('promoOnly', 'true');
      if (search.trim()) params.set('search', search.trim());

      const [salesRows, whRows, invRows] = await Promise.all([
        apiRequest<SaleRecord[]>(`/api/sales?${params.toString()}`),
        apiRequest<Warehouse[]>('/api/warehouses'),
        apiRequest<InventoryItem[]>('/api/inventory'),
      ]);
      setSales(salesRows);
      setWarehouses(whRows);
      setInventory(invRows);

      if (!selectedWh && whRows.length > 0) {
        const firstWh = String(whRows[0].Warehouse_ID);
        setSelectedWh(firstWh);
        const firstProd = invRows.find((i) => String(i.Warehouse_ID) === firstWh);
        if (firstProd) setSelectedProd(String(firstProd.Product_ID));
      }
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Failed to load sales data.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadSalesAndStock();
  }, [filterWh, promoOnly]);

  const warehouseProducts = inventory.filter(
    (i) => String(i.Warehouse_ID) === selectedWh
  );
  const activeStockItem = warehouseProducts.find(
    (i) => String(i.Product_ID) === selectedProd
  );
  const numericQty = Math.max(0, Math.trunc(Number(qty) || 0));
  const unitPrice = activeStockItem
    ? activeStockItem.Base_Price * (promoActive ? 0.92 : 1)
    : 0;
  const estimatedRevenue = unitPrice * numericQty;

  const handleRecordSale = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedWh || !selectedProd || numericQty <= 0) return;
    setSubmitting(true);
    try {
      const res = await apiRequest<{
        Sale_ID: number;
        Total_Revenue: number;
        Remaining_Stock: number;
      }>('/api/sales', {
        method: 'POST',
        body: JSON.stringify({
          Warehouse_ID: Number(selectedWh),
          Product_ID: Number(selectedProd),
          Quantity_Sold: numericQty,
          Promotional_Active: promoActive ? 1 : 0,
        }),
      });
      onNotify(
        'success',
        `Sale #${res.Sale_ID} recorded ($${res.Total_Revenue.toFixed(2)}). Remaining stock: ${res.Remaining_Stock} units.`
      );
      setQty('1');
      await loadSalesAndStock();
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Failed to process sale.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-xl font-bold text-slate-900">Sales &amp; Point-of-Sale Ledger</h2>
        <p className="text-sm text-slate-600">
          Recording a sale atomically inserts into Historical_Sales and deducts Inventory_Stock inside a database transaction
        </p>
      </div>

      {/* Record Sale Form */}
      <div className="bg-white border border-slate-200 rounded-xl p-6">
        <div className="flex items-center gap-2.5 mb-4">
          <ShoppingCart className="w-5 h-5 text-blue-600" />
          <h3 className="text-base font-semibold text-slate-900">Record New Sale Transaction</h3>
        </div>

        <form onSubmit={handleRecordSale} className="grid grid-cols-1 md:grid-cols-12 gap-4 items-end">
          <div className="md:col-span-3">
            <label className="block text-xs font-medium text-slate-700 mb-1">Warehouse</label>
            <select
              value={selectedWh}
              onChange={(e) => {
                const newWh = e.target.value;
                setSelectedWh(newWh);
                const first = inventory.find((i) => String(i.Warehouse_ID) === newWh);
                setSelectedProd(first ? String(first.Product_ID) : '');
              }}
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-blue-600"
            >
              {warehouses.map((w) => (
                <option key={w.Warehouse_ID} value={w.Warehouse_ID}>
                  {w.Location}
                </option>
              ))}
            </select>
          </div>

          <div className="md:col-span-4">
            <label className="block text-xs font-medium text-slate-700 mb-1">Product</label>
            <select
              value={selectedProd}
              onChange={(e) => setSelectedProd(e.target.value)}
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-blue-600"
            >
              {warehouseProducts.length === 0 ? (
                <option value="">No stocked items in this warehouse</option>
              ) : (
                warehouseProducts.map((p) => (
                  <option key={p.Product_ID} value={p.Product_ID}>
                    {p.Product_Name} (${Number(p.Base_Price).toFixed(2)} · {p.Quantity_On_Hand} left)
                  </option>
                ))
              )}
            </select>
          </div>

          <div className="md:col-span-2">
            <label className="block text-xs font-medium text-slate-700 mb-1">Quantity Sold</label>
            <input
              type="number"
              min="1"
              max={activeStockItem ? activeStockItem.Quantity_On_Hand : undefined}
              required
              value={qty}
              onChange={(e) => setQty(e.target.value)}
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg font-mono focus:outline-none focus:ring-2 focus:ring-blue-600"
            />
          </div>

          <div className="md:col-span-3 flex items-center justify-between gap-3">
            <label className="inline-flex items-center gap-2 text-xs text-slate-700 cursor-pointer">
              <input
                type="checkbox"
                checked={promoActive}
                onChange={(e) => setPromoActive(e.target.checked)}
                className="rounded border-slate-300 text-blue-600"
              />
              <span>Promo Active (8% off)</span>
            </label>

            <button
              type="submit"
              disabled={submitting || !activeStockItem || activeStockItem.Quantity_On_Hand === 0}
              className="px-4 py-2 bg-blue-600 hover:bg-blue-700 disabled:bg-blue-300 text-white text-sm font-medium rounded-lg transition-colors whitespace-nowrap shrink-0"
            >
              {submitting ? 'Saving...' : 'Complete Sale'}
            </button>
          </div>
        </form>

        {activeStockItem && (
          <div className="mt-4 pt-3 border-t border-slate-100 flex flex-wrap gap-6 text-xs text-slate-600">
            <span>
              Unit Price:{' '}
              <strong className="font-mono tabular-nums text-slate-900">${unitPrice.toFixed(2)}</strong>
            </span>
            <span>
              Available in Warehouse:{' '}
              <strong className="font-mono tabular-nums text-slate-900">
                {activeStockItem.Quantity_On_Hand} units
              </strong>
            </span>
            <span>
              Transaction Total:{' '}
              <strong className="font-mono tabular-nums text-blue-700">
                ${estimatedRevenue.toFixed(2)}
              </strong>
            </span>
          </div>
        )}
      </div>

      {/* Filter & History Table */}
      <div className="bg-white border border-slate-200 rounded-xl p-4 flex flex-col md:flex-row gap-3 items-stretch md:items-center justify-between">
        <form
          onSubmit={(e) => {
            e.preventDefault();
            loadSalesAndStock();
          }}
          className="flex items-center gap-2 flex-1 max-w-md"
        >
          <div className="relative flex-1">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search sales by product or warehouse..."
              className="w-full pl-9 pr-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
            />
          </div>
          <button
            type="submit"
            className="px-4 py-2 text-sm font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg"
          >
            Search
          </button>
        </form>

        <div className="flex flex-wrap items-center gap-3">
          <select
            value={filterWh}
            onChange={(e) => setFilterWh(e.target.value)}
            className="px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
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
              checked={promoOnly}
              onChange={(e) => setPromoOnly(e.target.checked)}
              className="rounded border-slate-300 text-blue-600"
            />
            <span>Promotional Sales Only</span>
          </label>
        </div>
      </div>

      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="bg-slate-50 border-b border-slate-200 text-xs font-medium text-slate-600">
                <th className="py-3 px-4">Sale ID</th>
                <th className="py-3 px-4">Timestamp</th>
                <th className="py-3 px-4">Product</th>
                <th className="py-3 px-4">Warehouse</th>
                <th className="py-3 px-4 text-right">Qty Sold</th>
                <th className="py-3 px-4 text-right">Total Revenue</th>
                <th className="py-3 px-4">Promotion</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-sm">
              {loading ? (
                <tr>
                  <td colSpan={7} className="py-10 text-center text-slate-500">
                    Loading sales ledger...
                  </td>
                </tr>
              ) : (
                sales.map((s) => (
                  <tr key={s.Sale_ID} className="hover:bg-slate-50">
                    <td className="py-2.5 px-4 font-mono tabular-nums text-xs text-slate-500">
                      #{s.Sale_ID}
                    </td>
                    <td className="py-2.5 px-4 font-mono tabular-nums text-xs text-slate-600">
                      {s.Transaction_Timestamp}
                    </td>
                    <td className="py-2.5 px-4 font-medium text-slate-900">{s.Product_Name}</td>
                    <td className="py-2.5 px-4 text-slate-600">{s.Warehouse_Location}</td>
                    <td className="py-2.5 px-4 text-right font-mono tabular-nums text-slate-900">
                      {s.Quantity_Sold}
                    </td>
                    <td className="py-2.5 px-4 text-right font-mono tabular-nums font-semibold text-slate-900">
                      ${Number(s.Total_Revenue).toFixed(2)}
                    </td>
                    <td className="py-2.5 px-4 text-xs">
                      {s.Promotional_Active ? (
                        <span className="font-medium text-blue-700">Promotional</span>
                      ) : (
                        <span className="text-slate-500">Standard</span>
                      )}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};
