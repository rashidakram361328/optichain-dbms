import express, { Request, Response, NextFunction } from 'express';
import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import { createServer as createViteServer } from 'vite';
import { db, initializeDatabase, hashPassword, verifyPassword } from './server/db.ts';
import { runPythonForecast } from './server/mlRunner.ts';

type UserRole = 'Admin' | 'Inventory Manager' | 'Cashier';

interface AuthUser {
  userId: number;
  fullName: string;
  email: string;
  role: UserRole;
}

interface AuthenticatedRequest extends Request {
  user?: AuthUser;
}

const SESSION_SECRET = process.env.SESSION_SECRET || crypto.randomBytes(32).toString('hex');
const TOKEN_TTL_MS = 12 * 60 * 60 * 1000;

function signToken(payload: AuthUser): string {
  const body = {
    ...payload,
    exp: Date.now() + TOKEN_TTL_MS,
  };
  const encoded = Buffer.from(JSON.stringify(body), 'utf8').toString('base64url');
  const sig = crypto.createHmac('sha256', SESSION_SECRET).update(encoded).digest('base64url');
  return `${encoded}.${sig}`;
}

function verifyToken(token: string): AuthUser | null {
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [encoded, sig] = parts;
  const expectedSig = crypto.createHmac('sha256', SESSION_SECRET).update(encoded).digest('base64url');
  const a = Buffer.from(sig);
  const b = Buffer.from(expectedSig);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;

  try {
    const parsed = JSON.parse(Buffer.from(encoded, 'base64url').toString('utf8')) as AuthUser & { exp: number };
    if (!parsed.exp || parsed.exp < Date.now()) return null;
    return {
      userId: parsed.userId,
      fullName: parsed.fullName,
      email: parsed.email,
      role: parsed.role,
    };
  } catch {
    return null;
  }
}

function authenticate(req: AuthenticatedRequest, res: Response, next: NextFunction): void {
  const header = req.headers.authorization;
  if (!header || !header.startsWith('Bearer ')) {
    res.status(401).json({ error: 'Authentication required. Please sign in.' });
    return;
  }
  const token = header.slice('Bearer '.length).trim();
  const decoded = verifyToken(token);
  if (!decoded) {
    res.status(401).json({ error: 'Session expired or invalid. Please sign in again.' });
    return;
  }

  // Verify user still exists and reflect up-to-date role from DB
  const dbUser = db
    .prepare('SELECT User_ID, Full_Name, Email, Role FROM Users WHERE User_ID = ?')
    .get(decoded.userId) as { User_ID: number; Full_Name: string; Email: string; Role: UserRole } | undefined;

  if (!dbUser) {
    res.status(401).json({ error: 'User account no longer exists.' });
    return;
  }

  req.user = {
    userId: dbUser.User_ID,
    fullName: dbUser.Full_Name,
    email: dbUser.Email,
    role: dbUser.Role,
  };
  next();
}

function requireRole(...allowedRoles: UserRole[]) {
  return (req: AuthenticatedRequest, res: Response, next: NextFunction): void => {
    if (!req.user) {
      res.status(401).json({ error: 'Authentication required.' });
      return;
    }
    if (!allowedRoles.includes(req.user.role)) {
      res.status(403).json({
        error: `Access denied: Role '${req.user.role}' does not have permission for this operation.`,
      });
      return;
    }
    next();
  };
}

function mapSqliteError(err: unknown): { status: number; message: string } {
  const msg = err instanceof Error ? err.message : String(err);
  if (msg.includes('FOREIGN KEY constraint failed')) {
    return {
      status: 409,
      message:
        'Foreign Key Integrity Violation: This record is referenced by existing Inventory, Sales, or Prediction rows and cannot be deleted.',
    };
  }
  if (msg.includes('UNIQUE constraint failed')) {
    return { status: 409, message: 'Duplicate record violates a UNIQUE database constraint.' };
  }
  if (msg.includes('CHECK constraint failed')) {
    return { status: 400, message: 'Data Integrity Violation: Value failed a SQL CHECK constraint (e.g., non-negative stock/price).' };
  }
  if (msg.includes('NOT NULL constraint failed')) {
    return { status: 400, message: 'Required field missing (SQL NOT NULL constraint).' };
  }
  return { status: 500, message: 'Database operation failed: ' + msg };
}

async function startServer() {
  initializeDatabase();

  // Populate initial Predictive_Logs on boot if empty using live Python Random Forest engine
  const predCount = (
    db.prepare('SELECT COUNT(*) as cnt FROM Predictive_Logs').get() as { cnt: number }
  ).cnt;
  if (predCount === 0) {
    try {
      await runPythonForecast(false);
    } catch (err) {
      console.error('Initial Python forecast failed:', err);
    }
  }

  const app = express();
  app.use(express.json({ limit: '1mb' }));

  // -------------------------------------------------------------------------
  // Health & Auth Routes
  // -------------------------------------------------------------------------
  app.get('/api/health', (_req, res) => {
    res.json({ status: 'ok', engine: 'SQLite + Express + Python 3.11 RandomForest' });
  });

  app.get('/api/auth/status', (_req, res) => {
    const row = db.prepare('SELECT COUNT(*) as cnt FROM Users').get() as { cnt: number };
    res.json({ needsSetup: row.cnt === 0 });
  });

  app.post('/api/auth/setup', (req, res) => {
    const existingCount = (db.prepare('SELECT COUNT(*) as cnt FROM Users').get() as { cnt: number }).cnt;
    if (existingCount > 0) {
      res.status(403).json({ error: 'Workspace has already been initialized. Please sign in.' });
      return;
    }

    const { fullName, email, password, createDemoRoles } = req.body as {
      fullName?: string;
      email?: string;
      password?: string;
      createDemoRoles?: boolean;
    };

    if (!fullName || !fullName.trim() || !email || !email.includes('@') || !password || password.length < 8) {
      res.status(400).json({ error: 'Full name, valid email, and password (at least 8 characters) are required.' });
      return;
    }

    const normalizedEmail = email.trim().toLowerCase();
    const adminHash = hashPassword(password);

    const setupTx = db.transaction(() => {
      // Double-check inside transaction for atomicity
      const countInside = (db.prepare('SELECT COUNT(*) as cnt FROM Users').get() as { cnt: number }).cnt;
      if (countInside > 0) {
        throw new Error('ALREADY_SETUP');
      }

      const insertUser = db.prepare(
        'INSERT INTO Users (Full_Name, Email, Password_Hash, Role) VALUES (?, ?, ?, ?)'
      );
      const info = insertUser.run(fullName.trim(), normalizedEmail, adminHash, 'Admin');
      const adminId = Number(info.lastInsertRowid);

      if (createDemoRoles) {
        insertUser.run(
          'Ayesha Siddiqui (Demo Manager)',
          'manager@optichain.edu.pk',
          hashPassword(password),
          'Inventory Manager'
        );
        insertUser.run(
          'Bilal Tariq (Demo Cashier)',
          'cashier@optichain.edu.pk',
          hashPassword(password),
          'Cashier'
        );
      }

      return adminId;
    });

    try {
      const adminId = setupTx();
      const user: AuthUser = {
        userId: adminId,
        fullName: fullName.trim(),
        email: normalizedEmail,
        role: 'Admin',
      };
      const token = signToken(user);
      res.status(201).json({ token, user });
    } catch (err) {
      if (err instanceof Error && err.message === 'ALREADY_SETUP') {
        res.status(403).json({ error: 'Workspace has already been initialized.' });
        return;
      }
      const mapped = mapSqliteError(err);
      res.status(mapped.status).json({ error: mapped.message });
    }
  });

  app.post('/api/auth/login', (req, res) => {
    const { email, password } = req.body as { email?: string; password?: string };
    if (!email || !password) {
      res.status(400).json({ error: 'Email and password are required.' });
      return;
    }
    const row = db
      .prepare('SELECT User_ID, Full_Name, Email, Password_Hash, Role FROM Users WHERE Email = ?')
      .get(email.trim().toLowerCase()) as
      | { User_ID: number; Full_Name: string; Email: string; Password_Hash: string; Role: UserRole }
      | undefined;

    if (!row || !verifyPassword(password, row.Password_Hash)) {
      res.status(401).json({ error: 'Invalid email or password.' });
      return;
    }

    const user: AuthUser = {
      userId: row.User_ID,
      fullName: row.Full_Name,
      email: row.Email,
      role: row.Role,
    };
    const token = signToken(user);
    res.json({ token, user });
  });

  app.get('/api/auth/me', authenticate, (req: AuthenticatedRequest, res) => {
    res.json({ user: req.user });
  });

  // -------------------------------------------------------------------------
  // Dashboard Overview (All authenticated roles; scoped safely)
  // -------------------------------------------------------------------------
  app.get('/api/dashboard', authenticate, (_req: AuthenticatedRequest, res) => {
    const kpis = db
      .prepare(
        `
        SELECT
          (SELECT COUNT(*) FROM Products) AS totalProducts,
          (SELECT COUNT(*) FROM Warehouses) AS totalWarehouses,
          (SELECT COALESCE(SUM(Quantity_On_Hand), 0) FROM Inventory_Stock) AS totalAvailableStock,
          (SELECT COALESCE(SUM(Total_Revenue), 0) FROM Historical_Sales) AS totalSalesRevenue,
          (SELECT COUNT(*) FROM Historical_Sales) AS totalSalesTransactions,
          (SELECT COUNT(*) FROM Inventory_Stock s INNER JOIN Products p ON s.Product_ID = p.Product_ID WHERE s.Quantity_On_Hand <= p.Reorder_Threshold) AS lowStockCount,
          (SELECT COALESCE(SUM(Predicted_Demand), 0) FROM Predictive_Logs) AS totalPredictedDemand,
          (SELECT Model_RMSE FROM Predictive_Logs ORDER BY Log_ID DESC LIMIT 1) AS latestRmse
      `
      )
      .get() as Record<string, number | null>;

    const salesTrend = db
      .prepare(
        `
        SELECT
          strftime('%Y-W%W', Transaction_Timestamp) AS week,
          SUM(Quantity_Sold) AS unitsSold,
          ROUND(SUM(Total_Revenue), 2) AS revenue,
          SUM(CASE WHEN Promotional_Active = 1 THEN Quantity_Sold ELSE 0 END) AS promoUnits
        FROM Historical_Sales
        GROUP BY strftime('%Y-W%W', Transaction_Timestamp)
        ORDER BY week ASC
      `
      )
      .all();

    const warehouseStockChart = db
      .prepare(
        `
        SELECT
          w.Warehouse_ID,
          w.Location,
          w.Max_Capacity_M3,
          COALESCE(SUM(s.Quantity_On_Hand), 0) AS totalUnits,
          ROUND(COALESCE(SUM(s.Quantity_On_Hand * p.Unit_Cost), 0), 2) AS stockValue
        FROM Warehouses w
        LEFT JOIN Inventory_Stock s ON w.Warehouse_ID = s.Warehouse_ID
        LEFT JOIN Products p ON s.Product_ID = p.Product_ID
        GROUP BY w.Warehouse_ID
        ORDER BY w.Warehouse_ID ASC
      `
      )
      .all();

    const demandForecastChart = db
      .prepare(
        `
        SELECT
          p.Product_Name AS productName,
          SUM(s.Quantity_On_Hand) AS currentStock,
          ROUND(SUM(pl.Predicted_Demand), 1) AS predictedDemand,
          MAX(pl.Risk_Tier) AS maxRiskTier
        FROM Predictive_Logs pl
        INNER JOIN Products p ON pl.Product_ID = p.Product_ID
        INNER JOIN Inventory_Stock s ON pl.Product_ID = s.Product_ID AND pl.Warehouse_ID = s.Warehouse_ID
        GROUP BY p.Product_ID
        ORDER BY predictedDemand DESC
        LIMIT 8
      `
      )
      .all();

    const riskCounts = db
      .prepare(
        `
        SELECT
          SUM(CASE WHEN Risk_Tier = 0 THEN 1 ELSE 0 END) AS tier0,
          SUM(CASE WHEN Risk_Tier = 1 THEN 1 ELSE 0 END) AS tier1,
          SUM(CASE WHEN Risk_Tier = 2 THEN 1 ELSE 0 END) AS tier2
        FROM Predictive_Logs
      `
      )
      .get() as { tier0: number | null; tier1: number | null; tier2: number | null };

    const recentSales = db
      .prepare(
        `
        SELECT
          hs.Sale_ID,
          p.Product_Name,
          w.Location AS Warehouse_Location,
          hs.Quantity_Sold,
          hs.Total_Revenue,
          hs.Transaction_Timestamp,
          hs.Promotional_Active
        FROM Historical_Sales hs
        INNER JOIN Products p ON hs.Product_ID = p.Product_ID
        INNER JOIN Warehouses w ON hs.Warehouse_ID = w.Warehouse_ID
        ORDER BY hs.Transaction_Timestamp DESC, hs.Sale_ID DESC
        LIMIT 8
      `
      )
      .all();

    const recentInventoryUpdates = db
      .prepare(
        `
        SELECT
          s.Stock_ID,
          p.Product_Name,
          w.Location AS Warehouse_Location,
          s.Quantity_On_Hand,
          p.Reorder_Threshold,
          s.Last_Updated
        FROM Inventory_Stock s
        INNER JOIN Products p ON s.Product_ID = p.Product_ID
        INNER JOIN Warehouses w ON s.Warehouse_ID = w.Warehouse_ID
        ORDER BY s.Last_Updated DESC, s.Stock_ID DESC
        LIMIT 8
      `
      )
      .all();

    const lowStockAlerts = db
      .prepare(
        `
        SELECT
          s.Stock_ID,
          p.Product_ID,
          p.Product_Name,
          w.Warehouse_ID,
          w.Location AS Warehouse_Location,
          s.Quantity_On_Hand,
          p.Reorder_Threshold,
          COALESCE(pl.Predicted_Demand, 0) AS Predicted_Demand,
          COALESCE(pl.Risk_Tier, 1) AS Risk_Tier
        FROM Inventory_Stock s
        INNER JOIN Products p ON s.Product_ID = p.Product_ID
        INNER JOIN Warehouses w ON s.Warehouse_ID = w.Warehouse_ID
        LEFT JOIN Predictive_Logs pl ON pl.Product_ID = s.Product_ID AND pl.Warehouse_ID = s.Warehouse_ID
        WHERE s.Quantity_On_Hand <= p.Reorder_Threshold OR pl.Risk_Tier = 1
        ORDER BY (s.Quantity_On_Hand - p.Reorder_Threshold) ASC
      `
      )
      .all();

    res.json({
      kpis,
      salesTrend,
      warehouseStockChart,
      demandForecastChart,
      riskSummary: {
        tier0: riskCounts?.tier0 ?? 0,
        tier1: riskCounts?.tier1 ?? 0,
        tier2: riskCounts?.tier2 ?? 0,
      },
      recentSales,
      recentInventoryUpdates,
      lowStockAlerts,
    });
  });

  // -------------------------------------------------------------------------
  // Products CRUD
  // -------------------------------------------------------------------------
  app.get('/api/products', authenticate, (req: AuthenticatedRequest, res) => {
    const search = String(req.query.search || '').trim();
    const category = String(req.query.category || '').trim();

    let sql = `
      SELECT
        p.*,
        COALESCE(SUM(s.Quantity_On_Hand), 0) AS Total_Stock
      FROM Products p
      LEFT JOIN Inventory_Stock s ON p.Product_ID = s.Product_ID
      WHERE 1=1
    `;
    const params: unknown[] = [];

    if (search) {
      sql += ' AND (p.Product_Name LIKE ? OR p.Category LIKE ?)';
      params.push(`%${search}%`, `%${search}%`);
    }
    if (category && category !== 'All') {
      sql += ' AND p.Category = ?';
      params.push(category);
    }

    sql += ' GROUP BY p.Product_ID ORDER BY p.Product_ID ASC';
    const rows = db.prepare(sql).all(...params);
    res.json(rows);
  });

  app.get('/api/products/:id', authenticate, (req, res) => {
    const id = Number(req.params.id);
    const product = db.prepare('SELECT * FROM Products WHERE Product_ID = ?').get(id);
    if (!product) {
      res.status(404).json({ error: 'Product not found.' });
      return;
    }
    const stockByWarehouse = db
      .prepare(
        `
        SELECT s.*, w.Location AS Warehouse_Location
        FROM Inventory_Stock s
        INNER JOIN Warehouses w ON s.Warehouse_ID = w.Warehouse_ID
        WHERE s.Product_ID = ?
      `
      )
      .all(id);
    res.json({ product, stockByWarehouse });
  });

  app.post('/api/products', authenticate, requireRole('Admin'), (req, res) => {
    const { Product_Name, Category, Unit_Cost, Base_Price, Reorder_Threshold } = req.body as {
      Product_Name?: string;
      Category?: string;
      Unit_Cost?: number;
      Base_Price?: number;
      Reorder_Threshold?: number;
    };

    if (!Product_Name?.trim() || !Category?.trim()) {
      res.status(400).json({ error: 'Product Name and Category are required.' });
      return;
    }

    try {
      const info = db
        .prepare(
          'INSERT INTO Products (Product_Name, Category, Unit_Cost, Base_Price, Reorder_Threshold) VALUES (?, ?, ?, ?, ?)'
        )
        .run(
          Product_Name.trim(),
          Category.trim(),
          Number(Unit_Cost),
          Number(Base_Price),
          Math.trunc(Number(Reorder_Threshold))
        );
      const created = db.prepare('SELECT * FROM Products WHERE Product_ID = ?').get(info.lastInsertRowid);
      res.status(201).json(created);
    } catch (err) {
      const mapped = mapSqliteError(err);
      res.status(mapped.status).json({ error: mapped.message });
    }
  });

  app.put('/api/products/:id', authenticate, requireRole('Admin'), (req, res) => {
    const id = Number(req.params.id);
    const { Product_Name, Category, Unit_Cost, Base_Price, Reorder_Threshold } = req.body as {
      Product_Name?: string;
      Category?: string;
      Unit_Cost?: number;
      Base_Price?: number;
      Reorder_Threshold?: number;
    };

    if (!Product_Name?.trim() || !Category?.trim()) {
      res.status(400).json({ error: 'Product Name and Category are required.' });
      return;
    }

    try {
      const info = db
        .prepare(
          `
          UPDATE Products
          SET Product_Name = ?, Category = ?, Unit_Cost = ?, Base_Price = ?, Reorder_Threshold = ?
          WHERE Product_ID = ?
        `
        )
        .run(
          Product_Name.trim(),
          Category.trim(),
          Number(Unit_Cost),
          Number(Base_Price),
          Math.trunc(Number(Reorder_Threshold)),
          id
        );
      if (info.changes === 0) {
        res.status(404).json({ error: 'Product not found.' });
        return;
      }
      const updated = db.prepare('SELECT * FROM Products WHERE Product_ID = ?').get(id);
      res.json(updated);
    } catch (err) {
      const mapped = mapSqliteError(err);
      res.status(mapped.status).json({ error: mapped.message });
    }
  });

  app.delete('/api/products/:id', authenticate, requireRole('Admin'), (req, res) => {
    const id = Number(req.params.id);
    try {
      const info = db.prepare('DELETE FROM Products WHERE Product_ID = ?').run(id);
      if (info.changes === 0) {
        res.status(404).json({ error: 'Product not found.' });
        return;
      }
      res.json({ deleted: true, Product_ID: id });
    } catch (err) {
      const mapped = mapSqliteError(err);
      res.status(mapped.status).json({ error: mapped.message });
    }
  });

  // -------------------------------------------------------------------------
  // Warehouses Management
  // -------------------------------------------------------------------------
  app.get('/api/warehouses', authenticate, (_req, res) => {
    const rows = db
      .prepare(
        `
        SELECT
          w.*,
          COUNT(DISTINCT s.Product_ID) AS Product_Count,
          COALESCE(SUM(s.Quantity_On_Hand), 0) AS Total_Units,
          ROUND(COALESCE(SUM(s.Quantity_On_Hand * p.Unit_Cost), 0), 2) AS Inventory_Value
        FROM Warehouses w
        LEFT JOIN Inventory_Stock s ON w.Warehouse_ID = s.Warehouse_ID
        LEFT JOIN Products p ON s.Product_ID = p.Product_ID
        GROUP BY w.Warehouse_ID
        ORDER BY w.Warehouse_ID ASC
      `
      )
      .all();
    res.json(rows);
  });

  app.get('/api/warehouses/:id/stock', authenticate, (req, res) => {
    const id = Number(req.params.id);
    const warehouse = db.prepare('SELECT * FROM Warehouses WHERE Warehouse_ID = ?').get(id);
    if (!warehouse) {
      res.status(404).json({ error: 'Warehouse not found.' });
      return;
    }
    const items = db
      .prepare(
        `
        SELECT s.*, p.Product_Name, p.Category, p.Unit_Cost, p.Base_Price, p.Reorder_Threshold
        FROM Inventory_Stock s
        INNER JOIN Products p ON s.Product_ID = p.Product_ID
        WHERE s.Warehouse_ID = ?
        ORDER BY p.Product_Name ASC
      `
      )
      .all(id);
    res.json({ warehouse, items });
  });

  app.post('/api/warehouses', authenticate, requireRole('Admin'), (req, res) => {
    const { Location, Max_Capacity_M3 } = req.body as { Location?: string; Max_Capacity_M3?: number };
    if (!Location?.trim() || !(Number(Max_Capacity_M3) > 0)) {
      res.status(400).json({ error: 'Location and positive Max Capacity (m3) are required.' });
      return;
    }
    try {
      const info = db
        .prepare('INSERT INTO Warehouses (Location, Max_Capacity_M3) VALUES (?, ?)')
        .run(Location.trim(), Number(Max_Capacity_M3));
      const created = db.prepare('SELECT * FROM Warehouses WHERE Warehouse_ID = ?').get(info.lastInsertRowid);
      res.status(201).json(created);
    } catch (err) {
      const mapped = mapSqliteError(err);
      res.status(mapped.status).json({ error: mapped.message });
    }
  });

  app.put('/api/warehouses/:id', authenticate, requireRole('Admin', 'Inventory Manager'), (req, res) => {
    const id = Number(req.params.id);
    const { Location, Max_Capacity_M3 } = req.body as { Location?: string; Max_Capacity_M3?: number };
    if (!Location?.trim() || !(Number(Max_Capacity_M3) > 0)) {
      res.status(400).json({ error: 'Location and positive Max Capacity (m3) are required.' });
      return;
    }
    try {
      const info = db
        .prepare('UPDATE Warehouses SET Location = ?, Max_Capacity_M3 = ? WHERE Warehouse_ID = ?')
        .run(Location.trim(), Number(Max_Capacity_M3), id);
      if (info.changes === 0) {
        res.status(404).json({ error: 'Warehouse not found.' });
        return;
      }
      const updated = db.prepare('SELECT * FROM Warehouses WHERE Warehouse_ID = ?').get(id);
      res.json(updated);
    } catch (err) {
      const mapped = mapSqliteError(err);
      res.status(mapped.status).json({ error: mapped.message });
    }
  });

  // -------------------------------------------------------------------------
  // Inventory Stock, Multi-Warehouse Transfers & Expiry Monitoring
  // -------------------------------------------------------------------------
  app.get('/api/inventory', authenticate, (req, res) => {
    const warehouseId = req.query.warehouseId ? Number(req.query.warehouseId) : null;
    const lowOnly = req.query.lowOnly === 'true';
    const search = String(req.query.search || '').trim();

    let sql = `
      SELECT
        s.Stock_ID,
        s.Warehouse_ID,
        w.Location AS Warehouse_Location,
        s.Product_ID,
        p.Product_Name,
        p.Category,
        p.Unit_Cost,
        p.Base_Price,
        p.Reorder_Threshold,
        s.Quantity_On_Hand,
        s.Last_Updated,
        s.Batch_Code,
        s.Expiry_Date,
        COALESCE(pl.Predicted_Demand, 0) AS Predicted_Demand,
        COALESCE(pl.Risk_Tier, CASE WHEN s.Quantity_On_Hand <= p.Reorder_Threshold THEN 1 ELSE 0 END) AS Risk_Tier,
        pl.Recommended_Action
      FROM Inventory_Stock s
      INNER JOIN Warehouses w ON s.Warehouse_ID = w.Warehouse_ID
      INNER JOIN Products p ON s.Product_ID = p.Product_ID
      LEFT JOIN Predictive_Logs pl ON pl.Product_ID = s.Product_ID AND pl.Warehouse_ID = s.Warehouse_ID
      WHERE 1=1
    `;
    const params: unknown[] = [];

    if (warehouseId) {
      sql += ' AND s.Warehouse_ID = ?';
      params.push(warehouseId);
    }
    if (lowOnly) {
      sql += ' AND s.Quantity_On_Hand <= p.Reorder_Threshold';
    }
    if (search) {
      sql += ' AND (p.Product_Name LIKE ? OR w.Location LIKE ? OR COALESCE(s.Batch_Code, \'\') LIKE ?)';
      params.push(`%${search}%`, `%${search}%`, `%${search}%`);
    }

    sql += ' ORDER BY s.Quantity_On_Hand <= p.Reorder_Threshold DESC, s.Last_Updated DESC';
    const rows = db.prepare(sql).all(...params);
    res.json(rows);
  });

  app.post('/api/inventory', authenticate, requireRole('Admin', 'Inventory Manager'), (req, res) => {
    const { Warehouse_ID, Product_ID, Quantity_On_Hand, Batch_Code, Expiry_Date } = req.body as {
      Warehouse_ID?: number;
      Product_ID?: number;
      Quantity_On_Hand?: number;
      Batch_Code?: string | null;
      Expiry_Date?: string | null;
    };

    const qty = Math.trunc(Number(Quantity_On_Hand));
    if (!Warehouse_ID || !Product_ID || Number.isNaN(qty) || qty < 0) {
      res.status(400).json({ error: 'Valid Warehouse, Product, and non-negative quantity are required.' });
      return;
    }

    try {
      const existing = db
        .prepare('SELECT Stock_ID, Quantity_On_Hand FROM Inventory_Stock WHERE Warehouse_ID = ? AND Product_ID = ?')
        .get(Number(Warehouse_ID), Number(Product_ID)) as { Stock_ID: number; Quantity_On_Hand: number } | undefined;

      const now = new Date().toISOString().slice(0, 19).replace('T', ' ');
      if (existing) {
        db.prepare(
          `
          UPDATE Inventory_Stock
          SET Quantity_On_Hand = Quantity_On_Hand + ?,
              Last_Updated = ?,
              Batch_Code = COALESCE(?, Batch_Code),
              Expiry_Date = COALESCE(?, Expiry_Date)
          WHERE Stock_ID = ?
        `
        ).run(qty, now, Batch_Code?.trim() || null, Expiry_Date?.trim() || null, existing.Stock_ID);
        const updated = db.prepare('SELECT * FROM Inventory_Stock WHERE Stock_ID = ?').get(existing.Stock_ID);
        res.json(updated);
      } else {
        const info = db
          .prepare(
            `
            INSERT INTO Inventory_Stock (Warehouse_ID, Product_ID, Quantity_On_Hand, Last_Updated, Batch_Code, Expiry_Date)
            VALUES (?, ?, ?, ?, ?, ?)
          `
          )
          .run(
            Number(Warehouse_ID),
            Number(Product_ID),
            qty,
            now,
            Batch_Code?.trim() || null,
            Expiry_Date?.trim() || null
          );
        const created = db.prepare('SELECT * FROM Inventory_Stock WHERE Stock_ID = ?').get(info.lastInsertRowid);
        res.status(201).json(created);
      }
    } catch (err) {
      const mapped = mapSqliteError(err);
      res.status(mapped.status).json({ error: mapped.message });
    }
  });

  app.put('/api/inventory/:id', authenticate, requireRole('Admin', 'Inventory Manager'), (req, res) => {
    const stockId = Number(req.params.id);
    const { Quantity_On_Hand, Batch_Code, Expiry_Date } = req.body as {
      Quantity_On_Hand?: number;
      Batch_Code?: string | null;
      Expiry_Date?: string | null;
    };

    const qty = Math.trunc(Number(Quantity_On_Hand));
    if (Number.isNaN(qty) || qty < 0) {
      res.status(400).json({ error: 'Quantity On Hand must be a non-negative integer.' });
      return;
    }

    const now = new Date().toISOString().slice(0, 19).replace('T', ' ');
    try {
      const info = db
        .prepare(
          `
          UPDATE Inventory_Stock
          SET Quantity_On_Hand = ?, Last_Updated = ?, Batch_Code = ?, Expiry_Date = ?
          WHERE Stock_ID = ?
        `
        )
        .run(qty, now, Batch_Code?.trim() || null, Expiry_Date?.trim() || null, stockId);
      if (info.changes === 0) {
        res.status(404).json({ error: 'Stock record not found.' });
        return;
      }
      const updated = db.prepare('SELECT * FROM Inventory_Stock WHERE Stock_ID = ?').get(stockId);
      res.json(updated);
    } catch (err) {
      const mapped = mapSqliteError(err);
      res.status(mapped.status).json({ error: mapped.message });
    }
  });

  app.get('/api/inventory/transfer-suggestions', authenticate, requireRole('Admin', 'Inventory Manager'), (_req, res) => {
    const suggestions = db
      .prepare(
        `
        SELECT
          low.Product_ID,
          p.Product_Name,
          p.Category,
          p.Reorder_Threshold,
          low.Warehouse_ID AS To_Warehouse_ID,
          w_to.Location AS To_Warehouse,
          low.Quantity_On_Hand AS To_Current_Qty,
          high.Warehouse_ID AS From_Warehouse_ID,
          w_from.Location AS From_Warehouse,
          high.Quantity_On_Hand AS From_Current_Qty,
          MIN(
            MAX(p.Reorder_Threshold * 2 - low.Quantity_On_Hand, 5),
            CAST((high.Quantity_On_Hand - p.Reorder_Threshold * 1.5) AS INTEGER)
          ) AS Suggested_Transfer_Qty
        FROM Inventory_Stock low
        INNER JOIN Inventory_Stock high ON low.Product_ID = high.Product_ID AND low.Warehouse_ID != high.Warehouse_ID
        INNER JOIN Products p ON low.Product_ID = p.Product_ID
        INNER JOIN Warehouses w_to ON low.Warehouse_ID = w_to.Warehouse_ID
        INNER JOIN Warehouses w_from ON high.Warehouse_ID = w_from.Warehouse_ID
        WHERE low.Quantity_On_Hand <= p.Reorder_Threshold
          AND high.Quantity_On_Hand >= p.Reorder_Threshold * 2.5
        ORDER BY Suggested_Transfer_Qty DESC
      `
      )
      .all();
    res.json(suggestions);
  });

  app.post('/api/inventory/transfer', authenticate, requireRole('Admin', 'Inventory Manager'), (req, res) => {
    const { productId, fromWarehouseId, toWarehouseId, quantity } = req.body as {
      productId?: number;
      fromWarehouseId?: number;
      toWarehouseId?: number;
      quantity?: number;
    };

    const qty = Math.trunc(Number(quantity));
    if (!productId || !fromWarehouseId || !toWarehouseId || fromWarehouseId === toWarehouseId || !(qty > 0)) {
      res.status(400).json({ error: 'Valid distinct source/destination warehouses, product, and positive quantity are required.' });
      return;
    }

    const transferTx = db.transaction(() => {
      const source = db
        .prepare('SELECT Stock_ID, Quantity_On_Hand FROM Inventory_Stock WHERE Warehouse_ID = ? AND Product_ID = ?')
        .get(Number(fromWarehouseId), Number(productId)) as { Stock_ID: number; Quantity_On_Hand: number } | undefined;

      if (!source || source.Quantity_On_Hand < qty) {
        throw new Error('INSUFFICIENT_SOURCE_STOCK');
      }

      const now = new Date().toISOString().slice(0, 19).replace('T', ' ');
      db.prepare('UPDATE Inventory_Stock SET Quantity_On_Hand = Quantity_On_Hand - ?, Last_Updated = ? WHERE Stock_ID = ?').run(
        qty,
        now,
        source.Stock_ID
      );

      const dest = db
        .prepare('SELECT Stock_ID FROM Inventory_Stock WHERE Warehouse_ID = ? AND Product_ID = ?')
        .get(Number(toWarehouseId), Number(productId)) as { Stock_ID: number } | undefined;

      if (dest) {
        db.prepare('UPDATE Inventory_Stock SET Quantity_On_Hand = Quantity_On_Hand + ?, Last_Updated = ? WHERE Stock_ID = ?').run(
          qty,
          now,
          dest.Stock_ID
        );
      } else {
        db.prepare(
          'INSERT INTO Inventory_Stock (Warehouse_ID, Product_ID, Quantity_On_Hand, Last_Updated) VALUES (?, ?, ?, ?)'
        ).run(Number(toWarehouseId), Number(productId), qty, now);
      }
    });

    try {
      transferTx();
      res.json({ transferred: true, quantity: qty });
    } catch (err) {
      if (err instanceof Error && err.message === 'INSUFFICIENT_SOURCE_STOCK') {
        res.status(400).json({ error: 'Source warehouse does not have enough stock to complete this transfer.' });
        return;
      }
      const mapped = mapSqliteError(err);
      res.status(mapped.status).json({ error: mapped.message });
    }
  });

  app.get('/api/inventory/expiry-alerts', authenticate, requireRole('Admin', 'Inventory Manager'), (_req, res) => {
    const rows = db
      .prepare(
        `
        SELECT
          s.Stock_ID,
          p.Product_ID,
          p.Product_Name,
          p.Category,
          w.Location AS Warehouse_Location,
          s.Quantity_On_Hand,
          s.Batch_Code,
          s.Expiry_Date,
          CAST(julianday(s.Expiry_Date) - julianday('2026-12-16') AS INTEGER) AS Days_To_Expiry,
          COALESCE(pl.Predicted_Demand, 0) AS Weekly_Demand
        FROM Inventory_Stock s
        INNER JOIN Products p ON s.Product_ID = p.Product_ID
        INNER JOIN Warehouses w ON s.Warehouse_ID = w.Warehouse_ID
        LEFT JOIN Predictive_Logs pl ON pl.Product_ID = s.Product_ID AND pl.Warehouse_ID = s.Warehouse_ID
        WHERE s.Expiry_Date IS NOT NULL OR s.Quantity_On_Hand > COALESCE(pl.Predicted_Demand, 20) * 4
        ORDER BY CASE WHEN s.Expiry_Date IS NULL THEN 1 ELSE 0 END, s.Expiry_Date ASC
      `
      )
      .all();
    res.json(rows);
  });

  // -------------------------------------------------------------------------
  // Sales Management & Atomic Stock Deduction
  // -------------------------------------------------------------------------
  app.get('/api/sales', authenticate, (req, res) => {
    const warehouseId = req.query.warehouseId ? Number(req.query.warehouseId) : null;
    const promoOnly = req.query.promoOnly === 'true';
    const search = String(req.query.search || '').trim();

    let sql = `
      SELECT
        hs.Sale_ID,
        hs.Product_ID,
        p.Product_Name,
        p.Category,
        p.Base_Price,
        hs.Warehouse_ID,
        w.Location AS Warehouse_Location,
        hs.Quantity_Sold,
        hs.Total_Revenue,
        hs.Transaction_Timestamp,
        hs.Promotional_Active
      FROM Historical_Sales hs
      INNER JOIN Products p ON hs.Product_ID = p.Product_ID
      INNER JOIN Warehouses w ON hs.Warehouse_ID = w.Warehouse_ID
      WHERE 1=1
    `;
    const params: unknown[] = [];

    if (warehouseId) {
      sql += ' AND hs.Warehouse_ID = ?';
      params.push(warehouseId);
    }
    if (promoOnly) {
      sql += ' AND hs.Promotional_Active = 1';
    }
    if (search) {
      sql += ' AND (p.Product_Name LIKE ? OR w.Location LIKE ?)';
      params.push(`%${search}%`, `%${search}%`);
    }

    sql += ' ORDER BY hs.Transaction_Timestamp DESC, hs.Sale_ID DESC LIMIT 150';
    res.json(db.prepare(sql).all(...params));
  });

  app.post('/api/sales', authenticate, requireRole('Admin', 'Inventory Manager', 'Cashier'), (req, res) => {
    const { Product_ID, Warehouse_ID, Quantity_Sold, Promotional_Active } = req.body as {
      Product_ID?: number;
      Warehouse_ID?: number;
      Quantity_Sold?: number;
      Promotional_Active?: boolean | number;
    };

    const qty = Math.trunc(Number(Quantity_Sold));
    const promo = Promotional_Active ? 1 : 0;
    if (!Product_ID || !Warehouse_ID || !(qty > 0)) {
      res.status(400).json({ error: 'Valid Product, Warehouse, and positive Quantity Sold are required.' });
      return;
    }

    const recordSaleTx = db.transaction(() => {
      const stock = db
        .prepare('SELECT Stock_ID, Quantity_On_Hand FROM Inventory_Stock WHERE Warehouse_ID = ? AND Product_ID = ?')
        .get(Number(Warehouse_ID), Number(Product_ID)) as { Stock_ID: number; Quantity_On_Hand: number } | undefined;

      if (!stock) {
        throw new Error('NO_STOCK_RECORD');
      }
      if (stock.Quantity_On_Hand < qty) {
        throw new Error(`INSUFFICIENT_STOCK:${stock.Quantity_On_Hand}`);
      }

      const product = db
        .prepare('SELECT Product_Name, Base_Price FROM Products WHERE Product_ID = ?')
        .get(Number(Product_ID)) as { Product_Name: string; Base_Price: number } | undefined;

      if (!product) {
        throw new Error('PRODUCT_NOT_FOUND');
      }

      const unitPrice = promo ? product.Base_Price * 0.92 : product.Base_Price;
      const totalRevenue = Number((unitPrice * qty).toFixed(2));
      const now = new Date().toISOString().slice(0, 19).replace('T', ' ');

      db.prepare('UPDATE Inventory_Stock SET Quantity_On_Hand = Quantity_On_Hand - ?, Last_Updated = ? WHERE Stock_ID = ?').run(
        qty,
        now,
        stock.Stock_ID
      );

      const insertInfo = db
        .prepare(
          `
          INSERT INTO Historical_Sales
            (Product_ID, Warehouse_ID, Quantity_Sold, Total_Revenue, Transaction_Timestamp, Promotional_Active)
          VALUES (?, ?, ?, ?, ?, ?)
        `
        )
        .run(Number(Product_ID), Number(Warehouse_ID), qty, totalRevenue, now, promo);

      return {
        Sale_ID: Number(insertInfo.lastInsertRowid),
        Total_Revenue: totalRevenue,
        Remaining_Stock: stock.Quantity_On_Hand - qty,
      };
    });

    try {
      const result = recordSaleTx();
      res.status(201).json(result);
    } catch (err) {
      if (err instanceof Error) {
        if (err.message === 'NO_STOCK_RECORD') {
          res.status(400).json({ error: 'This product is not stocked in the selected warehouse.' });
          return;
        }
        if (err.message.startsWith('INSUFFICIENT_STOCK:')) {
          const avail = err.message.split(':')[1];
          res.status(400).json({ error: `Insufficient stock in warehouse (only ${avail} units available).` });
          return;
        }
        if (err.message === 'PRODUCT_NOT_FOUND') {
          res.status(404).json({ error: 'Selected product does not exist.' });
          return;
        }
      }
      const mapped = mapSqliteError(err);
      res.status(mapped.status).json({ error: mapped.message });
    }
  });

  // -------------------------------------------------------------------------
  // Machine Learning Demand Prediction & Risk Classification
  // -------------------------------------------------------------------------
  app.get('/api/predictions', authenticate, requireRole('Admin', 'Inventory Manager'), (_req, res) => {
    const rows = db
      .prepare(
        `
        SELECT
          pl.Log_ID,
          pl.Product_ID,
          p.Product_Name,
          p.Category,
          p.Reorder_Threshold,
          pl.Warehouse_ID,
          w.Location AS Warehouse_Location,
          COALESCE(s.Quantity_On_Hand, 0) AS Current_Stock,
          pl.Predicted_Demand,
          pl.Recommended_Action,
          pl.Generated_At,
          pl.Model_RMSE,
          pl.Risk_Tier,
          CASE pl.Risk_Tier
            WHEN 1 THEN 'Tier 1: High Stockout Risk'
            WHEN 2 THEN 'Tier 2: High Overstock Risk'
            ELSE 'Tier 0: Normal'
          END AS Risk_Label
        FROM Predictive_Logs pl
        INNER JOIN Products p ON pl.Product_ID = p.Product_ID
        INNER JOIN Warehouses w ON pl.Warehouse_ID = w.Warehouse_ID
        LEFT JOIN Inventory_Stock s ON pl.Product_ID = s.Product_ID AND pl.Warehouse_ID = s.Warehouse_ID
        ORDER BY pl.Risk_Tier DESC, pl.Predicted_Demand DESC
      `
      )
      .all();

    const meta = db
      .prepare('SELECT Model_RMSE, Generated_At, COUNT(*) AS Count FROM Predictive_Logs')
      .get() as { Model_RMSE: number | null; Generated_At: string | null; Count: number };

    res.json({
      rmse: meta?.Model_RMSE ?? null,
      generatedAt: meta?.Generated_At ?? null,
      count: meta?.Count ?? 0,
      predictions: rows,
    });
  });

  app.post('/api/predictions/run', authenticate, requireRole('Admin', 'Inventory Manager'), async (req, res) => {
    try {
      const promoNextWeek = Boolean(req.body?.promoNextWeek);
      const output = await runPythonForecast(promoNextWeek);
      res.json(output);
    } catch (err) {
      res.status(500).json({
        error: 'Python Random Forest execution failed: ' + (err instanceof Error ? err.message : String(err)),
      });
    }
  });

  // -------------------------------------------------------------------------
  // Reports (7 Report Types)
  // -------------------------------------------------------------------------
  app.get('/api/reports/:type', authenticate, requireRole('Admin', 'Inventory Manager'), (req, res) => {
    const reportType = req.params.type;
    const warehouseId = req.query.warehouseId ? Number(req.query.warehouseId) : null;
    const category = String(req.query.category || '').trim();

    let rows: unknown[] = [];

    switch (reportType) {
      case 'product-inventory': {
        let sql = `
          SELECT p.Product_ID, p.Product_Name, p.Category, p.Unit_Cost, p.Base_Price, p.Reorder_Threshold,
                 COALESCE(SUM(s.Quantity_On_Hand), 0) AS Total_Quantity,
                 ROUND(COALESCE(SUM(s.Quantity_On_Hand * p.Unit_Cost), 0), 2) AS Inventory_Cost_Value
          FROM Products p
          LEFT JOIN Inventory_Stock s ON p.Product_ID = s.Product_ID
          WHERE 1=1
        `;
        const params: unknown[] = [];
        if (category && category !== 'All') {
          sql += ' AND p.Category = ?';
          params.push(category);
        }
        sql += ' GROUP BY p.Product_ID ORDER BY Total_Quantity ASC';
        rows = db.prepare(sql).all(...params);
        break;
      }
      case 'warehouse-stock': {
        let sql = `
          SELECT w.Warehouse_ID, w.Location, w.Max_Capacity_M3, p.Product_Name, p.Category,
                 s.Quantity_On_Hand, p.Reorder_Threshold, s.Batch_Code, s.Expiry_Date, s.Last_Updated
          FROM Inventory_Stock s
          INNER JOIN Warehouses w ON s.Warehouse_ID = w.Warehouse_ID
          INNER JOIN Products p ON s.Product_ID = p.Product_ID
          WHERE 1=1
        `;
        const params: unknown[] = [];
        if (warehouseId) {
          sql += ' AND w.Warehouse_ID = ?';
          params.push(warehouseId);
        }
        sql += ' ORDER BY w.Location ASC, p.Product_Name ASC';
        rows = db.prepare(sql).all(...params);
        break;
      }
      case 'sales-history': {
        let sql = `
          SELECT hs.Sale_ID, hs.Transaction_Timestamp, p.Product_Name, p.Category,
                 w.Location AS Warehouse_Location, hs.Quantity_Sold, hs.Total_Revenue,
                 CASE WHEN hs.Promotional_Active = 1 THEN 'Yes' ELSE 'No' END AS Promotional
          FROM Historical_Sales hs
          INNER JOIN Products p ON hs.Product_ID = p.Product_ID
          INNER JOIN Warehouses w ON hs.Warehouse_ID = w.Warehouse_ID
          WHERE 1=1
        `;
        const params: unknown[] = [];
        if (warehouseId) {
          sql += ' AND hs.Warehouse_ID = ?';
          params.push(warehouseId);
        }
        sql += ' ORDER BY hs.Transaction_Timestamp DESC LIMIT 300';
        rows = db.prepare(sql).all(...params);
        break;
      }
      case 'monthly-revenue': {
        let sql = `
          SELECT strftime('%Y-%m', hs.Transaction_Timestamp) AS Month,
                 w.Location AS Warehouse_Location,
                 COUNT(*) AS Transactions,
                 SUM(hs.Quantity_Sold) AS Total_Units_Sold,
                 ROUND(SUM(hs.Total_Revenue), 2) AS Total_Revenue
          FROM Historical_Sales hs
          INNER JOIN Warehouses w ON hs.Warehouse_ID = w.Warehouse_ID
          WHERE 1=1
        `;
        const params: unknown[] = [];
        if (warehouseId) {
          sql += ' AND hs.Warehouse_ID = ?';
          params.push(warehouseId);
        }
        sql += ' GROUP BY Month, w.Warehouse_ID ORDER BY Month DESC, Total_Revenue DESC';
        rows = db.prepare(sql).all(...params);
        break;
      }
      case 'low-stock': {
        let sql = `
          SELECT p.Product_ID, p.Product_Name, p.Category, w.Location AS Warehouse_Location,
                 s.Quantity_On_Hand, p.Reorder_Threshold,
                 (p.Reorder_Threshold - s.Quantity_On_Hand) AS Units_Below_Threshold,
                 s.Last_Updated
          FROM Inventory_Stock s
          INNER JOIN Products p ON s.Product_ID = p.Product_ID
          INNER JOIN Warehouses w ON s.Warehouse_ID = w.Warehouse_ID
          WHERE s.Quantity_On_Hand <= p.Reorder_Threshold
        `;
        const params: unknown[] = [];
        if (warehouseId) {
          sql += ' AND s.Warehouse_ID = ?';
          params.push(warehouseId);
        }
        sql += ' ORDER BY Units_Below_Threshold DESC';
        rows = db.prepare(sql).all(...params);
        break;
      }
      case 'demand-predictions': {
        let sql = `
          SELECT pl.Log_ID, p.Product_Name, p.Category, w.Location AS Warehouse_Location,
                 COALESCE(s.Quantity_On_Hand, 0) AS Current_Stock,
                 pl.Predicted_Demand, pl.Model_RMSE, pl.Recommended_Action, pl.Generated_At
          FROM Predictive_Logs pl
          INNER JOIN Products p ON pl.Product_ID = p.Product_ID
          INNER JOIN Warehouses w ON pl.Warehouse_ID = w.Warehouse_ID
          LEFT JOIN Inventory_Stock s ON pl.Product_ID = s.Product_ID AND pl.Warehouse_ID = s.Warehouse_ID
          WHERE 1=1
        `;
        const params: unknown[] = [];
        if (warehouseId) {
          sql += ' AND pl.Warehouse_ID = ?';
          params.push(warehouseId);
        }
        sql += ' ORDER BY pl.Predicted_Demand DESC';
        rows = db.prepare(sql).all(...params);
        break;
      }
      case 'risk-classification': {
        let sql = `
          SELECT p.Product_Name, w.Location AS Warehouse_Location,
                 COALESCE(s.Quantity_On_Hand, 0) AS Current_Stock,
                 p.Reorder_Threshold, pl.Predicted_Demand,
                 CASE pl.Risk_Tier
                   WHEN 1 THEN 'Tier 1: High Stockout Risk'
                   WHEN 2 THEN 'Tier 2: High Overstock Risk'
                   ELSE 'Tier 0: Normal'
                 END AS Risk_Category,
                 pl.Recommended_Action
          FROM Predictive_Logs pl
          INNER JOIN Products p ON pl.Product_ID = p.Product_ID
          INNER JOIN Warehouses w ON pl.Warehouse_ID = w.Warehouse_ID
          LEFT JOIN Inventory_Stock s ON pl.Product_ID = s.Product_ID AND pl.Warehouse_ID = s.Warehouse_ID
          WHERE 1=1
        `;
        const params: unknown[] = [];
        if (warehouseId) {
          sql += ' AND pl.Warehouse_ID = ?';
          params.push(warehouseId);
        }
        sql += ' ORDER BY pl.Risk_Tier DESC, pl.Predicted_Demand DESC';
        rows = db.prepare(sql).all(...params);
        break;
      }
      default:
        res.status(400).json({ error: 'Unknown report type requested.' });
        return;
    }

    res.json({ reportType, rows });
  });

  // -------------------------------------------------------------------------
  // User Management & RBAC (Admin Only)
  // -------------------------------------------------------------------------
  app.get('/api/users', authenticate, requireRole('Admin'), (_req, res) => {
    const users = db
      .prepare('SELECT User_ID, Full_Name, Email, Role, Created_At FROM Users ORDER BY User_ID ASC')
      .all();
    res.json(users);
  });

  app.post('/api/users', authenticate, requireRole('Admin'), (req, res) => {
    const { Full_Name, Email, Password, Role } = req.body as {
      Full_Name?: string;
      Email?: string;
      Password?: string;
      Role?: UserRole;
    };

    if (!Full_Name?.trim() || !Email?.includes('@') || !Password || Password.length < 8) {
      res.status(400).json({ error: 'Full Name, valid Email, and Password (8+ chars) are required.' });
      return;
    }
    if (!Role || !['Admin', 'Inventory Manager', 'Cashier'].includes(Role)) {
      res.status(400).json({ error: 'Role must be Admin, Inventory Manager, or Cashier.' });
      return;
    }

    try {
      const info = db
        .prepare('INSERT INTO Users (Full_Name, Email, Password_Hash, Role) VALUES (?, ?, ?, ?)')
        .run(Full_Name.trim(), Email.trim().toLowerCase(), hashPassword(Password), Role);
      const created = db
        .prepare('SELECT User_ID, Full_Name, Email, Role, Created_At FROM Users WHERE User_ID = ?')
        .get(info.lastInsertRowid);
      res.status(201).json(created);
    } catch (err) {
      const mapped = mapSqliteError(err);
      res.status(mapped.status).json({ error: mapped.message });
    }
  });

  app.put('/api/users/:id', authenticate, requireRole('Admin'), (req, res) => {
    const id = Number(req.params.id);
    const { Full_Name, Role, Password } = req.body as {
      Full_Name?: string;
      Role?: UserRole;
      Password?: string;
    };

    if (!Full_Name?.trim() || !Role || !['Admin', 'Inventory Manager', 'Cashier'].includes(Role)) {
      res.status(400).json({ error: 'Valid Full Name and Role are required.' });
      return;
    }

    try {
      if (Password && Password.length > 0) {
        if (Password.length < 8) {
          res.status(400).json({ error: 'New password must be at least 8 characters.' });
          return;
        }
        db.prepare('UPDATE Users SET Full_Name = ?, Role = ?, Password_Hash = ? WHERE User_ID = ?').run(
          Full_Name.trim(),
          Role,
          hashPassword(Password),
          id
        );
      } else {
        db.prepare('UPDATE Users SET Full_Name = ?, Role = ? WHERE User_ID = ?').run(Full_Name.trim(), Role, id);
      }
      const updated = db
        .prepare('SELECT User_ID, Full_Name, Email, Role, Created_At FROM Users WHERE User_ID = ?')
        .get(id);
      if (!updated) {
        res.status(404).json({ error: 'User not found.' });
        return;
      }
      res.json(updated);
    } catch (err) {
      const mapped = mapSqliteError(err);
      res.status(mapped.status).json({ error: mapped.message });
    }
  });

  app.delete('/api/users/:id', authenticate, requireRole('Admin'), (req: AuthenticatedRequest, res) => {
    const id = Number(req.params.id);
    if (req.user?.userId === id) {
      res.status(400).json({ error: 'You cannot delete your own active Admin session account.' });
      return;
    }
    const info = db.prepare('DELETE FROM Users WHERE User_ID = ?').run(id);
    if (info.changes === 0) {
      res.status(404).json({ error: 'User not found.' });
      return;
    }
    res.json({ deleted: true, User_ID: id });
  });

  // -------------------------------------------------------------------------
  // DBMS Inspector & Preset Read-Only SQL Explorer
  // -------------------------------------------------------------------------
  const PRESET_QUERIES: Record<string, { label: string; description: string; sql: string }> = {
    'join-stock-risk': {
      label: '3-Table Inner Join: Stock vs. Reorder Threshold',
      description: 'Demonstrates INNER JOIN across Inventory_Stock, Products, and Warehouses with computed deficit.',
      sql: `SELECT w.Location AS Warehouse, p.Product_Name, p.Category, s.Quantity_On_Hand, p.Reorder_Threshold, (s.Quantity_On_Hand - p.Reorder_Threshold) AS Margin
FROM Inventory_Stock s
INNER JOIN Products p ON s.Product_ID = p.Product_ID
INNER JOIN Warehouses w ON s.Warehouse_ID = w.Warehouse_ID
ORDER BY Margin ASC
LIMIT 15;`,
    },
    'agg-warehouse-revenue': {
      label: 'Aggregation & GROUP BY: Warehouse Sales Revenue',
      description: 'Joins Historical_Sales and Warehouses to summarize total units sold and revenue per hub.',
      sql: `SELECT w.Warehouse_ID, w.Location, COUNT(hs.Sale_ID) AS Transactions, SUM(hs.Quantity_Sold) AS Total_Units, ROUND(SUM(hs.Total_Revenue), 2) AS Total_Revenue
FROM Warehouses w
LEFT JOIN Historical_Sales hs ON w.Warehouse_ID = hs.Warehouse_ID
GROUP BY w.Warehouse_ID, w.Location
ORDER BY Total_Revenue DESC;`,
    },
    'promo-elasticity': {
      label: 'Promotional Impact Analysis (Conditional Aggregation)',
      description: 'Compares average transaction units and revenue when Promotional_Active = 1 vs 0.',
      sql: `SELECT p.Category, CASE WHEN hs.Promotional_Active = 1 THEN 'Promo Active' ELSE 'Standard Price' END AS Pricing_Mode, COUNT(*) AS Sales_Count, ROUND(AVG(hs.Quantity_Sold), 2) AS Avg_Qty, ROUND(SUM(hs.Total_Revenue), 2) AS Revenue
FROM Historical_Sales hs
INNER JOIN Products p ON hs.Product_ID = p.Product_ID
GROUP BY p.Category, hs.Promotional_Active
ORDER BY p.Category, Pricing_Mode;`,
    },
    'ml-prediction-audit': {
      label: 'Predictive_Logs Join: Forecast vs Current Inventory',
      description: 'Correlates Python Random Forest output stored in Predictive_Logs with live Inventory_Stock.',
      sql: `SELECT p.Product_Name, w.Location, s.Quantity_On_Hand, pl.Predicted_Demand, pl.Risk_Tier, pl.Model_RMSE, pl.Recommended_Action
FROM Predictive_Logs pl
INNER JOIN Products p ON pl.Product_ID = p.Product_ID
INNER JOIN Warehouses w ON pl.Warehouse_ID = w.Warehouse_ID
LEFT JOIN Inventory_Stock s ON pl.Product_ID = s.Product_ID AND pl.Warehouse_ID = s.Warehouse_ID
ORDER BY pl.Risk_Tier DESC, pl.Predicted_Demand DESC
LIMIT 15;`,
    },
  };

  app.get('/api/dbms/overview', authenticate, requireRole('Admin', 'Inventory Manager'), (_req, res) => {
    const tableCounts = {
      Warehouses: (db.prepare('SELECT COUNT(*) as c FROM Warehouses').get() as { c: number }).c,
      Products: (db.prepare('SELECT COUNT(*) as c FROM Products').get() as { c: number }).c,
      Inventory_Stock: (db.prepare('SELECT COUNT(*) as c FROM Inventory_Stock').get() as { c: number }).c,
      Historical_Sales: (db.prepare('SELECT COUNT(*) as c FROM Historical_Sales').get() as { c: number }).c,
      Predictive_Logs: (db.prepare('SELECT COUNT(*) as c FROM Predictive_Logs').get() as { c: number }).c,
      Users: (db.prepare('SELECT COUNT(*) as c FROM Users').get() as { c: number }).c,
    };

    const mysqlSchema = fs.existsSync(path.resolve('database/mysql_schema_and_seed.sql'))
      ? fs.readFileSync(path.resolve('database/mysql_schema_and_seed.sql'), 'utf8')
      : '';

    const presets = Object.entries(PRESET_QUERIES).map(([id, q]) => ({
      id,
      label: q.label,
      description: q.description,
      sql: q.sql,
    }));

    res.json({ tableCounts, presets, mysqlSchema });
  });

  app.post('/api/dbms/query', authenticate, requireRole('Admin', 'Inventory Manager'), (req, res) => {
    const { presetId } = req.body as { presetId?: string };
    if (!presetId || !PRESET_QUERIES[presetId]) {
      res.status(400).json({ error: 'Invalid preset query identifier.' });
      return;
    }
    const preset = PRESET_QUERIES[presetId];
    const rows = db.prepare(preset.sql).all();
    res.json({ presetId, sql: preset.sql, rows });
  });

  // -------------------------------------------------------------------------
  // Vite Middleware (Dev) or Static Dist (Prod)
  // -------------------------------------------------------------------------
  if (process.env.NODE_ENV !== 'production') {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  const port = 3000;
  app.listen(port, '0.0.0.0', () => {
    console.log(`OptiChain DBMS server running on http://0.0.0.0:${port}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
