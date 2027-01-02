//! Schmale Schnittstelle zu Regorus ohne Importe: Die Datei erreicht weder Dateien noch Netz noch Uhr.
//! Texte liegen als UTF-8 im Speicher des Moduls. Antworten beginnen mit "+" (Ergebnis) oder "-" (Fehler).

use regorus::utils::limits::{set_time_source, ExecutionTimerConfig, TimeSource};
use regorus::{Engine, Value};
use std::cell::RefCell;
use std::num::NonZeroU32;
use std::sync::atomic::{AtomicU64, Ordering};
use std::time::Duration;

/// So viele Rechenschritte darf eine Auswertung höchstens brauchen, in Tausend.
const MAX_THOUSAND_STEPS: u64 = 500;

/// Zählt Rechenschritte statt Zeit: Regorus fragt alle 1000 Schritte nach der Uhr, und jede Frage rückt sie
/// um eine Millisekunde vor. So gilt auf jedem Rechner dieselbe Grenze, und das Modul braucht keine Uhr.
struct Steps(AtomicU64);

impl TimeSource for Steps {
    fn now(&self) -> Option<Duration> {
        Some(Duration::from_millis(self.0.fetch_add(1, Ordering::Relaxed)))
    }
}

static STEPS: Steps = Steps(AtomicU64::new(0));

thread_local! {
    static ENGINE: RefCell<Engine> = RefCell::new(limited());
}

fn limited() -> Engine {
    // Schlägt nur fehl, wenn die Quelle schon gesetzt ist.
    let _ = set_time_source(&STEPS);
    let mut engine = Engine::new();
    engine.set_execution_timer_config(ExecutionTimerConfig {
        limit: Duration::from_millis(MAX_THOUSAND_STEPS),
        check_interval: NonZeroU32::new(1000).unwrap(),
    });
    engine
}

/// Platz für einen Text, den die nächste Funktion wieder übernimmt.
#[no_mangle]
pub extern "C" fn allocate(length: usize) -> *mut u8 {
    Box::into_raw(vec![0u8; length].into_boxed_slice()) as *mut u8
}

/// Gibt eine Antwort frei, nachdem der Aufrufer sie gelesen hat.
///
/// # Safety
/// `pointer` und `length` stammen aus `allocate` oder einer Antwort und werden nur einmal übergeben.
#[no_mangle]
pub unsafe extern "C" fn release(pointer: *mut u8, length: usize) {
    drop(Box::from_raw(std::ptr::slice_from_raw_parts_mut(pointer, length)));
}

unsafe fn take(pointer: *mut u8, length: usize) -> Result<String, String> {
    let bytes = Box::from_raw(std::ptr::slice_from_raw_parts_mut(pointer, length));
    String::from_utf8(bytes.into_vec()).map_err(|error| error.to_string())
}

/// Adresse in den oberen, Länge in den unteren 32 Bit.
fn answer(result: Result<String, String>) -> u64 {
    let text = match result {
        Ok(value) => format!("+{value}"),
        Err(error) => format!("-{error}"),
    };
    let bytes = text.into_bytes().into_boxed_slice();
    let length = bytes.len() as u64;
    ((Box::into_raw(bytes) as *mut u8 as usize as u64) << 32) | length
}

/// # Safety
/// Beide Texte stammen aus `allocate`.
#[no_mangle]
pub unsafe extern "C" fn add_policy(name: *mut u8, name_length: usize, rego: *mut u8, rego_length: usize) -> u64 {
    let (name, rego) = (take(name, name_length), take(rego, rego_length));
    answer((|| ENGINE.with(|engine| engine.borrow_mut().add_policy(name?, rego?).map_err(|error| error.to_string())))())
}

/// Wertet eine Regel wie `data.factory.entscheidung` aus. Eingabe und Ergebnis sind JSON.
///
/// # Safety
/// Beide Texte stammen aus `allocate`.
#[no_mangle]
pub unsafe extern "C" fn evaluate(rule: *mut u8, rule_length: usize, input: *mut u8, input_length: usize) -> u64 {
    let (rule, input) = (take(rule, rule_length), take(input, input_length));
    answer((|| {
        ENGINE.with(|engine| {
            let mut engine = engine.borrow_mut();
            engine.set_input(Value::from_json_str(&input?).map_err(|error| error.to_string())?);
            let value = engine.eval_rule(rule?).map_err(|error| error.to_string())?;
            if value == Value::Undefined {
                return Err("Die Regel liefert kein Ergebnis.".to_string());
            }
            value.to_json_str().map_err(|error| error.to_string())
        })
    })())
}
