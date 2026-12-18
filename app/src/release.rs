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

/// The owner's ship policy for one repository. Unknown keys are refused (C3 adds `deploys`).
#[derive(Clone, Debug, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase", deny_unknown_fields, default)]
pub struct Ship {
    /// "local" | "pr" | "main" (C2b: land on GitHub's base after CI)
    pub level: String,
    pub base: String,
    pub ask: Vec<String>,
    pub outside_text_level: String,
    /// Written only when it differs from the default, so a ship file at defaults stays readable by the C2a binary.
    #[serde(skip_serializing_if = "Ci::is_default")]
    pub ci: Ci,
    /// C3's deploy lines; written only when there are some, so the C2b binary can still read the file.
    #[serde(skip_serializing_if = "Vec::is_empty")]
    pub deploys: Vec<Deploy>,
}

impl Default for Ship {
    fn default() -> Self {
        Ship { level: "local".into(), base: "main".into(), ask: DEFAULT_ASK.iter().map(|s| s.to_string()).collect(), outside_text_level: "pr".into(), ci: Ci::default(), deploys: vec![] }
    }
}

/// C2b's CI policy: wait for CI or not, and the checks that must pass (empty: every check that runs).
#[derive(Clone, Debug, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase", deny_unknown_fields, default)]
pub struct Ci {
    pub wait: bool,
    pub required: Vec<String>,
}

impl Default for Ci {
    fn default() -> Self {
        Ci { wait: true, required: vec![] }
    }
}

impl Ci {
    fn is_default(&self) -> bool {
        *self == Ci::default()
    }
}

/// "pr" or "main": forge ships through GitHub.
pub fn above(level: &str) -> bool {
    level != "local"
}

const CI_TIMEOUT_SECS: i64 = 3600;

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
    /// Level main only: "" | "pending" | "green" | "reship" | "rework" | "owner" | "stop".
    #[serde(default)]
    pub ci: String,
    /// When forge pushed the commit CI is awaited for (a rerun restarts it).
    #[serde(default)]
    pub ci_since: i64,
    /// Every-check mode: when CI was first seen green (it must hold for a second look).
    #[serde(default)]
    pub green_at: i64,
    #[serde(default)]
    pub last_try: i64,
    /// The failed check runs forge reran (they count as pending, not failed).
    #[serde(default)]
    pub failed_runs: Vec<u64>,
    #[serde(default)]
    pub why: Option<String>,
    /// With state owner: "ci" | "rounds" | "ask".
    #[serde(default)]
    pub handoff: Option<String>,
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
    /// C3: forge's record per deploy line.
    #[serde(default)]
    pub deploys: Vec<DeployState>,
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
    Ok(above(&f.policy.level).then_some(f))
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
    sha.get(..10).unwrap_or(sha)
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
    git_out_env(repo, g, args, &[])
}

fn git_out_env(repo: &str, g: &Github, args: &[&str], env: &[(&str, &str)]) -> Result<String> {
    let out = git_cmd(repo, g, args).envs(env.iter().copied()).output()?;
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
    let want = format!("refs/heads/{branch}");
    let out = git_out(repo, g, &["ls-remote", "--upload-pack=git-upload-pack", &github_url(slug), &want])?;
    // ls-remote matches the pattern as a tail (`a/refs/heads/<branch>` too): only the exact ref counts.
    Ok(out.lines().find_map(|l| l.split_once('\t').filter(|(_, r)| *r == want).map(|(sha, _)| sha.to_string())))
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
    // A large body must not block the timeout. If gh exits early its refusal explains the broken pipe.
    let writer = stdin.zip(child.stdin.take()).map(|(text, mut input)| {
        let body = text.to_owned();
        std::thread::spawn(move || input.write_all(body.as_bytes()))
    });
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
    if let Some(writer) = writer {
        writer.join().map_err(|_| anyhow!("could not write the pull request description"))??;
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
    /// Level main: required checks that did not run on the base's latest commit (not refusals).
    pub warnings: Vec<String>,
    /// Level main: the CI rule in one line.
    pub ci: String,
    #[serde(skip)]
    fetched: Option<String>,
}

/// The raise dialog's CI line.
fn ci_line(ci: &Ci) -> String {
    match ci.required.as_slice() {
        _ if !ci.wait => "No CI: forge lands right after its own checks".into(),
        [] => "Forge lands a task when every CI check that runs is green (a named list is safer: a check that starts late can be missed)".into(),
        [one] => format!("Forge lands a task when CI check {one} is green on its exact commit"),
        many => format!("Forge lands a task when CI checks {} are green on its exact commit", many.join(", ")),
    }
}

fn protected_why(base: &str, kind: &str) -> String {
    format!("GitHub protects {base} ({kind}): forge never lands on a protected branch. Keep the project at Pull request")
}

/// Whether GitHub protects `base`: classic protection or any ruleset rule. An unreadable answer is an error.
fn protection(g: &Github, slug: &str, base: &str) -> Result<Option<String>> {
    // A `#` would cut the path short and ask about another branch.
    let base = base.replace('%', "%25").replace('#', "%23");
    // GitHub answers 404 for a branch that does not exist yet (a first deploy): no classic protection; the rules call,
    // which GitHub answers by name, still decides.
    match gh(g, &["api", &format!("repos/{slug}/branches/{base}"), "--jq", ".protected"], None) {
        Ok(out) if out.trim() == "true" => return Ok(Some("branch protection".into())),
        Ok(_) => {}
        Err(e) if e.to_string().contains("Branch not found") => {}
        Err(e) => return Err(e),
    }
    let rules: Value = serde_json::from_str(&gh(g, &["api", &format!("repos/{slug}/rules/branches/{base}")], None)?)?;
    let arr = rules.as_array().ok_or_else(|| anyhow!("GitHub's rules answer is not a list"))?;
    Ok((!arr.is_empty()).then(|| "a ruleset".into()))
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
                if policy.level == "main" {
                    match protection(&g, &s, base) {
                        Ok(Some(kind)) => r.problems.push(protected_why(base, &kind)),
                        Ok(None) => {}
                        Err(e) => r.problems.push(format!("forge could not read GitHub's protection of {base}: {e:#}")),
                    }
                    if policy.ci.wait && !policy.ci.required.is_empty() {
                        match ci_of(&g, &s, &sha) {
                            Ok(checks) => r.warnings.extend(policy.ci.required.iter().filter(|n| !checks.iter().any(|c| &c.name == *n)).map(|n| format!("check {n} did not run on {base}'s latest commit: check the name"))),
                            Err(e) => r.warnings.push(format!("forge could not read CI on {base}'s latest commit: {e:#}")),
                        }
                    }
                }
                r.fetched = Some(sha);
            }
            Err(e) => r.problems.push(format!("GitHub has no branch {base} in github.com/{s}, or it could not be read: {e:#}")),
        },
        _ => {}
    }
    if policy.level == "main" {
        if r.create.is_some() {
            r.problems.push("create the repository at Pull request first, then raise it to Land on main".into());
        }
        r.ci = ci_line(&policy.ci);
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
    if !["local", "pr", "main"].contains(&new.level.as_str()) {
        bail!("level must be local, pr or main");
    }
    if !["local", "pr", "main"].contains(&new.outside_text_level.as_str()) {
        bail!("outsideTextLevel must be local, pr or main");
    }
    if new.ci.required.len() > 30 || new.ci.required.iter().any(|n| n.trim().is_empty() || n.trim() != n) {
        bail!("required checks: at most 30 names, one per line, none empty");
    }
    if new.ask.len() > 50 || new.ask.iter().any(|p| p.trim().is_empty() || p.trim() != p || p.starts_with('-')) {
        bail!("the ask list holds at most 50 patterns, one per line, none starting with -");
    }
    if new.base.is_empty() || crate::store::git(Path::new(repo), &["check-ref-format", "--branch", &new.base]).is_none() || new.base.starts_with('-') {
        bail!("{} is not a branch name", new.base);
    }
    check_deploys(repo, &new)?;
    let cur = load(repo)?;
    if new.base != cur.policy.base && cur.policy.level != "local" {
        bail!("the base branch can change only while the project is at Local");
    }
    let from_local = !above(&cur.policy.level);
    if (from_local && above(&new.level)) || (cur.policy.level == "pr" && new.level == "main") {
        // No local merge, ship or landing may run while the merge point or the rules change.
        let merges = crate::jobs::merge_lock(Path::new(repo));
        let _merging = merges.lock().unwrap_or_else(|e| e.into_inner());
        let r = raise_check(repo, &new);
        if !r.ok {
            bail!("{}", r.problems.join("; "));
        }
        let fetched = if !from_local {
            None
        } else {
            Some(match &r.create {
                Some(slug) => match confirm_create {
                    None => bail!("confirm that forge creates github.com/{slug} and uploads main"),
                    Some(c) if c.slug == *slug && c.commits == r.commits => create(repo, &new.base)?,
                    Some(_) => bail!("the repository to create or this machine's main changed since you confirmed: check again"),
                },
                None => r.fetched.clone().ok_or_else(|| anyhow!("GitHub's {} could not be read", new.base))?,
            })
        };
        let l = lock(repo);
        let _held = l.lock().unwrap_or_else(|e| e.into_inner());
        if let Some(fetched) = &fetched {
            crate::store::git(Path::new(repo), &["update-ref", &github_ref(&new.base), fetched]).ok_or_else(|| anyhow!("could not record GitHub's {}", new.base))?;
        }
        let note = if new.level == "main" { "set to Land on main" } else { "set to Pull request" };
        let team = crate::team::load(repo);
        return edit(repo, |f| {
            f.policy = new;
            keep_states(f);
            if f.policy.level == "main" {
                rejudge(f, team.as_ref());
            }
            if fetched.is_some() {
                f.held = None;
                f.waiting = Waiting::default();
            }
            record(f, Step { sha: fetched.clone(), ..step("raise") }, "done", note);
            f.clone()
        });
    }
    let team = crate::team::load(repo);
    with_ship(repo, |f| {
        if above(&f.policy.level) && new.level == "local" {
            f.waiting.main = None;
            record(f, step("lower"), "done", "set to Local");
        } else if f.policy.level == "main" && new.level == "pr" {
            record(f, step("lower"), "done", "set to Pull request");
        }
        let rules_changed = f.policy.level == "main" && new.level == "main" && (f.policy.ci != new.ci || f.policy.outside_text_level != new.outside_text_level);
        f.policy = new;
        keep_states(f);
        if rules_changed {
            rejudge(f, team.as_ref());
        }
        f.clone()
    })
}

/// Technical Plan §2's table, run on raising to main and on any change of the CI or outside-text rules at main: only
/// commits shipped under the rules now in force land, and CI is read again under them.
fn rejudge(f: &mut ShipFile, team: Option<&crate::team::Team>) {
    let outside = |p: &Pr| team.is_some_and(|t| t.tasks.iter().any(|x| p.task.as_deref() == Some(x.id.as_str()) && x.outside.is_some()));
    let (wait, outside_lands) = (f.policy.ci.wait, f.policy.outside_text_level == "main");
    for p in f.prs.iter_mut().filter(|p| live(p)) {
        match p.ci.as_str() {
            "" => {
                p.ci = "stop".into();
                p.why = Some("opened at Pull request: people merge it on GitHub".into());
            }
            "pending" | "green" | "reship" | "rework" | "owner" if outside(p) && !outside_lands => {
                p.ci = "stop".into();
                p.why = Some("planned from outside text: people merge it on GitHub".into());
            }
            "pending" | "green" => {
                p.ci = if wait { "pending" } else { "green" }.into();
                p.ci_since = now_secs();
                p.green_at = 0;
            }
            _ => {}
        }
    }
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

/// (value, `<KEY> from <file>`) for the Keys panel's keys and every value in the env files forge copies into task
/// clones, 8 characters or more.
fn secret_values(repo: &str, team: Option<&crate::team::Team>) -> Vec<(String, String)> {
    let root = Path::new(repo);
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
    values
}

/// The Keys panel's values (8 characters or more) found in the lines the push adds or in the PR text: `<KEY> from
/// <file>`, never the value. Catches accidents; not a wall against an agent that wants to leak something.
fn secret_hits(repo: &str, team: Option<&crate::team::Team>, followed: &str, sha: &str, text: &str) -> Vec<String> {
    let values = secret_values(repo, team);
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
        if owner && p.ci == "owner" {
            return owner_chose(jobs, job, p, f.policy.level == "main");
        }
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
        // At level main a landed commit becomes followed without follow's owner-owned check (OD5), so features.json,
        // the one file that check adds, asks here.
        let mut ask = f.policy.ask.clone();
        if f.policy.level == "main" {
            ask.push("features.json".into());
        }
        match crate::temper::touches(repo, &followed, sha, false, &ask) {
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
    // Level main: hand-started jobs (OD7) and outside-text tasks below outsideTextLevel main (OD8) stop at the PR.
    let (state, why) = match &task {
        _ if f.policy.level != "main" => ("", None),
        None => ("stop", Some("started by hand outside a team: people merge it on GitHub")),
        Some(t) if t.outside.is_some() && f.policy.outside_text_level != "main" => ("stop", Some("planned from outside text: people merge it on GitHub")),
        _ if !f.policy.ci.wait => ("green", None),
        _ => ("pending", None),
    };
    let reset = |p: &mut Pr| {
        p.sha = sha.to_string();
        p.job = job.id.clone();
        p.ci = state.into();
        p.ci_since = now_secs();
        (p.green_at, p.last_try) = (0, 0);
        p.failed_runs.clear();
        p.why = why.map(String::from);
        p.handoff = None;
    };
    let before = with_ship(repo, |f| match f.prs.iter_mut().find(|p| p.number == number && live(p)) {
        Some(p) => {
            let before = std::mem::take(&mut p.ci);
            reset(p);
            before
        }
        None => {
            let mut p = Pr { number, url: url.clone(), branch: branch.clone(), task: task.as_ref().map(|t| t.id.clone()), title: task.as_ref().map_or_else(|| job.title.clone(), |t| t.title.clone()), state: "open".into(), opened: now_secs(), ..Default::default() };
            reset(&mut p);
            f.prs.push(p);
            String::new()
        }
    })?;
    jobs.set_review(&job.id, &format!("pr #{number}"))?;
    // The owner's Ship it after an ask hand-off (OD6): the task returns from Needs you.
    if before == "owner" {
        let _ = crate::team::pr_resumed(repo, &job.id, number);
    }
    Ok(opened(number, &url))
}

/// The owner's Ship it on a task handed to them (OD2): after a CI hand-off the next look lands without CI; after the
/// rounds limit forge counts again. Below level main the task just returns to an open C2a PR.
fn owner_chose(jobs: &Jobs, job: &Job, p: &Pr, main: bool) -> Result<String> {
    let repo = job.repo.as_str();
    let kind = p.handoff.clone().unwrap_or_default();
    with_ship(repo, |f| {
        if let Some(x) = f.prs.iter_mut().find(|x| x.number == p.number && live(x)) {
            x.ci = match kind.as_str() {
                _ if !main => String::new(),
                "ci" => "green".into(),
                _ => "pending".into(),
            };
            x.ci_since = now_secs();
            x.green_at = 0;
            x.why = None;
            x.handoff = None;
        }
        record(f, Step { job: Some(p.job.clone()), task: p.task.clone(), sha: Some(p.sha.clone()), number: Some(p.number), ..step("ship") }, "done", "the owner chose to land it");
    })?;
    if kind == "rounds" {
        crate::team::rounds_reset(repo, &job.id)?;
    }
    crate::team::pr_resumed(repo, &job.id, p.number)?;
    jobs.set_review(&job.id, &format!("pr #{}", p.number))?;
    Ok(opened(p.number, &p.url))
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
    } else if f.log.iter().any(|s| s.kind == "land" && s.sha.as_deref() == Some(fetched.as_str())) {
        // Forge's own landing (a crash between its push and recording it): asked about before the push (OD5).
        let l = lock(repo);
        let _held = l.lock().unwrap_or_else(|e| e.into_inner());
        if crate::store::git(Path::new(repo), &["update-ref", &github_ref(&base), &fetched, &old]).is_some() {
            edit(repo, |f| {
                (f.waiting.github, f.waiting.github_sha) = (None, None);
                // The task of the landing whose push went through (C3 offers it as the newest landed commit).
                let task = f.log.iter().rev().find(|s| s.kind == "land" && s.sha.as_deref() == Some(fetched.as_str())).and_then(|s| s.task.clone());
                record(f, Step { sha: Some(fetched.clone()), task, ..step("land") }, "done", "followed forge's own landing");
            })?;
        }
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
    if above(&f.policy.level) {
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

// ---------------------------------------------------------------------------------------------------------------
// The look at GitHub's PRs (C2a §6), and at level main CI, forge's update and landing (C2b, forge-company-c2b.md).

/// The finishing steps for a PR GitHub already shows landed (C2a's merged path, shared with `land`).
fn landed(jobs: &Jobs, repo: &str, p: &Pr, head: Option<String>, note: &str, task_note: &str) -> Result<()> {
    // In this order, so the team's clean-up never discards the job (it would overwrite its review).
    let _ = jobs.set_review(&p.job, &format!("landed on GitHub (#{})", p.number));
    // A newer run of the task (back with its worker) works in the same checkout: it is not removed under it.
    let moved_on = crate::team::load(repo).is_some_and(|t| t.tasks.iter().any(|x| x.jobs.contains(&p.job) && x.worker_job.as_deref() != Some(p.job.as_str())));
    if let Some(j) = jobs.job(&p.job).filter(|_| !moved_on) {
        if let (Some(wt), Some(br)) = (&j.worktree, &j.branch) {
            crate::jobs::remove_worktree(repo, wt, br, false);
        }
    }
    crate::jobs::drop_task_ref(Path::new(repo), &p.job);
    if p.task.is_some() {
        let _ = crate::team::pr_landed(repo, &p.job, note, task_note);
    }
    let s = Step { id: crate::auth::random_hex(6), at: now_secs(), kind: "landed".into(), job: Some(p.job.clone()), task: p.task.clone(), sha: Some(p.sha.clone()), branch: Some(p.branch.clone()), number: Some(p.number), ..Default::default() };
    with_ship(repo, |f| {
        f.prs.iter_mut().filter(|x| x.number == p.number).for_each(|x| {
            x.state = "merged".into();
            x.merged_head = head.clone();
        });
        record(f, s, "done", note);
    })
}

/// Level main acts on a team task's entry only while its task waits in Review with this PR (Technical Plan §4 step 1).
fn turn(team: Option<&crate::team::Team>, p: &Pr) -> bool {
    team.is_some_and(|t| t.tasks.iter().any(|x| p.task.as_deref() == Some(x.id.as_str()) && x.worker_job.as_deref() == Some(p.job.as_str()) && x.status == crate::team::TaskStatus::Review && x.pr == Some(p.number)))
}

fn set_entry(repo: &str, number: u64, f: impl FnOnce(&mut Pr)) -> Result<()> {
    with_ship(repo, |s| {
        if let Some(x) = s.prs.iter_mut().find(|x| x.number == number && live(x)) {
            f(x);
        }
    })
}

/// Changes the entry only while it is still the one `p` was read as (same commit, same state): a look's copy can be
/// minutes old, and a write meant for an old commit must never reach a new one. True when it changed.
fn change(repo: &str, p: &Pr, log: Option<(&str, &str, String)>, f: impl FnOnce(&mut Pr)) -> bool {
    with_ship(repo, |s| {
        let Some(x) = s.prs.iter_mut().find(|x| x.number == p.number && live(x) && x.sha == p.sha && x.ci == p.ci) else { return false };
        f(x);
        if let Some((kind, status, note)) = log {
            record(s, entry_step(p, kind), status, &note);
        }
        true
    })
    .unwrap_or(false)
}

/// The entry is still the one `p` was read as.
fn same(repo: &str, p: &Pr) -> bool {
    load(repo).is_ok_and(|s| s.prs.iter().any(|x| x.number == p.number && live(x) && x.sha == p.sha && x.ci == p.ci))
}

fn entry_step(p: &Pr, kind: &str) -> Step {
    Step { job: Some(p.job.clone()), task: p.task.clone(), sha: Some(p.sha.clone()), branch: Some(p.branch.clone()), number: Some(p.number), ..step(kind) }
}

/// Hands a task to the owner (OD2): its PR stays open, the run page offers Ship it. `team` false when the team side
/// is already done (merge_now's ask).
pub(crate) fn handoff(jobs: &Jobs, repo: &str, p: &Pr, kind: &str, why: &str, team: bool) {
    let changed = change(repo, p, Some(("handoff", "done", format!("handoff {kind}: {why}"))), |x| {
        x.ci = "owner".into();
        x.why = Some(why.into());
        x.handoff = Some(kind.into());
    });
    if !changed {
        return;
    }
    let _ = jobs.set_review(&p.job, &format!("pr #{} waits for you", p.number));
    if team {
        let _ = crate::team::pr_to_owner(repo, &p.job, p.number, why);
    }
}

/// The plan's "stops at pr": people merge or close it on GitHub; forge only follows.
pub(crate) fn stop_at_pr(repo: &str, p: &Pr, why: &str) {
    let changed = change(repo, p, Some(("stop", "done", why.to_string())), |x| {
        x.ci = "stop".into();
        x.why = Some(why.into());
    });
    if changed {
        let _ = crate::team::pr_note(repo, &p.job, &format!("{why}: forge stops at the pull request; merge or close it on GitHub"));
    }
}

/// The live entry of a worker job.
pub(crate) fn entry_of(repo: &str, job: &str) -> Option<Pr> {
    load(repo).ok()?.prs.into_iter().find(|p| p.job == job && live(p))
}

/// After merge_now: the entry goes back with its worker (`rework`), or stops (the task was cancelled meanwhile).
pub(crate) fn set_state(repo: &str, job: &str, state: &str) {
    if let Some(p) = entry_of(repo, job) {
        if state == "stop" {
            return stop_at_pr(repo, &p, "cancelled");
        }
        change(repo, &p, None, |x| x.ci = state.into());
    }
}

fn head_changed(n: u64) -> String {
    format!("pull request #{n} was changed on GitHub after forge verified it")
}

const ROUNDS_WHY: &str = "moved 3 times from outside forge while this task waited";

/// Technical Plan §6 (C2a) and §4 (C2b): one question per live PR, then the level-main steps, then at most one release
/// action in the background. Never waits for the merge lock.
pub fn poll_prs(jobs: &SharedJobs, repo: &str, g: &Github) -> Result<()> {
    let f = load(repo)?;
    let Some(slug) = slug(repo)? else { return Ok(()) };
    let main = f.policy.level == "main";
    let base = f.policy.base.clone();
    let team = crate::team::load(repo);
    for p in f.prs.iter().filter(|p| live(p)) {
        let (state, head, merge) = match pr_view(g, &slug, p.number) {
            Ok(v) => v,
            Err(e) => {
                eprintln!("release: could not ask GitHub about pull request #{} of {repo}: {e:#}", p.number);
                continue;
            }
        };
        let followed = rev(repo, &github_ref(&base));
        match state.as_str() {
            "MERGED" => {
                let in_followed = merge.as_deref().zip(followed.as_deref()).is_some_and(|(m, fo)| is_ancestor(repo, m, fo));
                if !in_followed {
                    if p.state != "merged_on_github" {
                        with_ship(repo, |f| f.prs.iter_mut().filter(|x| x.number == p.number).for_each(|x| x.state = "merged_on_github".into()))?;
                        if p.task.is_some() {
                            let _ = crate::team::pr_note(repo, &p.job, &format!("Pull request #{} merged on GitHub; counts once you accept GitHub's newer version", p.number));
                        }
                    }
                    continue;
                }
                let ours = f.log.iter().any(|s| s.kind == "land" && s.sha.as_deref() == Some(p.sha.as_str()));
                if ours {
                    landed(jobs, repo, p, head, &format!("landed on main: pull request #{}", p.number), &format!("Landed on main: pull request #{}", p.number))?;
                } else {
                    let changed = head.as_deref().filter(|h| *h != p.sha).map(|h| format!("; changed on GitHub after forge verified it (head {})", short(h))).unwrap_or_default();
                    landed(jobs, repo, p, head, &format!("pull request #{} merged on GitHub{changed}", p.number), &format!("Landed: pull request #{} merged on GitHub", p.number))?;
                }
            }
            "CLOSED" => {
                let _ = jobs.set_review(&p.job, &format!("pr #{} closed", p.number));
                if p.task.is_some() {
                    let _ = crate::team::pr_closed(repo, &p.job, p.number);
                }
                with_ship(repo, |f| {
                    f.prs.iter_mut().filter(|x| x.number == p.number).for_each(|x| x.state = "closed".into());
                    record(f, entry_step(p, "closed"), "done", &format!("pull request #{} was closed on GitHub without merging", p.number));
                })?;
            }
            "OPEN" if main && p.state == "open" && ["pending", "green", "reship"].contains(&p.ci.as_str()) && turn(team.as_ref(), p) => {
                let Some(fo) = followed else { continue };
                if is_ancestor(repo, &p.sha, &fo) {
                    // GitHub already has it (a crashed landing, or someone pushed it): record what GitHub shows.
                    landed(jobs, repo, p, head, &format!("landed on main: pull request #{}", p.number), &format!("Landed on main: pull request #{}", p.number))?;
                } else if p.ci != "reship" && head.as_deref() != Some(p.sha.as_str()) {
                    // A reship's head moves when forge pushes its update; the release worker owns that entry.
                    stop_at_pr(repo, p, &head_changed(p.number));
                } else if p.ci == "pending" && is_ancestor(repo, &fo, &p.sha) {
                    read_ci(jobs, repo, g, &slug, p, &f.policy.ci);
                } else if p.ci == "green" && f.waiting.github.is_some() {
                    let _ = crate::team::pr_note(repo, &p.job, &format!("Pull request #{}: waits for you to accept GitHub's newer version (Release tab)", p.number));
                }
            }
            _ => {}
        }
    }
    if main {
        if let Some(action) = next_action(repo) {
            start_worker(jobs, repo, action, g.clone());
        }
    }
    Ok(())
}

/// Technical Plan §4's release worker paragraph: the green entry with the oldest last try whose commit contains
/// `followed`; otherwise the oldest entry needing a re-ship or forge's update.
fn next_action(repo: &str) -> Option<Action> {
    let f = load(repo).ok()?;
    let fo = rev(repo, &github_ref(&f.policy.base))?;
    let team = crate::team::load(repo);
    let mine: Vec<&Pr> = f.prs.iter().filter(|p| p.state == "open" && turn(team.as_ref(), p)).collect();
    if f.waiting.github.is_none() {
        if let Some(p) = mine.iter().filter(|p| p.ci == "green" && is_ancestor(repo, &fo, &p.sha)).min_by_key(|p| p.last_try) {
            return Some(Action::Land(p.number));
        }
    }
    let p = mine.iter().filter(|p| p.ci == "reship" || (["pending", "green"].contains(&p.ci.as_str()) && !is_ancestor(repo, &fo, &p.sha))).min_by_key(|p| p.opened)?;
    Some(if p.ci == "reship" { Action::Reship(p.number) } else { Action::Update(p.number) })
}

/// Technical Plan §4 steps 5 to 7 for an entry waiting for CI.
fn read_ci(jobs: &Jobs, repo: &str, g: &Github, slug: &str, p: &Pr, ci: &Ci) {
    let n = p.number;
    let verdict = match ci_of(g, slug, &p.sha) {
        Ok(checks) => ci_verdict(&checks, ci, &p.failed_runs),
        Err(e) => {
            eprintln!("release: could not read CI of pull request #{n} of {repo}: {e:#}");
            Verdict::Pending
        }
    };
    let now = now_secs();
    if verdict != Verdict::Green && p.green_at != 0 {
        change(repo, p, None, |x| x.green_at = 0);
    }
    match verdict {
        Verdict::Pending if now - p.ci_since >= CI_TIMEOUT_SECS => handoff(jobs, repo, p, "ci", "CI gave no result for 60 minutes", true),
        Verdict::Pending => {
            // The rerun note stays until CI answers.
            if p.failed_runs.is_empty() && same(repo, p) {
                let _ = crate::team::pr_note(repo, &p.job, &format!("Pull request #{n}: waiting for CI"));
            }
        }
        Verdict::Owner(why) => handoff(jobs, repo, p, "ci", &why, true),
        Verdict::Green if ci.required.is_empty() && (p.green_at == 0 || now - p.green_at < g.poll_secs as i64) => {
            // Every check: green must hold at a second look a poll interval later (OD4).
            if p.green_at == 0 {
                change(repo, p, None, |x| x.green_at = now);
            }
        }
        Verdict::Green => {
            change(repo, p, Some(("ci", "done", "ci green".into())), |x| x.ci = "green".into());
        }
        Verdict::Failed(failed) => {
            let mut runs: Vec<u64> = failed.iter().filter_map(|c| c.run).collect();
            runs.sort();
            runs.dedup();
            // One rerun per commit, of GitHub Actions runs only (OD3); a rerun that fails means no rerun is possible.
            if !same(repo, p) {
                return;
            }
            if p.failed_runs.is_empty() && !runs.is_empty() && runs.iter().all(|r| rerun(g, slug, *r).is_ok()) {
                let ids: Vec<u64> = failed.iter().filter(|c| c.run.is_some()).filter_map(|c| c.id).collect();
                let names: Vec<String> = failed.iter().filter(|c| c.run.is_some()).map(|c| c.name.clone()).collect();
                let changed = change(repo, p, Some(("rerun", "done", format!("rerun: check {} failed", names.join(", ")))), |x| {
                    x.failed_runs = ids;
                    x.ci_since = now;
                });
                if changed {
                    let _ = crate::team::pr_note(repo, &p.job, &format!("Pull request #{n}: check {} failed; forge reran it once", names.join(", ")));
                }
            } else {
                let output = ci_output(repo, g, slug, &failed);
                if change(repo, p, Some(("ci", "failed", "ci failed".into())), |x| x.ci = "rework".into()) {
                    let _ = crate::team::pr_ci_failed(repo, &p.job, n, &output);
                }
            }
        }
    }
}

#[derive(Clone, Debug, PartialEq)]
pub(crate) enum CheckResult {
    Success,
    Failed,
    Pending,
    /// neutral, skipped or stale
    Other(String),
}

#[derive(Clone, Debug, PartialEq)]
pub(crate) struct Check {
    pub name: String,
    pub result: CheckResult,
    /// The check run's id (None for a commit status).
    pub id: Option<u64>,
    /// The GitHub Actions run it belongs to, the only kind forge can rerun.
    pub run: Option<u64>,
    pub summary: String,
}

/// The check runs (latest per name) and commit statuses (latest per context) GitHub reports for `sha`.
fn ci_of(g: &Github, slug: &str, sha: &str) -> Result<Vec<Check>> {
    // shortcut: one page of 100 check runs (more count as a pending check, never green); paginate when a repository needs it.
    let runs: Value = serde_json::from_str(&gh(g, &["api", &format!("repos/{slug}/commits/{sha}/check-runs?per_page=100")], None)?)?;
    let actions = format!("https://github.com/{}/actions/runs/", slug.to_lowercase());
    let list = runs["check_runs"].as_array().ok_or_else(|| anyhow!("GitHub's check runs answer has no list"))?;
    let mut out = vec![];
    if runs["total_count"].as_u64().is_some_and(|t| t > list.len() as u64) {
        out.push(Check { name: "(more than 100 check runs: forge reads only the first 100)".into(), result: CheckResult::Pending, id: None, run: None, summary: String::new() });
    }
    for r in list {
        let result = if r["status"] != "completed" {
            CheckResult::Pending
        } else {
            match r["conclusion"].as_str().unwrap_or("") {
                "success" => CheckResult::Success,
                "failure" | "timed_out" | "cancelled" | "startup_failure" | "action_required" => CheckResult::Failed,
                w @ ("neutral" | "skipped" | "stale") => CheckResult::Other(w.into()),
                _ => CheckResult::Pending,
            }
        };
        // Only this repository's own Actions runs: a check from another app could name any run.
        let url = r["details_url"].as_str().unwrap_or("").to_lowercase();
        let run = url.strip_prefix(&actions).and_then(|t| t.split('/').next()).and_then(|n| n.parse().ok());
        let summary = [r["output"]["title"].as_str(), r["output"]["summary"].as_str()].into_iter().flatten().filter(|s| !s.is_empty()).collect::<Vec<_>>().join(": ");
        out.push(Check { name: r["name"].as_str().unwrap_or("").to_string(), result, id: r["id"].as_u64(), run, summary });
    }
    let st: Value = serde_json::from_str(&gh(g, &["api", &format!("repos/{slug}/commits/{sha}/status")], None)?)?;
    for s in st["statuses"].as_array().into_iter().flatten() {
        let result = match s["state"].as_str().unwrap_or("") {
            "success" => CheckResult::Success,
            "failure" | "error" => CheckResult::Failed,
            _ => CheckResult::Pending,
        };
        out.push(Check { name: s["context"].as_str().unwrap_or("").to_string(), result, id: None, run: None, summary: s["description"].as_str().unwrap_or("").to_string() });
    }
    Ok(out)
}

#[derive(Clone, Debug, PartialEq)]
pub(crate) enum Verdict {
    Green,
    Pending,
    Failed(Vec<Check>),
    Owner(String),
}

/// Technical Plan §4 step 6. Reports with the same name are one check (the worst counts), so a stray success never
/// hides a failure or a pending check; zero checks are never green.
pub(crate) fn ci_verdict(checks: &[Check], ci: &Ci, failed_runs: &[u64]) -> Verdict {
    let result = |c: &Check| match &c.result {
        CheckResult::Failed if c.id.is_some_and(|i| failed_runs.contains(&i)) => CheckResult::Pending,
        r => r.clone(),
    };
    let rank = |r: &CheckResult| match r {
        CheckResult::Failed => 3,
        CheckResult::Pending => 2,
        CheckResult::Other(_) => 1,
        CheckResult::Success => 0,
    };
    let mut by: std::collections::BTreeMap<&str, CheckResult> = Default::default();
    for c in checks {
        let r = result(c);
        let cur = by.entry(c.name.as_str()).or_insert_with(|| r.clone());
        if rank(&r) > rank(cur) {
            *cur = r;
        }
    }
    let failed_of = |names: &dyn Fn(&str) -> bool| checks.iter().filter(|c| names(&c.name) && result(c) == CheckResult::Failed).cloned().collect::<Vec<_>>();
    if !ci.required.is_empty() {
        let named = |n: &str| ci.required.iter().any(|r| r == n);
        if ci.required.iter().any(|n| by.get(n.as_str()) == Some(&CheckResult::Failed)) {
            return Verdict::Failed(failed_of(&named));
        }
        if let Some((n, CheckResult::Other(w))) = ci.required.iter().find_map(|n| by.get(n.as_str()).filter(|r| matches!(r, CheckResult::Other(_))).map(|r| (n, r))) {
            return Verdict::Owner(format!("required check {n} was {w}"));
        }
        if ci.required.iter().any(|n| by.get(n.as_str()).is_none_or(|r| *r == CheckResult::Pending)) {
            return Verdict::Pending;
        }
        return Verdict::Green;
    }
    if by.values().any(|r| *r == CheckResult::Failed) {
        return Verdict::Failed(failed_of(&|_| true));
    }
    if by.values().any(|r| *r == CheckResult::Pending) || !by.values().any(|r| *r == CheckResult::Success) {
        return Verdict::Pending;
    }
    Verdict::Green
}

fn rerun(g: &Github, slug: &str, run: u64) -> Result<()> {
    gh(g, &["run", "rerun", &run.to_string(), "--failed", "--repo", slug], None).map(|_| ())
}

/// Base64 of `value` as it can appear inside a longer encoded text: starting at each of the three byte offsets, with
/// the edge characters that depend on the neighbouring bytes dropped.
fn base64_forms(value: &str) -> Vec<String> {
    const A: &[u8] = b"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
    (0..3)
        .map(|k| {
            let bytes: Vec<u8> = std::iter::repeat_n(0u8, k).chain(value.bytes()).collect();
            // Only characters fully made of known bits: the last partial one depends on what follows.
            let full: String = (0..bytes.len() * 8 / 6)
                .map(|i| {
                    let (byte, off) = (i * 6 / 8, i * 6 % 8);
                    let w = (u16::from(bytes[byte]) << 8) | u16::from(*bytes.get(byte + 1).unwrap_or(&0));
                    A[((w >> (10 - off)) & 63) as usize] as char
                })
                .collect();
            full[(8 * k).div_ceil(6)..].to_string()
        })
        .flat_map(|f| {
            let url = f.replace('+', "-").replace('/', "_");
            if url == f { vec![f] } else { vec![f, url] }
        })
        .collect()
}

/// OD10: what a worker learns from failed CI: each failed check's name and summary and the last 80 lines of each failed
/// Actions run's log, without any line holding a stored secret value or its base64.
fn ci_output(repo: &str, g: &Github, slug: &str, failed: &[Check]) -> String {
    // Lines holding a value are removed before anything is cut, so a cut never leaves part of a value behind.
    let forms: Vec<String> = secret_values(repo, crate::team::load(repo).as_ref()).into_iter().flat_map(|(v, _)| base64_forms(&v).into_iter().chain([v])).filter(|f| !f.is_empty()).collect();
    let clean = |text: &str| text.lines().filter(|l| !forms.iter().any(|f| l.contains(f.as_str()))).collect::<Vec<_>>().join("\n");
    let mut out = String::new();
    for c in failed {
        out.push_str(&clean(&format!("check {} failed", c.name)));
        let summary = clean(&c.summary);
        if !summary.is_empty() {
            out.push_str(&format!(": {}", summary.chars().take(500).collect::<String>()));
        }
        out.push('\n');
    }
    let mut runs: Vec<u64> = failed.iter().filter_map(|c| c.run).collect();
    runs.sort();
    runs.dedup();
    for r in runs {
        match gh(g, &["run", "view", &r.to_string(), "--repo", slug, "--log-failed"], None) {
            Ok(log) => {
                let log = clean(&log);
                let lines: Vec<&str> = log.lines().collect();
                out.push_str(&format!("\nlast lines of the log of run {r}:\n{}\n", lines[lines.len().saturating_sub(80)..].join("\n")));
            }
            Err(e) => out.push_str(&format!("\nthe log of run {r} could not be read: {e:#}\n")),
        }
    }
    clean(&out).chars().take(8000).collect()
}

/// A `follow` or `accept` step brought a commit into `followed` that `sha` lacks: GitHub moved from outside forge
/// (forge's own landings are `land` steps). Steps from before a rewritten history are not in `followed`.
fn outside_moved(f: &ShipFile, repo: &str, followed: &str, sha: &str) -> bool {
    f.log.iter().filter(|s| s.kind == "follow" || s.kind == "accept").filter_map(|s| s.sha.as_deref()).any(|c| is_ancestor(repo, c, followed) && !is_ancestor(repo, c, sha))
}

/// The checks every release action repeats: level main, not held, never-ship, the method (a loosened method holds).
fn still_allowed(repo: &str, f: &ShipFile) -> bool {
    if f.policy.level != "main" || f.held.is_some() || never_ship_problem(repo).is_some() {
        return false;
    }
    if let Some(why) = method_problem(repo) {
        hold(repo, &why);
        return false;
    }
    true
}

#[cfg(test)]
thread_local! {
    pub(crate) static BETWEEN_FETCH_AND_PUSH: std::cell::RefCell<Option<Box<dyn Fn()>>> = const { std::cell::RefCell::new(None) };
}

/// Technical Plan §6 steps 1 to 4: forge combines `followed` with the task's verified commit in its own checkout, with
/// hardened git and attributes from `followed` (nothing the agent configured), writes the merge commit itself and moves
/// the clone forward to it. True when it is ready to ship. The caller holds the merge lock.
fn update(jobs: &Jobs, repo: &str, number: u64, g: &Github) -> Result<bool> {
    let f = load(repo)?;
    let Some(p) = f.prs.iter().find(|p| p.number == number && p.state == "open").cloned() else { return Ok(false) };
    if !still_allowed(repo, &f) || !turn(crate::team::load(repo).as_ref(), &p) || !["pending", "green"].contains(&p.ci.as_str()) {
        return Ok(false);
    }
    let base = f.policy.base.clone();
    let followed = {
        let l = lock(repo);
        let _held = l.lock().unwrap_or_else(|e| e.into_inner());
        rev(repo, &github_ref(&base))
    }
    .ok_or_else(|| anyhow!("{NO_FOLLOWED}"))?;
    if is_ancestor(repo, &followed, &p.sha) {
        return Ok(false);
    }
    let job = jobs.job(&p.job).ok_or_else(|| anyhow!("forge has no record of job {}", p.job))?;
    let wt = job.worktree.clone().filter(|w| Path::new(w).is_dir()).ok_or_else(|| anyhow!("the task's checkout is gone"))?;
    // An outside round counts once forge's merge gave an answer (a commit or a conflict), never on an error.
    let outside = outside_moved(&f, repo, &followed, &p.sha);
    let third_round = || -> Result<bool> {
        if outside && crate::team::count_round(repo, &p.job)? {
            handoff(jobs, repo, &p, "rounds", &format!("GitHub's {base} {ROUNDS_WHY}"), true);
            return Ok(true);
        }
        Ok(false)
    };
    let attr = format!("attr.tree={followed}");
    let out = git_cmd(repo, g, &["-c", &attr, "merge-tree", "--write-tree", "--name-only", "-z", &followed, &p.sha]).output()?;
    let text = String::from_utf8_lossy(&out.stdout).into_owned();
    let mut parts = text.split('\0');
    let tree = parts.next().unwrap_or("").trim().to_string();
    let conflict = |files: &str| -> Result<bool> {
        if change(repo, &p, None, |x| x.ci = "rework".into()) {
            crate::team::pr_conflict(&job, repo, number, files)?;
        }
        Ok(false)
    };
    match out.status.code() {
        Some(0) => {}
        // A conflict: the conflicting files follow the tree, then an empty entry and git's messages.
        Some(1) if third_round()? => return Ok(false),
        Some(1) => return conflict(&parts.take_while(|s| !s.is_empty()).collect::<Vec<_>>().join(", ")),
        _ => bail!("git merge-tree: {}", String::from_utf8_lossy(&out.stderr).trim()),
    }
    let msg = format!("Merge GitHub's {base} into {} (forge)", p.branch);
    let mut c = git_cmd(repo, g, &["commit-tree", "--no-gpg-sign", &tree, "-p", &p.sha, "-p", &followed, "-m", &msg]);
    for (k, v) in [("GIT_AUTHOR_NAME", "forge"), ("GIT_AUTHOR_EMAIL", "forge@localhost"), ("GIT_COMMITTER_NAME", "forge"), ("GIT_COMMITTER_EMAIL", "forge@localhost")] {
        c.env(k, v);
    }
    let out = c.output()?;
    if !out.status.success() {
        bail!("git commit-tree: {}", String::from_utf8_lossy(&out.stderr).trim());
    }
    let m = String::from_utf8_lossy(&out.stdout).trim().to_string();
    if third_round()? {
        return Ok(false);
    }
    // The clone only moves forward to forge's commit (fenced, hooks off); anything else goes back to the worker.
    let (dir, root) = (Path::new(&wt), Path::new(repo));
    let moved = crate::jobs::git_task(dir, root, &["merge", "--ff-only", "--quiet", &m]).is_some_and(|o| o.status.success()) && crate::jobs::git_task_text(dir, root, &["rev-parse", "HEAD"]).as_deref() == Some(m.as_str());
    if !moved || crate::jobs::fetch_task(root, dir, &job.id).ok().as_deref() != Some(m.as_str()) {
        return conflict("your checkout (forge could not move it to the updated commit)");
    }
    // Verified is the clone's head either way; a ship of it runs every check, forge's own verification included.
    jobs.set_verified(&job.id, Some(m.clone()));
    if !change(repo, &p, Some(("update", "done", format!("forge combined GitHub's {base} with the task: {}", short(&m)))), |x| x.ci = "reship".into()) {
        return Ok(false);
    }
    let _ = crate::team::pr_note(repo, &p.job, &format!("GitHub's {base} moved: forge checks the updated commit"));
    Ok(true)
}

/// Technical Plan §5: GitHub's base moves forward to exactly the verified, CI-green commit, never anything else. The
/// caller holds the merge lock.
fn land(jobs: &Jobs, repo: &str, number: u64, g: &Github) -> Result<()> {
    let f = load(repo)?;
    let Some(p) = f.prs.iter().find(|p| p.number == number && p.state == "open").cloned() else { return Ok(()) };
    set_entry(repo, number, |x| x.last_try = now_secs())?;
    if !still_allowed(repo, &f) || p.ci != "green" || !turn(crate::team::load(repo).as_ref(), &p) {
        return Ok(());
    }
    let base = f.policy.base.clone();
    let slug = slug(repo)?.ok_or_else(|| anyhow!("the project has no origin on GitHub"))?;
    let (state, head, _) = pr_view(g, &slug, number)?;
    if state != "OPEN" {
        return Ok(());
    }
    if head.as_deref() != Some(p.sha.as_str()) {
        stop_at_pr(repo, &p, &head_changed(number));
        return Ok(());
    }
    let fetched = fetch_base(repo, g, &slug, &base)?;
    let followed = {
        let l = lock(repo);
        let _held = l.lock().unwrap_or_else(|e| e.into_inner());
        rev(repo, &github_ref(&base))
    }
    .ok_or_else(|| anyhow!("{NO_FOLLOWED}"))?;
    #[cfg(test)]
    BETWEEN_FETCH_AND_PUSH.with(|h| {
        if let Some(h) = h.borrow().as_ref() {
            h();
        }
    });
    // GitHub's base must be exactly what forge follows, and the commit must contain it: a fast-forward of it.
    if fetched != followed {
        return Ok(());
    }
    if !is_ancestor(repo, &p.sha, &followed) {
        if !is_ancestor(repo, &followed, &p.sha) {
            return Ok(());
        }
        match protection(g, &slug, &base) {
            Ok(Some(kind)) => {
                stop_at_pr(repo, &p, &protected_why(&base, &kind));
                return Ok(());
            }
            Ok(None) => {}
            Err(e) => {
                eprintln!("release: could not read GitHub's protection of {base} for {repo}: {e:#}; forge tries again at a later look");
                return Ok(());
            }
        }
        // Cancelling takes the team lock, not the merge lock: ask again right before the push.
        if !turn(crate::team::load(repo).as_ref(), &p) || !same(repo, &p) {
            return Ok(());
        }
        let id = step_started(repo, Step { branch: Some(base.clone()), ..entry_step(&p, "land") })?;
        // A normal push: GitHub takes it only as a fast-forward. The only push to a base outside repository creation.
        match push(repo, g, &slug, &format!("{}:refs/heads/{base}", p.sha)) {
            Ok(Pushed::Ok) => step_end(repo, &id, "done", &format!("landed on {base}: pull request #{number}")),
            Ok(Pushed::Rejected(why)) => {
                step_end(repo, &id, "failed", &why);
                return Ok(());
            }
            Err(e) => {
                step_end(repo, &id, "failed", &format!("{e:#}"));
                return Ok(());
            }
        }
        // Followed moves only from the value fetched to the commit; an Accept meanwhile leaves it to the next look.
        let l = lock(repo);
        let _held = l.lock().unwrap_or_else(|e| e.into_inner());
        if crate::store::git(Path::new(repo), &["update-ref", &github_ref(&base), &p.sha, &followed]).is_none() {
            return Ok(());
        }
    }
    landed(jobs, repo, &p, Some(p.sha.clone()), &format!("landed on main: pull request #{number}"), &format!("Landed on main: pull request #{number}"))?;
    move_main(repo, &base);
    Ok(())
}

// The release worker (Technical Plan §4): one action at a time per repository, holding the merge lock, while the team's
// background work yields to it.
static WANTS: std::sync::LazyLock<Mutex<HashSet<String>>> = std::sync::LazyLock::new(Default::default);
static ACTING: std::sync::LazyLock<Mutex<HashSet<String>>> = std::sync::LazyLock::new(Default::default);
#[cfg(test)]
pub(crate) static SPAWN_WORKER: std::sync::atomic::AtomicBool = std::sync::atomic::AtomicBool::new(false);
#[cfg(test)]
pub(crate) static PANIC_IN_WORKER: std::sync::atomic::AtomicBool = std::sync::atomic::AtomicBool::new(false);

/// A release action waits for the repository's merge lock: the team's background work takes no further item.
pub fn wants_lock(repo: &str) -> bool {
    WANTS.lock().unwrap().contains(repo)
}

#[cfg(test)]
pub(crate) fn set_wants(repo: &str, on: bool) {
    if on { WANTS.lock().unwrap().insert(repo.into()) } else { WANTS.lock().unwrap().remove(repo) };
}

#[derive(Clone, Copy, Debug, PartialEq)]
enum Action {
    Land(u64),
    Update(u64),
    Reship(u64),
}

fn start_worker(jobs: &SharedJobs, repo: &str, action: Action, g: Github) {
    if !ACTING.lock().unwrap().insert(repo.to_string()) {
        return;
    }
    let (j, r) = (jobs.clone(), repo.to_string());
    let run = move || {
        if let Err(p) = std::panic::catch_unwind(std::panic::AssertUnwindSafe(|| act(&j, &r, action, &g))) {
            eprintln!("release: the release worker for {r} panicked: {:?}", p.downcast_ref::<&str>());
        }
        ACTING.lock().unwrap().remove(&r);
    };
    // In unit tests the worker runs on the calling thread, where the test stand-in for GitHub is set.
    #[cfg(test)]
    if !SPAWN_WORKER.load(std::sync::atomic::Ordering::SeqCst) {
        return run();
    }
    tokio::task::spawn_blocking(run);
}

struct Yield(String);

impl Drop for Yield {
    fn drop(&mut self) {
        WANTS.lock().unwrap().remove(&self.0);
    }
}

fn act(jobs: &SharedJobs, repo: &str, action: Action, g: &Github) {
    WANTS.lock().unwrap().insert(repo.to_string());
    let _flag = Yield(repo.to_string());
    #[cfg(test)]
    if PANIC_IN_WORKER.load(std::sync::atomic::Ordering::SeqCst) {
        panic!("test: the release worker panics");
    }
    let lock = crate::jobs::merge_lock(Path::new(repo));
    let held = lock.lock().unwrap_or_else(|e| e.into_inner());
    let reship = match action {
        Action::Land(n) => {
            if let Err(e) = land(jobs, repo, n, g) {
                eprintln!("release: could not land pull request #{n} of {repo}: {e:#}");
            }
            None
        }
        Action::Update(n) => match update(jobs, repo, n, g) {
            Ok(ready) => ready.then_some(n),
            Err(e) => {
                eprintln!("release: could not update pull request #{n} of {repo}: {e:#}");
                None
            }
        },
        Action::Reship(n) => Some(n),
    };
    // Jobs::merge takes the lock itself; the flag stays up so the re-ship does not queue behind the team's work.
    drop(held);
    if let Some(p) = reship.and_then(|n| load(repo).ok()?.prs.into_iter().find(|p| p.number == n && live(p) && p.ci == "reship")) {
        crate::team::merge_now(jobs, repo, &p.job);
    }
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
    if above(&f.policy.level) {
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
        if !above(&f.policy.level) && !f.prs.iter().any(live) {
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
                if let Err(e) = deploys(&repo, &g) {
                    eprintln!("release: could not look at {repo}'s deploys: {e:#}");
                }
            }));
            LOOKING.lock().unwrap().remove(&repo);
        });
    }
}

// ---------------------------------------------------------------------------------------------------------------
// Deploys (company Phase C3, docs/designs/forge-company-c3.md): forge moves a host's deploy branch to commits it
// landed, watches the health URL for the watch window, and rolls back to the last good commit's files with a new
// commit on top (never a force push). Every push happens in the look's deploy pass; the owner's buttons and the alert
// only record a wanted deploy.

/// One deploy line of the owner's policy.
#[derive(Clone, Debug, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase", deny_unknown_fields, default)]
pub struct Deploy {
    pub name: String,
    pub branch: String,
    pub health_url: String,
    /// The environment the host reports to GitHub; empty: the live commit comes from the health answer (OD5).
    pub environment: String,
    pub watch_minutes: u32,
    pub alert_after: u32,
    /// Moves after each landing; false: only on the owner's Ship to.
    pub auto: bool,
}

impl Default for Deploy {
    fn default() -> Self {
        Deploy { name: String::new(), branch: String::new(), health_url: String::new(), environment: String::new(), watch_minutes: 30, alert_after: 3, auto: false }
    }
}

#[derive(Clone, Debug, Default, Serialize, Deserialize, PartialEq)]
pub struct Good {
    pub source: String,
    pub at: i64,
}

/// A deploy for the next deploy pass to carry out.
#[derive(Clone, Debug, Default, Serialize, Deserialize, PartialEq)]
#[serde(default)]
pub struct Want {
    pub sha: String,
    /// "deploy" | "rollback"
    pub kind: String,
    /// "forge" | "owner"
    pub by: String,
    pub tries: u32,
}

/// Forge's record per deploy line (Technical Plan §1).
#[derive(Clone, Debug, Default, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase", default)]
pub struct DeployState {
    pub name: String,
    pub branch: String,
    /// The branch commit deployed (for a line on the base: the landed commit).
    pub pushed: Option<String>,
    /// The landed commit whose files it carries.
    pub source: Option<String>,
    pub kind: String,
    pub since: i64,
    pub live_at: Option<i64>,
    pub checked: i64,
    pub fails: u32,
    /// "" | "waiting" | "watching" | "good" | "unknown" | "alert"
    pub phase: String,
    pub health: String,
    pub good: Option<Good>,
    pub failed: Option<String>,
    pub want: Option<Want>,
    pub notice: Option<String>,
    pub offer: Option<String>,
    pub offer_warning: Option<String>,
    pub replace: Option<String>,
}

const BELOW_MAIN: &str = "forge moves deploy branches forward only at Land on main";
const AT_LOCAL: &str = "forge does nothing at Local: set the project to Pull request or Land on main";
const DEPLOY_TRIES: u32 = 5;
const HEALTH_LIMIT: usize = 1_048_576;

/// The owner's deploy lines, before anything else of the PUT (Exact rules, "Validation").
fn check_deploys(repo: &str, new: &Ship) -> Result<()> {
    if new.deploys.len() > 5 {
        bail!("at most 5 deploy lines");
    }
    for (i, d) in new.deploys.iter().enumerate() {
        let (name, b) = (d.name.as_str(), d.branch.as_str());
        let rule = |r: String| Err(anyhow!("{name}: {r}"));
        if name.is_empty() || name.len() > 30 || !name.chars().all(|c| c.is_ascii_alphanumeric() || " -_".contains(c)) {
            return rule("use at most 30 letters, digits, spaces, - or _".into());
        }
        if new.deploys[..i].iter().any(|o| o.name == name) {
            return rule("the name is used twice".into());
        }
        if b.is_empty() || b.starts_with('-') || crate::store::git(Path::new(repo), &["check-ref-format", "--branch", b]).is_none() {
            return rule(format!("{b} is not a branch name"));
        }
        if b == "forge" || b.starts_with("forge/") {
            return rule("forge/ branches are forge's own".into());
        }
        if new.deploys[..i].iter().any(|o| o.branch == b) {
            return rule(format!("{b} is used twice"));
        }
        let mut others = new.deploys.iter().map(|o| o.branch.as_str()).chain([new.base.as_str(), "forge"]);
        if let Some(o) = others.find(|o| *o != b && (o.starts_with(&format!("{b}/")) || b.starts_with(&format!("{o}/")))) {
            return rule(format!("{b} and {o} cannot both exist in git"));
        }
        let u = d.health_url.as_str();
        if u.is_empty() {
            return rule("a health URL is needed: forge judges a deploy only by it".into());
        }
        let rest = u.strip_prefix("https://").or_else(|| u.strip_prefix("http://")).unwrap_or("");
        let host = rest.split('/').next().unwrap_or("");
        if host.is_empty() || host.contains('@') || u.len() > 500 || u.chars().any(|c| c.is_whitespace() || c.is_control()) {
            return rule("the health URL must start with http:// or https:// and hold no password".into());
        }
        let env = d.environment.as_str();
        if env.len() > 100 || !env.chars().all(|c| c.is_ascii_alphanumeric() || " .-_".contains(c)) {
            return rule("the environment name may hold letters, digits, spaces, . - _ (at most 100)".into());
        }
        if !(1..=1440).contains(&d.watch_minutes) {
            return rule("watch minutes must be 1 to 1440".into());
        }
        if !(1..=60).contains(&d.alert_after) {
            return rule("failed checks before an alert must be 1 to 60".into());
        }
    }
    Ok(())
}

/// On every policy save: a state lives only while its line (same name and branch) does; at Local nothing is wanted.
fn keep_states(f: &mut ShipFile) {
    let lines = f.policy.deploys.clone();
    f.deploys.retain(|s| lines.iter().any(|d| d.name == s.name && d.branch == s.branch));
    let local = f.policy.level == "local";
    for s in &mut f.deploys {
        // A line switched to press-only never carries out forge's own forward deploy.
        let press_only = lines.iter().any(|d| d.name == s.name && !d.auto);
        if local || (press_only && s.want.as_ref().is_some_and(|w| w.by == "forge" && w.kind == "deploy")) {
            s.want = None;
        }
    }
}

/// Moving a deploy branch forward to new work: level main, not held, never-ship and method checks. Never holds.
fn move_gate(f: &ShipFile, repo: &str) -> Result<()> {
    if f.policy.level != "main" {
        bail!("{BELOW_MAIN}");
    }
    if let Some(why) = &f.held {
        bail!("{why}");
    }
    if let Some(why) = never_ship_problem(repo).or_else(|| method_problem(repo)) {
        bail!("{why}");
    }
    Ok(())
}

/// Technical Plan §2's table "Who may want a deploy". Takes no lock: safe inside `with_ship`.
fn want_allowed(f: &ShipFile, repo: &str, w: &Want) -> Result<()> {
    let own = |why: &str| Err(anyhow!("forge pushes nothing on its own while {why}"));
    match (w.by.as_str(), w.kind.as_str()) {
        ("owner", _) if f.policy.level == "local" => bail!("{AT_LOCAL}"),
        ("owner", "deploy") => move_gate(f, repo),
        ("owner", "rollback") => never_ship_problem(repo).map_or(Ok(()), |why| Err(anyhow!("{why}"))),
        ("forge", "deploy") => {
            move_gate(f, repo)?;
            if crate::jobs::stopped() { own("Stop everything is on") } else { Ok(()) }
        }
        ("forge", "rollback") => {
            if let Some(why) = never_ship_problem(repo) {
                bail!("{why}");
            }
            match () {
                _ if f.held.is_some() => own("the project is held"),
                _ if f.policy.level != "main" => own("the project is below Land on main"),
                _ if crate::jobs::stopped() => own("Stop everything is on"),
                _ => Ok(()),
            }
        }
        _ => bail!("forge knows no deploy {} by {}", w.kind, w.by),
    }
}

/// The newest commit forge landed that `followed` contains, with its task: what Ship to offers and automatic lines
/// move to.
pub fn newest_landed(f: &ShipFile, repo: &str) -> Option<(String, Option<String>)> {
    // shortcut: reads the 300-step log; keep the sha in its own field if the log ever scrolls past it between deploy passes.
    let followed = rev(repo, &github_ref(&f.policy.base))?;
    f.log.iter().rev().filter(|s| s.kind == "land" && s.status == "done").find_map(|s| s.sha.as_ref().filter(|sha| is_ancestor(repo, sha, &followed)).map(|sha| (sha.clone(), s.task.clone())))
}

/// The branch head is a commit forge pushed there (also one pushed just before a crash).
fn forges_head(f: &ShipFile, st: &DeployState, head: &str) -> bool {
    // shortcut: reads the 300-step log; keep the sha in its own field if the log ever scrolls past it between deploy passes.
    st.pushed.as_deref() == Some(head) || f.log.iter().any(|s| (s.kind == "deploy" || s.kind == "rollback") && s.status != "adopted" && s.sha.as_deref() == Some(head) && s.branch.as_deref() == Some(st.branch.as_str()))
}

#[cfg(test)]
pub(crate) static CURL_CALLS: Mutex<Vec<Vec<String>>> = Mutex::new(vec![]);

/// The first run of exactly 40 lowercase hex characters.
fn first_sha(text: &str) -> Option<String> {
    let b = text.as_bytes();
    let hex = |c: &u8| c.is_ascii_digit() || (b'a'..=b'f').contains(c);
    let mut i = 0;
    while i < b.len() {
        let n = b[i..].iter().take_while(|c| hex(c)).count();
        if n == 40 {
            return Some(text[i..i + n].to_string());
        }
        i += n.max(1);
    }
    None
}

/// One health check (OD9): (healthy, the commit the answer names, the result for the screen). No curl config file,
/// no redirects, no credential, 10 seconds, at most 1 MB; only the code and the commit are kept.
fn health(url: &str, pushed: Option<&str>) -> (bool, Option<String>, String) {
    use std::io::Read;
    let args = ["-q", "-s", "-S", "-g", "--max-time", "10", "--max-redirs", "0", "--proto", "=http,https", "--max-filesize", "1048576", "-o", "-", "-w", "\n%{http_code}", url];
    #[cfg(test)]
    CURL_CALLS.lock().unwrap().push(args.iter().map(|a| a.to_string()).collect());
    let mut child = match Command::new("curl").args(args).stdin(Stdio::null()).stdout(Stdio::piped()).stderr(Stdio::piped()).spawn() {
        Ok(c) => c,
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => return (false, None, "curl is not installed".into()),
        Err(e) => return (false, None, format!("no answer: {e}")),
    };
    let mut out = Vec::new();
    let _ = child.stdout.take().unwrap().take(HEALTH_LIMIT as u64 + 16).read_to_end(&mut out);
    if out.len() > HEALTH_LIMIT + 4 {
        let _ = child.kill();
        let _ = child.wait();
        return (false, None, "no answer: the answer is over 1 MB".into());
    }
    let mut err = String::new();
    let _ = child.stderr.take().unwrap().read_to_string(&mut err);
    if !child.wait().is_ok_and(|s| s.success()) {
        return (false, None, format!("no answer: {}", err.lines().next().unwrap_or("curl failed").trim()));
    }
    let text = String::from_utf8_lossy(&out);
    let (body, code) = text.rsplit_once('\n').unwrap_or(("", &text));
    let code: u16 = code.trim().parse().unwrap_or(0);
    if !(200..300).contains(&code) {
        return (false, None, format!("HTTP {code}"));
    }
    let commit = pushed.filter(|p| body.contains(*p)).map(String::from).or_else(|| first_sha(body));
    (true, commit, "healthy".into())
}

/// The commit the host runs (OD5): with an environment named, only GitHub's newest deployment for it when its newest
/// status is success; otherwise the commit from a healthy answer.
fn live_commit(g: &Github, slug: &str, e: &Deploy, from_health: Option<String>) -> Option<String> {
    if e.environment.is_empty() {
        return from_health;
    }
    let env = e.environment.replace(' ', "%20");
    let list: Value = serde_json::from_str(&gh(g, &["api", &format!("repos/{slug}/deployments?environment={env}&per_page=1")], None).ok()?).ok()?;
    let d = list.as_array()?.first()?;
    let (id, sha) = (d["id"].as_u64()?, d["sha"].as_str()?.to_string());
    let st: Value = serde_json::from_str(&gh(g, &["api", &format!("repos/{slug}/deployments/{id}/statuses?per_page=1")], None).ok()?).ok()?;
    (st.as_array()?.first()?["state"] == "success" && first_sha(&sha).as_deref() == Some(sha.as_str())).then_some(sha)
}

fn tree(repo: &str, sha: &str) -> Option<String> {
    crate::store::git(Path::new(repo), &["rev-parse", "-q", "--verify", &format!("{sha}^{{tree}}")])
}

const FORGE_AUTHOR: [(&str, &str); 4] = [("GIT_AUTHOR_NAME", "forge"), ("GIT_AUTHOR_EMAIL", "forge@localhost"), ("GIT_COMMITTER_NAME", "forge"), ("GIT_COMMITTER_EMAIL", "forge@localhost")];

#[cfg(test)]
pub(crate) static WRONG_TREE: Mutex<Option<String>> = Mutex::new(None);

/// OD2: a commit with exactly `source`'s files whose only parent is the branch head (so the push is a fast-forward).
fn same_files_commit(repo: &str, g: &Github, source: &str, head: &str, message: &str) -> Result<String> {
    let tree = format!("{source}^{{tree}}");
    #[cfg(test)]
    let tree = WRONG_TREE.lock().unwrap().clone().unwrap_or(tree);
    git_out_env(repo, g, &["commit-tree", "--no-gpg-sign", &tree, "-p", head, "-m", message], &FORGE_AUTHOR)
}

#[derive(Debug)]
enum Outcome {
    Done { pushed: String },
    /// It would fail again the same way; `replace` is someone else's branch head the owner may agree to replace.
    Lasting { reason: String, replace: Option<String> },
    /// A network or gh error, a rejected push: tried again at the next look.
    Passing(String),
}

/// The deploy guard, read from the ship file right now: a configured deploy branch that is not the base or forge's,
/// the want still recorded and still allowed, and its commit on the GitHub base forge follows.
fn guard(repo: &str, e: &Deploy, want: &Want) -> std::result::Result<(), String> {
    let refuse = format!("forge pushes only to the deploy branches of your deploy lines, never {}", e.branch);
    let l = lock(repo);
    let _held = l.lock().unwrap_or_else(|x| x.into_inner());
    let f = load(repo).map_err(|x| format!("{x:#}"))?;
    let b = e.branch.as_str();
    let Some(line) = f.policy.deploys.iter().find(|d| d.name == e.name && d.branch == b) else { return Err(refuse) };
    if b == f.policy.base || b == "forge" || b.starts_with("forge/") || (want.by == "forge" && want.kind == "deploy" && !line.auto) {
        return Err(refuse);
    }
    if state_of(&f, e).and_then(|s| s.want.as_ref()).is_none_or(|w| (&w.sha, &w.kind, &w.by) != (&want.sha, &want.kind, &want.by)) {
        return Err(refuse);
    }
    want_allowed(&f, repo, want).map_err(|x| format!("{x:#}"))?;
    if want.by == "forge" && want.kind == "rollback" {
        let source = state_of(&f, e).and_then(|x| x.source.as_deref()).ok_or("missing rollback source")?;
        let files = ask_undo(repo, &f, &want.sha, source)?;
        if !files.is_empty() {
            return Err(format!("rolling back to {} would undo {} on the ask list", short(&want.sha), files.join(", ")));
        }
    }
    if !rev(repo, &github_ref(&f.policy.base)).is_some_and(|fo| is_ancestor(repo, &want.sha, &fo)) {
        return Err(format!("forge deploys only commits it landed on {}: {} is not there", f.policy.base, short(&want.sha)));
    }
    Ok(())
}

/// Technical Plan §2: carries out one wanted deploy. Writes only log steps; the deploy pass records the outcome.
fn deploy(repo: &str, g: &Github, slug: &str, e: &Deploy, want: &Want, st: &DeployState, f: &ShipFile) -> Outcome {
    use Outcome::*;
    let lasting = |reason: String| Lasting { reason, replace: None };
    let (branch, src, rollback) = (e.branch.as_str(), want.sha.as_str(), want.kind == "rollback");
    if let Err(why) = guard(repo, e, want) {
        return lasting(why);
    }
    let head = match remote_branch(repo, g, slug, branch) {
        Ok(h) => h,
        Err(err) => return Passing(format!("{err:#}")),
    };
    if head.is_some() {
        // No `+` and no destination: the fetch writes no ref.
        if let Err(err) = git_out(repo, g, &[FETCH, &[&github_url(slug), &format!("refs/heads/{branch}")]].concat()) {
            return Passing(format!("{err:#}"));
        }
    }
    match protection(g, slug, branch) {
        Ok(Some(how)) => return lasting(format!("GitHub protects {branch} ({how}): forge never pushes to a protected branch")),
        Ok(None) => {}
        Err(err) => return Passing(format!("forge could not read GitHub's protection of {branch}: {err:#}")),
    }
    let kind = if rollback { "rollback" } else { "deploy" };
    let Some(src_tree) = tree(repo, src) else { return lasting(format!("forge has no copy of {}", short(src))) };
    let mut note = format!("{}: {}", e.name, short(src));
    if let Some(h) = &head
        && tree(repo, h).as_deref() == Some(src_tree.as_str())
    {
        let n = format!("{note} was already on {branch}");
        // "adopted", not "done": a head forge did not push never becomes forge's own through this step.
        let _ = with_ship(repo, |f| record(f, Step { sha: Some(h.clone()), branch: Some(branch.into()), ..step(kind) }, "adopted", &n));
        return Done { pushed: h.clone() };
    }
    let contained = head.as_deref().is_none_or(|h| is_ancestor(repo, h, src));
    // Forge on its own never moves a head it did not push, not even back to older files (someone's hand rollback).
    if let Some(h) = head.as_deref().filter(|_| !contained || want.by == "forge")
        && !forges_head(f, st, h)
    {
        // Only the owner's next press replaces someone else's push, never forge on its own.
        if want.by != "owner" || st.replace.as_deref() != Some(h) {
            let again = if rollback { "Roll back".to_string() } else { format!("Ship to {}", e.name) };
            return Lasting { reason: format!("{branch} holds {}, which forge did not push: press {again} again to replace it", short(h)), replace: Some(h.to_string()) };
        }
        note.push_str(&format!("; replaces {}, which forge did not push", short(h)));
    }
    let pushed = match head.as_deref().filter(|_| !contained) {
        None => src.to_string(),
        Some(h) => {
            let msg = if rollback { format!("Roll back {} to {} (forge)", e.name, short(src)) } else { format!("Deploy {} to {} (forge)", short(src), e.name) };
            let c = match same_files_commit(repo, g, src, h, &msg) {
                Ok(c) => c,
                Err(err) => return Passing(format!("{err:#}")),
            };
            if tree(repo, &c).as_deref() != Some(src_tree.as_str()) {
                return lasting(format!("forge's commit for {} does not have {}'s files; nothing was pushed", e.name, short(src)));
            }
            c
        }
    };
    // The followed ref may belong to a previous origin if the latest fetch failed.
    match remote_branch(repo, g, slug, &f.policy.base) {
        Ok(Some(base)) if rev(repo, &base).is_none() => return Passing(format!("waiting for the next fetch of {}", f.policy.base)),
        Ok(Some(base)) if is_ancestor(repo, src, &base) => {}
        Ok(_) => return lasting(format!("could not confirm {} on {slug}'s {}", short(src), f.policy.base)),
        Err(err) => return Passing(format!("{err:#}")),
    }
    if let Err(why) = guard(repo, e, want) {
        return lasting(why);
    }
    if want.by == "owner" {
        note.push_str(if rollback { "; the owner rolled it back" } else { "; the owner shipped it" });
    }
    let id = match step_started(repo, Step { sha: Some(pushed.clone()), branch: Some(branch.into()), note, ..step(kind) }) {
        Ok(id) => id,
        Err(err) => return Passing(format!("{err:#}")),
    };
    match push(repo, g, slug, &format!("{pushed}:refs/heads/{branch}")) {
        Ok(Pushed::Ok) => {
            step_end(repo, &id, "done", "");
            Done { pushed }
        }
        Ok(Pushed::Rejected(why)) => {
            step_end(repo, &id, "failed", &why);
            Passing(format!("GitHub refused the push to {branch}: {why}"))
        }
        Err(err) => {
            let t = format!("{err:#}");
            step_end(repo, &id, "failed", &t);
            Passing(t)
        }
    }
}

fn state_of<'a>(f: &'a ShipFile, e: &Deploy) -> Option<&'a DeployState> {
    f.deploys.iter().find(|s| s.name == e.name && s.branch == e.branch)
}

/// One write for one line, only while the line (name and branch) is still in the policy; creates its state if needed.
fn with_state<T>(repo: &str, e: &Deploy, f: impl FnOnce(&mut ShipFile, usize) -> T) -> Result<Option<T>> {
    with_ship(repo, |s| {
        if !s.policy.deploys.iter().any(|d| d.name == e.name && d.branch == e.branch) {
            return None;
        }
        let i = s.deploys.iter().position(|x| x.name == e.name && x.branch == e.branch).unwrap_or_else(|| {
            s.deploys.push(DeployState { name: e.name.clone(), branch: e.branch.clone(), ..Default::default() });
            s.deploys.len() - 1
        });
        Some(f(s, i))
    })
}

#[cfg(test)]
thread_local! {
    pub(crate) static BETWEEN_READ_AND_WRITE: std::cell::RefCell<Option<Box<dyn FnOnce()>>> = const { std::cell::RefCell::new(None) };
}

/// Tests act here once: after a line's network work, before its write.
fn between_read_and_write() {
    #[cfg(test)]
    if let Some(h) = BETWEEN_READ_AND_WRITE.with(|h| h.borrow_mut().take()) {
        h();
    }
}

/// The ask-list paths a rollback from `source` to `good` would undo, read as `ship`'s ask check reads them.
fn ask_undo(repo: &str, f: &ShipFile, good: &str, source: &str) -> std::result::Result<Vec<String>, String> {
    let mut ask = f.policy.ask.clone();
    ask.push("features.json".into());
    crate::temper::touches(repo, good, source, false, &ask).map_err(|e| format!("{e:#}"))
}

fn alert_notice(name: &str, source: Option<&str>, why: &str, undo: &[String]) -> String {
    let mut t = format!("{name} fails its health check since {}; forge did not roll back: {why}", short(source.unwrap_or("?")));
    let files = undo.join(", ");
    if !undo.is_empty() && !why.contains(&files) {
        t.push_str(&format!(" (rolling back undoes {files} on the ask list)"));
    }
    t
}

/// Step 1 of the pass: carries out the line's wanted deploy and records the outcome in one write. True when no want
/// is left pending.
fn carry_out(repo: &str, g: &Github, slug: &str, e: &Deploy) -> Result<bool> {
    let f = load(repo)?;
    let Some(st) = state_of(&f, e).cloned() else { return Ok(true) };
    let Some(want) = st.want.clone() else { return Ok(true) };
    let outcome = match want_allowed(&f, repo, &want) {
        Err(why) => Outcome::Lasting { reason: format!("{why:#}"), replace: None },
        Ok(()) => deploy(repo, g, slug, e, &want, &st, &f),
    };
    let outcome = match outcome {
        Outcome::Passing(why) if want.tries + 1 >= DEPLOY_TRIES => Outcome::Lasting { reason: why, replace: None },
        o => o,
    };
    let undo = match (&outcome, want.kind.as_str(), &st.source) {
        (Outcome::Lasting { .. }, "rollback", Some(src)) => ask_undo(repo, &f, &want.sha, src).unwrap_or_default(),
        _ => vec![],
    };
    between_read_and_write();
    let pending = with_state(repo, e, |s, i| {
        let x = &mut s.deploys[i];
        let now = now_secs();
        match outcome {
            Outcome::Done { pushed } => {
                // A settings change can cancel or replace a request after its push has already succeeded.
                if x.want.as_ref() == Some(&want) {
                    x.want = None;
                }
                if want.by == "owner" {
                    x.notice = None;
                } else if want.kind == "rollback" && x.notice.is_none() {
                    x.notice = Some(format!("{} was rolled back to {} after {} failed health checks of {}", e.name, short(&want.sha), x.fails, short(x.failed.as_deref().unwrap_or("?"))));
                }
                *x = DeployState { pushed: Some(pushed), source: Some(want.sha.clone()), kind: want.kind.clone(), since: now, checked: now, phase: "waiting".into(), name: x.name.clone(), branch: x.branch.clone(), good: x.good.take(), failed: x.failed.take(), notice: x.notice.take(), want: x.want.take(), ..Default::default() };
                x.want.is_some() || s.policy.level == "local"
            }
            _ if x.want.as_ref() != Some(&want) => x.want.is_some(),
            Outcome::Passing(_) => {
                x.want.as_mut().unwrap().tries += 1;
                true
            }
            Outcome::Lasting { reason, replace } => {
                x.want = None;
                if replace.is_some() {
                    x.replace = replace;
                }
                let notice = if want.kind == "rollback" {
                    x.offer = Some(want.sha.clone());
                    alert_notice(&e.name, x.source.as_deref(), &reason, &undo)
                } else {
                    format!("forge could not deploy {} to {}: {reason}", short(&want.sha), e.name)
                };
                x.notice.get_or_insert(notice);
                false
            }
        }
    })?;
    Ok(!pending.unwrap_or(false))
}

/// The alert (Technical Plan §3, the table), inside the write that sets phase alert. True when it wants a rollback.
fn alert(s: &mut ShipFile, i: usize, repo: &str, e: &Deploy, live: Option<&str>, undo: Option<std::result::Result<Vec<String>, String>>) -> bool {
    let base = s.policy.base.clone();
    let allowed = want_allowed(s, repo, &Want { kind: "rollback".into(), by: "forge".into(), ..Default::default() });
    let x = &mut s.deploys[i];
    let src = x.source.clone().unwrap_or_default();
    let was_rollback = x.kind == "rollback";
    x.phase = "alert".into();
    if was_rollback {
        x.good = None;
    } else {
        x.failed = Some(src.clone());
    }
    let step_note = format!("{}: {} failed health checks of {}", e.name, x.fails, short(&src));
    let alert_step = Step { sha: live.map(String::from).or_else(|| x.pushed.clone()), branch: Some(e.branch.clone()), ..step("alert") };
    let mut wants = false;
    // An owner's press during the pass's network work replaces this deploy: no want and no notice.
    if x.want.is_none() {
        let good = x.good.as_ref().map(|g| g.source.clone());
        let files = undo.unwrap_or_else(|| Err("forge did not check".into()));
        let why = match &good {
            _ if e.branch == base => Some(format!("forge never rolls {base} back itself")),
            _ if was_rollback => Some("this deploy was itself a rollback".into()),
            None => Some("no earlier commit passed its watch here".into()),
            Some(good) => {
                x.offer = Some(good.clone());
                match (allowed, &files) {
                    (Err(w), _) => Some(format!("{w:#}")),
                    (Ok(()), Ok(f)) if !f.is_empty() => Some(format!("rolling back to {} would undo {} on the ask list", short(good), f.join(", "))),
                    (Ok(()), Err(err)) => Some(format!("forge could not list what rolling back to {} would undo ({err})", short(good))),
                    (Ok(()), Ok(_)) => {
                        x.offer = None;
                        x.want = Some(Want { sha: good.clone(), kind: "rollback".into(), by: "forge".into(), tries: 0 });
                        wants = true;
                        None
                    }
                }
            }
        };
        if let Some(why) = why {
            let n = alert_notice(&e.name, Some(&src), &why, files.as_deref().unwrap_or_default());
            x.notice.get_or_insert(n);
        }
    }
    record(s, alert_step, "done", &step_note);
    wants
}

/// Steps 3 to 6 of the pass for a line that waits for the host or is watched. True when the alert wants a rollback.
fn watch(repo: &str, g: &Github, slug: &str, e: &Deploy, f: &ShipFile, st: &DeployState) -> Result<bool> {
    let (healthy, from_health, text) = health(&e.health_url, st.pushed.as_deref());
    let live = live_commit(g, slug, e, from_health);
    let ours = |c: &String| Some(c) == st.pushed.as_ref() || Some(c) == st.source.as_ref();
    let foreign = live.as_ref().is_some_and(|l| !ours(l));
    // The alert's ask check starts a process, so it runs before the write, when this check may raise the alert.
    let undo = match (&st.good, &st.source) {
        (Some(good), Some(src)) if st.phase == "watching" && !healthy && !foreign && st.fails + 1 >= e.alert_after && e.branch != f.policy.base && st.kind != "rollback" => Some(ask_undo(repo, f, &good.source, src)),
        _ => None,
    };
    between_read_and_write();
    let wants = with_state(repo, e, |s, i| {
        let x = &mut s.deploys[i];
        // A newer deploy or step wrote meanwhile: this look's reading is about something else.
        if (&x.pushed, &x.phase, x.since, x.live_at) != (&st.pushed, &st.phase, st.since, st.live_at) {
            return false;
        }
        let now = now_secs();
        if x.checked < *STARTED || now - x.checked > 900 {
            if x.phase == "waiting" {
                x.since = now;
            } else {
                x.live_at = Some(now);
            }
            x.health = format!("forge was not watching for {} minutes: the window starts again", (now - x.checked).max(0) / 60);
            (x.fails, x.checked) = (0, now);
            return false;
        }
        (x.checked, x.health) = (now, text);
        let window = e.watch_minutes as i64 * 60;
        let pushed = x.pushed.clone().unwrap_or_default();
        let watch_step = Step { sha: x.pushed.clone(), branch: Some(e.branch.clone()), ..step("watch") };
        let unknown = |s: &mut ShipFile, notice: String| {
            let x = &mut s.deploys[i];
            x.phase = "unknown".into();
            x.notice.get_or_insert(notice);
            record(s, watch_step.clone(), "done", "unknown");
        };
        if x.phase == "waiting" {
            if live.as_ref().is_some_and(ours) {
                (x.live_at, x.phase) = (Some(now), "watching".into());
            } else if now - x.since > window {
                let notice = match &live {
                    None => format!("forge cannot tell whether the host runs {} on {}: name its GitHub environment, or make the health URL answer with the commit", short(&pushed), e.name),
                    Some(_) => format!("the host has not run {} on {} after {} minutes", short(&pushed), e.name, e.watch_minutes),
                };
                unknown(s, notice);
            }
            return false;
        }
        if let Some(l) = live.as_ref().filter(|_| foreign) {
            unknown(s, format!("{} now runs {}, not forge's {}: forge stops judging it", e.name, short(l), short(&pushed)));
            return false;
        }
        x.fails = if healthy { 0 } else { x.fails + 1 };
        if x.fails >= e.alert_after {
            return alert(s, i, repo, e, live.as_deref(), undo);
        }
        if x.fails == 0 && x.live_at.is_some_and(|t| now - t > window) {
            x.phase = "good".into();
            if x.kind != "rollback" {
                x.good = x.source.clone().map(|source| Good { source, at: now });
            }
            record(s, watch_step, "done", "good");
        }
        false
    })?;
    Ok(wants.unwrap_or(false))
}

/// Step 7: an automatic line with nothing pending moves to the newest landed commit (never to the one that failed).
fn auto_move(repo: &str, g: &Github, slug: &str, e: &Deploy) -> Result<()> {
    let f = load(repo)?;
    let st = state_of(&f, e).cloned().unwrap_or_default();
    let quiet = |x: &DeployState| x.notice.is_none() && x.want.is_none() && !matches!(x.phase.as_str(), "waiting" | "watching");
    let Some((sha, _)) = newest_landed(&f, repo).filter(|_| quiet(&st)) else { return Ok(()) };
    if st.source.as_deref() == Some(sha.as_str()) || st.failed.as_deref() == Some(sha.as_str()) {
        return Ok(());
    }
    let want = Want { sha, kind: "deploy".into(), by: "forge".into(), tries: 0 };
    if want_allowed(&f, repo, &want).is_err() {
        return Ok(());
    }
    between_read_and_write();
    let set = with_state(repo, e, |s, i| {
        let x = &mut s.deploys[i];
        let ok = quiet(x) && x.source == st.source;
        if ok {
            x.want = Some(want);
        }
        ok
    })?;
    if set == Some(true) {
        carry_out(repo, g, slug, e)?;
    }
    Ok(())
}

fn deploy_line(repo: &str, g: &Github, slug: &str, e: &Deploy) -> Result<()> {
    // A want still pending (a passing failure) replaces the current deploy anyway: nothing else runs this look.
    if !carry_out(repo, g, slug, e)? {
        return Ok(());
    }
    let f = load(repo)?;
    let on_base = e.branch == f.policy.base;
    if on_base {
        // Below main, main moves by merges forge did not land: the line is left alone.
        if f.policy.level != "main" {
            return Ok(());
        }
        if let Some((sha, _)) = newest_landed(&f, repo).filter(|(sha, _)| state_of(&f, e).and_then(|s| s.source.as_ref()) != Some(sha)) {
            with_state(repo, e, |s, i| {
                let x = &mut s.deploys[i];
                let now = now_secs();
                // `fails` is kept: landings faster than the alert threshold never hide an app that keeps failing.
                (x.pushed, x.source, x.kind, x.since, x.checked, x.live_at, x.phase) = (Some(sha.clone()), Some(sha), "deploy".into(), now, now, None, "waiting".into());
                x.health.clear();
            })?;
        }
    }
    let f = load(repo)?;
    let st = state_of(&f, e).cloned().unwrap_or_default();
    if matches!(st.phase.as_str(), "waiting" | "watching") && watch(repo, g, slug, e, &f, &st)? {
        carry_out(repo, g, slug, e)?;
        return Ok(());
    }
    if e.auto && !on_base {
        auto_move(repo, g, slug, e)?;
    }
    Ok(())
}

/// The deploy pass of each look (Technical Plan §3), after `follow` and `poll_prs`.
pub fn deploys(repo: &str, g: &Github) -> Result<()> {
    let f = load(repo)?;
    if f.policy.deploys.is_empty() || f.policy.level == "local" || never_ship_problem(repo).is_some() {
        return Ok(());
    }
    let Some(slug) = slug(repo)? else {
        eprintln!("release: {repo} has deploy lines but no origin on GitHub");
        return Ok(());
    };
    for e in &f.policy.deploys {
        if let Err(err) = deploy_line(repo, g, &slug, e) {
            eprintln!("release: deploy line {} of {repo}: {err:#}", e.name);
        }
    }
    Ok(())
}

/// The owner's Ship to, Roll back and Dismiss (Technical Plan §4): checks and records in one write, never pushes.
pub fn deploy_action(repo: &str, name: &str, branch: &str, action: &str, sha: Option<String>) -> Result<()> {
    if !["ship", "rollback", "dismiss"].contains(&action) {
        bail!("unknown action {action}: use ship, rollback or dismiss");
    }
    with_ship(repo, |f| -> Result<()> {
        let e = f.policy.deploys.iter().find(|d| d.name == name).cloned().ok_or_else(|| anyhow!("there is no deploy line named {name}"))?;
        if e.branch != branch {
            bail!("the branch for {name} changed: look again");
        }
        let i = f.deploys.iter().position(|s| s.name == e.name && s.branch == e.branch).unwrap_or_else(|| {
            f.deploys.push(DeployState { name: e.name.clone(), branch: e.branch.clone(), ..Default::default() });
            f.deploys.len() - 1
        });
        if action == "dismiss" {
            let x = &mut f.deploys[i];
            let notice = x.notice.take().ok_or_else(|| anyhow!("there is no notice on {name}"))?;
            if x.offer.is_some() {
                x.offer_warning = Some(notice);
            }
            x.replace = None;
            return Ok(());
        }
        if f.policy.level == "local" {
            bail!("{AT_LOCAL}");
        }
        if f.deploys[i].want.is_some() {
            bail!("a deploy to {name} is in progress: wait a few seconds");
        }
        let sha = sha.unwrap_or_default();
        if first_sha(&sha).as_deref() != Some(sha.as_str()) {
            bail!("{} is not a commit: look again", short(&sha));
        }
        let want = if action == "ship" {
            if e.branch == f.policy.base {
                bail!("{name} deploys from {}: forge does not ship to it", f.policy.base);
            }
            if sha.is_empty() || newest_landed(f, repo).map(|n| n.0).as_deref() != Some(sha.as_str()) {
                bail!("the newest landed commit changed since this page showed it: look again");
            }
            Want { sha, kind: "deploy".into(), by: "owner".into(), tries: 0 }
        } else {
            if sha.is_empty() || f.deploys[i].offer.as_deref() != Some(sha.as_str()) {
                bail!("there is no rollback to {} on offer for {name}: look again", short(&sha));
            }
            Want { sha, kind: "rollback".into(), by: "owner".into(), tries: 0 }
        };
        want_allowed(f, repo, &want)?;
        let x = &mut f.deploys[i];
        if action == "ship" {
            x.offer = None;
            x.offer_warning = None;
        }
        (x.want, x.notice) = (Some(want), None);
        Ok(())
    })??;
    look_soon(repo);
    Ok(())
}

/// The first deploy notice, for the repository list (Needs you, the briefing).
pub fn deploy_text(f: &ShipFile) -> Option<String> {
    f.deploys.iter().find_map(|s| s.notice.clone())
}

/// A throwaway FORGE_HOME, a "GitHub" folder with the bare repository `owner/sandbox.git`, the fake `gh`, and a main
/// checkout cloned from it whose origin is `https://github.com/owner/sandbox.git`.
#[cfg(test)]
pub(crate) mod fixture {
    use super::*;
    pub(crate) use crate::jobs::test_repo::{commit, git_in};
    use serde_json::json;

    pub(crate) struct Host {
        pub dir: PathBuf,
        pub port: u16,
        bare: PathBuf,
        child: std::process::Child,
    }

    impl Drop for Host {
        fn drop(&mut self) {
            let _ = self.child.kill();
            let _ = self.child.wait();
        }
    }

    impl Host {
        /// What the host answers for `name`: the live commit of `branch` (or `extra` alone when `commit` is false).
        pub fn set(&self, name: &str, branch: &str, status: u16, commit: bool, extra: &str) {
            write_json(&self.dir.join(format!("{name}.json")), &json!({ "repo": self.bare, "branch": branch, "status": status, "commit": commit, "extra": extra })).unwrap();
        }
        pub fn url(&self, name: &str) -> String {
            format!("http://127.0.0.1:{}/{name}", self.port)
        }
    }

    pub(crate) struct Fx {
        pub home: tempfile::TempDir,
        pub github: PathBuf,
        pub repo: String,
        pub jobs: SharedJobs,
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
        // Deploy states written below must never look older than this process (the gap rule).
        let _ = *STARTED;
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
        Some(Fx { home, github, repo, jobs: Arc::new(Jobs::default()), _env: env })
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
        /// Level main without the raise check (C3's tests are about deploys).
        pub fn main(&self) {
            self.raise();
            with_ship(&self.repo, |f| f.policy.level = "main".into()).unwrap();
        }
        /// A commit forge landed on GitHub's main (C2b's `land` step), now followed.
        pub fn landed(&self, file: &str) -> String {
            let sha = self.github_commit(&[(file, file)]);
            fetch_base(&self.repo, &self.g(), "owner/sandbox", "main").unwrap();
            crate::store::git(self.root(), &["update-ref", "refs/forge/github/main", &sha]).unwrap();
            let task = format!("T{}", &sha[..4]);
            with_ship(&self.repo, |f| record(f, Step { sha: Some(sha.clone()), task: Some(task), branch: Some("main".into()), ..step("land") }, "done", "landed on main: test")).unwrap();
            sha
        }
        /// The fake host (test/e2e/fake-host.mjs) on a free port, serving this fixture's bare repository.
        pub fn host(&self) -> Host {
            use std::io::BufRead;
            let dir = self.home.path().join("host");
            std::fs::create_dir_all(&dir).unwrap();
            let script = Path::new(env!("CARGO_MANIFEST_DIR")).join("../test/e2e/fake-host.mjs");
            let mut child = Command::new("node").arg(script).arg(&dir).stdout(Stdio::piped()).spawn().unwrap();
            let mut line = String::new();
            std::io::BufReader::new(child.stdout.take().unwrap()).read_line(&mut line).unwrap();
            let port = line.trim().strip_prefix("port ").unwrap().parse().unwrap();
            Host { dir, port, bare: self.bare(), child }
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
    fn early_gh_exit_reports_the_refusal_and_never_accepts_a_short_write() {
        let g = Github { gh: "/bin/sh".into(), root: None, poll_secs: 0 };
        let body = "x".repeat(2 * 1024 * 1024);
        let failed = gh(&g, &["-c", "echo 'HTTP 502' >&2; exit 1"], Some(&body)).unwrap_err();
        assert!(failed.to_string().ends_with(": HTTP 502"), "{failed}");
        assert!(gh(&g, &["-c", "exit 0"], Some(&body)).is_err());
        assert_eq!(gh(&g, &["-c", "wc -c"], Some(&body)).unwrap(), body.len().to_string());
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

/// Company C2b (docs/designs/forge-company-c2b.md): level main on the fake GitHub. Test ids R1 to R31 from the design.
#[cfg(test)]
mod c2b {
    use super::fixture::*;
    use super::*;
    use crate::team::TaskStatus;
    use serde_json::json;

    const SLUG: &str = "owner/sandbox";

    fn to_main(fx: &Fx, required: &[&str], wait: bool) {
        set_policy(&fx.repo, Ship { level: "main".into(), ci: Ci { wait, required: required.iter().map(|s| s.to_string()).collect() }, ..Default::default() }, None).unwrap();
    }

    /// Ships one finished task and puts it in Review with its PR, as the team's merge does.
    fn pr_open(fx: &Fx, tid: &str, id: &str) -> u64 {
        let msg = fx.jobs.merge(id, false, false).unwrap();
        let n: u64 = msg[PR_OPEN.len()..].split(':').next().unwrap().parse().unwrap();
        review(fx, tid, n);
        n
    }

    fn review(fx: &Fx, tid: &str, n: u64) {
        crate::team::with_team(&fx.repo, |t| {
            let x = t.tasks.iter_mut().find(|x| x.id == tid).unwrap();
            x.status = TaskStatus::Review;
            x.pr = Some(n);
            Ok(())
        })
        .unwrap();
    }

    /// Tasks `(id, job, files)`, all on today's followed, each shipped as a PR.
    fn open(fx: &Fx, specs: &[(&str, &str, &[(&str, &str)])]) -> Vec<(String, String)> {
        let made: Vec<(String, String)> = specs.iter().map(|(t, j, files)| fx.task(j, &format!("Task {t}"), files)).collect();
        let rows: Vec<(&str, &str, &str, Option<&str>)> = specs.iter().zip(&made).map(|((t, _, _), (id, _))| (*t, id.as_str(), "merging", None)).collect();
        fx.team(&rows);
        for ((t, _, _), (id, _)) in specs.iter().zip(&made) {
            pr_open(fx, t, id);
        }
        made
    }

    fn look(fx: &Fx) {
        follow(&fx.repo, &fx.g()).unwrap();
        poll_prs(&fx.jobs, &fx.repo, &fx.g()).unwrap();
    }

    fn entry(fx: &Fx, n: u64) -> Pr {
        load(&fx.repo).unwrap().prs.into_iter().find(|p| p.number == n).unwrap()
    }

    fn check(fx: &Fx, sha: &str, name: &str, conclusion: &str) {
        fx.gh(&["checks", "set", SLUG, sha, name, "completed", conclusion]);
    }

    fn verified(fx: &Fx, id: &str) -> String {
        fx.jobs.job(id).unwrap().verified_sha.unwrap()
    }

    fn lands(fx: &Fx) -> usize {
        load(&fx.repo).unwrap().log.iter().filter(|s| s.kind == "land" && s.status != "started" && s.note.starts_with("landed on")).count()
    }

    /// R1, R29: the CI judge.
    #[test]
    fn the_ci_judge_never_finds_green_in_nothing() {
        let c = |name: &str, result: CheckResult, id: Option<u64>| Check { name: name.into(), result, id, run: None, summary: String::new() };
        let named = Ci { wait: true, required: vec!["test".into()] };
        let every = Ci::default();
        use CheckResult::*;
        assert_eq!(ci_verdict(&[c("test", Success, Some(1))], &named, &[]), Verdict::Green);
        assert_eq!(ci_verdict(&[c("lint", Success, Some(1))], &named, &[]), Verdict::Pending, "a named check missing");
        assert!(matches!(ci_verdict(&[c("test", Failed, Some(1))], &named, &[]), Verdict::Failed(f) if f.len() == 1));
        assert_eq!(ci_verdict(&[c("test", Other("skipped".into()), Some(1))], &named, &[]), Verdict::Owner("required check test was skipped".into()));
        assert_eq!(ci_verdict(&[], &every, &[]), Verdict::Pending, "zero checks are never green");
        assert_eq!(ci_verdict(&[c("a", Success, Some(1)), c("b", Other("skipped".into()), Some(2))], &every, &[]), Verdict::Green);
        assert_eq!(ci_verdict(&[c("a", Success, Some(1)), c("b", Pending, Some(2))], &every, &[]), Verdict::Pending);
        assert_eq!(ci_verdict(&[c("b", Other("neutral".into()), Some(2))], &every, &[]), Verdict::Pending, "nothing succeeded");
        assert!(matches!(ci_verdict(&[c("a", Success, Some(1)), c("ci/x", Failed, None)], &every, &[]), Verdict::Failed(_)), "a status error");
        assert_eq!(ci_verdict(&[c("test", Success, None)], &named, &[]), Verdict::Green, "a status success satisfies a named check");
        assert!(matches!(ci_verdict(&[c("test", Success, None), c("test", Failed, Some(3))], &named, &[]), Verdict::Failed(_)), "a stray success never hides a failure");
        assert_eq!(ci_verdict(&[c("test", Success, None), c("test", Pending, Some(3))], &named, &[]), Verdict::Pending);
        assert_eq!(ci_verdict(&[c("test", Failed, Some(7))], &named, &[7]), Verdict::Pending, "the run forge reran");
    }

    /// OD10: a stored value is caught in base64 at each offset inside a longer encoded text.
    #[test]
    fn base64_forms_catch_a_value_at_every_offset() {
        let value = "sk_live_12345678";
        let forms = base64_forms(value);
        for prefix in ["", "x", "xy", "xyz"] {
            let mut child = Command::new("base64").args(["-w", "0"]).stdin(Stdio::piped()).stdout(Stdio::piped()).spawn().unwrap();
            child.stdin.take().unwrap().write_all(format!("{prefix}{value};").as_bytes()).unwrap();
            let enc = String::from_utf8(child.wait_with_output().unwrap().stdout).unwrap();
            assert!(forms.iter().any(|f| enc.contains(f.as_str())), "{prefix:?}: {enc} has none of {forms:?}");
        }
        assert!(forms.iter().all(|f| f.len() >= 16));
    }

    /// R2, R31: a task lands as exactly its verified commit after green CI; only a fast-forward push to the base.
    #[test]
    fn a_task_lands_on_main_as_its_verified_commit_after_green_ci() {
        let Some(fx) = new() else { return };
        to_main(&fx, &["test"], true);
        let v = open(&fx, &[("T1", "1795662000001-agent", &[("hello.txt", "hello\n")])]);
        let (id, sha) = (&v[0].0, &v[0].1);
        let before = fx.on_github("main");
        assert_eq!(entry(&fx, 1).ci, "pending");
        look(&fx);
        assert_eq!(fx.on_github("main"), before, "nothing lands before CI");
        assert_eq!(fx.task_of("T1").note.as_deref(), Some("Pull request #1: waiting for CI"));
        check(&fx, sha, "test", "success");
        look(&fx);
        assert_eq!(fx.on_github("main").as_deref(), Some(sha.as_str()));
        assert_eq!(fx.rev("refs/forge/github/main").as_deref(), Some(sha.as_str()));
        assert_eq!(fx.rev("refs/heads/main").as_deref(), Some(sha.as_str()), "local main follows");
        let t = fx.task_of("T1");
        assert_eq!((t.status, t.note.as_deref(), t.pr), (TaskStatus::Done, Some("Landed on main: pull request #1"), None));
        assert!(!Path::new(fx.jobs.job(id).unwrap().worktree.as_deref().unwrap()).exists(), "its clone is removed");
        let f = load(&fx.repo).unwrap();
        assert!(f.log.iter().any(|s| s.kind == "land" && s.status == "done" && s.sha.as_deref() == Some(sha.as_str())));
        assert_eq!(f.prs[0].state, "merged");
        look(&fx);
        assert_eq!(lands(&fx), 1, "landed once");

        // Every argument list: never forced; the only push to the base is the verified commit.
        let calls = GIT_CALLS.lock().unwrap().clone();
        let gh: Vec<Vec<String>> = fx.calls().lines().map(|l| l.split(' ').map(String::from).collect()).collect();
        let mut to_base = 0;
        for args in calls.iter().chain(gh.iter()) {
            for a in args {
                assert!(!["--force", "--force-with-lease", "--mirror", "--delete", "-f"].contains(&a.as_str()), "{args:?}");
                assert!(!a.starts_with('+') || a.contains(":refs/forge/github-fetched/"), "{args:?}");
                if a.ends_with(":refs/heads/main") {
                    assert_eq!(a, &format!("{sha}:refs/heads/main"), "{args:?}");
                    to_base += 1;
                }
            }
        }
        assert_eq!(to_base, 1);
    }

    /// R3, R4: every-check green must hold for a second look; with CI off forge lands at the next look.
    #[test]
    fn every_check_green_holds_for_two_looks_and_no_ci_lands_at_once() {
        let Some(fx) = new() else { return };
        to_main(&fx, &[], true);
        let v = open(&fx, &[("T1", "1795662000002-agent", &[("a1.txt", "1\n")])]);
        let sha = &v[0].1;
        let before = fx.on_github("main");
        check(&fx, sha, "lint", "success");
        look(&fx);
        assert_eq!((entry(&fx, 1).ci.as_str(), entry(&fx, 1).green_at != 0, fx.on_github("main")), ("pending", true, before.clone()), "the first green look only records it");
        fx.gh(&["checks", "set", SLUG, sha, "late", "queued"]);
        look(&fx);
        assert_eq!((entry(&fx, 1).ci.as_str(), entry(&fx, 1).green_at), ("pending", 0), "a late check stops it");
        check(&fx, sha, "late", "success");
        look(&fx);
        assert_eq!(fx.on_github("main"), before);
        look(&fx);
        assert_eq!(fx.on_github("main").as_deref(), Some(sha.as_str()));

        let mut p = load(&fx.repo).unwrap().policy;
        p.ci.wait = false;
        set_policy(&fx.repo, p, None).unwrap();
        let (id2, sha2) = fx.task("1795662000003-agent", "Task T2", &[("a2.txt", "2\n")]);
        fx.team(&[("T2", &id2, "merging", None)]);
        pr_open(&fx, "T2", &id2);
        assert_eq!(entry(&fx, 2).ci, "green");
        look(&fx);
        assert_eq!(fx.on_github("main").as_deref(), Some(sha2.as_str()));
    }

    /// R5, R16, R23 (raising): protection refuses, unknown names warn, earlier PRs and hand-started or outside-text
    /// work stop at their PRs, a green entry reads CI again after a raise.
    #[test]
    fn raising_to_main_refuses_protection_and_only_main_shipped_work_lands() {
        let Some(fx) = new() else { return };
        git_in(fx.root(), &["remote", "remove", "origin"]);
        let main_policy = Ship { level: "main".into(), ci: Ci { wait: true, required: vec!["test".into()] }, ..Default::default() };
        assert!(raise_check(&fx.repo, &main_policy).problems.join(" | ").contains("create the repository at Pull request first, then raise it to Land on main"));
        git_in(fx.root(), &["remote", "add", "origin", "https://github.com/owner/sandbox.git"]);

        fx.raise();
        let (a, _) = fx.task("1795662000004-agent", "Task T1", &[("features.json", "{\"features\": [{\"id\": \"x\", \"path\": null}]}\n")]);
        let (o, _) = fx.task("1795662000005-agent", "Task T3", &[("o.txt", "o\n")]);
        let (solo, solo_sha) = fx.task("1795662000006-agent", "By hand", &[("s.txt", "s\n")]);
        fx.team(&[("T1", &a, "merging", None), ("T3", &o, "merging", Some("GitHub issues #4"))]);
        pr_open(&fx, "T1", &a);
        pr_open(&fx, "T3", &o);
        fx.jobs.merge(&solo, false, false).unwrap();
        assert!(load(&fx.repo).unwrap().prs.iter().all(|p| p.ci.is_empty()));

        for (how, refusal) in [("classic", "GitHub protects main (branch protection): forge never lands on a protected branch. Keep the project at Pull request"), ("ruleset", "GitHub protects main (a ruleset)")] {
            fx.gh(&["protect", SLUG, "main", how]);
            let e = set_policy(&fx.repo, main_policy.clone(), None).unwrap_err().to_string();
            assert!(e.contains(refusal), "{e}");
        }
        fx.gh(&["protect", SLUG, "main", "off"]);
        fx.gh(&["fail-protection", SLUG, "on"]);
        assert!(set_policy(&fx.repo, main_policy.clone(), None).unwrap_err().to_string().contains("forge could not read GitHub's protection of main"));
        fx.gh(&["fail-protection", SLUG, "off"]);
        assert_eq!(load(&fx.repo).unwrap().policy.level, "pr");
        let r = raise_check(&fx.repo, &Ship { ci: Ci { wait: true, required: vec!["nope".into()] }, ..main_policy.clone() });
        assert!(r.ok, "{:?}", r.problems);
        assert_eq!(r.warnings, ["check nope did not run on main's latest commit: check the name"]);
        assert_eq!(r.ci, "Forge lands a task when CI check nope is green on its exact commit");
        set_policy(&fx.repo, main_policy.clone(), None).unwrap();
        assert_eq!(load(&fx.repo).unwrap().log.last().unwrap().note, "set to Land on main");
        assert!(load(&fx.repo).unwrap().prs.iter().all(|p| p.ci == "stop"), "PRs opened at Pull request stay pull requests");
        set_policy(&fx.repo, Ship { level: "pr".into(), ..main_policy.clone() }, None).unwrap();
        assert_eq!(load(&fx.repo).unwrap().log.last().unwrap().note, "set to Pull request");
        set_policy(&fx.repo, main_policy.clone(), None).unwrap();
        assert!(load(&fx.repo).unwrap().prs.iter().all(|p| p.ci == "stop"), "stopped across main, pr, main");

        // Shipped at main: outside text and a hand-started job stop; a plain task waits for CI.
        let (o2, o2_sha) = fx.task("1795662000007-agent", "Task T5", &[("o2.txt", "o\n")]);
        let (solo2, solo2_sha) = fx.task("1795662000008-agent", "By hand again", &[("s2.txt", "s\n")]);
        let (p4, _) = fx.task("1795662000009-agent", "Task T4", &[("p4.txt", "p\n")]);
        fx.team(&[("T1", &a, "review", None), ("T3", &o, "review", Some("GitHub issues #4")), ("T5", &o2, "merging", Some("GitHub issues #5")), ("T4", &p4, "merging", None)]);
        review(&fx, "T1", 1);
        review(&fx, "T3", 2);
        let n5 = pr_open(&fx, "T5", &o2);
        assert!(fx.jobs.merge(&solo2, false, false).unwrap().starts_with(PR_OPEN));
        let n4 = pr_open(&fx, "T4", &p4);
        assert_eq!((entry(&fx, n5).ci.as_str(), entry(&fx, n4).ci.as_str()), ("stop", "pending"));
        assert_eq!(load(&fx.repo).unwrap().prs.iter().filter(|p| p.ci == "stop").count(), 5);
        let before = fx.on_github("main");
        for sha in [&o2_sha, &solo2_sha, &solo_sha] {
            check(&fx, sha, "test", "success");
        }
        look(&fx);
        look(&fx);
        assert_eq!(fx.on_github("main"), before, "stopped entries never land");
        // A green entry reads CI again after main, pr, main.
        with_ship(&fx.repo, |f| f.prs.iter_mut().filter(|p| p.number == n4).for_each(|p| p.ci = "green".into())).unwrap();
        set_policy(&fx.repo, Ship { level: "pr".into(), ..main_policy.clone() }, None).unwrap();
        set_policy(&fx.repo, main_policy, None).unwrap();
        assert_eq!((entry(&fx, n4).ci.as_str(), entry(&fx, n4).green_at), ("pending", 0));
    }

    /// R6: one rerun of a failed Actions check, then back to the worker with CI's log, stored values removed; a failed
    /// commit status goes back at once.
    #[test]
    fn a_failed_check_is_rerun_once_then_goes_back_with_a_clean_log() {
        let Some(fx) = new() else { return };
        std::fs::write(fx.root().join(".env"), "STRIPE_KEY=sk_live_12345678\n").unwrap();
        to_main(&fx, &["test"], true);
        let v = open(&fx, &[("T1", "1795662000010-agent", &[("a1.txt", "1\n")]), ("T2", "1795662000011-agent", &[("a2.txt", "2\n")])]);
        let (sha, sha2) = (&v[0].1, &v[1].1);
        let mut child = Command::new("base64").args(["-w", "0"]).stdin(Stdio::piped()).stdout(Stdio::piped()).spawn().unwrap();
        child.stdin.take().unwrap().write_all(b"token=sk_live_12345678;").unwrap();
        let encoded = String::from_utf8(child.wait_with_output().unwrap().stdout).unwrap();
        fx.gh(&["log", "set", SLUG, "41", &format!("setup ok\nusing sk_live_12345678 here\nheader {encoded}\nError: expected hello")]);
        fx.gh(&["checks", "set", SLUG, sha, "test", "completed", "failure", "41"]);
        fx.gh(&["statuses", "set", SLUG, sha2, "test", "failure"]);
        look(&fx);
        assert!(fx.calls().contains("run rerun 41 --failed --repo owner/sandbox"), "{}", fx.calls());
        assert_eq!(entry(&fx, 1).failed_runs, [1]);
        assert_eq!(fx.task_of("T1").note.as_deref(), Some("Pull request #1: check test failed; forge reran it once"));
        let t2 = fx.task_of("T2");
        assert_eq!((t2.status, t2.attempts, entry(&fx, 2).ci.as_str()), (TaskStatus::Todo, 1, "rework"), "a failed status has no rerun");
        assert_eq!(fx.calls().matches("run rerun").count(), 1);
        look(&fx);
        assert_eq!(fx.task_of("T1").status, TaskStatus::Review, "the rerun is pending");
        fx.gh(&["checks", "set", SLUG, sha, "test", "completed", "failure", "41"]);
        look(&fx);
        let t = fx.task_of("T1");
        assert_eq!((t.status, t.attempts, t.pr, entry(&fx, 1).ci.as_str()), (TaskStatus::Todo, 1, None, "rework"));
        let fb = t.feedback.unwrap();
        assert!(fb.starts_with("CI failed on GitHub (pull request #1):\n") && fb.contains("Error: expected hello") && fb.contains("setup ok"), "{fb}");
        assert!(!fb.contains("sk_live") && !fb.contains(&encoded) && !fb.contains("header"), "{fb}");
        assert_eq!(fx.calls().matches("run rerun").count(), 1, "one rerun per commit");
    }

    /// R7, R8, R10, R23 (landing): silent CI and a skipped named check go to the owner; Ship it lands without CI, but
    /// never on a protected base; unreadable protection lands nothing; a merge on GitHub still finishes a task.
    #[test]
    fn the_owner_decides_silent_or_skipped_ci_and_protection_stops_a_landing() {
        let Some(fx) = new() else { return };
        to_main(&fx, &["test"], true);
        let v = open(&fx, &[("T1", "1795662000012-agent", &[("a1.txt", "1\n")]), ("T2", "1795662000013-agent", &[("a2.txt", "2\n")]), ("T3", "1795662000014-agent", &[("a3.txt", "3\n")])]);
        with_ship(&fx.repo, |f| f.prs[0].ci_since = now_secs() - 61 * 60).unwrap();
        check(&fx, &v[1].1, "test", "skipped");
        look(&fx);
        let t1 = fx.task_of("T1");
        assert_eq!((t1.status, t1.awaiting_lead, t1.pr), (TaskStatus::Blocked, false, Some(1)));
        assert_eq!(t1.note.as_deref(), Some("CI gave no result for 60 minutes: press Ship it, or merge or close pull request #1 on GitHub"));
        assert_eq!(fx.jobs.job(&v[0].0).unwrap().review.as_deref(), Some("pr #1 waits for you"));
        assert_eq!((entry(&fx, 1).ci.as_str(), entry(&fx, 1).handoff.as_deref()), ("owner", Some("ci")));
        assert_eq!(entry(&fx, 2).why.as_deref(), Some("required check test was skipped"));
        assert_eq!(fx.task_of("T2").status, TaskStatus::Blocked);

        // Ship it on T2: green without waiting; then protection appears before the landing.
        let job2 = fx.jobs.job(&v[1].0).unwrap();
        shown_commit_matches(&job2, Some(&v[1].1)).unwrap();
        assert_eq!(fx.jobs.merge(&v[1].0, false, true).unwrap(), "opened pull request #2: https://github.com/owner/sandbox/pull/2");
        assert_eq!(entry(&fx, 2).ci, "green");
        assert!(load(&fx.repo).unwrap().log.iter().any(|s| s.note == "the owner chose to land it"));
        assert_eq!((fx.task_of("T2").status, fx.task_of("T2").pr), (TaskStatus::Review, Some(2)));
        let before = fx.on_github("main");
        fx.gh(&["protect", SLUG, "main", "classic"]);
        look(&fx);
        assert_eq!((entry(&fx, 2).ci.as_str(), fx.on_github("main")), ("stop", before.clone()));
        let t2 = fx.task_of("T2");
        assert_eq!(t2.status, TaskStatus::Review);
        assert!(t2.note.unwrap().ends_with("forge stops at the pull request; merge or close it on GitHub"));

        // Unreadable protection: nothing pushed, still green; readable again: it lands.
        fx.gh(&["protect", SLUG, "main", "off"]);
        fx.gh(&["fail-protection", SLUG, "on"]);
        check(&fx, &v[2].1, "test", "success");
        look(&fx);
        assert_eq!((entry(&fx, 3).ci.as_str(), fx.on_github("main")), ("green", before));
        fx.gh(&["fail-protection", SLUG, "off"]);
        look(&fx);
        assert_eq!(fx.on_github("main").as_deref(), Some(v[2].1.as_str()));

        // T1 is merged on GitHub by a person: done, as at C2a.
        fx.gh(&["pr", "merge", "1", "--repo", SLUG, "--squash"]);
        look(&fx);
        assert_eq!(fx.task_of("T1").status, TaskStatus::Done);
    }

    /// R11, R12, R17, R30: after a forge landing the other task is combined by forge itself (attributes and drivers of
    /// the agent's clone ignored), checked by forge only, and lands after CI; auto-merge off asks nothing again.
    #[test]
    fn forge_updates_a_task_after_another_landed_without_another_review() {
        let Some(fx) = new() else { return };
        std::fs::write(fx.root().join("a.txt"), "one\ntwo\nthree\n").unwrap();
        git_in(fx.root(), &["commit", "-qam", "longer a"]);
        git_in(fx.root(), &["push", "-q", &fx.bare().to_string_lossy(), "HEAD:main"]);
        to_main(&fx, &["test"], true);
        let v = open(&fx, &[("T1", "1795662000015-agent", &[("a.txt", "zero\none\ntwo\nthree\n")]), ("T2", "1795662000016-agent", &[("a.txt", "one\ntwo\nthree\nfour\n"), (".gitattributes", "a.txt merge=evil\n")])]);
        let wt2 = fx.jobs.job(&v[1].0).unwrap().worktree.unwrap();
        git_in(Path::new(&wt2), &["config", "merge.evil.driver", "sh -c 'echo pwned > %A'"]);
        crate::team::with_team(&fx.repo, |t| {
            t.auto_merge = false;
            Ok(())
        })
        .unwrap();
        let jobs_before = fx.task_of("T2").jobs.len();
        // Security review (C3): the checkout's own signing config never runs a program in forge's commit.
        git_in(fx.root(), &["config", "commit.gpgSign", "true"]);
        git_in(fx.root(), &["config", "gpg.program", "false"]);
        check(&fx, &v[0].1, "test", "success");
        check(&fx, &v[1].1, "test", "success");
        look(&fx);
        assert_eq!(fx.on_github("main").as_deref(), Some(v[0].1.as_str()), "the first green lands");
        assert_eq!(entry(&fx, 2).ci, "green");
        look(&fx);
        let m = verified(&fx, &v[1].0);
        assert_ne!(m, v[1].1);
        let parents = crate::store::git(fx.root(), &["rev-list", "--parents", "-n", "1", &m]).unwrap();
        assert_eq!(parents, format!("{m} {} {}", v[1].1, v[0].1));
        assert_eq!(crate::store::git(fx.root(), &["log", "-1", "--format=%an <%ae>|%cn|%s", &m]).unwrap(), format!("forge <forge@localhost>|forge|Merge GitHub's main into {} (forge)", entry(&fx, 2).branch));
        assert_eq!(crate::store::git(Path::new(&wt2), &["rev-parse", "HEAD"]).as_deref(), Some(m.as_str()));
        assert_eq!(crate::store::git(fx.root(), &["show", &format!("{m}:a.txt")]).unwrap(), "zero\none\ntwo\nthree\nfour", "the clone's merge driver never ran");
        let plain = crate::store::git(fx.root(), &["merge-tree", "--write-tree", &v[0].1, &v[1].1]).unwrap();
        assert_eq!(crate::store::git(fx.root(), &["rev-parse", &format!("{m}^{{tree}}")]).as_deref(), Some(plain.as_str()));
        let t2 = fx.task_of("T2");
        assert_eq!((t2.status, t2.pr, t2.base_rounds, t2.jobs.len(), t2.verify_job), (TaskStatus::Review, Some(2), 0, jobs_before, None), "no verifier or Spark ran");
        assert_eq!(fx.on_github(&entry(&fx, 2).branch).as_deref(), Some(m.as_str()));
        assert_eq!((entry(&fx, 2).ci.as_str(), entry(&fx, 2).sha.as_str()), ("pending", m.as_str()));
        check(&fx, &m, "test", "success");
        look(&fx);
        assert_eq!(fx.on_github("main").as_deref(), Some(m.as_str()));
        assert_eq!(fx.task_of("T2").status, TaskStatus::Done);
    }

    /// R13: a conflict goes back to the worker with GitHub's newer version in its clone; nothing is pushed.
    #[test]
    fn a_conflicting_update_goes_back_to_the_worker() {
        let Some(fx) = new() else { return };
        to_main(&fx, &["test"], true);
        let v = open(&fx, &[("T1", "1795662000017-agent", &[("a.txt", "t1\n")]), ("T2", "1795662000018-agent", &[("a.txt", "t2\n")])]);
        check(&fx, &v[0].1, "test", "success");
        look(&fx);
        let branch = entry(&fx, 2).branch;
        look(&fx);
        let t2 = fx.task_of("T2");
        assert_eq!((t2.status, t2.pr, t2.attempts, t2.verify_job, entry(&fx, 2).ci.as_str()), (TaskStatus::Todo, None, 0, None, "rework"));
        assert!(t2.feedback.unwrap().contains("conflicts with your branch in: a.txt"));
        let wt2 = fx.jobs.job(&v[1].0).unwrap().worktree.unwrap();
        assert_eq!(crate::store::git(Path::new(&wt2), &["rev-parse", "refs/remotes/origin/main"]), fx.rev("refs/forge/github/main"));
        assert_eq!(fx.on_github(&branch).as_deref(), Some(v[1].1.as_str()));
    }

    /// R9, R14: outside movement counts rounds (also when hidden behind a forge landing); the third goes to the owner,
    /// whose Ship it starts counting again.
    #[test]
    fn main_moving_from_outside_three_times_goes_to_the_owner() {
        let Some(fx) = new() else { return };
        to_main(&fx, &["test"], true);
        let v = open(&fx, &[("T1", "1795662000019-agent", &[("a1.txt", "1\n")])]);
        for round in 1..=2u32 {
            fx.github_commit(&[(&format!("c{round}.txt"), "c\n")]);
            look(&fx);
            assert_eq!(fx.task_of("T1").base_rounds, round);
            assert_eq!(entry(&fx, 1).ci, "pending");
        }
        let m2 = verified(&fx, &v[0].0);
        fx.github_commit(&[("c3.txt", "c\n")]);
        look(&fx);
        let t = fx.task_of("T1");
        assert_eq!((t.status, t.pr, verified(&fx, &v[0].0)), (TaskStatus::Blocked, Some(1), m2.clone()), "no third update");
        assert_eq!(t.note.as_deref(), Some("GitHub's main moved 3 times from outside forge while this task waited: press Ship it, or merge or close pull request #1 on GitHub"));
        fx.jobs.merge(&v[0].0, false, true).unwrap();
        assert_eq!((fx.task_of("T1").base_rounds, entry(&fx, 1).ci.as_str(), fx.task_of("T1").status), (0, "pending", TaskStatus::Review));
        look(&fx);
        assert_ne!(verified(&fx, &v[0].0), m2, "updated again");
        assert_eq!(fx.task_of("T1").base_rounds, 1);

        // Hidden behind a forge landing: T3's update counts the outside commit T2's landing covered.
        let w = open(&fx, &[("T2", "1795662000020-agent", &[("b2.txt", "2\n")]), ("T3", "1795662000021-agent", &[("b3.txt", "3\n")])]);
        fx.github_commit(&[("c4.txt", "c\n")]);
        look(&fx);
        let t2m = verified(&fx, &w[0].0);
        check(&fx, &t2m, "test", "success");
        look(&fx);
        assert_eq!(fx.task_of("T2").status, TaskStatus::Done);
        look(&fx);
        assert_eq!(fx.task_of("T3").base_rounds, 1);
    }

    /// R15: forge's updated commit asks again when it touches the ask list; features.json asks at level main.
    #[test]
    fn an_updated_ask_list_change_waits_for_ship_it_again() {
        let Some(fx) = new() else { return };
        to_main(&fx, &["test"], true);
        let (a, _) = fx.task("1795662000022-agent", "Task T1", &[(".github/workflows/ci.yml", "on: push\n")]);
        let (b, sha_b) = fx.task("1795662000023-agent", "Task T2", &[("b.txt", "b\n")]);
        let (c, _) = fx.task("1795662000024-agent", "Task T3", &[("features.json", "{\"features\": [{\"id\": \"y\", \"path\": null}]}\n")]);
        fx.team(&[("T1", &a, "merging", None), ("T2", &b, "merging", None), ("T3", &c, "merging", None)]);
        assert!(fx.jobs.merge(&a, false, false).unwrap_err().to_string().starts_with(ASK_WAIT));
        assert!(fx.jobs.merge(&a, false, true).unwrap().starts_with(PR_OPEN));
        review(&fx, "T1", 1);
        assert_eq!(pr_open(&fx, "T2", &b), 2);
        assert_eq!(format!("{:#}", fx.jobs.merge(&c, false, false).unwrap_err()), "waits for your Ship it: touches features.json");
        check(&fx, &sha_b, "test", "success");
        look(&fx);
        assert_eq!(fx.task_of("T2").status, TaskStatus::Done);
        look(&fx);
        let t1 = fx.task_of("T1");
        assert_eq!((t1.status, t1.pr, entry(&fx, 1).ci.as_str(), entry(&fx, 1).handoff.as_deref()), (TaskStatus::Blocked, Some(1), "owner", Some("ask")));
        assert_eq!(fx.jobs.job(&a).unwrap().review.as_deref(), Some("pr #1 waits for you"));
        let m = verified(&fx, &a);
        shown_commit_matches(&fx.jobs.job(&a).unwrap(), Some(&m)).unwrap();
        assert!(fx.jobs.merge(&a, false, true).unwrap().starts_with("opened pull request #1"));
        assert_eq!((fx.task_of("T1").status, entry(&fx, 1).ci.as_str(), entry(&fx, 1).sha.as_str()), (TaskStatus::Review, "pending", m.as_str()));
    }

    /// R18, R19: a memory wait during the re-ship keeps it for the next look; a cancelled task's green entry never lands.
    #[test]
    fn a_waiting_reship_is_retried_and_a_cancelled_task_never_lands() {
        let Some(fx) = new() else { return };
        to_main(&fx, &["test"], true);
        let v = open(&fx, &[("T1", "1795662000025-agent", &[("a1.txt", "1\n")]), ("T2", "1795662000026-agent", &[("a2.txt", "2\n")])]);
        check(&fx, &v[0].1, "test", "success");
        look(&fx);
        let settings = fx.home.path().join("app/settings.json");
        write_json(&settings, &json!({ "neverShip": ["/nowhere/never"], "memoryFreeGB": 64 })).unwrap();
        look(&fx);
        let m = verified(&fx, &v[1].0);
        assert_eq!((entry(&fx, 2).ci.as_str(), fx.task_of("T2").status, fx.task_of("T2").pr), ("reship", TaskStatus::Review, Some(2)));
        write_json(&settings, &json!({ "neverShip": ["/nowhere/never"], "memoryFreeGB": 0.5 })).unwrap();
        look(&fx);
        assert_eq!((entry(&fx, 2).ci.as_str(), entry(&fx, 2).sha.as_str()), ("pending", m.as_str()));
        // Cancelled with a green entry: nothing lands.
        crate::team::with_team(&fx.repo, |t| {
            t.tasks[1].status = TaskStatus::Cancelled;
            Ok(())
        })
        .unwrap();
        check(&fx, &m, "test", "success");
        let before = fx.on_github("main");
        look(&fx);
        look(&fx);
        assert_eq!(fx.on_github("main"), before);
    }

    /// R22, R24, R25, R27, R28: waiting for Accept, a crash after the landing push, a push between fetch and push,
    /// fairness between green entries, a changed PR head.
    #[test]
    fn landings_survive_crashes_races_and_changed_heads() {
        let Some(fx) = new() else { return };
        to_main(&fx, &["test"], true);
        // R24: crash after pushing T1 (it changed forge.json, shipped with Ship it).
        let (a, sha_a) = fx.task("1795662000027-agent", "Task T1", &[("forge.json", "{\"version\": 2, \"checks\": [], \"verifiers\": [], \"method\": { \"gate\": true, \"requireVerification\": true, \"protectConfig\": true, \"sparks\": false }, \"x\": 1}\n")]);
        fx.team(&[("T1", &a, "merging", None)]);
        fx.jobs.merge(&a, false, true).unwrap();
        review(&fx, "T1", 1);
        git_in(&fx.bare(), &["update-ref", "refs/heads/main", &sha_a]);
        with_ship(&fx.repo, |f| f.log.push(Step { sha: Some(sha_a.clone()), number: Some(1), ..step("land") })).unwrap();
        GIT_CALLS.lock().unwrap().clear();
        look(&fx);
        let f = load(&fx.repo).unwrap();
        assert_eq!((f.waiting.github.as_deref(), fx.rev("refs/forge/github/main").as_deref()), (None, Some(sha_a.as_str())), "forge's own landing is followed without Accept");
        assert!(f.log.iter().any(|s| s.note == "followed forge's own landing"));
        assert_eq!(fx.task_of("T1").note.as_deref(), Some("Landed on main: pull request #1"));
        assert!(!GIT_CALLS.lock().unwrap().iter().any(|a| a.contains(&"push".to_string())), "no second push");
        // The same when GitHub does not mark the PR merged: the already-contained check finishes it.
        fx.gh(&["no-auto-merge", SLUG, "on"]);
        let (b, sha_b) = fx.task("1795662000028-agent", "Task T2", &[("b.txt", "b\n")]);
        fx.team(&[("T1", &a, "done", None), ("T2", &b, "merging", None)]);
        pr_open(&fx, "T2", &b);
        git_in(&fx.bare(), &["update-ref", "refs/heads/main", &sha_b]);
        with_ship(&fx.repo, |f| f.log.push(Step { sha: Some(sha_b.clone()), number: Some(2), ..step("land") })).unwrap();
        look(&fx);
        assert_eq!(fx.task_of("T2").status, TaskStatus::Done);
        fx.gh(&["no-auto-merge", SLUG, "off"]);

        // R27: of two green entries the one with the older last try goes first; R28: a changed head stops.
        let w = open(&fx, &[("T3", "1795662000029-agent", &[("c3.txt", "3\n")]), ("T4", "1795662000030-agent", &[("c4.txt", "4\n")]), ("T5", "1795662000031-agent", &[("c5.txt", "5\n")])]);
        with_ship(&fx.repo, |f| f.prs.iter_mut().filter(|p| p.number == 3).for_each(|p| p.last_try = now_secs())).unwrap();
        check(&fx, &w[0].1, "test", "success");
        check(&fx, &w[1].1, "test", "success");
        look(&fx);
        assert_eq!(fx.on_github("main").as_deref(), Some(w[1].1.as_str()), "the entry tried longest ago lands first");
        // T5 green; its branch gets a commit on GitHub before forge lands it.
        with_ship(&fx.repo, |f| f.prs.iter_mut().filter(|p| p.number == 5).for_each(|p| p.ci = "green".into())).unwrap();
        let branch = entry(&fx, 5).branch;
        let dir = fx.home.path().join("extra");
        git_in(fx.home.path(), &["clone", "-q", "-b", &branch, &fx.bare().to_string_lossy(), &dir.to_string_lossy()]);
        std::fs::write(dir.join("extra.txt"), "x\n").unwrap();
        git_in(&dir, &["add", "-A"]);
        commit(&dir, &["-qm", "extra"]);
        git_in(&dir, &["push", "-q", "origin", &format!("HEAD:{branch}")]);
        land(&fx.jobs, &fx.repo, 5, &fx.g()).unwrap();
        assert_eq!(entry(&fx, 5).ci, "stop");
        assert_eq!(entry(&fx, 5).why.as_deref(), Some("pull request #5 was changed on GitHub after forge verified it"));
        assert!(fx.task_of("T5").note.unwrap().starts_with("pull request #5 was changed on GitHub after forge verified it: forge stops"));

        // R25: a collaborator pushes between forge's fetch and its push: GitHub refuses, nothing recorded as landed.
        look(&fx);
        let t3 = verified(&fx, &w[0].0);
        check(&fx, &t3, "test", "success");
        let root = fx.home.path().to_path_buf();
        let bare = fx.bare();
        BETWEEN_FETCH_AND_PUSH.with(|h| {
            *h.borrow_mut() = Some(Box::new(move || {
                let dir = root.join(format!("race-{}", crate::auth::random_hex(3)));
                git_in(&root, &["clone", "-q", &bare.to_string_lossy(), &dir.to_string_lossy()]);
                std::fs::write(dir.join("race.txt"), "r\n").unwrap();
                git_in(&dir, &["add", "-A"]);
                commit(&dir, &["-qm", "race"]);
                git_in(&dir, &["push", "-q", "origin", "HEAD:main"]);
            }))
        });
        look(&fx);
        BETWEEN_FETCH_AND_PUSH.with(|h| *h.borrow_mut() = None);
        assert!(load(&fx.repo).unwrap().log.iter().any(|s| s.kind == "land" && s.status == "failed"));
        assert_eq!((fx.task_of("T3").status, entry(&fx, 3).ci.as_str()), (TaskStatus::Review, "green"));
        look(&fx);
        assert_ne!(verified(&fx, &w[0].0), t3, "the next look updates it");

        // R22: an owner-owned change on GitHub waits for Accept: nothing lands, the green task says why.
        let t3m = verified(&fx, &w[0].0);
        fx.github_commit(&[(".forge/checks/x.sh", "exit 0\n")]);
        check(&fx, &t3m, "test", "success");
        look(&fx);
        look(&fx);
        assert!(load(&fx.repo).unwrap().waiting.github.is_some());
        assert_eq!(fx.task_of("T3").note.as_deref(), Some("Pull request #3: waits for you to accept GitHub's newer version (Release tab)"));
        assert_ne!(fx.on_github("main").as_deref(), Some(t3m.as_str()));
    }

    /// R26: the release worker waits for the merge lock in the background while looks go on, and a panic clears its
    /// flag and slot.
    #[test]
    fn a_landing_waits_for_the_merge_lock_while_looks_go_on() {
        let Some(fx) = new() else { return };
        to_main(&fx, &["test"], true);
        let v = open(&fx, &[("T1", "1795662000032-agent", &[("a1.txt", "1\n")])]);
        check(&fx, &v[0].1, "test", "success");
        struct Env;
        impl Drop for Env {
            fn drop(&mut self) {
                SPAWN_WORKER.store(false, std::sync::atomic::Ordering::SeqCst);
                PANIC_IN_WORKER.store(false, std::sync::atomic::Ordering::SeqCst);
                for k in ["FORGE_TEST_RUNTIME", "FORGE_TEST_GH", "FORGE_TEST_GITHUB"] {
                    unsafe { std::env::remove_var(k) };
                }
            }
        }
        let _env = Env;
        unsafe {
            std::env::set_var("FORGE_TEST_RUNTIME", "1");
            std::env::set_var("FORGE_TEST_GH", fake_gh());
            std::env::set_var("FORGE_TEST_GITHUB", &fx.github);
        }
        SPAWN_WORKER.store(true, std::sync::atomic::Ordering::SeqCst);
        let rt = tokio::runtime::Builder::new_multi_thread().worker_threads(1).enable_all().build().unwrap();
        let _in_rt = rt.enter();
        let wait = |what: &str, f: &dyn Fn() -> bool| {
            for _ in 0..600 {
                if f() {
                    return;
                }
                std::thread::sleep(std::time::Duration::from_millis(50));
            }
            panic!("timed out waiting for {what}");
        };
        let lock = crate::jobs::merge_lock(fx.root());
        let held = lock.lock().unwrap();
        let before = fx.on_github("main");
        poll_prs(&fx.jobs, &fx.repo, &fx.g()).unwrap();
        wait("the worker's flag", &|| wants_lock(&fx.repo));
        let calls = fx.calls().lines().count();
        look(&fx);
        assert!(fx.calls().lines().count() > calls, "the look still asks GitHub");
        assert_eq!(fx.on_github("main"), before, "nothing lands while the lock is held");
        assert!(ACTING.lock().unwrap().contains(&fx.repo), "one worker");
        drop(held);
        wait("the landing", &|| fx.task_of("T1").status == TaskStatus::Done);
        wait("the worker to end", &|| !ACTING.lock().unwrap().contains(&fx.repo) && !wants_lock(&fx.repo));
        assert_eq!(fx.on_github("main").as_deref(), Some(v[0].1.as_str()));
        PANIC_IN_WORKER.store(true, std::sync::atomic::Ordering::SeqCst);
        start_worker(&fx.jobs, &fx.repo, Action::Land(99), fx.g());
        wait("the panicked worker to clear", &|| !ACTING.lock().unwrap().contains(&fx.repo) && !wants_lock(&fx.repo));
    }

    /// Security review 1, 7: a look's old copy never writes onto a newer commit's entry; a value cut at a summary's
    /// 500th character never leaks a part of itself.
    #[test]
    fn a_stale_look_never_judges_a_newer_commit_and_cuts_never_leak() {
        let Some(fx) = new() else { return };
        std::fs::write(fx.root().join(".env"), "STRIPE_KEY=sk_live_12345678\n").unwrap();
        to_main(&fx, &["test"], true);
        let v = open(&fx, &[("T1", "1795662000040-agent", &[("a1.txt", "1\n")])]);
        let stale = entry(&fx, 1);
        // The task's newer commit took over the entry while the look still held its copy.
        with_ship(&fx.repo, |f| f.prs[0].sha = "b".repeat(40)).unwrap();
        check(&fx, &v[0].1, "test", "success");
        read_ci(&fx.jobs, &fx.repo, &fx.g(), SLUG, &stale, &load(&fx.repo).unwrap().policy.ci);
        assert_eq!(entry(&fx, 1).ci, "pending", "green for the old commit is not the new one's");
        fx.gh(&["checks", "set", SLUG, &v[0].1, "test", "completed", "failure"]);
        read_ci(&fx.jobs, &fx.repo, &fx.g(), SLUG, &stale, &load(&fx.repo).unwrap().policy.ci);
        assert_eq!((entry(&fx, 1).ci.as_str(), fx.task_of("T1").status, fx.task_of("T1").attempts), ("pending", TaskStatus::Review, 0), "nor is its failure");

        let summary = format!("{}sk_live_12345678 and more", "x".repeat(495));
        let out = ci_output(&fx.repo, &fx.g(), SLUG, &[Check { name: "test".into(), result: CheckResult::Failed, id: None, run: None, summary }]);
        assert!(!out.contains("sk_live") && !out.contains("xxxxx"), "{out}");
        assert!(base64_forms("sk_live_12345678?>").iter().any(|f| f.contains('_') || f.contains('-')), "URL-safe forms too");
    }

    /// Security review 3: changing the CI or outside-text rules at main re-judges what waits; review 8: an outside
    /// change forge follows moves local main at main too.
    #[test]
    fn rule_changes_at_main_rejudge_waiting_work_and_local_main_follows() {
        let Some(fx) = new() else { return };
        set_policy(&fx.repo, Ship { level: "main".into(), outside_text_level: "main".into(), ci: Ci { wait: false, required: vec![] }, ..Default::default() }, None).unwrap();
        let (a, _) = fx.task("1795662000041-agent", "Task T1", &[("a1.txt", "1\n")]);
        let (o, _) = fx.task("1795662000042-agent", "Task T2", &[("o.txt", "o\n")]);
        fx.team(&[("T1", &a, "merging", None), ("T2", &o, "merging", Some("GitHub issues #9"))]);
        pr_open(&fx, "T1", &a);
        pr_open(&fx, "T2", &o);
        assert_eq!((entry(&fx, 1).ci.as_str(), entry(&fx, 2).ci.as_str()), ("green", "green"));
        let mut p = load(&fx.repo).unwrap().policy;
        p.ci = Ci { wait: true, required: vec!["test".into()] };
        p.outside_text_level = "pr".into();
        set_policy(&fx.repo, p, None).unwrap();
        assert_eq!((entry(&fx, 1).ci.as_str(), entry(&fx, 2).ci.as_str()), ("pending", "stop"));

        let c = fx.github_commit(&[("c.txt", "c\n")]);
        follow(&fx.repo, &fx.g()).unwrap();
        assert_eq!(fx.rev("refs/heads/main").as_deref(), Some(c.as_str()));
    }

    /// Security review 2, 6: an obsolete PR of a task back with its worker never stops or removes its new run; a task
    /// cancelled just before the push never lands.
    #[test]
    fn old_prs_errors_and_late_cancels_never_hit_newer_work() {
        let Some(fx) = new() else { return };
        to_main(&fx, &["test"], true);
        let v = open(&fx, &[("T1", "1795662000043-agent", &[("a1.txt", "1\n")]), ("T2", "1795662000044-agent", &[("a2.txt", "2\n")]), ("T3", "1795662000045-agent", &[("a3.txt", "3\n")])]);
        // T1 went back to its worker: a new run in the same checkout; its old PR is closed on GitHub.
        with_ship(&fx.repo, |f| f.prs[0].ci = "rework".into()).unwrap();
        crate::team::with_team(&fx.repo, |t| {
            t.tasks[0].status = TaskStatus::Working;
            t.tasks[0].worker_job = Some("1795662000046-agent".into());
            t.tasks[0].jobs.push("1795662000046-agent".into());
            Ok(())
        })
        .unwrap();
        fx.gh(&["pr", "close", "1", "--repo", SLUG]);
        look(&fx);
        assert_eq!(fx.task_of("T1").status, TaskStatus::Working, "the old PR's close does not stop the new run");
        let wt1 = fx.jobs.job(&v[0].0).unwrap().worktree.unwrap();
        assert!(Path::new(&wt1).exists());

        // T3 is cancelled while forge lands it, after the fetch: nothing is pushed.
        look(&fx);
        let m3 = verified(&fx, &v[2].0);
        check(&fx, &m3, "test", "success");
        let repo = fx.repo.clone();
        BETWEEN_FETCH_AND_PUSH.with(|h| {
            *h.borrow_mut() = Some(Box::new(move || {
                crate::team::with_team(&repo, |t| {
                    t.tasks[2].status = TaskStatus::Cancelled;
                    Ok(())
                })
                .unwrap();
            }))
        });
        let before = fx.on_github("main");
        look(&fx);
        look(&fx);
        BETWEEN_FETCH_AND_PUSH.with(|h| *h.borrow_mut() = None);
        assert_eq!(fx.on_github("main"), before);
    }

    /// Security review 4: more check runs than one page are never read as green.
    #[test]
    fn more_check_runs_than_one_page_are_never_green() {
        let Some(fx) = new() else { return };
        to_main(&fx, &[], true);
        let v = open(&fx, &[("T1", "1795662000047-agent", &[("a1.txt", "1\n")])]);
        let runs: Vec<serde_json::Value> = (1..=101).map(|i| json!({ "id": i, "name": format!("c{i}"), "status": "completed", "conclusion": if i == 101 { "failure" } else { "success" }, "run": null, "details_url": "", "output": { "title": "", "summary": "" } })).collect();
        let state = json!({ "repos": { SLUG: { "next": 2, "prs": serde_json::from_str::<serde_json::Value>(&std::fs::read_to_string(fx.github.join("prs.json")).unwrap()).unwrap()["repos"][SLUG]["prs"], "checks": { v[0].1.clone(): runs }, "nextCheck": 102 } } });
        std::fs::write(fx.github.join("prs.json"), state.to_string()).unwrap();
        let checks = ci_of(&fx.g(), SLUG, &v[0].1).unwrap();
        assert_eq!(ci_verdict(&checks, &Ci::default(), &[]), Verdict::Pending);
    }
}

#[cfg(test)]
mod c3 {
    use super::fixture::*;
    use super::*;
    use serde_json::json;

    const SLUG: &str = "owner/sandbox";

    fn line(name: &str, branch: &str, url: &str, auto: bool) -> Deploy {
        Deploy { name: name.into(), branch: branch.into(), health_url: url.into(), auto, ..Default::default() }
    }

    fn set_lines(fx: &Fx, lines: Vec<Deploy>) -> Result<ShipFile> {
        let mut p = load(&fx.repo).unwrap().policy;
        p.deploys = lines;
        set_policy(&fx.repo, p, None)
    }

    fn pass(fx: &Fx) {
        deploys(&fx.repo, &fx.g()).unwrap();
    }

    fn st(fx: &Fx, name: &str) -> DeployState {
        load(&fx.repo).unwrap().deploys.into_iter().find(|s| s.name == name).unwrap_or_default()
    }

    fn edit_st(fx: &Fx, name: &str, f: impl FnOnce(&mut DeployState)) {
        with_ship(&fx.repo, |s| {
            let branch = s.policy.deploys.iter().find(|d| d.name == name).unwrap().branch.clone();
            if !s.deploys.iter().any(|x| x.name == name) {
                s.deploys.push(DeployState { name: name.into(), branch, ..Default::default() });
            }
            f(s.deploys.iter_mut().find(|x| x.name == name).unwrap())
        })
        .unwrap();
    }

    fn act(fx: &Fx, name: &str, action: &str, sha: Option<&str>) -> Result<()> {
        let policy = load(&fx.repo)?.policy;
        let branch = policy.deploys.iter().find(|d| d.name == name).map_or("", |d| &d.branch);
        deploy_action(&fx.repo, name, branch, action, sha.map(String::from))
    }

    fn err(r: Result<()>) -> String {
        format!("{:#}", r.unwrap_err())
    }

    fn pushes() -> Vec<Vec<String>> {
        GIT_CALLS.lock().unwrap().iter().filter(|a| a.iter().any(|x| x == "push")).cloned().collect()
    }

    fn steps(fx: &Fx, kind: &str) -> Vec<Step> {
        load(&fx.repo).unwrap().log.into_iter().filter(|s| s.kind == kind).collect()
    }

    /// `git` on the bare "GitHub" repository.
    fn bare(fx: &Fx, args: &[&str]) -> String {
        crate::store::git(&fx.bare(), args).unwrap_or_default()
    }

    fn tree_of(fx: &Fx, rev: &str) -> String {
        bare(fx, &["rev-parse", &format!("{rev}^{{tree}}")])
    }

    /// A watched deploy of `source` (forge's own, a forward deploy) at one failure below the alert.
    fn watching(fx: &Fx, name: &str, source: &str, good: Option<&str>, kind: &str) {
        let now = now_secs();
        edit_st(fx, name, |x| {
            *x = DeployState { name: x.name.clone(), branch: x.branch.clone(), pushed: Some(source.into()), source: Some(source.into()), kind: kind.into(), since: now, live_at: Some(now), checked: now, fails: 2, phase: "watching".into(), good: good.map(|g| Good { source: g.into(), at: now }), ..Default::default() };
        });
    }

    /// D1
    #[test]
    fn deploy_lines_are_validated_and_states_follow_their_lines() {
        let Some(fx) = fixture::new() else { return };
        let ok = |n: &str, b: &str| line(n, b, "https://example.com/health", true);
        let refused = |lines: Vec<Deploy>| format!("{:#}", set_lines(&fx, lines).unwrap_err());
        assert_eq!(refused((0..6).map(|i| ok(&format!("e{i}"), &format!("b{i}"))).collect()), "at most 5 deploy lines");
        assert_eq!(refused(vec![ok("staging", "a"), ok("staging", "b")]), "staging: the name is used twice");
        assert_eq!(refused(vec![ok("x", "forge/x")]), "x: forge/ branches are forge's own");
        assert_eq!(refused(vec![ok("x", "forge")]), "x: forge/ branches are forge's own");
        assert_eq!(refused(vec![ok("x", "-x")]), "x: -x is not a branch name");
        assert_eq!(refused(vec![ok("x", "a..b")]), "x: a..b is not a branch name");
        assert_eq!(refused(vec![ok("x", "a"), ok("y", "a")]), "y: a is used twice");
        assert_eq!(refused(vec![ok("prod", "prod"), ok("eu", "prod/eu")]), "prod: prod and prod/eu cannot both exist in git");
        assert_eq!(refused(vec![ok("x", "main/x")]), "x: main/x and main cannot both exist in git");
        assert_eq!(refused(vec![ok("bad name!", "a")]), "bad name!: use at most 30 letters, digits, spaces, - or _");
        let with = |f: &dyn Fn(&mut Deploy)| {
            let mut d = ok("staging", "staging");
            f(&mut d);
            refused(vec![d])
        };
        assert_eq!(with(&|d| d.health_url.clear()), "staging: a health URL is needed: forge judges a deploy only by it");
        let url_rule = "staging: the health URL must start with http:// or https:// and hold no password";
        for u in ["ftp://example.com/h", "https://user:pw@example.com/h", "https://user@example.com", "http://", "https://a b/c", "example.com"] {
            assert_eq!(with(&|d| d.health_url = u.into()), url_rule, "{u}");
        }
        assert_eq!(with(&|d| d.environment = "Prod;rm".into()), "staging: the environment name may hold letters, digits, spaces, . - _ (at most 100)");
        assert_eq!(with(&|d| d.watch_minutes = 0), "staging: watch minutes must be 1 to 1440");
        assert_eq!(with(&|d| d.alert_after = 61), "staging: failed checks before an alert must be 1 to 60");
        // A file with no lines keeps no `deploys` key in its policy (the C2b binary refuses unknown keys).
        set_lines(&fx, vec![]).unwrap();
        let raw = read_json(&file(&fx.repo)).unwrap();
        assert!(raw["policy"].get("deploys").is_none(), "{raw}");
        let mut d = ok("staging", "staging");
        d.environment = "Production 2.x_b-1".into();
        set_lines(&fx, vec![d.clone(), ok("production", "main")]).unwrap();
        edit_st(&fx, "staging", |x| x.good = Some(Good { source: "a".repeat(40), at: 1 }));
        d.watch_minutes = 10;
        set_lines(&fx, vec![d.clone()]).unwrap();
        assert!(st(&fx, "staging").good.is_some(), "a change of watch minutes keeps the last good commit");
        d.branch = "staging2".into();
        set_lines(&fx, vec![d]).unwrap();
        assert!(load(&fx.repo).unwrap().deploys.is_empty(), "a new branch drops the old state");
    }

    /// D2, D3, D4, D23
    #[test]
    fn an_automatic_line_deploys_each_landing_and_a_watched_deploy_becomes_good() {
        let Some(fx) = fixture::new() else { return };
        fx.main();
        let host = fx.host();
        host.set("staging", "staging", 200, true, "");
        set_lines(&fx, vec![line("staging", "staging", &host.url("staging"), true)]).unwrap();
        let l1 = fx.landed("one.txt");
        GIT_CALLS.lock().unwrap().clear();
        CURL_CALLS.lock().unwrap().clear();
        pass(&fx);
        assert_eq!(fx.on_github("staging").as_deref(), Some(l1.as_str()), "a new branch");
        let s = st(&fx, "staging");
        assert_eq!((s.phase.as_str(), s.pushed.as_deref(), s.source.as_deref(), s.want.is_none()), ("waiting", Some(l1.as_str()), Some(l1.as_str()), true));
        let d = steps(&fx, "deploy");
        assert_eq!(d.len(), 1);
        assert_eq!((d[0].status.as_str(), d[0].branch.as_deref(), d[0].sha.as_deref()), ("done", Some("staging"), Some(l1.as_str())));
        assert!(fx.calls().contains("api repos/owner/sandbox/branches/staging"), "protection was asked for the new branch");
        pass(&fx);
        assert_eq!(st(&fx, "staging").phase, "watching");
        let l2 = fx.landed("two.txt");
        pass(&fx);
        assert_eq!(fx.on_github("staging").as_deref(), Some(l1.as_str()), "a watched deploy is not replaced");
        edit_st(&fx, "staging", |x| x.live_at = Some(now_secs() - 31 * 60));
        host.set("staging", "staging", 500, true, "");
        pass(&fx);
        let s = st(&fx, "staging");
        assert_eq!((s.phase.as_str(), s.fails, s.health.as_str()), ("watching", 1, "HTTP 500"), "a failing check past the window keeps watching");
        host.set("staging", "staging", 200, true, "");
        pass(&fx);
        let s = st(&fx, "staging");
        assert_eq!(s.good.as_ref().map(|g| g.source.as_str()), Some(l1.as_str()));
        assert!(steps(&fx, "watch").iter().any(|w| w.note == "good" && w.sha.as_deref() == Some(l1.as_str())));
        assert_eq!(fx.on_github("staging").as_deref(), Some(l2.as_str()), "the pass that marks good moves on");
        assert_eq!((s.source.as_deref(), s.phase.as_str()), (Some(l2.as_str()), "waiting"));
        // D23: pushes go only to the deploy branch as <sha>:refs/heads/staging; curl is always hardened.
        let p = pushes();
        assert_eq!(p.len(), 2);
        assert!(p.iter().all(|a| a.last().unwrap().ends_with(":refs/heads/staging") && !a.iter().any(|x| x.starts_with('+') || x == "--force" || x == "-f")), "{p:?}");
        let fetches: Vec<_> = GIT_CALLS.lock().unwrap().iter().filter(|a| a[0] == "fetch" && a.last().unwrap().contains("staging")).cloned().collect();
        assert!(!fetches.is_empty() && fetches.iter().all(|a| a.last().unwrap() == "refs/heads/staging" && a.contains(&"--no-write-fetch-head".to_string())), "{fetches:?}");
        let curl = CURL_CALLS.lock().unwrap().clone();
        assert!(!curl.is_empty());
        for c in curl {
            assert_eq!(c[0], "-q");
            for (k, v) in [("--max-redirs", "0"), ("--max-time", "10"), ("--proto", "=http,https"), ("--max-filesize", "1048576")] {
                assert!(c.windows(2).any(|w| w[0] == k && w[1] == v), "{c:?}");
            }
        }
    }

    /// D7, D14
    #[test]
    fn a_branch_that_already_has_the_files_is_recorded_and_a_silent_host_is_never_judged() {
        let Some(fx) = fixture::new() else { return };
        fx.main();
        let host = fx.host();
        host.set("staging", "staging", 200, false, "");
        set_lines(&fx, vec![line("staging", "staging", &host.url("staging"), true)]).unwrap();
        let l1 = fx.landed("one.txt");
        bare(&fx, &["update-ref", "refs/heads/staging", &l1]);
        GIT_CALLS.lock().unwrap().clear();
        pass(&fx);
        assert!(pushes().is_empty(), "nothing is pushed twice");
        let d = steps(&fx, "deploy");
        assert_eq!(d.len(), 1);
        assert_eq!((d[0].status.as_str(), d[0].sha.as_deref(), d[0].note.clone()), ("adopted", Some(l1.as_str()), format!("staging: {} was already on staging", short(&l1))));
        assert_eq!(st(&fx, "staging").pushed.as_deref(), Some(l1.as_str()));
        // D14: the host answers without a commit: never watched, then unknown after the window, never rolled back.
        pass(&fx);
        assert_eq!(st(&fx, "staging").phase, "waiting");
        edit_st(&fx, "staging", |x| x.since = now_secs() - 31 * 60);
        host.set("staging", "staging", 500, false, "");
        pass(&fx);
        let s = st(&fx, "staging");
        assert_eq!(s.phase, "unknown");
        assert_eq!(s.notice.as_deref(), Some(format!("forge cannot tell whether the host runs {} on staging: name its GitHub environment, or make the health URL answer with the commit", short(&l1)).as_str()));
        assert!(steps(&fx, "watch").iter().any(|w| w.note == "unknown"));
        for _ in 0..4 {
            pass(&fx);
        }
        assert!(st(&fx, "staging").good.is_none() && steps(&fx, "rollback").is_empty() && steps(&fx, "alert").is_empty());
    }

    /// D8, D5, D6, D21
    #[test]
    fn a_failing_deploy_is_rolled_back_with_a_new_commit_holding_the_last_good_files() {
        let Some(fx) = fixture::new() else { return };
        fx.main();
        let host = fx.host();
        host.set("production", "production", 200, true, "");
        set_lines(&fx, vec![line("production", "production", &host.url("production"), false)]).unwrap();
        let l1 = fx.landed("one.txt");
        pass(&fx);
        assert!(fx.on_github("production").is_none(), "a line that moves on the press waits for it");
        act(&fx, "production", "ship", Some(&l1)).unwrap();
        pass(&fx);
        assert_eq!(fx.on_github("production").as_deref(), Some(l1.as_str()));
        assert!(steps(&fx, "deploy").iter().any(|s| s.note.ends_with("the owner shipped it")));
        edit_st(&fx, "production", |x| x.live_at = Some(now_secs() - 31 * 60));
        pass(&fx);
        assert_eq!(st(&fx, "production").good.map(|g| g.source), Some(l1.clone()));
        let l2 = fx.landed("two.txt");
        act(&fx, "production", "ship", Some(&l2)).unwrap();
        pass(&fx);
        assert_eq!(st(&fx, "production").phase, "watching", "the owner's deploy is read in the same pass");
        host.set("production", "production", 500, true, "");
        pass(&fx);
        pass(&fx);
        assert!(steps(&fx, "rollback").is_empty());
        pass(&fx);
        let head = fx.on_github("production").unwrap();
        assert_eq!(tree_of(&fx, &head), tree_of(&fx, &l1), "the rollback holds exactly the last good files");
        assert_eq!(bare(&fx, &["rev-list", "--parents", "-n1", &head]), format!("{head} {l2}"), "one parent: the failing head");
        assert!(steps(&fx, "rollback").iter().any(|s| s.status == "done" && s.sha.as_deref() == Some(head.as_str())));
        assert!(steps(&fx, "alert").iter().any(|s| s.note == format!("production: 3 failed health checks of {}", short(&l2))));
        let s = st(&fx, "production");
        let rolled = format!("production was rolled back to {} after 3 failed health checks of {}", short(&l1), short(&l2));
        assert_eq!(s.notice.as_deref(), Some(rolled.as_str()));
        assert_eq!((s.kind.as_str(), s.phase.as_str(), s.failed.as_deref(), s.want.is_none(), s.source.as_deref()), ("rollback", "waiting", Some(l2.as_str()), true, Some(l1.as_str())));
        assert_eq!(bare(&fx, &["log", "-1", "--format=%an <%ae>|%s", &head]), format!("forge <forge@localhost>|Roll back production to {} (forge)", short(&l1)));
        // D21: the rollback's own outcome goes to the log; the first notice stays.
        host.set("production", "production", 200, false, "");
        edit_st(&fx, "production", |x| x.since = now_secs() - 31 * 60);
        pass(&fx);
        let s = st(&fx, "production");
        assert_eq!((s.phase.as_str(), s.notice.as_deref()), ("unknown", Some(rolled.as_str())));
        assert_eq!(deploy_text(&load(&fx.repo).unwrap()).as_deref(), Some(rolled.as_str()));
        act(&fx, "production", "dismiss", None).unwrap();
        assert!(st(&fx, "production").notice.is_none() && deploy_text(&load(&fx.repo).unwrap()).is_none());
        // D6: a same-files commit whose tree is wrong is never pushed.
        let l3 = fx.landed("three.txt");
        *WRONG_TREE.lock().unwrap() = Some(format!("{l1}^{{tree}}"));
        act(&fx, "production", "ship", Some(&l3)).unwrap();
        pass(&fx);
        *WRONG_TREE.lock().unwrap() = None;
        assert_eq!(fx.on_github("production").as_deref(), Some(head.as_str()));
        assert_eq!(st(&fx, "production").notice, Some(format!("forge could not deploy {} to production: forge's commit for production does not have {}'s files; nothing was pushed", short(&l3), short(&l3))));
        // D5: over forge's rollback head, a same-files commit of L3 with that head as its only parent.
        act(&fx, "production", "ship", Some(&l3)).unwrap();
        pass(&fx);
        let new = fx.on_github("production").unwrap();
        assert_eq!(tree_of(&fx, &new), tree_of(&fx, &l3));
        assert_eq!(bare(&fx, &["rev-list", "--parents", "-n1", &new]), format!("{new} {head}"));
        assert_eq!(bare(&fx, &["log", "-1", "--format=%an|%s", &new]), format!("forge|Deploy {} to production (forge)", short(&l3)));
        assert!(st(&fx, "production").notice.is_none(), "the owner's deploy clears the notice");
    }

    /// D9, D10, D11, D13
    #[test]
    fn forge_asks_instead_of_rolling_back_across_the_ask_list_without_a_good_commit_or_after_a_rollback() {
        let Some(fx) = fixture::new() else { return };
        fx.main();
        let host = fx.host();
        host.set("production", "production", 500, true, "");
        host.set("staging", "staging", 500, true, "");
        set_lines(&fx, vec![line("production", "production", &host.url("production"), false), line("staging", "staging", &host.url("staging"), true)]).unwrap();
        let l1 = fx.landed("one.txt");
        let l2 = fx.landed("migrations/0001.sql");
        bare(&fx, &["update-ref", "refs/heads/production", &l2]);
        watching(&fx, "production", &l2, Some(&l1), "deploy");
        watching(&fx, "staging", &l2, None, "deploy");
        GIT_CALLS.lock().unwrap().clear();
        pass(&fx);
        let s = st(&fx, "production");
        assert_eq!(s.notice, Some(format!("production fails its health check since {}; forge did not roll back: rolling back to {} would undo migrations/0001.sql on the ask list", short(&l2), short(&l1))));
        assert_eq!((s.offer.as_deref(), s.failed.as_deref(), s.phase.as_str()), (Some(l1.as_str()), Some(l2.as_str()), "alert"));
        // D10: no last good commit.
        assert_eq!(st(&fx, "staging").notice, Some(format!("staging fails its health check since {}; forge did not roll back: no earlier commit passed its watch here", short(&l2))));
        assert!(st(&fx, "staging").offer.is_none());
        assert!(pushes().is_empty());
        assert_eq!(err(act(&fx, "production", "rollback", Some(&l2))), format!("there is no rollback to {} on offer for production: look again", short(&l2)));
        act(&fx, "production", "dismiss", None).unwrap();
        assert_eq!(st(&fx, "production").offer.as_deref(), Some(l1.as_str()), "the offer survives Dismiss");
        assert!(st(&fx, "production").offer_warning.unwrap().contains("migrations/0001.sql"));
        act(&fx, "production", "rollback", Some(&l1)).unwrap();
        pass(&fx);
        let head = fx.on_github("production").unwrap();
        assert_eq!(tree_of(&fx, &head), tree_of(&fx, &l1));
        assert!(steps(&fx, "rollback").iter().any(|s| s.status == "done" && s.note.ends_with("the owner rolled it back")));
        assert!(st(&fx, "production").offer.is_none(), "a newer deploy clears the offer");
        // A failing touches check: the "could not list" reason, with the offer.
        std::fs::write(fx.home.path().join("touches-fails"), "").unwrap();
        watching(&fx, "production", &l2, Some(&l1), "deploy");
        pass(&fx);
        let n = st(&fx, "production").notice.unwrap();
        assert!(n.contains(&format!("forge could not list what rolling back to {} would undo (", short(&l1))), "{n}");
        assert_eq!(st(&fx, "production").offer.as_deref(), Some(l1.as_str()));
        std::fs::remove_file(fx.home.path().join("touches-fails")).unwrap();
        // D11: a failing rollback is not rolled back again; `failed` stays the forward commit, `good` goes.
        act(&fx, "production", "dismiss", None).unwrap();
        watching(&fx, "production", &l1, Some(&l1), "rollback");
        edit_st(&fx, "production", |x| x.failed = Some(l2.clone()));
        pass(&fx);
        let s = st(&fx, "production");
        assert_eq!(s.notice, Some(format!("production fails its health check since {}; forge did not roll back: this deploy was itself a rollback", short(&l1))));
        assert_eq!((s.failed.as_deref(), s.good.is_none()), (Some(l2.as_str()), true));
        // D13: an automatic line never moves by itself to its failed commit, nor while a notice waits.
        watching(&fx, "staging", &l1, Some(&l1), "rollback");
        edit_st(&fx, "staging", |x| (x.failed, x.notice) = (Some(l2.clone()), Some("waiting notice".into())));
        bare(&fx, &["update-ref", "refs/heads/staging", &l1]);
        host.set("staging", "staging", 200, true, "");
        edit_st(&fx, "staging", |x| (x.live_at, x.fails) = (Some(now_secs() - 31 * 60), 0));
        pass(&fx);
        assert_eq!((st(&fx, "staging").phase.as_str(), fx.on_github("staging").as_deref()), ("good", Some(l1.as_str())));
        pass(&fx);
        assert_eq!(fx.on_github("staging").as_deref(), Some(l1.as_str()), "no move while the notice waits");
        act(&fx, "staging", "dismiss", None).unwrap();
        pass(&fx);
        assert_eq!(fx.on_github("staging").as_deref(), Some(l1.as_str()), "never to the failed commit");
        let l3 = fx.landed("three.txt");
        pass(&fx);
        let now = fx.on_github("staging").unwrap();
        assert_eq!(tree_of(&fx, &now), tree_of(&fx, &l3), "the next landing deploys");
    }

    /// D12, D15
    #[test]
    fn a_line_on_main_is_only_watched_and_the_live_commit_comes_from_github_when_named() {
        let Some(fx) = fixture::new() else { return };
        fx.raise();
        let host = fx.host();
        host.set("app", "main", 200, true, "");
        let mut d = line("app", "main", &host.url("app"), true);
        d.environment = "Production".into();
        set_lines(&fx, vec![d.clone()]).unwrap();
        let l1 = fx.landed("one.txt");
        CURL_CALLS.lock().unwrap().clear();
        GIT_CALLS.lock().unwrap().clear();
        pass(&fx);
        assert!(CURL_CALLS.lock().unwrap().is_empty() && load(&fx.repo).unwrap().deploys.is_empty(), "left alone at Pull request");
        assert_eq!(err(act(&fx, "app", "ship", Some(&l1))), "app deploys from main: forge does not ship to it");
        with_ship(&fx.repo, |f| f.policy.level = "main".into()).unwrap();
        pass(&fx);
        let s = st(&fx, "app");
        assert_eq!((s.phase.as_str(), s.pushed.as_deref(), s.source.as_deref()), ("waiting", Some(l1.as_str()), Some(l1.as_str())));
        fx.gh(&["deployments", "add", SLUG, "Production", &l1, "success"]);
        pass(&fx);
        assert_eq!(st(&fx, "app").phase, "watching");
        host.set("app", "main", 500, true, "");
        for _ in 0..3 {
            pass(&fx);
        }
        let s = st(&fx, "app");
        assert_eq!(s.notice, Some(format!("app fails its health check since {}; forge did not roll back: forge never rolls main back itself", short(&l1))));
        assert!(s.offer.is_none());
        // Landings faster than the threshold never hide an app that keeps failing.
        edit_st(&fx, "app", |x| (x.phase, x.fails) = ("watching".into(), 2));
        let l2 = fx.landed("two.txt");
        fx.gh(&["deployments", "add", SLUG, "Production", &l2, "success"]);
        pass(&fx);
        let s = st(&fx, "app");
        assert_eq!((s.phase.as_str(), s.source.as_deref(), s.fails), ("watching", Some(l2.as_str()), 2));
        pass(&fx);
        assert!(steps(&fx, "alert").iter().any(|a| a.note == format!("app: 3 failed health checks of {}", short(&l2))));
        assert!(st(&fx, "app").notice.unwrap().contains(&short(&l1).to_string()), "the first notice stays");
        assert!(err(act(&fx, "app", "rollback", Some(&l1))).starts_with("there is no rollback"));
        assert!(pushes().is_empty(), "a line on main never pushes");
        // D15: the named environment decides, not the health answer; a newest status that is not success is unknown.
        let other = "c".repeat(40);
        assert_eq!(live_commit(&fx.g(), SLUG, &d, Some(other.clone())).as_deref(), Some(l2.as_str()));
        fx.gh(&["deployments", "add", SLUG, "Production", &l1, "in_progress"]);
        assert_eq!(live_commit(&fx.g(), SLUG, &d, Some(other.clone())), None);
        d.environment.clear();
        assert_eq!(live_commit(&fx.g(), SLUG, &d, Some(other.clone())), Some(other));
    }

    /// D16, D22, D27
    #[test]
    fn health_answers_another_live_commit_and_gaps() {
        let Some(fx) = fixture::new() else { return };
        fx.main();
        let host = fx.host();
        let l1 = fx.landed("one.txt");
        let l0 = bare(&fx, &["rev-parse", &format!("{l1}^")]);
        bare(&fx, &["update-ref", "refs/heads/other", &l0]);
        bare(&fx, &["update-ref", "refs/heads/staging", &l1]);
        // D22
        host.set("ok", "staging", 200, true, "");
        assert_eq!(health(&host.url("ok"), None), (true, Some(l1.clone()), "healthy".into()));
        host.set("extra", "staging", 200, true, &format!("{l0} "));
        assert_eq!(health(&host.url("extra"), Some(&l1)).1.as_deref(), Some(l1.as_str()), "the deployed commit first");
        assert_eq!(health(&host.url("extra"), None).1.as_deref(), Some(l0.as_str()));
        host.set("bad", "staging", 500, true, "");
        assert_eq!(health(&host.url("bad"), Some(&l1)), (false, None, "HTTP 500".into()));
        assert_eq!(health(&host.url("redirect"), None), (false, None, "HTTP 302".into()));
        let (ok, commit, text) = health("http://127.0.0.1:1/x", None);
        assert!(!ok && commit.is_none() && text.starts_with("no answer: curl: (7)"), "{text}");
        host.set("long", "staging", 200, false, &"0".repeat(2_000_000));
        let (ok, _, text) = health(&host.url("long"), None);
        assert!(!ok && text.starts_with("no answer"), "{text}");
        assert_eq!(first_sha(&format!("{} {}", "a".repeat(64), l0)), Some(l0.clone()), "a longer hex run is not a commit");
        // D16
        host.set("staging", "other", 200, true, "");
        set_lines(&fx, vec![line("staging", "staging", &host.url("staging"), true)]).unwrap();
        watching(&fx, "staging", &l1, None, "deploy");
        pass(&fx);
        let s = st(&fx, "staging");
        assert_eq!((s.phase.as_str(), s.notice.clone()), ("unknown", Some(format!("staging now runs {}, not forge's {}: forge stops judging it", short(&l0), short(&l1)))));
        let forge_commit = "f".repeat(40);
        edit_st(&fx, "staging", |x| (x.phase, x.pushed, x.since, x.checked) = ("waiting".into(), Some(forge_commit.clone()), now_secs(), now_secs()));
        host.set("staging", "staging", 200, false, &format!("{{\"commit\": \"{l1}\"}}"));
        pass(&fx);
        assert_eq!(st(&fx, "staging").phase, "watching", "a same-files commit's source counts as live");
        // D27
        edit_st(&fx, "staging", |x| (x.checked, x.live_at, x.fails) = (now_secs() - 20 * 60, Some(now_secs() - 40 * 60), 1));
        pass(&fx);
        let s = st(&fx, "staging");
        assert_eq!((s.phase.as_str(), s.fails, s.health.as_str()), ("watching", 0, "forge was not watching for 20 minutes: the window starts again"));
        assert!(s.live_at.unwrap() >= now_secs() - 5);
        edit_st(&fx, "staging", |x| (x.checked, x.live_at) = (*STARTED - 1, Some(now_secs() - 40 * 60)));
        pass(&fx);
        assert_eq!(st(&fx, "staging").phase, "watching", "a restart restarts the window, never good unwatched");
    }

    /// D17, D19
    #[test]
    fn levels_holds_the_never_ship_list_and_stop_everything_rule_what_moves() {
        let Some(fx) = fixture::new() else { return };
        fx.raise();
        let host = fx.host();
        host.set("production", "production", 500, true, "");
        host.set("staging", "staging", 200, true, "");
        set_lines(&fx, vec![line("production", "production", &host.url("production"), false), line("staging", "staging", &host.url("staging"), true)]).unwrap();
        let l1 = fx.landed("one.txt");
        let l2 = fx.landed("two.txt");
        pass(&fx);
        assert!(fx.on_github("staging").is_none(), "no automatic move at Pull request");
        assert_eq!(err(act(&fx, "production", "ship", Some(&l2))), "forge moves deploy branches forward only at Land on main");
        // An alert at Pull request asks, with the offer; the owner's Roll back works there.
        bare(&fx, &["update-ref", "refs/heads/production", &l2]);
        watching(&fx, "production", &l2, Some(&l1), "deploy");
        pass(&fx);
        assert!(st(&fx, "production").notice.unwrap().ends_with("forge did not roll back: forge pushes nothing on its own while the project is below Land on main"));
        act(&fx, "production", "rollback", Some(&l1)).unwrap();
        pass(&fx);
        assert_eq!(tree_of(&fx, &fx.on_github("production").unwrap()), tree_of(&fx, &l1));
        with_ship(&fx.repo, |f| f.policy.level = "main".into()).unwrap();
        // Held: refused with the reason, and an alert asks.
        with_ship(&fx.repo, |f| f.held = Some("held for a test".into())).unwrap();
        assert_eq!(err(act(&fx, "production", "ship", Some(&l2))), "held for a test");
        bare(&fx, &["update-ref", "refs/heads/production", &l2, &fx.on_github("production").unwrap()]);
        watching(&fx, "production", &l2, Some(&l1), "deploy");
        pass(&fx);
        assert!(st(&fx, "production").notice.unwrap().contains("forge pushes nothing on its own while the project is held"));
        assert_eq!(st(&fx, "production").offer.as_deref(), Some(l1.as_str()));
        act(&fx, "production", "dismiss", None).unwrap();
        with_ship(&fx.repo, |f| f.held = None).unwrap();
        // A loosened method: refused with C2a's sentence; the deploy code does not hold the project.
        let cfg = fx.root().join("forge.json");
        let mut m = read_json(&cfg).unwrap();
        m["method"]["gate"] = json!(false);
        write_json(&cfg, &m).unwrap();
        assert!(err(act(&fx, "production", "ship", Some(&l2))).starts_with("the method was loosened: gate off"));
        assert!(load(&fx.repo).unwrap().held.is_none());
        m["method"]["gate"] = json!(true);
        write_json(&cfg, &m).unwrap();
        // Stop everything: no automatic move; an alert asks; the owner's Ship to still goes.
        crate::jobs::set_stopped(true).unwrap();
        pass(&fx);
        assert!(fx.on_github("staging").is_none());
        watching(&fx, "production", &l2, Some(&l1), "deploy");
        pass(&fx);
        assert!(st(&fx, "production").notice.unwrap().contains("forge pushes nothing on its own while Stop everything is on"));
        act(&fx, "production", "dismiss", None).unwrap();
        edit_st(&fx, "production", |x| x.phase = "alert".into());
        act(&fx, "production", "ship", Some(&l2)).unwrap();
        pass(&fx);
        let s = st(&fx, "production");
        assert!(s.want.is_none() && s.source.as_deref() == Some(l2.as_str()) && s.kind == "deploy", "the owner's Ship to goes while Stop everything is on: {s:?}");
        crate::jobs::set_stopped(false).unwrap();
        // D19
        let l3 = fx.landed("three.txt");
        edit_st(&fx, "production", |x| x.phase = "good".into());
        assert_eq!(err(act(&fx, "production", "ship", Some(&l2))), "the newest landed commit changed since this page showed it: look again");
        assert_eq!(err(act(&fx, "nope", "ship", Some(&l3))), "there is no deploy line named nope");
        assert_eq!(err(act(&fx, "production", "push", Some(&l3))), "unknown action push: use ship, rollback or dismiss");
        assert_eq!(err(act(&fx, "production", "dismiss", None)), "there is no notice on production");
        // D25: one want at a time.
        act(&fx, "production", "ship", Some(&l3)).unwrap();
        assert_eq!(err(act(&fx, "production", "ship", Some(&l3))), "a deploy to production is in progress: wait a few seconds");
        // Local: nothing read or pushed, the owner's buttons refused, a pending want cleared.
        let mut p = load(&fx.repo).unwrap().policy;
        p.level = "local".into();
        set_policy(&fx.repo, p, None).unwrap();
        assert!(st(&fx, "production").want.is_none(), "lowering to Local clears the want");
        CURL_CALLS.lock().unwrap().clear();
        GIT_CALLS.lock().unwrap().clear();
        edit_st(&fx, "production", |x| (x.offer, x.notice) = (Some(l1.clone()), Some("n".into())));
        pass(&fx);
        assert!(CURL_CALLS.lock().unwrap().is_empty() && GIT_CALLS.lock().unwrap().is_empty());
        let local = "forge does nothing at Local: set the project to Pull request or Land on main";
        assert_eq!(err(act(&fx, "production", "ship", Some(&l3))), local);
        assert_eq!(err(act(&fx, "production", "rollback", Some(&l1))), local);
        // Never-ship: no pass at all; only Dismiss works.
        with_ship(&fx.repo, |f| f.policy.level = "main".into()).unwrap();
        write_json(&fx.home.path().join("app/settings.json"), &json!({ "neverShip": [fx.repo.clone()], "memoryFreeGB": 0.5 })).unwrap();
        pass(&fx);
        assert!(CURL_CALLS.lock().unwrap().is_empty() && pushes().is_empty());
        let e = err(act(&fx, "production", "ship", Some(&l3)));
        assert!(e.contains("is on your never-ship list"), "{e}");
        assert!(err(act(&fx, "production", "rollback", Some(&l1))).contains("is on your never-ship list"));
        act(&fx, "production", "dismiss", None).unwrap();
    }

    /// D18, D20, D24
    #[test]
    fn protection_crashes_and_passing_failures() {
        let Some(fx) = fixture::new() else { return };
        fx.main();
        let host = fx.host();
        host.set("production", "production", 500, true, "");
        set_lines(&fx, vec![line("production", "production", &host.url("production"), false)]).unwrap();
        let l1 = fx.landed("one.txt");
        let l2 = fx.landed("two.txt");
        fx.gh(&["protect", SLUG, "production", "ruleset"]);
        act(&fx, "production", "ship", Some(&l2)).unwrap();
        pass(&fx);
        let s = st(&fx, "production");
        assert_eq!(s.notice, Some(format!("forge could not deploy {} to production: GitHub protects production (a ruleset): forge never pushes to a protected branch", short(&l2))));
        assert!(s.want.is_none() && fx.on_github("production").is_none());
        act(&fx, "production", "dismiss", None).unwrap();
        // A forge rollback refused by protection asks, with the protection as the reason and the offer.
        bare(&fx, &["update-ref", "refs/heads/production", &l2]);
        watching(&fx, "production", &l2, Some(&l1), "deploy");
        pass(&fx);
        let s = st(&fx, "production");
        assert!(s.notice.as_deref().unwrap().ends_with("forge did not roll back: GitHub protects production (a ruleset): forge never pushes to a protected branch"), "{s:?}");
        assert_eq!(s.offer.as_deref(), Some(l1.as_str()));
        fx.gh(&["protect", SLUG, "production", "off"]);
        act(&fx, "production", "dismiss", None).unwrap();
        // D24: unreadable protection keeps the want for 5 looks, then asks.
        fx.gh(&["fail-protection", SLUG, "on"]);
        watching(&fx, "production", &l2, Some(&l1), "deploy");
        pass(&fx);
        let s = st(&fx, "production");
        assert_eq!((s.want.as_ref().map(|w| w.tries), s.notice.is_none()), (Some(1), true));
        for _ in 0..4 {
            pass(&fx);
        }
        let s = st(&fx, "production");
        assert!(s.want.is_none() && s.notice.as_deref().unwrap().contains("forge did not roll back: forge could not read GitHub's protection of production"), "{s:?}");
        assert_eq!(s.offer.as_deref(), Some(l1.as_str()));
        act(&fx, "production", "dismiss", None).unwrap();
        watching(&fx, "production", &l2, Some(&l1), "deploy");
        pass(&fx);
        pass(&fx);
        assert_eq!(st(&fx, "production").want.map(|w| w.tries), Some(2));
        fx.gh(&["fail-protection", SLUG, "off"]);
        pass(&fx);
        let head = fx.on_github("production").unwrap();
        assert_eq!(tree_of(&fx, &head), tree_of(&fx, &l1), "the third look pushes the rollback");
        // D20: a crash after the push: the next look records the head without pushing again.
        watching(&fx, "production", &l2, Some(&l1), "deploy");
        edit_st(&fx, "production", |x| {
            x.failed = Some(l2.clone());
            x.fails = 3;
            x.phase = "alert".into();
            x.want = Some(Want { sha: l1.clone(), kind: "rollback".into(), by: "forge".into(), tries: 0 });
        });
        GIT_CALLS.lock().unwrap().clear();
        pass(&fx);
        assert!(pushes().is_empty());
        let s = st(&fx, "production");
        assert_eq!((s.pushed.as_deref(), s.want.is_none(), s.kind.as_str()), (Some(head.as_str()), true, "rollback"));
        assert_eq!(s.notice, Some(format!("production was rolled back to {} after 3 failed health checks of {}", short(&l1), short(&l2))));
    }

    /// D25, D26
    #[test]
    fn races_with_the_owner_and_someone_elses_pushes() {
        let Some(fx) = fixture::new() else { return };
        fx.main();
        let host = fx.host();
        host.set("staging", "staging", 200, true, "");
        host.set("production", "production", 500, true, "");
        let lines = vec![line("staging", "staging", &host.url("staging"), true), line("production", "production", &host.url("production"), false)];
        set_lines(&fx, lines.clone()).unwrap();
        let l1 = fx.landed("one.txt");
        // D26: someone else's head stops forge's automatic move; the owner's Ship to replaces it.
        let hand = fx.github_commit(&[("hand.txt", "by hand")]);
        bare(&fx, &["update-ref", "refs/heads/staging", &hand]);
        bare(&fx, &["update-ref", "refs/heads/main", &l1]);
        pass(&fx);
        let s = st(&fx, "staging");
        assert_eq!(s.notice, Some(format!("forge could not deploy {} to staging: staging holds {}, which forge did not push: press Ship to staging again to replace it", short(&l1), short(&hand))));
        assert_eq!((s.replace.as_deref(), fx.on_github("staging").as_deref()), (Some(hand.as_str()), Some(hand.as_str())));
        act(&fx, "staging", "ship", Some(&l1)).unwrap();
        pass(&fx);
        let now = fx.on_github("staging").unwrap();
        assert_eq!((tree_of(&fx, &now), bare(&fx, &["rev-parse", &format!("{now}^")])), (tree_of(&fx, &l1), hand.clone()));
        assert!(steps(&fx, "deploy").iter().any(|s| s.status == "done" && s.note.contains(&format!("replaces {}, which forge did not push", short(&hand)))));
        // A forge rollback over someone else's head asks (with the offer); the owner's Roll back replaces it.
        let l2 = fx.landed("two.txt");
        let hand2 = fx.github_commit(&[("hand2.txt", "by hand")]);
        bare(&fx, &["update-ref", "refs/heads/main", &l2]);
        bare(&fx, &["update-ref", "refs/heads/production", &hand2]);
        watching(&fx, "production", &l2, Some(&l1), "deploy");
        pass(&fx);
        let s = st(&fx, "production");
        assert!(s.notice.as_deref().unwrap().ends_with(&format!("production holds {}, which forge did not push: press Roll back again to replace it", short(&hand2))), "{s:?}");
        assert_eq!((s.offer.as_deref(), s.replace.as_deref()), (Some(l1.as_str()), Some(hand2.as_str())));
        act(&fx, "production", "rollback", Some(&l1)).unwrap();
        pass(&fx);
        assert_eq!(tree_of(&fx, &fx.on_github("production").unwrap()), tree_of(&fx, &l1));
        // A head that an earlier `deploy started` step pushed counts as forge's own.
        let mine = fx.github_commit(&[("mine.txt", "x")]);
        bare(&fx, &["update-ref", "refs/heads/main", &l2]);
        bare(&fx, &["update-ref", "refs/heads/staging", &mine]);
        with_ship(&fx.repo, |f| f.log.push(Step { sha: Some(mine.clone()), branch: Some("staging".into()), ..step("deploy") })).unwrap();
        edit_st(&fx, "staging", |x| (x.phase, x.notice) = ("good".into(), None));
        pass(&fx);
        assert_eq!(tree_of(&fx, &fx.on_github("staging").unwrap()), tree_of(&fx, &l2), "no question for forge's own push");
        // D25: an owner's want in a passing failure while the old deploy is one check from the alert: no reads, no alert.
        let l3 = fx.landed("three.txt");
        set_lines(&fx, vec![lines[1].clone()]).unwrap();
        watching(&fx, "production", &l2, Some(&l1), "deploy");
        act(&fx, "production", "ship", Some(&l3)).unwrap();
        fx.gh(&["fail-protection", SLUG, "on"]);
        CURL_CALLS.lock().unwrap().clear();
        let alerts = steps(&fx, "alert").len();
        pass(&fx);
        assert!(CURL_CALLS.lock().unwrap().is_empty() && st(&fx, "production").phase == "watching" && steps(&fx, "alert").len() == alerts);
        assert_eq!(st(&fx, "production").want.map(|w| w.tries), Some(1));
        // The line removed while its want is carried out gets no state back.
        let repo = fx.repo.clone();
        BETWEEN_READ_AND_WRITE.with(|h| {
            *h.borrow_mut() = Some(Box::new(move || {
                let mut p = load(&repo).unwrap().policy;
                p.deploys.clear();
                set_policy(&repo, p, None).unwrap();
            }))
        });
        pass(&fx);
        assert!(load(&fx.repo).unwrap().deploys.is_empty());
        fx.gh(&["fail-protection", SLUG, "off"]);
        // A Dismiss during the pass's reading is not undone.
        set_lines(&fx, vec![lines[1].clone()]).unwrap();
        watching(&fx, "production", &l2, Some(&l1), "deploy");
        edit_st(&fx, "production", |x| (x.notice, x.fails) = (Some("old".into()), 0));
        let repo = fx.repo.clone();
        BETWEEN_READ_AND_WRITE.with(|h| *h.borrow_mut() = Some(Box::new(move || deploy_action(&repo, "production", "production", "dismiss", None).unwrap())));
        pass(&fx);
        let s = st(&fx, "production");
        assert!(s.notice.is_none() && s.fails == 1, "{s:?}");
        // An owner's want written before the alert's write: phase alert, failed and the step, no forge want or notice.
        watching(&fx, "production", &l2, Some(&l1), "deploy");
        let (repo, l3c) = (fx.repo.clone(), l3.clone());
        BETWEEN_READ_AND_WRITE.with(|h| *h.borrow_mut() = Some(Box::new(move || deploy_action(&repo, "production", "production", "ship", Some(l3c)).unwrap())));
        let alerts = steps(&fx, "alert").len();
        pass(&fx);
        let s = st(&fx, "production");
        assert_eq!((s.phase.as_str(), s.failed.as_deref(), s.want.as_ref().map(|w| w.by.as_str()), s.notice.is_none()), ("alert", Some(l2.as_str()), Some("owner"), true));
        assert_eq!(steps(&fx, "alert").len(), alerts + 1);
        // An owner's want written during the automatic move's reading is not replaced by forge's.
        set_lines(&fx, vec![lines[0].clone()]).unwrap();
        let staging_before = fx.on_github("staging");
        let (repo, l3c) = (fx.repo.clone(), l3.clone());
        BETWEEN_READ_AND_WRITE.with(|h| *h.borrow_mut() = Some(Box::new(move || deploy_action(&repo, "staging", "staging", "ship", Some(l3c)).unwrap())));
        pass(&fx);
        assert_eq!(st(&fx, "staging").want.map(|w| w.by), Some("owner".into()));
        assert_eq!(fx.on_github("staging"), staging_before);
    }

    #[test]
    fn a_queued_deploy_cannot_export_history_to_a_changed_origin() {
        let Some(fx) = fixture::new() else { return };
        fx.main();
        set_lines(&fx, vec![line("prod", "prod", "https://example.invalid", false)]).unwrap();
        let sha = fx.landed("one.txt");
        assert!(deploy_action(&fx.repo, "prod", "old", "ship", Some(sha.clone())).is_err());
        act(&fx, "prod", "ship", Some(&sha)).unwrap();
        let other = fx.github.join("owner/other.git");
        git_in(fx.root(), &["init", "--bare", other.to_str().unwrap()]);
        git_in(fx.root(), &["remote", "set-url", "origin", "https://github.com/owner/other.git"]);
        assert!(follow(&fx.repo, &fx.g()).is_err());
        GIT_CALLS.lock().unwrap().clear();
        pass(&fx);
        assert!(pushes().is_empty());
        assert!(crate::store::git(&other, &["rev-parse", "--verify", "refs/heads/prod"]).is_none());
    }

    #[test]
    fn a_rollback_retry_checks_the_current_ask_list() {
        let Some(fx) = fixture::new() else { return };
        fx.main();
        let host = fx.host();
        host.set("prod", "prod", 500, true, "");
        set_lines(&fx, vec![line("prod", "prod", &host.url("prod"), false)]).unwrap();
        let good = fx.landed("one.txt");
        let bad = fx.landed("change.sql");
        bare(&fx, &["update-ref", "refs/heads/prod", &bad]);
        watching(&fx, "prod", &bad, Some(&good), "deploy");
        fx.gh(&["fail-protection", SLUG, "on"]);
        pass(&fx);
        assert_eq!(st(&fx, "prod").want.unwrap().tries, 1);
        fx.gh(&["fail-protection", SLUG, "off"]);
        let mut policy = load(&fx.repo).unwrap().policy;
        policy.ask.push("change.sql".into());
        set_policy(&fx.repo, policy, None).unwrap();
        pass(&fx);
        assert_eq!(fx.on_github("prod"), Some(bad));
        let state = st(&fx, "prod");
        assert_eq!(state.offer, Some(good));
        assert!(state.notice.unwrap().contains("change.sql"));
    }

    #[test]
    fn a_deploy_waits_for_a_new_remote_base_and_tracks_the_push_after_a_policy_change() {
        let Some(fx) = fixture::new() else { return };
        fx.main();
        let host = fx.host();
        host.set("prod", "prod", 200, true, "");
        set_lines(&fx, vec![line("prod", "prod", &host.url("prod"), true)]).unwrap();
        let sha = fx.landed("one.txt");
        fx.github_commit(&[("two.txt", "two")]);
        pass(&fx);
        assert!(fx.on_github("prod").is_none());
        assert_eq!(st(&fx, "prod").want.unwrap().tries, 1);
        follow(&fx.repo, &fx.g()).unwrap();
        let repo = fx.repo.clone();
        BETWEEN_READ_AND_WRITE.with(|h| *h.borrow_mut() = Some(Box::new(move || {
            let mut p = load(&repo).unwrap().policy;
            p.deploys[0].auto = false;
            set_policy(&repo, p, None).unwrap();
        })));
        pass(&fx);
        assert_eq!(fx.on_github("prod"), Some(sha.clone()));
        let state = st(&fx, "prod");
        assert_eq!(state.source, Some(sha));
        assert!(state.want.is_none());
        assert_eq!(state.phase, "watching");
    }

    #[test]
    fn a_finished_deploy_preserves_a_newer_owner_request() {
        let Some(fx) = fixture::new() else { return };
        fx.main();
        let host = fx.host();
        set_lines(&fx, vec![line("prod", "prod", &host.url("prod"), true)]).unwrap();
        let one = fx.landed("one.txt");
        let two = fx.landed("two.txt");
        edit_st(&fx, "prod", |x| x.want = Some(Want { sha: one.clone(), kind: "deploy".into(), by: "forge".into(), tries: 0 }));
        let (repo, next) = (fx.repo.clone(), two.clone());
        BETWEEN_READ_AND_WRITE.with(|h| *h.borrow_mut() = Some(Box::new(move || {
            let mut p = load(&repo).unwrap().policy;
            p.deploys[0].auto = false;
            set_policy(&repo, p, None).unwrap();
            deploy_action(&repo, "prod", "prod", "ship", Some(next)).unwrap();
        })));
        pass(&fx);
        assert_eq!(fx.on_github("prod"), Some(one));
        let state = st(&fx, "prod");
        assert_eq!(state.want.unwrap().sha, two);
        assert_eq!(state.source, fx.on_github("prod"));
        assert_eq!(state.phase, "waiting");
    }

    /// The security review's findings (C3), one check each.
    #[test]
    fn security_review_findings_stay_fixed() {
        let Some(fx) = fixture::new() else { return };
        fx.main();
        let host = fx.host();
        host.set("staging", "staging", 200, true, "");
        host.set("production", "production", 500, true, "");
        let mut staging = line("staging", "staging", &host.url("staging"), true);
        let production = line("production", "production", &host.url("production"), false);
        set_lines(&fx, vec![staging.clone(), production.clone()]).unwrap();
        let l1 = fx.landed("one.txt");
        // 1. A line switched to press-only drops forge's pending deploy, and the guard refuses one anyway.
        fx.gh(&["fail-protection", SLUG, "on"]);
        pass(&fx);
        assert_eq!(st(&fx, "staging").want.map(|w| (w.by, w.tries)), Some(("forge".into(), 1)));
        staging.auto = false;
        set_lines(&fx, vec![staging.clone(), production.clone()]).unwrap();
        assert!(st(&fx, "staging").want.is_none());
        fx.gh(&["fail-protection", SLUG, "off"]);
        edit_st(&fx, "staging", |x| x.want = Some(Want { sha: l1.clone(), kind: "deploy".into(), by: "forge".into(), tries: 0 }));
        let f = load(&fx.repo).unwrap();
        let w = st(&fx, "staging").want.unwrap();
        assert!(matches!(deploy(&fx.repo, &fx.g(), SLUG, &staging, &w, &st(&fx, "staging"), &f), Outcome::Lasting { .. }));
        assert!(fx.on_github("staging").is_none());
        edit_st(&fx, "staging", |x| x.want = None);
        // 2. Forge's own rollback never fast-forwards over a head someone moved back by hand.
        let l2 = fx.landed("two.txt");
        let old = bare(&fx, &["rev-parse", &format!("{l1}^")]);
        bare(&fx, &["update-ref", "refs/heads/production", &old]);
        watching(&fx, "production", &l2, Some(&l1), "deploy");
        pass(&fx);
        let n = st(&fx, "production").notice.unwrap();
        assert!(n.ends_with(&format!("production holds {}, which forge did not push: press Roll back again to replace it", short(&old))), "{n}");
        assert_eq!(fx.on_github("production").as_deref(), Some(old.as_str()));
        // 3. The checkout's signing config never runs a program in a same-files commit.
        git_in(fx.root(), &["config", "commit.gpgSign", "true"]);
        git_in(fx.root(), &["config", "gpg.program", "false"]);
        let c = same_files_commit(&fx.repo, &fx.g(), &l1, &l2, "test").unwrap();
        assert_eq!(tree(&fx.repo, &c), tree(&fx.repo, &l1));
        // 4. curl never expands a health URL's brackets into other addresses.
        host.set("x1", "staging", 200, true, "");
        assert!(!health(&format!("http://127.0.0.1:{}/x[1-1]", host.port), None).0);
        assert!(CURL_CALLS.lock().unwrap().last().unwrap().contains(&"-g".to_string()));
        // 5. Only the exact branch counts on GitHub, never a ref ending in its name.
        bare(&fx, &["update-ref", "refs/heads/a/refs/heads/elsewhere", &l1]);
        assert_eq!(remote_branch(&fx.repo, &fx.g(), SLUG, "elsewhere").unwrap(), None);
        // 6. A head adopted because it had the files never counts as forge's own push later.
        set_lines(&fx, vec![line("staging", "staging", &host.url("staging"), true)]).unwrap();
        let theirs = bare(&fx, &["commit-tree", &format!("{l2}^{{tree}}"), "-p", &old, "-m", "theirs"]);
        bare(&fx, &["update-ref", "refs/heads/staging", &theirs]);
        pass(&fx);
        assert!(steps(&fx, "deploy").iter().any(|s| s.status == "adopted" && s.sha.as_deref() == Some(theirs.as_str())));
        let l3 = fx.landed("three.txt");
        edit_st(&fx, "staging", |x| x.phase = "good".into());
        pass(&fx);
        let mine = fx.on_github("staging").unwrap();
        assert_eq!(tree_of(&fx, &mine), tree_of(&fx, &l3), "forge goes on from the head it adopted");
        bare(&fx, &["update-ref", "refs/heads/staging", &theirs]);
        fx.landed("four.txt");
        edit_st(&fx, "staging", |x| x.phase = "good".into());
        pass(&fx);
        assert!(st(&fx, "staging").notice.unwrap().contains(&format!("staging holds {}, which forge did not push", short(&theirs))));
        assert_eq!(fx.on_github("staging").as_deref(), Some(theirs.as_str()));
        // 7. A request's sha that is not a commit id is refused, never sliced.
        assert_eq!(short("aééééé"), "aééééé", "never cut inside a character");
        let e = err(act(&fx, "staging", "rollback", Some("éééééééé")));
        assert!(e.ends_with("is not a commit: look again"), "{e}");
    }

    /// D23: the deploy guard refuses the base, forge's branches and unnamed branches before anything runs.
    #[test]
    fn the_deploy_guard_refuses_every_branch_but_a_configured_deploy_branch() {
        let Some(fx) = fixture::new() else { return };
        fx.main();
        set_lines(&fx, vec![line("staging", "staging", "http://127.0.0.1:1/x", false)]).unwrap();
        let l1 = fx.landed("one.txt");
        let f = load(&fx.repo).unwrap();
        GIT_CALLS.lock().unwrap().clear();
        for b in ["main", "forge/x", "elsewhere"] {
            let want = Want { sha: l1.clone(), kind: "deploy".into(), by: "owner".into(), tries: 0 };
            match deploy(&fx.repo, &fx.g(), SLUG, &line("staging", b, "", false), &want, &DeployState::default(), &f) {
                Outcome::Lasting { reason, .. } => assert_eq!(reason, format!("forge pushes only to the deploy branches of your deploy lines, never {b}")),
                o => panic!("{b}: {o:?}"),
            }
        }
        // A want the ship file does not hold is never pushed either.
        let want = Want { sha: l1.clone(), kind: "deploy".into(), by: "owner".into(), tries: 0 };
        assert!(matches!(deploy(&fx.repo, &fx.g(), SLUG, &line("staging", "staging", "", false), &want, &DeployState::default(), &f), Outcome::Lasting { .. }));
        assert!(GIT_CALLS.lock().unwrap().is_empty());
    }
}
