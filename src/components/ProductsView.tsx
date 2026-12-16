import React, { useEffect, useState } from 'react';
import { Plus, Search, Pencil, Trash2, Eye, X } from 'lucide-react';
import { apiRequest } from '../api';
import { Product, UserRole } from '../types';

interface ProductsViewProps {
  role: UserRole;
  onNotify: (type: 'success' | 'error', msg: string) => void;
}

interface ProductDetailResponse {
  product: Product;
  stockByWarehouse: Array<{
    Stock_ID: number;
    Warehouse_Location: string;
    Quantity_On_Hand: number;
    Last_Updated: string;
    Batch_Code: string | null;
    Expiry_Date: string | null;
  }>;
}

export const ProductsView: React.FC<ProductsViewProps> = ({ role, onNotify }) => {
  const [products, setProducts] = useState<Product[]>([]);
  const [search, setSearch] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('All');
  const [loading, setLoading] = useState(true);

  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<Product | null>(null);
  const [form, setForm] = useState({
    Product_Name: '',
    Category: 'Electronics',
    Unit_Cost: '',
    Base_Price: '',
    Reorder_Threshold: '25',
  });

  const [detailData, setDetailData] = useState<ProductDetailResponse | null>(null);

  const canManage = role === 'Admin';

  const loadProducts = async () => {
    setLoading(true);
    try {
      const params = new URLSearchParams();
      if (search.trim()) params.set('search', search.trim());
      if (categoryFilter !== 'All') params.set('category', categoryFilter);
      const rows = await apiRequest<Product[]>(`/api/products?${params.toString()}`);
      setProducts(rows);
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Failed to load products.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadProducts();
  }, [categoryFilter]);

  const categories = ['All', 'Electronics', 'Hardware', 'Pharmaceuticals', 'Packaged Foods', 'Energy', 'Industrial', 'Medical Supplies'];

  const openCreateModal = () => {
    setEditing(null);
    setForm({
      Product_Name: '',
      Category: 'Electronics',
      Unit_Cost: '',
      Base_Price: '',
      Reorder_Threshold: '25',
    });
    setModalOpen(true);
  };

  const openEditModal = (p: Product) => {
    setEditing(p);
    setForm({
      Product_Name: p.Product_Name,
      Category: p.Category,
      Unit_Cost: String(p.Unit_Cost),
      Base_Price: String(p.Base_Price),
      Reorder_Threshold: String(p.Reorder_Threshold),
    });
    setModalOpen(true);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const payload = {
        Product_Name: form.Product_Name,
        Category: form.Category,
        Unit_Cost: Number(form.Unit_Cost),
        Base_Price: Number(form.Base_Price),
        Reorder_Threshold: Number(form.Reorder_Threshold),
      };
      if (editing) {
        await apiRequest(`/api/products/${editing.Product_ID}`, {
          method: 'PUT',
          body: JSON.stringify(payload),
        });
        onNotify('success', `Product "${form.Product_Name}" updated in database.`);
      } else {
        await apiRequest('/api/products', {
          method: 'POST',
          body: JSON.stringify(payload),
        });
        onNotify('success', `Product "${form.Product_Name}" created in database.`);
      }
      setModalOpen(false);
      await loadProducts();
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Failed to save product.');
    }
  };

  const handleDelete = async (p: Product) => {
    try {
      await apiRequest(`/api/products/${p.Product_ID}`, { method: 'DELETE' });
      onNotify('success', `Product "${p.Product_Name}" deleted.`);
      await loadProducts();
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Delete blocked by database constraints.');
    }
  };

  const handleViewDetails = async (p: Product) => {
    try {
      const res = await apiRequest<ProductDetailResponse>(`/api/products/${p.Product_ID}`);
      setDetailData(res);
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Failed to fetch product details.');
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h2 className="text-xl font-bold text-slate-900">Product Catalog</h2>
          <p className="text-sm text-slate-600">
            Master Products table with cost, pricing, reorder thresholds, and foreign-key protected deletion
          </p>
        </div>
        {canManage && (
          <button
            onClick={openCreateModal}
            className="inline-flex items-center gap-2 px-4 py-2 bg-blue-600 hover:bg-blue-700 text-white text-sm font-medium rounded-lg transition-colors whitespace-nowrap shrink-0 self-start sm:self-auto"
          >
            <Plus className="w-4 h-4" />
            <span>Add Product</span>
          </button>
        )}
      </div>

      {/* Filter Bar */}
      <div className="bg-white border border-slate-200 rounded-xl p-4 flex flex-col sm:flex-row gap-3 items-stretch sm:items-center justify-between">
        <form
          onSubmit={(e) => {
            e.preventDefault();
            loadProducts();
          }}
          className="flex items-center gap-2 flex-1 max-w-md"
        >
          <div className="relative flex-1">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search product name or category..."
              className="w-full pl-9 pr-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
            />
          </div>
          <button
            type="submit"
            className="px-4 py-2 text-sm font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg transition-colors whitespace-nowrap"
          >
            Search
          </button>
        </form>

        <div className="flex items-center gap-2">
          <label htmlFor="cat-filter" className="text-xs font-medium text-slate-600 whitespace-nowrap">
            Category:
          </label>
          <select
            id="cat-filter"
            value={categoryFilter}
            onChange={(e) => setCategoryFilter(e.target.value)}
            className="px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-blue-600"
          >
            {categories.map((c) => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
          </select>
        </div>
      </div>

      {/* Table */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="bg-slate-50 border-b border-slate-200 text-xs font-medium text-slate-600">
                <th className="py-3 px-4">ID</th>
                <th className="py-3 px-4">Product Name</th>
                <th className="py-3 px-4">Category</th>
                {role !== 'Cashier' && <th className="py-3 px-4 text-right">Unit Cost</th>}
                <th className="py-3 px-4 text-right">Base Price</th>
                <th className="py-3 px-4 text-right">Threshold</th>
                <th className="py-3 px-4 text-right">Total Stock</th>
                <th className="py-3 px-4 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-sm">
              {loading ? (
                <tr>
                  <td colSpan={8} className="py-10 text-center text-slate-500">
                    Loading products from database...
                  </td>
                </tr>
              ) : products.length === 0 ? (
                <tr>
                  <td colSpan={8} className="py-10 text-center text-slate-500">
                    No matching products found.
                  </td>
                </tr>
              ) : (
                products.map((p) => (
                  <tr key={p.Product_ID} className="hover:bg-slate-50">
                    <td className="py-3 px-4 font-mono tabular-nums text-xs text-slate-500">
                      #{p.Product_ID}
                    </td>
                    <td className="py-3 px-4 font-medium text-slate-900">{p.Product_Name}</td>
                    <td className="py-3 px-4 text-slate-600">{p.Category}</td>
                    {role !== 'Cashier' && (
                      <td className="py-3 px-4 text-right font-mono tabular-nums text-slate-700">
                        ${Number(p.Unit_Cost).toFixed(2)}
                      </td>
                    )}
                    <td className="py-3 px-4 text-right font-mono tabular-nums font-medium text-slate-900">
                      ${Number(p.Base_Price).toFixed(2)}
                    </td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums text-slate-600">
                      {p.Reorder_Threshold}
                    </td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums font-semibold text-slate-900">
                      {p.Total_Stock ?? 0}
                    </td>
                    <td className="py-3 px-4 text-right">
                      <div className="inline-flex items-center gap-1.5">
                        <button
                          onClick={() => handleViewDetails(p)}
                          title="View Details"
                          className="p-1.5 text-slate-600 hover:text-blue-600 hover:bg-blue-50 rounded-md transition-colors"
                        >
                          <Eye className="w-4 h-4" />
                        </button>
                        {canManage && (
                          <>
                            <button
                              onClick={() => openEditModal(p)}
                              title="Edit Product"
                              className="p-1.5 text-slate-600 hover:text-blue-600 hover:bg-blue-50 rounded-md transition-colors"
                            >
                              <Pencil className="w-4 h-4" />
                            </button>
                            <button
                              onClick={() => handleDelete(p)}
                              title="Delete Product"
                              className="p-1.5 text-slate-600 hover:text-red-600 hover:bg-red-50 rounded-md transition-colors"
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
                          </>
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

      {/* Add/Edit Modal */}
      {modalOpen && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
          <div className="bg-white rounded-xl border border-slate-200 max-w-lg w-full p-6">
            <div className="flex items-center justify-between mb-4">
              <h3 className="text-lg font-semibold text-slate-900">
                {editing ? 'Edit Product' : 'Add New Product'}
              </h3>
              <button onClick={() => setModalOpen(false)} className="p-1 text-slate-400 hover:text-slate-600">
                <X className="w-5 h-5" />
              </button>
            </div>
            <form onSubmit={handleSave} className="space-y-4">
              <div>
                <label className="block text-sm font-medium text-slate-700 mb-1">Product Name</label>
                <input
                  type="text"
                  required
                  value={form.Product_Name}
                  onChange={(e) => setForm({ ...form, Product_Name: e.target.value })}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
                />
              </div>
              <div>
                <label className="block text-sm font-medium text-slate-700 mb-1">Category</label>
                <select
                  value={form.Category}
                  onChange={(e) => setForm({ ...form, Category: e.target.value })}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-blue-600"
                >
                  {categories.filter((c) => c !== 'All').map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </select>
              </div>
              <div className="grid grid-cols-3 gap-3">
                <div>
                  <label className="block text-sm font-medium text-slate-700 mb-1">Unit Cost ($)</label>
                  <input
                    type="number"
                    step="0.01"
                    min="0"
                    required
                    value={form.Unit_Cost}
                    onChange={(e) => setForm({ ...form, Unit_Cost: e.target.value })}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg font-mono focus:outline-none focus:ring-2 focus:ring-blue-600"
                  />
                </div>
                <div>
                  <label className="block text-sm font-medium text-slate-700 mb-1">Base Price ($)</label>
                  <input
                    type="number"
                    step="0.01"
                    min="0"
                    required
                    value={form.Base_Price}
                    onChange={(e) => setForm({ ...form, Base_Price: e.target.value })}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg font-mono focus:outline-none focus:ring-2 focus:ring-blue-600"
                  />
                </div>
                <div>
                  <label className="block text-sm font-medium text-slate-700 mb-1">Threshold</label>
                  <input
                    type="number"
                    min="0"
                    required
                    value={form.Reorder_Threshold}
                    onChange={(e) => setForm({ ...form, Reorder_Threshold: e.target.value })}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg font-mono focus:outline-none focus:ring-2 focus:ring-blue-600"
                  />
                </div>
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
                  {editing ? 'Save Changes' : 'Create Product'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Details Modal */}
      {detailData && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
          <div className="bg-white rounded-xl border border-slate-200 max-w-xl w-full p-6">
            <div className="flex items-center justify-between mb-4">
              <div>
                <h3 className="text-lg font-semibold text-slate-900">{detailData.product.Product_Name}</h3>
                <p className="text-xs text-slate-500">
                  {detailData.product.Category} · Base Price ${Number(detailData.product.Base_Price).toFixed(2)} · Threshold {detailData.product.Reorder_Threshold}
                </p>
              </div>
              <button onClick={() => setDetailData(null)} className="p-1 text-slate-400 hover:text-slate-600">
                <X className="w-5 h-5" />
              </button>
            </div>

            <h4 className="text-xs font-semibold text-slate-700 mb-2">Warehouse Stock Distribution</h4>
            {detailData.stockByWarehouse.length === 0 ? (
              <p className="text-sm text-slate-500 py-4">No stock records exist for this product yet.</p>
            ) : (
              <table className="w-full text-left border-collapse text-sm">
                <thead>
                  <tr className="border-b border-slate-200 text-xs text-slate-500">
                    <th className="py-2">Warehouse</th>
                    <th className="py-2">Batch</th>
                    <th className="py-2 text-right">Quantity</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {detailData.stockByWarehouse.map((s) => (
                    <tr key={s.Stock_ID}>
                      <td className="py-2 font-medium text-slate-800">{s.Warehouse_Location}</td>
                      <td className="py-2 font-mono text-xs text-slate-500">
                        {s.Batch_Code || 'Standard'}
                        {s.Expiry_Date ? ` · Exp ${s.Expiry_Date}` : ''}
                      </td>
                      <td className="py-2 text-right font-mono tabular-nums font-semibold text-slate-900">
                        {s.Quantity_On_Hand}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
