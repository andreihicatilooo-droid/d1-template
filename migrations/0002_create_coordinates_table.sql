-- Migration number: 0002 	 2026-03-15T00:00:00.000Z
CREATE TABLE IF NOT EXISTS coordinates (
    id INTEGER PRIMARY KEY NOT NULL,
    image_name TEXT NOT NULL,
    raw_text TEXT NOT NULL,
    latitude REAL,
    longitude REAL,
    coord_format TEXT,
    raw_coord TEXT NOT NULL,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
