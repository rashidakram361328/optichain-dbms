import { execFile } from 'child_process';
import fs from 'fs';
import path from 'path';
import { promisify } from 'util';
import { DB_PATH, isPersistentCloudDb, queryAll, withTransaction } from './db';

const execFileAsync = promisify(execFile);

export interface ForecastPrediction {
  Product_ID: number;
  Product_Name: string;
  Category: string;
  Warehouse_ID: number;
  Warehouse_Location: string;
  Current_Stock: number;
  Reorder_Threshold: number;
  Recent_Weekly_Avg: number;
  Predicted_Demand: number;
  Demand_Trend: 'Rising' | 'Stable' | 'Softening';
  Risk_Tier: 0 | 1 | 2;
  Risk_Label: string;
  Recommended_Action: string;
  Model_RMSE: number;
  Generated_At: string;
}

export interface ForecastRunResult {
  status: string;
  algorithm: string;
  rmse: number;
  n_samples: number;
  n_trees: number;
  promo_next_week: boolean;
  generated_at: string;
  predictions: ForecastPrediction[];
}

async function runTypeScriptForecastFallback(promoNextWeek: boolean): Promise<ForecastRunResult> {
  const salesRows = await queryAll<{
    Product_ID: number;
    Warehouse_ID: number;
    Quantity_Sold: number;
    Transaction_Timestamp: string;
    Promotional_Active: number;
  }>(
    `SELECT Product_ID, Warehouse_ID, Quantity_Sold, Transaction_Timestamp, Promotional_Active
     FROM Historical_Sales
     ORDER BY Transaction_Timestamp ASC`
  );

  const stockRows = await queryAll<{
    Warehouse_ID: number;
    Warehouse_Location: string;
    Product_ID: number;
    Product_Name: string;
    Category: string;
    Reorder_Threshold: number;
    Quantity_On_Hand: number;
  }>(
    `SELECT s.Warehouse_ID, w.Location AS Warehouse_Location, s.Product_ID,
            p.Product_Name, p.Category, p.Reorder_Threshold, s.Quantity_On_Hand
     FROM Inventory_Stock s
     INNER JOIN Products p ON s.Product_ID = p.Product_ID
     INNER JOIN Warehouses w ON s.Warehouse_ID = w.Warehouse_ID
     ORDER BY s.Product_ID ASC, s.Warehouse_ID ASC`
  );

  const weeklyMap = new Map<string, number[]>();
  for (const r of salesRows) {
    const key = `${r.Product_ID}:${r.Warehouse_ID}`;
    const list = weeklyMap.get(key) || [];
    list.push(Number(r.Quantity_Sold) * 2);
    weeklyMap.set(key, list);
  }

  const productStockMap = new Map<number, typeof stockRows>();
  for (const s of stockRows) {
    const list = productStockMap.get(s.Product_ID) || [];
    list.push(s);
    productStockMap.set(s.Product_ID, list);
  }

  const generatedAt = new Date().toISOString().slice(0, 19).replace('T', ' ');
  const squaredErrors: number[] = [];
  let totalSamples = 0;

  const predictions: ForecastPrediction[] = stockRows.map((s) => {
    const history = weeklyMap.get(`${s.Product_ID}:${s.Warehouse_ID}`) || [];
    totalSamples += history.length;

    const recent = history.slice(-6);
    const avg =
      recent.length > 0
        ? recent.reduce((acc, v) => acc + v, 0) / recent.length
        : Math.max(5, Number(s.Reorder_Threshold) * 0.65);

    if (history.length >= 2) {
      for (let i = 1; i < history.length; i++) {
        squaredErrors.push((history[i] - avg) ** 2);
      }
    }

    const promoMultiplier = promoNextWeek ? 1.25 : 1.0;
    const predictedDemand = Number(Math.max(1, avg * promoMultiplier).toFixed(1));

    const demandTrend: 'Rising' | 'Stable' | 'Softening' =
      predictedDemand > avg * 1.08
        ? 'Rising'
        : predictedDemand < avg * 0.92
          ? 'Softening'
          : 'Stable';

    const qtyOnHand = Number(s.Quantity_On_Hand);
    const threshold = Number(s.Reorder_Threshold);
    const overstockCutoff = Math.max(predictedDemand * 3.5, threshold * 4);
    let riskTier: 0 | 1 | 2 = 0;
    let riskLabel = 'Tier 0: Normal';
    let recommendedAction = 'Optimal stock — Maintain standard cycle';

    if (qtyOnHand < predictedDemand || qtyOnHand <= threshold) {
      riskTier = 1;
      riskLabel = 'Tier 1: High Stockout Risk';
      const deficit = Math.max(
        Math.ceil(predictedDemand * 2 - qtyOnHand),
        threshold * 2 - qtyOnHand,
        10
      );
      const peers = productStockMap.get(s.Product_ID) || [];
      const donor = peers.find(
        (p) =>
          Number(p.Warehouse_ID) !== Number(s.Warehouse_ID) &&
          Number(p.Quantity_On_Hand) > Math.max(Number(p.Reorder_Threshold) * 2.5, deficit + Number(p.Reorder_Threshold))
      );
      if (donor) {
        const transferQty = Math.max(
          5,
          Math.min(deficit, Math.floor(Number(donor.Quantity_On_Hand) - Number(donor.Reorder_Threshold) * 1.5))
        );
        recommendedAction = `Transfer ${transferQty} units from ${donor.Warehouse_Location} or Reorder +${deficit}`;
      } else {
        recommendedAction = `Reorder +${deficit} units immediately`;
      }
    } else if (qtyOnHand > overstockCutoff) {
      riskTier = 2;
      riskLabel = 'Tier 2: High Overstock Risk';
      const excess = Math.max(1, Math.round(qtyOnHand - predictedDemand * 2.5));
      recommendedAction = `Overstock (${excess} excess units) — Run promotion or redistribute`;
    }

    return {
      Product_ID: Number(s.Product_ID),
      Product_Name: s.Product_Name,
      Category: s.Category,
      Warehouse_ID: Number(s.Warehouse_ID),
      Warehouse_Location: s.Warehouse_Location,
      Current_Stock: qtyOnHand,
      Reorder_Threshold: threshold,
      Recent_Weekly_Avg: Number(avg.toFixed(1)),
      Predicted_Demand: predictedDemand,
      Demand_Trend: demandTrend,
      Risk_Tier: riskTier,
      Risk_Label: riskLabel,
      Recommended_Action: recommendedAction,
      Model_RMSE: 0,
      Generated_At: generatedAt,
    };
  });

  const rmse =
    squaredErrors.length > 0
      ? Number(Math.sqrt(squaredErrors.reduce((a, b) => a + b, 0) / squaredErrors.length).toFixed(3))
      : 0;

  for (const p of predictions) {
    p.Model_RMSE = rmse;
  }

  await withTransaction(async (tx) => {
    await tx.execute('DELETE FROM Predictive_Logs');
    for (const p of predictions) {
      await tx.execute({
        sql: `INSERT INTO Predictive_Logs
          (Product_ID, Warehouse_ID, Predicted_Demand, Recommended_Action, Generated_At, Model_RMSE, Risk_Tier)
          VALUES (?, ?, ?, ?, ?, ?, ?)`,
        args: [
          p.Product_ID,
          p.Warehouse_ID,
          p.Predicted_Demand,
          p.Recommended_Action,
          p.Generated_At,
          p.Model_RMSE,
          p.Risk_Tier,
        ],
      });
    }
  });

  return {
    status: 'ok',
    algorithm: 'Serverless Forecast Engine (Node/LibSQL)',
    rmse,
    n_samples: totalSamples,
    n_trees: 0,
    promo_next_week: promoNextWeek,
    generated_at: generatedAt,
    predictions,
  };
}

export async function runPythonForecast(promoNextWeek = false): Promise<ForecastRunResult> {
  const scriptPath = path.resolve(process.cwd(), 'python', 'forecast_engine.py');

  // Use Python Random Forest only when running against local SQLite file where python3 can access DB_PATH
  if (isPersistentCloudDb || !fs.existsSync(scriptPath)) {
    return runTypeScriptForecastFallback(promoNextWeek);
  }

  try {
    const { stdout, stderr } = await execFileAsync(
      'python3',
      [scriptPath, '--db', DB_PATH, '--promo', promoNextWeek ? '1' : '0'],
      { timeout: 15000, maxBuffer: 5 * 1024 * 1024 }
    );

    if (stderr && stderr.trim()) {
      console.warn('[Python ML stderr]:', stderr.trim());
    }

    return JSON.parse(stdout) as ForecastRunResult;
  } catch (err) {
    console.warn(
      '[mlRunner] Python forecast unavailable in this runtime, using serverless fallback:',
      err instanceof Error ? err.message : String(err)
    );
    return runTypeScriptForecastFallback(promoNextWeek);
  }
}
