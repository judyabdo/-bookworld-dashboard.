"""
create_database.py
Builds the SQLite database (bookworld.db) for the Book World dashboard.

All the data is fictional. Running this file again deletes the old tables
and rebuilds them, and because the random seed is fixed you always get the
same numbers.

Tables:
    branches      (5 rows)
    categories    (5 rows)
    books         (20 rows)
    sales         (1200 rows = 5 branches x 20 books x 12 months)
    expenses      (240 rows  = 5 branches x 12 months x 4 expense types)
    sales_targets (300 rows  = 5 branches x 5 categories x 12 months)
"""
import sqlite3
import random
import calendar
from pathlib import Path

DB_FILE = Path(__file__).with_name("bookworld.db")
YEAR = 2026

# (id, name, country, opened_year, size factor used only for generating data)
BRANCHES = [
    (1, "Cairo",    "Egypt",   2012, 1.00),
    (2, "Dubai",    "UAE",     2015, 1.25),
    (3, "London",   "UK",      2010, 1.45),
    (4, "New York", "USA",     2014, 1.65),
    (5, "Paris",    "France",  2018, 1.10),
]

CATEGORIES = ["Fiction", "Non-Fiction", "Science & Technology", "Children", "Academic"]

# (title, author, category_id, list price, popularity)
BOOKS = [
    ("The Last Lighthouse",        "Marian Holt",    1, 18, 1.2),
    ("Streets of Amber",           "Karim Nasser",   1, 16, 1.0),
    ("A Quiet Storm",              "Elena Voss",     1, 20, 0.9),
    ("The Paper Garden",           "Tarek Mounir",   1, 15, 0.8),
    ("Habits of Focus",            "Daniel Reed",    2, 22, 1.3),
    ("Money Made Simple",          "Laila Farouk",   2, 24, 1.1),
    ("Walking Through History",    "Peter Hale",     2, 26, 0.7),
    ("The Honest Leader",          "Sara Whitman",   2, 21, 0.9),
    ("Data Step by Step",          "Omar Salem",     3, 38, 1.0),
    ("Inside the Machine",         "Nora Klein",     3, 34, 0.8),
    ("Cosmos in Brief",            "Adel Rashid",    3, 28, 0.9),
    ("AI and Society",             "Mia Tanaka",     3, 32, 1.1),
    ("Luna and the Moon Cat",      "Hana Yusuf",     4, 12, 1.3),
    ("The Tiny Dragon",            "Chris Ellis",    4, 11, 1.1),
    ("Counting with Ollie",        "Rana Gamal",     4, 10, 0.9),
    ("Adventures at the Zoo",      "Ben Carter",     4, 13, 1.0),
    ("Calculus Essentials",        "Dr. Hany Fathy", 5, 55, 0.7),
    ("Introduction to Statistics", "Dr. Amy Lloyd",  5, 48, 0.8),
    ("Organic Chemistry Notes",    "Dr. Sami Aziz",  5, 52, 0.6),
    ("Engineering Physics",        "Dr. Rita Moore", 5, 60, 0.6),
]

EXPENSE_TYPES = [("Rent", 1500), ("Salaries", 2300), ("Marketing", 650), ("Utilities", 260)]


def season(category_id, month):
    """Rough seasonal multiplier so the monthly line chart is not flat."""
    f = 1.0
    if month in (11, 12):            # holiday gifts
        f += 0.30
    if category_id == 5:             # academic books: start of each semester
        if month in (2, 9, 10):
            f += 0.80
        if month in (7, 8):
            f -= 0.15
    if category_id == 4 and month in (6, 7, 8, 12):   # kids: summer + Christmas
        f += 0.40
    if category_id == 1 and month in (6, 7, 8):       # beach reading
        f += 0.25
    if category_id == 2 and month in (1, 2):          # new year resolutions
        f += 0.30
    if category_id == 3 and month in (1, 9):
        f += 0.25
    return f


def create_database():
    rng = random.Random(2026)

    with sqlite3.connect(DB_FILE) as db:
        db.executescript("""
            PRAGMA foreign_keys = ON;
            DROP TABLE IF EXISTS sales_targets;
            DROP TABLE IF EXISTS expenses;
            DROP TABLE IF EXISTS sales;
            DROP TABLE IF EXISTS books;
            DROP TABLE IF EXISTS categories;
            DROP TABLE IF EXISTS branches;

            CREATE TABLE branches (
                branch_id    INTEGER PRIMARY KEY,
                branch_name  TEXT NOT NULL,
                country      TEXT NOT NULL,
                opened_year  INTEGER NOT NULL
            );
            CREATE TABLE categories (
                category_id    INTEGER PRIMARY KEY,
                category_name  TEXT NOT NULL
            );
            CREATE TABLE books (
                book_id      INTEGER PRIMARY KEY,
                title        TEXT NOT NULL,
                author       TEXT NOT NULL,
                category_id  INTEGER NOT NULL REFERENCES categories(category_id),
                list_price   REAL NOT NULL CHECK (list_price > 0)
            );
            CREATE TABLE sales (
                sale_id     INTEGER PRIMARY KEY,
                branch_id   INTEGER NOT NULL REFERENCES branches(branch_id),
                book_id     INTEGER NOT NULL REFERENCES books(book_id),
                sale_date   TEXT NOT NULL,
                quantity    INTEGER NOT NULL CHECK (quantity > 0),
                unit_price  REAL NOT NULL CHECK (unit_price >= 0),
                unit_cost   REAL NOT NULL CHECK (unit_cost >= 0)
            );
            CREATE TABLE expenses (
                expense_id    INTEGER PRIMARY KEY,
                branch_id     INTEGER NOT NULL REFERENCES branches(branch_id),
                expense_date  TEXT NOT NULL,
                expense_type  TEXT NOT NULL,
                amount        REAL NOT NULL CHECK (amount >= 0)
            );
            CREATE TABLE sales_targets (
                target_id      INTEGER PRIMARY KEY,
                branch_id      INTEGER NOT NULL REFERENCES branches(branch_id),
                category_id    INTEGER NOT NULL REFERENCES categories(category_id),
                month          INTEGER NOT NULL CHECK (month BETWEEN 1 AND 12),
                target_amount  REAL NOT NULL
            );
            CREATE INDEX idx_sales_branch ON sales(branch_id);
            CREATE INDEX idx_sales_book   ON sales(book_id);
            CREATE INDEX idx_sales_date   ON sales(sale_date);
        """)

        db.executemany("INSERT INTO branches VALUES (?,?,?,?)",
                       [(b[0], b[1], b[2], b[3]) for b in BRANCHES])
        db.executemany("INSERT INTO categories VALUES (?,?)",
                       list(enumerate(CATEGORIES, 1)))
        db.executemany("INSERT INTO books VALUES (?,?,?,?,?)",
                       [(i, b[0], b[1], b[2], b[3]) for i, b in enumerate(BOOKS, 1)])

        # revenue per (branch, category, month), used later to set the targets
        revenue = {}

        for branch_id, _, _, _, size in BRANCHES:
            for month in range(1, 13):
                last_day = calendar.monthrange(YEAR, month)[1]

                # one sales record per book per branch per month
                for book_id, (_, _, cat, price, pop) in enumerate(BOOKS, 1):
                    unit_price = round(price * rng.uniform(0.92, 1.08), 2)
                    unit_cost = round(unit_price * rng.uniform(0.48, 0.66), 2)
                    qty = int(rng.randint(12, 40) * size * pop * season(cat, month))
                    qty = max(qty, 1)
                    day = rng.randint(1, last_day)
                    db.execute(
                        "INSERT INTO sales (branch_id, book_id, sale_date, quantity, unit_price, unit_cost) "
                        "VALUES (?,?,?,?,?,?)",
                        (branch_id, book_id, f"{YEAR}-{month:02d}-{day:02d}", qty, unit_price, unit_cost))
                    key = (branch_id, cat, month)
                    revenue[key] = revenue.get(key, 0) + qty * unit_price

                # monthly operating expenses (not linked to a single book)
                for kind, base in EXPENSE_TYPES:
                    amount = round(base * (0.6 + 0.4 * size) * rng.uniform(0.88, 1.12), 2)
                    db.execute(
                        "INSERT INTO expenses (branch_id, expense_date, expense_type, amount) VALUES (?,?,?,?)",
                        (branch_id, f"{YEAR}-{month:02d}-01", kind, amount))

        # management sets targets close to (but not equal to) what is really sold
        for (branch_id, cat, month), value in sorted(revenue.items()):
            target = round(value * rng.uniform(0.90, 1.12), -2)
            db.execute(
                "INSERT INTO sales_targets (branch_id, category_id, month, target_amount) VALUES (?,?,?,?)",
                (branch_id, cat, month, target))


if __name__ == "__main__":
    create_database()
    print("Database created:", DB_FILE)
