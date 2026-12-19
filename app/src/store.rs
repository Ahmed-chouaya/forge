use anyhow::{Context, Result, anyhow, bail};
use serde_json::{Value, json};
use std::collections::BTreeMap;
use std::fs;
use std::path::{Path, PathBuf};
use std::process::Command;

#[cfg(test)]
pub static ENV_LOCK: std::sync::Mutex<()> = std::sync::Mutex::new(());

pub fn forge_home() -> PathBuf {
    std::env::var_os("FORGE_HOME")
        .map(PathBuf::from)
        .unwrap_or_else(|| PathBuf::from(std::env::var_os("HOME").unwrap_or_default()).join(".forge"))
}

pub fn read_json(path: &Path) -> Result<Value> {
    let text = fs::read_to_string(path).with_context(|| format!("read {}", path.display()))?;
    serde_json::from_str(&text).with_context(|| format!("parse {}", path.display()))
}

pub fn write_json(path: &Path, value: &Value) -> Result<()> {
    if let Some(dir) = path.parent() {
        fs::create_dir_all(dir)?;
    }
    let tmp = path.with_extension(format!("tmp-{}", std::process::id()));
    fs::write(&tmp, serde_json::to_string_pretty(value)? + "\n")?;
    fs::rename(&tmp, path)?;
    Ok(())
}

fn registry_file() -> PathBuf {
    forge_home().join("repos.json")
}

pub fn list_repos() -> Vec<String> {
    read_json(&registry_file())
        .ok()
        .and_then(|v| v.get("repos").cloned())
        .and_then(|v| serde_json::from_value(v).ok())
        .unwrap_or_default()
}

pub fn set_repos(repos: &[String]) -> Result<()> {
    write_json(&registry_file(), &json!({ "repos": repos }))
}

pub fn repo_at(id: usize) -> Result<PathBuf> {
    list_repos().get(id).map(PathBuf::from).ok_or_else(|| anyhow!("unknown repo {id}"))
}

pub fn git(root: &Path, args: &[&str]) -> Option<String> {
    let out = Command::new("git").args(args).current_dir(root).output().ok()?;
    out.status.success().then(|| String::from_utf8_lossy(&out.stdout).trim().to_string())
}

/// The git operation in progress in `git_dir` (merge, cherry-pick, revert, rebase, bisect), if any.
pub fn git_busy(git_dir: &Path) -> Option<&'static str> {
    ["MERGE_HEAD", "CHERRY_PICK_HEAD", "REVERT_HEAD", "rebase-merge", "rebase-apply", "BISECT_LOG"].into_iter().find(|f| git_dir.join(f).exists())
}

/// `rel` is tracked and has no uncommitted change.
pub fn tracked_clean(repo: &Path, rel: &str) -> bool {
    git(repo, &["ls-files", "--error-unmatch", "--", rel]).is_some() && git(repo, &["-c", "core.fsmonitor=false", "status", "--porcelain", "--", rel]).is_some_and(|s| s.is_empty())
}

/// Commits only `rels` as forge (hooks off, local, never pushed). The caller holds the checkout lock. None when an
/// owner's git operation is in progress, HEAD is detached, or nothing changed.
pub fn commit_forge(repo: &Path, rels: &[&str], message: &str) -> Result<Option<String>> {
    let Some(git_dir) = git(repo, &["rev-parse", "--absolute-git-dir"]) else { bail!("{} is not a git repository", repo.display()) };
    if git_busy(Path::new(&git_dir)).is_some() || git(repo, &["symbolic-ref", "-q", "HEAD"]).is_none() {
        return Ok(None);
    }
    let out = Command::new("git")
        .args(["-c", "core.hooksPath=/dev/null", "-c", "core.fsmonitor=false", "-c", "commit.gpgsign=false", "commit", "--only", "-m", message, "--"])
        .args(rels)
        .envs([("GIT_AUTHOR_NAME", "forge"), ("GIT_COMMITTER_NAME", "forge"), ("GIT_AUTHOR_EMAIL", "forge@localhost"), ("GIT_COMMITTER_EMAIL", "forge@localhost")])
        .current_dir(repo)
        .output()?;
    if !out.status.success() {
        let text = format!("{}{}", String::from_utf8_lossy(&out.stdout), String::from_utf8_lossy(&out.stderr));
        if text.contains("nothing to commit") || text.contains("no changes added") {
            return Ok(None);
        }
        bail!("forge could not commit {}: {}", rels.join(", "), text.trim());
    }
    Ok(git(repo, &["rev-parse", "HEAD"]))
}

/// Every write forge makes into the owner's checkout: a file that was tracked and clean before is committed as forge
/// after (OD3), so forge's own writes never leave the checkout dirty and block merges.
pub fn forge_write(repo: &Path, rel: &str, bytes: &[u8], message: &str) -> Result<Option<String>> {
    let lock = crate::jobs::checkout_lock(repo);
    let _held = lock.lock().unwrap_or_else(|e| e.into_inner());
    let was_clean = tracked_clean(repo, rel);
    let path = repo.join(rel);
    if let Some(dir) = path.parent() {
        fs::create_dir_all(dir)?;
    }
    let tmp = path.with_extension(format!("tmp-{}", std::process::id()));
    fs::write(&tmp, bytes)?;
    fs::rename(&tmp, &path)?;
    if was_clean { commit_forge(repo, &[rel], message) } else { Ok(None) }
}

pub fn json_bytes(value: &Value) -> Result<Vec<u8>> {
    Ok((serde_json::to_string_pretty(value)? + "\n").into_bytes())
}

pub fn read_runs(root: &Path) -> Vec<Value> {
    fs::read_to_string(root.join(".forge/runs/runs.jsonl"))
        .unwrap_or_default()
        .lines()
        .filter_map(|l| serde_json::from_str(l).ok())
        .collect()
}

fn parse_time(iso: &str) -> Option<i64> {
    let (date, time) = iso.split_once('T')?;
    let mut d = date.split('-').map(|x| x.parse::<i64>().ok());
    let (y, m, day) = (d.next()??, d.next()??, d.next()??);
    let mut t = time.trim_end_matches('Z').split(':');
    let (h, mi) = (t.next()?.parse::<i64>().ok()?, t.next()?.parse::<i64>().ok()?);
    let s = t.next()?.split('.').next()?.parse::<i64>().ok()?;
    let (y2, m2) = if m <= 2 { (y - 1, m + 9) } else { (y, m - 3) };
    let era = y2.div_euclid(400);
    let yoe = y2 - era * 400;
    let doy = (153 * m2 + 2) / 5 + day - 1;
    let days = era * 146_097 + yoe * 365 + yoe / 4 - yoe / 100 + doy - 719_468;
    Some(((days * 24 + h) * 60 + mi) * 60 + s)
}

pub fn now_secs() -> i64 {
    std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map(|d| d.as_secs() as i64).unwrap_or(0)
}

pub fn pass_rate(runs: &[Value], kind: &str, now: i64) -> Value {
    let recent: Vec<&Value> = runs
        .iter()
        .filter(|r| r["kind"] == kind && r["at"].as_str().and_then(parse_time).is_some_and(|t| now - t < 7 * 86_400))
        .collect();
    let passed = recent.iter().filter(|r| r["ok"] == true).count();
    let rate = if recent.is_empty() { Value::Null } else { json!(passed as f64 / recent.len() as f64) };
    json!({ "runs": recent.len(), "passed": passed, "rate": rate })
}

pub fn revert_rate(subjects: &[&str]) -> Value {
    let reverts = subjects.iter().filter(|s| s.starts_with("Revert \"")).count();
    let rate = if subjects.is_empty() { 0.0 } else { reverts as f64 / subjects.len() as f64 };
    json!({ "commits": subjects.len(), "reverts": reverts, "rate": rate })
}

pub fn baseline_counts(root: &Path) -> Option<(BTreeMap<String, u64>, u64, String)> {
    let b = read_json(&root.join(".forge/baseline.json")).ok()?;
    let counts: BTreeMap<String, u64> = serde_json::from_value(b["counts"].clone()).ok()?;
    Some((counts, b["initialTotal"].as_u64().unwrap_or(0), b["createdAt"].as_str().unwrap_or("").to_string()))
}

pub fn stats(root: &Path) -> Value {
    let branch = git(root, &["rev-parse", "--abbrev-ref", "HEAD"]);
    let runs: Vec<Value> = read_runs(root).into_iter().filter(|r| branch.as_deref().is_none_or(|b| r["branch"] == b)).collect();
    let log = git(root, &["log", "--no-merges", "--since=30.days", "--format=%s"]).unwrap_or_default();
    let subjects: Vec<&str> = log.lines().filter(|l| !l.is_empty()).collect();
    let debt = baseline_counts(root).map(|(counts, initial, since)| json!({ "now": counts.values().sum::<u64>(), "initial": initial, "since": since }));
    json!({
        "check": pass_rate(&runs, "check", now_secs()),
        "verify": pass_rate(&runs, "verify", now_secs()),
        "reverts30d": revert_rate(&subjects),
        "debt": debt,
        "lastRun": runs.last().map(summarize_run),
        "branch": branch,
        "dirty": git(root, &["status", "--porcelain"]).map(|s| s.lines().count()).unwrap_or(0),
        "initialized": root.join("forge.json").exists(),
        "outdated": setup_outdated(root),
    })
}

pub fn setup_outdated(root: &Path) -> bool {
    if !root.join("forge.json").exists() {
        return false;
    }
    let old_format = read_json(&root.join("forge.json")).map(|c| c["version"] != 2).unwrap_or(false);
    let skill = Path::new(env!("CARGO_MANIFEST_DIR")).join("../skill/SKILL.md");
    let skill_differs = match (fs::read(skill), fs::read(root.join(".claude/skills/forge/SKILL.md"))) {
        (Ok(a), Ok(b)) => a != b,
        (Ok(_), Err(_)) => true,
        _ => false,
    };
    old_format || skill_differs
}

pub fn summarize_run(run: &Value) -> Value {
    let mut r = run.clone();
    if let Some(obj) = r.as_object_mut() {
        if let Some(results) = obj.remove("results").and_then(|v| v.as_array().cloned()) {
            let failed: Vec<Value> = results.iter().filter(|x| x["ok"] != true).map(|x| json!(format!("{} ({})", x["id"].as_str().unwrap_or("?"), x["viewport"].as_str().unwrap_or("")))).collect();
            obj.insert("failedFeatures".into(), json!(failed));
        }
        obj.remove("newViolations");
        if let Some(tc) = obj.get_mut("typecheck").and_then(|v| v.as_object_mut()) {
            tc.remove("output");
        }
    }
    r
}

pub fn debt(root: &Path) -> Value {
    let Some((counts, initial, since)) = baseline_counts(root) else { return json!(null) };
    let mut by_rule: BTreeMap<String, u64> = BTreeMap::new();
    let mut by_file: BTreeMap<String, u64> = BTreeMap::new();
    for (key, n) in &counts {
        let (file, rule) = key.rsplit_once("::").unwrap_or((key, "unknown"));
        *by_rule.entry(rule.to_string()).or_default() += n;
        *by_file.entry(file.to_string()).or_default() += n;
    }
    let mut files: Vec<(String, u64)> = by_file.into_iter().collect();
    files.sort_by(|a, b| b.1.cmp(&a.1).then(a.0.cmp(&b.0)));
    let mut rules: Vec<(String, u64)> = by_rule.into_iter().collect();
    rules.sort_by(|a, b| b.1.cmp(&a.1));
    let trend: Vec<Value> = read_runs(root)
        .iter()
        .filter(|r| r["kind"] == "check" && r["lint"]["debt"].is_number())
        .map(|r| json!({ "at": r["at"], "debt": r["lint"]["debt"] }))
        .collect();
    json!({
        "now": counts.values().sum::<u64>(),
        "initial": initial,
        "since": since,
        "byRule": rules.iter().map(|(r, n)| json!({ "rule": r, "count": n })).collect::<Vec<_>>(),
        "topFiles": files.iter().take(25).map(|(f, n)| json!({ "file": f, "count": n })).collect::<Vec<_>>(),
        "trend": trend,
    })
}

pub fn validate_features(value: &Value) -> Result<()> {
    let features = value.get("features").and_then(|f| f.as_array()).ok_or_else(|| anyhow!("features.json needs a \"features\" array"))?;
    let mut ids = std::collections::HashSet::new();
    for f in features {
        let id = f["id"].as_str().filter(|s| !s.is_empty()).ok_or_else(|| anyhow!("every feature needs a non-empty id"))?;
        if !ids.insert(id) {
            bail!("duplicate feature id {id}");
        }
        if !(f["path"].is_null() || f["path"].as_str().is_some_and(|p| p.starts_with('/'))) {
            bail!("feature {id}: path must start with / or be null");
        }
        if let Some(steps) = f.get("steps") {
            let steps = steps.as_array().ok_or_else(|| anyhow!("feature {id}: steps must be a list"))?;
            for step in steps {
                let kind = step.as_object().and_then(|o| (o.len() == 1).then(|| o.keys().next().cloned()).flatten());
                let known = ["goto", "click", "fill", "press", "expectUrl", "expectText", "expectVisible", "wait"];
                if !kind.as_deref().is_some_and(|k| known.contains(&k)) {
                    bail!("feature {id}: each step is one of {}", known.join(", "));
                }
            }
        }
    }
    Ok(())
}

pub fn validate_config(value: &Value) -> Result<()> {
    if value["version"] != 2 {
        bail!("forge.json must be version 2 (run `forge init` once to upgrade it)");
    }
    let checks = value["checks"].as_array().ok_or_else(|| anyhow!("checks must be a list"))?;
    let mut names = std::collections::HashSet::new();
    for c in checks {
        let name = c["name"].as_str().filter(|n| !n.trim().is_empty()).ok_or_else(|| anyhow!("every check needs a name"))?;
        if !names.insert(name) {
            bail!("two checks are named {name}");
        }
        if !c["command"].as_str().is_some_and(|c| !c.trim().is_empty()) {
            bail!("check {name} needs a command");
        }
        let format = c["format"].as_str().unwrap_or("");
        if !["oxlint", "eslint", "sarif", "ruff", "lines", "exit"].contains(&format) {
            bail!("check {name}: format must be oxlint, eslint, sarif, ruff, lines or exit");
        }
        if format == "lines" && !c["pattern"].as_str().is_some_and(|p| p.contains("?<file>")) {
            bail!("check {name}: a lines check needs a pattern with a (?<file>…) group");
        }
    }
    for v in value["verifiers"].as_array().ok_or_else(|| anyhow!("verifiers must be a list"))? {
        let name = v["name"].as_str().filter(|n| !n.trim().is_empty()).ok_or_else(|| anyhow!("every verifier needs a name"))?;
        match v["kind"].as_str() {
            Some("browser") => {
                if !value["dev"]["url"].as_str().is_some_and(|u| u.starts_with("http")) || !value["dev"]["command"].is_string() {
                    bail!("the browser verifier {name} needs dev.command and dev.url (http…)");
                }
            }
            Some("command") => {
                if !v["command"].as_str().is_some_and(|c| !c.trim().is_empty()) {
                    bail!("verifier {name} needs a command");
                }
            }
            _ => bail!("verifier {name}: kind must be browser or command"),
        }
    }
    if let Some(v) = value["browser"].get("viewports") {
        let ok = v.as_array().is_some_and(|a| !a.is_empty() && a.iter().all(|x| x == "desktop" || x == "phone"));
        if !ok {
            bail!("browser.viewports must list desktop and/or phone");
        }
    }
    // The shape only: names and {port:…} placeholders are checked by every `forge verify` (checkServices).
    if let Some(s) = value["dev"].get("services").filter(|s| !s.is_null()) {
        let ok = s.as_array().is_some_and(|a| a.iter().all(|e| e["name"].is_string() && e["command"].is_string()));
        if !ok {
            bail!("dev.services must be a list of {{ name, command }}");
        }
    }
    Ok(())
}

pub fn method(root: &Path) -> Result<Value> {
    let cfg = read_json(&root.join("forge.json"))?;
    let defaults = json!({ "gate": true, "ratchet": true, "requireVerification": true, "requireEvidence": true, "protectConfig": true, "sparks": true, "protect": [] });
    let mut m = defaults.clone();
    if let Some(obj) = cfg["method"].as_object() {
        for (k, v) in obj {
            m[k] = v.clone();
        }
    }
    Ok(m)
}

pub fn set_method(root: &Path, value: &Value) -> Result<Value> {
    let path = root.join("forge.json");
    let mut cfg = read_json(&path)?;
    if cfg["version"] != 2 {
        bail!("upgrade forge.json first (Settings → Update forge setup)");
    }
    for key in ["gate", "ratchet", "requireVerification", "requireEvidence", "protectConfig", "sparks"] {
        if !value[key].is_boolean() {
            bail!("method.{key} must be true or false");
        }
    }
    if !value["protect"].as_array().is_some_and(|a| a.iter().all(|g| g.as_str().is_some_and(|g| !g.trim().is_empty() && !g.starts_with('/') && !g.contains("..")))) {
        bail!("method.protect must be a list of paths or globs inside the repository");
    }
    cfg["method"] = value.clone();
    forge_write(root, "forge.json", &json_bytes(&cfg)?, "forge: method saved")?;
    method(root)
}

pub fn rules(root: &Path) -> Result<Value> {
    if !root.join(".oxlintrc.json").exists() {
        return Ok(json!({ "rules": [], "gate": gate_enabled(root) }));
    }
    let cfg = read_json(&root.join(".oxlintrc.json"))?;
    let rules = cfg["rules"].as_object().cloned().unwrap_or_default();
    let list: Vec<Value> = rules
        .iter()
        .map(|(name, level)| {
            let level = level.as_str().or_else(|| level.get(0).and_then(|l| l.as_str())).unwrap_or("error");
            json!({ "name": name, "on": level != "off", "level": level })
        })
        .collect();
    Ok(json!({ "rules": list, "gate": gate_enabled(root) }))
}

pub fn set_rule(root: &Path, name: &str, on: bool) -> Result<()> {
    let path = root.join(".oxlintrc.json");
    let mut cfg = read_json(&path)?;
    let rules = cfg["rules"].as_object_mut().ok_or_else(|| anyhow!(".oxlintrc.json has no rules"))?;
    if !rules.contains_key(name) {
        bail!("unknown rule {name}");
    }
    rules.insert(name.to_string(), json!(if on { "error" } else { "off" }));
    forge_write(root, ".oxlintrc.json", &json_bytes(&cfg)?, "forge: rule switched").map(|_| ())
}

fn gate_enabled(root: &Path) -> bool {
    read_json(&root.join(".claude/settings.json")).map(|s| s["hooks"]["Stop"].to_string().contains("forge gate")).unwrap_or(false)
}

pub fn set_gate(root: &Path, on: bool) -> Result<()> {
    let path = root.join(".claude/settings.json");
    let mut settings = read_json(&path).unwrap_or_else(|_| json!({}));
    let obj = settings.as_object_mut().ok_or_else(|| anyhow!("settings.json is not an object"))?;
    let hooks = obj.entry("hooks").or_insert_with(|| json!({}));
    let stop = hooks.as_object_mut().ok_or_else(|| anyhow!("hooks is not an object"))?.entry("Stop").or_insert_with(|| json!([]));
    let list = stop.as_array_mut().ok_or_else(|| anyhow!("hooks.Stop is not a list"))?;
    list.retain(|h| !h.to_string().contains("forge gate"));
    if on {
        list.push(json!({ "hooks": [{ "type": "command", "command": "forge gate", "timeout": 300 }] }));
    }
    forge_write(root, ".claude/settings.json", &json_bytes(&settings)?, "forge: gate switched").map(|_| ())
}

pub const EVIDENCE_TYPES: &[(&str, &str)] = &[
    ("png", "image/png"),
    ("jpg", "image/jpeg"),
    ("jpeg", "image/jpeg"),
    ("gif", "image/gif"),
    ("webp", "image/webp"),
    ("webm", "video/webm"),
    ("mp4", "video/mp4"),
    ("txt", "text/plain; charset=utf-8"),
    ("log", "text/plain; charset=utf-8"),
    ("md", "text/plain; charset=utf-8"),
    ("csv", "text/plain; charset=utf-8"),
    ("cast", "text/plain; charset=utf-8"),
    ("json", "text/plain; charset=utf-8"),
];

pub fn evidence_type(file: &str) -> Option<&'static str> {
    let ext = file.rsplit_once('.')?.1.to_ascii_lowercase();
    EVIDENCE_TYPES.iter().find(|(e, _)| *e == ext).map(|(_, t)| *t)
}

// Resolve and open in one operation so a concurrent checkout cannot swap in a symlink.
#[cfg(target_os = "linux")]
pub fn open_repo_file(root: &Path, rel: &Path) -> Option<fs::File> {
    use rustix::fs::{openat2, Mode, OFlags, ResolveFlags};
    let dir = fs::File::open(root).ok()?;
    let fd = openat2(&dir, rel, OFlags::RDONLY | OFlags::CLOEXEC | OFlags::NONBLOCK, Mode::empty(), ResolveFlags::BENEATH | ResolveFlags::NO_SYMLINKS).ok()?;
    let file = fs::File::from(fd);
    file.metadata().ok()?.is_file().then_some(file)
}

#[cfg(not(target_os = "linux"))]
pub fn open_repo_file(root: &Path, rel: &Path) -> Option<fs::File> {
    use cap_fs_ext::{DirExt, FollowSymlinks, OpenOptionsFollowExt};
    use cap_std::fs::{Dir, OpenOptions};
    let mut dir = Dir::open_ambient_dir(root, cap_std::ambient_authority()).ok()?;
    let mut parts = rel.components().peekable();
    while let Some(part) = parts.next() {
        let std::path::Component::Normal(name) = part else { return None };
        if name.to_str()?.contains(':') { return None; }
        if parts.peek().is_some() {
            dir = dir.open_dir_nofollow(name).ok()?;
        } else {
            let mut opts = OpenOptions::new();
            opts.read(true).follow(FollowSymlinks::No);
            #[cfg(target_os = "macos")]
            cap_fs_ext::OpenOptionsExt::custom_flags(&mut opts, libc::O_NONBLOCK);
            let file = dir.open_with(name, &opts).ok()?.into_std();
            return file.metadata().ok()?.is_file().then_some(file);
        }
    }
    None
}

pub fn open_evidence(root: &Path, run: &str, feature: &str, file: &str) -> Option<fs::File> {
    let ok = |s: &str| !s.is_empty() && s.len() < 200 && s.chars().all(|c| c.is_ascii_alphanumeric() || "-_.".contains(c)) && !s.starts_with('.');
    if !ok(run) || !ok(feature) || !ok(file) || evidence_type(file).is_none() {
        return None;
    }
    open_repo_file(root, &Path::new(".forge/evidence").join(run).join(feature).join(file))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_iso_times() {
        assert_eq!(parse_time("1970-01-01T00:00:00.000Z"), Some(0));
        assert_eq!(parse_time("2026-11-26T01:20:21.378Z"), Some(1_795_656_021));
    }

    #[test]
    fn pass_rate_counts_last_week_only() {
        let now = parse_time("2026-11-26T00:00:00Z").unwrap();
        let runs = vec![
            json!({ "kind": "check", "ok": true, "at": "2026-11-25T00:00:00Z" }),
            json!({ "kind": "check", "ok": false, "at": "2026-11-24T00:00:00Z" }),
            json!({ "kind": "check", "ok": true, "at": "2026-10-01T00:00:00Z" }),
            json!({ "kind": "verify", "ok": true, "at": "2026-11-25T00:00:00Z" }),
        ];
        assert_eq!(pass_rate(&runs, "check", now), json!({ "runs": 2, "passed": 1, "rate": 0.5 }));
    }

    #[test]
    fn revert_rate_counts_revert_commits() {
        assert_eq!(revert_rate(&["Revert \"x\"", "add y", "fix z", "add w"])["reverts"], 1);
    }

    #[test]
    fn feature_validation_rejects_bad_input() {
        assert!(validate_features(&json!({ "features": [{ "id": "a", "path": "/a", "steps": [{ "click": "x" }] }] })).is_ok());
        assert!(validate_features(&json!({ "features": [{ "id": "a", "path": "/a" }, { "id": "a", "path": "/b" }] })).is_err());
        assert!(validate_features(&json!({ "features": [{ "id": "a", "path": "a" }] })).is_err());
        assert!(validate_features(&json!({ "features": [{ "id": "a", "path": null, "steps": [{ "dance": 1 }] }] })).is_err());
    }

    #[test]
    fn dev_services_must_be_a_list_of_name_and_command() {
        let with = |services: Value| json!({ "version": 2, "checks": [], "verifiers": [], "dev": { "command": "x", "url": "http://127.0.0.1:3000", "services": services } });
        assert!(validate_config(&with(json!([{ "name": "api", "command": "node api.mjs {port:api}" }]))).is_ok());
        assert!(validate_config(&json!({ "version": 2, "checks": [], "verifiers": [], "dev": { "command": "x", "url": "http://127.0.0.1:3000" } })).is_ok());
        for bad in [json!({ "name": "api" }), json!([{ "name": "api" }]), json!([{ "command": "x" }]), json!(["api"])] {
            assert!(validate_config(&with(bad.clone())).unwrap_err().to_string().contains("dev.services"), "{bad}");
        }
    }

    #[test]
    fn evidence_paths_cannot_escape() {
        let dir = tempfile::tempdir().unwrap();
        let shot = dir.path().join(".forge/evidence/r1/f--desktop");
        fs::create_dir_all(&shot).unwrap();
        fs::write(shot.join("screenshot.png"), b"x").unwrap();
        assert!(open_evidence(dir.path(), "r1", "f--desktop", "screenshot.png").is_some());
        std::os::unix::fs::symlink(shot.join("screenshot.png"), shot.join("link.png")).unwrap();
        assert!(open_evidence(dir.path(), "r1", "f--desktop", "link.png").is_none());
        assert!(open_evidence(dir.path(), "..", "f--desktop", "screenshot.png").is_none());
        assert!(open_evidence(dir.path(), "r1", "f--desktop", "../../x").is_none());
        assert!(open_evidence(dir.path(), "r1", "f--desktop", "secret.sh").is_none());
        assert!(open_evidence(dir.path(), "r1", "f--desktop", "page.html").is_none(), "html is never served from the app's origin");
        assert_eq!(evidence_type("response.JSON"), Some("text/plain; charset=utf-8"), "json evidence is shown as text, never executed");
    }

    fn git_ok(dir: &Path, args: &[&str]) {
        let out = Command::new("git").args(["-c", "user.name=owner", "-c", "user.email=owner@x"]).args(args).current_dir(dir).output().unwrap();
        assert!(out.status.success(), "git {args:?}: {}", String::from_utf8_lossy(&out.stderr));
    }

    fn owner_repo() -> tempfile::TempDir {
        let dir = tempfile::tempdir().unwrap();
        let root = dir.path();
        git_ok(root, &["init", "-q", "-b", "main"]);
        for f in ["forge.json", "app.ts", "other.ts"] {
            fs::write(root.join(f), "{}\n").unwrap();
        }
        git_ok(root, &["add", "-A"]);
        git_ok(root, &["commit", "-qm", "base"]);
        dir
    }

    #[test]
    fn forge_commits_its_own_write_of_a_clean_file_and_nothing_else() {
        let dir = owner_repo();
        let root = dir.path();
        fs::write(root.join("other.ts"), "staged by the owner\n").unwrap();
        git_ok(root, &["add", "other.ts"]);
        let sha = forge_write(root, "forge.json", b"{\"a\":1}\n", "forge: settings saved (forge.json)").unwrap();
        assert!(sha.is_some());
        assert_eq!(git(root, &["log", "-1", "--format=%an <%ae>|%s"]).unwrap(), "forge <forge@localhost>|forge: settings saved (forge.json)");
        assert_eq!(git(root, &["show", "--name-only", "--format=", "HEAD"]).unwrap(), "forge.json", "only forge's file");
        assert_eq!(git(root, &["status", "--porcelain"]).unwrap(), "M  other.ts", "the owner's staged change stays staged and uncommitted");

        fs::write(root.join("app.ts"), "the owner's edit\n").unwrap();
        assert_eq!(forge_write(root, "app.ts", b"forge's\n", "m").unwrap(), None, "a file the owner had changed is written, not committed");
        assert_eq!(fs::read_to_string(root.join("app.ts")).unwrap(), "forge's\n");
        assert_eq!(forge_write(root, "new.json", b"{}\n", "m").unwrap(), None, "an untracked file is not committed");

        fs::write(root.join(".git/MERGE_HEAD"), git(root, &["rev-parse", "HEAD"]).unwrap()).unwrap();
        assert_eq!(forge_write(root, "forge.json", b"{\"a\":2}\n", "m").unwrap(), None, "never during the owner's merge");
        fs::remove_file(root.join(".git/MERGE_HEAD")).unwrap();
    }

    #[test]
    fn a_forge_write_waits_for_the_checkout_lock() {
        let dir = owner_repo();
        let root = dir.path().to_path_buf();
        let lock = crate::jobs::checkout_lock(&root);
        let held = lock.lock().unwrap();
        let r = root.clone();
        let writer = std::thread::spawn(move || forge_write(&r, "forge.json", b"{\"b\":1}\n", "m").unwrap());
        std::thread::sleep(std::time::Duration::from_millis(300));
        assert_eq!(fs::read_to_string(root.join("forge.json")).unwrap(), "{}\n", "nothing written while the lock is held");
        drop(held);
        assert!(writer.join().unwrap().is_some());
        assert_eq!(fs::read_to_string(root.join("forge.json")).unwrap(), "{\"b\":1}\n");
    }

    #[test]
    fn gate_toggle_round_trips_and_keeps_other_settings() {
        let dir = tempfile::tempdir().unwrap();
        write_json(&dir.path().join(".claude/settings.json"), &json!({ "enabledPlugins": { "x": true } })).unwrap();
        set_gate(dir.path(), true).unwrap();
        assert!(gate_enabled(dir.path()));
        set_gate(dir.path(), true).unwrap();
        let s = read_json(&dir.path().join(".claude/settings.json")).unwrap();
        assert_eq!(s["hooks"]["Stop"].as_array().unwrap().len(), 1);
        set_gate(dir.path(), false).unwrap();
        assert!(!gate_enabled(dir.path()));
        assert_eq!(read_json(&dir.path().join(".claude/settings.json")).unwrap()["enabledPlugins"]["x"], true);
    }
}

pub fn create_private(path: &Path) -> std::io::Result<fs::File> {
    let mut options = fs::OpenOptions::new();
    #[cfg(unix)]
    std::os::unix::fs::OpenOptionsExt::mode(&mut options, 0o600);
    let file = options.write(true).create_new(true).open(path)?;
    #[cfg(windows)]
    {
        // Set an owner-only DACL before writing any contents, even under a shared parent.
        let status = Command::new("icacls.exe").arg(path).args(["/inheritance:r", "/grant:r", "*S-1-3-4:F"]).output()?;
        if !status.status.success() {
            let _ = fs::remove_file(path);
            return Err(std::io::Error::new(std::io::ErrorKind::PermissionDenied, "cannot protect private file"));
        }
    }
    Ok(file)
}

pub fn write_private(path: &Path, value: &Value) -> Result<()> {
    use std::io::Write;
    fs::create_dir_all(path.parent().unwrap())?;
    let tmp = path.with_extension(crate::auth::random_hex(12));
    let mut f = create_private(&tmp)?;
    let result = f.write_all(&serde_json::to_vec(value)?).and_then(|_| f.sync_all()).and_then(|_| fs::rename(&tmp, path));
    if result.is_err() {
        let _ = fs::remove_file(tmp);
    }
    Ok(result?)
}

pub fn secret(key: &str) -> Option<Value> {
    read_json(&forge_home().join("app/secrets.json")).ok()?.get(key).cloned()
}

pub fn set_secret(key: &str, value: Option<Value>) -> Result<()> {
    static LOCK: std::sync::Mutex<()> = std::sync::Mutex::new(());
    let _lock = LOCK.lock().unwrap_or_else(|e| e.into_inner());
    let file = forge_home().join("app/secrets.json");
    let mut secrets =
        if file.try_exists()? { read_json(&file).ok().filter(Value::is_object).ok_or_else(|| anyhow!("secrets.json cannot be read: fix or move it"))? } else { json!({}) };
    if let Some(v) = value {
        secrets[key] = v;
    } else {
        secrets.as_object_mut().unwrap().remove(key);
    }
    write_private(&file, &secrets)
}
