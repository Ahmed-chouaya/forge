//! The company (Phase C1): departments the owner keeps, the chief of staff's creations log and its limits, the
//! never-ship list and the projects folder.

use crate::store::{forge_home, now_secs, read_json, write_json};
use anyhow::{bail, Result};
use serde::{Deserialize, Serialize};
use std::path::{Path, PathBuf};
use std::sync::Mutex;

pub const BUILTIN: [&str; 4] = ["product", "maintenance", "support", "office"];
/// Shown as departments in the UI, never records: the teams, the checkers and gate, the merge.
pub const FIXED: [&str; 3] = ["engineering", "quality", "release"];
const DAY: i64 = 86_400;

#[derive(Clone, Debug, Serialize, Deserialize, PartialEq)]
#[serde(untagged)]
pub enum Repos {
    /// Only "all".
    All(String),
    Some(Vec<String>),
}

#[derive(Clone, Debug, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Department {
    pub id: String,
    pub name: String,
    #[serde(default)]
    pub purpose: String,
    pub enabled: bool,
    pub repos: Repos,
    #[serde(default)]
    pub model: String,
    pub permission: String,
}

#[derive(Clone, Debug, Serialize, Deserialize, PartialEq)]
pub struct Created {
    pub id: String,
    pub at: i64,
    pub kind: String,
    pub repo: String,
    pub name: String,
}

#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct Company {
    pub departments: Vec<Department>,
    #[serde(default)]
    pub created: Vec<Created>,
}

fn dept(id: &str, name: &str, purpose: &str, permission: &str) -> Department {
    Department { id: id.into(), name: name.into(), purpose: purpose.into(), enabled: true, repos: Repos::All("all".into()), model: String::new(), permission: permission.into() }
}

impl Default for Company {
    fn default() -> Self {
        Company {
            departments: vec![
                dept("product", "Product and research", "Research ideas and questions; results land in each project's idea list", "research"),
                dept("maintenance", "Maintenance", "Keep projects healthy: upgrades, debt, docs; asks leads to plan the work", "plan"),
                dept("support", "Support and intake", "Turn outside reports such as GitHub issues into planned tasks", "plan"),
                dept("office", "Office of the chief", "The daily briefing", "research"),
            ],
            created: vec![],
        }
    }
}

static LOCK: Mutex<()> = Mutex::new(());

fn file() -> PathBuf {
    forge_home().join("app/company.json")
}

/// The defaults when the file is missing; an error when it does not parse (it is never overwritten then).
pub fn load() -> Result<Company> {
    let f = file();
    if !f.exists() {
        return Ok(Company::default());
    }
    match read_json(&f).ok().map(serde_json::from_value::<Company>) {
        Some(Ok(c)) => Ok(c),
        _ => bail!("company.json cannot be read: fix or move it ({})", f.display()),
    }
}

pub fn with_company<T>(f: impl FnOnce(&mut Company) -> Result<T>) -> Result<T> {
    let _g = LOCK.lock().unwrap_or_else(|e| e.into_inner());
    let mut c = load()?;
    let out = f(&mut c)?;
    write_json(&file(), &serde_json::to_value(&c)?)?;
    Ok(out)
}

pub fn allowed_actions(permission: &str) -> &'static [&'static str] {
    match permission {
        "research" => &["research"],
        "plan" => &["research", "lead", "github"],
        _ => &[],
    }
}

pub fn validate(departments: &[Department], registered: &[String]) -> Result<()> {
    let mut seen = std::collections::HashSet::new();
    for d in departments {
        if d.id.is_empty() || d.id.len() > 30 || !d.id.chars().all(|c| c.is_ascii_lowercase() || c.is_ascii_digit() || c == '-') {
            bail!("department id {:?}: use a-z, 0-9 and -, at most 30 characters", d.id);
        }
        if FIXED.contains(&d.id.as_str()) {
            bail!("{} is a fixed part of forge, not a department you can add", d.id);
        }
        if !seen.insert(d.id.clone()) {
            bail!("the department id {} is used twice", d.id);
        }
        let n = d.name.trim().chars().count();
        if !(1..=40).contains(&n) {
            bail!("the department {} needs a name of 1 to 40 characters", d.id);
        }
        if allowed_actions(&d.permission).is_empty() {
            bail!("the department {}: permission must be research or plan", d.id);
        }
        if !d.model.is_empty() && !crate::runtime::valid(&crate::runtime::resolve(&d.model)) {
            bail!("the department {}: unknown model {}", d.id, d.model);
        }
        match &d.repos {
            Repos::All(s) if s == "all" => {}
            Repos::All(s) => bail!("the department {}: projects must be \"all\" or a list, not {s:?}", d.id),
            Repos::Some(list) => {
                if let Some(r) = list.iter().find(|r| !registered.contains(r)) {
                    bail!("the department {}: {r} is not a registered project", d.id);
                }
            }
        }
    }
    if let Some(b) = BUILTIN.iter().find(|b| !seen.contains(**b)) {
        bail!("the built-in department {b} cannot be removed (switch it off instead)");
    }
    Ok(())
}

/// The department, when it may run `action` on `repo` now; otherwise why not.
pub fn allows(dept_id: &str, action: &str, repo: &str) -> Result<Department, String> {
    let c = load().map_err(|e| format!("{e:#}"))?;
    let d = c.departments.into_iter().find(|d| d.id == dept_id).ok_or_else(|| format!("there is no department {dept_id}"))?;
    if !d.enabled {
        return Err(format!("the department {} is off", d.name));
    }
    if let Repos::Some(list) = &d.repos {
        if !list.iter().any(|r| r == repo) {
            return Err(format!("the department {} does not cover {}", d.name, crate::orchestrator::repo_name(repo)));
        }
    }
    if !allowed_actions(&d.permission).contains(&action) {
        return Err(format!("the department {} may not {action} (its permission is {})", d.name, d.permission));
    }
    Ok(d)
}

fn limit_key(kind: &str) -> Option<(&'static str, &'static str, &'static [&'static str])> {
    match kind {
        "project" | "repo" => Some(("chiefProjectsPerDay", "projects", &["project", "repo"])),
        "team" => Some(("chiefTeamsPerDay", "teams", &["team"])),
        _ => None,
    }
}

fn push(c: &mut Company, kind: &str, repo: &str, name: &str) -> String {
    let id = crate::auth::random_hex(6);
    c.created.push(Created { id: id.clone(), at: now_secs(), kind: kind.into(), repo: repo.into(), name: name.into() });
    id
}

/// Counts each kind in the last 24 hours against its limit and records one entry per kind if all fit, under the lock,
/// so parallel calls cannot pass the limit together. Returns the entries' ids (for `release`).
pub fn reserve(kinds: &[&str], repo: &str, name: &str) -> Result<Vec<String>, String> {
    let settings = crate::jobs::app_settings();
    with_company(|c| {
        let now = now_secs();
        c.created.retain(|e| now - e.at < 7 * DAY);
        for kind in kinds {
            if let Some((key, word, counted)) = limit_key(kind) {
                let max = settings[key].as_u64().unwrap_or(0) as usize;
                let used = c.created.iter().filter(|e| now - e.at < DAY && counted.contains(&e.kind.as_str())).count();
                if used + 1 > max {
                    bail!("the limit of {max} new {word} in 24 hours is reached");
                }
            }
        }
        Ok(kinds.iter().map(|k| push(c, k, repo, name)).collect())
    })
    .map_err(|e| format!("{e:#}"))
}

pub fn release(ids: &[String]) {
    let _ = with_company(|c| {
        c.created.retain(|e| !ids.contains(&e.id));
        Ok(())
    });
}

/// A creation with no limit (a routine).
pub fn record(kind: &str, repo: &str, name: &str) {
    let _ = with_company(|c| {
        let now = now_secs();
        c.created.retain(|e| now - e.at < 7 * DAY);
        push(c, kind, repo, name);
        Ok(())
    });
}

pub fn created_since(at: i64) -> Vec<Created> {
    load().map(|c| c.created.into_iter().filter(|e| e.at >= at).collect()).unwrap_or_default()
}

/// `host/owner/repo` for an ssh, scp-like or https remote; lowercased, without `.git`.
pub fn normalize_remote(url: &str) -> Option<String> {
    let u = url.trim().to_lowercase();
    let u = u.trim_end_matches('/');
    let u = u.strip_suffix(".git").unwrap_or(u);
    let (auth, path) = match u.split_once("://") {
        Some((_, rest)) => rest.split_once('/')?,
        None => u.split_once(':')?,
    };
    let host = auth.rsplit('@').next()?.split(':').next()?;
    let path = path.trim_matches('/');
    if host.is_empty() || host.contains('/') || path.is_empty() {
        return None;
    }
    Some(format!("{host}/{path}"))
}

/// `owner/repo` for a GitHub remote (what `gh -R` takes); None for other hosts.
pub fn github_slug(url: &str) -> Option<String> {
    let n = normalize_remote(url)?;
    let rest = n.strip_prefix("github.com/")?;
    let mut parts = rest.split('/');
    let (o, r) = (parts.next()?, parts.next()?);
    (!o.is_empty() && !r.is_empty()).then(|| format!("{o}/{r}"))
}

pub fn expand(p: &str) -> PathBuf {
    let p = p.trim();
    match p.strip_prefix("~") {
        Some(rest) if rest.is_empty() || rest.starts_with('/') => PathBuf::from(format!("{}{rest}", std::env::var("HOME").unwrap_or_default())),
        _ => PathBuf::from(p),
    }
}

/// The path with symbolic links resolved; for a path not created yet, its parent resolved plus its name.
fn canonical(p: &Path) -> PathBuf {
    if let Ok(c) = p.canonicalize() {
        return c;
    }
    match (p.parent().and_then(|d| d.canonicalize().ok()), p.file_name()) {
        (Some(d), Some(n)) => d.join(n),
        _ => p.to_path_buf(),
    }
}

fn is_path_entry(e: &str) -> bool {
    e.starts_with('/') || e.starts_with('~')
}

fn never_ship_list() -> Vec<String> {
    crate::jobs::app_settings()["neverShip"].as_array().map(|a| a.iter().filter_map(|v| v.as_str().map(String::from)).collect()).unwrap_or_default()
}

/// The never-ship entry this path is, is inside, or contains (a repository holding it would reach it), compared by
/// whole path components.
pub fn never_ship_path(path: &Path) -> Option<String> {
    let p = canonical(path);
    never_ship_list().into_iter().filter(|e| is_path_entry(e)).find(|e| {
        let e = canonical(&expand(e));
        p.starts_with(&e) || e.starts_with(&p)
    })
}

/// The never-ship entry that blocks this repository: by its path, the main repository of a linked worktree (the
/// parent of its common git folder), or the URL or push URL of any of its remotes.
pub fn never_ship(repo: &Path) -> Option<String> {
    if let Some(e) = never_ship_path(repo) {
        return Some(e);
    }
    let common = crate::store::git(repo, &["rev-parse", "--path-format=absolute", "--git-common-dir"]);
    if let Some(e) = common.as_deref().and_then(|c| Path::new(c).parent()).and_then(never_ship_path) {
        return Some(e);
    }
    // "origin<TAB>url (fetch)" and "origin<TAB>pushurl (push)" for every remote.
    let remotes = crate::store::git(repo, &["remote", "-v"]).unwrap_or_default();
    let urls: Vec<String> = remotes.lines().filter_map(|l| l.split_whitespace().nth(1)).filter_map(normalize_remote).collect();
    never_ship_list().into_iter().filter(|e| !is_path_entry(e)).find(|e| normalize_remote(e).is_some_and(|n| urls.contains(&n)))
}

/// The never-ship URL entry naming this remote URL (compared as `host/owner/repo`).
pub fn never_ship_url(url: &str) -> Option<String> {
    let n = normalize_remote(url)?;
    never_ship_list().into_iter().filter(|e| !is_path_entry(e)).find(|e| normalize_remote(e).is_some_and(|x| x == n))
}

pub const EMPTY_NEVER_SHIP: &str = "your never-ship list is empty: add the repositories the chief must never touch in App settings (Chief of staff) before it creates anything";

/// Forge cannot know which repositories are off limits while the owner listed none.
pub fn never_ship_empty() -> bool {
    never_ship_list().iter().all(|e| e.trim().is_empty())
}

pub fn projects_folder() -> PathBuf {
    expand(crate::jobs::app_settings()["projectsFolder"].as_str().unwrap_or("~/Projects"))
}

/// Is `path` inside the projects folder (resolved, by whole components)?
pub fn in_projects_folder(path: &Path) -> bool {
    canonical(path).starts_with(canonical(&projects_folder()))
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    fn home() -> tempfile::TempDir {
        let home = tempfile::tempdir().unwrap();
        unsafe { std::env::set_var("FORGE_HOME", home.path()) };
        home
    }

    fn settings(v: serde_json::Value) {
        let mut s = crate::jobs::app_settings();
        for (k, x) in v.as_object().unwrap() {
            s[k] = x.clone();
        }
        write_json(&forge_home().join("app/settings.json"), &s).unwrap();
    }

    #[test]
    fn remotes_normalize_and_only_github_has_a_slug() {
        let want = Some("github.com/o/r".to_string());
        for u in ["git@github.com:O/R.git", "https://github.com/o/r", "https://github.com/o/r.git/", "ssh://git@github.com/o/r", "ssh://git@github.com:22/O/r.git"] {
            assert_eq!(normalize_remote(u), want, "{u}");
            assert_eq!(github_slug(u).as_deref(), Some("o/r"), "{u}");
        }
        assert_eq!(normalize_remote("git@gitlab.com:team/app.git").as_deref(), Some("gitlab.com/team/app"));
        assert_eq!(github_slug("git@gitlab.com:team/app.git"), None, "other hosts have no gh slug");
        assert_eq!(normalize_remote("/home/x/repo"), None, "a local path is not a remote");
    }

    #[test]
    fn the_never_ship_list_matches_whole_folders_and_origins() {
        let _env = crate::store::ENV_LOCK.lock().unwrap_or_else(|e| e.into_inner());
        let h = home();
        let p = h.path().join("Projects");
        let sponsy = p.join("sponsypal");
        let copy = p.join("sponsypal-forge");
        let other = p.join("other");
        for d in [&sponsy, &copy, &other] {
            std::fs::create_dir_all(d).unwrap();
        }
        settings(json!({ "neverShip": [sponsy.to_string_lossy(), "git@github.com:Acme/Secret.git"] }));
        assert!(never_ship(&sponsy).is_some());
        assert!(never_ship(&sponsy.join("app")).is_some(), "a folder inside");
        assert!(never_ship_path(&p.join("sponsypal/not-yet")).is_some(), "a path not created yet");
        assert!(never_ship(&copy).is_none(), "sponsypal-forge is not sponsypal");
        assert!(never_ship(&p).is_some(), "a folder that holds a never-ship repository");
        // A linked worktree of a repository listed by path only, and a remote that is not origin.
        let real = p.join("real");
        let wt = h.path().join("elsewhere-wt");
        std::fs::create_dir_all(&real).unwrap();
        let g = |dir: &Path, a: &[&str]| assert!(std::process::Command::new("git").args(["-c", "user.name=t", "-c", "user.email=t@t"]).args(a).current_dir(dir).output().unwrap().status.success(), "{a:?}");
        g(&real, &["init", "-q", "-b", "main"]);
        g(&real, &["commit", "-q", "--allow-empty", "-m", "x"]);
        g(&real, &["worktree", "add", "-q", wt.to_str().unwrap(), "-b", "side"]);
        let mirror = h.path().join("mirror");
        std::fs::create_dir_all(&mirror).unwrap();
        g(&mirror, &["init", "-q"]);
        g(&mirror, &["remote", "add", "upstream", "https://example.com/x/y"]);
        g(&mirror, &["remote", "set-url", "--push", "upstream", "git@github.com:acme/secret.git"]);
        settings(json!({ "neverShip": [real.to_string_lossy(), "git@github.com:Acme/Secret.git"] }));
        assert!(never_ship(&wt).is_some(), "a linked worktree of a listed repository");
        assert!(never_ship(&mirror).is_some(), "a push URL of another remote");
        settings(json!({ "neverShip": [] }));
        assert!(never_ship_empty());
        settings(json!({ "neverShip": [sponsy.to_string_lossy(), "git@github.com:Acme/Secret.git"] }));
        let git = |a: &[&str]| assert!(std::process::Command::new("git").args(a).current_dir(&copy).output().unwrap().status.success());
        git(&["init", "-q"]);
        git(&["remote", "add", "origin", "https://github.com/acme/secret"]);
        assert!(never_ship(&copy).is_some_and(|e| e.contains("Secret")), "blocked by its origin");
        assert!(never_ship(&other).is_none());
    }

    #[test]
    fn departments_allow_only_what_their_permission_allows() {
        let _env = crate::store::ENV_LOCK.lock().unwrap_or_else(|e| e.into_inner());
        let _h = home();
        for (perm, action, ok) in [("research", "research", true), ("research", "lead", false), ("research", "github", false), ("plan", "research", true), ("plan", "lead", true), ("plan", "github", true), ("plan", "agent", false)] {
            let id = if perm == "research" { "product" } else { "maintenance" };
            assert_eq!(allows(id, action, "/r").is_ok(), ok, "{perm} {action}");
        }
        with_company(|c| {
            c.departments[1].enabled = false;
            c.departments[2].repos = Repos::Some(vec!["/a".into()]);
            Ok(())
        })
        .unwrap();
        assert_eq!(allows("maintenance", "lead", "/r").unwrap_err(), "the department Maintenance is off");
        assert!(allows("support", "github", "/r").unwrap_err().contains("does not cover"));
        assert!(allows("support", "github", "/a").is_ok());
        assert!(allows("nope", "lead", "/a").unwrap_err().contains("no department"));
        std::fs::write(file(), "{ broken").unwrap();
        assert!(allows("support", "github", "/a").unwrap_err().contains("cannot be read"), "a damaged file never turns departments back on");
        assert!(with_company(|_| Ok(())).is_err());
        assert_eq!(std::fs::read_to_string(file()).unwrap(), "{ broken", "never overwritten");
    }

    #[test]
    fn validation_refuses_what_the_owner_did_not_mean() {
        let base = Company::default().departments;
        assert!(validate(&base, &[]).is_ok());
        let with = |f: &dyn Fn(&mut Vec<Department>)| {
            let mut d = base.clone();
            f(&mut d);
            validate(&d, &["/r".into()])
        };
        assert!(with(&|d| d[0].permission = "write".into()).is_err());
        assert!(with(&|d| d.push(d[0].clone())).unwrap_err().to_string().contains("twice"));
        assert!(with(&|d| { d.remove(3); }).unwrap_err().to_string().contains("cannot be removed"));
        assert!(with(&|d| d.push(Department { id: "quality".into(), ..d[0].clone() })).is_err());
        assert!(with(&|d| d.push(Department { id: "docs".into(), repos: Repos::Some(vec!["/elsewhere".into()]), ..d[0].clone() })).unwrap_err().to_string().contains("not a registered"));
        assert!(with(&|d| d.push(Department { id: "docs".into(), repos: Repos::Some(vec!["/r".into()]), ..d[0].clone() })).is_ok());
        assert!(with(&|d| d[0].name = "x".repeat(41)).is_err());
        assert!(serde_json::from_value::<Department>(json!({ "id": "a", "name": "A", "enabled": true, "repos": "all", "permission": "plan", "ship": "github" })).is_err(), "unknown fields are refused");
    }

    #[test]
    fn limits_count_the_last_24_hours_and_release_by_id() {
        let _env = crate::store::ENV_LOCK.lock().unwrap_or_else(|e| e.into_inner());
        let _h = home();
        settings(json!({ "chiefProjectsPerDay": 2, "chiefTeamsPerDay": 4 }));
        with_company(|c| {
            let now = now_secs();
            c.created.push(Created { id: "old".into(), at: now - 25 * 3600, kind: "project".into(), repo: "/a".into(), name: "a".into() });
            c.created.push(Created { id: "new".into(), at: now - 3600, kind: "repo".into(), repo: "/b".into(), name: "b".into() });
            Ok(())
        })
        .unwrap();
        let first = reserve(&["project", "team"], "/c", "c").unwrap();
        assert_eq!(first.len(), 2);
        assert_eq!(reserve(&["repo"], "/d", "d").unwrap_err(), "the limit of 2 new projects in 24 hours is reached");
        release(&first);
        let second = reserve(&["repo"], "/d", "d").unwrap();
        assert_eq!(second.len(), 1);
        let left: Vec<String> = load().unwrap().created.into_iter().map(|e| e.id).collect();
        assert!(left.contains(&second[0]) && !left.contains(&first[0]) && left.contains(&"old".to_string()));
        settings(json!({ "chiefTeamsPerDay": 0 }));
        assert!(reserve(&["team"], "/e", "e").unwrap_err().contains("0 new teams"));
    }
}
