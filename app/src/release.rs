//! Release (company Phase C2a, docs/designs/forge-company-c2a.md): everything that talks to GitHub. Runs only in
//! forge's own process with the owner's `gh` login; agents never reach it (the fence hides ~/.config/gh and ~/.ssh,
//! agent environments come from a fixed list, pushes from agent clones are blocked).
//!
//! Above level local, forge's trusted base is `followed` (`refs/forge/github/<base>`), the last GitHub commit it
//! fetched and accepted. Every step asks GitHub before it acts, so redoing one after a crash changes nothing; the
//! release log is a record only.

use crate::jobs::{Job, Jobs, MERGE_WAIT, SAFE_GIT, SharedJobs};
use crate::store::{forge_home, now_secs, read_json, write_json};
use anyhow::{Result, anyhow, bail};
use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::collections::{HashMap, HashSet};
use std::io::Write;
use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};
use std::sync::{Arc, Mutex};

pub const PR_OPEN: &str = "opened pull request #";
pub const ASK_WAIT: &str = "waits for your Ship it";
pub const LEAD_STUCK: &str = "goes back to the lead";
pub const SETTINGS_REFUSAL: &str = "this project ships by pull request: change it on GitHub, or set the project back to Local";
pub const INPLACE_REFUSAL: &str = "this project ships by pull request; in-place agents would write to main";
pub const NO_FOLLOWED: &str = "forge has no copy of GitHub's base: set the project to Local and back to Pull request";
const DEFAULT_ASK: &[&str] = &[".github/**", "**/auth/**", "**/migrations/**"];

/// When this process started (main touches it at start-up): a `started` step older than this was interrupted.
pub static STARTED: std::sync::LazyLock<i64> = std::sync::LazyLock::new(now_secs);

/// The owner's ship policy for one repository. Unknown keys are refused (C2b adds `ci`, C3 `deploys`).
#[derive(Clone, Debug, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase", deny_unknown_fields, default)]
pub struct Ship {
    pub level: String,
    pub base: String,
    pub ask: Vec<String>,
    pub outside_text_level: String,
}

impl Default for Ship {
    fn default() -> Self {
        Ship { level: "local".into(), base: "main".into(), ask: DEFAULT_ASK.iter().map(|s| s.to_string()).collect(), outside_text_level: "pr".into() }
    }
}

/// Notices that do not stop shipping: GitHub's newer commit waits for the owner's Accept; local main could not move.
#[derive(Clone, Debug, Serialize, Deserialize, Default, PartialEq)]
pub struct Waiting {
    #[serde(default)]
    pub github: Option<String>,
    #[serde(default)]
    pub main: Option<String>,
    /// The GitHub commit `github` is about: Accept accepts exactly this one, never a newer fetch the owner did not see.
    #[serde(default, rename = "githubSha")]
    pub github_sha: Option<String>,
}

#[derive(Clone, Debug, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct Pr {
    pub number: u64,
    pub url: String,
    pub branch: String,
    pub sha: String,
    pub job: String,
    #[serde(default)]
    pub task: Option<String>,
    /// The task's (or solo job's) title, for the Release tab.
    #[serde(default)]
    pub title: String,
    /// "open" | "merged_on_github" (merged, not yet inside `followed`) | "merged" | "closed"
    pub state: String,
    #[serde(default)]
    pub merged_head: Option<String>,
    pub opened: i64,
}

#[derive(Clone, Debug, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct Step {
    pub id: String,
    pub at: i64,
    pub kind: String,
    #[serde(default)]
    pub job: Option<String>,
    #[serde(default)]
    pub task: Option<String>,
    #[serde(default)]
    pub sha: Option<String>,
    #[serde(default)]
    pub branch: Option<String>,
    #[serde(default)]
    pub number: Option<u64>,
    /// "started" | "done" | "failed" | "adopted"
    pub status: String,
    #[serde(default)]
    pub note: String,
}

#[derive(Clone, Debug, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct ShipFile {
    #[serde(default)]
    pub policy: Ship,
    /// Shipping stopped, with the reason; only the owner's Resume clears it.
    #[serde(default)]
    pub held: Option<String>,
    #[serde(default)]
    pub waiting: Waiting,
    #[serde(default)]
    pub prs: Vec<Pr>,
    #[serde(default)]
    pub log: Vec<Step>,
}

fn live(p: &Pr) -> bool {
    p.state == "open" || p.state == "merged_on_github"
}

/// Which `gh` and which "GitHub": the real ones, or (FORGE_TEST_RUNTIME=1 only) the fake `gh` and a folder of bare
/// repositories that `https://github.com/` is mapped onto.
#[derive(Clone, Debug)]
pub struct Github {
    pub gh: PathBuf,
    pub root: Option<PathBuf>,
    pub poll_secs: u64,
}

#[cfg(test)]
thread_local! {
    static TEST_GITHUB: std::cell::RefCell<Option<Github>> = const { std::cell::RefCell::new(None) };
}

impl Github {
    pub fn from_env() -> Github {
        if crate::runtime::test_runtime() {
            // The manual run on real GitHub says so explicitly; any other test forge never falls back to real GitHub.
            if std::env::var("FORGE_REAL_GITHUB").is_ok_and(|v| v == "1") {
                return Github { gh: "gh".into(), root: None, poll_secs: 5 };
            }
            let gh = std::env::var_os("FORGE_TEST_GH").map(PathBuf::from);
            let root = std::env::var_os("FORGE_TEST_GITHUB").map(PathBuf::from).filter(|p| p.is_absolute());
            return match (gh, root) {
                (Some(gh), Some(root)) => Github { gh, root: Some(root), poll_secs: 5 },
                _ => {
                    eprintln!("release: a test forge needs FORGE_TEST_GH and an absolute FORGE_TEST_GITHUB (or FORGE_REAL_GITHUB=1); every GitHub step fails");
                    Github { gh: "/nonexistent/forge-test-gh".into(), root: Some("/nonexistent/forge-test-github".into()), poll_secs: 5 }
                }
            };
        }
        Github { gh: "gh".into(), root: None, poll_secs: 60 }
    }

    pub fn current() -> Github {
        #[cfg(test)]
        if let Some(g) = TEST_GITHUB.with(|t| t.borrow().clone()) {
            return g;
        }
        Self::from_env()
    }

    #[cfg(test)]
    pub fn set_for_test(g: Option<Github>) {
        TEST_GITHUB.with(|t| *t.borrow_mut() = g);
    }
}

// ---------------------------------------------------------------------------------------------------------------
// The ship file: one writer at a time.

fn file(repo: &str) -> PathBuf {
    let team = crate::team::file_for(repo);
    forge_home().join("app").join("ship").join(team.file_name().unwrap_or_default())
}

static LOCKS: std::sync::LazyLock<Mutex<HashMap<String, Arc<Mutex<()>>>>> = std::sync::LazyLock::new(Default::default);

/// The per-repository lock for the ship file and `refs/forge/github/<base>`. Order: the merge lock (when held), this
/// one, then the checkout lock.
fn lock(repo: &str) -> Arc<Mutex<()>> {
    LOCKS.lock().unwrap().entry(repo.to_string()).or_default().clone()
}

/// A missing file is level local with defaults; a file forge cannot read is an error and is never overwritten.
pub fn load(repo: &str) -> Result<ShipFile> {
    let path = file(repo);
    match std::fs::metadata(&path) {
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(ShipFile::default()),
        _ => Ok(serde_json::from_value(read_json(&path)?).map_err(|e| anyhow!("{}: {e}", path.display()))?),
    }
}

/// Load, change, trim, save. The caller holds `lock(repo)`.
fn edit<T>(repo: &str, f: impl FnOnce(&mut ShipFile) -> T) -> Result<T> {
    let mut s = load(repo)?;
    let out = f(&mut s);
    let cut = s.log.len().saturating_sub(300);
    s.log.drain(0..cut);
    let mut extra = s.prs.iter().filter(|p| !live(p)).count().saturating_sub(100);
    s.prs.retain(|p| {
        if live(p) || extra == 0 {
            return true;
        }
        extra -= 1;
        false
    });
    write_json(&file(repo), &serde_json::to_value(&s)?)?;
    Ok(out)
}

/// The only way any code writes the ship file.
pub fn with_ship<T>(repo: &str, f: impl FnOnce(&mut ShipFile) -> T) -> Result<T> {
    let l = lock(repo);
    let _held = l.lock().unwrap_or_else(|e| e.into_inner());
    edit(repo, f)
}

fn step(kind: &str) -> Step {
    Step { id: crate::auth::random_hex(6), at: now_secs(), kind: kind.into(), status: "started".into(), ..Default::default() }
}

fn step_started(repo: &str, s: Step) -> Result<String> {
    let id = s.id.clone();
    with_ship(repo, |f| f.log.push(s))?;
    Ok(id)
}

/// Does nothing when the step was trimmed from the log meanwhile.
fn step_end(repo: &str, id: &str, status: &str, note: &str) {
    let _ = with_ship(repo, |f| {
        if let Some(s) = f.log.iter_mut().find(|s| s.id == id) {
            s.status = status.into();
            if !note.is_empty() {
                s.note = note.into();
            }
        }
    });
}

fn record(f: &mut ShipFile, mut s: Step, status: &str, note: &str) {
    s.status = status.into();
    s.note = note.into();
    f.log.push(s);
}

/// `Ok(None)` at level local (or no file), `Ok(Some)` above it, an error when the file cannot be read.
pub fn shipping(repo: &str) -> Result<Option<ShipFile>> {
    let f = load(repo)?;
    Ok((f.policy.level == "pr").then_some(f))
}

fn github_ref(base: &str) -> String {
    format!("refs/forge/github/{base}")
}

fn fetched_ref(base: &str) -> String {
    format!("refs/forge/github-fetched/{base}")
}

fn rev(repo: &str, r: &str) -> Option<String> {
    crate::store::git(Path::new(repo), &["rev-parse", "-q", "--verify", &format!("{r}^{{commit}}")])
}

fn is_ancestor(repo: &str, a: &str, b: &str) -> bool {
    Command::new("git").args(["merge-base", "--is-ancestor", a, b]).current_dir(repo).output().is_ok_and(|o| o.status.success())
}

fn short(sha: &str) -> &str {
    &sha[..sha.len().min(10)]
}

/// The ref every comparison uses: `followed` above local (an error when forge has no copy of it), `local` otherwise.
pub fn trusted_base(repo: &str, local: &str) -> Result<String> {
    match shipping(repo)? {
        None => Ok(local.to_string()),
        Some(f) => {
            let r = github_ref(&f.policy.base);
            rev(repo, &r).ok_or_else(|| anyhow!("{NO_FOLLOWED}"))?;
            Ok(r)
        }
    }
}

/// The sha of `followed` above local; None at local.
pub fn followed(repo: &str) -> Result<Option<String>> {
    Ok(shipping(repo)?.and_then(|f| rev(repo, &github_ref(&f.policy.base))))
}

// ---------------------------------------------------------------------------------------------------------------
// git and gh, in forge's own process.

#[cfg(test)]
pub(crate) static GIT_CALLS: Mutex<Vec<Vec<String>>> = Mutex::new(vec![]);

/// Git in the main checkout talking to GitHub: no hook or configured program runs, the only credential is gh's helper
/// (the owner's login, even when origin is an SSH address), only HTTPS, slow connections time out, never a prompt.
fn git_cmd(repo: &str, g: &Github, args: &[&str]) -> Command {
    let mut opts: Vec<String> = SAFE_GIT.iter().map(|s| s.to_string()).collect();
    opts.extend(["credential.helper=".to_string(), format!("credential.helper=!'{}' auth git-credential", g.gh.display()), "protocol.https.allow=always".into(), "core.askPass=".into(), "http.lowSpeedLimit=1000".into(), "http.lowSpeedTime=30".into()]);
    match &g.root {
        Some(root) => {
            opts.push(format!("url.{}/.insteadOf=https://github.com/", root.display()));
            opts.push("protocol.file.allow=always".into());
        }
        None => opts.push("url.https://github.com/.insteadOf=https://github.com/".into()),
    }
    #[cfg(test)]
    GIT_CALLS.lock().unwrap().push(args.iter().map(|a| a.to_string()).collect());
    let mut c = Command::new("git");
    c.args(opts.iter().flat_map(|o| ["-c", o.as_str()])).args(args).current_dir(repo).env("GIT_TERMINAL_PROMPT", "0").stdin(Stdio::null());
    // The owner's global and system git config (url rewrites, push options, helpers) never shapes a release step.
    c.env("GIT_CONFIG_GLOBAL", "/dev/null").env("GIT_CONFIG_NOSYSTEM", "1");
    if let Some(root) = &g.root {
        c.env("FORGE_TEST_GITHUB", root);
    }
    c
}

fn git_out(repo: &str, g: &Github, args: &[&str]) -> Result<String> {
    let out = git_cmd(repo, g, args).output()?;
    if !out.status.success() {
        bail!("git {}: {}", args[0], String::from_utf8_lossy(&out.stderr).trim());
    }
    Ok(String::from_utf8_lossy(&out.stdout).trim().to_string())
}

fn github_url(slug: &str) -> String {
    format!("https://github.com/{slug}.git")
}

const FETCH: &[&str] = &["fetch", "--quiet", "--no-tags", "--no-recurse-submodules", "--no-write-fetch-head", "--upload-pack=git-upload-pack"];

/// GitHub's base into `refs/forge/github-fetched/<base>` (forge's own ref, the only forced update); returns its sha.
fn fetch_base(repo: &str, g: &Github, slug: &str, base: &str) -> Result<String> {
    let spec = format!("+refs/heads/{base}:{}", fetched_ref(base));
    git_out(repo, g, &[FETCH, &[&github_url(slug), &spec]].concat())?;
    rev(repo, &fetched_ref(base)).ok_or_else(|| anyhow!("GitHub's {base} could not be read"))
}

fn remote_branch(repo: &str, g: &Github, slug: &str, branch: &str) -> Result<Option<String>> {
    let out = git_out(repo, g, &["ls-remote", "--upload-pack=git-upload-pack", &github_url(slug), &format!("refs/heads/{branch}")])?;
    Ok(out.split_whitespace().next().map(String::from))
}

#[derive(Debug, PartialEq)]
enum Pushed {
    Ok,
    Rejected(String),
}

/// A normal push (never forced): GitHub refuses it unless it only adds to the branch.
fn push(repo: &str, g: &Github, slug: &str, refspec: &str) -> Result<Pushed> {
    // Nothing from the owner's push config rides along: no tags, no submodules, no signing.
    let out = git_cmd(repo, g, &["-c", "push.gpgSign=false", "push", "--porcelain", "--no-verify", "--no-follow-tags", "--recurse-submodules=no", &github_url(slug), refspec]).output()?;
    let text = String::from_utf8_lossy(&out.stdout);
    if let Some(line) = text.lines().find(|l| l.starts_with('!')) {
        return Ok(Pushed::Rejected(line.split('\t').nth(2).unwrap_or(line).trim().to_string()));
    }
    if !out.status.success() {
        bail!("git push: {}", String::from_utf8_lossy(&out.stderr).trim());
    }
    Ok(Pushed::Ok)
}

/// gh with forge's environment (the owner's login). Killed after two minutes: a ship holds the repository's merge lock.
fn gh(g: &Github, args: &[&str], stdin: Option<&str>) -> Result<String> {
    use std::io::Read;
    let mut c = Command::new(&g.gh);
    c.args(args).env("GH_PROMPT_DISABLED", "1").stdin(if stdin.is_some() { Stdio::piped() } else { Stdio::null() }).stdout(Stdio::piped()).stderr(Stdio::piped());
    if let Some(root) = &g.root {
        c.env("FORGE_TEST_GITHUB", root);
    }
    let mut child = c.spawn().map_err(|e| anyhow!("could not run gh ({}): {e}", g.gh.display()))?;
    if let (Some(text), Some(mut input)) = (stdin, child.stdin.take()) {
        input.write_all(text.as_bytes())?;
    }
    // Output is read on threads so a large answer never blocks gh while forge waits for it to exit.
    let (mut so, mut se) = (child.stdout.take().unwrap(), child.stderr.take().unwrap());
    let out_t = std::thread::spawn(move || {
        let mut s = String::new();
        let _ = so.read_to_string(&mut s);
        s
    });
    let err_t = std::thread::spawn(move || {
        let mut s = String::new();
        let _ = se.read_to_string(&mut s);
        s
    });
    let deadline = std::time::Instant::now() + std::time::Duration::from_secs(120);
    let status = loop {
        if let Some(s) = child.try_wait()? {
            break s;
        }
        if std::time::Instant::now() > deadline {
            let _ = child.kill();
            let _ = child.wait();
            bail!("gh {} did not answer within 2 minutes", args.iter().take(2).copied().collect::<Vec<_>>().join(" "));
        }
        std::thread::sleep(std::time::Duration::from_millis(50));
    };
    let (out, err) = (out_t.join().unwrap_or_default(), err_t.join().unwrap_or_default());
    if !status.success() {
        bail!("gh {}: {}", args.iter().take(2).copied().collect::<Vec<_>>().join(" "), err.trim());
    }
    Ok(out.trim().to_string())
}

/// (private, empty) of a GitHub repository; None when it does not exist.
fn repo_view(g: &Github, slug: &str) -> Result<Option<(bool, bool)>> {
    match gh(g, &["repo", "view", slug, "--json", "isPrivate,isEmpty"], None) {
        Ok(out) => {
            let v: Value = serde_json::from_str(&out)?;
            Ok(Some((v["isPrivate"] == true, v["isEmpty"] == true)))
        }
        Err(e) if e.to_string().contains("Could not resolve") => Ok(None),
        Err(e) => Err(e),
    }
}

fn pr_number(url: &str) -> Result<u64> {
    url.trim().rsplit('/').next().and_then(|n| n.parse().ok()).ok_or_else(|| anyhow!("gh printed no pull request address: {url}"))
}

/// The open PR from forge's own branch in this repository (a fork's branch of the same name is not ours), with its head.
fn pr_open_for(g: &Github, slug: &str, branch: &str) -> Result<Option<(u64, String, String)>> {
    let v: Value = serde_json::from_str(&gh(g, &["pr", "list", "--repo", slug, "--head", branch, "--state", "open", "--json", "number,url,headRefOid,isCrossRepository"], None)?)?;
    Ok(v.as_array().into_iter().flatten().filter(|p| p["isCrossRepository"] == false).find_map(|p| Some((p["number"].as_u64()?, p["url"].as_str()?.to_string(), p["headRefOid"].as_str()?.to_string()))))
}

/// (state, head, merge commit) of a PR as GitHub reports it now.
fn pr_view(g: &Github, slug: &str, n: u64) -> Result<(String, Option<String>, Option<String>)> {
    let v: Value = serde_json::from_str(&gh(g, &["pr", "view", &n.to_string(), "--repo", slug, "--json", "state,headRefOid,mergeCommit,url"], None)?)?;
    let s = |x: &Value| x.as_str().filter(|s| !s.is_empty()).map(String::from);
    Ok((v["state"].as_str().unwrap_or("").to_string(), s(&v["headRefOid"]), s(&v["mergeCommit"]["oid"])))
}

/// `owner/name` of origin on GitHub; None without origin; an error for a remote that is not GitHub.
fn slug(repo: &str) -> Result<Option<String>> {
    let Some(url) = crate::store::git(Path::new(repo), &["config", "--get", "remote.origin.url"]) else { return Ok(None) };
    crate::company::github_slug(&url).map(Some).ok_or_else(|| anyhow!("origin ({}) is not on GitHub: forge ships only to GitHub", without_userinfo(&url)))
}

/// A remote URL without `user:password@`, for messages.
fn without_userinfo(url: &str) -> String {
    match url.split_once("://") {
        Some((scheme, rest)) => {
            let (host, path) = rest.split_once('/').unwrap_or((rest, ""));
            let host = host.rsplit_once('@').map_or(host, |(_, h)| h);
            format!("{scheme}://{host}{}{path}", if rest.contains('/') { "/" } else { "" })
        }
        None => url.to_string(),
    }
}

fn folder(repo: &str) -> String {
    Path::new(repo).file_name().map(|n| n.to_string_lossy().into_owned()).unwrap_or_default()
}

/// Commits `refs/heads/<base>` has that `from` lacks (all of them when `from` is empty): forge's own settings commits
/// counted, the others listed.
pub(crate) fn local_only(repo: &str, from: &str, base: &str) -> (usize, Vec<String>) {
    let range = if from.is_empty() { format!("refs/heads/{base}") } else { format!("{from}..refs/heads/{base}") };
    let out = crate::store::git(Path::new(repo), &["rev-list", "--no-commit-header", "--format=%h%x09%ae%x09%s", &range]).unwrap_or_default();
    let mut own = 0;
    let mut others = vec![];
    for l in out.lines() {
        let mut p = l.splitn(3, '\t');
        let (h, ae, s) = (p.next().unwrap_or(""), p.next().unwrap_or(""), p.next().unwrap_or(""));
        if ae == "forge@localhost" && s.starts_with("forge:") {
            own += 1;
        } else {
            others.push(format!("{h} {s}"));
        }
    }
    (own, others)
}

/// Commits the push would add that a branch or tag of the main checkout also has: the owner's local commits or
/// forge's settings commits, which must never be published.
fn foreign_commits(repo: &str, sha: &str, followed: &str) -> Result<Vec<String>> {
    let list = |args: &[&str], input: &str| -> Result<HashSet<String>> {
        let mut child = Command::new("git").args(args).current_dir(repo).stdin(Stdio::piped()).stdout(Stdio::piped()).stderr(Stdio::piped()).spawn()?;
        child.stdin.take().unwrap().write_all(input.as_bytes())?;
        let out = child.wait_with_output()?;
        if !out.status.success() {
            bail!("git {}: {}", args[0], String::from_utf8_lossy(&out.stderr).trim());
        }
        Ok(String::from_utf8_lossy(&out.stdout).lines().map(String::from).collect())
    };
    let pushed = list(&["rev-list", sha, &format!("^{followed}")], "")?;
    // Every ref of the main checkout and every reflog entry (remote-tracking refs of other remotes, the stash, commits
    // only a reflog still holds) is this machine's; only forge's own refs and origin's (GitHub's, already public) are not.
    const NOT_LOCAL: [&str; 2] = ["--exclude=refs/forge/*", "--exclude=refs/remotes/origin/*"];
    let logged = list(&[&["log", "-g", "--format=%H"][..], &NOT_LOCAL, &["--all"]].concat(), "")?;
    let tips: String = logged.into_iter().chain([format!("^{followed}")]).map(|l| l + "\n").collect();
    let local = list(&[&["rev-list"][..], &NOT_LOCAL, &["--all", "--stdin"]].concat(), &tips)?;
    let mut found: Vec<String> = pushed.intersection(&local).map(|s| short(s).to_string()).collect();
    found.sort();
    Ok(found)
}

fn method_problem(repo: &str) -> Option<String> {
    match crate::store::method(Path::new(repo)) {
        Err(_) => Some("forge.json cannot be read: run forge init or fix it".into()),
        Ok(m) => {
            let off: Vec<&str> = ["gate", "requireVerification", "protectConfig"].into_iter().filter(|k| m[*k] != true).collect();
            (!off.is_empty()).then(|| format!("the method was loosened: {} off. Turn it back on, or set the project to Local", off.join(", ")))
        }
    }
}

fn never_ship_problem(repo: &str) -> Option<String> {
    if crate::company::never_ship_empty() {
        return Some("your never-ship list is empty: add the repositories forge must never ship in App settings first".into());
    }
    let entry = crate::company::never_ship(Path::new(repo)).or_else(|| slug(repo).ok().flatten().and_then(|s| crate::company::never_ship_url(&github_url(&s))));
    entry.map(|e| format!("{} is on your never-ship list ({e})", folder(repo)))
}

// ---------------------------------------------------------------------------------------------------------------
// Raising the level.

#[derive(Serialize, Default, Debug)]
#[serde(rename_all = "camelCase")]
pub struct Raise {
    pub ok: bool,
    pub slug: Option<String>,
    /// No origin: the repository forge offers to create (`<login>/<folder>`).
    pub create: Option<String>,
    /// With `create`: the commits of main that would be uploaded.
    pub commits: usize,
    pub local_own: usize,
    pub local_other: Vec<String>,
    pub local_other_count: usize,
    pub in_progress: usize,
    pub problems: Vec<String>,
    #[serde(skip)]
    fetched: Option<String>,
}

/// Technical Plan §2: refusals in `problems`, the rest reported. Writes nothing but the fetched ref.
pub fn raise_check(repo: &str, policy: &Ship) -> Raise {
    let mut r = Raise::default();
    let base = policy.base.as_str();
    r.problems.extend(never_ship_problem(repo));
    r.problems.extend(method_problem(repo));
    let origin = slug(repo);
    match &origin {
        Err(e) => r.problems.push(format!("{e:#}")),
        Ok(s) => r.slug = s.clone(),
    }
    let g = Github::current();
    let authed = gh(&g, &["auth", "status"], None).is_ok();
    if !authed {
        r.problems.push("gh is not signed in: run gh auth login".into());
    }
    match origin {
        Ok(None) if authed => match gh(&g, &["api", "user", "--jq", ".login"], None) {
            Ok(login) => {
                r.create = Some(format!("{login}/{}", folder(repo)));
                r.commits = crate::store::git(Path::new(repo), &["rev-list", "--count", &format!("refs/heads/{base}")]).and_then(|n| n.parse().ok()).unwrap_or(0);
                r.local_own = local_only(repo, "", base).0;
                if r.commits == 0 {
                    r.problems.push(format!("this machine has no branch {base} to upload"));
                }
            }
            Err(e) => r.problems.push(format!("gh could not tell your GitHub login: {e:#}")),
        },
        Ok(Some(s)) if authed => match fetch_base(repo, &g, &s, base) {
            Ok(sha) => {
                let (own, others) = local_only(repo, &fetched_ref(base), base);
                r.local_own = own;
                r.local_other_count = others.len();
                r.local_other = others.into_iter().take(10).collect();
                r.fetched = Some(sha);
            }
            Err(e) => r.problems.push(format!("GitHub has no branch {base} in github.com/{s}, or it could not be read: {e:#}")),
        },
        _ => {}
    }
    r.in_progress = crate::team::load(repo).map(|t| t.tasks.iter().filter(|x| matches!(x.status, crate::team::TaskStatus::Working | crate::team::TaskStatus::Verifying | crate::team::TaskStatus::Merging)).count()).unwrap_or(0);
    r.ok = r.problems.is_empty();
    r
}

/// No GitHub repository yet: create a private one with the owner's login and upload all of main. Each step checks
/// first, so running it again after a failure continues where it stopped. Returns the fetched base.
fn create(repo: &str, base: &str) -> Result<String> {
    let g = Github::current();
    let login = gh(&g, &["api", "user", "--jq", ".login"], None)?;
    let name = folder(repo);
    if name.starts_with('-') || login.starts_with('-') || name.is_empty() {
        bail!("forge cannot create a repository named {login}/{name}: rename the folder");
    }
    let slug = format!("{login}/{name}");
    let not_ours = || anyhow!("github.com/{slug} already exists and is not this project's: rename the folder or add its address as origin yourself");
    match repo_view(&g, &slug)? {
        None => {
            let id = step_started(repo, Step { note: slug.clone(), ..step("create") })?;
            if let Err(e) = gh(&g, &["repo", "create", &name, "--private"], None) {
                step_end(repo, &id, "failed", &format!("{e:#}"));
                return Err(e);
            }
            step_end(repo, &id, "done", "");
        }
        Some((false, _)) => bail!("github.com/{slug} already exists and is public: forge creates only private repositories; add its address as origin yourself if it is this project"),
        // Not empty: only this project's own earlier upload (its base an ancestor of local main) is continued.
        Some((true, false)) => {
            if remote_branch(repo, &g, &slug, base)?.is_none() {
                return Err(not_ours());
            }
            fetch_base(repo, &g, &slug, base)?;
            if !is_ancestor(repo, &fetched_ref(base), &format!("refs/heads/{base}")) {
                return Err(not_ours());
            }
        }
        Some((true, true)) => {}
    }
    match crate::store::git(Path::new(repo), &["config", "--get", "remote.origin.url"]) {
        None => {
            let url = github_url(&slug);
            let ok = Command::new("git").args(["remote", "add", "origin", &url]).current_dir(repo).output()?;
            if !ok.status.success() {
                bail!("could not add origin: {}", String::from_utf8_lossy(&ok.stderr).trim());
            }
            with_ship(repo, |f| record(f, Step { note: url.clone(), ..step("remote") }, "done", &format!("origin is {url}")))?;
        }
        Some(url) if crate::company::github_slug(&url).as_deref() == Some(slug.to_lowercase().as_str()) => {}
        Some(_) => return Err(not_ours()),
    }
    let s = Step { branch: Some(base.into()), ..step("push") };
    let id = step_started(repo, s)?;
    let spec = format!("refs/heads/{base}:refs/heads/{base}");
    match push(repo, &g, &slug.to_lowercase(), &spec) {
        Ok(Pushed::Ok) => step_end(repo, &id, "done", "uploaded main to the new repository"),
        Ok(Pushed::Rejected(why)) => {
            step_end(repo, &id, "failed", &why);
            bail!("GitHub refused this machine's {base}: {why}");
        }
        Err(e) => {
            step_end(repo, &id, "failed", &format!("{e:#}"));
            return Err(e);
        }
    }
    fetch_base(repo, &g, &slug.to_lowercase(), base)
}

/// What the owner confirmed in the creation dialog: forge creates only that repository with that much of main.
#[derive(Clone, Debug, Deserialize)]
pub struct Confirm {
    pub slug: String,
    pub commits: usize,
}

/// The owner's PUT of the policy (only the owner's Release tab calls it).
pub fn set_policy(repo: &str, new: Ship, confirm_create: Option<Confirm>) -> Result<ShipFile> {
    if !["local", "pr"].contains(&new.level.as_str()) {
        bail!("level must be local or pr");
    }
    if !["pr", "local"].contains(&new.outside_text_level.as_str()) {
        bail!("outsideTextLevel must be pr or local");
    }
    if new.ask.len() > 50 || new.ask.iter().any(|p| p.trim().is_empty() || p.trim() != p || p.starts_with('-')) {
        bail!("the ask list holds at most 50 patterns, one per line, none starting with -");
    }
    if new.base.is_empty() || crate::store::git(Path::new(repo), &["check-ref-format", "--branch", &new.base]).is_none() || new.base.starts_with('-') {
        bail!("{} is not a branch name", new.base);
    }
    let cur = load(repo)?;
    if new.base != cur.policy.base && cur.policy.level != "local" {
        bail!("the base branch can change only while the project is at Local");
    }
    if cur.policy.level == "local" && new.level == "pr" {
        // No local merge may land while the merge point moves to GitHub.
        let merges = crate::jobs::merge_lock(Path::new(repo));
        let _merging = merges.lock().unwrap_or_else(|e| e.into_inner());
        let r = raise_check(repo, &new);
        if !r.ok {
            bail!("{}", r.problems.join("; "));
        }
        let fetched = match &r.create {
            Some(slug) => match confirm_create {
                None => bail!("confirm that forge creates github.com/{slug} and uploads main"),
                Some(c) if c.slug == *slug && c.commits == r.commits => create(repo, &new.base)?,
                Some(_) => bail!("the repository to create or this machine's main changed since you confirmed: check again"),
            },
            None => r.fetched.clone().ok_or_else(|| anyhow!("GitHub's {} could not be read", new.base))?,
        };
        let l = lock(repo);
        let _held = l.lock().unwrap_or_else(|e| e.into_inner());
        crate::store::git(Path::new(repo), &["update-ref", &github_ref(&new.base), &fetched]).ok_or_else(|| anyhow!("could not record GitHub's {}", new.base))?;
        return edit(repo, |f| {
            f.policy = new;
            f.held = None;
            f.waiting = Waiting::default();
            record(f, Step { sha: Some(fetched.clone()), ..step("raise") }, "done", "set to Pull request");
            f.clone()
        });
    }
    with_ship(repo, |f| {
        if f.policy.level == "pr" && new.level == "local" {
            f.waiting.main = None;
            record(f, step("lower"), "done", "set to Local");
        }
        f.policy = new;
        f.clone()
    })
}

// ---------------------------------------------------------------------------------------------------------------
// Shipping one task.

fn wait(why: impl std::fmt::Display) -> anyhow::Error {
    anyhow!("{MERGE_WAIT}: {why}")
}

fn opened(n: u64, url: &str) -> String {
    format!("{PR_OPEN}{n}: {url}")
}

fn hold(repo: &str, why: &str) {
    let _ = with_ship(repo, |f| {
        if f.held.as_deref() != Some(why) {
            f.held = Some(why.to_string());
            record(f, step("hold"), "done", why);
        }
    });
}

/// OD7: what the lead wrote and what forge checked; never the worker's or verifier's free text.
fn pr_text(task: Option<&crate::team::Task>, job: &Job, sha: &str, repo: &str) -> (String, String) {
    let id = crate::store::list_repos().iter().position(|r| r == repo).map(|i| i.to_string()).unwrap_or_else(|| "?".into());
    let checks = format!("forge verified this exact commit ({sha}) in its own checkout: forge verify and forge gate passed.");
    match task {
        Some(t) => {
            let crit = if t.acceptance.is_empty() { "(none written)".to_string() } else { t.acceptance.iter().map(|a| format!("- {a}")).collect::<Vec<_>>().join("\n") };
            let outside = t.outside.as_ref().map(|s| format!("\nPlanned from outside text: {s}\n")).unwrap_or_default();
            (format!("{} (forge {})", t.title, t.id), format!("Task {}: {}\n\n{}\n\nAcceptance criteria (written by forge's lead agent):\n{crit}\n\nChecks: {checks}\nVerdict: VERDICT: PASS (forge's verifier agent)\n{outside}\nIn forge: #/r/{id}/team, task {}\n", t.id, t.title, t.description, t.id))
        }
        None => (format!("{} (forge)", job.title), format!("Job {}: {}\n\n{checks}\nApproved by the owner.\n", job.id, job.title)),
    }
}

/// The Keys panel's values (8 characters or more) found in the lines the push adds or in the PR text: `<KEY> from
/// <file>`, never the value. Catches accidents; not a wall against an agent that wants to leak something.
fn secret_hits(repo: &str, team: Option<&crate::team::Team>, followed: &str, sha: &str, text: &str) -> Vec<String> {
    let root = Path::new(repo);
    // The Keys panel's keys, and every value in the env files forge copies into task clones.
    let mut values: Vec<(String, String)> = team.map(|t| t.keys.iter().filter_map(|k| crate::keys::value(&root.join(&k.file), &k.name).map(|v| (v, format!("{} from {}", k.name, k.file)))).collect()).unwrap_or_default();
    for f in crate::sandbox::env_files(root) {
        let rel = f.strip_prefix(root).unwrap_or(&f).display().to_string();
        for line in std::fs::read_to_string(&f).unwrap_or_default().lines() {
            let t = line.trim_start().trim_start_matches("export ");
            if let Some((k, v)) = t.split_once('=') {
                values.push((v.trim().trim_matches('"').trim_matches('\'').to_string(), format!("{} from {rel}", k.trim())));
            }
        }
    }
    values.retain(|(v, _)| v.chars().count() >= 8);
    if values.is_empty() {
        return vec![];
    }
    let git = |args: &[&str]| Command::new("git").args(["-c", "color.ui=never", "-c", "core.quotePath=false"]).args(args).current_dir(repo).output().ok().filter(|o| o.status.success()).map(|o| String::from_utf8_lossy(&o.stdout).into_owned());
    let range = format!("{followed}..{sha}");
    // Merge commits' own changes too (-m), and every commit message.
    let (Some(diff), Some(messages)) = (git(&["log", "-p", "-m", "--no-color", "--text", "--no-ext-diff", "--no-textconv", "--format=", &range]), git(&["log", "--format=%B", &range])) else { return vec!["(forge could not read the change to search it)".into()] };
    let added: String = diff.lines().filter(|l| l.starts_with('+') && !l.starts_with("+++")).collect::<Vec<_>>().join("\n");
    let mut hits: Vec<String> = values.into_iter().filter(|(v, _)| added.contains(v.as_str()) || messages.contains(v.as_str()) || text.contains(v.as_str())).map(|(_, name)| name).collect();
    hits.sort();
    hits.dedup();
    hits
}

/// Paths the push adds that this machine keeps out of git: the env files forge copies into clones, and anything the
/// main checkout ignores (its .gitignore and .git/info/exclude, which a clone does not have).
fn ignored_added(repo: &str, followed: &str, sha: &str) -> Result<Vec<String>> {
    let root = Path::new(repo);
    let out = Command::new("git").args(["diff", "--name-only", "--no-renames", "--diff-filter=A", "-z", followed, sha]).current_dir(repo).output()?;
    if !out.status.success() {
        bail!("git diff: {}", String::from_utf8_lossy(&out.stderr).trim());
    }
    let added: Vec<String> = String::from_utf8_lossy(&out.stdout).split('\0').filter(|p| !p.is_empty()).map(String::from).collect();
    if added.is_empty() {
        return Ok(vec![]);
    }
    let env: Vec<String> = crate::sandbox::env_files(root).iter().map(|f| f.strip_prefix(root).unwrap_or(f).display().to_string()).collect();
    let mut child = Command::new("git").args(["check-ignore", "--no-index", "--stdin", "-z"]).current_dir(repo).stdin(Stdio::piped()).stdout(Stdio::piped()).stderr(Stdio::piped()).spawn()?;
    child.stdin.take().unwrap().write_all(added.join("\0").as_bytes())?;
    let out = child.wait_with_output()?;
    // Exit 1: nothing is ignored; anything else but 0 is an error.
    if !matches!(out.status.code(), Some(0) | Some(1)) {
        bail!("git check-ignore: {}", String::from_utf8_lossy(&out.stderr).trim());
    }
    let ignored: HashSet<String> = String::from_utf8_lossy(&out.stdout).split('\0').filter(|p| !p.is_empty()).map(String::from).collect();
    Ok(added.into_iter().filter(|p| ignored.contains(p) || env.contains(p)).collect())
}

/// Above local the owner's Ship it names the commit their page showed: it ships only while that is still the task's
/// commit (a worker run after the page loaded never ships unseen).
pub fn shown_commit_matches(job: &Job, shown: Option<&str>) -> Result<()> {
    let wt = job.worktree.as_deref().ok_or_else(|| anyhow!("this task ran in place: there is nothing to ship"))?;
    let now = crate::jobs::fetch_task(Path::new(&job.repo), Path::new(wt), &job.id)?;
    match shown {
        Some(s) if !s.is_empty() && s == now => Ok(()),
        _ => bail!("the work changed since this page showed it (now {}): look at it again, then Ship it", short(&now)),
    }
}

/// Technical Plan §3: push exactly the verified commit to the task's own branch and open (or adopt) its PR. Runs under
/// the merge lock `Jobs::merge` holds, so a repository ships one task at a time.
pub fn ship(jobs: &Jobs, job: &Job, sha: &str, owner: bool, force: bool, known_red: &[String]) -> Result<String> {
    let repo = job.repo.as_str();
    if force {
        bail!("Above local, forge pushes only verified work; push it yourself or set the project to Local.");
    }
    if job.review.as_deref().is_some_and(|r| r.starts_with("landed")) {
        bail!("this task is already on GitHub");
    }
    let f = load(repo).map_err(|e| wait(format!("the ship state cannot be read: fix or move {}: {e:#}", file(repo).display())))?;
    if let Some(why) = &f.held {
        return Err(wait(why));
    }
    if let Some(p) = f.prs.iter().find(|p| p.job == job.id && p.sha == sha && p.state == "open") {
        jobs.set_review(&job.id, &format!("pr #{}", p.number))?;
        return Ok(opened(p.number, &p.url));
    }
    if let Some(why) = never_ship_problem(repo) {
        return Err(wait(why));
    }
    if let Some(why) = method_problem(repo) {
        hold(repo, &why);
        return Err(wait(why));
    }
    let base = f.policy.base.clone();
    let followed = {
        let l = lock(repo);
        let _held = l.lock().unwrap_or_else(|e| e.into_inner());
        rev(repo, &github_ref(&base))
    }
    .ok_or_else(|| wait(NO_FOLLOWED))?;
    let slug = slug(repo).map_err(wait)?.ok_or_else(|| wait("the project has no origin on GitHub"))?;
    let team = crate::team::load(repo);
    let task = team.as_ref().and_then(|t| t.tasks.iter().find(|x| x.worker_job.as_deref() == Some(job.id.as_str()))).cloned();
    // Ask before push, before forge's own verification: the owner is asked once and verification runs once.
    if !owner {
        let mut why = vec![];
        match crate::temper::touches(repo, &followed, sha, false, &f.policy.ask) {
            Ok(files) if !files.is_empty() => why.push(format!("touches {}", files.join(", "))),
            Ok(_) => {}
            Err(e) => why.push(format!("touches files forge could not list ({e:#})")),
        }
        if let Some(src) = task.as_ref().and_then(|t| t.outside.clone()).filter(|_| f.policy.outside_text_level == "local") {
            why.push(format!("planned from outside text ({src})"));
        }
        if !why.is_empty() {
            bail!("{ASK_WAIT}: {}", why.join("; "));
        }
    }
    let foreign = foreign_commits(repo, sha, &followed).map_err(wait)?;
    if !foreign.is_empty() {
        bail!("{LEAD_STUCK}: this change carries commits from this machine's main that GitHub lacks ({}); rebuild it on GitHub's version", foreign.join(", "));
    }
    let (title, body) = pr_text(task.as_ref(), job, sha, repo);
    let ignored = ignored_added(repo, &followed, sha).map_err(wait)?;
    if !ignored.is_empty() {
        return Err(anyhow::Error::new(crate::jobs::Refused { text: format!("your change commits files this machine keeps out of git: {}; remove them from every commit (forge never pushes them)", ignored.join(", ")), units: vec![], other_problems: 1 }));
    }
    let hits = secret_hits(repo, team.as_ref(), &followed, sha, &format!("{title}\n{body}"));
    if !hits.is_empty() {
        return Err(anyhow::Error::new(crate::jobs::Refused { text: format!("your change contains the value of the key {}; remove it from every commit (forge never pushes stored secrets)", hits.join(", ")), units: vec![], other_problems: 1 }));
    }
    crate::jobs::verify_and_gate(job, sha, known_red, &github_ref(&base))?;
    let branch = job.branch.clone().filter(|b| b.starts_with("forge/") && *b != base).ok_or_else(|| anyhow!("forge pushes only to its own forge/… branch, and this task has none"))?;
    let g = Github::current();
    let s = Step { job: Some(job.id.clone()), task: task.as_ref().map(|t| t.id.clone()), sha: Some(sha.to_string()), branch: Some(branch.clone()), ..step("push") };
    if remote_branch(repo, &g, &slug, &branch).map_err(wait)?.as_deref() != Some(sha) {
        let id = step_started(repo, s.clone())?;
        match push(repo, &g, &slug, &format!("{sha}:refs/heads/{branch}")) {
            Ok(Pushed::Ok) => step_end(repo, &id, "done", ""),
            Ok(Pushed::Rejected(why)) => {
                step_end(repo, &id, "failed", &why);
                bail!("{LEAD_STUCK}: GitHub already has the branch {branch} with other commits; forge never force-pushes ({why})");
            }
            Err(e) => {
                step_end(repo, &id, "failed", &format!("{e:#}"));
                return Err(wait(format!("could not push to GitHub: {e:#}")));
            }
        }
    }
    let (number, url) = match pr_open_for(&g, &slug, &branch).map_err(wait)? {
        Some((n, u, head)) if head == sha => {
            with_ship(repo, |f| record(f, Step { number: Some(n), ..step("pr") }.with(&s), "adopted", &u))?;
            (n, u)
        }
        Some((n, _, head)) => bail!("{LEAD_STUCK}: pull request #{n} from {branch} shows commit {} on GitHub, not the verified {}; forge adopts only its own exact commit", short(&head), short(sha)),
        None => {
            let id = step_started(repo, step("pr").with(&s))?;
            match gh(&g, &["pr", "create", "--repo", &slug, "--head", &branch, "--base", &base, "--title", &title, "--body-file", "-"], Some(&body)).and_then(|u| Ok((pr_number(&u)?, u))) {
                Ok((n, u)) => {
                    let _ = with_ship(repo, |f| {
                        if let Some(st) = f.log.iter_mut().find(|x| x.id == id) {
                            st.status = "done".into();
                            st.number = Some(n);
                            st.note = u.clone();
                        }
                    });
                    (n, u)
                }
                Err(e) => {
                    step_end(repo, &id, "failed", &format!("{e:#}"));
                    return Err(wait(format!("could not open the pull request: {e:#}")));
                }
            }
        }
    };
    with_ship(repo, |f| match f.prs.iter_mut().find(|p| p.number == number && live(p)) {
        Some(p) => {
            p.sha = sha.to_string();
            p.job = job.id.clone();
        }
        None => f.prs.push(Pr { number, url: url.clone(), branch: branch.clone(), sha: sha.to_string(), job: job.id.clone(), task: task.as_ref().map(|t| t.id.clone()), title: task.as_ref().map_or_else(|| job.title.clone(), |t| t.title.clone()), state: "open".into(), merged_head: None, opened: now_secs() }),
    })?;
    jobs.set_review(&job.id, &format!("pr #{number}"))?;
    Ok(opened(number, &url))
}

impl Step {
    /// This step about the same job, task, sha and branch as `other`.
    fn with(mut self, other: &Step) -> Step {
        self.job = other.job.clone();
        self.task = other.task.clone();
        self.sha = other.sha.clone();
        self.branch = other.branch.clone();
        self
    }
}

// ---------------------------------------------------------------------------------------------------------------
// Following GitHub.

/// `github`: Some((note, sha)) to set, Some(None) to clear; `main` likewise.
fn set_waiting(repo: &str, github: Option<Option<(String, String)>>, main: Option<Option<String>>) {
    let _ = with_ship(repo, |f| {
        if let Some(gw) = github {
            (f.waiting.github, f.waiting.github_sha) = gw.map_or((None, None), |(n, s)| (Some(n), Some(s)));
        }
        if let Some(mw) = main {
            f.waiting.main = mw;
        }
    });
}

/// Technical Plan §5 steps 1 to 5 (5 only at level pr).
pub fn follow(repo: &str, g: &Github) -> Result<()> {
    let f = load(repo)?;
    let base = f.policy.base.clone();
    let slug = slug(repo)?.ok_or_else(|| anyhow!("the project has no origin on GitHub"))?;
    let fetched = fetch_base(repo, g, &slug, &base)?;
    let Some(old) = rev(repo, &github_ref(&base)) else {
        hold(repo, NO_FOLLOWED);
        return Ok(());
    };
    if old == fetched {
        if f.waiting.github.is_some() {
            set_waiting(repo, Some(None), None);
        }
    } else if !is_ancestor(repo, &old, &fetched) {
        hold(repo, &format!("GitHub's {base} was rewritten: it no longer contains {}. Fix GitHub's branch, then Resume; if the rewrite was intended, set the project to Local and back to Pull request, which accepts GitHub's branch as it is now", short(&old)));
        return Ok(());
    } else {
        // Owner-owned files and features.json (the bar forge verifies against; a fast-forward would bring it here).
        let note = match crate::temper::touches(repo, &old, &fetched, false, &["features.json".to_string()]) {
            Ok(files) if files.is_empty() => None,
            Ok(files) => Some(format!("GitHub's {base} changed {}: forge keeps working from {} until you accept", files.join(", "), short(&old))),
            Err(e) => Some(format!("forge could not list what GitHub's {base} changed ({e:#}): forge keeps working from {} until you accept", short(&old))),
        };
        match note {
            Some(n) => {
                if f.waiting.github.as_deref() != Some(n.as_str()) || f.waiting.github_sha.as_deref() != Some(fetched.as_str()) {
                    set_waiting(repo, Some(Some((n, fetched.clone()))), None);
                }
            }
            None => {
                let l = lock(repo);
                let _held = l.lock().unwrap_or_else(|e| e.into_inner());
                // Accepted only if nothing moved it meanwhile (an Accept); the next look decides again otherwise.
                if rev(repo, &github_ref(&base)).as_deref() == Some(old.as_str()) && crate::store::git(Path::new(repo), &["update-ref", &github_ref(&base), &fetched, &old]).is_some() {
                    edit(repo, |f| {
                        (f.waiting.github, f.waiting.github_sha) = (None, None);
                        record(f, Step { sha: Some(fetched.clone()), ..step("follow") }, "done", &format!("followed {}", short(&fetched)));
                    })?;
                }
            }
        }
    }
    if f.policy.level == "pr" {
        move_main(repo, &base);
    }
    Ok(())
}

/// The worktree that has `refs/heads/<base>` checked out, if any.
fn checked_out_in(repo: &str, base: &str) -> Option<PathBuf> {
    let list = crate::store::git(Path::new(repo), &["worktree", "list", "--porcelain"]).unwrap_or_default();
    let want = format!("branch refs/heads/{base}");
    list.split("\n\n").find(|b| b.lines().any(|l| l == want)).and_then(|b| b.lines().find_map(|l| l.strip_prefix("worktree ")).map(PathBuf::from))
}

/// Step 5: local main only moves forward to `followed`, and only when the owner's checkout loses nothing.
fn move_main(repo: &str, base: &str) {
    let root = Path::new(repo);
    let Some(followed) = rev(repo, &github_ref(base)) else { return };
    let note = match rev(repo, &format!("refs/heads/{base}")) {
        None => Some(format!("this machine has no branch {base}")),
        Some(local) if local == followed => None,
        Some(local) if !is_ancestor(repo, &local, &followed) => {
            let (own, others) = local_only(repo, &followed, base);
            let mut what: Vec<String> = others.iter().take(3).cloned().collect();
            if own > 0 {
                what.push(format!("{own} forge settings commit(s)"));
            }
            if others.len() > 3 {
                what.push(format!("{} more", others.len() - 3));
            }
            Some(format!("your main has {} commit(s) GitHub lacks ({}); forge leaves it alone. Upload them, and forge follows again", own + others.len(), what.join(", ")))
        }
        Some(local) => match crate::jobs::ignored_clashes(root, &local, &followed) {
            Err(e) => Some(format!("forge could not list the files GitHub adds: {e:#}")),
            Ok(c) if !c.is_empty() => Some(format!("a file GitHub adds clashes with your ignored file {}", c.join(", "))),
            Ok(_) => match checked_out_in(repo, base) {
                None => crate::store::git(root, &["update-ref", &format!("refs/heads/{base}"), &followed, &local]).map_or_else(|| Some(format!("forge could not move your {base}")), |_| None),
                Some(wt) if wt.canonicalize().ok() == root.canonicalize().ok() => {
                    let l = crate::jobs::checkout_lock(root);
                    let _held = l.lock().unwrap_or_else(|e| e.into_inner());
                    let busy = crate::store::git(root, &["rev-parse", "--absolute-git-dir"]).and_then(|d| crate::store::git_busy(Path::new(&d)));
                    if let Some(op) = busy {
                        Some(format!("your checkout is in the middle of a git operation ({op})"))
                    } else if crate::store::git(root, &["-c", "core.fsmonitor=false", "status", "--porcelain", "--untracked-files=no"]).is_none_or(|s| !s.is_empty()) {
                        Some(format!("your checkout of {base} has uncommitted changes"))
                    } else {
                        let out = Command::new("git").args(SAFE_GIT.iter().flat_map(|c| ["-c", c])).args(["merge", "--ff-only", "--quiet", &followed]).current_dir(root).output();
                        match out {
                            Ok(o) if o.status.success() => None,
                            Ok(o) => Some(format!("forge could not move your checkout of {base}: {}", String::from_utf8_lossy(&o.stderr).trim())),
                            Err(e) => Some(format!("forge could not move your checkout of {base}: {e}")),
                        }
                    }
                }
                Some(wt) => Some(format!("your {base} is checked out in {}; forge moves it only when it is checked out here or nowhere", wt.display())),
            },
        },
    };
    if load(repo).is_ok_and(|f| f.waiting.main != note) {
        set_waiting(repo, None, Some(note));
    }
}

/// Technical Plan §6: one question per open PR.
pub fn poll_prs(jobs: &Jobs, repo: &str, g: &Github) -> Result<()> {
    let f = load(repo)?;
    let Some(slug) = slug(repo)? else { return Ok(()) };
    for p in f.prs.iter().filter(|p| live(p)) {
        let (state, head, merge) = match pr_view(g, &slug, p.number) {
            Ok(v) => v,
            Err(e) => {
                eprintln!("release: could not ask GitHub about pull request #{} of {repo}: {e:#}", p.number);
                continue;
            }
        };
        let s = Step { job: Some(p.job.clone()), task: p.task.clone(), sha: Some(p.sha.clone()), branch: Some(p.branch.clone()), number: Some(p.number), ..Default::default() };
        match state.as_str() {
            "MERGED" => {
                let followed = rev(repo, &github_ref(&f.policy.base));
                let landed = merge.as_deref().zip(followed.as_deref()).is_some_and(|(m, fo)| is_ancestor(repo, m, fo));
                if !landed {
                    if p.state != "merged_on_github" {
                        with_ship(repo, |f| f.prs.iter_mut().filter(|x| x.number == p.number).for_each(|x| x.state = "merged_on_github".into()))?;
                        if p.task.is_some() {
                            let _ = crate::team::pr_merged_waiting(repo, &p.job, p.number);
                        }
                    }
                    continue;
                }
                let changed = head.as_deref().filter(|h| *h != p.sha).map(|h| format!("; changed on GitHub after forge verified it (head {})", short(h))).unwrap_or_default();
                let note = format!("pull request #{} merged on GitHub{changed}", p.number);
                // In this order, so the team's clean-up never discards the job (it would overwrite its review).
                let _ = jobs.set_review(&p.job, &format!("landed on GitHub (#{})", p.number));
                if let Some(j) = jobs.job(&p.job) {
                    if let (Some(wt), Some(br)) = (&j.worktree, &j.branch) {
                        crate::jobs::remove_worktree(repo, wt, br, false);
                    }
                }
                crate::jobs::drop_task_ref(Path::new(repo), &p.job);
                if p.task.is_some() {
                    let _ = crate::team::pr_landed(repo, &p.job, p.number, &note);
                }
                with_ship(repo, |f| {
                    f.prs.iter_mut().filter(|x| x.number == p.number).for_each(|x| {
                        x.state = "merged".into();
                        x.merged_head = head.clone();
                    });
                    record(f, Step { id: crate::auth::random_hex(6), at: now_secs(), kind: "landed".into(), ..s.clone() }, "done", &note);
                })?;
            }
            "CLOSED" => {
                let _ = jobs.set_review(&p.job, &format!("pr #{} closed", p.number));
                if p.task.is_some() {
                    let _ = crate::team::pr_closed(repo, &p.job, p.number);
                }
                with_ship(repo, |f| {
                    f.prs.iter_mut().filter(|x| x.number == p.number).for_each(|x| x.state = "closed".into());
                    record(f, Step { id: crate::auth::random_hex(6), at: now_secs(), kind: "closed".into(), ..s.clone() }, "done", &format!("pull request #{} was closed on GitHub without merging", p.number));
                })?;
            }
            _ => {}
        }
    }
    Ok(())
}

static LOOKS: std::sync::LazyLock<Mutex<HashMap<String, i64>>> = std::sync::LazyLock::new(Default::default);
static LOOKING: std::sync::LazyLock<Mutex<HashSet<String>>> = std::sync::LazyLock::new(Default::default);

fn look_soon(repo: &str) {
    LOOKS.lock().unwrap().remove(repo);
}

pub fn resume(repo: &str) -> Result<()> {
    with_ship(repo, |f| {
        if f.held.take().is_some() {
            record(f, step("resume"), "done", "the owner resumed shipping");
        }
    })?;
    look_soon(repo);
    Ok(())
}

/// The owner accepts GitHub's newer base: exactly `sha`, the commit the banner they saw was about.
pub fn accept_github(repo: &str, sha: &str) -> Result<()> {
    let f = load(repo)?;
    let base = f.policy.base.clone();
    {
        let l = lock(repo);
        let _held = l.lock().unwrap_or_else(|e| e.into_inner());
        let now = load(repo)?;
        if now.waiting.github_sha.as_deref() != Some(sha) {
            bail!("GitHub's {base} changed again since this page loaded: look at the new notice, then accept");
        }
        let old = rev(repo, &github_ref(&base)).ok_or_else(|| anyhow!("{NO_FOLLOWED}"))?;
        let fetched = rev(repo, sha).ok_or_else(|| anyhow!("forge has no copy of {}", short(sha)))?;
        if !is_ancestor(repo, &old, &fetched) {
            bail!("GitHub's {base} no longer contains forge's version {}: nothing was accepted", short(&old));
        }
        crate::store::git(Path::new(repo), &["update-ref", &github_ref(&base), &fetched, &old]).ok_or_else(|| anyhow!("could not record GitHub's {base}"))?;
        edit(repo, |f| {
            (f.waiting.github, f.waiting.github_sha) = (None, None);
            record(f, Step { sha: Some(fetched.clone()), ..step("accept") }, "done", &format!("the owner accepted GitHub's {base} at {}", short(&fetched)));
        })?;
    }
    if f.policy.level == "pr" {
        move_main(repo, &base);
    }
    look_soon(repo);
    Ok(())
}

/// What Accept changes (Technical Plan §4), while a GitHub change waits for it.
pub fn accept_preview(repo: &str) -> Option<String> {
    let f = load(repo).ok()?;
    f.waiting.github.as_ref()?;
    let (own, others) = local_only(repo, f.waiting.github_sha.as_deref()?, &f.policy.base);
    let n = own + others.len();
    Some(if n > 0 {
        format!("Your main has {n} commit(s) GitHub lacks, so GitHub's forge.json will not reach your main: forge keeps your forge.json and features.json, and uses GitHub's check scripts and linter configs.")
    } else {
        "GitHub's version becomes forge's base and your main moves to it: its forge.json, check scripts and linter configs take effect.".into()
    })
}

/// Called from the team loop every few seconds: looks at GitHub for each repository at pr or with open PRs, at most
/// once per poll interval and never twice at once, in a background task (nothing here waits for the network).
pub fn tick(jobs: &SharedJobs) {
    let g = Github::current();
    for repo in crate::store::list_repos() {
        let Ok(f) = load(&repo) else { continue };
        if f.policy.level != "pr" && !f.prs.iter().any(live) {
            continue;
        }
        let now = now_secs();
        if LOOKS.lock().unwrap().get(&repo).is_some_and(|t| now - t < g.poll_secs as i64) || !LOOKING.lock().unwrap().insert(repo.clone()) {
            continue;
        }
        LOOKS.lock().unwrap().insert(repo.clone(), now);
        let (j, g) = (jobs.clone(), g.clone());
        tokio::task::spawn_blocking(move || {
            let _ = std::panic::catch_unwind(std::panic::AssertUnwindSafe(|| {
                if let Err(e) = follow(&repo, &g) {
                    eprintln!("release: could not follow GitHub for {repo}: {e:#}");
                }
                if let Err(e) = poll_prs(&j, &repo, &g) {
                    eprintln!("release: could not ask GitHub about {repo}'s pull requests: {e:#}");
                }
            }));
            LOOKING.lock().unwrap().remove(&repo);
        });
    }
}

/// A throwaway FORGE_HOME, a "GitHub" folder with the bare repository `owner/sandbox.git`, the fake `gh`, and a main
/// checkout cloned from it whose origin is `https://github.com/owner/sandbox.git`.
#[cfg(test)]
pub(crate) mod fixture {
    use super::*;
    pub(crate) use crate::jobs::test_repo::{commit, git_in};
    use serde_json::json;

    pub(crate) struct Fx {
        pub home: tempfile::TempDir,
        pub github: PathBuf,
        pub repo: String,
        pub jobs: Jobs,
        _env: std::sync::MutexGuard<'static, ()>,
    }

    impl Drop for Fx {
        fn drop(&mut self) {
            Github::set_for_test(None);
            unsafe { std::env::remove_var("FORGE_CLI") };
        }
    }

    pub(crate) fn fake_gh() -> PathBuf {
        Path::new(env!("CARGO_MANIFEST_DIR")).join("../test/e2e/fake-gh.mjs")
    }

    /// None when the fence is not available (forge's own verification runs fenced), like jobs.rs's fence tests.
    pub(crate) fn new() -> Option<Fx> {
        if crate::sandbox::available().is_err() {
            return None;
        }
        let env = crate::store::ENV_LOCK.lock().unwrap_or_else(|e| e.into_inner());
        let home = tempfile::tempdir().unwrap();
        unsafe { std::env::set_var("FORGE_HOME", home.path()) };
        write_json(&home.path().join("app/settings.json"), &json!({ "neverShip": ["/nowhere/never"], "memoryFreeGB": 0.5 })).unwrap();
        let github = home.path().join("github");
        std::fs::create_dir_all(github.join("owner")).unwrap();
        let root = home.path().join("sandbox");
        std::fs::create_dir_all(&root).unwrap();
        crate::jobs::test_repo::init_main(&root);
        write_json(&root.join("forge.json"), &json!({ "version": 2, "checks": [], "verifiers": [], "method": { "gate": true, "requireVerification": true, "protectConfig": true, "sparks": false } })).unwrap();
        write_json(&root.join("features.json"), &json!({ "features": [] })).unwrap();
        std::fs::write(root.join("a.txt"), "one\n").unwrap();
        std::fs::write(root.join(".gitignore"), "db.sqlite\n.env\n").unwrap();
        git_in(&root, &["add", "-A"]);
        commit(&root, &["-qm", "init"]);
        git_in(home.path(), &["clone", "-q", "--bare", &root.to_string_lossy(), &github.join("owner/sandbox.git").to_string_lossy()]);
        git_in(&root, &["remote", "add", "origin", "https://github.com/owner/sandbox.git"]);
        let repo = root.to_string_lossy().into_owned();
        crate::store::set_repos(std::slice::from_ref(&repo)).unwrap();
        // The real CLI's matcher (review-tier); verify and gate pass and record the base they were given.
        let cli = home.path().join("forge-cli.sh");
        let bin = Path::new(env!("CARGO_MANIFEST_DIR")).join("../bin/forge.js");
        std::fs::write(&cli, format!("#!/bin/sh\ncase \"$1\" in\n review-tier) [ -f {h}/touches-fails ] && exit 1; exec node {bin} \"$@\";;\n verify) echo \"$FORGE_BASE\" >> {h}/base.log; exit 0;;\n *) exit 0;;\nesac\n", h = home.path().display(), bin = bin.display())).unwrap();
        Command::new("chmod").arg("+x").arg(&cli).status().unwrap();
        unsafe { std::env::set_var("FORGE_CLI", &cli) };
        Github::set_for_test(Some(Github { gh: fake_gh(), root: Some(github.clone()), poll_secs: 0 }));
        GIT_CALLS.lock().unwrap().clear();
        Some(Fx { home, github, repo, jobs: Jobs::default(), _env: env })
    }

    impl Fx {
        pub fn root(&self) -> &Path {
            Path::new(&self.repo)
        }
        pub fn g(&self) -> Github {
            Github::current()
        }
        pub fn bare(&self) -> PathBuf {
            self.github.join("owner/sandbox.git")
        }
        pub fn raise(&self) {
            set_policy(&self.repo, Ship { level: "pr".into(), ..Default::default() }, None).unwrap();
        }
        pub fn rev(&self, r: &str) -> Option<String> {
            rev(&self.repo, r)
        }
        pub fn on_github(&self, branch: &str) -> Option<String> {
            crate::store::git(&self.bare(), &["rev-parse", "-q", "--verify", &format!("refs/heads/{branch}")])
        }
        pub fn gh(&self, args: &[&str]) {
            let out = Command::new(fake_gh()).args(args).env("FORGE_TEST_GITHUB", &self.github).output().unwrap();
            assert!(out.status.success(), "fake gh {args:?}: {}", String::from_utf8_lossy(&out.stderr));
        }
        pub fn calls(&self) -> String {
            std::fs::read_to_string(self.github.join("calls.log")).unwrap_or_default()
        }
        /// A collaborator commits `files` on GitHub's main.
        pub fn github_commit(&self, files: &[(&str, &str)]) -> String {
            let dir = self.home.path().join(format!("collab-{}", crate::auth::random_hex(4)));
            git_in(self.home.path(), &["clone", "-q", &self.bare().to_string_lossy(), &dir.to_string_lossy()]);
            for (f, t) in files {
                std::fs::create_dir_all(dir.join(f).parent().unwrap()).unwrap();
                std::fs::write(dir.join(f), t).unwrap();
            }
            git_in(&dir, &["add", "-A", "-f"]);
            commit(&dir, &["-qm", "collaborator change"]);
            git_in(&dir, &["push", "-q", "origin", "HEAD:main"]);
            crate::store::git(&dir, &["rev-parse", "HEAD"]).unwrap()
        }
        /// A finished task whose verifier passed its HEAD.
        pub fn task(&self, job: &str, title: &str, files: &[(&str, &str)]) -> (String, String) {
            let (ws, id) = crate::jobs::test_repo::task_clone(&self.jobs, &self.repo, job, title, files);
            let sha = crate::store::git(Path::new(ws.worktree.as_deref().unwrap()), &["rev-parse", "HEAD"]).unwrap();
            self.jobs.set_verified(&id, Some(sha.clone()));
            (id, sha)
        }
        /// A team whose tasks are `(id, worker job, status, outside)`.
        pub fn team(&self, tasks: &[(&str, &str, &str, Option<&str>)]) {
            let _ = crate::team::create(&self.repo, "Ship small changes through pull requests.", crate::team::Models::default(), false);
            crate::team::with_team(&self.repo, |t| {
                t.tasks = tasks.iter().map(|(id, job, status, outside)| serde_json::from_value(json!({ "id": id, "title": format!("Task {id}"), "acceptance": ["it works"], "status": status, "created": 0, "workerJob": job, "jobs": [job], "outside": outside })).unwrap()).collect();
                Ok(())
            })
            .unwrap();
        }
        pub fn task_of(&self, id: &str) -> crate::team::Task {
            crate::team::load(&self.repo).unwrap().tasks.into_iter().find(|t| t.id == id).unwrap()
        }
        /// A forge settings commit on local main (bar-and-plumbing's forge_write).
        pub fn forge_commit(&self) {
            let mut cfg = read_json(&self.root().join("forge.json")).unwrap();
            cfg["retries"] = json!(cfg["retries"].as_u64().unwrap_or(0) + 1);
            crate::store::forge_write(self.root(), "forge.json", &crate::store::json_bytes(&cfg).unwrap(), "forge: retries saved").unwrap();
        }
    }
}

#[cfg(test)]
mod tests {
    use super::fixture::*;
    use super::*;
    use serde_json::json;

    fn err(r: Result<String>) -> String {
        format!("{:#}", r.unwrap_err())
    }

    #[test]
    fn the_raise_check_refuses_with_reasons_and_reports_the_rest() {
        let Some(fx) = new() else { return };
        let policy = Ship { level: "pr".into(), ..Default::default() };
        let problems = |p: &Ship| raise_check(&fx.repo, p).problems.join(" | ");
        let settings = fx.home.path().join("app/settings.json");
        write_json(&settings, &json!({ "neverShip": [] })).unwrap();
        assert!(problems(&policy).contains("never-ship list is empty"));
        write_json(&settings, &json!({ "neverShip": [fx.repo] })).unwrap();
        assert!(problems(&policy).contains("on your never-ship list"));
        write_json(&settings, &json!({ "neverShip": ["/nowhere/never"], "memoryFreeGB": 0.5 })).unwrap();
        let cfg = read_json(&fx.root().join("forge.json")).unwrap();
        let mut loose = cfg.clone();
        loose["method"]["gate"] = json!(false);
        write_json(&fx.root().join("forge.json"), &loose).unwrap();
        assert!(problems(&policy).contains("gate off"));
        write_json(&fx.root().join("forge.json"), &cfg).unwrap();
        git_in(fx.root(), &["remote", "set-url", "origin", "git@gitlab.com:owner/sandbox.git"]);
        assert!(problems(&policy).contains("not on GitHub"));
        git_in(fx.root(), &["remote", "set-url", "origin", "https://github.com/owner/sandbox.git"]);
        assert!(problems(&Ship { base: "nope".into(), ..policy.clone() }).contains("no branch nope"));
        assert!(set_policy(&fx.repo, Ship { base: "nope".into(), ..policy.clone() }, None).is_err());
        assert_eq!(load(&fx.repo).unwrap().policy.level, "local", "a refused raise saves nothing");

        fx.forge_commit();
        std::fs::write(fx.root().join("b.txt"), "owner\n").unwrap();
        git_in(fx.root(), &["add", "b.txt"]);
        commit(fx.root(), &["-qm", "owner work"]);
        fx.team(&[("T1", "1-agent", "working", None)]);
        let r = raise_check(&fx.repo, &policy);
        assert!(r.ok, "{:?}", r.problems);
        assert_eq!((r.slug.as_deref(), r.local_own, r.local_other_count, r.in_progress), (Some("owner/sandbox"), 1, 1, 1));
        assert!(r.local_other[0].ends_with("owner work"));
        fx.raise();
        let f = load(&fx.repo).unwrap();
        assert_eq!(f.log.last().unwrap().note, "set to Pull request");
        assert_eq!(fx.rev("refs/forge/github/main"), fx.on_github("main"), "followed is GitHub's main, not the owner's");
        assert!(set_policy(&fx.repo, Ship { base: "dev".into(), ..policy.clone() }, None).unwrap_err().to_string().contains("only while the project is at Local"));
        set_policy(&fx.repo, Ship::default(), None).unwrap();
        assert_eq!(load(&fx.repo).unwrap().log.last().unwrap().note, "set to Local");
    }

    #[test]
    fn a_project_without_github_gets_a_private_repository_once() {
        let Some(fx) = new() else { return };
        git_in(fx.root(), &["remote", "remove", "origin"]);
        fx.forge_commit();
        let policy = Ship { level: "pr".into(), ..Default::default() };
        let r = raise_check(&fx.repo, &policy);
        assert_eq!((r.create.as_deref(), r.commits, r.local_own), (Some("forge-e2e/sandbox"), 2, 1), "{:?}", r.problems);
        assert!(set_policy(&fx.repo, policy.clone(), None).unwrap_err().to_string().contains("confirm"));
        let ok = || Some(Confirm { slug: "forge-e2e/sandbox".into(), commits: 2 });
        assert!(set_policy(&fx.repo, policy.clone(), Some(Confirm { slug: "forge-e2e/other".into(), commits: 2 })).unwrap_err().to_string().contains("changed since you confirmed"));
        assert!(set_policy(&fx.repo, policy.clone(), Some(Confirm { slug: "forge-e2e/sandbox".into(), commits: 1 })).unwrap_err().to_string().contains("changed since you confirmed"), "main grew after the dialog");
        assert!(!fx.github.join("forge-e2e/sandbox.git").exists());
        // Forge stopped after creating it last time: it is used, not created again.
        fx.gh(&["repo", "create", "sandbox", "--private"]);
        set_policy(&fx.repo, policy.clone(), ok()).unwrap();
        assert_eq!(fx.calls().matches("repo create").count(), 1);
        assert_eq!(crate::store::git(fx.root(), &["remote", "get-url", "origin"]).as_deref(), Some("https://github.com/forge-e2e/sandbox.git"));
        let pushed = crate::store::git(&fx.github.join("forge-e2e/sandbox.git"), &["rev-parse", "main"]);
        assert_eq!(pushed, fx.rev("refs/heads/main"));
        assert_eq!(fx.rev("refs/forge/github/main"), pushed);

        // An existing public repository of that name is refused.
        set_policy(&fx.repo, Ship::default(), None).unwrap();
        git_in(fx.root(), &["remote", "remove", "origin"]);
        std::fs::write(fx.github.join("prs.json"), r#"{"repos": {"forge-e2e/sandbox": {"next": 1, "prs": [], "public": true}}}"#).unwrap();
        assert!(set_policy(&fx.repo, policy.clone(), ok()).unwrap_err().to_string().contains("public"));
        // A private repository of that name holding something else (no main): never uploaded into.
        std::fs::write(fx.github.join("prs.json"), r#"{"repos": {}}"#).unwrap();
        let other = fx.github.join("forge-e2e/sandbox.git");
        let main = crate::store::git(&other, &["rev-parse", "main"]).unwrap();
        git_in(&other, &["update-ref", "refs/heads/master", &main]);
        git_in(&other, &["update-ref", "-d", "refs/heads/main"]);
        assert!(set_policy(&fx.repo, policy, ok()).unwrap_err().to_string().contains("is not this project's"));
        assert_eq!(crate::store::git(&other, &["rev-parse", "-q", "--verify", "refs/heads/main"]), None);
    }

    #[test]
    fn a_task_ships_as_exactly_its_verified_commit_and_each_step_runs_once() {
        let Some(fx) = new() else { return };
        fx.raise();
        let main_before = fx.rev("refs/heads/main");
        let (id, sha) = fx.task("1795661000001-agent", "Add hello", &[("hello.txt", "hello\n")]);
        let branch = fx.jobs.job(&id).unwrap().branch.unwrap();
        let msg = fx.jobs.merge(&id, false, false).unwrap();
        assert!(msg.starts_with("opened pull request #1: https://github.com/owner/sandbox/pull/1"), "{msg}");
        assert_eq!(fx.on_github(&branch).as_deref(), Some(sha.as_str()));
        assert!(fx.calls().contains(&format!("pr create --repo owner/sandbox --head {branch} --base main")), "{}", fx.calls());
        assert_eq!(fx.jobs.job(&id).unwrap().review.as_deref(), Some("pr #1"));
        assert_eq!(fx.rev("refs/heads/main"), main_before, "the owner's main is not touched");
        assert_eq!(fx.jobs.merge(&id, false, false).unwrap(), msg);
        assert_eq!(fx.calls().matches("pr create").count(), 1);
        // Forge died after the push and the PR but before recording it: the branch is not pushed again, the PR adopted.
        with_ship(&fx.repo, |f| f.prs.clear()).unwrap();
        let pushes = load(&fx.repo).unwrap().log.iter().filter(|s| s.kind == "push").count();
        assert_eq!(fx.jobs.merge(&id, false, false).unwrap(), msg);
        let f = load(&fx.repo).unwrap();
        assert_eq!(f.log.iter().filter(|s| s.kind == "push").count(), pushes, "no second push");
        assert_eq!(f.log.last().unwrap().status, "adopted");
        assert_eq!(fx.calls().matches("pr create").count(), 1);
        assert_eq!(f.prs.len(), 1);
        let body = std::fs::read_to_string(fx.github.join("prs.json")).unwrap();
        assert!(body.contains(&sha) && body.contains("Add hello (forge)"), "a solo job's title and the verified sha: {body}");
        assert_eq!(f.prs[0].task, None);

        // Every git and gh argument list: never forced, never deleting, never mirroring; only forge's fetch is `+`.
        let calls = GIT_CALLS.lock().unwrap().clone();
        let gh: Vec<Vec<String>> = fx.calls().lines().map(|l| l.split(' ').map(String::from).collect()).collect();
        assert!(!calls.is_empty());
        for args in calls.iter().chain(gh.iter()) {
            for a in args {
                assert!(!["--force", "--force-with-lease", "--mirror", "--delete", "-f"].contains(&a.as_str()), "{args:?}");
                assert!(!a.starts_with('+') || a.contains(":refs/forge/github-fetched/"), "{args:?}");
            }
        }
    }

    #[test]
    fn refusals_wait_or_go_to_the_lead_and_never_merge_locally() {
        let Some(fx) = new() else { return };
        fx.raise();
        let main_before = fx.rev("refs/heads/main");
        let (id, _) = fx.task("1795661000002-agent", "Add hello", &[("hello.txt", "hello\n")]);
        let branch = fx.jobs.job(&id).unwrap().branch.unwrap();
        assert!(err(fx.jobs.merge(&id, true, true)).contains("forge pushes only verified work"));
        assert_eq!(fx.on_github(&branch), None);
        // GitHub already has the branch with another commit: never forced.
        let other = fx.github_commit(&[("other.txt", "x\n")]);
        git_in(&fx.bare(), &["update-ref", &format!("refs/heads/{branch}"), &other]);
        git_in(&fx.bare(), &["update-ref", "refs/heads/main", fx.rev("refs/forge/github/main").as_deref().unwrap()]);
        let e = err(fx.jobs.merge(&id, false, false));
        assert!(e.starts_with(LEAD_STUCK) && e.contains("never force-pushes"), "{e}");
        assert_eq!(fx.on_github(&branch).as_deref(), Some(other.as_str()));
        git_in(&fx.bare(), &["update-ref", "-d", &format!("refs/heads/{branch}")]);
        // gh failing to open the PR is a wait, not a refusal.
        let failing = fx.home.path().join("gh-fails.sh");
        std::fs::write(&failing, format!("#!/bin/sh\n[ \"$1 $2\" = \"pr create\" ] && {{ echo 'HTTP 502' >&2; exit 1; }}\nexec {} \"$@\"\n", fake_gh().display())).unwrap();
        Command::new("chmod").arg("+x").arg(&failing).status().unwrap();
        Github::set_for_test(Some(Github { gh: failing, ..fx.g() }));
        let e = err(fx.jobs.merge(&id, false, false));
        assert!(e.starts_with(MERGE_WAIT) && e.contains("HTTP 502"), "{e}");
        Github::set_for_test(Some(Github { gh: fake_gh(), ..fx.g() }));
        // Never-ship, then a loosened method: waits; the level stays pr and nothing merges locally.
        write_json(&fx.home.path().join("app/settings.json"), &json!({ "neverShip": [fx.repo], "memoryFreeGB": 0.5 })).unwrap();
        assert!(err(fx.jobs.merge(&id, false, false)).starts_with(MERGE_WAIT));
        write_json(&fx.home.path().join("app/settings.json"), &json!({ "neverShip": ["/nowhere/never"], "memoryFreeGB": 0.5 })).unwrap();
        let mut cfg = read_json(&fx.root().join("forge.json")).unwrap();
        cfg["method"]["gate"] = json!(false);
        write_json(&fx.root().join("forge.json"), &cfg).unwrap();
        let e = err(fx.jobs.merge(&id, false, false));
        assert!(e.starts_with(MERGE_WAIT) && e.contains("gate off"), "{e}");
        let f = load(&fx.repo).unwrap();
        assert_eq!((f.policy.level.as_str(), f.held.is_some()), ("pr", true));
        assert_eq!(fx.rev("refs/heads/main"), main_before);
        cfg["method"]["gate"] = json!(true);
        write_json(&fx.root().join("forge.json"), &cfg).unwrap();
        assert!(err(fx.jobs.merge(&id, false, false)).starts_with(MERGE_WAIT), "held until the owner resumes");
        resume(&fx.repo).unwrap();
        assert!(fx.jobs.merge(&id, false, false).unwrap().starts_with(PR_OPEN));
        assert_eq!(fx.rev("refs/heads/main"), main_before);
    }

    #[test]
    fn the_ask_list_and_outside_text_wait_for_ship_it_before_anything_runs() {
        let Some(fx) = new() else { return };
        fx.raise();
        let (id, _) = fx.task("1795661000003-agent", "Add the CI workflow", &[(".github/workflows/ci.yml", "on: push\n")]);
        let branch = fx.jobs.job(&id).unwrap().branch.unwrap();
        let e = err(fx.jobs.merge(&id, false, false));
        assert_eq!(e, "waits for your Ship it: touches .github/workflows/ci.yml");
        assert_eq!(fx.on_github(&branch), None);
        assert!(!fx.home.path().join("base.log").exists(), "nothing verified before the owner says so");
        assert!(fx.jobs.merge(&id, false, true).unwrap().starts_with(PR_OPEN), "the owner's Ship it");

        set_policy(&fx.repo, Ship { level: "pr".into(), ask: vec![], outside_text_level: "local".into(), ..Default::default() }, None).unwrap();
        let (cfg_job, _) = fx.task("1795661000004-agent", "Tune forge", &[("forge.json", "{\"version\": 2, \"checks\": [], \"verifiers\": [], \"x\": 1}\n")]);
        assert!(err(fx.jobs.merge(&cfg_job, false, false)).contains("touches forge.json"), "owner-owned files ask with an empty list");
        let (outside, _) = fx.task("1795661000005-agent", "Fix issue 12", &[("fix.txt", "x\n")]);
        fx.team(&[("T1", &outside, "merging", Some("GitHub issues #12"))]);
        assert_eq!(err(fx.jobs.merge(&outside, false, false)), "waits for your Ship it: planned from outside text (GitHub issues #12)");
        let (plain, _) = fx.task("1795661000006-agent", "Plain change", &[("plain.txt", "x\n")]);
        std::fs::write(fx.home.path().join("touches-fails"), "").unwrap();
        assert!(err(fx.jobs.merge(&plain, false, false)).contains("could not list"), "a failing matcher asks");
        std::fs::remove_file(fx.home.path().join("touches-fails")).unwrap();
        set_policy(&fx.repo, Ship { level: "pr".into(), ..Default::default() }, None).unwrap();
        let (dotted, _) = fx.task("1795661000020-agent", "Hidden workflow", &[(".github/workflows/.ci.yml", "on: push\n")]);
        assert_eq!(err(fx.jobs.merge(&dotted, false, false)), "waits for your Ship it: touches .github/workflows/.ci.yml", "a dot-named workflow asks too");
    }

    #[test]
    fn a_change_carrying_local_commits_goes_back_to_the_lead_and_secrets_back_to_the_worker() {
        let Some(fx) = new() else { return };
        fx.raise();
        std::fs::write(fx.root().join("b.txt"), "owner\n").unwrap();
        git_in(fx.root(), &["add", "b.txt"]);
        commit(fx.root(), &["-qm", "owner work"]);
        let (ws, id) = crate::jobs::test_repo::task_clone(&fx.jobs, &fx.repo, "1795661000007-agent", "Pulls main", &[("w.txt", "w\n")]);
        let wt = PathBuf::from(ws.worktree.unwrap());
        git_in(&wt, &["fetch", "-q", &fx.repo, "refs/heads/main"]);
        git_in(&wt, &["-c", "user.email=t@t", "-c", "user.name=t", "merge", "-q", "--no-edit", "FETCH_HEAD"]);
        fx.jobs.set_verified(&id, crate::store::git(&wt, &["rev-parse", "HEAD"]));
        let e = err(fx.jobs.merge(&id, false, false));
        assert!(e.starts_with(LEAD_STUCK) && e.contains("commits from this machine's main"), "{e}");
        assert_eq!(fx.on_github(fx.jobs.job(&id).unwrap().branch.as_deref().unwrap()), None);

        std::fs::write(fx.root().join(".env"), "STRIPE_KEY=sk_live_12345678\nSHORT=abc123\n").unwrap();
        let (leak, _) = fx.task("1795661000008-agent", "Leaks", &[("conf.txt", "key = sk_live_12345678\n")]);
        let (short, _) = fx.task("1795661000009-agent", "Short value", &[("conf.txt", "abc123\n")]);
        let (ws2, gone) = crate::jobs::test_repo::task_clone(&fx.jobs, &fx.repo, "1795661000010-agent", "Added then removed", &[("conf.txt", "sk_live_12345678\n")]);
        let wt2 = PathBuf::from(ws2.worktree.unwrap());
        std::fs::write(wt2.join("conf.txt"), "clean, longer\n").unwrap();
        commit(&wt2, &["-qam", "remove"]);
        fx.jobs.set_verified(&gone, crate::store::git(&wt2, &["rev-parse", "HEAD"]));
        let (titled, _) = fx.task("1795661000011-agent", "Titled", &[("t.txt", "x\n")]);
        fx.team(&[("T1", &leak, "merging", None), ("T2", &short, "merging", None), ("T3", &gone, "merging", None), ("T4", &titled, "merging", None)]);
        crate::team::with_team(&fx.repo, |t| {
            t.keys = serde_json::from_value(json!([{ "name": "STRIPE_KEY", "file": ".env", "asked": 0 }, { "name": "SHORT", "file": ".env", "asked": 0 }])).unwrap();
            t.tasks[3].title = "Use sk_live_12345678".into();
            Ok(())
        })
        .unwrap();
        for job in [&leak, &gone, &titled] {
            let r = fx.jobs.merge(job, false, false).unwrap_err().downcast::<crate::jobs::Refused>().unwrap();
            assert!(r.text.contains("the key STRIPE_KEY from .env") && !r.text.contains("sk_live"), "{}", r.text);
            assert_eq!(r.other_problems, 1);
        }
        assert!(fx.jobs.merge(&short, false, false).unwrap().starts_with(PR_OPEN), "values under 8 characters are not searched");
    }

    #[test]
    fn forge_follows_github_lands_merged_tasks_and_moves_main_only_forward() {
        let Some(fx) = new() else { return };
        fx.raise();
        let (id, _) = fx.task("1795661000012-agent", "Add hello", &[("hello.txt", "hello\n")]);
        fx.team(&[("T1", &id, "merging", None)]);
        fx.jobs.merge(&id, false, false).unwrap();
        crate::team::with_team(&fx.repo, |t| {
            t.tasks[0].status = crate::team::TaskStatus::Review;
            t.tasks[0].pr = Some(1);
            Ok(())
        })
        .unwrap();
        fx.gh(&["pr", "merge", "1", "--repo", "owner/sandbox", "--squash"]);
        follow(&fx.repo, &fx.g()).unwrap();
        assert_eq!(fx.rev("refs/forge/github/main"), fx.on_github("main"));
        assert_eq!(fx.rev("refs/heads/main"), fx.on_github("main"), "checked out and clean: fast-forwarded");
        assert!(fx.root().join("hello.txt").exists());
        poll_prs(&fx.jobs, &fx.repo, &fx.g()).unwrap();
        let t = fx.task_of("T1");
        assert_eq!((t.status, t.pr), (crate::team::TaskStatus::Done, None));
        let job = fx.jobs.job(&id).unwrap();
        assert_eq!(job.review.as_deref(), Some("landed on GitHub (#1)"));
        assert!(!Path::new(job.worktree.as_deref().unwrap()).exists(), "its clone is removed");
        assert!(fx.rev(&format!("refs/forge/kept/{id}")).is_none());
        assert!(err(fx.jobs.merge(&id, false, false)).contains("already"), "a landed task never ships again");

        // A tracked change in the owner's checkout: main does not move.
        fx.github_commit(&[("c.txt", "c\n")]);
        std::fs::write(fx.root().join("a.txt"), "owner edit, longer\n").unwrap();
        follow(&fx.repo, &fx.g()).unwrap();
        assert_ne!(fx.rev("refs/heads/main"), fx.rev("refs/forge/github/main"));
        assert!(load(&fx.repo).unwrap().waiting.main.unwrap().contains("uncommitted changes"));
        git_in(fx.root(), &["checkout", "-q", "a.txt"]);
        // Main checked out nowhere: moved by update-ref.
        git_in(fx.root(), &["checkout", "-q", "-b", "side"]);
        follow(&fx.repo, &fx.g()).unwrap();
        assert_eq!(fx.rev("refs/heads/main"), fx.rev("refs/forge/github/main"));
        assert_eq!(load(&fx.repo).unwrap().waiting.main, None);
        git_in(fx.root(), &["checkout", "-q", "main"]);
        // GitHub adds a file where the owner keeps an ignored one: nothing moves, the file stays.
        std::fs::write(fx.root().join("db.sqlite"), "local data").unwrap();
        fx.github_commit(&[("db.sqlite", "from github")]);
        follow(&fx.repo, &fx.g()).unwrap();
        assert!(load(&fx.repo).unwrap().waiting.main.unwrap().contains("db.sqlite"));
        assert_eq!(std::fs::read_to_string(fx.root().join("db.sqlite")).unwrap(), "local data");
        std::fs::remove_file(fx.root().join("db.sqlite")).unwrap();
        // A forge settings commit on local main: followed advances, main stays.
        follow(&fx.repo, &fx.g()).unwrap();
        fx.forge_commit();
        fx.github_commit(&[("d.txt", "d\n")]);
        follow(&fx.repo, &fx.g()).unwrap();
        assert_eq!(fx.rev("refs/forge/github/main"), fx.on_github("main"));
        let w = load(&fx.repo).unwrap().waiting.main.unwrap();
        assert!(w.contains("1 commit(s) GitHub lacks"), "{w}");
        assert_eq!(crate::plumbing::key(&fx.repo).unwrap().main, fx.rev("refs/forge/github/main").unwrap(), "main checks run on followed");

        // A task built now starts from followed and is compared with it, though local main is elsewhere.
        let (next, _) = fx.task("1795661000013-agent", "Next", &[("n.txt", "n\n")]);
        let wt = fx.jobs.job(&next).unwrap().worktree.unwrap();
        assert_eq!(crate::store::git(Path::new(&wt), &["rev-parse", "HEAD~1"]), fx.rev("refs/forge/github/main"));
        assert_eq!(crate::store::git(Path::new(&wt), &["rev-parse", "refs/remotes/origin/main"]), fx.rev("refs/forge/github/main"), "the clone's origin/main is GitHub's");
        assert_eq!(trusted_base(&fx.repo, "HEAD").unwrap(), "refs/forge/github/main");
        fx.jobs.merge(&next, false, false).unwrap();
        let bases = std::fs::read_to_string(fx.home.path().join("base.log")).unwrap();
        assert_eq!(bases.lines().last(), fx.rev("refs/forge/github/main").as_deref(), "FORGE_BASE is followed");
        git_in(fx.root(), &["update-ref", "-d", "refs/forge/github/main"]);
        assert!(trusted_base(&fx.repo, "HEAD").is_err());
    }

    #[test]
    fn a_settings_change_on_github_waits_for_accept_and_a_rewrite_holds() {
        let Some(fx) = new() else { return };
        fx.raise();
        let old = fx.rev("refs/forge/github/main");
        let (id, _) = fx.task("1795661000014-agent", "Add hello", &[("hello.txt", "hello\n")]);
        fx.team(&[("T1", &id, "merging", None)]);
        fx.jobs.merge(&id, false, false).unwrap();
        crate::team::with_team(&fx.repo, |t| {
            t.tasks[0].status = crate::team::TaskStatus::Review;
            t.tasks[0].pr = Some(1);
            Ok(())
        })
        .unwrap();
        fx.github_commit(&[(".forge/checks/x.sh", "exit 0\n")]);
        fx.gh(&["pr", "merge", "1", "--repo", "owner/sandbox", "--merge"]);
        follow(&fx.repo, &fx.g()).unwrap();
        let f = load(&fx.repo).unwrap();
        assert_eq!(fx.rev("refs/forge/github/main"), old, "not accepted");
        assert!(f.waiting.github.as_deref().unwrap().contains(".forge/checks/x.sh") && f.held.is_none());
        poll_prs(&fx.jobs, &fx.repo, &fx.g()).unwrap();
        let t = fx.task_of("T1");
        assert_eq!((t.status, t.pr), (crate::team::TaskStatus::Review, Some(1)));
        assert!(t.note.unwrap().contains("counts once you accept"));
        assert_eq!(load(&fx.repo).unwrap().prs[0].state, "merged_on_github");
        let (next, _) = fx.task("1795661000015-agent", "Next", &[("n.txt", "n\n")]);
        let wt = fx.jobs.job(&next).unwrap().worktree.unwrap();
        assert_eq!(crate::store::git(Path::new(&wt), &["rev-parse", "HEAD~1"]), old, "new work starts from the old followed");

        fx.forge_commit();
        assert!(accept_preview(&fx.repo).unwrap().contains("keeps your forge.json"));
        let seen = load(&fx.repo).unwrap().waiting.github_sha.unwrap();
        assert_eq!(Some(seen.as_str()), fx.on_github("main").as_deref());
        assert!(accept_github(&fx.repo, old.as_deref().unwrap()).is_err(), "only the commit the owner saw is accepted");
        accept_github(&fx.repo, &seen).unwrap();
        assert_eq!(fx.rev("refs/forge/github/main"), fx.on_github("main"));
        assert_eq!(load(&fx.repo).unwrap().waiting.github, None);
        assert_ne!(fx.rev("refs/heads/main"), fx.on_github("main"), "main with a forge commit stays");
        poll_prs(&fx.jobs, &fx.repo, &fx.g()).unwrap();
        assert_eq!(fx.task_of("T1").status, crate::team::TaskStatus::Done);

        // Rewritten history: hold; followed and main untouched; a ship waits.
        let (main, followed) = (fx.rev("refs/heads/main"), fx.rev("refs/forge/github/main"));
        git_in(&fx.bare(), &["update-ref", "refs/heads/main", old.as_deref().unwrap()]);
        follow(&fx.repo, &fx.g()).unwrap();
        assert!(load(&fx.repo).unwrap().held.unwrap().contains("rewritten"));
        assert_eq!((fx.rev("refs/heads/main"), fx.rev("refs/forge/github/main")), (main, followed));
        assert!(err(fx.jobs.merge(&next, false, false)).starts_with(MERGE_WAIT));
    }

    #[test]
    fn closed_and_changed_prs_and_prs_after_going_back_to_local() {
        let Some(fx) = new() else { return };
        fx.raise();
        let (a, _) = fx.task("1795661000016-agent", "First", &[("a1.txt", "1\n")]);
        let (b, _) = fx.task("1795661000017-agent", "Second", &[("b1.txt", "1\n")]);
        fx.team(&[("T1", &a, "merging", None), ("T2", &b, "merging", None)]);
        fx.jobs.merge(&a, false, false).unwrap();
        fx.jobs.merge(&b, false, false).unwrap();
        crate::team::with_team(&fx.repo, |t| {
            for (i, x) in t.tasks.iter_mut().enumerate() {
                x.status = crate::team::TaskStatus::Review;
                x.pr = Some(i as u64 + 1);
            }
            Ok(())
        })
        .unwrap();
        fx.gh(&["pr", "close", "2", "--repo", "owner/sandbox"]);
        // Someone adds a commit to forge's branch before merging.
        let branch = fx.jobs.job(&a).unwrap().branch.unwrap();
        let dir = fx.home.path().join("extra");
        git_in(fx.home.path(), &["clone", "-q", "-b", &branch, &fx.bare().to_string_lossy(), &dir.to_string_lossy()]);
        std::fs::write(dir.join("extra.txt"), "x\n").unwrap();
        git_in(&dir, &["add", "-A"]);
        commit(&dir, &["-qm", "extra"]);
        git_in(&dir, &["push", "-q", "origin", &format!("HEAD:{branch}")]);
        set_policy(&fx.repo, Ship::default(), None).unwrap();
        let main_before = fx.rev("refs/heads/main");
        fx.gh(&["pr", "merge", "1", "--repo", "owner/sandbox", "--squash"]);
        follow(&fx.repo, &fx.g()).unwrap();
        poll_prs(&fx.jobs, &fx.repo, &fx.g()).unwrap();
        assert_eq!(fx.task_of("T1").status, crate::team::TaskStatus::Done, "a PR open when the level went back to local still lands");
        assert_eq!(fx.rev("refs/heads/main"), main_before, "at local forge no longer moves main");
        assert!(load(&fx.repo).unwrap().log.iter().any(|s| s.kind == "landed" && s.note.contains("changed on GitHub after forge verified it")));
        let t2 = fx.task_of("T2");
        assert_eq!((t2.status, t2.awaiting_lead), (crate::team::TaskStatus::Blocked, true));
        assert!(t2.note.unwrap().contains("closed on GitHub without merging"));
        assert_eq!(fx.jobs.job(&b).unwrap().review.as_deref(), Some("pr #2 closed"));
    }

    #[test]
    fn an_unreadable_ship_file_stops_shipping_and_never_falls_back() {
        let Some(fx) = new() else { return };
        let (id, _) = fx.task("1795661000018-agent", "Work", &[("w.txt", "w\n")]);
        let main_before = fx.rev("refs/heads/main");
        std::fs::create_dir_all(file(&fx.repo).parent().unwrap()).unwrap();
        std::fs::write(file(&fx.repo), "{ broken").unwrap();
        assert!(shipping(&fx.repo).is_err());
        assert!(err(fx.jobs.merge(&id, false, false)).starts_with(MERGE_WAIT));
        assert_eq!(fx.rev("refs/heads/main"), main_before);
        assert!(crate::jobs::plan_worktree(&fx.repo, "1795661000019-agent", "x").is_err());
        assert!(set_policy(&fx.repo, Ship::default(), None).is_err());
        assert_eq!(std::fs::read_to_string(file(&fx.repo)).unwrap(), "{ broken", "never overwritten");
    }

    #[test]
    fn above_local_no_agent_writes_in_place_and_forge_never_writes_github_owned_settings() {
        let Some(fx) = new() else { return };
        fx.raise();
        write_json(&fx.home.path().join("app/settings.json"), &json!({ "neverShip": ["/nowhere/never"], "memoryFreeGB": 0.5, "isolation": "inplace" })).unwrap();
        let jobs: SharedJobs = Arc::new(Jobs::default());
        for kind in ["agent", "rule"] {
            let e = jobs.start_agent(&fx.repo, kind, "Write in place", None, None, crate::jobs::AgentSpec::default(), |_| String::new()).unwrap_err();
            assert_eq!(e.to_string(), INPLACE_REFUSAL, "{kind}");
        }
        // The rule and gate switches, presets and init jobs write files that come from GitHub above local.
        assert_eq!(crate::from_github(&fx.repo).unwrap_err().to_string(), SETTINGS_REFUSAL);
        set_policy(&fx.repo, Ship::default(), None).unwrap();
        assert!(crate::from_github(&fx.repo).is_ok());
    }

    /// A commit only a reflog of the main checkout still holds is this machine's: never published.
    #[test]
    fn a_commit_only_a_reflog_holds_is_never_pushed() {
        let Some(fx) = new() else { return };
        fx.raise();
        git_in(fx.root(), &["checkout", "-q", "-b", "scratch"]);
        std::fs::write(fx.root().join("private.txt"), "mine\n").unwrap();
        git_in(fx.root(), &["add", "private.txt"]);
        commit(fx.root(), &["-qm", "private work"]);
        let private = fx.rev("HEAD").unwrap();
        git_in(fx.root(), &["checkout", "-q", "main"]);
        git_in(fx.root(), &["branch", "-q", "-D", "scratch"]);
        let (ws, id) = crate::jobs::test_repo::task_clone(&fx.jobs, &fx.repo, "1795661000021-agent", "Carries it", &[("w.txt", "w\n")]);
        let wt = PathBuf::from(ws.worktree.unwrap());
        git_in(&wt, &["fetch", "-q", &fx.repo, &private]);
        git_in(&wt, &["-c", "user.email=t@t", "-c", "user.name=t", "merge", "-q", "--no-edit", "FETCH_HEAD"]);
        fx.jobs.set_verified(&id, crate::store::git(&wt, &["rev-parse", "HEAD"]));
        let e = err(fx.jobs.merge(&id, false, false));
        assert!(e.starts_with(LEAD_STUCK) && e.contains(short(&private)), "{e}");
    }

    #[test]
    fn ignored_files_env_values_merge_diffs_and_messages_never_reach_github() {
        let Some(fx) = new() else { return };
        fx.raise();
        // The owner's own git config must not hide added lines from the search.
        git_in(fx.root(), &["config", "color.ui", "always"]);
        std::fs::write(fx.root().join(".env"), "DATABASE_URL=postgres://u:hunter2secret@h/db\n").unwrap();
        std::fs::write(fx.root().join(".git/info/exclude"), "local.cfg\n").unwrap();
        let refused = |job: &str| fx.jobs.merge(job, false, false).unwrap_err().downcast::<crate::jobs::Refused>().map(|r| r.text).unwrap_or_else(|e| format!("not refused: {e:#}"));
        let (excluded, _) = fx.task("1795661000022-agent", "Commits a local file", &[("local.cfg", "x\n")]);
        assert!(refused(&excluded).contains("keeps out of git: local.cfg"));
        let (ws, env) = crate::jobs::test_repo::task_clone(&fx.jobs, &fx.repo, "1795661000023-agent", "Commits the env file", &[("w.txt", "w\n")]);
        let wt = PathBuf::from(ws.worktree.unwrap());
        git_in(&wt, &["add", "-f", ".env"]);
        commit(&wt, &["-qm", "env"]);
        fx.jobs.set_verified(&env, crate::store::git(&wt, &["rev-parse", "HEAD"]));
        assert!(refused(&env).contains("keeps out of git: .env"));
        // No team, no Keys panel: the env file's values are searched anyway, in diffs and in messages.
        let (leak, _) = fx.task("1795661000024-agent", "Leaks a value", &[("conf.txt", "url = postgres://u:hunter2secret@h/db\n")]);
        let text = refused(&leak);
        assert!(text.contains("DATABASE_URL from .env") && !text.contains("hunter2"), "{text}");
        let (ws, msg) = crate::jobs::test_repo::task_clone(&fx.jobs, &fx.repo, "1795661000025-agent", "Says it", &[("m.txt", "m\n")]);
        let wt = PathBuf::from(ws.worktree.unwrap());
        std::fs::write(wt.join("m.txt"), "m, longer\n").unwrap();
        commit(&wt, &["-qam", "connect with postgres://u:hunter2secret@h/db"]);
        fx.jobs.set_verified(&msg, crate::store::git(&wt, &["rev-parse", "HEAD"]));
        assert!(refused(&msg).contains("DATABASE_URL from .env"), "a commit message");
        // The value only in a merge commit's own change.
        let (ws, merged) = crate::jobs::test_repo::task_clone(&fx.jobs, &fx.repo, "1795661000026-agent", "Merges", &[("a.txt", "task\n")]);
        let wt = PathBuf::from(ws.worktree.unwrap());
        git_in(&wt, &["checkout", "-q", "-b", "side", "HEAD~1"]);
        std::fs::write(wt.join("b.txt"), "side\n").unwrap();
        git_in(&wt, &["add", "b.txt"]);
        commit(&wt, &["-qm", "side"]);
        git_in(&wt, &["checkout", "-q", "-"]);
        git_in(&wt, &["-c", "user.email=t@t", "-c", "user.name=t", "merge", "-q", "--no-commit", "side"]);
        std::fs::write(wt.join("b.txt"), "side postgres://u:hunter2secret@h/db\n").unwrap();
        git_in(&wt, &["add", "b.txt"]);
        commit(&wt, &["-qm", "merge side"]);
        fx.jobs.set_verified(&merged, crate::store::git(&wt, &["rev-parse", "HEAD"]));
        assert!(refused(&merged).contains("DATABASE_URL from .env"), "a merge commit's own change");
    }

    #[test]
    fn features_json_from_github_waits_for_accept_and_ship_it_names_its_commit() {
        let Some(fx) = new() else { return };
        fx.raise();
        let old = fx.rev("refs/forge/github/main");
        fx.github_commit(&[("features.json", "{\"features\": [{\"id\": \"x\", \"path\": null}]}\n")]);
        follow(&fx.repo, &fx.g()).unwrap();
        assert_eq!(fx.rev("refs/forge/github/main"), old, "a features change on GitHub is not accepted unseen");
        assert!(load(&fx.repo).unwrap().waiting.github.unwrap().contains("features.json"));

        let (id, sha) = fx.task("1795661000027-agent", "Shown", &[("s.txt", "s\n")]);
        let job = fx.jobs.job(&id).unwrap();
        assert!(shown_commit_matches(&job, Some(&sha)).is_ok());
        assert!(shown_commit_matches(&job, Some(&"0".repeat(40))).unwrap_err().to_string().contains("changed since this page showed it"));
        assert!(shown_commit_matches(&job, None).is_err());
    }

    #[test]
    fn the_never_ship_list_names_the_github_address_forge_pushes_to() {
        let Some(fx) = new() else { return };
        git_in(fx.root(), &["remote", "set-url", "origin", "https://github.com/owner/sandbox/extra.git"]);
        write_json(&fx.home.path().join("app/settings.json"), &json!({ "neverShip": ["https://github.com/owner/sandbox"], "memoryFreeGB": 0.5 })).unwrap();
        assert!(raise_check(&fx.repo, &Ship { level: "pr".into(), ..Default::default() }).problems.join(" ").contains("never-ship"));
        assert_eq!(without_userinfo("https://user:tok3n@gitlab.com/o/r.git"), "https://gitlab.com/o/r.git");
        assert_eq!(without_userinfo("git@gitlab.com:o/r.git"), "git@gitlab.com:o/r.git");
        git_in(fx.root(), &["remote", "set-url", "origin", "https://user:tok3n@gitlab.com/o/r.git"]);
        assert!(!raise_check(&fx.repo, &Ship::default()).problems.join(" ").contains("tok3n"));
    }

    #[test]
    fn the_owners_global_git_config_never_shapes_a_release_step() {
        let Some(fx) = new() else { return };
        fx.raise();
        let cfg = fx.home.path().join("owner.gitconfig");
        std::fs::write(&cfg, "[url \"/nowhere/\"]\n\tinsteadOf = https://github.com/owner/\n[push]\n\tfollowTags = true\n").unwrap();
        unsafe { std::env::set_var("GIT_CONFIG_GLOBAL", &cfg) };
        fx.github_commit(&[("c.txt", "c\n")]);
        let followed = follow(&fx.repo, &fx.g());
        unsafe { std::env::remove_var("GIT_CONFIG_GLOBAL") };
        followed.unwrap();
        assert_eq!(fx.rev("refs/forge/github/main"), fx.on_github("main"));
    }

    #[test]
    fn a_test_forge_without_its_stand_in_never_reaches_real_github() {
        let _env = crate::store::ENV_LOCK.lock().unwrap_or_else(|e| e.into_inner());
        let vars = ["FORGE_TEST_RUNTIME", "FORGE_TEST_GH", "FORGE_TEST_GITHUB", "FORGE_REAL_GITHUB"];
        let set = |v: &[(&str, &str)]| {
            for k in vars {
                unsafe { std::env::remove_var(k) };
            }
            for (k, x) in v {
                unsafe { std::env::set_var(k, x) };
            }
            Github::from_env()
        };
        let g = set(&[("FORGE_TEST_RUNTIME", "1")]);
        assert!(g.gh != Path::new("gh") && g.root.is_some(), "{g:?}");
        let g = set(&[("FORGE_TEST_RUNTIME", "1"), ("FORGE_TEST_GH", "/x/gh")]);
        assert!(g.gh != Path::new("/x/gh") && g.root.as_deref() != None, "both are needed: {g:?}");
        let g = set(&[("FORGE_TEST_RUNTIME", "1"), ("FORGE_TEST_GH", "/x/gh"), ("FORGE_TEST_GITHUB", "/x/github")]);
        assert_eq!((g.gh.as_path(), g.root.as_deref()), (Path::new("/x/gh"), Some(Path::new("/x/github"))));
        let g = set(&[("FORGE_TEST_RUNTIME", "1"), ("FORGE_REAL_GITHUB", "1")]);
        assert_eq!((g.gh.as_path(), g.root.as_deref(), g.poll_secs), (Path::new("gh"), None, 5), "the manual run says so explicitly");
        let g = set(&[]);
        assert_eq!((g.gh.as_path(), g.poll_secs), (Path::new("gh"), 60));
        set(&[]);
    }

    #[test]
    fn ship_file_writers_never_lose_each_others_updates() {
        let _env = crate::store::ENV_LOCK.lock().unwrap_or_else(|e| e.into_inner());
        let home = tempfile::tempdir().unwrap();
        unsafe { std::env::set_var("FORGE_HOME", home.path()) };
        std::thread::scope(|s| {
            for n in 0..2u64 {
                s.spawn(move || {
                    for i in 0..20 {
                        with_ship("/r", |f| f.prs.push(Pr { number: n * 100 + i, state: "open".into(), ..Default::default() })).unwrap();
                    }
                });
            }
        });
        assert_eq!(load("/r").unwrap().prs.len(), 40);
        let id = step_started("/r", step("push")).unwrap();
        with_ship("/r", |f| f.log.clear()).unwrap();
        step_end("/r", &id, "done", "late");
        assert!(load("/r").unwrap().log.is_empty(), "a trimmed step is not brought back");
        for _ in 0..310 {
            with_ship("/r", |f| f.log.push(step("follow"))).unwrap();
        }
        assert_eq!(load("/r").unwrap().log.len(), 300);
    }
}
