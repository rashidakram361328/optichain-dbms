import React, { useEffect, useState } from 'react';
import { Database, Play, Download, Info } from 'lucide-react';
import { apiRequest } from '../api';

interface DbmsViewProps {
  onNotify: (type: 'success' | 'error', msg: string) => void;
}

interface PresetQuery {
  id: string;
  label: string;
  description: string;
  sql: string;
}

interface DbmsOverview {
  tableCounts: Record<string, number>;
  presets: PresetQuery[];
  mysqlSchema: string;
}

export const DbmsView: React.FC<DbmsViewProps> = ({ onNotify }) => {
  const [overview, setOverview] = useState<DbmsOverview | null>(null);
  const [selectedPreset, setSelectedPreset] = useState<string>('');
  const [queryResult, setQueryResult] = useState<{
    sql: string;
    rows: Array<Record<string, unknown>>;
  } | null>(null);
  const [running, setRunning] = useState(false);

  useEffect(() => {
    apiRequest<DbmsOverview>('/api/dbms/overview')
      .then((res) => {
        setOverview(res);
        if (res.presets.length > 0) {
          setSelectedPreset(res.presets[0].id);
        }
      })
      .catch((err) => {
        onNotify('error', err instanceof Error ? err.message : 'Failed to load DBMS metadata.');
      });
  }, []);

  const executePreset = async (presetId: string) => {
    setRunning(true);
    try {
      const res = await apiRequest<{ sql: string; rows: Array<Record<string, unknown>> }>(
        '/api/dbms/query',
        {
          method: 'POST',
          body: JSON.stringify({ presetId }),
        }
      );
      setQueryResult(res);
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Query failed.');
    } finally {
      setRunning(false);
    }
  };

  const downloadMysqlSchema = () => {
    if (!overview?.mysqlSchema) return;
    const blob = new Blob([overview.mysqlSchema], { type: 'application/sql;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = 'mysql_schema_and_seed.sql';
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
    onNotify('success', 'Downloaded mysql_schema_and_seed.sql');
  };

  const activePresetObj = overview?.presets.find((p) => p.id === selectedPreset);
  const resultCols = queryResult && queryResult.rows.length > 0 ? Object.keys(queryResult.rows[0]) : [];

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h2 className="text-xl font-bold text-slate-900">
            DBMS Architecture, Schema &amp; SQL Explorer
          </h2>
          <p className="text-sm text-slate-600">
            3NF Relational Schema, Referential Integrity, Live SQL Join Explorer, and MySQL/FastAPI Setup Guide
          </p>
        </div>

        {overview?.mysqlSchema && (
          <button
            onClick={downloadMysqlSchema}
            className="inline-flex items-center gap-2 px-4 py-2 bg-blue-600 hover:bg-blue-700 text-white text-sm font-medium rounded-lg transition-colors whitespace-nowrap shrink-0 self-start sm:self-auto"
          >
            <Download className="w-4 h-4" />
            <span>Download MySQL DDL (.sql)</span>
          </button>
        )}
      </div>

      {/* Live Table Row Counts */}
      {overview && (
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
          {Object.entries(overview.tableCounts).map(([table, count]) => (
            <div key={table} className="bg-white border border-slate-200 rounded-xl p-4">
              <p className="text-xs font-mono text-slate-500 truncate">{table}</p>
              <p className="mt-1 text-xl font-bold font-mono tabular-nums text-slate-900">{count}</p>
              <p className="text-[11px] text-slate-400">Live rows</p>
            </div>
          ))}
        </div>
      )}

      {/* Visual ER Schema Diagram */}
      <div className="bg-white border border-slate-200 rounded-xl p-6">
        <div className="flex items-center gap-2 mb-4">
          <Database className="w-5 h-5 text-blue-600" />
          <h3 className="text-base font-semibold text-slate-900">
            Entity-Relationship Diagram (5 Core Tables)
          </h3>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 lg:grid-cols-5 gap-4 text-xs">
          {[
            {
              name: 'Warehouses',
              cols: ['PK Warehouse_ID', 'Location (UNIQUE)', 'Max_Capacity_M3 (>0)'],
              rel: '1 : N -> Inventory_Stock, Sales, Logs',
            },
            {
              name: 'Products',
              cols: ['PK Product_ID', 'Product_Name', 'Category', 'Unit_Cost (>=0)', 'Base_Price (>=0)', 'Reorder_Threshold (>=0)'],
              rel: '1 : N -> Inventory_Stock, Sales, Logs',
            },
            {
              name: 'Inventory_Stock',
              cols: ['PK Stock_ID', 'FK Warehouse_ID', 'FK Product_ID', 'Quantity_On_Hand (>=0)', 'Last_Updated', 'Ext: Batch_Code, Expiry_Date'],
              rel: 'Junction (Unique WH + Product)',
            },
            {
              name: 'Historical_Sales',
              cols: ['PK Sale_ID', 'FK Product_ID', 'FK Warehouse_ID', 'Quantity_Sold (>0)', 'Total_Revenue (>=0)', 'Transaction_Timestamp', 'Promotional_Active (0|1)'],
              rel: 'ACID-linked to Stock deduction',
            },
            {
              name: 'Predictive_Logs',
              cols: ['PK Log_ID', 'FK Product_ID', 'FK Warehouse_ID', 'Predicted_Demand (>=0)', 'Recommended_Action', 'Generated_At', 'Ext: Model_RMSE, Risk_Tier'],
              rel: 'Written by Python RandomForest',
            },
          ].map((tbl) => (
            <div key={tbl.name} className="border border-slate-200 rounded-lg overflow-hidden bg-slate-50/50 flex flex-col justify-between">
              <div>
                <div className="bg-blue-950 text-white px-3 py-2 font-mono font-semibold text-xs">
                  {tbl.name}
                </div>
                <ul className="p-3 space-y-1 font-mono text-[11px] text-slate-700">
                  {tbl.cols.map((c) => (
                    <li
                      key={c}
                      className={
                        c.startsWith('PK')
                          ? 'font-semibold text-blue-700'
                          : c.startsWith('FK')
                            ? 'text-indigo-700'
                            : c.startsWith('Ext:')
                              ? 'text-slate-500 italic'
                              : ''
                      }
                    >
                      {c}
                    </li>
                  ))}
                </ul>
              </div>
              <div className="px-3 py-2 border-t border-slate-200 bg-white text-[11px] text-slate-500">
                {tbl.rel}
              </div>
            </div>
          ))}
        </div>
      </div>

      {/* Live SQL Join Explorer */}
      {overview && (
        <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
            <div>
              <h3 className="text-base font-semibold text-slate-900">Live Read-Only SQL Explorer</h3>
              <p className="text-xs text-slate-600">
                Execute normalized multi-table INNER/LEFT JOIN and GROUP BY queries directly against the live relational database
              </p>
            </div>
            <button
              onClick={() => selectedPreset && executePreset(selectedPreset)}
              disabled={running || !selectedPreset}
              className="inline-flex items-center gap-2 px-4 py-2 bg-blue-600 hover:bg-blue-700 text-white text-xs font-medium rounded-lg transition-colors whitespace-nowrap self-start sm:self-auto"
            >
              <Play className="w-3.5 h-3.5" />
              <span>{running ? 'Running...' : 'Execute SQL Query'}</span>
            </button>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {overview.presets.map((p) => (
              <button
                key={p.id}
                type="button"
                onClick={() => setSelectedPreset(p.id)}
                className={`text-left p-3.5 rounded-lg border transition-colors ${
                  selectedPreset === p.id
                    ? 'border-blue-600 bg-blue-50/70'
                    : 'border-slate-200 bg-white hover:bg-slate-50'
                }`}
              >
                <p className="text-sm font-medium text-slate-900">{p.label}</p>
                <p className="text-xs text-slate-600 mt-0.5">{p.description}</p>
              </button>
            ))}
          </div>

          {activePresetObj && (
            <pre className="bg-slate-900 text-slate-100 rounded-lg p-4 text-xs font-mono overflow-x-auto leading-relaxed">
              {activePresetObj.sql}
            </pre>
          )}

          {queryResult && (
            <div className="overflow-x-auto border border-slate-200 rounded-lg">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="bg-slate-50 border-b border-slate-200 font-medium text-slate-600">
                    {resultCols.map((c) => (
                      <th key={c} className="py-2.5 px-3 whitespace-nowrap">
                        {c}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {queryResult.rows.map((r, i) => (
                    <tr key={i} className="hover:bg-slate-50">
                      {resultCols.map((c) => (
                        <td key={c} className="py-2 px-3 font-mono tabular-nums text-slate-800">
                          {r[c] === null || r[c] === undefined ? '—' : String(r[c])}
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* Runtime & Setup Transparency Note */}
      <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-3">
        <div className="flex items-center gap-2">
          <Info className="w-5 h-5 text-blue-600" />
          <h3 className="text-base font-semibold text-slate-900">
            Deployment Runtime &amp; MySQL / FastAPI Setup Notes
          </h3>
        </div>
        <div className="text-sm text-slate-600 space-y-2 leading-relaxed">
          <p>
            <strong className="text-slate-900">Live Preview Environment:</strong> Because this cloud preview sandbox does not include a local MySQL daemon or pip package manager, the live web server runs on Node.js + Express with <strong className="text-slate-900">SQLite (strict FOREIGN KEY, NOT NULL, UNIQUE, and CHECK constraints enabled)</strong> and invokes the live <strong className="text-slate-900">Python 3.11 Random Forest Regressor</strong> (<span className="font-mono text-xs">python/forecast_engine.py</span>) directly via <span className="font-mono text-xs">sqlite3</span>.
          </p>
          <p>
            <strong className="text-slate-900">Local MySQL + FastAPI + Scikit-learn Submission Files:</strong> Complete standalone files are included in <span className="font-mono text-xs">/database/mysql_schema_and_seed.sql</span> and <span className="font-mono text-xs">/backend_fastapi/</span> (<span className="font-mono text-xs">main.py</span>, <span className="font-mono text-xs">ml_pipeline.py</span>, <span className="font-mono text-xs">requirements.txt</span>) for running with MySQL 8.0 and Scikit-learn locally.
          </p>
          <p>
            <strong className="text-slate-900">Schema Extensions for Innovative Features:</strong> Optional columns <span className="font-mono text-xs">Batch_Code</span> and <span className="font-mono text-xs">Expiry_Date</span> on <span className="font-mono text-xs">Inventory_Stock</span> support Expiry &amp; Slow-Moving Stock Monitoring, and <span className="font-mono text-xs">Model_RMSE</span> and <span className="font-mono text-xs">Risk_Tier</span> on <span className="font-mono text-xs">Predictive_Logs</span> support RMSE evaluation and Tier 0/1/2 classification.
          </p>
        </div>
      </div>
    </div>
  );
};
