import React, { useEffect, useState } from 'react';
import {
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ResponsiveContainer,
  Legend,
} from 'recharts';
import { Cpu, Play, CheckCircle2 } from 'lucide-react';
import { apiRequest } from '../api';
import { ForecastRunResult, PredictionRecord } from '../types';

interface PredictionsViewProps {
  onNotify: (type: 'success' | 'error', msg: string) => void;
}

export const PredictionsView: React.FC<PredictionsViewProps> = ({ onNotify }) => {
  const [predictions, setPredictions] = useState<PredictionRecord[]>([]);
  const [rmse, setRmse] = useState<number | null>(null);
  const [generatedAt, setGeneratedAt] = useState<string | null>(null);
  const [promoNextWeek, setPromoNextWeek] = useState(false);
  const [riskFilter, setRiskFilter] = useState<'all' | '0' | '1' | '2'>('all');
  const [loading, setLoading] = useState(true);
  const [runningModel, setRunningModel] = useState(false);

  const loadPredictions = async () => {
    setLoading(true);
    try {
      const res = await apiRequest<{
        rmse: number | null;
        generatedAt: string | null;
        predictions: PredictionRecord[];
      }>('/api/predictions');
      setPredictions(res.predictions);
      setRmse(res.rmse);
      setGeneratedAt(res.generatedAt);
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Failed to load demand predictions.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadPredictions();
  }, []);

  const handleRunModel = async () => {
    setRunningModel(true);
    try {
      const res = await apiRequest<ForecastRunResult>('/api/predictions/run', {
        method: 'POST',
        body: JSON.stringify({ promoNextWeek }),
      });
      setRmse(res.rmse);
      setGeneratedAt(res.generated_at);
      onNotify(
        'success',
        `Python Random Forest trained on ${res.n_samples} weekly samples (RMSE: ${res.rmse}). Updated ${res.predictions.length} forecast logs.`
      );
      await loadPredictions();
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Model execution failed.');
    } finally {
      setRunningModel(false);
    }
  };

  const handleQuickReorder = async (p: PredictionRecord) => {
    const reorderQty = Math.max(
      10,
      Math.ceil(p.Predicted_Demand * 2 - p.Current_Stock),
      p.Reorder_Threshold * 2 - p.Current_Stock
    );
    try {
      await apiRequest('/api/inventory', {
        method: 'POST',
        body: JSON.stringify({
          Warehouse_ID: p.Warehouse_ID,
          Product_ID: p.Product_ID,
          Quantity_On_Hand: reorderQty,
        }),
      });
      onNotify(
        'success',
        `Replenished +${reorderQty} units of "${p.Product_Name}" into ${p.Warehouse_Location}.`
      );
      await loadPredictions();
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Failed to replenish stock.');
    }
  };

  const filtered = predictions.filter((p) =>
    riskFilter === 'all' ? true : String(p.Risk_Tier) === riskFilter
  );

  const chartData = predictions.slice(0, 10).map((p) => ({
    label: `${p.Product_Name.slice(0, 14)} (${p.Warehouse_Location.split(' ')[0]})`,
    currentStock: p.Current_Stock,
    predictedDemand: p.Predicted_Demand,
    threshold: p.Reorder_Threshold,
  }));

  return (
    <div className="space-y-6">
      {/* Header & Python ML Trigger */}
      <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
        <div>
          <h2 className="text-xl font-bold text-slate-900">
            ML Demand Prediction &amp; Risk Classification
          </h2>
          <p className="text-sm text-slate-600">
            Python Random Forest Regressor trained on Historical_Sales time components, lag demand, and promotional indicators
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <label className="inline-flex items-center gap-2 px-3 py-2 bg-white border border-slate-200 rounded-lg text-xs font-medium text-slate-700 cursor-pointer">
            <input
              type="checkbox"
              checked={promoNextWeek}
              onChange={(e) => setPromoNextWeek(e.target.checked)}
              className="rounded border-slate-300 text-blue-600"
            />
            <span>Simulate Promo Next Week</span>
          </label>

          <button
            onClick={handleRunModel}
            disabled={runningModel}
            className="inline-flex items-center gap-2 px-4 py-2 bg-blue-600 hover:bg-blue-700 disabled:bg-blue-400 text-white text-sm font-medium rounded-lg transition-colors whitespace-nowrap shrink-0"
          >
            <Play className="w-4 h-4" />
            <span>{runningModel ? 'Training Python RF...' : 'Run Python Random Forest'}</span>
          </button>
        </div>
      </div>

      {/* Model Evaluation Telemetry Row */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <div className="bg-white border border-slate-200 rounded-xl p-5 flex items-start justify-between">
          <div>
            <p className="text-xs font-medium text-slate-500">Model Holdout RMSE</p>
            <p className="mt-1 text-2xl font-bold font-mono tabular-nums text-blue-700">
              {rmse !== null ? `${rmse} units` : '—'}
            </p>
            <p className="mt-1 text-xs text-slate-500">Chronological 80/20 validation split</p>
          </div>
          <div className="w-9 h-9 rounded-lg bg-blue-50 text-blue-600 flex items-center justify-center">
            <Cpu className="w-5 h-5" />
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-5">
          <p className="text-xs font-medium text-slate-500">Risk Tier Breakdown</p>
          <div className="mt-2 space-y-1 text-xs font-medium">
            <div className="flex justify-between">
              <span className="text-emerald-700">Tier 0: Normal</span>
              <span className="font-mono tabular-nums text-slate-900">
                {predictions.filter((p) => p.Risk_Tier === 0).length}
              </span>
            </div>
            <div className="flex justify-between">
              <span className="text-red-700">Tier 1: High Stockout Risk</span>
              <span className="font-mono tabular-nums text-slate-900">
                {predictions.filter((p) => p.Risk_Tier === 1).length}
              </span>
            </div>
            <div className="flex justify-between">
              <span className="text-amber-700">Tier 2: High Overstock Risk</span>
              <span className="font-mono tabular-nums text-slate-900">
                {predictions.filter((p) => p.Risk_Tier === 2).length}
              </span>
            </div>
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-5">
          <p className="text-xs font-medium text-slate-500">Last Forecast Timestamp</p>
          <p className="mt-1.5 text-base font-semibold font-mono tabular-nums text-slate-900">
            {generatedAt || 'Not yet run'}
          </p>
          <p className="mt-1 text-xs text-slate-500">
            Persisted in <span className="font-mono">Predictive_Logs</span> ({predictions.length} records)
          </p>
        </div>
      </div>

      {/* Demand Trend Visualization */}
      <div className="bg-white border border-slate-200 rounded-xl p-6">
        <h3 className="text-base font-semibold text-slate-900 mb-1">
          Demand Trend &amp; Stock Buffer Comparison
        </h3>
        <p className="text-xs text-slate-500 mb-4">
          Current stock on hand compared against Random Forest weekly demand forecast and reorder threshold
        </p>
        <div className="h-72 w-full">
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={chartData} margin={{ top: 8, right: 12, left: 0, bottom: 24 }}>
              <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" />
              <XAxis
                dataKey="label"
                tick={{ fontSize: 10, fill: '#64748B' }}
                interval={0}
                angle={-15}
                textAnchor="end"
                height={56}
              />
              <YAxis tick={{ fontSize: 11, fill: '#64748B' }} />
              <Tooltip contentStyle={{ borderRadius: '8px', border: '1px solid #E2E8F0', fontSize: '12px' }} />
              <Legend wrapperStyle={{ fontSize: '12px' }} />
              <Bar dataKey="currentStock" name="Current Stock" fill="#1E3A8A" radius={[4, 4, 0, 0]} />
              <Bar dataKey="predictedDemand" name="Predicted Demand (wk)" fill="#2563EB" radius={[4, 4, 0, 0]} />
              <Bar dataKey="threshold" name="Reorder Threshold" fill="#94A3B8" radius={[4, 4, 0, 0]} />
            </BarChart>
          </ResponsiveContainer>
        </div>
      </div>

      {/* Filter Tabs & Predictions Table */}
      <div className="flex items-center justify-between flex-wrap gap-3">
        <div className="inline-flex p-1 bg-slate-100 rounded-lg">
          {[
            { id: 'all', label: `All (${predictions.length})` },
            { id: '1', label: `Tier 1 Stockout (${predictions.filter((p) => p.Risk_Tier === 1).length})` },
            { id: '2', label: `Tier 2 Overstock (${predictions.filter((p) => p.Risk_Tier === 2).length})` },
            { id: '0', label: `Tier 0 Normal (${predictions.filter((p) => p.Risk_Tier === 0).length})` },
          ].map((tab) => (
            <button
              key={tab.id}
              onClick={() => setRiskFilter(tab.id as 'all' | '0' | '1' | '2')}
              className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                riskFilter === tab.id ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>
      </div>

      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="bg-slate-50 border-b border-slate-200 text-xs font-medium text-slate-600">
                <th className="py-3 px-4">Product</th>
                <th className="py-3 px-4">Warehouse</th>
                <th className="py-3 px-4 text-right">Current Stock</th>
                <th className="py-3 px-4 text-right">Predicted Demand</th>
                <th className="py-3 px-4">Risk Classification</th>
                <th className="py-3 px-4">Smart Recommendation</th>
                <th className="py-3 px-4 text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-sm">
              {loading ? (
                <tr>
                  <td colSpan={7} className="py-10 text-center text-slate-500">
                    Loading forecast logs...
                  </td>
                </tr>
              ) : (
                filtered.map((p) => (
                  <tr key={p.Log_ID} className="hover:bg-slate-50">
                    <td className="py-3 px-4">
                      <div className="font-medium text-slate-900">{p.Product_Name}</div>
                      <div className="text-xs text-slate-500">Threshold {p.Reorder_Threshold}</div>
                    </td>
                    <td className="py-3 px-4 text-slate-700">{p.Warehouse_Location}</td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums font-semibold text-slate-900">
                      {p.Current_Stock}
                    </td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums font-semibold text-blue-700">
                      {p.Predicted_Demand} / wk
                    </td>
                    <td className="py-3 px-4 text-xs font-medium">
                      {p.Risk_Tier === 1 ? (
                        <span className="inline-block px-2.5 py-1 rounded bg-red-50 text-red-700 border border-red-200">
                          Tier 1: High Stockout Risk
                        </span>
                      ) : p.Risk_Tier === 2 ? (
                        <span className="inline-block px-2.5 py-1 rounded bg-amber-50 text-amber-700 border border-amber-200">
                          Tier 2: High Overstock Risk
                        </span>
                      ) : (
                        <span className="inline-block px-2.5 py-1 rounded bg-emerald-50 text-emerald-700 border border-emerald-200">
                          Tier 0: Normal
                        </span>
                      )}
                    </td>
                    <td className="py-3 px-4 text-xs text-slate-700 max-w-xs">{p.Recommended_Action}</td>
                    <td className="py-3 px-4 text-right">
                      {p.Risk_Tier === 1 ? (
                        <button
                          onClick={() => handleQuickReorder(p)}
                          className="px-3 py-1.5 text-xs font-medium text-white bg-blue-600 hover:bg-blue-700 rounded-lg transition-colors whitespace-nowrap"
                        >
                          Replenish Now
                        </button>
                      ) : (
                        <span className="inline-flex items-center gap-1 text-xs text-slate-400">
                          <CheckCircle2 className="w-3.5 h-3.5" />
                          <span>Monitored</span>
                        </span>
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
