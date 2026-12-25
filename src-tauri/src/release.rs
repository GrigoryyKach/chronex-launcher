//! Is a release's tag newer than this build? For the phone, which only sends the person to the page.

fn numbers(version: &str) -> Option<[u64; 3]> {
    let mut parts = version.trim().trim_start_matches('v').split('.').map(|p| p.parse().ok());
    let out = [parts.next()??, parts.next()??, parts.next()??];
    parts.next().is_none().then_some(out)
}

pub fn newer(tag: &str, current: &str) -> bool {
    matches!((numbers(tag), numbers(current)), (Some(t), Some(c)) if t > c)
}
