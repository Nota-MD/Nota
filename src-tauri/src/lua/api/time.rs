use chrono::{DateTime, Datelike, Local, LocalResult, Offset, TimeZone, Timelike};
use mlua::{Lua, Table};

use super::mlua_to_nota;
use crate::error::Result as NotaResult;

pub fn build(lua: &Lua) -> NotaResult<Table> {
    let t = lua.create_table().map_err(mlua_to_nota)?;

    let now = lua
        .create_function(|lua, ()| build_time_table(lua, &Local::now()))
        .map_err(mlua_to_nota)?;
    t.set("now", now).map_err(mlua_to_nota)?;

    Ok(t)
}

fn build_time_table<Tz: TimeZone>(lua: &Lua, now: &DateTime<Tz>) -> mlua::Result<Table> {
    let t = lua.create_table()?;
    t.set("now_ms", now.timestamp_millis())?;
    t.set("day_start_ms", local_midnight_ms(now))?;
    t.set(
        "ymd",
        format!("{:04}-{:02}-{:02}", now.year(), now.month(), now.day()),
    )?;
    t.set("y", now.year())?;
    t.set("mo", now.month())?;
    t.set("d", now.day())?;
    t.set("hh", now.hour())?;
    t.set("mi", now.minute())?;
    t.set("ss", now.second())?;

    t.set("wday", now.weekday().num_days_from_monday())?;

    t.set("tz_offset_min", now.offset().fix().local_minus_utc() / 60)?;
    Ok(t)
}

fn local_midnight_ms<Tz: TimeZone>(now: &DateTime<Tz>) -> i64 {
    let midnight = now
        .date_naive()
        .and_hms_opt(0, 0, 0)
        .expect("Midnight is always a valid time");
    match now.timezone().from_local_datetime(&midnight) {
        LocalResult::Single(midnight) => midnight.timestamp_millis(),

        LocalResult::Ambiguous(earlier, _) => earlier.timestamp_millis(),

        LocalResult::None => now.timestamp_millis(),
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use chrono::FixedOffset;

    fn parse_time(text: &str) -> DateTime<FixedOffset> {
        DateTime::parse_from_rfc3339(text).expect("test timestamps must be valid")
    }

    #[test]
    fn day_start_is_computed_in_local_time_not_utc() {
        let offset = FixedOffset::east_opt(8 * 3600).expect("UTC+8 must be a valid fixed offset");

        let now = DateTime::parse_from_rfc3339("2026-09-26T16:00:00Z")
            .expect("test timestamp must be valid")
            .with_timezone(&offset);
        let (ymd, elapsed_ms) = ymd_and_elapsed_ms(&now);
        assert_eq!(ymd, "2026-09-27", "Beijing is already on September 27");
        assert_eq!(elapsed_ms, 0, "the local time is exactly midnight");

        let system_offset =
            FixedOffset::west_opt(5 * 3600).expect("UTC-5 must be a valid fixed offset");
        let now = DateTime::parse_from_rfc3339("2026-09-26T16:00:00Z")
            .expect("test timestamp must be valid")
            .with_timezone(&system_offset);
        assert_eq!(
            ymd_and_elapsed_ms(&now).0,
            "2026-09-26",
            "New York is still on September 26"
        );
    }

    #[test]
    fn elapsed_ms_is_measured_from_local_midnight() {
        let now = parse_time("2026-09-27T22:14:33+08:00");
        let (ymd, elapsed_ms) = ymd_and_elapsed_ms(&now);
        assert_eq!(ymd, "2026-09-27");
        assert_eq!(elapsed_ms, 22 * 3_600_000 + 14 * 60_000 + 33 * 1_000);
    }

    #[test]
    fn build_time_table_exposes_all_expected_fields() {
        let lua = Lua::new();
        let now = parse_time("2026-09-27T22:14:33+08:00");
        let t = build_time_table(&lua, &now).expect("building the time table must succeed");
        assert_eq!(
            t.get::<String>("ymd").expect("ymd must exist"),
            "2026-09-27"
        );
        assert_eq!(t.get::<i64>("y").expect("y must exist"), 2026);
        assert_eq!(t.get::<i64>("mo").expect("mo must exist"), 9);
        assert_eq!(t.get::<i64>("d").expect("d must exist"), 27);
        assert_eq!(t.get::<i64>("hh").expect("hh must exist"), 22);
        assert_eq!(t.get::<i64>("mi").expect("mi must exist"), 14);
        assert_eq!(t.get::<i64>("ss").expect("ss must exist"), 33);
        assert_eq!(t.get::<i64>("wday").expect("wday must exist"), 6, "Sunday");
        assert_eq!(
            t.get::<i64>("tz_offset_min")
                .expect("tz_offset_min must exist"),
            480,
            "UTC+8 is 480 minutes"
        );
        let now_ms = t.get::<i64>("now_ms").expect("now_ms must exist");
        let day_start_ms = t
            .get::<i64>("day_start_ms")
            .expect("day_start_ms must exist");
        assert_eq!(
            now_ms - day_start_ms,
            22 * 3_600_000 + 14 * 60_000 + 33 * 1_000
        );
    }

    #[test]
    fn now_function_returns_a_consistent_table() {
        let lua = Lua::new();
        let t = build(&lua).expect("building the time module must succeed");
        let f: mlua::Function = t.get("now").expect("now must exist");
        let now: Table = f.call(()).expect("calling now must succeed");

        let day_start_ms = now
            .get::<i64>("day_start_ms")
            .expect("day_start_ms must exist");
        let now_ms = now.get::<i64>("now_ms").expect("now_ms must exist");
        let elapsed_ms = now_ms - day_start_ms;
        assert!(
            (0..86_400_000).contains(&elapsed_ms),
            "elapsed time since local midnight must be within one day, got {elapsed_ms}"
        );

        let ymd: String = now.get("ymd").expect("ymd must exist");
        let formatted = format!(
            "{:04}-{:02}-{:02}",
            now.get::<i64>("y").expect("y must exist"),
            now.get::<i64>("mo").expect("mo must exist"),
            now.get::<i64>("d").expect("d must exist"),
        );
        assert_eq!(ymd, formatted, "ymd must match the numeric fields");
        let weekday = now.get::<i64>("wday").expect("wday must exist");
        assert!(
            (0..=6).contains(&weekday),
            "weekday must be between 0 and 6, got {weekday}"
        );
    }

    fn ymd_and_elapsed_ms(now: &DateTime<FixedOffset>) -> (String, i64) {
        let ymd = format!("{:04}-{:02}-{:02}", now.year(), now.month(), now.day());
        (ymd, now.timestamp_millis() - local_midnight_ms(now))
    }
}
