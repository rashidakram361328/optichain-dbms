import React, { useEffect, useState } from 'react';
import {
  AreaChart,
  Area,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ResponsiveContainer,
  Legend,
} from 'recharts';
import {
  Package,
  Warehouse as WarehouseIcon,
  Layers,
  DollarSign,
  AlertTriangle,
  TrendingUp,
  ArrowRight,
  RefreshCw,
} from 'lucide-react';
import { apiRequest } from '../api';
import { DashboardData, NavSection, UserRole } from '../types';

interface DashboardViewProps {
  role: UserRole;
  onNavigate: (section: NavSection) => void;
  onNotify: (type: 'success' | 'error', msg: string) => void;
}

export const DashboardView: React.FC<DashboardViewProps> = ({
  role,
  onNavigate,
  onNotify,
}) => {
  const [data, setData] = useState<DashboardData | null>(null);
  const [loading, setLoading] = useState(true);

  const loadDashboard = async () => {
    setLoading(true);
    try {
      const res = await apiRequest<DashboardData>('/api/dashboard');
      setData(res);
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Failed to load dashboard.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadDashboard();
  }, []);

  if (loading && !data) {
    return (
      <div className="space-y-6">
        <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-4">
          {Array.from({ length: 6 }).map((_, i) => (
            <div key={i} className="h-28 bg-white border border-slate-200 rounded-xl animate-pulse" />
          ))}
        </div>
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <div className="h-80 bg-white border border-slate-200 rounded-xl animate-pulse" />
          <div className="h-80 bg-white border border-slate-200 rounded-xl animate-pulse" />
        </div>
      </div>
    );
  }

  if (!data) return null;

  const { kpis, riskSummary } = data;
  const totalRiskItems = riskSummary.tier0 + riskSummary.tier1 + riskSummary.tier2 || 1;

  const kpiCards = [
    {
      label: 'Total Products',
      value: kpis.totalProducts.toLocaleString(),
      detail: 'Catalog SKUs in Products table',
      icon: Package,
    },
    {
      label: 'Total Warehouses',
      value: kpis.totalWarehouses.toLocaleString(),
      detail: 'Active regional storage hubs',
      icon: WarehouseIcon,
    },
    {
      label: 'Total Available Stock',
      value: `${kpis.totalAvailableStock.toLocaleString()} units`,
      detail: 'Sum of Inventory_Stock on hand',
      icon: Layers,
    },
    {
      label: 'Total Sales',
      value: `$${Number(kpis.totalSalesRevenue).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`,
      detail: `${kpis.totalSalesTransactions.toLocaleString()} recorded transactions`,
      icon: DollarSign,
    },
    {
      label: 'Low Stock Products',
      value: kpis.lowStockCount.toLocaleString(),
      detail: 'At or below Reorder_Threshold',
      icon: AlertTriangle,
      alert: kpis.lowStockCount > 0,
    },
    {
      label: 'Predicted Demand',
      value: `${Math.round(kpis.totalPredictedDemand).toLocaleString()} units/wk`,
      detail: kpis.latestRmse !== null ? `Random Forest RMSE: ${kpis.latestRmse}` : 'Weekly forecast total',
      icon: TrendingUp,
    },
  ];

  return (
    <div className="space-y-6">
      {/* Header & Demonstration Data Disclosure */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h2 className="text-xl font-bold text-slate-900">Supply Chain Control Overview</h2>
          <p className="text-sm text-slate-600">
            Live relational database metrics &amp; supervised demand forecasts · Seeded demonstration dataset active
          </p>
        </div>
        <button
          onClick={loadDashboard}
          className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium text-slate-700 bg-white border border-slate-200 rounded-lg hover:bg-slate-50 transition-colors self-start whitespace-nowrap shrink-0"
        >
          <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
          <span>Refresh Metrics</span>
        </button>
      </div>

      {/* 6 KPI Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-4">
        {kpiCards.map((card) => {
          const Icon = card.icon;
          return (
            <div
              key={card.label}
              className="bg-white border border-slate-200 rounded-xl p-5 flex items-start justify-between gap-4"
            >
              <div>
                <p className="text-xs font-medium text-slate-500">{card.label}</p>
                <p
                  className={`mt-1.5 text-2xl font-bold font-mono tabular-nums ${
                    card.alert ? 'text-red-600' : 'text-slate-900'
                  }`}
                >
                  {card.value}
                </p>
                <p className="mt-1 text-xs text-slate-500">{card.detail}</p>
              </div>
              <div
                className={`w-10 h-10 rounded-lg flex items-center justify-center shrink-0 ${
                  card.alert ? 'bg-red-50 text-red-600' : 'bg-blue-50 text-blue-600'
                }`}
              >
                <Icon className="w-5 h-5" />
              </div>
            </div>
          );
        })}
      </div>

      {/* Charts Row 1: Sales Trend & Inventory by Warehouse */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="bg-white border border-slate-200 rounded-xl p-6">
          <div className="flex items-center justify-between mb-4">
            <div>
              <h3 className="text-base font-semibold text-slate-900">Weekly Sales Revenue Trend</h3>
              <p className="text-xs text-slate-500">Aggregated from Historical_Sales</p>
            </div>
          </div>
          <div className="h-72 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart data={data.salesTrend} margin={{ top: 8, right: 12, left: 0, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" />
                <XAxis dataKey="week" tick={{ fontSize: 11, fill: '#64748B' }} />
                <YAxis tick={{ fontSize: 11, fill: '#64748B' }} />
                <Tooltip
                  contentStyle={{
                    borderRadius: '8px',
                    border: '1px solid #E2E8F0',
                    fontSize: '12px',
                  }}
                />
                <Area
                  type="monotone"
                  dataKey="revenue"
                  name="Revenue ($)"
                  stroke="#2563EB"
                  strokeWidth={2}
                  fill="#DBEAFE"
                />
              </AreaChart>
            </ResponsiveContainer>
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-6">
          <div className="flex items-center justify-between mb-4">
            <div>
              <h3 className="text-base font-semibold text-slate-900">Inventory Units by Warehouse</h3>
              <p className="text-xs text-slate-500">Current stock distribution across regional hubs</p>
            </div>
          </div>
          <div className="h-72 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={data.warehouseStockChart} margin={{ top: 8, right: 12, left: 0, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" />
                <XAxis dataKey="Location" tick={{ fontSize: 11, fill: '#64748B' }} />
                <YAxis tick={{ fontSize: 11, fill: '#64748B' }} />
                <Tooltip
                  contentStyle={{
                    borderRadius: '8px',
                    border: '1px solid #E2E8F0',
                    fontSize: '12px',
                  }}
                />
                <Bar dataKey="totalUnits" name="Units on Hand" fill="#2563EB" radius={[6, 6, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>
      </div>

      {/* Charts Row 2: Demand Forecasting & Stock Risk Summary */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <div className="lg:col-span-8 bg-white border border-slate-200 rounded-xl p-6">
          <div className="flex items-center justify-between mb-4">
            <div>
              <h3 className="text-base font-semibold text-slate-900">
                Current Stock vs. Predicted Weekly Demand
              </h3>
              <p className="text-xs text-slate-500">
                Top products compared against Python Random Forest weekly forecast
              </p>
            </div>
            {role !== 'Cashier' && (
              <button
                onClick={() => onNavigate('predictions')}
                className="inline-flex items-center gap-1.5 text-xs font-medium text-blue-600 hover:text-blue-700 whitespace-nowrap"
              >
                <span>Open ML Forecast</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
          <div className="h-72 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={data.demandForecastChart} margin={{ top: 8, right: 12, left: 0, bottom: 20 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" />
                <XAxis
                  dataKey="productName"
                  tick={{ fontSize: 10, fill: '#64748B' }}
                  interval={0}
                  angle={-15}
                  textAnchor="end"
                  height={50}
                />
                <YAxis tick={{ fontSize: 11, fill: '#64748B' }} />
                <Tooltip
                  contentStyle={{
                    borderRadius: '8px',
                    border: '1px solid #E2E8F0',
                    fontSize: '12px',
                  }}
                />
                <Legend wrapperStyle={{ fontSize: '12px' }} />
                <Bar dataKey="currentStock" name="Current Stock" fill="#1E3A8A" radius={[4, 4, 0, 0]} />
                <Bar dataKey="predictedDemand" name="Predicted Weekly Demand" fill="#3B82F6" radius={[4, 4, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>

        {/* Stock Risk Summary */}
        <div className="lg:col-span-4 bg-white border border-slate-200 rounded-xl p-6 flex flex-col justify-between">
          <div>
            <h3 className="text-base font-semibold text-slate-900">Stock Risk Classification</h3>
            <p className="text-xs text-slate-500 mb-5">
              Warehouse-product pairs categorized by predictive tier
            </p>

            <div className="space-y-5">
              <div>
                <div className="flex items-center justify-between text-sm mb-1.5">
                  <span className="font-medium text-emerald-700">Tier 0: Normal</span>
                  <span className="font-mono tabular-nums font-semibold text-slate-900">
                    {riskSummary.tier0}
                  </span>
                </div>
                <div className="w-full h-2.5 bg-slate-100 rounded-full overflow-hidden">
                  <div
                    className="h-full bg-emerald-600 rounded-full"
                    style={{ width: `${(riskSummary.tier0 / totalRiskItems) * 100}%` }}
                  />
                </div>
              </div>

              <div>
                <div className="flex items-center justify-between text-sm mb-1.5">
                  <span className="font-medium text-red-700">Tier 1: High Stockout Risk</span>
                  <span className="font-mono tabular-nums font-semibold text-slate-900">
                    {riskSummary.tier1}
                  </span>
                </div>
                <div className="w-full h-2.5 bg-slate-100 rounded-full overflow-hidden">
                  <div
                    className="h-full bg-red-600 rounded-full"
                    style={{ width: `${(riskSummary.tier1 / totalRiskItems) * 100}%` }}
                  />
                </div>
              </div>

              <div>
                <div className="flex items-center justify-between text-sm mb-1.5">
                  <span className="font-medium text-amber-700">Tier 2: High Overstock Risk</span>
                  <span className="font-mono tabular-nums font-semibold text-slate-900">
                    {riskSummary.tier2}
                  </span>
                </div>
                <div className="w-full h-2.5 bg-slate-100 rounded-full overflow-hidden">
                  <div
                    className="h-full bg-amber-600 rounded-full"
                    style={{ width: `${(riskSummary.tier2 / totalRiskItems) * 100}%` }}
                  />
                </div>
              </div>
            </div>
          </div>

          <div className="mt-6 pt-4 border-t border-slate-200">
            <div className="flex items-center justify-between text-xs text-slate-600 mb-3">
              <span>Low-Stock Alerts Active</span>
              <span className="font-mono tabular-nums font-semibold text-red-600">
                {data.lowStockAlerts.length} items
              </span>
            </div>
            {role !== 'Cashier' && (
              <button
                onClick={() => onNavigate('inventory')}
                className="w-full py-2 px-4 text-xs font-medium text-blue-700 bg-blue-50 hover:bg-blue-100 rounded-lg transition-colors"
              >
                Review Stock &amp; Transfers
              </button>
            )}
          </div>
        </div>
      </div>

      {/* Low Stock Notifications Strip (Innovative Feature #5) */}
      {data.lowStockAlerts.length > 0 && (
        <div className="bg-white border border-slate-200 rounded-xl p-6">
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 mb-4">
            <div>
              <h3 className="text-base font-semibold text-slate-900">
                Low-Stock &amp; Replenishment Notifications
              </h3>
              <p className="text-xs text-slate-500">
                Items where Quantity_On_Hand is at or below Reorder_Threshold or flagged Tier 1 Stockout Risk
              </p>
            </div>
            {role !== 'Cashier' && (
              <button
                onClick={() => onNavigate('reports')}
                className="text-xs font-medium text-blue-600 hover:underline self-start sm:self-auto"
              >
                Export Low-Stock Report
              </button>
            )}
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 text-xs font-medium text-slate-500">
                  <th className="py-2.5 pr-4">Product</th>
                  <th className="py-2.5 px-4">Warehouse</th>
                  <th className="py-2.5 px-4 text-right">On Hand</th>
                  <th className="py-2.5 px-4 text-right">Threshold</th>
                  <th className="py-2.5 px-4 text-right">Predicted Demand</th>
                  <th className="py-2.5 pl-4">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-sm">
                {data.lowStockAlerts.slice(0, 6).map((alert) => (
                  <tr key={alert.Stock_ID} className="hover:bg-slate-50">
                    <td className="py-2.5 pr-4 font-medium text-slate-900">{alert.Product_Name}</td>
                    <td className="py-2.5 px-4 text-slate-600">{alert.Warehouse_Location}</td>
                    <td className="py-2.5 px-4 text-right font-mono tabular-nums font-semibold text-red-600">
                      {alert.Quantity_On_Hand}
                    </td>
                    <td className="py-2.5 px-4 text-right font-mono tabular-nums text-slate-600">
                      {alert.Reorder_Threshold}
                    </td>
                    <td className="py-2.5 px-4 text-right font-mono tabular-nums text-slate-700">
                      {alert.Predicted_Demand}
                    </td>
                    <td className="py-2.5 pl-4">
                      <span className="text-xs font-medium text-red-700">
                        Tier 1: High Stockout Risk
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Activity Tables: Recent Sales & Recent Inventory Updates */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="bg-white border border-slate-200 rounded-xl p-6">
          <div className="flex items-center justify-between mb-4">
            <h3 className="text-base font-semibold text-slate-900">Recent Sales Activity</h3>
            <button
              onClick={() => onNavigate('sales')}
              className="text-xs font-medium text-blue-600 hover:underline"
            >
              View All Sales
            </button>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 text-xs font-medium text-slate-500">
                  <th className="py-2 pr-3">Product</th>
                  <th className="py-2 px-3">Warehouse</th>
                  <th className="py-2 px-3 text-right">Qty</th>
                  <th className="py-2 pl-3 text-right">Revenue</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-xs sm:text-sm">
                {data.recentSales.map((s) => (
                  <tr key={s.Sale_ID} className="hover:bg-slate-50">
                    <td className="py-2.5 pr-3 font-medium text-slate-900">
                      <div>{s.Product_Name}</div>
                      <div className="text-xs text-slate-500 font-mono tabular-nums">
                        {s.Transaction_Timestamp}
                        {s.Promotional_Active ? ' · Promo' : ''}
                      </div>
                    </td>
                    <td className="py-2.5 px-3 text-slate-600">{s.Warehouse_Location}</td>
                    <td className="py-2.5 px-3 text-right font-mono tabular-nums text-slate-800">
                      {s.Quantity_Sold}
                    </td>
                    <td className="py-2.5 pl-3 text-right font-mono tabular-nums font-medium text-slate-900">
                      ${Number(s.Total_Revenue).toFixed(2)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-6">
          <div className="flex items-center justify-between mb-4">
            <h3 className="text-base font-semibold text-slate-900">Recent Inventory Updates</h3>
            {role !== 'Cashier' && (
              <button
                onClick={() => onNavigate('inventory')}
                className="text-xs font-medium text-blue-600 hover:underline"
              >
                Manage Stock
              </button>
            )}
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 text-xs font-medium text-slate-500">
                  <th className="py-2 pr-3">Product</th>
                  <th className="py-2 px-3">Warehouse</th>
                  <th className="py-2 px-3 text-right">On Hand</th>
                  <th className="py-2 pl-3 text-right">Updated</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-xs sm:text-sm">
                {data.recentInventoryUpdates.map((item) => {
                  const low = item.Quantity_On_Hand <= item.Reorder_Threshold;
                  return (
                    <tr key={item.Stock_ID} className="hover:bg-slate-50">
                      <td className="py-2.5 pr-3 font-medium text-slate-900">{item.Product_Name}</td>
                      <td className="py-2.5 px-3 text-slate-600">{item.Warehouse_Location}</td>
                      <td
                        className={`py-2.5 px-3 text-right font-mono tabular-nums font-semibold ${
                          low ? 'text-red-600' : 'text-slate-900'
                        }`}
                      >
                        {item.Quantity_On_Hand}
                      </td>
                      <td className="py-2.5 pl-3 text-right font-mono tabular-nums text-xs text-slate-500">
                        {item.Last_Updated.slice(0, 16)}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    </div>
  );
};
