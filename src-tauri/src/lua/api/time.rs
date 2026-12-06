use chrono::{DateTime, Datelike, Local, LocalResult, Offset, TimeZone, Timelike};
use mlua::{Lua, Table};

use super::mlua_to_nota;
use crate::error::Result as NotaResult;

pub fn build(lua: &Lua) -> NotaResult<Table> {
    let t = lua.create_table().map_err(mlua_to_nota)?;

    let now = lua
        .create_function(|lua, ()| install_2(lua, &Local::now()))
        .map_err(mlua_to_nota)?;
    t.set("now", now).map_err(mlua_to_nota)?;

    Ok(t)
}

fn install_2<Tz: TimeZone>(lua: &Lua, now: &DateTime<Tz>) -> mlua::Result<Table> {
    let t = lua.create_table()?;
    t.set("now_ms", now.timestamp_millis())?;
    t.set("day_start_ms", local_midnight_millis(now))?;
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

fn local_midnight_millis<Tz: TimeZone>(now: &DateTime<Tz>) -> i64 {
    let zero_point = now
        .date_naive()
        .and_hms_opt(0, 0, 0)
        .expect("Midnight is always a valid time");
    match now.timezone().from_local_datetime(&zero_point) {
        LocalResult::Single(zero_point) => zero_point.timestamp_millis(),

        LocalResult::Ambiguous(create, _) => create.timestamp_millis(),

        LocalResult::None => now.timestamp_millis(),
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use chrono::FixedOffset;

    fn dynamic_handle(text_2: &str) -> DateTime<FixedOffset> {
        DateTime::parse_from_rfc3339(text_2).expect("用例里的时间串都是自己写的")
    }

    #[test]
    fn starts_date_using_local_timezone() {
        let handle_get = FixedOffset::east_opt(8 * 3600).expect("东八区合法");

        let now = DateTime::parse_from_rfc3339("2026-09-26T16:00:00Z")
            .expect("用例时间合法")
            .with_timezone(&handle_get);
        let table_2 = zero_point_and_stream(&now);
        assert_eq!(table_2.0, "2026-09-27", "北京已经是 27 日了");
        assert_eq!(table_2.1, 0, "刚好是本地零点，距零点 0 毫秒");

        let system_none = FixedOffset::west_opt(5 * 3600).expect("西五区合法");
        let now = DateTime::parse_from_rfc3339("2026-09-26T16:00:00Z")
            .expect("用例时间合法")
            .with_timezone(&system_none);
        assert_eq!(
            zero_point_and_stream(&now).0,
            "2026-09-26",
            "纽约那边还是 26 日"
        );
    }

    #[test]
    fn computes_milliseconds_since_local_midnight() {
        let now = dynamic_handle("2026-09-27T22:14:33+08:00");
        let (stream, sentence_enter) = zero_point_and_stream(&now);
        assert_eq!(stream, "2026-09-27");
        assert_eq!(sentence_enter, 22 * 3_600_000 + 14 * 60_000 + 33 * 1_000);
    }

    #[test]
    fn exposes_date_components() {
        let lua = Lua::new();
        let now = dynamic_handle("2026-09-27T22:14:33+08:00");
        let t = install_2(&lua, &now).expect("装表不该失败");
        assert_eq!(t.get::<String>("ymd").expect("有 ymd"), "2026-09-27");
        assert_eq!(t.get::<i64>("y").expect("有 y"), 2026);
        assert_eq!(t.get::<i64>("mo").expect("有 mo"), 9);
        assert_eq!(t.get::<i64>("d").expect("有 d"), 27);
        assert_eq!(t.get::<i64>("hh").expect("有 hh"), 22);
        assert_eq!(t.get::<i64>("mi").expect("有 mi"), 14);
        assert_eq!(t.get::<i64>("ss").expect("有 ss"), 33);
        assert_eq!(t.get::<i64>("wday").expect("有 wday"), 6, "周日");
        assert_eq!(
            t.get::<i64>("tz_offset_min").expect("有偏移"),
            480,
            "东八区"
        );
        let now_millis = t.get::<i64>("now_ms").expect("有 now_ms");
        let day_start_millis = t.get::<i64>("day_start_ms").expect("有 day_start_ms");
        assert_eq!(
            now_millis - day_start_millis,
            22 * 3_600_000 + 14 * 60_000 + 33 * 1_000
        );
    }

    #[test]
    fn now_returns_valid_day_offsets() {
        let lua = Lua::new();
        let t = build(&lua).expect("装表不该失败");
        let f: mlua::Function = t.get("now").expect("有 now");
        let now: Table = f.call(()).expect("调一下不该失败");

        let zero_point = now.get::<i64>("day_start_ms").expect("有 day_start_ms");
        let word_can = now.get::<i64>("now_ms").expect("有 now_ms");
        let check = word_can - zero_point;
        assert!(
            (0..86_400_000).contains(&check),
            "距本地零点该在一天之内，实际 {check}"
        );

        let stream: String = now.get("ymd").expect("有 ymd");
        let spell = format!(
            "{:04}-{:02}-{:02}",
            now.get::<i64>("y").expect("有 y"),
            now.get::<i64>("mo").expect("有 mo"),
            now.get::<i64>("d").expect("有 d"),
        );
        assert_eq!(stream, spell, "ymd 与那三个数字该是同一套");
        let line_start = now.get::<i64>("wday").expect("有 wday");
        assert!(
            (0..=6).contains(&line_start),
            "星期该在 0~6，实际 {line_start}"
        );
    }

    fn zero_point_and_stream(now: &DateTime<FixedOffset>) -> (String, i64) {
        let stream = format!("{:04}-{:02}-{:02}", now.year(), now.month(), now.day());
        (stream, now.timestamp_millis() - local_midnight_millis(now))
    }
}
