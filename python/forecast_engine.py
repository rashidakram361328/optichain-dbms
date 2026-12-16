#!/usr/bin/env python3
"""
OptiChain DBMS - Python Supervised ML Demand Forecasting Engine
Implements a Random Forest Regressor (ensemble of bootstrapped CART regression trees)
using Python 3.11 standard library + sqlite3 parameterized queries.
Evaluates out-of-sample RMSE and writes forecast logs to Predictive_Logs.
"""

import argparse
import json
import math
import random
import sqlite3
import sys
from collections import defaultdict
from datetime import datetime, timezone


class DecisionTreeRegressorNode:
    __slots__ = ("feature_idx", "threshold", "left", "right", "value")

    def __init__(self, feature_idx=None, threshold=None, left=None, right=None, value=None):
        self.feature_idx = feature_idx
        self.threshold = threshold
        self.left = left
        self.right = right
        self.value = value


class CARTRegressor:
    def __init__(self, max_depth=6, min_samples_split=4, max_features=4, rng=None):
        self.max_depth = max_depth
        self.min_samples_split = min_samples_split
        self.max_features = max_features
        self.rng = rng or random.Random(42)
        self.root = None

    def fit(self, X, y):
        self.n_features = len(X[0]) if X else 0
        self.root = self._build_tree(X, y, depth=0)
        return self

    def _mean(self, vals):
        return sum(vals) / len(vals) if vals else 0.0

    def _sse(self, vals):
        if not vals:
            return 0.0
        m = sum(vals) / len(vals)
        return sum((v - m) ** 2 for v in vals)

    def _best_split(self, X, y):
        n = len(y)
        if n < self.min_samples_split:
            return None, None

        parent_sse = self._sse(y)
        best_gain = 0.0
        best_feat = None
        best_thresh = None

        feat_indices = list(range(self.n_features))
        k = min(self.max_features, self.n_features)
        chosen_feats = self.rng.sample(feat_indices, k)

        for f_idx in chosen_feats:
            pairs = sorted((X[i][f_idx], y[i]) for i in range(n))
            total_sum = sum(p[1] for p in pairs)
            total_sq = sum(p[1] * p[1] for p in pairs)

            left_sum = 0.0
            left_sq = 0.0
            left_n = 0

            for i in range(n - 1):
                val, target = pairs[i]
                left_sum += target
                left_sq += target * target
                left_n += 1

                next_val = pairs[i + 1][0]
                if val == next_val:
                    continue

                right_n = n - left_n
                if left_n < 2 or right_n < 2:
                    continue

                right_sum = total_sum - left_sum
                right_sq = total_sq - left_sq

                left_sse = left_sq - (left_sum * left_sum) / left_n
                right_sse = right_sq - (right_sum * right_sum) / right_n
                gain = parent_sse - (left_sse + right_sse)

                if gain > best_gain:
                    best_gain = gain
                    best_feat = f_idx
                    best_thresh = (val + next_val) / 2.0

        return best_feat, best_thresh

    def _build_tree(self, X, y, depth):
        if depth >= self.max_depth or len(y) < self.min_samples_split or len(set(y)) <= 1:
            return DecisionTreeRegressorNode(value=self._mean(y))

        feat, thresh = self._best_split(X, y)
        if feat is None:
            return DecisionTreeRegressorNode(value=self._mean(y))

        left_X, left_y, right_X, right_y = [], [], [], []
        for row, target in zip(X, y):
            if row[feat] <= thresh:
                left_X.append(row)
                left_y.append(target)
            else:
                right_X.append(row)
                right_y.append(target)

        if not left_y or not right_y:
            return DecisionTreeRegressorNode(value=self._mean(y))

        left_node = self._build_tree(left_X, left_y, depth + 1)
        right_node = self._build_tree(right_X, right_y, depth + 1)
        return DecisionTreeRegressorNode(
            feature_idx=feat, threshold=thresh, left=left_node, right=right_node
        )

    def _predict_row(self, node, row):
        while node.value is None:
            if row[node.feature_idx] <= node.threshold:
                node = node.left
            else:
                node = node.right
        return node.value

    def predict(self, X):
        return [self._predict_row(self.root, row) for row in X]


class RandomForestRegressorModel:
    def __init__(self, n_estimators=24, max_depth=6, min_samples_split=4, max_features=4, seed=42):
        self.n_estimators = n_estimators
        self.max_depth = max_depth
        self.min_samples_split = min_samples_split
        self.max_features = max_features
        self.rng = random.Random(seed)
        self.trees = []

    def fit(self, X, y):
        self.trees = []
        n = len(X)
        if n == 0:
            return self
        for _ in range(self.n_estimators):
            indices = [self.rng.randrange(n) for _ in range(n)]
            boot_X = [X[i] for i in indices]
            boot_y = [y[i] for i in indices]
            tree_rng = random.Random(self.rng.randint(0, 1_000_000))
            tree = CARTRegressor(
                max_depth=self.max_depth,
                min_samples_split=self.min_samples_split,
                max_features=self.max_features,
                rng=tree_rng,
            )
            tree.fit(boot_X, boot_y)
            self.trees.append(tree)
        return self

    def predict(self, X):
        if not self.trees:
            return [0.0 for _ in X]
        preds = [0.0] * len(X)
        for tree in self.trees:
            tree_preds = tree.predict(X)
            for i, p in enumerate(tree_preds):
                preds[i] += p
        n_trees = len(self.trees)
        return [max(0.0, p / n_trees) for p in preds]


def parse_timestamp(ts_str):
    for fmt in ("%Y-%m-%d %H:%M:%S", "%Y-%m-%dT%H:%M:%S", "%Y-%m-%d"):
        try:
            return datetime.strptime(ts_str[:19], fmt)
        except ValueError:
            continue
    return datetime.now(timezone.utc).replace(tzinfo=None)


def run_forecast(db_path: str, promo_next_week: int = 0, persist: bool = True):
    conn = sqlite3.connect(db_path)
    conn.row_factory = sqlite3.Row
    conn.execute("PRAGMA foreign_keys = ON;")
    cur = conn.cursor()

    sales_rows = cur.execute(
        """
        SELECT Product_ID, Warehouse_ID, Quantity_Sold, Transaction_Timestamp, Promotional_Active
        FROM Historical_Sales
        ORDER BY Transaction_Timestamp ASC
        """
    ).fetchall()

    stock_rows = cur.execute(
        """
        SELECT
            s.Stock_ID,
            s.Warehouse_ID,
            w.Location AS Warehouse_Location,
            s.Product_ID,
            p.Product_Name,
            p.Category,
            p.Reorder_Threshold,
            p.Unit_Cost,
            p.Base_Price,
            s.Quantity_On_Hand
        FROM Inventory_Stock s
        INNER JOIN Products p ON s.Product_ID = p.Product_ID
        INNER JOIN Warehouses w ON s.Warehouse_ID = w.Warehouse_ID
        ORDER BY s.Product_ID ASC, s.Warehouse_ID ASC
        """
    ).fetchall()

    # Aggregate sales into ISO weekly buckets per (Product_ID, Warehouse_ID)
    weekly_buckets = defaultdict(lambda: {"qty": 0, "promo_sum": 0, "count": 0, "dt": None})
    for row in sales_rows:
        dt = parse_timestamp(row["Transaction_Timestamp"])
        iso_year, iso_week, _ = dt.isocalendar()
        key = (row["Product_ID"], row["Warehouse_ID"], iso_year, iso_week)
        b = weekly_buckets[key]
        b["qty"] += int(row["Quantity_Sold"])
        b["promo_sum"] += int(row["Promotional_Active"])
        b["count"] += 1
        if b["dt"] is None or dt > b["dt"]:
            b["dt"] = dt

    # Group weekly series per (Product_ID, Warehouse_ID)
    pair_series = defaultdict(list)
    for (prod_id, wh_id, yr, wk), vals in weekly_buckets.items():
        pair_series[(prod_id, wh_id)].append(
            {
                "year": yr,
                "week": wk,
                "month": vals["dt"].month if vals["dt"] else 1,
                "qty": float(vals["qty"]),
                "promo": 1.0 if vals["promo_sum"] > 0 else 0.0,
            }
        )

    dataset = []
    for (prod_id, wh_id), series in pair_series.items():
        series.sort(key=lambda r: (r["year"], r["week"]))
        for idx, item in enumerate(series):
            lag_1 = series[idx - 1]["qty"] if idx >= 1 else item["qty"]
            window = [series[j]["qty"] for j in range(max(0, idx - 3), idx)]
            roll_3 = sum(window) / len(window) if window else item["qty"]
            features = [
                float(prod_id),
                float(wh_id),
                float(item["week"]),
                float(item["month"]),
                float(idx),
                float(item["promo"]),
                float(lag_1),
                float(roll_3),
            ]
            dataset.append((idx, features, item["qty"]))

    if len(dataset) < 10:
        conn.close()
        return {
            "status": "insufficient_data",
            "rmse": 0.0,
            "n_samples": len(dataset),
            "n_trees": 0,
            "predictions": [],
        }

    # Chronological 80/20 split by week index for honest RMSE evaluation
    dataset.sort(key=lambda r: r[0])
    split_idx = max(4, int(len(dataset) * 0.8))
    train_X = [r[1] for r in dataset[:split_idx]]
    train_y = [r[2] for r in dataset[:split_idx]]
    val_X = [r[1] for r in dataset[split_idx:]]
    val_y = [r[2] for r in dataset[split_idx:]]

    eval_rf = RandomForestRegressorModel(n_estimators=24, max_depth=6, min_samples_split=4, max_features=4, seed=42)
    eval_rf.fit(train_X, train_y)
    if val_X:
        val_preds = eval_rf.predict(val_X)
        mse = sum((yt - yp) ** 2 for yt, yp in zip(val_y, val_preds)) / len(val_y)
        rmse = round(math.sqrt(mse), 3)
    else:
        train_preds = eval_rf.predict(train_X)
        mse = sum((yt - yp) ** 2 for yt, yp in zip(train_y, train_preds)) / len(train_y)
        rmse = round(math.sqrt(mse), 3)

    # Retrain on full historical dataset
    full_X = [r[1] for r in dataset]
    full_y = [r[2] for r in dataset]
    full_rf = RandomForestRegressorModel(n_estimators=28, max_depth=6, min_samples_split=4, max_features=4, seed=42)
    full_rf.fit(full_X, full_y)

    # Map surplus warehouses per product for smart transfer recommendations
    product_stock_map = defaultdict(list)
    for s in stock_rows:
        product_stock_map[s["Product_ID"]].append(s)

    now = datetime.now(timezone.utc).replace(tzinfo=None)
    next_iso_week = (now.isocalendar()[1] % 52) + 1
    next_month = now.month
    generated_at = now.strftime("%Y-%m-%d %H:%M:%S")

    results = []
    for s in stock_rows:
        prod_id = s["Product_ID"]
        wh_id = s["Warehouse_ID"]
        current_stock = int(s["Quantity_On_Hand"])
        threshold = int(s["Reorder_Threshold"])

        series = pair_series.get((prod_id, wh_id), [])
        series.sort(key=lambda r: (r["year"], r["week"]))
        if series:
            lag_1 = series[-1]["qty"]
            recent_3 = [r["qty"] for r in series[-3:]]
            roll_3 = sum(recent_3) / len(recent_3)
            next_trend_idx = float(len(series))
            feature_row = [
                float(prod_id),
                float(wh_id),
                float(next_iso_week),
                float(next_month),
                next_trend_idx,
                float(promo_next_week),
                float(lag_1),
                float(roll_3),
            ]
            predicted_demand = round(full_rf.predict([feature_row])[0], 1)
        else:
            roll_3 = float(threshold) * 0.6
            predicted_demand = round(max(5.0, float(threshold) * 0.65), 1)

        if predicted_demand > roll_3 * 1.08:
            demand_trend = "Rising"
        elif predicted_demand < roll_3 * 0.92:
            demand_trend = "Softening"
        else:
            demand_trend = "Stable"

        # Risk Classification (Tier 0, Tier 1, Tier 2)
        overstock_cutoff = max(predicted_demand * 3.5, float(threshold) * 4.0)
        if current_stock < predicted_demand or current_stock <= threshold:
            risk_tier = 1
            risk_label = "Tier 1: High Stockout Risk"
            deficit = max(int(math.ceil(predicted_demand * 2 - current_stock)), threshold * 2 - current_stock, 10)
            # Check if another warehouse has surplus
            surplus_donor = None
            for peer in product_stock_map[prod_id]:
                if peer["Warehouse_ID"] != wh_id and peer["Quantity_On_Hand"] > max(peer["Reorder_Threshold"] * 2.5, deficit + peer["Reorder_Threshold"]):
                    surplus_donor = peer
                    break
            if surplus_donor:
                transfer_qty = min(deficit, int(surplus_donor["Quantity_On_Hand"] - surplus_donor["Reorder_Threshold"] * 1.5))
                recommended_action = f"Transfer {max(5, transfer_qty)} units from {surplus_donor['Warehouse_Location']} or Reorder +{deficit}"
            else:
                recommended_action = f"Reorder +{deficit} units immediately"
        elif current_stock > overstock_cutoff:
            risk_tier = 2
            risk_label = "Tier 2: High Overstock Risk"
            excess = int(current_stock - round(predicted_demand * 2.5))
            recommended_action = f"Overstock ({excess} excess units) — Run promotion or redistribute"
        else:
            risk_tier = 0
            risk_label = "Tier 0: Normal"
            recommended_action = "Optimal stock — Maintain standard cycle"

        results.append(
            {
                "Product_ID": prod_id,
                "Product_Name": s["Product_Name"],
                "Category": s["Category"],
                "Warehouse_ID": wh_id,
                "Warehouse_Location": s["Warehouse_Location"],
                "Current_Stock": current_stock,
                "Reorder_Threshold": threshold,
                "Recent_Weekly_Avg": round(roll_3, 1),
                "Predicted_Demand": predicted_demand,
                "Demand_Trend": demand_trend,
                "Risk_Tier": risk_tier,
                "Risk_Label": risk_label,
                "Recommended_Action": recommended_action,
                "Model_RMSE": rmse,
                "Generated_At": generated_at,
            }
        )

    if persist and results:
        with conn:
            cur.execute("DELETE FROM Predictive_Logs")
            cur.executemany(
                """
                INSERT INTO Predictive_Logs
                    (Product_ID, Warehouse_ID, Predicted_Demand, Recommended_Action, Generated_At, Model_RMSE, Risk_Tier)
                VALUES (?, ?, ?, ?, ?, ?, ?)
                """,
                [
                    (
                        r["Product_ID"],
                        r["Warehouse_ID"],
                        r["Predicted_Demand"],
                        r["Recommended_Action"],
                        r["Generated_At"],
                        r["Model_RMSE"],
                        r["Risk_Tier"],
                    )
                    for r in results
                ],
            )

    conn.close()
    return {
        "status": "ok",
        "algorithm": "RandomForestRegressor (28 CART Decision Trees)",
        "rmse": rmse,
        "n_samples": len(dataset),
        "n_trees": 28,
        "promo_next_week": bool(promo_next_week),
        "generated_at": generated_at,
        "predictions": results,
    }


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description="OptiChain Python ML Forecast Engine")
    parser.add_argument("--db", required=True, help="Path to SQLite database")
    parser.add_argument("--promo", type=int, default=0, help="Promotional indicator for next week (0 or 1)")
    parser.add_argument("--no-persist", action="store_true", help="Do not write to Predictive_Logs")
    args = parser.parse_args()

    output = run_forecast(args.db, promo_next_week=args.promo, persist=not args.no_persist)
    print(json.dumps(output))
