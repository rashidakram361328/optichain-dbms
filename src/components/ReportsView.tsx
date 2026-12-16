import React, { useEffect, useState } from 'react';
import { Download, FileSpreadsheet } from 'lucide-react';
import { apiRequest } from '../api';
import { Warehouse } from '../types';

interface ReportsViewProps {
  onNotify: (type: 'success' | 'error', msg: string) => void;
}

const REPORT_OPTIONS = [
  { id: 'product-inventory', label: 'Product Inventory' },
  { id: 'warehouse-stock', label: 'Warehouse Stock' },
  { id: 'sales-history', label: 'Sales History' },
  { id: 'monthly-revenue', label: 'Monthly Revenue' },
  { id: 'low-stock', label: 'Low-Stock Products' },
  { id: 'demand-predictions', label: 'Demand Predictions' },
  { id: 'risk-classification', label: 'Inventory Risk Classification' },
] as const;

export const ReportsView: React.FC<ReportsViewProps> = ({ onNotify }) => {
  const [reportType, setReportType] = useState<string>('product-inventory');
  const [warehouseId, setWarehouseId] = useState('');
  const [warehouses, setWarehouses] = useState<Warehouse[]>([]);
  const [rows, setRows] = useState<Array<Record<string, unknown>>>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    apiRequest<Warehouse[]>('/api/warehouses')
      .then(setWarehouses)
      .catch(() => {});
  }, []);

  const loadReport = async () => {
    setLoading(true);
    try {
      const params = new URLSearchParams();
      if (warehouseId) params.set('warehouseId', warehouseId);
      const res = await apiRequest<{ rows: Array<Record<string, unknown>> }>(
        `/api/reports/${reportType}?${params.toString()}`
      );
      setRows(res.rows);
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Failed to generate report.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadReport();
  }, [reportType, warehouseId]);

  const exportCsv = () => {
    if (rows.length === 0) {
      onNotify('error', 'No rows to export.');
      return;
    }
    const headers = Object.keys(rows[0]);
    const escapeCell = (val: unknown) => {
      const str = val === null || val === undefined ? '' : String(val);
      return `"${str.replace(/"/g, '""')}"`;
    };
    const csvLines = [
      headers.join(','),
      ...rows.map((r) => headers.map((h) => escapeCell(r[h])).join(',')),
    ];
    const blob = new Blob([csvLines.join('\n')], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `optichain-${reportType}-${new Date().toISOString().slice(0, 10)}.csv`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
    onNotify('success', `Exported ${rows.length} rows to CSV.`);
  };

  const columns = rows.length > 0 ? Object.keys(rows[0]) : [];

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h2 className="text-xl font-bold text-slate-900">Reports &amp; CSV Export</h2>
          <p className="text-sm text-slate-600">
            Generate filtered SQL reports across inventory, revenue, stock risk, and ML predictions
          </p>
        </div>

        <button
          onClick={exportCsv}
          disabled={rows.length === 0}
          className="inline-flex items-center gap-2 px-4 py-2 bg-blue-600 hover:bg-blue-700 disabled:bg-blue-300 text-white text-sm font-medium rounded-lg transition-colors whitespace-nowrap shrink-0 self-start sm:self-auto"
        >
          <Download className="w-4 h-4" />
          <span>Export CSV</span>
        </button>
      </div>

      {/* Report Selector & Filter */}
      <div className="bg-white border border-slate-200 rounded-xl p-4 flex flex-col lg:flex-row gap-4 lg:items-center lg:justify-between">
        <div className="flex flex-wrap gap-1.5">
          {REPORT_OPTIONS.map((opt) => (
            <button
              key={opt.id}
              onClick={() => setReportType(opt.id)}
              className={`px-3 py-1.5 text-xs font-medium rounded-lg transition-colors whitespace-nowrap ${
                reportType === opt.id
                  ? 'bg-blue-600 text-white'
                  : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
              }`}
            >
              {opt.label}
            </button>
          ))}
        </div>

        {reportType !== 'product-inventory' && (
          <div className="flex items-center gap-2 shrink-0">
            <label className="text-xs font-medium text-slate-600">Warehouse:</label>
            <select
              value={warehouseId}
              onChange={(e) => setWarehouseId(e.target.value)}
              className="px-3 py-1.5 text-sm border border-slate-300 rounded-lg bg-white"
            >
              <option value="">All Warehouses</option>
              {warehouses.map((w) => (
                <option key={w.Warehouse_ID} value={w.Warehouse_ID}>
                  {w.Location}
                </option>
              ))}
            </select>
          </div>
        )}
      </div>

      {/* Report Data Table */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="px-5 py-3 border-b border-slate-200 flex items-center justify-between text-xs text-slate-600 bg-slate-50">
          <div className="flex items-center gap-2 font-medium text-slate-800">
            <FileSpreadsheet className="w-4 h-4 text-blue-600" />
            <span>{REPORT_OPTIONS.find((r) => r.id === reportType)?.label} Report</span>
          </div>
          <span className="font-mono tabular-nums">{rows.length} rows</span>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-200 text-xs font-medium text-slate-600 bg-slate-50/60">
                {columns.map((col) => (
                  <th key={col} className="py-2.5 px-4 whitespace-nowrap">
                    {col.replace(/_/g, ' ')}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-sm">
              {loading ? (
                <tr>
                  <td colSpan={Math.max(1, columns.length)} className="py-10 text-center text-slate-500">
                    Executing SQL report query...
                  </td>
                </tr>
              ) : rows.length === 0 ? (
                <tr>
                  <td colSpan={Math.max(1, columns.length)} className="py-10 text-center text-slate-500">
                    No matching records for this report filter.
                  </td>
                </tr>
              ) : (
                rows.map((row, idx) => (
                  <tr key={idx} className="hover:bg-slate-50">
                    {columns.map((col) => {
                      const val = row[col];
                      const isNumeric = typeof val === 'number';
                      return (
                        <td
                          key={col}
                          className={`py-2.5 px-4 ${
                            isNumeric ? 'font-mono tabular-nums text-slate-900' : 'text-slate-700'
                          }`}
                        >
                          {val === null || val === undefined ? '—' : String(val)}
                        </td>
                      );
                    })}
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
