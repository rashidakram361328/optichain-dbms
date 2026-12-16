-- ============================================================================
-- OptiChain DBMS: Predictive Supply Chain & Inventory Optimization System
-- Institution: Bahauddin Zakariya University, Multan - CASPAM
-- Student: Rashid Akram (BSE 24, Roll No. 23-14)
-- Target RDBMS: MySQL 8.0+
-- Note: Sample records below are strictly DEMONSTRATION DATA.
-- ============================================================================

CREATE DATABASE IF NOT EXISTS optichain_dbms
  CHARACTER SET utf8mb4
  COLLATE utf8mb4_unicode_ci;

USE optichain_dbms;

-- ----------------------------------------------------------------------------
-- Users Table (RBAC Authentication)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS Users (
    User_ID INT AUTO_INCREMENT PRIMARY KEY,
    Full_Name VARCHAR(120) NOT NULL,
    Email VARCHAR(180) NOT NULL UNIQUE,
    Password_Hash VARCHAR(255) NOT NULL,
    Role ENUM('Admin', 'Inventory Manager', 'Cashier') NOT NULL,
    Created_At TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
) ENGINE=InnoDB;

-- ----------------------------------------------------------------------------
-- Table 1: Warehouses
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS Warehouses (
    Warehouse_ID INT AUTO_INCREMENT PRIMARY KEY,
    Location VARCHAR(150) NOT NULL UNIQUE,
    Max_Capacity_M3 DECIMAL(10, 2) NOT NULL,
    CONSTRAINT chk_warehouse_capacity CHECK (Max_Capacity_M3 > 0)
) ENGINE=InnoDB;

-- ----------------------------------------------------------------------------
-- Table 2: Products
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS Products (
    Product_ID INT AUTO_INCREMENT PRIMARY KEY,
    Product_Name VARCHAR(160) NOT NULL,
    Category VARCHAR(80) NOT NULL,
    Unit_Cost DECIMAL(10, 2) NOT NULL,
    Base_Price DECIMAL(10, 2) NOT NULL,
    Reorder_Threshold INT NOT NULL,
    CONSTRAINT chk_unit_cost CHECK (Unit_Cost >= 0),
    CONSTRAINT chk_base_price CHECK (Base_Price >= 0),
    CONSTRAINT chk_reorder_threshold CHECK (Reorder_Threshold >= 0)
) ENGINE=InnoDB;

-- ----------------------------------------------------------------------------
-- Table 3: Inventory_Stock
-- Note: Batch_Code and Expiry_Date are optional extension columns supporting
-- Innovative Feature #4 (Expiry / Slow-Moving Stock Monitoring).
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS Inventory_Stock (
    Stock_ID INT AUTO_INCREMENT PRIMARY KEY,
    Warehouse_ID INT NOT NULL,
    Product_ID INT NOT NULL,
    Quantity_On_Hand INT NOT NULL,
    Last_Updated TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    Batch_Code VARCHAR(64) NULL,
    Expiry_Date DATE NULL,
    CONSTRAINT uq_warehouse_product UNIQUE (Warehouse_ID, Product_ID),
    CONSTRAINT chk_non_negative_stock CHECK (Quantity_On_Hand >= 0),
    CONSTRAINT fk_stock_warehouse
        FOREIGN KEY (Warehouse_ID) REFERENCES Warehouses(Warehouse_ID)
        ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT fk_stock_product
        FOREIGN KEY (Product_ID) REFERENCES Products(Product_ID)
        ON DELETE RESTRICT ON UPDATE CASCADE
) ENGINE=InnoDB;

-- ----------------------------------------------------------------------------
-- Table 4: Historical_Sales
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS Historical_Sales (
    Sale_ID INT AUTO_INCREMENT PRIMARY KEY,
    Product_ID INT NOT NULL,
    Warehouse_ID INT NOT NULL,
    Quantity_Sold INT NOT NULL,
    Total_Revenue DECIMAL(12, 2) NOT NULL,
    Transaction_Timestamp DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    Promotional_Active TINYINT(1) NOT NULL DEFAULT 0,
    CONSTRAINT chk_quantity_sold CHECK (Quantity_Sold > 0),
    CONSTRAINT chk_total_revenue CHECK (Total_Revenue >= 0),
    CONSTRAINT chk_promo_flag CHECK (Promotional_Active IN (0, 1)),
    CONSTRAINT fk_sales_product
        FOREIGN KEY (Product_ID) REFERENCES Products(Product_ID)
        ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT fk_sales_warehouse
        FOREIGN KEY (Warehouse_ID) REFERENCES Warehouses(Warehouse_ID)
        ON DELETE RESTRICT ON UPDATE CASCADE
) ENGINE=InnoDB;

-- ----------------------------------------------------------------------------
-- Table 5: Predictive_Logs
-- Note: Model_RMSE and Risk_Tier are extension columns supporting model
-- evaluation telemetry and Tier 0/1/2 inventory risk classification.
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS Predictive_Logs (
    Log_ID INT AUTO_INCREMENT PRIMARY KEY,
    Product_ID INT NOT NULL,
    Warehouse_ID INT NOT NULL,
    Predicted_Demand DECIMAL(10, 2) NOT NULL,
    Recommended_Action VARCHAR(255) NOT NULL,
    Generated_At DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    Model_RMSE DECIMAL(8, 3) NULL,
    Risk_Tier TINYINT NOT NULL DEFAULT 0,
    CONSTRAINT chk_predicted_demand CHECK (Predicted_Demand >= 0),
    CONSTRAINT chk_risk_tier CHECK (Risk_Tier IN (0, 1, 2)),
    CONSTRAINT fk_logs_product
        FOREIGN KEY (Product_ID) REFERENCES Products(Product_ID)
        ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT fk_logs_warehouse
        FOREIGN KEY (Warehouse_ID) REFERENCES Warehouses(Warehouse_ID)
        ON DELETE RESTRICT ON UPDATE CASCADE
) ENGINE=InnoDB;

CREATE INDEX idx_sales_prod_wh_time ON Historical_Sales (Product_ID, Warehouse_ID, Transaction_Timestamp);
CREATE INDEX idx_logs_generated ON Predictive_Logs (Generated_At);

-- ----------------------------------------------------------------------------
-- Demonstration Seed Data
-- ----------------------------------------------------------------------------
INSERT INTO Warehouses (Warehouse_ID, Location, Max_Capacity_M3) VALUES
(1, 'Multan Central Hub', 4500.00),
(2, 'Lahore Distribution Center', 6200.00),
(3, 'Karachi Port Depot', 8000.00),
(4, 'Islamabad North Facility', 3800.00);

INSERT INTO Products (Product_ID, Product_Name, Category, Unit_Cost, Base_Price, Reorder_Threshold) VALUES
(1, 'Smart Barcode Scanner X2', 'Electronics', 42.00, 68.00, 35),
(2, 'Industrial Thermal Printer', 'Hardware', 115.00, 179.00, 20),
(3, 'Amoxicillin 500mg Box (100ct)', 'Pharmaceuticals', 14.50, 24.00, 60),
(4, 'Insulin Cold-Pack Vial', 'Pharmaceuticals', 28.00, 46.50, 40),
(5, 'Basmati Export Grade 25kg', 'Packaged Foods', 18.00, 29.50, 80),
(6, 'Ultra-Clean Solar Inverter 5kW', 'Energy', 310.00, 465.00, 15),
(7, 'CNC Steel Bearing Kit', 'Industrial', 22.00, 38.00, 50),
(8, 'N95 Respirator Carton (200ct)', 'Medical Supplies', 32.00, 54.00, 45),
(9, 'Enterprise Wi-Fi 6 Access Point', 'Electronics', 88.00, 139.00, 25),
(10, 'Cold-Pressed Olive Oil 5L', 'Packaged Foods', 24.00, 39.00, 50),
(11, 'Hydraulic Valve Assembly V4', 'Industrial', 64.00, 105.00, 18),
(12, 'Vitamin D3 + Zinc Pack (60ct)', 'Pharmaceuticals', 7.50, 14.50, 70);
