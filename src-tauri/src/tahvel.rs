//! Расписание из Tahvel (tahveltp.edu.ee) — на нём публикуют пары школы Эстонии. Ссылка на страницу группы → адреса запросов
pub struct Src { pub host: String, pub school: u32, pub group: String }

/// Страница группы вида https://tahveltp.edu.ee/#/schoolBoard/8/group/<код>. None — это не Tahvel, Err — Tahvel, но не страница группы
pub fn source(url: &str) -> Option<Result<Src, &'static str>> {
    let rest = url.trim().trim_start_matches("https://").trim_start_matches("http://");
    let host = rest.split(['/', '#', '?']).next().unwrap_or("").to_lowercase();
    if host != "tahveltp.edu.ee" && host != "tahvel.edu.ee" { return None; }
    let parts: Vec<&str> = rest.split(['/', '?', '&', '=', '#']).collect();
    let uuid = |s: &str| s.len() == 36 && s.bytes().enumerate().all(|(i, b)| if matches!(i, 8 | 13 | 18 | 23) { b == b'-' } else { b.is_ascii_hexdigit() });
    let at = parts.iter().position(|p| p.eq_ignore_ascii_case("group"));
    let group = at.and_then(|i| parts.get(i + 1)).filter(|s| uuid(s));
    let school = at.and_then(|i| parts[..i].iter().rev().find_map(|p| p.parse::<u32>().ok()));
    Some(match (school, group) {
        (Some(school), Some(g)) => Ok(Src { host: "tahveltp.edu.ee".into(), school, group: g.to_lowercase() }),
        _ => Err("Это общая страница школы. Открой на ней «Õpperühmade tunniplaan», выбери свою группу и скопируй ссылку оттуда"),
    })
}
/// Дни от 1970 года → 2026-12-25
fn iso(days: i64) -> String {
    let z = days + 719_468;
    let era = z.div_euclid(146_097);
    let doe = z.rem_euclid(146_097);
    let yoe = (doe - doe / 1460 + doe / 36_524 - doe / 146_096) / 365;
    let doy = doe - (365 * yoe + yoe / 4 - yoe / 100);
    let mp = (5 * doy + 2) / 153;
    let (d, m) = (doy - (153 * mp + 2) / 5 + 1, if mp < 10 { mp + 3 } else { mp - 9 });
    format!("{:04}-{m:02}-{d:02}", yoe + era * 400 + if m <= 2 { 1 } else { 0 })
}
pub fn page_url(s: &Src, now_ms: u128, page: usize) -> String {
    let day = (now_ms / 86_400_000) as i64;
    format!("https://{}/hois_back/timetableevents/timetableSearch?schoolId={}&studentGroups={}&from={}T00:00:00.000Z&thru={}T23:59:59.999Z&lang=ET&page={page}&size=300", s.host, s.school, s.group, iso(day - 31), iso(day + 200))
}

#[cfg(test)]
mod tests {
    use super::*;
    const G: &str = "b10a05f3-0a10-4148-938a-7abe7dcef483";
    #[test] fn links() {
        for u in [format!("https://tahveltp.edu.ee/#/schoolBoard/8/group/{G}"), format!("tahveltp.edu.ee/#/schoolBoard/8/group/{G}?date=2026"), format!(" https://TAHVELTP.edu.ee/#/schoolBoard/8/group/{G}/ ")] { let s = source(&u).unwrap().ok().unwrap(); assert_eq!((s.school, s.group.as_str()), (8, G)); }
        assert!(source("https://tahveltp.edu.ee/#/schoolBoard/8").unwrap().is_err());
        assert!(source("https://calendar.google.com/x.ics").is_none());
    }
    #[test] fn dates() { assert_eq!(iso(0), "1970-01-01"); assert_eq!(iso(20_812), "2026-12-25"); assert_eq!(iso(21_243), "2028-02-29"); }
}
