"""Restore an exported D1 backup in memory, rehearse pending additive SQL, emit no records."""
import hashlib
import pathlib
import sqlite3
import sys

def quote(s):
    return '"' + s.replace('"', '""') + '"'

def integrity(db):
    if db.execute("PRAGMA integrity_check").fetchall() != [("ok",)]:
        raise ValueError("integrity")
    if db.execute("PRAGMA foreign_key_check").fetchall():
        raise ValueError("foreign keys")

def tables(db):
    return {name: [r[1] for r in db.execute("PRAGMA table_info(" + quote(name) + ")")] for (name,) in db.execute("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%'")}

def digest(db, table, columns):
    rows = sorted(hashlib.sha256(repr(row).encode()).digest() for row in db.execute("SELECT " + ",".join(map(quote, columns)) + " FROM " + quote(table)))
    return len(rows), hashlib.sha256(b"".join(rows)).digest()

def rehearse(sql, migration_dir):
    with sqlite3.connect(":memory:") as db:
        db.executescript(sql)
        integrity(db)
        paths = sorted(pathlib.Path(migration_dir).glob("*.sql"))
        names = [p.name for p in paths]
        applied = [r[0] for r in db.execute("SELECT name FROM d1_migrations ORDER BY id")]
        if not applied or applied != names[:len(applied)]:
            raise ValueError("migration ledger differs from reviewed prefix")
        pending = paths[len(applied):]
        if [p.name for p in pending] not in ([], ["0040_homebase_pin_links.sql"]):
            raise ValueError("unexpected pending migration; review separately")
        original = tables(db)
        before = {name: digest(db,name,cols) for name,cols in original.items()}
        db.execute("PRAGMA foreign_keys=ON")
        for path in pending:
            db.executescript(path.read_text())
            integrity(db)
        after = tables(db)
        for name, cols in original.items():
            if name not in after or after[name][:len(cols)] != cols:
                raise ValueError("existing columns changed")
            if digest(db,name,cols) != before[name]:
                raise ValueError("existing row values or counts changed")
        print("SQLite restore, integrity, exact migration prefix and original row preservation passed.")

if __name__ == "__main__":
    try:
        rehearse(pathlib.Path(sys.argv[1]).read_text(),sys.argv[2])
    except (ValueError, sqlite3.Error, OSError, IndexError) as exc:
        print("Restore/rehearsal blocked (" + type(exc).__name__ + ").",file=sys.stderr)
        sys.exit(1)
