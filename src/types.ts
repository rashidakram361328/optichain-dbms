export type UserRole = 'Admin' | 'Inventory Manager' | 'Cashier';

export interface AuthUser {
  userId: number;
  fullName: string;
  email: string;
  role: UserRole;
}

export interface Product {
  Product_ID: number;
  Product_Name: string;
  Category: string;
  Unit_Cost: number;
  Base_Price: number;
  Reorder_Threshold: number;
  Total_Stock?: number;
}

export interface Warehouse {
  Warehouse_ID: number;
  Location: string;
  Max_Capacity_M3: number;
  Product_Count?: number;
  Total_Units?: number;
  Inventory_Value?: number;
}

export interface InventoryItem {
  Stock_ID: number;
  Warehouse_ID: number;
  Warehouse_Location: string;
  Product_ID: number;
  Product_Name: string;
  Category: string;
  Unit_Cost: number;
  Base_Price: number;
  Reorder_Threshold: number;
  Quantity_On_Hand: number;
  Last_Updated: string;
  Batch_Code: string | null;
  Expiry_Date: string | null;
  Predicted_Demand: number;
  Risk_Tier: 0 | 1 | 2;
  Recommended_Action: string | null;
}

export interface TransferSuggestion {
  Product_ID: number;
  Product_Name: string;
  Category: string;
  Reorder_Threshold: number;
  To_Warehouse_ID: number;
  To_Warehouse: string;
  To_Current_Qty: number;
  From_Warehouse_ID: number;
  From_Warehouse: string;
  From_Current_Qty: number;
  Suggested_Transfer_Qty: number;
}

export interface ExpiryAlert {
  Stock_ID: number;
  Product_ID: number;
  Product_Name: string;
  Category: string;
  Warehouse_Location: string;
  Quantity_On_Hand: number;
  Batch_Code: string | null;
  Expiry_Date: string | null;
  Days_To_Expiry: number | null;
  Weekly_Demand: number;
}

export interface SaleRecord {
  Sale_ID: number;
  Product_ID: number;
  Product_Name: string;
  Category: string;
  Base_Price: number;
  Warehouse_ID: number;
  Warehouse_Location: string;
  Quantity_Sold: number;
  Total_Revenue: number;
  Transaction_Timestamp: string;
  Promotional_Active: number;
}

export interface PredictionRecord {
  Log_ID: number;
  Product_ID: number;
  Product_Name: string;
  Category: string;
  Reorder_Threshold: number;
  Warehouse_ID: number;
  Warehouse_Location: string;
  Current_Stock: number;
  Predicted_Demand: number;
  Recommended_Action: string;
  Generated_At: string;
  Model_RMSE: number | null;
  Risk_Tier: 0 | 1 | 2;
  Risk_Label: string;
}

export interface ForecastRunResult {
  status: string;
  algorithm: string;
  rmse: number;
  n_samples: number;
  n_trees: number;
  promo_next_week: boolean;
  generated_at: string;
  predictions: PredictionRecord[];
}

export interface DashboardData {
  kpis: {
    totalProducts: number;
    totalWarehouses: number;
    totalAvailableStock: number;
    totalSalesRevenue: number;
    totalSalesTransactions: number;
    lowStockCount: number;
    totalPredictedDemand: number;
    latestRmse: number | null;
  };
  salesTrend: Array<{
    week: string;
    unitsSold: number;
    revenue: number;
    promoUnits: number;
  }>;
  warehouseStockChart: Array<{
    Warehouse_ID: number;
    Location: string;
    Max_Capacity_M3: number;
    totalUnits: number;
    stockValue: number;
  }>;
  demandForecastChart: Array<{
    productName: string;
    currentStock: number;
    predictedDemand: number;
    maxRiskTier: number;
  }>;
  riskSummary: {
    tier0: number;
    tier1: number;
    tier2: number;
  };
  recentSales: Array<{
    Sale_ID: number;
    Product_Name: string;
    Warehouse_Location: string;
    Quantity_Sold: number;
    Total_Revenue: number;
    Transaction_Timestamp: string;
    Promotional_Active: number;
  }>;
  recentInventoryUpdates: Array<{
    Stock_ID: number;
    Product_Name: string;
    Warehouse_Location: string;
    Quantity_On_Hand: number;
    Reorder_Threshold: number;
    Last_Updated: string;
  }>;
  lowStockAlerts: Array<{
    Stock_ID: number;
    Product_ID: number;
    Product_Name: string;
    Warehouse_ID: number;
    Warehouse_Location: string;
    Quantity_On_Hand: number;
    Reorder_Threshold: number;
    Predicted_Demand: number;
    Risk_Tier: number;
  }>;
}

export interface UserRecord {
  User_ID: number;
  Full_Name: string;
  Email: string;
  Role: UserRole;
  Created_At: string;
}

export type NavSection =
  | 'dashboard'
  | 'products'
  | 'warehouses'
  | 'inventory'
  | 'sales'
  | 'predictions'
  | 'reports'
  | 'users'
  | 'dbms';
