import { execFile } from 'child_process';
import path from 'path';
import { promisify } from 'util';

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

export async function runPythonForecast(promoNextWeek = false): Promise<ForecastRunResult> {
  const scriptPath = path.resolve(process.cwd(), 'python', 'forecast_engine.py');
  const dbPath = path.resolve(process.cwd(), 'optichain.db');

  const { stdout, stderr } = await execFileAsync(
    'python3',
    [scriptPath, '--db', dbPath, '--promo', promoNextWeek ? '1' : '0'],
    { timeout: 15000, maxBuffer: 5 * 1024 * 1024 }
  );

  if (stderr && stderr.trim()) {
    console.warn('[Python ML stderr]:', stderr.trim());
  }

  return JSON.parse(stdout) as ForecastRunResult;
}
