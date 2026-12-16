"""
OptiChain DBMS - Standalone Python FastAPI + MySQL Backend
Institution: Bahauddin Zakariya University, Multan - CASPAM
Student: Rashid Akram (BSE 24, Roll No. 23-14)

Run locally with MySQL 8.0:
  pip install -r requirements.txt
  export MYSQL_HOST=localhost MYSQL_USER=root MYSQL_PASSWORD=your_pw MYSQL_DB=optichain_dbms
  export JWT_SECRET=replace_with_random_secret
  uvicorn main:app --host 0.0.0.0 --port 8000 --reload
"""

import os
import secrets
from datetime import datetime, timedelta
from typing import Optional

import jwt
import mysql.connector
from fastapi import Depends, FastAPI, HTTPException, status
from fastapi.middleware.cors import CORSMiddleware
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from passlib.hash import bcrypt
from pydantic import BaseModel, Field

from ml_pipeline import train_and_predict_mysql

app = FastAPI(title="OptiChain DBMS API (FastAPI + MySQL)")
security = HTTPBearer()
JWT_SECRET = os.environ.get("JWT_SECRET") or secrets.token_hex(32)

allowed_origins = [
    origin.strip()
    for origin in os.environ.get(
        "ALLOWED_ORIGINS",
        "http://localhost:3000,https://optichain-dbms.vercel.app",
    ).split(",")
    if origin.strip()
]

app.add_middleware(
    CORSMiddleware,
    allow_origins=allowed_origins,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


@app.get("/")
def root_status():
    return {
        "service": "OptiChain DBMS FastAPI Backend",
        "status": "ok",
        "health": "/api/health",
    }


@app.get("/api/health")
def health_check():
    return {"status": "ok", "engine": "FastAPI + MySQL + Scikit-learn"}


def get_db():
    conn = mysql.connector.connect(
        host=os.environ.get("MYSQL_HOST", "localhost"),
        user=os.environ.get("MYSQL_USER", "root"),
        password=os.environ.get("MYSQL_PASSWORD", ""),
        database=os.environ.get("MYSQL_DB", "optichain_dbms"),
    )
    try:
        yield conn
    finally:
        conn.close()


def get_current_user(creds: HTTPAuthorizationCredentials = Depends(security)):
    try:
        return jwt.decode(creds.credentials, JWT_SECRET, algorithms=["HS256"])
    except jwt.PyJWTError:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Invalid token")


def require_roles(*roles):
    def checker(user=Depends(get_current_user)):
        if user.get("role") not in roles:
            raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Forbidden for current role")
        return user
    return checker


class LoginPayload(BaseModel):
    email: str
    password: str


class SalePayload(BaseModel):
    product_id: int
    warehouse_id: int
    quantity_sold: int = Field(gt=0)
    promotional_active: int = Field(ge=0, le=1)


@app.post("/api/auth/login")
def login(payload: LoginPayload, conn=Depends(get_db)):
    cur = conn.cursor(dictionary=True)
    cur.execute("SELECT * FROM Users WHERE Email = %s", (payload.email,))
    user = cur.fetchone()
    if not user or not bcrypt.verify(payload.password, user["Password_Hash"]):
        raise HTTPException(status_code=401, detail="Invalid credentials")
    token = jwt.encode(
        {
            "sub": user["User_ID"],
            "email": user["Email"],
            "role": user["Role"],
            "exp": datetime.utcnow() + timedelta(hours=12),
        },
        JWT_SECRET,
        algorithm="HS256",
    )
    return {"token": token, "user": {"id": user["User_ID"], "name": user["Full_Name"], "role": user["Role"]}}


@app.get("/api/products")
def list_products(conn=Depends(get_db), user=Depends(get_current_user)):
    cur = conn.cursor(dictionary=True)
    cur.execute("SELECT * FROM Products ORDER BY Product_ID")
    return cur.fetchall()


@app.post("/api/sales")
def record_sale(
    payload: SalePayload,
    conn=Depends(get_db),
    user=Depends(require_roles("Admin", "Inventory Manager", "Cashier")),
):
    cur = conn.cursor(dictionary=True)
    try:
        conn.start_transaction()
        cur.execute(
            "SELECT Quantity_On_Hand FROM Inventory_Stock WHERE Product_ID = %s AND Warehouse_ID = %s FOR UPDATE",
            (payload.product_id, payload.warehouse_id),
        )
        stock = cur.fetchone()
        if not stock or stock["Quantity_On_Hand"] < payload.quantity_sold:
            raise HTTPException(status_code=400, detail="Insufficient stock in selected warehouse")

        cur.execute("SELECT Base_Price FROM Products WHERE Product_ID = %s", (payload.product_id,))
        prod = cur.fetchone()
        if not prod:
            raise HTTPException(status_code=404, detail="Product not found")

        revenue = round(float(prod["Base_Price"]) * payload.quantity_sold * (0.92 if payload.promotional_active else 1.0), 2)

        cur.execute(
            "UPDATE Inventory_Stock SET Quantity_On_Hand = Quantity_On_Hand - %s WHERE Product_ID = %s AND Warehouse_ID = %s",
            (payload.quantity_sold, payload.product_id, payload.warehouse_id),
        )
        cur.execute(
            """
            INSERT INTO Historical_Sales
                (Product_ID, Warehouse_ID, Quantity_Sold, Total_Revenue, Promotional_Active)
            VALUES (%s, %s, %s, %s, %s)
            """,
            (payload.product_id, payload.warehouse_id, payload.quantity_sold, revenue, payload.promotional_active),
        )
        conn.commit()
        return {"status": "recorded", "total_revenue": revenue}
    except Exception:
        conn.rollback()
        raise


@app.post("/api/predictions/run")
def run_ml_predictions(
    promo_next_week: int = 0,
    conn=Depends(get_db),
    user=Depends(require_roles("Admin", "Inventory Manager")),
):
    return train_and_predict_mysql(conn, promo_next_week=promo_next_week)
