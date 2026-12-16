"""
Standalone Scikit-Learn RandomForestRegressor Pipeline for FastAPI + MySQL Deployment.
Connects to MySQL via mysql-connector-python using parameterized queries.
"""

import math
from datetime import datetime
import numpy as np
import pandas as pd
from sklearn.ensemble import RandomForestRegressor
from sklearn.metrics import mean_squared_error


def train_and_predict_mysql(conn, promo_next_week: int = 0) -> dict:
    cursor = conn.cursor(dictionary=True)

    cursor.execute(
        """
        SELECT Product_ID, Warehouse_ID, Quantity_Sold, Transaction_Timestamp, Promotional_Active
        FROM Historical_Sales
        ORDER BY Transaction_Timestamp ASC
        """
    )
    sales_rows = cursor.fetchall()

    cursor.execute(
        """
        SELECT s.Warehouse_ID, w.Location AS Warehouse_Location, s.Product_ID,
               p.Product_Name, p.Reorder_Threshold, s.Quantity_On_Hand
        FROM Inventory_Stock s
        INNER JOIN Products p ON s.Product_ID = p.Product_ID
        INNER JOIN Warehouses w ON s.Warehouse_ID = w.Warehouse_ID
        """
    )
    stock_rows = cursor.fetchall()

    df = pd.DataFrame(sales_rows)
    if df.empty:
        return {"status": "insufficient_data", "rmse": 0.0, "predictions": []}

    df["dt"] = pd.to_datetime(df["Transaction_Timestamp"])
    df["iso_year"] = df["dt"].dt.isocalendar().year.astype(int)
    df["iso_week"] = df["dt"].dt.isocalendar().week.astype(int)
    df["month"] = df["dt"].dt.month

    weekly = (
        df.groupby(["Product_ID", "Warehouse_ID", "iso_year", "iso_week", "month"], as_index=False)
        .agg(Quantity_Sold=("Quantity_Sold", "sum"), Promotional_Active=("Promotional_Active", "max"))
        .sort_values(["Product_ID", "Warehouse_ID", "iso_year", "iso_week"])
    )

    weekly["trend_idx"] = weekly.groupby(["Product_ID", "Warehouse_ID"]).cumcount()
    weekly["lag_1"] = weekly.groupby(["Product_ID", "Warehouse_ID"])["Quantity_Sold"].shift(1).fillna(weekly["Quantity_Sold"])
    weekly["roll_3"] = (
        weekly.groupby(["Product_ID", "Warehouse_ID"])["Quantity_Sold"]
        .transform(lambda s: s.shift(1).rolling(3, min_periods=1).mean())
        .fillna(weekly["Quantity_Sold"])
    )

    feature_cols = [
        "Product_ID",
        "Warehouse_ID",
        "iso_week",
        "month",
        "trend_idx",
        "Promotional_Active",
        "lag_1",
        "roll_3",
    ]
    X = weekly[feature_cols].values
    y = weekly["Quantity_Sold"].values

    split = max(4, int(len(X) * 0.8))
    eval_model = RandomForestRegressor(n_estimators=100, max_depth=8, random_state=42)
    eval_model.fit(X[:split], y[:split])
    val_preds = eval_model.predict(X[split:]) if split < len(X) else eval_model.predict(X)
    val_true = y[split:] if split < len(X) else y
    rmse = round(math.sqrt(mean_squared_error(val_true, val_preds)), 3)

    full_model = RandomForestRegressor(n_estimators=100, max_depth=8, random_state=42)
    full_model.fit(X, y)

    now = datetime.utcnow()
    next_week = (now.isocalendar()[1] % 52) + 1
    generated_at = now.strftime("%Y-%m-%d %H:%M:%S")

    cursor.execute("DELETE FROM Predictive_Logs")
    predictions = []

    for s in stock_rows:
        sub = weekly[(weekly["Product_ID"] == s["Product_ID"]) & (weekly["Warehouse_ID"] == s["Warehouse_ID"])]
        if not sub.empty:
            last_row = sub.iloc[-1]
            row_x = np.array([[
                s["Product_ID"],
                s["Warehouse_ID"],
                next_week,
                now.month,
                int(last_row["trend_idx"]) + 1,
                promo_next_week,
                float(last_row["Quantity_Sold"]),
                float(sub["Quantity_Sold"].tail(3).mean()),
            ]])
            pred = round(float(max(0.0, full_model.predict(row_x)[0])), 1)
        else:
            pred = round(float(s["Reorder_Threshold"]) * 0.65, 1)

        qty = int(s["Quantity_On_Hand"])
        thresh = int(s["Reorder_Threshold"])
        if qty < pred or qty <= thresh:
            tier = 1
            action = f"Reorder +{max(int(math.ceil(pred * 2 - qty)), 10)} units"
        elif qty > max(pred * 3.5, thresh * 4):
            tier = 2
            action = "Overstock — Run promotion or transfer"
        else:
            tier = 0
            action = "Optimal stock — Maintain cycle"

        cursor.execute(
            """
            INSERT INTO Predictive_Logs
                (Product_ID, Warehouse_ID, Predicted_Demand, Recommended_Action, Generated_At, Model_RMSE, Risk_Tier)
            VALUES (%s, %s, %s, %s, %s, %s, %s)
            """,
            (s["Product_ID"], s["Warehouse_ID"], pred, action, generated_at, rmse, tier),
        )
        predictions.append({
            "Product_ID": s["Product_ID"],
            "Warehouse_ID": s["Warehouse_ID"],
            "Predicted_Demand": pred,
            "Risk_Tier": tier,
            "Recommended_Action": action,
        })

    conn.commit()
    return {"status": "ok", "rmse": rmse, "n_samples": len(X), "predictions": predictions}
