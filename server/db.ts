import { createClient, Client, InArgs, Transaction } from '@libsql/client';
import crypto from 'crypto';
import path from 'path';

const isVercel = Boolean(process.env.VERCEL || process.env.VERCEL_ENV);
const tursoUrl = process.env.TURSO_DATABASE_URL?.trim();
const tursoAuthToken = process.env.TURSO_AUTH_TOKEN?.trim();

export const isPersistentCloudDb = Boolean(tursoUrl);
export const DB_PATH = isVercel
  ? path.join('/tmp', 'optichain.db')
  : path.resolve(process.cwd(), 'optichain.db');

export const dbUrl = tursoUrl || `file:${DB_PATH}`;

export const db: Client = createClient(
  tursoUrl
    ? {
        url: tursoUrl,
        authToken: tursoAuthToken,
      }
    : {
        url: dbUrl,
      }
);

export async function queryAll<T = Record<string, unknown>>(
  sql: string,
  args: InArgs = []
): Promise<T[]> {
  const res = await db.execute({ sql, args });
  return res.rows as unknown as T[];
}

export async function queryOne<T = Record<string, unknown>>(
  sql: string,
  args: InArgs = []
): Promise<T | undefined> {
  const res = await db.execute({ sql, args });
  return (res.rows[0] as unknown as T) ?? undefined;
}

export async function executeSql(
  sql: string,
  args: InArgs = []
): Promise<{ lastInsertRowid: number; rowsAffected: number }> {
  const res = await db.execute({ sql, args });
  return {
    lastInsertRowid: Number(res.lastInsertRowid ?? 0),
    rowsAffected: res.rowsAffected ?? 0,
  };
}

export async function withTransaction<T>(
  fn: (tx: Transaction) => Promise<T>
): Promise<T> {
  const tx = await db.transaction('write');
  try {
    const result = await fn(tx);
    await tx.commit();
    return result;
  } catch (err) {
    try {
      await tx.rollback();
    } catch {
      // ignore rollback error if already closed
    }
    throw err;
  }
}

export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

export function verifyPassword(password: string, storedHash: string): boolean {
  const parts = storedHash.split(':');
  if (parts.length !== 2) return false;
  const [salt, expectedHex] = parts;
  const derived = crypto.scryptSync(password, salt, 64);
  const expected = Buffer.from(expectedHex, 'hex');
  if (derived.length !== expected.length) return false;
  return crypto.timingSafeEqual(derived, expected);
}

export async function initializeDatabase(): Promise<void> {
  await db.execute('PRAGMA foreign_keys = ON');

  const statements = [
    `CREATE TABLE IF NOT EXISTS Users (
      User_ID INTEGER PRIMARY KEY AUTOINCREMENT,
      Full_Name TEXT NOT NULL,
      Email TEXT NOT NULL UNIQUE,
      Password_Hash TEXT NOT NULL,
      Role TEXT NOT NULL CHECK (Role IN ('Admin', 'Inventory Manager', 'Cashier')),
      Created_At TEXT NOT NULL DEFAULT (datetime('now'))
    )`,
    `CREATE TABLE IF NOT EXISTS Warehouses (
      Warehouse_ID INTEGER PRIMARY KEY AUTOINCREMENT,
      Location TEXT NOT NULL UNIQUE,
      Max_Capacity_M3 REAL NOT NULL CHECK (Max_Capacity_M3 > 0)
    )`,
    `CREATE TABLE IF NOT EXISTS Products (
      Product_ID INTEGER PRIMARY KEY AUTOINCREMENT,
      Product_Name TEXT NOT NULL,
      Category TEXT NOT NULL,
      Unit_Cost REAL NOT NULL CHECK (Unit_Cost >= 0),
      Base_Price REAL NOT NULL CHECK (Base_Price >= 0),
      Reorder_Threshold INTEGER NOT NULL CHECK (Reorder_Threshold >= 0)
    )`,
    `CREATE TABLE IF NOT EXISTS Inventory_Stock (
      Stock_ID INTEGER PRIMARY KEY AUTOINCREMENT,
      Warehouse_ID INTEGER NOT NULL,
      Product_ID INTEGER NOT NULL,
      Quantity_On_Hand INTEGER NOT NULL CHECK (Quantity_On_Hand >= 0),
      Last_Updated TEXT NOT NULL DEFAULT (datetime('now')),
      Batch_Code TEXT,
      Expiry_Date TEXT,
      UNIQUE (Warehouse_ID, Product_ID),
      FOREIGN KEY (Warehouse_ID) REFERENCES Warehouses(Warehouse_ID) ON DELETE RESTRICT ON UPDATE CASCADE,
      FOREIGN KEY (Product_ID) REFERENCES Products(Product_ID) ON DELETE RESTRICT ON UPDATE CASCADE
    )`,
    `CREATE TABLE IF NOT EXISTS Historical_Sales (
      Sale_ID INTEGER PRIMARY KEY AUTOINCREMENT,
      Product_ID INTEGER NOT NULL,
      Warehouse_ID INTEGER NOT NULL,
      Quantity_Sold INTEGER NOT NULL CHECK (Quantity_Sold > 0),
      Total_Revenue REAL NOT NULL CHECK (Total_Revenue >= 0),
      Transaction_Timestamp TEXT NOT NULL DEFAULT (datetime('now')),
      Promotional_Active INTEGER NOT NULL DEFAULT 0 CHECK (Promotional_Active IN (0, 1)),
      FOREIGN KEY (Product_ID) REFERENCES Products(Product_ID) ON DELETE RESTRICT ON UPDATE CASCADE,
      FOREIGN KEY (Warehouse_ID) REFERENCES Warehouses(Warehouse_ID) ON DELETE RESTRICT ON UPDATE CASCADE
    )`,
    `CREATE TABLE IF NOT EXISTS Predictive_Logs (
      Log_ID INTEGER PRIMARY KEY AUTOINCREMENT,
      Product_ID INTEGER NOT NULL,
      Warehouse_ID INTEGER NOT NULL,
      Predicted_Demand REAL NOT NULL CHECK (Predicted_Demand >= 0),
      Recommended_Action TEXT NOT NULL,
      Generated_At TEXT NOT NULL DEFAULT (datetime('now')),
      Model_RMSE REAL,
      Risk_Tier INTEGER NOT NULL DEFAULT 0 CHECK (Risk_Tier IN (0, 1, 2)),
      FOREIGN KEY (Product_ID) REFERENCES Products(Product_ID) ON DELETE RESTRICT ON UPDATE CASCADE,
      FOREIGN KEY (Warehouse_ID) REFERENCES Warehouses(Warehouse_ID) ON DELETE RESTRICT ON UPDATE CASCADE
    )`,
    `CREATE INDEX IF NOT EXISTS idx_sales_prod_wh_time ON Historical_Sales (Product_ID, Warehouse_ID, Transaction_Timestamp)`,
    `CREATE INDEX IF NOT EXISTS idx_logs_generated ON Predictive_Logs (Generated_At)`,
  ];

  for (const stmt of statements) {
    await db.execute(stmt);
  }

  await seedDemonstrationData();
}

async function seedDemonstrationData(): Promise<void> {
  const row = await queryOne<{ cnt: number }>('SELECT COUNT(*) as cnt FROM Warehouses');
  if ((row?.cnt ?? 0) > 0) {
    return;
  }

  await withTransaction(async (tx) => {
    const check = await tx.execute('SELECT COUNT(*) as cnt FROM Warehouses');
    if (Number((check.rows[0] as unknown as { cnt: number })?.cnt ?? 0) > 0) {
      return;
    }

    const warehouses: Array<[number, string, number]> = [
      [1, 'Multan Central Hub', 4500],
      [2, 'Lahore Distribution Center', 6200],
      [3, 'Karachi Port Depot', 8000],
      [4, 'Islamabad North Facility', 3800],
    ];
    for (const w of warehouses) {
      await tx.execute({
        sql: 'INSERT INTO Warehouses (Warehouse_ID, Location, Max_Capacity_M3) VALUES (?, ?, ?)',
        args: w,
      });
    }

    const products: Array<[number, string, string, number, number, number]> = [
      [1, 'Smart Barcode Scanner X2', 'Electronics', 42.0, 68.0, 35],
      [2, 'Industrial Thermal Printer', 'Hardware', 115.0, 179.0, 20],
      [3, 'Amoxicillin 500mg Box (100ct)', 'Pharmaceuticals', 14.5, 24.0, 60],
      [4, 'Insulin Cold-Pack Vial', 'Pharmaceuticals', 28.0, 46.5, 40],
      [5, 'Basmati Export Grade 25kg', 'Packaged Foods', 18.0, 29.5, 80],
      [6, 'Ultra-Clean Solar Inverter 5kW', 'Energy', 310.0, 465.0, 15],
      [7, 'CNC Steel Bearing Kit', 'Industrial', 22.0, 38.0, 50],
      [8, 'N95 Respirator Carton (200ct)', 'Medical Supplies', 32.0, 54.0, 45],
      [9, 'Enterprise Wi-Fi 6 Access Point', 'Electronics', 88.0, 139.0, 25],
      [10, 'Cold-Pressed Olive Oil 5L', 'Packaged Foods', 24.0, 39.0, 50],
      [11, 'Hydraulic Valve Assembly V4', 'Industrial', 64.0, 105.0, 18],
      [12, 'Vitamin D3 + Zinc Pack (60ct)', 'Pharmaceuticals', 7.5, 14.5, 70],
    ];
    for (const p of products) {
      await tx.execute({
        sql: 'INSERT INTO Products (Product_ID, Product_Name, Category, Unit_Cost, Base_Price, Reorder_Threshold) VALUES (?, ?, ?, ?, ?, ?)',
        args: p,
      });
    }

    const stockRows: Array<[number, number, number, string, string | null, string | null]> = [
      [1, 1, 14, '2026-12-15 09:20:00', 'ELC-2609', null],
      [1, 2, 34, '2026-12-14 14:10:00', 'HRD-2610', null],
      [1, 3, 28, '2026-12-15 11:05:00', 'AMX-2026-A', '2027-01-10'],
      [1, 4, 58, '2026-12-15 08:45:00', 'INS-2611-C', '2027-02-05'],
      [1, 5, 145, '2026-12-13 16:30:00', 'BAS-2608', '2027-08-20'],
      [1, 6, 9, '2026-12-15 10:15:00', 'SLR-2611', null],
      [1, 7, 112, '2026-12-12 12:00:00', 'IND-2607', null],
      [1, 12, 42, '2026-12-14 17:40:00', 'VIT-2605', '2027-01-18'],
      [2, 1, 195, '2026-12-15 10:00:00', 'ELC-2611', null],
      [2, 2, 118, '2026-12-14 09:30:00', 'HRD-2611', null],
      [2, 3, 210, '2026-12-15 07:50:00', 'AMX-2611-B', '2027-09-15'],
      [2, 5, 42, '2026-12-15 12:15:00', 'BAS-2610', '2027-06-30'],
      [2, 6, 48, '2026-12-14 15:20:00', 'SLR-2610', null],
      [2, 9, 18, '2026-12-15 13:10:00', 'WIF-2611', null],
      [2, 10, 165, '2026-12-11 11:45:00', 'OLV-2609', '2027-03-01'],
      [3, 4, 16, '2026-12-15 09:10:00', 'INS-2612', '2027-01-25'],
      [3, 5, 340, '2026-12-14 18:00:00', 'BAS-2611', '2027-11-30'],
      [3, 7, 290, '2026-12-13 10:25:00', 'IND-2609', null],
      [3, 8, 420, '2026-12-10 09:00:00', 'N95-2512', '2027-01-08'],
      [3, 9, 130, '2026-12-14 16:45:00', 'WIF-2610', null],
      [3, 11, 11, '2026-12-15 14:20:00', 'HYD-2611', null],
      [4, 2, 14, '2026-12-15 08:30:00', 'HRD-2609', null],
      [4, 6, 29, '2026-12-14 11:20:00', 'SLR-2611', null],
      [4, 8, 26, '2026-12-15 15:05:00', 'N95-2610', '2027-07-14'],
      [4, 10, 29, '2026-12-15 11:50:00', 'OLV-2611', '2027-04-12'],
      [4, 11, 74, '2026-12-13 13:15:00', 'HYD-2610', null],
      [4, 12, 260, '2026-12-12 15:45:00', 'VIT-2611', '2027-10-15'],
    ];

    for (const s of stockRows) {
      await tx.execute({
        sql: `INSERT INTO Inventory_Stock
          (Warehouse_ID, Product_ID, Quantity_On_Hand, Last_Updated, Batch_Code, Expiry_Date)
          VALUES (?, ?, ?, ?, ?, ?)`,
        args: s,
      });
    }

    const priceMap = new Map<number, number>();
    for (const p of products) priceMap.set(p[0], p[4]);

    const demandPairs: Array<[number, number, number]> = [
      [1, 1, 22], [1, 2, 11], [1, 3, 44], [1, 4, 24], [1, 5, 52], [1, 6, 10], [1, 7, 20], [1, 12, 38],
      [2, 1, 28], [2, 2, 12], [2, 3, 48], [2, 5, 62], [2, 6, 11], [2, 9, 19], [2, 10, 26],
      [3, 4, 21], [3, 5, 55], [3, 7, 18], [3, 8, 16], [3, 9, 22], [3, 11, 14],
      [4, 2, 14], [4, 6, 9], [4, 8, 30], [4, 10, 32], [4, 11, 10], [4, 12, 28],
    ];

    const anchorDate = new Date('2026-12-15T12:00:00Z');
    const saleBatch: Array<{ sql: string; args: InArgs }> = [];
    const insertSaleSql = `INSERT INTO Historical_Sales
      (Product_ID, Warehouse_ID, Quantity_Sold, Total_Revenue, Transaction_Timestamp, Promotional_Active)
      VALUES (?, ?, ?, ?, ?, ?)`;

    for (let weekOffset = 13; weekOffset >= 0; weekOffset--) {
      for (let idx = 0; idx < demandPairs.length; idx++) {
        const [whId, prodId, baseWeekly] = demandPairs[idx];
        const promo = (weekOffset + prodId + whId) % 5 === 0 ? 1 : 0;
        const seasonalWave = 1 + 0.14 * Math.sin(((13 - weekOffset) + prodId) * 0.7);
        const trendFactor = 1 + (13 - weekOffset) * 0.012;
        const promoBoost = promo === 1 ? 1.45 : 1.0;
        const jitter = 0.9 + ((weekOffset * 17 + prodId * 31 + whId * 13) % 21) / 100;
        const totalWeekQty = Math.max(2, Math.round(baseWeekly * seasonalWave * trendFactor * promoBoost * jitter));

        const q1 = Math.max(1, Math.round(totalWeekQty * 0.55));
        const q2 = Math.max(1, totalWeekQty - q1);
        const unitPrice = priceMap.get(prodId) ?? 25;

        const d1 = new Date(anchorDate.getTime() - (weekOffset * 7 + 3) * 86400000);
        d1.setUTCHours(9 + (idx % 8), (idx * 7) % 60, 0, 0);
        saleBatch.push({
          sql: insertSaleSql,
          args: [
            prodId,
            whId,
            q1,
            Number((q1 * unitPrice * (promo ? 0.92 : 1)).toFixed(2)),
            d1.toISOString().slice(0, 19).replace('T', ' '),
            promo,
          ],
        });

        const d2 = new Date(anchorDate.getTime() - weekOffset * 7 * 86400000);
        d2.setUTCHours(11 + (idx % 6), (idx * 11) % 60, 0, 0);
        saleBatch.push({
          sql: insertSaleSql,
          args: [
            prodId,
            whId,
            q2,
            Number((q2 * unitPrice * (promo ? 0.92 : 1)).toFixed(2)),
            d2.toISOString().slice(0, 19).replace('T', ' '),
            promo,
          ],
        });
      }
    }

    for (const item of saleBatch) {
      await tx.execute(item);
    }
  });
}
