# OptiChain DBMS — Predictive Supply Chain & Inventory Optimization System

**Course:** Database Management Systems (DBMS)  
**Institution:** Bahauddin Zakariya University, Multan – CASPAM  
**Student:** Rashid Akram · **Program:** BSE 24 · **Roll Number:** 23-14

## Architecture Overview

### Live Web Runtime (Active in Preview)
- **Frontend:** React 19, TypeScript, Tailwind CSS, Recharts, Lucide Icons
- **API & Auth Server:** Node.js + Express (`server.ts`) with Vite middleware, salted `scrypt` password hashing, HMAC-SHA256 Bearer tokens, and strict Role-Based Access Control (`Admin`, `Inventory Manager`, `Cashier`)
- **Relational Database:** SQLite (`better-sqlite3` in `server/db.ts`) with `PRAGMA foreign_keys = ON`, `NOT NULL`, `UNIQUE`, `CHECK (Quantity_On_Hand >= 0)`, `ON DELETE RESTRICT`, ACID transactions, and parameterized SQL queries
- **Machine Learning Engine:** Python 3.11 Random Forest Regressor (`python/forecast_engine.py`) reading directly from the database via `sqlite3`, evaluating chronological 80/20 holdout RMSE, classifying Risk Tiers (`Tier 0` / `Tier 1` / `Tier 2`), and writing to `Predictive_Logs`

### Standalone MySQL + FastAPI + Scikit-learn Submission Files
Because this cloud preview sandbox does not run a MySQL daemon or `pip`, the complete MySQL + FastAPI + Scikit-learn codebase is also included for local university demonstration:
- `/database/mysql_schema_and_seed.sql` — MySQL 8.0+ DDL (`Warehouses`, `Products`, `Inventory_Stock`, `Historical_Sales`, `Predictive_Logs`, `Users`) + demonstration seed data
- `/backend_fastapi/main.py` — FastAPI REST API with `mysql-connector-python` parameterized SQL queries & RBAC
- `/backend_fastapi/ml_pipeline.py` — `scikit-learn` `RandomForestRegressor` pipeline with `mean_squared_error` RMSE evaluation
- `/backend_fastapi/requirements.txt` — Python dependencies

## Local Setup Instructions

### Option A: Run Live Full-Stack App (Express + SQLite + Python 3.11 ML)
```bash
npm install
npm run dev
```
Open `http://localhost:3000`. On first visit, complete the **First-Run Workspace Initialization** form to set your password for the Admin account (and optional demo Inventory Manager & Cashier accounts).

### Option B: Run FastAPI + MySQL + Scikit-learn Backend Locally
1. Import `/database/mysql_schema_and_seed.sql` into MySQL 8.0:
   ```bash
   mysql -u root -p < database/mysql_schema_and_seed.sql
   ```
2. Install Python dependencies and start FastAPI:
   ```bash
   cd backend_fastapi
   pip install -r requirements.txt
   export MYSQL_HOST=localhost MYSQL_USER=root MYSQL_PASSWORD=your_password MYSQL_DB=optichain_dbms
   export JWT_SECRET=your_random_secret
   uvicorn main:app --host 0.0.0.0 --port 8000 --reload
   ```
