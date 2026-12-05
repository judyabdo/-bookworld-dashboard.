"""
app.py
Flask server for the Book World dashboard.

  /               -> the dashboard page
  /api/dashboard  -> JSON data used by the amCharts charts

Optional query parameters for /api/dashboard:
  branch_id    1-5   (leave out for all branches)
  category_id  1-5   (leave out for all categories)
  quarter      1-4   (leave out for the whole year)
"""
import os
import sqlite3
import calendar
from pathlib import Path
from flask import Flask, jsonify, request, render_template

app = Flask(__name__)
DB_FILE = Path(__file__).with_name("bookworld.db")


def read_id(name, valid_ids):
    """Read an optional integer parameter and check it is allowed.
    Returns None when the parameter is missing. Raises ValueError if bad."""
    raw = request.args.get(name)
    if raw is None or raw == "":
        return None
    try:
        value = int(raw)
    except ValueError:
        raise ValueError(name)
    if value not in valid_ids:
        raise ValueError(name)
    return value


@app.route("/")
def home():
    return render_template("index.html")


@app.route("/api/dashboard")
def dashboard():
    with sqlite3.connect(DB_FILE) as db:
        branch_names = dict(db.execute("SELECT branch_id, branch_name FROM branches ORDER BY branch_id"))
        category_names = dict(db.execute("SELECT category_id, category_name FROM categories ORDER BY category_id"))

        # ---- 1. read and validate the filters --------------------------------
        try:
            branch_id = read_id("branch_id", branch_names)
            category_id = read_id("category_id", category_names)
            quarter = read_id("quarter", {1, 2, 3, 4})
        except ValueError as bad:
            return jsonify(error=f"Invalid {bad}"), 400

        months = list(range(1, 13)) if quarter is None else list(range(quarter * 3 - 2, quarter * 3 + 1))
        month_marks = ",".join("?" * len(months))

        # ---- 2. read the grouped data from SQL --------------------------------
        # sales grouped by branch / category / month
        sales_rows = db.execute(f"""
            SELECT s.branch_id, bk.category_id,
                   CAST(strftime('%m', s.sale_date) AS INTEGER) AS m,
                   SUM(s.quantity * s.unit_price),
                   SUM(s.quantity * s.unit_cost),
                   SUM(s.quantity)
            FROM sales s JOIN books bk ON bk.book_id = s.book_id
            GROUP BY s.branch_id, bk.category_id, m
            HAVING m IN ({month_marks})""", months).fetchall()

        # operating expenses grouped by branch / month
        # (they are grouped on their own so they are not multiplied by the sales rows)
        expense_rows = db.execute(f"""
            SELECT branch_id, CAST(strftime('%m', expense_date) AS INTEGER) AS m, SUM(amount)
            FROM expenses GROUP BY branch_id, m HAVING m IN ({month_marks})""", months).fetchall()
        expenses = {(b, m): v for b, m, v in expense_rows}

        target_rows = db.execute(f"""
            SELECT branch_id, category_id, month, target_amount
            FROM sales_targets WHERE month IN ({month_marks})""", months).fetchall()

        # ---- 3. top 5 books (this one is filtered in SQL directly) ------------
        where, params = [f"CAST(strftime('%m', s.sale_date) AS INTEGER) IN ({month_marks})"], list(months)
        if branch_id:
            where.append("s.branch_id = ?")
            params.append(branch_id)
        if category_id:
            where.append("bk.category_id = ?")
            params.append(category_id)
        top_rows = db.execute(f"""
            SELECT bk.title, c.category_name, SUM(s.quantity), SUM(s.quantity * s.unit_price)
            FROM sales s
            JOIN books bk ON bk.book_id = s.book_id
            JOIN categories c ON c.category_id = bk.category_id
            WHERE {' AND '.join(where)}
            GROUP BY bk.book_id
            ORDER BY 3 DESC, bk.book_id
            LIMIT 5""", params).fetchall()

    # ---- 4. combine in python --------------------------------------------
    # Operating expenses belong to the branch, not to a category. When the user
    # picks a category we give it a share of the branch expenses equal to its
    # share of the branch revenue in that month.
    month_revenue = {}                         # (branch, month) -> revenue of all categories
    for b, c, m, rev, cogs, units in sales_rows:
        month_revenue[(b, m)] = month_revenue.get((b, m), 0) + rev

    def allocated_expense(b, c, m, rev):
        total = month_revenue.get((b, m), 0)
        return expenses.get((b, m), 0) * rev / total if total else 0

    # numbers for the branch charts: all branches, filtered by category (and quarter)
    branch_stats = {b: dict(revenue=0, cogs=0, operating=0) for b in branch_names}
    # numbers for the other charts: filtered by branch and category
    month_stats = {m: dict(revenue=0, cogs=0, operating=0, units=0, target=0) for m in months}
    category_stats = {c: 0 for c in category_names}                 # branch + quarter filter only
    kpi = dict(revenue=0, cogs=0, operating=0, units=0, target=0)

    for b, c, m, rev, cogs, units in sales_rows:
        op = allocated_expense(b, c, m, rev)
        if category_id is None or c == category_id:
            branch_stats[b]["revenue"] += rev
            branch_stats[b]["cogs"] += cogs
            branch_stats[b]["operating"] += op
        if branch_id is None or b == branch_id:
            category_stats[c] += rev
            if category_id is None or c == category_id:
                for box in (month_stats[m], kpi):
                    box["revenue"] += rev
                    box["cogs"] += cogs
                    box["operating"] += op
                    box["units"] += units

    for b, c, m, target in target_rows:
        if (branch_id is None or b == branch_id) and (category_id is None or c == category_id):
            month_stats[m]["target"] += target
            kpi["target"] += target

    expense_total = kpi["cogs"] + kpi["operating"]
    profit = kpi["revenue"] - expense_total

    return jsonify(
        filters=dict(branch_id=branch_id, category_id=category_id, quarter=quarter),
        kpis=dict(
            revenue=round(kpi["revenue"], 2),
            expenses=round(expense_total, 2),
            profit=round(profit, 2),
            margin=round(profit / kpi["revenue"] * 100, 1) if kpi["revenue"] else 0,
            units=kpi["units"],
            achievement=round(kpi["revenue"] / kpi["target"] * 100, 1) if kpi["target"] else 0,
        ),
        monthly=[dict(
            month=calendar.month_abbr[m],
            revenue=round(v["revenue"], 2),
            profit=round(v["revenue"] - v["cogs"] - v["operating"], 2),
            units=v["units"],
            target=round(v["target"], 2),
        ) for m, v in month_stats.items()],
        categories=[dict(
            category=category_names[c],
            revenue=round(v, 2),
            selected=(category_id is None or c == category_id),
        ) for c, v in category_stats.items()],
        branches=[dict(
            branch=branch_names[b],
            revenue=round(v["revenue"], 2),
            expenses=round(v["cogs"] + v["operating"], 2),
            profit=round(v["revenue"] - v["cogs"] - v["operating"], 2),
            selected=(branch_id is None or b == branch_id),
        ) for b, v in branch_stats.items()],
        topBooks=[dict(title=t, category=c, units=u, revenue=round(r, 2)) for t, c, u, r in top_rows],
    )


if __name__ == "__main__":
    # On our own computer: http://127.0.0.1:5000
    # On a hosting service (Render, PythonAnywhere...) the service gives us a PORT,
    # so we listen on all addresses. (Normally gunicorn starts the app there, see Procfile.)
    port = int(os.environ.get("PORT", 5000))
    host = "0.0.0.0" if "PORT" in os.environ else "127.0.0.1"
    app.run(host=host, port=port, debug=False)
