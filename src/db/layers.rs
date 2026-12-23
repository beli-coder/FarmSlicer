//! When each layer of a print began, as its printer reported it: what lets
//! the player say which layer a moment of the recording shows
//! (web/src/components/preview/past.ts).

use rusqlite::{Connection, params};

use super::Db;

/// Printers record over their videos long before this, and nothing else asks.
const KEEP_DAYS: i64 = 90;

pub(super) fn migrate(conn: &Connection) {
    conn.execute_batch(
        "CREATE TABLE IF NOT EXISTS print_layers (
            print_id TEXT NOT NULL REFERENCES prints(id) ON DELETE CASCADE,
            layer INTEGER NOT NULL, -- 1-based, as printers count
            at INTEGER NOT NULL,    -- Unix seconds
            PRIMARY KEY (print_id, layer)
        ) WITHOUT ROWID;",
    )
    .expect("failed to create the print layers table");
}

impl Db {
    /// The printer is on `layer` now; the first report of it counts.
    pub fn record_layer(&self, print_id: &str, layer: i64, at: i64) {
        let conn = self.conn.lock().unwrap();
        let saved = conn.execute(
            "INSERT OR IGNORE INTO print_layers (print_id, layer, at) VALUES (?1, ?2, ?3)",
            params![print_id, layer, at],
        );
        if let Err(e) = saved {
            eprintln!("Print {print_id}: can't record layer {layer}: {e}");
        }
    }

    /// `(layer, Unix seconds)`, in order.
    pub fn print_layers(&self, print_id: &str) -> Vec<(i64, i64)> {
        let conn = self.conn.lock().unwrap();
        let mut stmt = conn.prepare("SELECT layer, at FROM print_layers WHERE print_id = ?1 ORDER BY layer").unwrap();
        stmt.query_map([print_id], |r| Ok((r.get(0)?, r.get(1)?))).unwrap().filter_map(|r| r.ok()).collect()
    }

    pub fn forget_old_layers(&self, now: i64) {
        let conn = self.conn.lock().unwrap();
        if let Err(e) = conn.execute("DELETE FROM print_layers WHERE at < ?1", [now - KEEP_DAYS * 86400]) {
            eprintln!("Can't clear old print layers: {e}");
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_first_report_of_a_layer_counts_and_old_ones_go() {
        let dir = std::env::temp_dir().join(format!("farmslicer-layers-{}", uuid::Uuid::new_v4()));
        std::fs::create_dir_all(&dir).unwrap();
        let db = Db::open(&dir);
        for id in ["old", "new"] {
            db.conn
                .lock()
                .unwrap()
                .execute(
                    "INSERT INTO prints (id, printer_name, file_name, name, status) VALUES (?1, 'P', 'f', 'n', 'printing')",
                    [id],
                )
                .unwrap();
        }
        let day = 86400;
        db.record_layer("old", 1, 5 * day);
        db.record_layer("new", 2, 100 * day + 60);
        db.record_layer("new", 1, 100 * day);
        db.record_layer("new", 2, 100 * day + 90);
        db.forget_old_layers(100 * day);
        assert_eq!(db.print_layers("old"), vec![]);
        assert_eq!(db.print_layers("new"), vec![(1, 100 * day), (2, 100 * day + 60)]);
        drop(db);
        let _ = std::fs::remove_dir_all(&dir);
    }
}
