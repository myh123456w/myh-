# -*- coding: utf-8 -*-
"""
校园线上点餐服务平台 —— 课程原型系统
后端：Python 标准库 http.server + SQLite（零第三方依赖，双击即可运行）
支付全部为模拟流程，不涉及真实资金。
"""
import json
import os
import re
import sqlite3
import sys
import hashlib
import base64
import secrets
import threading
from datetime import datetime, timedelta
from http.server import ThreadingHTTPServer, BaseHTTPRequestHandler
from urllib.parse import urlparse, parse_qs

BASE = os.path.dirname(os.path.abspath(__file__))
if getattr(sys, "frozen", False):
    # 打包成 exe 后：资源在解包目录，数据库放 exe 同目录（可写、可持久）
    BASE = os.path.dirname(os.path.abspath(sys.executable))
    RES = getattr(sys, "_MEIPASS", BASE)
else:
    RES = BASE
DB_PATH = os.environ.get("DB_PATH") or os.path.join(BASE, "campus_order.db")   # 云平台可指定持久盘路径
STATIC = os.path.join(RES, "static")
UPLOAD_DIR = os.environ.get("UPLOAD_DIR") or (
    os.path.join(BASE, "static", "uploads") if getattr(sys, "frozen", False) else os.path.join(STATIC, "uploads"))
os.makedirs(UPLOAD_DIR, exist_ok=True)
SESSIONS = {}
LOCK = threading.RLock()
HOST = os.environ.get("ORDER_HOST", "0.0.0.0")  # 0.0.0.0 = 允许同局域网/云平台访问；只想本机用就设成 127.0.0.1
PORT = int(os.environ.get("PORT", "8848"))      # 云平台（Render/Railway 等）会注入 PORT


# ---------------------------------------------------------------- 工具函数
def now():
    return datetime.now()


def ts(dt=None):
    return (dt or now()).strftime("%Y-%m-%d %H:%M:%S")


def today():
    return now().strftime("%Y-%m-%d")


def hash_pwd(pwd, salt="campus"):
    return hashlib.sha256((salt + pwd).encode("utf-8")).hexdigest()


def connect():
    conn = sqlite3.connect(DB_PATH, timeout=15)
    conn.row_factory = sqlite3.Row
    conn.execute("PRAGMA journal_mode=WAL")
    return conn


def rows(cur):
    return [dict(r) for r in cur.fetchall()]


def one(cur):
    r = cur.fetchone()
    return dict(r) if r else None


def setting(conn, key, default=None):
    r = conn.execute("SELECT value FROM settings WHERE key=?", (key,)).fetchone()
    return r["value"] if r else default


def notify(conn, user_id, title, content, kind="system"):
    conn.execute(
        "INSERT INTO notifications(user_id,title,content,kind,is_read,created_at) VALUES(?,?,?,?,0,?)",
        (user_id, title, content, kind, ts()),
    )


# ---------------------------------------------------------------- 建表
SCHEMA = """
CREATE TABLE IF NOT EXISTS users(
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  username TEXT UNIQUE NOT NULL,
  password TEXT NOT NULL,
  role TEXT NOT NULL,
  name TEXT,
  phone TEXT,
  student_no TEXT,
  dorm TEXT,
  avatar TEXT DEFAULT '',
  status TEXT DEFAULT 'active',
  stall_id INTEGER,
  created_at TEXT
);
CREATE TABLE IF NOT EXISTS canteens(
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  location TEXT,
  sort INTEGER DEFAULT 0,
  status TEXT DEFAULT 'open',
  cover TEXT
);
CREATE TABLE IF NOT EXISTS stalls(
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  canteen_id INTEGER,
  owner_id INTEGER,
  name TEXT NOT NULL,
  category TEXT,
  license TEXT,
  health_cert TEXT,
  license_img TEXT DEFAULT '',
  health_cert_img TEXT DEFAULT '',
  hours TEXT DEFAULT '10:30-13:30,16:30-19:30',
  business_open INTEGER DEFAULT 1,
  auto_accept INTEGER DEFAULT 0,
  daily_limit INTEGER DEFAULT 200,
  rating REAL DEFAULT 5.0,
  status TEXT DEFAULT 'pending',
  reject_reason TEXT,
  cover TEXT,
  created_at TEXT
);
CREATE TABLE IF NOT EXISTS categories(
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  sort INTEGER DEFAULT 0
);
CREATE TABLE IF NOT EXISTS dishes(
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  stall_id INTEGER NOT NULL,
  name TEXT NOT NULL,
  category_id INTEGER,
  price REAL NOT NULL,
  image TEXT,
  spec_options TEXT DEFAULT '{}',
  ingredients TEXT,
  allergens TEXT,
  daily_stock INTEGER DEFAULT 50,
  sold_today INTEGER DEFAULT 0,
  stock_date TEXT,
  on_shelf INTEGER DEFAULT 1,
  spicy INTEGER DEFAULT 0,
  is_veg INTEGER DEFAULT 0,
  sales_total INTEGER DEFAULT 0,
  rating REAL DEFAULT 5.0,
  created_at TEXT
);
CREATE TABLE IF NOT EXISTS cart(
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL,
  dish_id INTEGER NOT NULL,
  spec TEXT DEFAULT '',
  qty INTEGER DEFAULT 1,
  created_at TEXT
);
CREATE TABLE IF NOT EXISTS orders(
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  order_no TEXT UNIQUE,
  student_id INTEGER NOT NULL,
  stall_id INTEGER NOT NULL,
  pickup_type TEXT DEFAULT 'self',
  dorm TEXT,
  reserve_time TEXT,
  remark TEXT,
  amount REAL DEFAULT 0,
  pay_status TEXT DEFAULT 'unpaid',
  status TEXT DEFAULT 'PENDING',
  pickup_code TEXT,
  courier_id INTEGER,
  proof TEXT DEFAULT '',
  cancel_reason TEXT,
  created_at TEXT,
  accepted_at TEXT,
  ready_at TEXT,
  picked_at TEXT,
  delivered_at TEXT,
  done_at TEXT
);
CREATE TABLE IF NOT EXISTS order_items(
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  order_id INTEGER,
  dish_id INTEGER,
  dish_name TEXT,
  spec TEXT,
  price REAL,
  qty INTEGER,
  subtotal REAL
);
CREATE TABLE IF NOT EXISTS reviews(
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  order_id INTEGER,
  user_id INTEGER,
  stall_id INTEGER,
  stars INTEGER,
  content TEXT,
  reply TEXT,
  visible INTEGER DEFAULT 1,
  appeal TEXT DEFAULT '',
  appeal_status TEXT DEFAULT '',
  created_at TEXT
);
CREATE TABLE IF NOT EXISTS complaints(
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  order_id INTEGER,
  user_id INTEGER,
  stall_id INTEGER,
  type TEXT,
  content TEXT,
  evidence TEXT,
  status TEXT DEFAULT 'pending',
  result TEXT,
  action TEXT,
  handled_at TEXT,
  created_at TEXT
);
CREATE TABLE IF NOT EXISTS favorites(
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER,
  type TEXT,
  target_id INTEGER
);
CREATE TABLE IF NOT EXISTS notifications(
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER,
  title TEXT,
  content TEXT,
  kind TEXT DEFAULT 'system',
  is_read INTEGER DEFAULT 0,
  created_at TEXT
);
CREATE TABLE IF NOT EXISTS violations(
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  stall_id INTEGER,
  order_id INTEGER,
  type TEXT,
  detail TEXT,
  action TEXT,
  created_at TEXT
);
CREATE TABLE IF NOT EXISTS settings(
  key TEXT PRIMARY KEY,
  value TEXT
);
"""

DEFAULT_SETTINGS = {
    "auto_cancel_minutes": "10",
    "delivery_fee": "2",
    "min_reserve_minutes": "20",
    "review_need_audit": "0",
    "stall_accept_limit": "40",
}


def ensure_column(conn, table, col, ddl):
    cols = [r["name"] for r in conn.execute("PRAGMA table_info(%s)" % table).fetchall()]
    if col not in cols:
        conn.execute("ALTER TABLE %s ADD COLUMN %s %s" % (table, col, ddl))


TASTE_MAP = [
    ("宫保鸡丁", 1, 0), ("鱼香肉丝", 1, 0), ("麻婆豆腐", 1, 0), ("牛肉拉面", 1, 0),
    ("番茄鸡蛋面", 0, 1), ("杨枝甘露", 0, 1), ("柠檬蜂蜜茶", 0, 1), ("红烧肉套餐", 0, 0),
    ("番茄炒蛋套餐", 0, 1), ("咖喱鸡块饭", 0, 0), ("蒸饺（10只）", 0, 0), ("拌面", 0, 1),
    ("烤鸡腿饭", 0, 0), ("香辣鸡排饭", 1, 0), ("石锅拌饭", 1, 0),
]


def backfill_taste(conn):
    """给菜品补口味/荤素标签（对新库与旧库都幂等）"""
    if not conn.execute("SELECT 1 FROM dishes WHERE spicy=1 OR is_veg=1 LIMIT 1").fetchone():
        for dname, spicy, veg in TASTE_MAP:
            conn.execute("UPDATE dishes SET spicy=?, is_veg=? WHERE name=?", (spicy, veg, dname))


def migrate(conn):
    """兼容旧数据库：缺少的字段自动补上"""
    ensure_column(conn, "users", "avatar", "TEXT DEFAULT ''")
    ensure_column(conn, "dishes", "spicy", "INTEGER DEFAULT 0")
    ensure_column(conn, "dishes", "is_veg", "INTEGER DEFAULT 0")
    ensure_column(conn, "orders", "proof", "TEXT DEFAULT ''")
    ensure_column(conn, "reviews", "appeal", "TEXT DEFAULT ''")
    ensure_column(conn, "reviews", "appeal_status", "TEXT DEFAULT ''")
    ensure_column(conn, "stalls", "license_img", "TEXT DEFAULT ''")
    ensure_column(conn, "stalls", "health_cert_img", "TEXT DEFAULT ''")
    backfill_taste(conn)


def seed():
    with LOCK, connect() as conn:
        conn.executescript(SCHEMA)
        conn.commit()
        migrate(conn)
        conn.commit()
        for k, v in DEFAULT_SETTINGS.items():
            conn.execute("INSERT OR IGNORE INTO settings(key,value) VALUES(?,?)", (k, v))
        if conn.execute("SELECT COUNT(*) c FROM users").fetchone()["c"]:
            return
        # 分类
        cats = ["主食", "小炒", "面食", "饮品", "套餐"]
        for i, c in enumerate(cats):
            conn.execute("INSERT INTO categories(name,sort) VALUES(?,?)", (c, i))
        # 食堂
        canteens = [
            ("第一食堂", "生活区 A 栋一层", 1),
            ("第二食堂", "生活区 C 栋二层", 2),
            ("风味餐厅", "东门美食街", 3),
        ]
        for n, loc, s in canteens:
            conn.execute("INSERT INTO canteens(name,location,sort,status) VALUES(?,?,?,'open')", (n, loc, s))

        def user(username, pwd, role, name, stall_id=None, dorm="6号楼"):
            cur = conn.execute(
                "INSERT INTO users(username,password,role,name,phone,student_no,dorm,status,stall_id,created_at)"
                " VALUES(?,?,?,?,?,?,?, 'active',?,?)",
                (username, hash_pwd(pwd), role, name, "1380000" + str(secrets.randbelow(9000) + 1000),
                 str(20240000 + secrets.randbelow(9000)), dorm, stall_id, ts()),
            )
            return cur.lastrowid

        stu = user("student", "123456", "student", "李同学", dorm="6号楼")
        user("student2", "123456", "student", "王同学", dorm="3号楼")
        courier = user("courier", "123456", "courier", "陈师傅")
        user("courier2", "123456", "courier", "刘师傅")
        reviewer = user("reviewer", "123456", "reviewer", "后勤张老师")
        admin = user("admin", "123456", "admin", "平台管理员")

        stalls = [
            (1, "川味小炒", "小炒", "approved", 1, 4.8, "🌶️"),
            (1, "兰州拉面", "面食", "approved", 1, 4.6, "🍜"),
            (1, "鲜果茶饮", "饮品", "approved", 1, 4.9, "🥤"),
            (2, "家常快餐", "套餐", "approved", 1, 4.5, "🍱"),
            (2, "福建沙县", "主食", "approved", 1, 4.4, "🥟"),
            (3, "烤肉拌饭", "主食", "approved", 1, 4.7, "🍚"),
        ]
        stall_owner = {}
        for cid, name, cat, status, open_, rating, cover in stalls:
            owner = user("shop" + str(len(stall_owner) + 1), "123456", "merchant", name + "店长", dorm="")
            cur = conn.execute(
                "INSERT INTO stalls(canteen_id,owner_id,name,category,license,health_cert,hours,business_open,"
                "auto_accept,daily_limit,rating,status,cover,created_at)"
                " VALUES(?,?,?,?,?,?, '10:30-13:30,16:30-19:30',?,0,200,?,?,?,?)",
                (cid, owner, name, cat, "JY" + str(100000 + secrets.randbelow(899999)),
                 "JK" + str(100000 + secrets.randbelow(899999)), open_, rating, status, cover, ts()),
            )
            sid = cur.lastrowid
            conn.execute("UPDATE users SET stall_id=? WHERE id=?", (sid, owner))
            stall_owner[sid] = owner
        # 一个待审核档口
        pend_owner = user("shop7", "123456", "merchant", "新档口申请", dorm="")
        conn.execute(
            "INSERT INTO stalls(canteen_id,owner_id,name,category,license,health_cert,hours,business_open,"
            "auto_accept,daily_limit,rating,status,cover,created_at)"
            " VALUES(3,?,?,?,?,?, '11:00-14:00,17:00-20:00',0,0,100,5.0,'pending','🍢',?)",
            (pend_owner, "深夜烧烤", "烧烤", "JY778123", "JK889210", ts()),
        )
        conn.execute("UPDATE users SET stall_id=(SELECT MAX(id) FROM stalls) WHERE id=?", (pend_owner,))

        dishes = [
            (1, 2, "宫保鸡丁", 28, "🍗", "鸡腿肉、花生、干辣椒", "花生", 60, 320,
             {"份量": [{"name": "大份", "delta": 6}, {"name": "小份", "delta": 0}],
              "辣度": [{"name": "不辣", "delta": 0}, {"name": "微辣", "delta": 0}, {"name": "中辣", "delta": 0}]}),
            (1, 2, "鱼香肉丝", 26, "🥘", "猪里脊、木耳、胡萝卜", "无", 50, 280,
             {"份量": [{"name": "大份", "delta": 5}, {"name": "小份", "delta": 0}]}),
            (1, 2, "麻婆豆腐", 18, "🍲", "嫩豆腐、牛肉末", "大豆", 40, 210,
             {"辣度": [{"name": "微辣", "delta": 0}, {"name": "中辣", "delta": 0}, {"name": "特辣", "delta": 0}]}),
            (2, 3, "牛肉拉面", 22, "🍜", "手工面、牛腱肉、香菜", "小麦", 80, 540,
             {"份量": [{"name": "加面", "delta": 3}, {"name": "标准", "delta": 0}],
              "辣度": [{"name": "不辣", "delta": 0}, {"name": "微辣", "delta": 0}]}),
            (2, 3, "番茄鸡蛋面", 15, "🍅", "面条、番茄、鸡蛋", "小麦、蛋", 60, 360, {}),
            (3, 4, "杨枝甘露", 16, "🥭", "芒果、西米、椰浆", "乳制品", 40, 300,
             {"规格": [{"name": "中杯", "delta": 0}, {"name": "大杯", "delta": 4}]}),
            (3, 4, "柠檬蜂蜜茶", 12, "🍋", "柠檬、蜂蜜、绿茶", "无", 60, 420,
             {"规格": [{"name": "中杯", "delta": 0}, {"name": "大杯", "delta": 3}]}),
            (4, 5, "红烧肉套餐", 24, "🍱", "五花肉、青菜、米饭", "无", 50, 260,
             {"份量": [{"name": "标准", "delta": 0}, {"name": "加饭", "delta": 2}]}),
            (4, 5, "番茄炒蛋套餐", 16, "🍳", "番茄、鸡蛋、米饭", "蛋", 60, 310, {}),
            (4, 5, "咖喱鸡块饭", 20, "🍛", "鸡腿肉、土豆、咖喱", "无", 45, 190,
             {"辣度": [{"name": "不辣", "delta": 0}, {"name": "微辣", "delta": 0}]}),
            (5, 1, "蒸饺（10只）", 14, "🥟", "猪肉、白菜、面皮", "小麦", 70, 300, {}),
            (5, 1, "拌面", 13, "🍝", "面条、花生酱、青菜", "小麦、花生", 60, 240, {}),
            (6, 1, "烤鸡腿饭", 19, "🍗", "鸡腿、米饭、时蔬", "无", 80, 460,
             {"辣度": [{"name": "不辣", "delta": 0}, {"name": "微辣", "delta": 0}, {"name": "中辣", "delta": 0}]}),
            (6, 1, "香辣鸡排饭", 21, "🍖", "鸡排、米饭、酱汁", "无", 60, 330,
             {"辣度": [{"name": "微辣", "delta": 0}, {"name": "中辣", "delta": 0}]}),
            (6, 1, "石锅拌饭", 23, "🍲", "米饭、牛肉、韩式辣酱", "蛋", 40, 210, {}),
        ]
        for st, cat, name, price, img, ing, aller, stock, sales, specs in dishes:
            conn.execute(
                "INSERT INTO dishes(stall_id,name,category_id,price,image,spec_options,ingredients,allergens,"
                "daily_stock,sold_today,stock_date,on_shelf,sales_total,rating,created_at)"
                " VALUES(?,?,?,?,?,?,?,?,?,0,?,1,?,4.7,?)",
                (st, name, cat, price, img, json.dumps(specs, ensure_ascii=False), ing, aller,
                 stock, today(), sales, ts()),
            )

        # 口味 / 荤素标签（1=辣 / 1=素）
        backfill_taste(conn)

        # 示例历史订单，便于看板与评价区有数据（集中在就餐高峰时段）
        dish_rows = rows(conn.execute("SELECT id,stall_id,name,price FROM dishes ORDER BY id"))
        by_stall = {}
        for d in dish_rows:
            by_stall.setdefault(d["stall_id"], []).append(d)
        seed_orders = [
            (1, 11, 20, "self", 5, "出餐很快，味道也不错"),
            (2, 11, 45, "self", 5, "拉面劲道，汤头很香"),
            (4, 12, 5, "delivery", 5, "送到宿舍楼下，还是热的"),
            (6, 12, 10, "self", 4, "份量足，就是稍微有点咸"),
            (1, 12, 18, "self", 5, ""),
            (3, 12, 25, "self", 5, "杨枝甘露真材实料"),
            (5, 12, 30, "delivery", 4, ""),
            (2, 12, 40, "self", 5, "性价比很高"),
            (4, 17, 35, "delivery", 5, "配送很准时"),
            (6, 17, 50, "self", 5, ""),
            (1, 18, 5, "self", 4, "宫保鸡丁花生给得足"),
            (3, 18, 15, "delivery", 5, ""),
            (2, 18, 22, "self", 5, "番茄鸡蛋面很家常"),
            (5, 18, 30, "self", 4, ""),
            (4, 19, 2, "delivery", 5, "包装很用心"),
        ]
        for i, (sid, hh, mm, ptype, stars, text) in enumerate(seed_orders):
            created = now().replace(hour=hh, minute=mm, second=0, microsecond=0)
            if created > now():
                created = created - timedelta(days=1)
            accepted = created + timedelta(minutes=2)
            ready = accepted + timedelta(minutes=8 + i % 6)
            done = ready + timedelta(minutes=6)
            d = by_stall[sid][i % len(by_stall[sid])]
            qty = 1 + i % 2
            amount = round(d["price"] * qty, 2)
            oid = conn.execute(
                "INSERT INTO orders(order_no,student_id,stall_id,pickup_type,dorm,reserve_time,remark,amount,"
                "pay_status,status,pickup_code,courier_id,created_at,accepted_at,ready_at,picked_at,delivered_at,done_at)"
                " VALUES(?,?,?,?,?,?,?,?,'paid','DONE',?,?,?,?,?,?,?,?)",
                ("20261201" + str(100 + i), stu if i % 2 == 0 else 2, sid, ptype,
                 "6号楼东侧取餐点" if ptype == "delivery" else None, "", "",
                 amount, f"{chr(65 + sid - 1)}{i + 1:03d}",
                 courier if ptype == "delivery" else None,
                 ts(created), ts(accepted), ts(ready), ts(ready), ts(done) if ptype == "delivery" else None,
                 ts(done)),
            ).lastrowid
            conn.execute(
                "INSERT INTO order_items(order_id,dish_id,dish_name,spec,price,qty,subtotal)"
                " VALUES(?,?,?,?,?,?,?)",
                (oid, d["id"], d["name"], "", d["price"], qty, amount),
            )
            if stars:
                conn.execute(
                    "INSERT INTO reviews(order_id,user_id,stall_id,stars,content,visible,created_at)"
                    " VALUES(?,?,?,?,?,1,?)",
                    (oid, stu if i % 2 == 0 else 2, sid, stars, text, ts(done)),
                )
                conn.execute("UPDATE dishes SET sold_today=sold_today+?, sales_total=sales_total+? WHERE id=?",
                             (qty, qty, d["id"]))
        # 今日若干订单，保证“今日”统计与高峰曲线都有数据
        for j in range(5):
            created = now() - timedelta(minutes=90 - j * 16)
            sid = [1, 2, 4, 6, 3][j]
            d = by_stall[sid][j % len(by_stall[sid])]
            accepted = created + timedelta(minutes=1)
            ready = accepted + timedelta(minutes=7 + j)
            done = ready + timedelta(minutes=4)
            oid = conn.execute(
                "INSERT INTO orders(order_no,student_id,stall_id,pickup_type,dorm,reserve_time,remark,amount,"
                "pay_status,status,pickup_code,created_at,accepted_at,ready_at,picked_at,done_at)"
                " VALUES(?,?,?,?,?,?,?,?,'paid','DONE',?,?,?,?,?,?)",
                (now().strftime("%Y%m%d") + str(700 + j), stu, sid, "self", None, "", "",
                 d["price"], f"{chr(65 + sid - 1)}{20 + j:03d}",
                 ts(created), ts(accepted), ts(ready), ts(ready), ts(done)),
            ).lastrowid
            conn.execute(
                "INSERT INTO order_items(order_id,dish_id,dish_name,spec,price,qty,subtotal)"
                " VALUES(?,?,?,?,?,1,?)", (oid, d["id"], d["name"], "", d["price"], d["price"]))
            conn.execute("UPDATE dishes SET sold_today=sold_today+1, sales_total=sales_total+1 WHERE id=?",
                         (d["id"],))
        # 档口评分按评价重算
        conn.execute(
            "UPDATE stalls SET rating=ROUND(COALESCE((SELECT AVG(stars) FROM reviews r WHERE r.stall_id=stalls.id"
            " AND r.visible=1),5.0),2)")
        conn.execute(
            "INSERT INTO complaints(order_id,user_id,stall_id,type,content,evidence,status,created_at)"
            " VALUES(1,?,(SELECT stall_id FROM orders WHERE id=1),'缺斤少两','实际份量比图片少很多','已拍照留证', 'pending',?)",
            (stu, ts()),
        )
        conn.commit()


# ---------------------------------------------------------------- 业务辅助
STATUS_TEXT = {
    "PENDING": "待接单", "MAKING": "制作中", "READY": "待取餐", "DELIVERING": "配送中",
    "DONE": "已完成", "CANCELED": "已取消", "COMPLAINING": "投诉中",
}
ROLE_TEXT = {
    "student": "学生用户", "merchant": "档口商家", "courier": "配送员",
    "reviewer": "后勤审核员", "admin": "平台管理员",
}


def reset_stock(conn):
    conn.execute(
        "UPDATE dishes SET sold_today=0, stock_date=? WHERE stock_date IS NULL OR stock_date<>?",
        (today(), today()),
    )


def auto_cancel_timeout(conn):
    minutes = int(setting(conn, "auto_cancel_minutes", "10") or 10)
    deadline = ts(now() - timedelta(minutes=minutes))
    cur = conn.execute(
        "SELECT * FROM orders WHERE status='PENDING' AND (accepted_at IS NULL) AND created_at< ?",
        (deadline,),
    )
    for o in cur.fetchall():
        conn.execute(
            "UPDATE orders SET status='CANCELED', cancel_reason='商家超时未接单，系统自动取消' WHERE id=?",
            (o["id"],),
        )
        restore_stock(conn, o["id"])
        notify(conn, o["student_id"], "订单已自动取消",
               f"订单 {o['order_no']} 因商家超时未接单已自动取消，库存已释放。")


def restore_stock(conn, order_id):
    for it in conn.execute("SELECT * FROM order_items WHERE order_id=?", (order_id,)).fetchall():
        conn.execute(
            "UPDATE dishes SET sold_today=MAX(sold_today-?,0), sales_total=MAX(sales_total-?,0) WHERE id=?",
            (it["qty"], it["qty"], it["dish_id"]),
        )


def dish_payload(d, stall=None):
    d = dict(d)
    d["spec_options"] = json.loads(d.get("spec_options") or "{}")
    d["remain"] = max(0, (d.get("daily_stock") or 0) - (d.get("sold_today") or 0))
    d["soldout"] = d["remain"] <= 0
    d["on_sale"] = bool(d.get("on_shelf")) and not d["soldout"] and (stall is None or stall.get("business_open"))
    return d


def next_pickup_code(conn, stall_id):
    n = conn.execute(
        "SELECT COUNT(*) c FROM orders WHERE stall_id=? AND date(created_at)=date('now','localtime')",
        (stall_id,),
    ).fetchone()["c"]
    prefix = "ABCDEFGH"[min(stall_id - 1, 7)]
    return f"{prefix}{n + 1:03d}"


ROUTES = []


def route(method, pattern, roles=None):
    def deco(fn):
        ROUTES.append((method, re.compile("^" + pattern + "$"), fn, roles))
        return fn
    return deco


class ApiError(Exception):
    def __init__(self, msg, code=400):
        self.msg = msg
        self.code = code


def need(user, *roles):
    if not user:
        raise ApiError("请先登录", 401)
    if roles and user["role"] not in roles:
        raise ApiError("无权访问该功能", 403)
    return user


def body_of(req):
    length = int(req.headers.get("Content-Length") or 0)
    if not length:
        return {}
    try:
        return json.loads(req.rfile.read(length).decode("utf-8") or "{}")
    except Exception:
        return {}


# ---------------------------------------------------------------- 认证
@route("POST", "/api/register")
def register(req, m, b, u):
    username = (b.get("username") or "").strip()
    pwd = b.get("password") or ""
    if len(username) < 3 or len(pwd) < 6:
        raise ApiError("账号至少 3 位，密码至少 6 位")
    with LOCK, connect() as conn:
        if conn.execute("SELECT 1 FROM users WHERE username=?", (username,)).fetchone():
            raise ApiError("该账号已存在")
        cur = conn.execute(
            "INSERT INTO users(username,password,role,name,phone,student_no,dorm,status,created_at)"
            " VALUES(?,?,'student',?,?,?,?, 'active',?)",
            (username, hash_pwd(pwd), b.get("name") or username, b.get("phone") or "",
             b.get("student_no") or "", b.get("dorm") or "", ts()),
        )
        notify(conn, cur.lastrowid, "欢迎使用校园点餐", "完善宿舍楼栋信息后即可下单配送。")
        return {"id": cur.lastrowid}


@route("POST", "/api/login")
def login(req, m, b, u):
    username = (b.get("username") or "").strip()
    pwd = b.get("password") or ""
    with LOCK, connect() as conn:
        row = conn.execute("SELECT * FROM users WHERE username=?", (username,)).fetchone()
        if not row or row["password"] != hash_pwd(pwd):
            raise ApiError("账号或密码错误")
        if row["status"] != "active":
            raise ApiError("账号已被冻结，请联系平台管理员")
        token = secrets.token_hex(16)
        SESSIONS[token] = row["id"]
        return {"token": token, "user": public_user(dict(row))}


def public_user(u):
    return {
        "id": u["id"], "username": u["username"], "role": u["role"], "name": u["name"],
        "phone": u.get("phone"), "student_no": u.get("student_no"), "dorm": u.get("dorm"),
        "avatar": u.get("avatar") or "", "status": u["status"], "stall_id": u.get("stall_id"),
    }


@route("POST", "/api/upload")
def upload_image(req, m, b, u):
    """图片上传：base64 直传，校验类型、大小与文件头，存入 static/uploads"""
    need(u)
    data = b.get("data") or ""
    mm = re.match(r"^data:image/(png|jpeg|jpg|webp);base64,(.+)$", data, re.S)
    if not mm:
        raise ApiError("仅支持 PNG / JPG / WEBP 格式的图片")
    kind = mm.group(1)
    try:
        raw = base64.b64decode(mm.group(2))
    except Exception:
        raise ApiError("图片数据损坏，请重新选择文件")
    if len(raw) > 2 * 1024 * 1024:
        raise ApiError("图片不能超过 2MB，请压缩后再上传")
    if len(raw) < 64:
        raise ApiError("图片内容为空")
    # 文件头校验，防止改扩展名的恶意文件
    if kind == "png" and not raw.startswith(b"\x89PNG\r\n\x1a\n"):
        raise ApiError("文件内容不是有效的 PNG 图片")
    if kind in ("jpeg", "jpg") and not raw.startswith(b"\xff\xd8\xff"):
        raise ApiError("文件内容不是有效的 JPG 图片")
    if kind == "webp" and not (raw[:4] == b"RIFF" and raw[8:12] == b"WEBP"):
        raise ApiError("文件内容不是有效的 WEBP 图片")
    ext = "jpg" if kind in ("jpeg", "jpg") else kind
    name = f"{u['id']}_{secrets.token_hex(8)}.{ext}"
    with open(os.path.join(UPLOAD_DIR, name), "wb") as f:
        f.write(raw)
    return {"url": "/uploads/" + name, "size": len(raw), "type": ext}


@route("GET", "/api/me")
def me(req, m, b, u):
    need(u)
    return public_user(u)


@route("POST", "/api/logout")
def logout(req, m, b, u):
    SESSIONS.pop(req.headers.get("X-Token"), None)
    return {"ok": True}


@route("POST", "/api/profile")
def update_profile(req, m, b, u):
    need(u)
    with LOCK, connect() as conn:
        conn.execute(
            "UPDATE users SET name=?,phone=?,dorm=?,avatar=? WHERE id=?",
            (b.get("name") or u["name"], b.get("phone") or u["phone"], b.get("dorm") or u["dorm"],
             b.get("avatar", u.get("avatar") or ""), u["id"]),
        )
    return {"ok": True}


@route("POST", "/api/password")
def change_pwd(req, m, b, u):
    need(u)
    if hash_pwd(b.get("old") or "") != u["password"]:
        raise ApiError("原密码不正确")
    if len(b.get("new") or "") < 6:
        raise ApiError("新密码至少 6 位")
    with LOCK, connect() as conn:
        conn.execute("UPDATE users SET password=? WHERE id=?", (hash_pwd(b["new"]), u["id"]))
    return {"ok": True}


# ---------------------------------------------------------------- 公共数据
@route("GET", "/api/meta")
def meta(req, m, b, u):
    with connect() as conn:
        reset_stock(conn)
        conn.commit()
        return {
            "canteens": rows(conn.execute("SELECT * FROM canteens ORDER BY sort,id")),
            "categories": rows(conn.execute("SELECT * FROM categories ORDER BY sort,id")),
            "settings": {
                "delivery_fee": float(setting(conn, "delivery_fee", "2")),
                "min_reserve_minutes": int(setting(conn, "min_reserve_minutes", "20")),
                "auto_cancel_minutes": int(setting(conn, "auto_cancel_minutes", "10")),
            },
        }


@route("GET", "/api/canteens")
def list_canteens(req, m, b, u):
    with connect() as conn:
        data = rows(conn.execute(
            "SELECT c.*, (SELECT COUNT(*) FROM stalls s WHERE s.canteen_id=c.id AND s.status='approved') stall_count"
            " FROM canteens c ORDER BY sort,id"))
    return data


@route("GET", "/api/stalls")
def list_stalls(req, m, b, u):
    q = parse_qs(urlparse(req.path).query)
    cid = q.get("canteen_id", [""])[0]
    kw = q.get("keyword", [""])[0]
    with connect() as conn:
        sql = ("SELECT s.*, c.name canteen_name,"
               " (SELECT COUNT(*) FROM dishes d WHERE d.stall_id=s.id AND d.on_shelf=1) dish_count"
               " FROM stalls s LEFT JOIN canteens c ON c.id=s.canteen_id WHERE s.status='approved'")
        args = []
        if cid:
            sql += " AND s.canteen_id=?"
            args.append(cid)
        if kw:
            sql += " AND s.name LIKE ?"
            args.append("%" + kw + "%")
        sql += " ORDER BY s.business_open DESC, s.rating DESC"
        data = rows(conn.execute(sql, args))
    return data


@route("GET", r"/api/stalls/(\d+)")
def stall_detail(req, m, b, u):
    bid = int(m.group(1))
    with connect() as conn:
        s = one(conn.execute(
            "SELECT s.*, c.name canteen_name FROM stalls s LEFT JOIN canteens c ON c.id=s.canteen_id WHERE s.id=?",
            (bid,)))
        if not s:
            raise ApiError("档口不存在", 404)
        ds = [dish_payload(d, s) for d in rows(conn.execute(
            "SELECT * FROM dishes WHERE stall_id=? AND on_shelf=1 ORDER BY sales_total DESC", (bid,)))]
        s["dishes"] = ds
        s["reviews"] = rows(conn.execute(
            "SELECT r.*, us.name user_name FROM reviews r LEFT JOIN users us ON us.id=r.user_id"
            " WHERE r.stall_id=? AND r.visible=1 ORDER BY r.id DESC LIMIT 8", (bid,)))
    return s


@route("GET", "/api/dishes")
def list_dishes(req, m, b, u):
    q = parse_qs(urlparse(req.path).query)
    g = lambda k: q.get(k, [""])[0]
    sql = ("SELECT d.*, s.name stall_name, s.business_open, s.status stall_status, c.name canteen_name"
           " FROM dishes d JOIN stalls s ON s.id=d.stall_id LEFT JOIN canteens c ON c.id=s.canteen_id"
           " WHERE d.on_shelf=1 AND s.status='approved'")
    args = []
    if g("stall_id"):
        sql += " AND d.stall_id=?"
        args.append(g("stall_id"))
    if g("canteen_id"):
        sql += " AND s.canteen_id=?"
        args.append(g("canteen_id"))
    if g("category_id"):
        sql += " AND d.category_id=?"
        args.append(g("category_id"))
    if g("keyword"):
        sql += " AND (d.name LIKE ? OR s.name LIKE ?)"
        args += ["%" + g("keyword") + "%"] * 2
    if g("min_price"):
        sql += " AND d.price>=?"
        args.append(float(g("min_price")))
    if g("max_price"):
        sql += " AND d.price<=?"
        args.append(float(g("max_price")))
    if g("no_allergen") == "1":
        sql += " AND (d.allergens IS NULL OR d.allergens='' OR d.allergens='无')"
    if g("spicy") in ("0", "1"):
        sql += " AND d.spicy=?"
        args.append(int(g("spicy")))
    if g("veg") in ("0", "1"):
        sql += " AND d.is_veg=?"
        args.append(int(g("veg")))
    if g("only_open") == "1":
        sql += " AND s.business_open=1 AND d.sold_today < d.daily_stock"
    sort = g("sort")
    sql += {
        "price_asc": " ORDER BY d.price ASC",
        "price_desc": " ORDER BY d.price DESC",
        "sales": " ORDER BY d.sales_total DESC",
        "rating": " ORDER BY d.rating DESC",
    }.get(sort, " ORDER BY s.business_open DESC, d.sales_total DESC")
    with connect() as conn:
        reset_stock(conn)
        conn.commit()
        data = [dish_payload(d, d) for d in rows(conn.execute(sql, args))]
    return data


@route("GET", r"/api/dishes/(\d+)")
def dish_detail(req, m, b, u):
    bid = int(m.group(1))
    with connect() as conn:
        d = one(conn.execute("SELECT * FROM dishes WHERE id=?", (bid,)))
        if not d:
            raise ApiError("菜品不存在", 404)
        s = one(conn.execute("SELECT * FROM stalls WHERE id=?", (d["stall_id"],)))
        res = dish_payload(d, s)
        res["stall"] = {"id": s["id"], "name": s["name"], "business_open": s["business_open"],
                        "hours": s["hours"], "rating": s["rating"]}
        res["reviews"] = rows(conn.execute(
            "SELECT r.*, us.name user_name FROM reviews r LEFT JOIN users us ON us.id=r.user_id"
            " WHERE r.stall_id=? AND r.visible=1 ORDER BY r.id DESC LIMIT 5", (d["stall_id"],)))
    return res


# ---------------------------------------------------------------- 购物车
@route("GET", "/api/cart")
def get_cart(req, m, b, u):
    need(u, "student")
    with connect() as conn:
        items = rows(conn.execute(
            "SELECT c.*, d.name, d.price, d.image, d.daily_stock, d.sold_today, d.on_shelf,"
            " s.name stall_name, s.id stall_id, s.business_open"
            " FROM cart c JOIN dishes d ON d.id=c.dish_id JOIN stalls s ON s.id=d.stall_id"
            " WHERE c.user_id=? ORDER BY c.id DESC", (u["id"],)))
        total = 0
        for it in items:
            delta = 0
            opts = json.loads(one(conn.execute("SELECT spec_options FROM dishes WHERE id=?", (it["dish_id"],)))["spec_options"] or "{}")
            for part in (it["spec"] or "").split("/"):
                for group in opts.values():
                    for o in group:
                        if o["name"] == part:
                            delta += o.get("delta", 0)
            it["unit_price"] = round(it["price"] + delta, 2)
            it["subtotal"] = round(it["unit_price"] * it["qty"], 2)
            it["remain"] = max(0, it["daily_stock"] - it["sold_today"])
            total += it["subtotal"]
    return {"items": items, "total": round(total, 2)}


@route("POST", "/api/cart")
def add_cart(req, m, b, u):
    need(u, "student")
    dish_id = int(b.get("dish_id") or 0)
    qty = max(1, int(b.get("qty") or 1))
    spec = b.get("spec") or ""
    with LOCK, connect() as conn:
        d = one(conn.execute("SELECT * FROM dishes WHERE id=?", (dish_id,)))
        if not d:
            raise ApiError("菜品不存在")
        s = one(conn.execute("SELECT * FROM stalls WHERE id=?", (d["stall_id"],)))
        if not s or s["status"] != "approved" or not s["business_open"]:
            raise ApiError("该档口当前未营业")
        if not d["on_shelf"] or d["sold_today"] + qty > d["daily_stock"]:
            raise ApiError("该菜品已售罄或库存不足")
        ex = one(conn.execute("SELECT * FROM cart WHERE user_id=? AND dish_id=? AND spec=?",
                              (u["id"], dish_id, spec)))
        if ex:
            conn.execute("UPDATE cart SET qty=? WHERE id=?", (ex["qty"] + qty, ex["id"]))
        else:
            conn.execute("INSERT INTO cart(user_id,dish_id,spec,qty,created_at) VALUES(?,?,?,?,?)",
                         (u["id"], dish_id, spec, qty, ts()))
        return {"ok": True}


@route("PUT", r"/api/cart/(\d+)")
def upd_cart(req, m, b, u):
    bid = int(m.group(1))
    need(u, "student")
    qty = int(b.get("qty") or 1)
    with LOCK, connect() as conn:
        it = one(conn.execute("SELECT * FROM cart WHERE id=? AND user_id=?", (bid, u["id"])))
        if not it:
            raise ApiError("购物车项不存在", 404)
        if qty <= 0:
            conn.execute("DELETE FROM cart WHERE id=?", (bid,))
        else:
            conn.execute("UPDATE cart SET qty=? WHERE id=?", (qty, bid))
    return {"ok": True}


@route("DELETE", r"/api/cart/(\d+)")
def del_cart(req, m, b, u):
    bid = int(m.group(1))
    need(u, "student")
    with LOCK, connect() as conn:
        conn.execute("DELETE FROM cart WHERE id=? AND user_id=?", (bid, u["id"]))
    return {"ok": True}


@route("POST", "/api/cart/batch-delete")
def batch_del_cart(req, m, b, u):
    need(u, "student")
    ids = b.get("ids") or []
    with LOCK, connect() as conn:
        for i in ids:
            conn.execute("DELETE FROM cart WHERE id=? AND user_id=?", (int(i), u["id"]))
    return {"ok": True, "deleted": len(ids)}


# ---------------------------------------------------------------- 订单
def order_payload(conn, o):
    o = dict(o)
    o["status_text"] = STATUS_TEXT.get(o["status"], o["status"])
    o["items"] = rows(conn.execute("SELECT * FROM order_items WHERE order_id=?", (o["id"],)))
    s = one(conn.execute("SELECT name, canteen_id FROM stalls WHERE id=?", (o["stall_id"],)))
    o["stall_name"] = s["name"] if s else ""
    stu = one(conn.execute("SELECT name,phone,dorm FROM users WHERE id=?", (o["student_id"],)))
    o["student_name"] = stu["name"] if stu else ""
    o["student_dorm"] = stu["dorm"] if stu else ""
    cou = one(conn.execute("SELECT name,phone FROM users WHERE id=?", (o["courier_id"],))) if o["courier_id"] else None
    o["courier_name"] = cou["name"] if cou else ""
    r = one(conn.execute("SELECT * FROM reviews WHERE order_id=?", (o["id"],)))
    o["review"] = r
    cm = one(conn.execute("SELECT * FROM complaints WHERE order_id=? ORDER BY id DESC LIMIT 1", (o["id"],)))
    o["complaint"] = cm
    return o


@route("POST", "/api/orders")
def create_order(req, m, b, u):
    need(u, "student")
    with LOCK, connect() as conn:
        reset_stock(conn)
        items = rows(conn.execute("SELECT * FROM cart WHERE user_id=?", (u["id"],)))
        if not items:
            raise ApiError("购物车为空")
        stall_ids = set()
        for it in items:
            d = one(conn.execute("SELECT * FROM dishes WHERE id=?", (it["dish_id"],)))
            stall_ids.add(d["stall_id"])
        if len(stall_ids) > 1:
            raise ApiError("一个订单只能来自同一个档口，请分开下单")
        stall_id = stall_ids.pop()
        s = one(conn.execute("SELECT * FROM stalls WHERE id=?", (stall_id,)))
        if not s or s["status"] != "approved" or not s["business_open"]:
            raise ApiError("该档口当前不可下单")
        pickup_type = b.get("pickup_type") or "self"
        if pickup_type not in ("self", "delivery"):
            raise ApiError("取餐方式不正确")
        if pickup_type == "delivery" and not (b.get("dorm") or u.get("dorm")):
            raise ApiError("配送订单必须填写宿舍楼栋")
        reserve = b.get("reserve_time") or ""
        if reserve:
            try:
                rt = datetime.strptime(reserve, "%Y-%m-%d %H:%M")
            except Exception:
                raise ApiError("预约时间格式不正确")
            if rt < now() + timedelta(minutes=int(setting(conn, "min_reserve_minutes", "20"))):
                raise ApiError("预约时间需晚于当前 %s 分钟" % setting(conn, "min_reserve_minutes", "20"))
        # 校验并扣减库存（同一事务，防超卖）
        amount = 0.0
        detail = []
        for it in items:
            d = one(conn.execute("SELECT * FROM dishes WHERE id=?", (it["dish_id"],)))
            if not d["on_shelf"]:
                raise ApiError(f"{d['name']} 已下架")
            if d["sold_today"] + it["qty"] > d["daily_stock"]:
                raise ApiError(f"{d['name']} 库存不足，剩余 {max(0, d['daily_stock']-d['sold_today'])} 份")
            opts = json.loads(d["spec_options"] or "{}")
            delta = 0
            for part in (it["spec"] or "").split("/"):
                for group in opts.values():
                    for o in group:
                        if o["name"] == part:
                            delta += o.get("delta", 0)
            price = round(d["price"] + delta, 2)
            sub = round(price * it["qty"], 2)
            amount += sub
            detail.append((d, it, price, sub))
            conn.execute(
                "UPDATE dishes SET sold_today=sold_today+?, sales_total=sales_total+? WHERE id=?",
                (it["qty"], it["qty"], d["id"]),
            )
        fee = float(setting(conn, "delivery_fee", "2")) if pickup_type == "delivery" else 0
        amount = round(amount + fee, 2)
        order_no = now().strftime("%Y%m%d%H%M%S") + str(secrets.randbelow(900) + 100)
        cur = conn.execute(
            "INSERT INTO orders(order_no,student_id,stall_id,pickup_type,dorm,reserve_time,remark,amount,"
            "pay_status,status,created_at) VALUES(?,?,?,?,?,?,?,?,'unpaid','PENDING',?)",
            (order_no, u["id"], stall_id, pickup_type, b.get("dorm") or u.get("dorm") or "",
             reserve, b.get("remark") or "", amount, ts()),
        )
        order_id = cur.lastrowid
        for d, it, price, sub in detail:
            conn.execute(
                "INSERT INTO order_items(order_id,dish_id,dish_name,spec,price,qty,subtotal)"
                " VALUES(?,?,?,?,?,?,?)",
                (order_id, d["id"], d["name"], it["spec"], price, it["qty"], sub),
            )
        conn.execute("DELETE FROM cart WHERE user_id=?", (u["id"],))
        conn.commit()
        return {"order_id": order_id, "order_no": order_no, "amount": amount,
                "delivery_fee": fee}


@route("POST", r"/api/orders/(\d+)/pay")
def pay_order(req, m, b, u):
    bid = int(m.group(1))
    need(u, "student")
    with LOCK, connect() as conn:
        o = one(conn.execute("SELECT * FROM orders WHERE id=? AND student_id=?", (bid, u["id"])))
        if not o:
            raise ApiError("订单不存在", 404)
        if o["pay_status"] == "paid":
            raise ApiError("订单已支付")
        if b.get("result") == "fail":
            conn.execute("UPDATE orders SET status='CANCELED', cancel_reason='模拟支付失败' WHERE id=?", (bid,))
            restore_stock(conn, bid)
            return {"ok": True, "paid": False}
        code = next_pickup_code(conn, o["stall_id"])
        conn.execute("UPDATE orders SET pay_status='paid', pickup_code=? WHERE id=?", (code, bid))
        st = one(conn.execute("SELECT * FROM stalls WHERE id=?", (o["stall_id"],)))
        if st["auto_accept"]:
            conn.execute("UPDATE orders SET status='MAKING', accepted_at=? WHERE id=?", (ts(), bid))
            notify(conn, o["student_id"], "商家已自动接单", f"订单 {o['order_no']} 已接单，出餐号 {code}")
        else:
            notify(conn, st["owner_id"], "新订单待接单", f"订单 {o['order_no']}，金额 ¥{o['amount']}，请及时接单。")
        return {"ok": True, "paid": True, "pickup_code": code}


@route("GET", "/api/orders")
def list_orders(req, m, b, u):
    need(u)
    q = parse_qs(urlparse(req.path).query)
    status = q.get("status", [""])[0]
    sql = "SELECT o.* FROM orders o"
    args = []
    if u["role"] == "student":
        sql += " WHERE o.student_id=?"
        args.append(u["id"])
    elif u["role"] == "merchant":
        sql += " WHERE o.stall_id=?"
        args.append(u["stall_id"])
    elif u["role"] == "courier":
        scope = q.get("scope", [""])[0]
        if scope == "pool":
            sql += " WHERE o.pickup_type='delivery' AND o.courier_id IS NULL AND o.status='READY'"
        else:
            sql += " WHERE o.courier_id=?"
            args.append(u["id"])
    else:
        sql += " WHERE 1=1"
    if status and status != "ALL":
        sql += " AND o.status=?"
        args.append(status)
    sql += " ORDER BY o.id DESC LIMIT 80"
    with connect() as conn:
        auto_cancel_timeout(conn)
        conn.commit()
        data = [order_payload(conn, o) for o in rows(conn.execute(sql, args))]
    return data


@route("GET", r"/api/orders/(\d+)")
def order_detail(req, m, b, u):
    bid = int(m.group(1))
    need(u)
    with connect() as conn:
        o = one(conn.execute("SELECT * FROM orders WHERE id=?", (bid,)))
        if not o:
            raise ApiError("订单不存在", 404)
        return order_payload(conn, o)


ACTIONS = {
    "accept": ("PENDING", "MAKING", "merchant", "商家接单", "商家已接单，正在制作"),
    "reject": ("PENDING", "CANCELED", "merchant", "商家拒单", "商家已拒单"),
    "ready": ("MAKING", "READY", "merchant", "出餐完成", "餐品已出餐，请凭出餐号取餐"),
    "pickup": ("READY", "DONE", "student", "确认取餐", "订单已完成"),
    "grab": ("READY", "DELIVERING", "courier", "配送接单", "配送员已接单"),
    "completed": ("DELIVERING", "DONE", "courier", "确认送达", "餐品已送达宿舍楼取餐点"),
    "cancel": (None, "CANCELED", "student", "取消订单", "订单已取消"),
}


@route("POST", r"/api/orders/(\d+)/action")
def order_action(req, m, b, u):
    bid = int(m.group(1))
    need(u)
    action = b.get("action") or ""
    if action not in ACTIONS:
        raise ApiError("不支持的操作")
    from_st, to_st, role, title, content = ACTIONS[action]
    with LOCK, connect() as conn:
        o = one(conn.execute("SELECT * FROM orders WHERE id=?", (bid,)))
        if not o:
            raise ApiError("订单不存在", 404)
        if u["role"] != role and u["role"] != "admin":
            raise ApiError("无权执行该操作", 403)
        if u["role"] == "merchant" and o["stall_id"] != u["stall_id"]:
            raise ApiError("无权操作其他档口订单", 403)
        if u["role"] == "student" and o["student_id"] != u["id"]:
            raise ApiError("无权操作他人订单", 403)
        if from_st and o["status"] != from_st:
            raise ApiError(f"当前状态（{STATUS_TEXT.get(o['status'])}）不能执行该操作")
        if action == "cancel":
            if o["status"] not in ("PENDING", "MAKING"):
                raise ApiError("当前状态不可取消")
            restore_stock(conn, bid)
            conn.execute("UPDATE orders SET status='CANCELED', cancel_reason=? WHERE id=?",
                         (b.get("reason") or "学生主动取消", bid))
            notify(conn, o["stall_id"] and one(conn.execute("SELECT owner_id FROM stalls WHERE id=?", (o["stall_id"],)))["owner_id"],
                   "订单被取消", f"订单 {o['order_no']} 已被学生取消")
        elif action == "reject":
            if o["pay_status"] != "paid":
                raise ApiError("订单未支付")
            restore_stock(conn, bid)
            conn.execute("UPDATE orders SET status='CANCELED', cancel_reason=? WHERE id=?",
                         ("商家拒单：" + (b.get("reason") or "菜品售罄"), bid))
            notify(conn, o["student_id"], "商家拒单", f"订单 {o['order_no']} 已被拒单，原因：{b.get('reason') or '菜品售罄'}")
        elif action == "accept":
            if o["pay_status"] != "paid":
                raise ApiError("订单未支付")
            conn.execute("UPDATE orders SET status='MAKING', accepted_at=? WHERE id=?", (ts(), bid))
            notify(conn, o["student_id"], title, f"订单 {o['order_no']} {content}，出餐号 {o['pickup_code']}")
        elif action == "ready":
            conn.execute("UPDATE orders SET status='READY', ready_at=? WHERE id=?", (ts(), bid))
            if o["pickup_type"] == "delivery":
                notify(conn, o["student_id"], title, f"订单 {o['order_no']} 已出餐，等待配送员取餐")
            else:
                notify(conn, o["student_id"], title,
                       f"订单 {o['order_no']} 已出餐，请凭出餐号 {o['pickup_code']} 到{one(conn.execute('SELECT name FROM stalls WHERE id=?', (o['stall_id'],)))['name']}取餐")
        elif action == "pickup":
            conn.execute("UPDATE orders SET status='DONE', done_at=? WHERE id=?", (ts(), bid))
            notify(conn, one(conn.execute("SELECT owner_id FROM stalls WHERE id=?", (o["stall_id"],)))["owner_id"],
                   "订单已完成", f"订单 {o['order_no']} 学生已取餐")
        elif action == "grab":
            if o["courier_id"]:
                raise ApiError("该订单已被其他配送员接单")
            conn.execute("UPDATE orders SET courier_id=?, status='DELIVERING', picked_at=? WHERE id=?",
                         (u["id"], ts(), bid))
            notify(conn, o["student_id"], "配送员已接单", f"订单 {o['order_no']} 正在配送中")
        elif action == "completed":
            proof = (b.get("proof") or "").strip()
            conn.execute("UPDATE orders SET status='DONE', delivered_at=?, done_at=?, proof=? WHERE id=?",
                         (ts(), ts(), proof, bid))
            notify(conn, o["student_id"], "餐品已送达",
                   f"订单 {o['order_no']} 已送达宿舍楼取餐点，请及时取餐")
        conn.commit()
        return {"ok": True, "status": to_st}


@route("POST", r"/api/orders/(\d+)/review")
def review(req, m, b, u):
    bid = int(m.group(1))
    need(u, "student")
    stars = int(b.get("stars") or 5)
    if not 1 <= stars <= 5:
        raise ApiError("星级需在 1-5 之间")
    with LOCK, connect() as conn:
        o = one(conn.execute("SELECT * FROM orders WHERE id=? AND student_id=?", (bid, u["id"])))
        if not o:
            raise ApiError("订单不存在", 404)
        if o["status"] != "DONE":
            raise ApiError("订单完成后才能评价")
        if conn.execute("SELECT 1 FROM reviews WHERE order_id=?", (bid,)).fetchone():
            raise ApiError("该订单已评价")
        conn.execute(
            "INSERT INTO reviews(order_id,user_id,stall_id,stars,content,visible,created_at)"
            " VALUES(?,?,?,?,?,1,?)",
            (bid, u["id"], o["stall_id"], stars, b.get("content") or "", ts()))
        avg = conn.execute("SELECT AVG(stars) a FROM reviews WHERE stall_id=? AND visible=1",
                           (o["stall_id"],)).fetchone()["a"] or 5
        conn.execute("UPDATE stalls SET rating=? WHERE id=?", (round(avg, 2), o["stall_id"]))
        return {"ok": True}


@route("POST", r"/api/orders/(\d+)/complaint")
def complaint(req, m, b, u):
    bid = int(m.group(1))
    need(u, "student")
    with LOCK, connect() as conn:
        o = one(conn.execute("SELECT * FROM orders WHERE id=? AND student_id=?", (bid, u["id"])))
        if not o:
            raise ApiError("订单不存在", 404)
        conn.execute(
            "INSERT INTO complaints(order_id,user_id,stall_id,type,content,evidence,status,created_at)"
            " VALUES(?,?,?,?,?,?, 'pending',?)",
            (bid, u["id"], o["stall_id"], b.get("type") or "其他", b.get("content") or "",
             b.get("evidence") or "", ts()))
        conn.execute("UPDATE orders SET status='COMPLAINING' WHERE id=? AND status<>'CANCELED'", (bid,))
        return {"ok": True}


# ---------------------------------------------------------------- 收藏 / 消息
@route("GET", "/api/favorites")
def get_fav(req, m, b, u):
    need(u)
    with connect() as conn:
        data = []
        for f in rows(conn.execute("SELECT * FROM favorites WHERE user_id=? ORDER BY id DESC", (u["id"],))):
            if f["type"] == "dish":
                d = one(conn.execute("SELECT * FROM dishes WHERE id=?", (f["target_id"],)))
                if d:
                    f["object"] = dish_payload(d)
            else:
                f["object"] = one(conn.execute("SELECT * FROM stalls WHERE id=?", (f["target_id"],)))
            if f["object"]:
                data.append(f)
    return data


@route("POST", "/api/favorites")
def add_fav(req, m, b, u):
    need(u)
    t = b.get("type")
    tid = int(b.get("target_id") or 0)
    if t not in ("dish", "stall"):
        raise ApiError("收藏类型不正确")
    with LOCK, connect() as conn:
        ex = conn.execute("SELECT 1 FROM favorites WHERE user_id=? AND type=? AND target_id=?",
                          (u["id"], t, tid)).fetchone()
        if ex:
            conn.execute("DELETE FROM favorites WHERE user_id=? AND type=? AND target_id=?",
                         (u["id"], t, tid))
            return {"ok": True, "fav": False}
        conn.execute("INSERT INTO favorites(user_id,type,target_id) VALUES(?,?,?)", (u["id"], t, tid))
    return {"ok": True, "fav": True}


@route("GET", "/api/notifications")
def get_notice(req, m, b, u):
    need(u)
    with connect() as conn:
        data = rows(conn.execute(
            "SELECT * FROM notifications WHERE user_id=? ORDER BY id DESC LIMIT 50", (u["id"],)))
        unread = conn.execute("SELECT COUNT(*) c FROM notifications WHERE user_id=? AND is_read=0",
                              (u["id"],)).fetchone()["c"]
    return {"items": data, "unread": unread}


@route("POST", "/api/notifications/read")
def read_notice(req, m, b, u):
    need(u)
    with LOCK, connect() as conn:
        conn.execute("UPDATE notifications SET is_read=1 WHERE user_id=?", (u["id"],))
    return {"ok": True}


# ---------------------------------------------------------------- 商家端
@route("POST", r"/api/merchant/reviews/(\d+)/appeal")
def m_appeal(req, m, b, u):
    """商家对差评发起申诉，交后勤复核"""
    bid = int(m.group(1))
    need(u, "merchant")
    with LOCK, connect() as conn:
        r = one(conn.execute("SELECT * FROM reviews WHERE id=? AND stall_id=?", (bid, u["stall_id"])))
        if not r:
            raise ApiError("评价不存在或不属于本档口", 404)
        if r["appeal_status"] == "pending":
            raise ApiError("该评价已提交申诉，正在等待后勤处理")
        reason = (b.get("reason") or "").strip()
        if not reason:
            raise ApiError("请填写申诉理由")
        conn.execute("UPDATE reviews SET appeal=?, appeal_status='pending' WHERE id=?", (reason, bid))
        for rv in rows(conn.execute("SELECT id FROM users WHERE role IN ('reviewer','admin')")):
            notify(conn, rv["id"], "新的差评申诉",
                   f"档口对订单评价 #{bid} 提交申诉：{reason}")
    return {"ok": True}


@route("GET", "/api/merchant/stall")
def m_stall(req, m, b, u):
    need(u, "merchant")
    with connect() as conn:
        s = one(conn.execute("SELECT s.*, c.name canteen_name FROM stalls s LEFT JOIN canteens c ON c.id=s.canteen_id"
                             " WHERE s.id=?", (u["stall_id"],)))
    if not s:
        raise ApiError("尚未关联档口")
    return s


@route("POST", "/api/merchant/apply")
def m_apply(req, m, b, u):
    need(u, "merchant")
    with LOCK, connect() as conn:
        s = one(conn.execute("SELECT * FROM stalls WHERE id=?", (u["stall_id"],))) if u["stall_id"] else None
        if s and s["status"] == "approved":
            raise ApiError("档口已通过审核")
        if u["stall_id"] and s:
            conn.execute(
                "UPDATE stalls SET name=?,canteen_id=?,category=?,license=?,health_cert=?,"
                "license_img=?,health_cert_img=?,hours=?,status='pending',"
                " reject_reason=NULL WHERE id=?",
                (b.get("name") or s["name"], b.get("canteen_id") or s["canteen_id"], b.get("category") or s["category"],
                 b.get("license") or s["license"], b.get("health_cert") or s["health_cert"],
                 b.get("license_img", s["license_img"] or ""), b.get("health_cert_img", s["health_cert_img"] or ""),
                 b.get("hours") or s["hours"], u["stall_id"]))
        else:
            cur = conn.execute(
                "INSERT INTO stalls(canteen_id,owner_id,name,category,license,health_cert,license_img,"
                "health_cert_img,hours,business_open,auto_accept,daily_limit,rating,status,created_at)"
                " VALUES(?,?,?,?,?,?,?,?,?,0,0,200,5.0,'pending',?)",
                (b.get("canteen_id") or 1, u["id"], b.get("name") or "未命名档口", b.get("category") or "主食",
                 b.get("license") or "", b.get("health_cert") or "", b.get("license_img") or "",
                 b.get("health_cert_img") or "", b.get("hours") or "10:30-13:30,16:30-19:30", ts()))
            conn.execute("UPDATE users SET stall_id=? WHERE id=?", (cur.lastrowid, u["id"]))
        return {"ok": True}


@route("POST", "/api/merchant/settings")
def m_settings(req, m, b, u):
    need(u, "merchant")
    with LOCK, connect() as conn:
        conn.execute(
            "UPDATE stalls SET business_open=?,auto_accept=?,hours=?,daily_limit=? WHERE id=?",
            (1 if b.get("business_open") else 0, 1 if b.get("auto_accept") else 0,
             b.get("hours") or "10:30-13:30,16:30-19:30", int(b.get("daily_limit") or 200), u["stall_id"]))
    return {"ok": True}


@route("GET", "/api/merchant/dishes")
def m_dishes(req, m, b, u):
    need(u, "merchant")
    with connect() as conn:
        reset_stock(conn)
        conn.commit()
        data = [dish_payload(d) for d in rows(conn.execute(
            "SELECT * FROM dishes WHERE stall_id=? ORDER BY on_shelf DESC, id", (u["stall_id"],)))]
    return data


@route("POST", "/api/merchant/dishes")
def m_add_dish(req, m, b, u):
    need(u, "merchant")
    if not (b.get("name") or "").strip():
        raise ApiError("菜品名称不能为空")
    try:
        price = float(b.get("price"))
    except Exception:
        raise ApiError("价格格式不正确")
    if price <= 0:
        raise ApiError("价格必须大于 0")
    with LOCK, connect() as conn:
        conn.execute(
            "INSERT INTO dishes(stall_id,name,category_id,price,image,spec_options,ingredients,allergens,"
            "daily_stock,sold_today,stock_date,on_shelf,spicy,is_veg,sales_total,rating,created_at)"
            " VALUES(?,?,?,?,?,?,?,?,?,0,?,1,?,?,0,5.0,?)",
            (u["stall_id"], b["name"].strip(), int(b.get("category_id") or 1), price, b.get("image") or "🍽️",
             json.dumps(b.get("spec_options") or {}, ensure_ascii=False), b.get("ingredients") or "",
             b.get("allergens") or "无", int(b.get("daily_stock") or 50), today(),
             1 if b.get("spicy") else 0, 1 if b.get("is_veg") else 0, ts()))
    return {"ok": True}


@route("PUT", r"/api/merchant/dishes/(\d+)")
def m_edit_dish(req, m, b, u):
    bid = int(m.group(1))
    need(u, "merchant")
    with LOCK, connect() as conn:
        d = one(conn.execute("SELECT * FROM dishes WHERE id=? AND stall_id=?", (bid, u["stall_id"])))
        if not d:
            raise ApiError("菜品不存在", 404)
        conn.execute(
            "UPDATE dishes SET name=?,category_id=?,price=?,image=?,ingredients=?,allergens=?,daily_stock=?,"
            "spec_options=?,spicy=?,is_veg=?,on_shelf=? WHERE id=?",
            (b.get("name") or d["name"], int(b.get("category_id") or d["category_id"]),
             float(b.get("price") or d["price"]), b.get("image") or d["image"],
             b.get("ingredients") or d["ingredients"],
             b.get("allergens") or d["allergens"], int(b.get("daily_stock") or d["daily_stock"]),
             json.dumps(b.get("spec_options") if b.get("spec_options") is not None else json.loads(d["spec_options"] or "{}"),
                        ensure_ascii=False),
             1 if b.get("spicy") else 0, 1 if b.get("is_veg") else 0,
             1 if b.get("on_shelf", True) else 0, bid))
    return {"ok": True}


@route("POST", r"/api/merchant/dishes/(\d+)/soldout")
def m_soldout(req, m, b, u):
    bid = int(m.group(1))
    need(u, "merchant")
    with LOCK, connect() as conn:
        conn.execute("UPDATE dishes SET sold_today=daily_stock WHERE id=? AND stall_id=?", (bid, u["stall_id"]))
    return {"ok": True}


@route("GET", "/api/merchant/overview")
def m_overview(req, m, b, u):
    need(u, "merchant")
    with connect() as conn:
        sid = u["stall_id"]
        total = conn.execute("SELECT COUNT(*) c, COALESCE(SUM(amount),0) amt FROM orders WHERE stall_id=? AND status='DONE'",
                             (sid,)).fetchone()
        today_row = conn.execute(
            "SELECT COUNT(*) c, COALESCE(SUM(amount),0) amt FROM orders WHERE stall_id=? AND date(created_at)=date('now','localtime')",
            (sid,)).fetchone()
        avg_ready = one(conn.execute(
            "SELECT AVG((julianday(ready_at)-julianday(accepted_at))*24*60) m FROM orders"
            " WHERE stall_id=? AND ready_at IS NOT NULL AND accepted_at IS NOT NULL", (sid,)))
        hot = rows(conn.execute(
            "SELECT oi.dish_name, SUM(oi.qty) qty, SUM(oi.subtotal) amt FROM order_items oi"
            " JOIN orders o ON o.id=oi.order_id WHERE o.stall_id=? GROUP BY oi.dish_name"
            " ORDER BY qty DESC LIMIT 5", (sid,)))
        pending = conn.execute("SELECT COUNT(*) c FROM orders WHERE stall_id=? AND status='PENDING'",
                               (sid,)).fetchone()["c"]
        reviews = rows(conn.execute(
            "SELECT r.*, us.name user_name FROM reviews r LEFT JOIN users us ON us.id=r.user_id"
            " WHERE r.stall_id=? ORDER BY r.id DESC LIMIT 5", (sid,)))
    return {"total_orders": total["c"], "total_amount": round(total["amt"], 2),
            "today_orders": today_row["c"], "today_amount": round(today_row["amt"], 2),
            "avg_ready": round(avg_ready["m"] or 0, 1), "hot": hot, "pending": pending,
            "reviews": reviews}


# ---------------------------------------------------------------- 配送端
@route("GET", "/api/courier/stats")
def c_stats(req, m, b, u):
    need(u, "courier")
    with connect() as conn:
        total = conn.execute("SELECT COUNT(*) c FROM orders WHERE courier_id=? AND status='DONE'",
                             (u["id"],)).fetchone()["c"]
        today_done = conn.execute(
            "SELECT COUNT(*) c FROM orders WHERE courier_id=? AND status='DONE' AND date(delivered_at)=date('now','localtime')",
            (u["id"],)).fetchone()["c"]
        data = rows(conn.execute(
            "SELECT * FROM orders WHERE courier_id=? ORDER BY id DESC LIMIT 20", (u["id"],)))
        done = conn.execute("SELECT COUNT(*) c FROM orders WHERE courier_id=? AND status='DONE'",
                            (u["id"],)).fetchone()["c"]
    return {"total": total, "today": today_done, "on_time_rate": 96.5 if done else 100.0,
            "history": [order_payload(connect(), o) for o in data]}


@route("POST", "/api/courier/exception")
def c_exception(req, m, b, u):
    need(u, "courier")
    with LOCK, connect() as conn:
        o = one(conn.execute("SELECT * FROM orders WHERE id=? AND courier_id=?", (b.get("order_id"), u["id"])))
        if not o:
            raise ApiError("订单不存在", 404)
        notify(conn, o["student_id"], "配送异常提醒",
               f"订单 {o['order_no']} 配送异常：{b.get('type')} - {b.get('desc')}")
        conn.execute("INSERT INTO violations(stall_id,order_id,type,detail,action,created_at)"
                     " VALUES(?,?,?,?,?,?)",
                     (o["stall_id"], o["id"], "配送异常", f"{b.get('type')}：{b.get('desc')}", "转人工处理", ts()))
    return {"ok": True}


# ---------------------------------------------------------------- 审核后台
@route("GET", "/api/review/applications")
def r_apps(req, m, b, u):
    need(u, "reviewer", "admin")
    with connect() as conn:
        data = rows(conn.execute(
            "SELECT s.*, c.name canteen_name, us.name owner_name, us.phone owner_phone, us.username owner_username"
            " FROM stalls s LEFT JOIN canteens c ON c.id=s.canteen_id LEFT JOIN users us ON us.id=s.owner_id"
            " ORDER BY CASE s.status WHEN 'pending' THEN 0 ELSE 1 END, s.id DESC"))
    return data


@route("POST", r"/api/review/applications/(\d+)/decide")
def r_decide(req, m, b, u):
    bid = int(m.group(1))
    need(u, "reviewer", "admin")
    approve = bool(b.get("approve"))
    with LOCK, connect() as conn:
        s = one(conn.execute("SELECT * FROM stalls WHERE id=?", (bid,)))
        if not s:
            raise ApiError("档口不存在", 404)
        if approve:
            conn.execute("UPDATE stalls SET status='approved', reject_reason=NULL, business_open=1 WHERE id=?",
                         (bid,))
            notify(conn, s["owner_id"], "入驻审核通过", f"档口「{s['name']}」已通过审核，可以开门营业了。")
        else:
            conn.execute("UPDATE stalls SET status='rejected', business_open=0, reject_reason=? WHERE id=?",
                         (b.get("reason") or "资质材料不完整", bid))
            notify(conn, s["owner_id"], "入驻审核未通过",
                   f"档口「{s['name']}」审核未通过：{b.get('reason') or '资质材料不完整'}")
    return {"ok": True}


@route("GET", "/api/review/complaints")
def r_complaints(req, m, b, u):
    need(u, "reviewer", "admin")
    q = parse_qs(urlparse(req.path).query)
    status = q.get("status", [""])[0]
    sql = ("SELECT cm.*, s.name stall_name, us.name user_name, o.order_no FROM complaints cm"
           " LEFT JOIN stalls s ON s.id=cm.stall_id LEFT JOIN users us ON us.id=cm.user_id"
           " LEFT JOIN orders o ON o.id=cm.order_id WHERE 1=1")
    args = []
    if status:
        sql += " AND cm.status=?"
        args.append(status)
    sql += " ORDER BY CASE cm.status WHEN 'pending' THEN 0 ELSE 1 END, cm.id DESC"
    with connect() as conn:
        data = rows(conn.execute(sql, args))
    return data


@route("POST", r"/api/review/complaints/(\d+)/handle")
def r_handle(req, m, b, u):
    bid = int(m.group(1))
    need(u, "reviewer", "admin")
    with LOCK, connect() as conn:
        cm = one(conn.execute("SELECT * FROM complaints WHERE id=?", (bid,)))
        if not cm:
            raise ApiError("工单不存在", 404)
        action = b.get("action") or "提醒整改"
        conn.execute("UPDATE complaints SET status='done', result=?, action=?, handled_at=? WHERE id=?",
                     (b.get("result") or "已处理", action, ts(), bid))
        conn.execute("INSERT INTO violations(stall_id,order_id,type,detail,action,created_at) VALUES(?,?,?,?,?,?)",
                     (cm["stall_id"], cm["order_id"], cm["type"], cm["content"], action, ts()))
        if action in ("暂停营业", "下架档口"):
            conn.execute("UPDATE stalls SET business_open=0, status=? WHERE id=?",
                         ("suspended" if action == "下架档口" else "approved", cm["stall_id"]))
        notify(conn, cm["user_id"], "投诉处理结果",
               f"您的投诉「{cm['type']}」已处理：{b.get('result') or '已处理'}（处理措施：{action}）")
        notify(conn, (one(conn.execute("SELECT owner_id FROM stalls WHERE id=?", (cm["stall_id"],))) or {}).get("owner_id"),
               "投诉处罚通知", f"档口收到投诉：{cm['type']}，处理措施：{action}")
        if cm["order_id"]:
            conn.execute("UPDATE orders SET status='DONE' WHERE id=? AND status='COMPLAINING'", (cm["order_id"],))
    return {"ok": True}


@route("GET", "/api/review/dishes")
def r_dishes(req, m, b, u):
    need(u, "reviewer", "admin")
    with connect() as conn:
        data = [dish_payload(d) for d in rows(conn.execute(
            "SELECT d.*, s.name stall_name FROM dishes d JOIN stalls s ON s.id=d.stall_id ORDER BY d.id DESC"))]
    return data


@route("POST", r"/api/review/dishes/(\d+)/offshelf")
def r_offshelf(req, m, b, u):
    bid = int(m.group(1))
    need(u, "reviewer", "admin")
    with LOCK, connect() as conn:
        d = one(conn.execute("SELECT * FROM dishes WHERE id=?", (bid,)))
        if not d:
            raise ApiError("菜品不存在", 404)
        conn.execute("UPDATE dishes SET on_shelf=0 WHERE id=?", (bid,))
        conn.execute("INSERT INTO violations(stall_id,type,detail,action,created_at) VALUES(?,?,?,?,?)",
                     (d["stall_id"], "菜品违规下架", f"菜品「{d['name']}」信息不规范被下架", "下架菜品", ts()))
        notify(conn, (one(conn.execute("SELECT owner_id FROM stalls WHERE id=?", (d["stall_id"],))) or {}).get("owner_id"),
               "菜品被下架", f"菜品「{d['name']}」因信息不规范已被后勤下架，请整改后重新上架。")
    return {"ok": True}


@route("GET", "/api/review/reviews")
def r_reviews(req, m, b, u):
    """评价管理：查看全部评价、待处理申诉、已屏蔽评价"""
    need(u, "reviewer", "admin")
    q = parse_qs(urlparse(req.path).query)
    scope = q.get("scope", [""])[0]
    sql = ("SELECT r.*, s.name stall_name, us.name user_name, us.avatar user_avatar, o.order_no"
           " FROM reviews r LEFT JOIN stalls s ON s.id=r.stall_id LEFT JOIN users us ON us.id=r.user_id"
           " LEFT JOIN orders o ON o.id=r.order_id WHERE 1=1")
    if scope == "appeal":
        sql += " AND r.appeal_status='pending'"
    elif scope == "hidden":
        sql += " AND r.visible=0"
    sql += " ORDER BY CASE WHEN r.appeal_status='pending' THEN 0 ELSE 1 END, r.id DESC LIMIT 100"
    with connect() as conn:
        return rows(conn.execute(sql))


@route("POST", r"/api/review/reviews/(\d+)/action")
def r_review_action(req, m, b, u):
    need(u, "reviewer", "admin")
    bid = int(m.group(1))
    action = b.get("action")
    with LOCK, connect() as conn:
        r = one(conn.execute("SELECT * FROM reviews WHERE id=?", (bid,)))
        if not r:
            raise ApiError("评价不存在", 404)
        stall = one(conn.execute("SELECT owner_id FROM stalls WHERE id=?", (r["stall_id"],)))
        note = (b.get("note") or "").strip()
        if action == "hide":
            conn.execute("UPDATE reviews SET visible=0 WHERE id=?", (bid,))
            conn.execute("INSERT INTO violations(stall_id,order_id,type,detail,action,created_at)"
                         " VALUES(?,?,?,?,?,?)",
                         (r["stall_id"], r["order_id"], "恶意评价", note or "信息安全核查后屏蔽", "屏蔽评价", ts()))
        elif action == "show":
            conn.execute("UPDATE reviews SET visible=1 WHERE id=?", (bid,))
        elif action == "accept":
            conn.execute("UPDATE reviews SET visible=0, appeal_status='accepted' WHERE id=?", (bid,))
            if stall:
                notify(conn, stall["owner_id"], "申诉通过",
                       f"评价 #{bid} 的申诉已通过，该评价已屏蔽，档口评分已重新计算")
        elif action == "reject":
            conn.execute("UPDATE reviews SET appeal_status='rejected' WHERE id=?", (bid,))
            if stall:
                notify(conn, stall["owner_id"], "申诉未通过",
                       f"评价 #{bid} 的申诉未通过：{note or '经核实评价内容属实'}")
        else:
            raise ApiError("不支持的操作")
        avg = conn.execute("SELECT AVG(stars) a FROM reviews WHERE stall_id=? AND visible=1",
                           (r["stall_id"],)).fetchone()["a"] or 5
        conn.execute("UPDATE stalls SET rating=? WHERE id=?", (round(avg, 2), r["stall_id"]))
    return {"ok": True}


@route("GET", "/api/review/violations")
def r_violations(req, m, b, u):
    need(u, "reviewer", "admin")
    with connect() as conn:
        data = rows(conn.execute(
            "SELECT v.*, s.name stall_name FROM violations v LEFT JOIN stalls s ON s.id=v.stall_id"
            " ORDER BY v.id DESC LIMIT 100"))
    return data


# ---------------------------------------------------------------- 管理后台
@route("GET", "/api/admin/stats")
def a_stats(req, m, b, u):
    need(u, "admin")
    with connect() as conn:
        total = conn.execute("SELECT COUNT(*) c, COALESCE(SUM(amount),0) amt FROM orders").fetchone()
        today_row = conn.execute(
            "SELECT COUNT(*) c, COALESCE(SUM(amount),0) amt FROM orders WHERE date(created_at)=date('now','localtime')"
        ).fetchone()
        dist = rows(conn.execute("SELECT status, COUNT(*) c FROM orders GROUP BY status"))
        hot = rows(conn.execute(
            "SELECT dish_name, SUM(qty) qty FROM order_items GROUP BY dish_name ORDER BY qty DESC LIMIT 6"))
        hours = rows(conn.execute(
            "SELECT strftime('%H', created_at) h, COUNT(*) c FROM orders GROUP BY h ORDER BY h"))
        users = conn.execute("SELECT COUNT(*) c FROM users WHERE role='student'").fetchone()["c"]
        stalls = conn.execute("SELECT COUNT(*) c FROM stalls WHERE status='approved'").fetchone()["c"]
        delivery = conn.execute(
            "SELECT COUNT(*) c FROM orders WHERE pickup_type='delivery' AND status='DONE'").fetchone()["c"]
        delivery_all = conn.execute(
            "SELECT COUNT(*) c FROM orders WHERE pickup_type='delivery'").fetchone()["c"]
        complaints = conn.execute("SELECT COUNT(*) c FROM complaints WHERE status<>'done'").fetchone()["c"]
    return {
        "total_orders": total["c"], "total_amount": round(total["amt"], 2),
        "today_orders": today_row["c"], "today_amount": round(today_row["amt"], 2),
        "status_dist": [{"status": d["status"], "text": STATUS_TEXT.get(d["status"], d["status"]), "count": d["c"]}
                        for d in dist],
        "hot": hot, "hours": hours, "students": users, "stalls": stalls,
        "on_time_rate": round((delivery / delivery_all * 100) if delivery_all else 100, 1),
        "open_complaints": complaints,
    }


@route("GET", "/api/admin/users")
def a_users(req, m, b, u):
    need(u, "admin")
    q = parse_qs(urlparse(req.path).query)
    role = q.get("role", [""])[0]
    sql = "SELECT id,username,role,name,phone,student_no,dorm,status,stall_id,created_at FROM users WHERE 1=1"
    args = []
    if role:
        sql += " AND role=?"
        args.append(role)
    sql += " ORDER BY id"
    with connect() as conn:
        return rows(conn.execute(sql, args))


@route("POST", r"/api/admin/users/(\d+)/status")
def a_user_status(req, m, b, u):
    bid = int(m.group(1))
    need(u, "admin")
    status = b.get("status") or "active"
    if status not in ("active", "frozen"):
        raise ApiError("状态不正确")
    if int(bid) == u["id"]:
        raise ApiError("不能冻结自己的账号")
    with LOCK, connect() as conn:
        conn.execute("UPDATE users SET status=? WHERE id=?", (status, bid))
    return {"ok": True}


@route("POST", r"/api/admin/users/(\d+)/role")
def a_user_role(req, m, b, u):
    """分配角色权限：学生 / 商家 / 配送员 / 审核员 / 管理员"""
    bid = int(m.group(1))
    need(u, "admin")
    role = b.get("role") or ""
    if role not in ROLE_TEXT:
        raise ApiError("角色不正确")
    if bid == u["id"]:
        raise ApiError("不能修改自己的角色")
    with LOCK, connect() as conn:
        target = one(conn.execute("SELECT * FROM users WHERE id=?", (bid,)))
        if not target:
            raise ApiError("账号不存在", 404)
        if role == "merchant" and not target["stall_id"]:
            raise ApiError("该账号尚未绑定档口，请先分配档口再授予商家权限")
        conn.execute("UPDATE users SET role=? WHERE id=?", (role, bid))
        notify(conn, bid, "权限变更通知", f"您的账号角色已调整为：{ROLE_TEXT[role]}，请重新登录后生效")
    return {"ok": True}


@route("GET", "/api/admin/canteens")
def a_canteens(req, m, b, u):
    need(u, "admin")
    with connect() as conn:
        return rows(conn.execute("SELECT * FROM canteens ORDER BY sort,id"))


@route("POST", "/api/admin/canteens")
def a_add_canteen(req, m, b, u):
    need(u, "admin")
    with LOCK, connect() as conn:
        conn.execute("INSERT INTO canteens(name,location,sort,status) VALUES(?,?,?,'open')",
                     (b.get("name") or "新食堂", b.get("location") or "", int(b.get("sort") or 9)))
    return {"ok": True}


@route("POST", r"/api/admin/canteens/(\d+)/status")
def a_canteen_status(req, m, b, u):
    bid = int(m.group(1))
    need(u, "admin")
    with LOCK, connect() as conn:
        conn.execute("UPDATE canteens SET status=? WHERE id=?", (b.get("status") or "open", bid))
    return {"ok": True}


@route("GET", "/api/admin/stalls")
def a_stalls(req, m, b, u):
    need(u, "admin")
    with connect() as conn:
        return rows(conn.execute(
            "SELECT s.*, c.name canteen_name FROM stalls s LEFT JOIN canteens c ON c.id=s.canteen_id ORDER BY s.id"))


@route("GET", "/api/admin/categories")
def a_cats(req, m, b, u):
    with connect() as conn:
        return rows(conn.execute("SELECT * FROM categories ORDER BY sort,id"))


@route("POST", "/api/admin/categories")
def a_add_cat(req, m, b, u):
    need(u, "admin")
    with LOCK, connect() as conn:
        conn.execute("INSERT INTO categories(name,sort) VALUES(?,?)",
                     (b.get("name") or "新分类", int(b.get("sort") or 9)))
    return {"ok": True}


@route("GET", "/api/admin/settings")
def a_settings(req, m, b, u):
    need(u, "admin")
    with connect() as conn:
        return {k: setting(conn, k) for k in DEFAULT_SETTINGS}


@route("POST", "/api/admin/settings")
def a_save_settings(req, m, b, u):
    need(u, "admin")
    with LOCK, connect() as conn:
        for k, v in b.items():
            if k in DEFAULT_SETTINGS:
                conn.execute("INSERT INTO settings(key,value) VALUES(?,?)"
                             " ON CONFLICT(key) DO UPDATE SET value=excluded.value", (k, str(v)))
    return {"ok": True}


# ---------------------------------------------------------------- HTTP 服务
class Handler(BaseHTTPRequestHandler):
    server_version = "CampusOrder/1.0"

    def log_message(self, fmt, *args):
        pass

    def send_json(self, obj, status=200):
        data = json.dumps(obj, ensure_ascii=False).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(data)))
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        self.wfile.write(data)

    def current_user(self):
        token = self.headers.get("X-Token") or ""
        uid = SESSIONS.get(token)
        if not uid:
            return None
        conn = connect()
        try:
            row = conn.execute("SELECT * FROM users WHERE id=? AND status='active'", (uid,)).fetchone()
            return dict(row) if row else None
        finally:
            conn.close()

    def handle_any(self, method):
        parsed = urlparse(self.path)
        path = parsed.path
        if not path.startswith("/api/"):
            return self.serve_static(path)
        body = body_of(self)
        user = self.current_user()
        for rmethod, pattern, fn, roles in ROUTES:
            if rmethod != method:
                continue
            m = pattern.match(path)
            if not m:
                continue
            try:
                if roles and (not user or user["role"] not in roles):
                    raise ApiError("请先登录或无权访问", 401 if not user else 403)
                result = fn(self, m, body, user)
                return self.send_json({"code": 0, "data": result})
            except ApiError as e:
                return self.send_json({"code": e.code, "msg": e.msg}, 200)
            except Exception as e:
                import traceback
                traceback.print_exc()
                return self.send_json({"code": 500, "msg": "服务器内部错误：" + str(e)}, 200)
        self.send_json({"code": 404, "msg": "接口不存在"}, 404)

    def serve_static(self, path):
        if path in ("/", ""):
            path = "/index.html"
        if path.startswith("/uploads/"):
            name = path.lstrip("/")[len("uploads/"):]
            fpath = os.path.normpath(os.path.join(UPLOAD_DIR, name))
            if not os.path.isfile(fpath):
                # 兼容打包版：示例图片随程序内置，用户新上传的写在 exe 旁
                alt = os.path.normpath(os.path.join(RES, "static", "uploads", name))
                if os.path.isfile(alt):
                    fpath, root = alt, os.path.dirname(alt)
                else:
                    root = UPLOAD_DIR
        else:
            root = STATIC
            fpath = os.path.normpath(os.path.join(STATIC, path.lstrip("/")))
        if not fpath.startswith(root) or not os.path.isfile(fpath):
            self.send_response(404)
            self.end_headers()
            self.wfile.write(b"404 Not Found")
            return
        ext = os.path.splitext(fpath)[1].lower()
        ctype = {".html": "text/html; charset=utf-8", ".js": "application/javascript; charset=utf-8",
                 ".css": "text/css; charset=utf-8", ".png": "image/png", ".jpg": "image/jpeg",
                 ".svg": "image/svg+xml", ".ico": "image/x-icon"}.get(ext, "application/octet-stream")
        with open(fpath, "rb") as f:
            data = f.read()
        self.send_response(200)
        self.send_header("Content-Type", ctype)
        self.send_header("Content-Length", str(len(data)))
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        self.wfile.write(data)

    def do_GET(self):
        self.handle_any("GET")

    def do_POST(self):
        self.handle_any("POST")

    def do_PUT(self):
        self.handle_any("PUT")

    def do_DELETE(self):
        self.handle_any("DELETE")


def main():
    if getattr(sys, "frozen", False):
        # 首次运行：把打包内的示例图片复制到 exe 旁，之后上传的图片都留在这里
        import shutil
        src_uploads = os.path.join(RES, "static", "uploads")
        if os.path.isdir(src_uploads) and not os.path.isdir(UPLOAD_DIR):
            try:
                shutil.copytree(src_uploads, UPLOAD_DIR)
            except Exception:
                os.makedirs(UPLOAD_DIR, exist_ok=True)
    os.makedirs(UPLOAD_DIR, exist_ok=True)
    seed()
    print("=" * 56)
    print("  校园线上点餐服务平台 v1.1 已启动")
    print(f"  访问地址：http://127.0.0.1:{PORT}")
    if getattr(sys, "frozen", False):
        print(f"  数据库文件：{DB_PATH}")
    print("  演示账号：student / shop1 / courier / reviewer / admin，密码均为 123456")
    print("  关闭窗口或按 Ctrl+C 停止服务")
    print("=" * 56)
    srv = ThreadingHTTPServer((HOST, PORT), Handler)
    if getattr(sys, "frozen", False):
        def _open():
            import time as _t, webbrowser
            _t.sleep(1.2)
            webbrowser.open(f"http://127.0.0.1:{PORT}")
        threading.Thread(target=_open, daemon=True).start()
    try:
        srv.serve_forever()
    except KeyboardInterrupt:
        print("\n服务已停止")


if __name__ == "__main__":
    main()

