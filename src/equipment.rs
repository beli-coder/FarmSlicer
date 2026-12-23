//! What a printer has fitted: its build plate and nozzle
//! (`plans/printer-equipment.md`).
//!
//! - A nozzle the printer reports (`PrinterStatus::nozzle_diameter`: Bambu,
//!   Klipper, PrusaLink) is written to its record as soon as it differs
//!   ([`run`]), and nobody can set another while it reports one.
//! - People who swap a plate (or a nozzle the printer doesn't report) say
//!   so from the Slice page: `POST /api/printers/{id}/equipment`
//!   (src/printers_api.rs). Who may is the site setting
//!   `equipment_editors` ([`may_set`]).

use std::collections::HashMap;
use std::sync::Arc;

use tokio::sync::broadcast::error::RecvError;

use crate::access::{self, Effect};
use crate::db::Printer;
use crate::groups::{Tree, Viewer};
use crate::permissions::Cap;
use crate::server::AppState;

/// `equipment_editors`: who may change a printer's plate and nozzle
/// besides `printers.manage` holders.
/// - `operators`: `printers.operate` holders and the printer's pool
///   operators (the default)
/// - `printers`: anyone the access rules let print on it (allow or approve)
/// - `managers`: nobody else
pub const EDITORS: &[&str] = &["operators", "printers", "managers"];

pub fn editors(state: &AppState) -> String {
    state
        .db
        .get_setting("equipment_editors")
        .filter(|v| EDITORS.contains(&v.as_str()))
        .unwrap_or_else(|| "operators".into())
}

/// May `viewer` change what `printer` has fitted?
pub fn may_set(state: &AppState, editors: &str, tree: &Tree, viewer: &Viewer, printer: &Printer) -> bool {
    if viewer.can(Cap::PrintersManage) {
        return true;
    }
    let operates = || viewer.can(Cap::PrintersOperate) || crate::pools::operates(state, viewer, Some(&printer.id));
    match editors {
        "printers" => operates() || access::decide(&state.db, tree, Some(viewer), printer).effect != Effect::Deny,
        "managers" => false,
        _ => operates(),
    }
}

/// The nozzle the printer reports now, while it is online.
pub fn reported_nozzle(state: &AppState, printer_id: &str) -> Option<String> {
    state.printers.status(printer_id).filter(|s| s.online).and_then(|s| s.nozzle_diameter)
}

/// Keep each printer's recorded nozzle to what it reports.
pub async fn run(state: Arc<AppState>) {
    let mut events = state.printers.subscribe();
    // The last nozzle each printer reported: the database is only read
    // when that changes.
    let mut seen: HashMap<String, String> = HashMap::new();
    loop {
        let statuses = match events.recv().await {
            Ok(status) => vec![status],
            Err(RecvError::Lagged(_)) => state.printers.statuses(),
            Err(RecvError::Closed) => return,
        };
        for status in statuses {
            let Some(nozzle) = status.nozzle_diameter.filter(|_| status.online) else { continue };
            if seen.get(&status.printer_id) == Some(&nozzle) {
                continue;
            }
            seen.insert(status.printer_id.clone(), nozzle.clone());
            let Some(printer) = state.db.get_printer(&status.printer_id) else { continue };
            if printer.nozzle_diameter == nozzle {
                continue;
            }
            println!(
                "Printer {}: reports a {nozzle} mm nozzle (was {}); recorded",
                printer.name,
                if printer.nozzle_diameter.is_empty() { "unset" } else { printer.nozzle_diameter.as_str() }
            );
            state
                .db
                .update_printer(&printer.id, None, None, Some(&nozzle), None, None, None, None, None, None, None);
        }
    }
}
