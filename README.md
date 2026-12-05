# Book World Dashboard
DSAI 203 final project, Fall 2026 - Judy Abdo (202505898), Jana Mohamed (202506423).

Flask + SQLite backend, charts drawn with amCharts 5. Fictional data, USD, Jan-Dec 2026.

Run: `pip install -r requirements.txt`, then `python app.py`, open http://127.0.0.1:5000/
Reset the data: `python create_database.py`.

API: `GET /api/dashboard?branch_id=1-5&category_id=1-5&quarter=1-4` (all optional).

Deploy (e.g. Render): build `pip install -r requirements.txt`, start `gunicorn --bind 0.0.0.0:$PORT app:app`.
Report: see `report/` (run `python report/build_report.py` to rebuild report.html).
