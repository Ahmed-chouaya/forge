use crate::store::{forge_home, now_secs, read_json, write_json};
use anyhow::{Result, anyhow, bail};
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::process::Stdio;
use std::sync::{Arc, Mutex};
use tokio::process::Command;

#[derive(Clone, Debug, Serialize, Deserialize, PartialEq, Default)]
#[serde(rename_all = "lowercase")]
pub enum Status {
    #[default]
    Running,
    Ok,
    Failed,
    Cancelled,
}

#[derive(Clone, Debug, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct Job {
    pub id: String,
    pub repo: String,
    pub kind: String,
    pub title: String,
    pub status: Status,
    pub started: i64,
    pub ended: Option<i64>,
    #[serde(default)]
    pub lines: Vec<String>,
    #[serde(default)]
    pub session_id: Option<String>,
    #[serde(default)]
    pub parent: Option<String>,
    #[serde(default)]
    pub result: Option<String>,
    #[serde(default)]
    pub cost_usd: Option<f64>,
    #[serde(default)]
    pub review: Option<String>,
    /// The commit forge's verifier passed (team tasks): only this exact commit may merge.
    #[serde(default)]
    pub verified_sha: Option<String>,
    #[serde(default)]
    pub prompt: Option<String>,
    #[serde(default)]
    pub worktree: Option<String>,
    #[serde(default)]
    pub branch: Option<String>,
    #[serde(default)]
    pub base: Option<String>,
    #[serde(default)]
    pub base_branch: Option<String>,
    #[serde(default)]
    pub port: Option<u16>,
    #[serde(default)]
    pub pid: Option<u32>,
    #[serde(default)]
    pub agent: bool,
    #[serde(default)]
    pub pre_lines: usize,
    #[serde(default)]
    pub messages: Vec<String>,
    #[serde(default)]
    pub result_ok: Option<bool>,
    #[serde(default)]
    pub result_at: Option<i64>,
    /// "claude" (also when empty, for older jobs) or "opencode".
    #[serde(default)]
    pub runtime: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub opencode_limit: Option<f64>,
    #[serde(default)]
    pub model: Option<String>,
    #[serde(default)]
    pub tokens: u64,
    /// Started by a repository's team: the team board shows it, not the inbox.
    #[serde(default)]
    pub team: bool,
    /// Tool calls so far (the step cap counts these).
    #[serde(default)]
    pub steps: u32,
    /// A tool call or model step is in flight (longer stall window).
    #[serde(default)]
    pub in_tool: bool,
    /// Why forge stopped it (no progress, step cap, time limit).
    #[serde(default)]
    pub stopped: Option<String>,
    /// SHA-256 of the tool server token this job's runtime holds (tools::mcp); only a running job's token works.
    #[serde(default)]
    pub tool_token: Option<String>,
    /// The orchestrator chat this job belongs to (its reply turn, or a check or research it started).
    #[serde(default)]
    pub thread: Option<String>,
    /// The turn was started by an owner message (tools refuse writes otherwise).
    #[serde(default)]
    pub owner_turn: bool,
    /// An `init` job's files that were tracked and clean when it started: committed as forge when it ends well (OD3).
    #[serde(default)]
    pub commit_after: Vec<String>,
}

/// How an agent job runs: which model, whether it continues a session, and what it may do.
#[derive(Clone, Default)]
pub struct AgentSpec {
    pub uploads: Vec<String>,
    pub fix: bool,
    /// "runtime:model"; empty means App settings → model.
    pub model: String,
    pub resume: Option<String>,
    pub read_only: bool,
    pub full: bool,
    /// Work in the repository itself instead of a worktree (read-only agents such as a team lead).
    pub in_place: bool,
    pub team: bool,
    /// A lower spending cap than App settings → budget per task (research runs).
    pub max_usd: Option<f64>,
    /// Give the runtime forge's tool server (tools.rs).
    pub tools: bool,
    pub owner_turn: bool,
    pub thread: Option<String>,
}

#[derive(Clone, Debug, Default)]
pub struct Workspace {
    pub cwd: String,
    pub worktree: Option<String>,
    pub branch: Option<String>,
    pub base: Option<String>,
    pub base_branch: Option<String>,
    pub port: Option<u16>,
}

pub struct Launch {
    pub program: String,
    pub args: Vec<String>,
    pub agent: bool,
    /// Run inside the fence (agents always; see `sandbox`).
    pub fence: Option<crate::sandbox::Fence>,
}

#[derive(Default)]
pub struct Jobs {
    jobs: Mutex<HashMap<String, Job>>,
    pids: Mutex<HashMap<String, u32>>,
}

pub type SharedJobs = Arc<Jobs>;

fn jobs_dir() -> PathBuf {
    forge_home().join("app").join("jobs")
}

pub fn app_settings() -> Value {
    let defaults = json!({ "permissionMode": "acceptEdits", "model": "", "commit": true, "notify": true, "isolation": "worktree", "maxTaskUsd": 10.0, "dailyRepoUsd": 40.0, "maxTaskMinutes": 0, "stallMinutes": 7.5, "toolStallMinutes": 20, "maxTaskSteps": 250, "weeklyShare": 50, "fixReserve": 5, "memoryFreeGB": 2.0, "checkWaitMinutes": 15, "projectsFolder": "~/Projects", "neverShip": [], "chiefProjectsPerDay": 2, "chiefTeamsPerDay": 4 });
    let mut s = read_json(&forge_home().join("app/settings.json")).unwrap_or_else(|_| json!({}));
    for (k, v) in defaults.as_object().unwrap() {
        if s.get(k).is_none() {
            s[k] = v.clone();
        }
    }
    s
}

pub fn save_app_settings(value: &Value) -> Result<()> {
    let mode = value["permissionMode"].as_str().unwrap_or("");
    if !["default", "acceptEdits", "bypassPermissions"].contains(&mode) {
        bail!("permissionMode must be default, acceptEdits or bypassPermissions");
    }
    if !["worktree", "inplace"].contains(&value["isolation"].as_str().unwrap_or("worktree")) {
        bail!("isolation must be worktree or inplace");
    }
    if let Some(m) = value.get("model").and_then(|m| m.as_str()).filter(|m| !m.is_empty()) {
        if !crate::runtime::valid(m) {
            bail!("unknown model {m}");
        }
    }
    if let Some(v) = value.get("maxTaskMinutes") {
        if !v.as_u64().is_some_and(|n| n == 0 || (5..=1440).contains(&n)) {
            bail!("the time limit must be 0 (none) or between 5 and 1440 minutes");
        }
    }
    for (key, min, max) in [("stallMinutes", 1.0, 240.0), ("toolStallMinutes", 1.0, 480.0), ("maxTaskSteps", 10.0, 100_000.0), ("memoryFreeGB", 0.5, 64.0), ("checkWaitMinutes", 1.0, 240.0)] {
        if let Some(v) = value.get(key) {
            if !v.as_f64().is_some_and(|n| n >= min && n <= max) {
                bail!("{key} must be between {min} and {max}");
            }
        }
    }
    if let Some(v) = value.get("weeklyShare") {
        if !v.as_f64().is_some_and(|n| (1.0..=100.0).contains(&n)) {
            bail!("the weekly Claude share must be between 1 and 100 percent");
        }
    }
    let current = app_settings();
    let reserve = value.get("fixReserve").unwrap_or(&current["fixReserve"]);
    let share = value.get("weeklyShare").unwrap_or(&current["weeklyShare"]);
    if (reserve != &current["fixReserve"] || share != &current["weeklyShare"]) && !reserve.as_u64().is_some_and(|n| n <= 50 && (n as f64) < share.as_f64().unwrap_or_default()) {
        bail!("the reserve for fixes must be a whole number from 0 to 50, below the weekly share");
    }
    for key in ["maxTaskUsd", "dailyRepoUsd"] {
        if let Some(v) = value.get(key) {
            if !v.as_f64().is_some_and(|n| n > 0.0 && n <= 10_000.0) {
                bail!("{key} must be a dollar amount above 0");
            }
        }
    }
    if let Some(v) = value.get("allowUnfenced").filter(|v| !v.is_null()) {
        if !v.is_boolean() {
            bail!("allowUnfenced must be true or false");
        }
    }
    if let Some(v) = value.get("sandboxHome").filter(|v| !v.is_null()) {
        let home = PathBuf::from(std::env::var_os("HOME").unwrap_or_default());
        let ok = v.as_array().is_some_and(|a| a.iter().all(|p| p.as_str().is_some_and(|p| Path::new(p).is_absolute() && Path::new(p).starts_with(&home) && !p.contains(".."))));
        if !ok {
            bail!("extra folders agents may read must be absolute paths inside your home folder");
        }
    }
    if let Some(v) = value.get("sandboxPorts").filter(|v| !v.is_null()) {
        let ok = v.as_array().is_some_and(|a| a.iter().all(|p| p.as_u64().is_some_and(|n| (1..=65535).contains(&n) && !crate::sandbox::FORGE_PORTS.contains(&(n as u16)))));
        if !ok {
            bail!("ports agents may reach must be numbers from 1 to 65535, and never forge's own (4545, 4547)");
        }
    }
    // Only when it changed, so a folder that later disappears does not block unrelated saves.
    if let Some(v) = value.get("projectsFolder").filter(|v| **v != app_settings()["projectsFolder"]) {
        let p = v.as_str().map(crate::company::expand);
        if !p.as_ref().is_some_and(|p| p.is_absolute() && p.is_dir() && p != Path::new("/")) {
            bail!("the projects folder must be an existing folder (an absolute or ~/ path), not /");
        }
    }
    if let Some(v) = value.get("neverShip") {
        let entry = |e: &str| (e.starts_with('/') || e.starts_with("~/")) || (!e.starts_with('~') && crate::company::normalize_remote(e).is_some());
        if !v.as_array().is_some_and(|a| a.iter().all(|e| e.as_str().is_some_and(entry))) {
            bail!("the never-ship list holds one absolute path, ~/ path or repository URL per line");
        }
    }
    for key in ["chiefProjectsPerDay", "chiefTeamsPerDay"] {
        if let Some(v) = value.get(key) {
            if !v.as_u64().is_some_and(|n| n <= 20) {
                bail!("{key} must be a whole number from 0 to 20");
            }
        }
    }
    write_json(&forge_home().join("app/settings.json"), value)
}

/// The account's 7-day Claude Code usage, as the last agent run reported it (`rate_limit_event`; whole account, 0..1).
#[derive(Clone, Copy, Debug, Serialize, Deserialize, PartialEq)]
pub struct Usage {
    pub used: f64,
    pub resets: i64,
    pub at: i64,
}

static USAGE: Mutex<Option<Usage>> = Mutex::new(None);

/// Starts every refusal for the weekly share, so team code can wait instead of pausing.
pub const WEEKLY_WAIT: &str = "the weekly Claude share";
pub const STOPPED: &str = "the owner stopped everything";
/// Starts every merge refusal that waits for the owner's main checkout (the task keeps its try).
pub const MERGE_WAIT: &str = "forge waits to merge";

/// Starts every refusal to start an agent while free memory is low (the team waits, no try is spent).
pub const MEMORY_WAIT: &str = "forge waits for free memory";

/// Why forge must not start an agent or a check now: `MemAvailable` (whole machine, also inside a fence) is below the
/// owner's `memoryFreeGB`. An unreadable meminfo never blocks.
/// `heavy` (a full main check or a proof, about 5 GB for Systms) also needs FULL_CHECK_GB more on the machine and, when
/// forge's cgroup (`memory.max`, `memory.current`) is known, that much room inside forge's own limit.
pub fn memory_wait(meminfo: &str, s: &Value, heavy: bool, cgroup: Option<(u64, u64)>) -> Option<String> {
    const GIB: f64 = 1024.0 * 1024.0 * 1024.0;
    if let Some((max, current)) = cgroup.filter(|_| heavy) {
        let room = max.saturating_sub(current) as f64 / GIB;
        if room < FULL_CHECK_GB {
            return Some(format!("only {room:.1} GiB of room left inside forge's memory limit (a full check needs {FULL_CHECK_GB} GiB)"));
        }
    }
    let kb: f64 = meminfo.lines().find_map(|l| l.strip_prefix("MemAvailable:"))?.split_whitespace().next()?.parse().ok()?;
    let (free, base) = (kb / 1024.0 / 1024.0, s["memoryFreeGB"].as_f64().unwrap_or(2.0));
    let need = if heavy { base + FULL_CHECK_GB } else { base };
    (free < need).then(|| format!("only {free:.1} GiB of memory free (forge starts {} from {need} GiB)", if heavy { "a full check" } else { "agents and checks" }))
}

// shortcut: the measured Systms full-check peak (5.1 GB, 2026-11-28); make it per repository if other projects differ much
const FULL_CHECK_GB: f64 = 5.0;

/// Forge's cgroup `memory.max` and `memory.current` (None outside its service, or with no limit).
fn cgroup_memory() -> Option<(u64, u64)> {
    let dir = forge_cgroup_dir()?;
    let read = |f: &str| std::fs::read_to_string(dir.join(f)).ok()?.trim().parse::<u64>().ok();
    Some((read("memory.max")?, read("memory.current")?))
}

fn meminfo() -> String {
    std::fs::read_to_string("/proc/meminfo").unwrap_or_default()
}

/// `<FORGE_HOME>.locks`: beside forge's home, never inside it (fences hide ~/.forge), bound read-only into every fence.
pub fn lock_dir() -> PathBuf {
    let mut dir = forge_home().into_os_string();
    dir.push(".locks");
    PathBuf::from(dir)
}

/// Creates the lock folder and the machine-wide browser-check lock file if missing (startup, and before each merge).
pub fn init_locks() -> Result<PathBuf> {
    let dir = lock_dir();
    std::fs::create_dir_all(&dir)?;
    let file = dir.join("browser-check");
    if !file.exists() {
        std::fs::write(&file, "")?;
    }
    Ok(file)
}

/// What a forge CLI needs to take the one browser-check lock: the file, how long it may wait, and the memory guard.
pub fn lock_env(wait_minutes: f64) -> Vec<(String, String)> {
    let free = app_settings()["memoryFreeGB"].as_f64().unwrap_or(2.0);
    vec![("FORGE_CHECK_LOCK".into(), lock_dir().join("browser-check").to_string_lossy().into_owned()), ("FORGE_CHECK_WAIT_MINUTES".into(), wait_minutes.to_string()), ("FORGE_MEMORY_FREE_GB".into(), free.to_string())]
}

fn check_wait_minutes() -> f64 {
    app_settings()["checkWaitMinutes"].as_f64().unwrap_or(15.0)
}

/// Its own file, so saving App settings (which rewrites settings.json whole) cannot clear it.
fn stopped_file() -> PathBuf {
    forge_home().join("app").join("stopped.json")
}

pub fn stopped() -> bool {
    stopped_file().exists()
}

pub fn set_stopped(on: bool) -> Result<()> {
    if on {
        write_json(&stopped_file(), &json!({ "at": now_secs() }))
    } else {
        match std::fs::remove_file(stopped_file()) {
            Err(e) if e.kind() != std::io::ErrorKind::NotFound => Err(e.into()),
            _ => Ok(()),
        }
    }
}

fn usage_file() -> PathBuf {
    forge_home().join("app/usage.json")
}

/// Keep the newer reading: a later window, or more use in the same one (replayed log lines after a restart are older).
fn newer(old: Option<Usage>, new: Usage) -> bool {
    old.is_none_or(|o| new.resets > o.resets || (new.resets == o.resets && new.used >= o.used))
}

fn load(u: &mut Option<Usage>) {
    if u.is_none() {
        *u = read_json(&usage_file()).ok().and_then(|v| serde_json::from_value(v).ok());
    }
}

fn record_usage(new: Usage) {
    let mut u = USAGE.lock().unwrap();
    load(&mut u);
    if newer(*u, new) {
        *u = Some(new);
        let _ = write_json(&usage_file(), &json!(new));
    }
}

/// The last weekly reading, only while it is recent: an old one (billing changed, or Claude Code stopped reporting)
/// must not switch off the dollar caps.
pub fn claude_week() -> Option<Usage> {
    let mut u = USAGE.lock().unwrap();
    load(&mut u);
    u.filter(|x| fresh(x, now_secs()))
}

fn fresh(u: &Usage, now: i64) -> bool {
    u.at > now - 8 * 86_400
}

/// Past the reset the stored number is stale and counts as a new week; the next run reports the real one.
fn share_used(u: &Usage, now: i64, share: f64) -> bool {
    share < 100.0 && fresh(u, now) && now < u.resets && u.used * 100.0 >= share
}

/// Why a new agent on `model` must wait for the weekly window to reset, if it must (Claude Code only).
pub fn weekly_wait(model: &str, fix: bool) -> Option<String> {
    if crate::runtime::split(&crate::runtime::resolve(model)).0 != "claude" {
        return None;
    }
    let settings = app_settings();
    let share = settings["weeklyShare"].as_f64().unwrap_or(50.0);
    let u = claude_week()?;
    if !fix && share < 100.0 && crate::sched::any_trigger_on() {
        let reserve = settings["fixReserve"].as_u64().unwrap_or(5);
        return share_used(&u, now_secs(), (share - reserve as f64).max(0.0)).then(|| {
            format!(
                "{WEEKLY_WAIT} ({share}%, {reserve} points of it kept for fixes) is used; new agents wait until {}; fixes from triggers still start (App settings → weekly share)",
                local_time(u.resets)
            )
        });
    }
    share_used(&u, now_secs(), share).then(|| format!("{WEEKLY_WAIT} ({share}%) is used; new agents wait until {} (App settings → weekly share)", local_time(u.resets)))
}

/// "Tue 14:00" in this machine's time zone.
pub fn local_time(ts: i64) -> String {
    let t = ts + crate::sched::local_offset();
    let day = ["Thu", "Fri", "Sat", "Sun", "Mon", "Tue", "Wed"][t.div_euclid(86_400).rem_euclid(7) as usize];
    let secs = t.rem_euclid(86_400);
    format!("{day} {:02}:{:02}", secs / 3600, secs % 3600 / 60)
}

pub fn forge_cli() -> (String, Vec<String>) {
    if let Ok(cli) = std::env::var("FORGE_CLI") {
        return (cli, vec![]);
    }
    let local = Path::new(env!("CARGO_MANIFEST_DIR")).join("../bin/forge.js");
    if local.exists() {
        return ("node".into(), vec![local.to_string_lossy().into_owned()]);
    }
    ("forge".into(), vec![])
}

/// Unique even for jobs started in the same millisecond (two tasks once shared a job, and one merged the other's branch).
fn new_id(kind: &str) -> String {
    use std::sync::atomic::{AtomicU64, Ordering};
    static LAST: AtomicU64 = AtomicU64::new(0);
    let now = std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map(|d| d.as_millis() as u64).unwrap_or(0);
    let id = LAST.fetch_update(Ordering::SeqCst, Ordering::SeqCst, |last| Some(now.max(last + 1))).map(|last| now.max(last + 1)).unwrap_or(now);
    format!("{id}-{kind}")
}

impl Jobs {
    /// Tests store finished jobs directly.
    #[cfg(test)]
    pub fn put(&self, job: Job) {
        self.jobs.lock().unwrap().insert(job.id.clone(), job);
    }

    pub fn load() -> SharedJobs {
        let jobs = Jobs::default();
        let mut never_started = vec![];
        let mut interrupted = vec![];
        if let Ok(entries) = std::fs::read_dir(jobs_dir()) {
            for entry in entries.flatten() {
                if let Ok(mut job) = read_json(&entry.path()).and_then(|v| serde_json::from_value::<Job>(v).map_err(Into::into)) {
                    // Only Linux can reattach by log descriptor. Never signal a recycled PID on restart.
                    if !cfg!(target_os = "linux") && matches!(job.status, Status::Running | Status::Cancelled) && (job.pid.is_some() || log_path(&job.id, "out").exists()) {
                        clear_agent_files(&job.id);
                        if job.status == Status::Running {
                            job.status = Status::Failed;
                            job.lines.push("[interrupted by an engine restart, check the checkout before retrying]".into());
                        }
                        job.pid = None;
                        job.ended = Some(now_secs());
                        interrupted.push(job.id.clone());
                    }
                    if job.status == Status::Running && job.pid.is_none() && log_path(&job.id, "out").exists() {
                        // forge died between starting the agent and saving its pid: find it by the log it writes to.
                        job.pid = pid_writing_to(&log_path(&job.id, "out"));
                    }
                    if job.status == Status::Running && job.pid.is_none() && !log_path(&job.id, "out").exists() {
                        // forge died while it set this job up: not the agent's failure (a team redoes it, no try spent).
                        clear_agent_files(&job.id);
                        job.status = Status::Cancelled;
                        job.ended = Some(now_secs());
                        job.lines.push("[forge-app restarted before this job's agent started]".into());
                        never_started.push(job.id.clone());
                    } else if job.status == Status::Running && !job.pid.is_some_and(pid_alive) && !log_path(&job.id, "out").exists() {
                        job.status = Status::Failed;
                        job.lines.push("[forge-app restarted while this job was running]".into());
                    }
                    if job.runtime == "opencode" && job.status != Status::Running && !(job.status == Status::Cancelled && job.pid.is_some() && log_path(&job.id, "out").exists()) {
                        clear_agent_files(&job.id);
                        let _ = std::fs::remove_file(log_path(&job.id, "out"));
                    }
                    jobs.jobs.lock().unwrap().insert(job.id.clone(), job);
                }
            }
        }
        let jobs = Arc::new(jobs);
        for id in never_started.iter().chain(&interrupted) {
            jobs.persist(id);
        }
        crate::team::spare_cancelled(&never_started);
        // A job cancelled with its pid whose follow never finished (forge died within seconds of the stop) is followed
        // to its end too, so its process, logs and token file are cleaned up; its status stays Cancelled.
        let resume: Vec<Job> = jobs.jobs.lock().unwrap().values().filter(|j| j.status == Status::Running || (j.status == Status::Cancelled && j.pid.is_some() && log_path(&j.id, "out").exists())).cloned().collect();
        crate::sandbox::drop_agent_logins_except(&resume.iter().map(|j| j.id.clone()).collect::<Vec<_>>());
        for job in resume {
            if job.status == Status::Cancelled {
                if let Some(pid) = job.pid.filter(|p| pid_alive(*p)) {
                    unsafe_kill_group(pid);
                }
            }
            jobs.update(&job.id, |j| {
                j.lines.truncate(j.pre_lines);
                j.lines.push("[forge-app restarted: following this job again]".into());
            });
            if let Some(pid) = job.pid {
                jobs.pids.lock().unwrap().insert(job.id.clone(), pid);
            }
            let me = jobs.clone();
            tokio::spawn(async move { me.follow(job.id.clone(), job.agent, None).await });
        }
        jobs
    }

    pub fn list(&self, repo: Option<&str>) -> Vec<Value> {
        let jobs = self.jobs.lock().unwrap();
        let mut list: Vec<&Job> = jobs.values().filter(|j| repo.is_none_or(|r| j.repo == r)).collect();
        list.sort_by(|a, b| b.started.cmp(&a.started));
        list.into_iter()
            .map(|j| {
                let mut v = serde_json::to_value(j).unwrap();
                v["lineCount"] = json!(j.lines.len());
                v["lines"] = json!(j.lines.iter().rev().take(3).rev().collect::<Vec<_>>());
                v["result"] = json!(Jobs::summary_of(j));
                v.as_object_mut().unwrap().remove("messages");
                v
            })
            .collect()
    }

    pub fn get(&self, id: &str, since: usize) -> Option<Value> {
        let jobs = self.jobs.lock().unwrap();
        let job = jobs.get(id)?;
        let mut v = serde_json::to_value(job).unwrap();
        v["lines"] = json!(job.lines.iter().skip(since).collect::<Vec<_>>());
        v["lineCount"] = json!(job.lines.len());
        v["result"] = json!(Jobs::summary_of(job));
        v.as_object_mut().unwrap().remove("messages");
        Some(v)
    }

    pub fn spent_since(&self, repo: &str, since: i64) -> f64 {
        self.jobs.lock().unwrap().values().filter(|j| j.repo == repo && j.started >= since).filter_map(|j| j.cost_usd).sum()
    }

    /// Today's spend that counts toward the daily dollar cap: Claude runs on a subscription that reports its weekly
    /// usage are limited by the weekly share instead, so they are left out.
    fn billed_today(&self, repo: &str) -> f64 {
        let weekly = claude_week().is_some();
        self.jobs.lock().unwrap().values().filter(|j| j.repo == repo && j.started >= day_start() && !(weekly && (j.runtime == "claude" || j.runtime.is_empty()))).filter_map(|j| j.cost_usd).sum()
    }

    /// Agents working on a repository right now (any role).
    /// The running job holding this tool token hash.
    pub fn tool_caller(&self, hash: &str) -> Option<Job> {
        self.jobs.lock().unwrap().values().find(|j| j.status == Status::Running && j.tool_token.as_deref() == Some(hash)).cloned()
    }

    /// A running job holding `token` for the tool server, as tests need it.
    #[cfg(test)]
    pub fn add_tool_job(&self, token: &str, owner_turn: bool) {
        let job = Job { id: format!("tool-{token}"), repo: "/r".into(), kind: "orchestrator".into(), title: "t".into(), agent: true, tool_token: Some(crate::tools::hash_token(token)), owner_turn, ..Default::default() };
        self.jobs.lock().unwrap().insert(job.id.clone(), job);
    }

    /// Stops every running job that uses forge's tool server, with the reason in its log.
    pub fn stop_tool_jobs(&self, why: &str) {
        let ids: Vec<String> = self.jobs.lock().unwrap().values().filter(|j| j.status == Status::Running && j.tool_token.is_some()).map(|j| j.id.clone()).collect();
        for id in ids {
            self.log(&id, format!("✗ {why}"));
            let _ = self.cancel(&id);
            self.persist(&id);
        }
    }

    /// Every running agent job except the owner's own chat turns, including agents still being set up (no process yet).
    pub fn running_agents_except_owner_turns(&self) -> Vec<String> {
        self.jobs.lock().unwrap().values().filter(|j| j.status == Status::Running && (j.agent || j.pid.is_none()) && !(j.owner_turn && ["orchestrator", "lead-reply"].contains(&j.kind.as_str()))).map(|j| j.id.clone()).collect()
    }

    /// Every job started for a chat (`lead:<repo>` for a lead's), oldest first.
    /// How many of these jobs are still running (a chat's helpers).
    pub fn running_count(&self, ids: &[String]) -> usize {
        ids.iter().filter(|d| self.job(d).is_some_and(|j| j.status == Status::Running)).count()
    }

    /// The jobs among `ids` that finished and are not in `reported` yet.
    pub fn finished_unreported(&self, ids: &[String], reported: &[String]) -> Vec<Job> {
        ids.iter().filter(|d| !reported.contains(d)).filter_map(|d| self.job(d)).filter(|j| j.status != Status::Running).collect()
    }

    pub fn of_thread(&self, thread: &str) -> Vec<Job> {
        let mut list: Vec<Job> = self.jobs.lock().unwrap().values().filter(|j| j.thread.as_deref() == Some(thread)).cloned().collect();
        list.sort_by(|a, b| a.started.cmp(&b.started).then(a.id.cmp(&b.id)));
        list
    }

    pub fn set_thread(&self, id: &str, thread: &str) {
        self.update(id, |j| j.thread = Some(thread.to_string()));
        self.persist(id);
    }

    pub fn running_agents(&self, repo: &str) -> usize {
        self.jobs.lock().unwrap().values().filter(|j| j.repo == repo && j.status == Status::Running && AGENT_KINDS.contains(&j.kind.as_str())).count()
    }

    pub fn running(&self, repo: &str, kinds: &[&str]) -> Option<String> {
        self.jobs.lock().unwrap().values().find(|j| j.repo == repo && j.status == Status::Running && kinds.contains(&j.kind.as_str())).map(|j| j.id.clone())
    }

    fn update(&self, id: &str, f: impl FnOnce(&mut Job)) {
        if let Some(job) = self.jobs.lock().unwrap().get_mut(id) {
            f(job);
        }
    }

    /// Records the commit a team task's checks will judge (see `merge`).
    pub fn set_verified(&self, id: &str, sha: Option<String>) {
        self.update(id, |j| j.verified_sha = sha);
        self.persist(id);
    }

    fn commit_job_files(&self, job: &Job) {
        let repo = Path::new(&job.repo);
        let lock = checkout_lock(repo);
        let _held = lock.lock().unwrap_or_else(|e| e.into_inner());
        let files: Vec<&str> = job.commit_after.iter().map(String::as_str).collect();
        match crate::store::commit_forge(repo, &files, "forge: setup updated") {
            Ok(Some(sha)) => self.log(&job.id, format!("● forge committed the files it changed ({})", &sha[..sha.len().min(10)])),
            Ok(None) => {}
            Err(e) => self.log(&job.id, format!("✗ {e:#}")),
        }
        self.persist(&job.id);
    }

    pub fn set_commit_after(&self, id: &str, files: Vec<String>) {
        self.update(id, |j| j.commit_after = files);
        self.persist(id);
    }

    fn persist(&self, id: &str) {
        if let Some(job) = self.jobs.lock().unwrap().get(id) {
            let _ = write_json(&jobs_dir().join(format!("{id}.json")), &serde_json::to_value(job).unwrap());
        }
    }

    pub fn set_review(&self, id: &str, review: &str) -> Result<()> {
        let mut found = false;
        self.update(id, |j| {
            j.review = Some(review.to_string());
            found = true;
        });
        if !found {
            bail!("unknown job {id}");
        }
        self.persist(id);
        Ok(())
    }

    /// Another running job in `job`'s checkout (a send-back or retry continues in the same clone).
    fn busy_in(&self, job: &Job) -> Option<String> {
        job.worktree.as_ref()?;
        self.jobs.lock().unwrap().values().find(|j| j.id != job.id && j.status == Status::Running && j.worktree == job.worktree).map(|j| j.id.clone())
    }

    pub fn repo_of(&self, id: &str) -> Option<String> {
        self.jobs.lock().unwrap().get(id).map(|j| j.repo.clone())
    }

    /// Decided under the jobs lock, the same one spawn_process records a pid under, so a job is either cancelled before
    /// it launches (spawn_process then kills what it just started) or killed by its pid; and written to disk at once, so a
    /// restart right after still knows the stop was on purpose.
    pub fn cancel(&self, id: &str) -> Result<()> {
        let pid = {
            let mut all = self.jobs.lock().unwrap();
            let Some(j) = all.get_mut(id).filter(|j| j.status == Status::Running) else { bail!("job {id} is not running") };
            j.status = Status::Cancelled;
            if j.pid.is_none() {
                j.ended = Some(now_secs());
            }
            j.pid
        };
        if let Some(pid) = pid {
            unsafe_kill_group(pid);
        }
        self.persist(id);
        Ok(())
    }

    /// The agent's real summary: its final message, unless that is a short aside after a longer report (e.g. a reply to a hook that fired at the end).
    pub fn summary_of(job: &Job) -> Option<String> {
        let last = job.result.clone()?;
        if last.chars().count() >= 600 {
            return Some(last);
        }
        let report = job.messages.iter().rev().skip(1).find(|m| m.chars().count() >= 600 && m.chars().count() > last.chars().count() * 2);
        Some(match report {
            Some(r) => format!("{r}\n\n{last}"),
            None => last,
        })
    }

    pub fn job(&self, id: &str) -> Option<Job> {
        self.jobs.lock().unwrap().get(id).cloned()
    }

    fn log(&self, id: &str, line: impl Into<String>) {
        let line = line.into();
        self.update(id, |j| j.lines.push(line));
    }

    /// A job that never launched: its tool token file goes too.
    fn fail(&self, id: &str, why: String) {
        clear_agent_files(id);
        crate::sandbox::drop_agent_login(id);
        self.update(id, |j| {
            if j.status == Status::Cancelled { return; }
            if j.runtime == "opencode" {
                j.result_ok = Some(false);
                j.result = Some(why.clone());
            }
            j.lines.push(format!("✗ {why}"));
            j.status = Status::Failed;
            j.ended = Some(now_secs());
        });
        self.persist(id);
    }

    fn insert(&self, id: String, repo: &str, kind: &str, title: &str, parent: Option<String>, prompt: Option<String>, ws: &Workspace) -> String {
        let job = Job {
            id: id.clone(),
            repo: repo.to_string(),
            kind: kind.to_string(),
            title: title.to_string(),
            status: Status::Running,
            started: now_secs(),
            parent,
            prompt,
            worktree: ws.worktree.clone(),
            branch: ws.branch.clone(),
            base: ws.base.clone(),
            base_branch: ws.base_branch.clone(),
            port: ws.port,
            ..Default::default()
        };
        self.jobs.lock().unwrap().insert(id.clone(), job);
        self.persist(&id);
        id
    }

    /// A forge CLI job (check, verify, discover, init) or a one-off agent with its own fence (mine). The CLI runs outside
    /// the fence and fences every command the repository defines through `forge-app wrap` (FORGE_WRAP).
    pub fn start(self: &Arc<Self>, repo: &str, kind: &str, title: &str, program: String, args: Vec<String>, agent: bool, parent: Option<String>, prompt: Option<String>, fence: Option<crate::sandbox::Fence>) -> Result<String> {
        let ws = Workspace { cwd: repo.to_string(), ..Default::default() };
        let env = if agent { vec![] } else { [wrap_env()?, lock_env(check_wait_minutes())].concat() };
        let id = self.insert(new_id(kind), repo, kind, title, parent, prompt, &ws);
        self.spawn_process(&id, &ws, Launch { program, args, agent, fence }, env)?;
        Ok(id)
    }

    /// Agent jobs: prepare the workspace (a fresh worktree, the parent's, or the repository itself), then run the chosen runtime inside it.
    pub fn start_agent(self: &Arc<Self>, repo: &str, kind: &str, title: &str, prompt: Option<String>, parent: Option<&Job>, spec: AgentSpec, make_prompt: impl FnOnce(&Workspace) -> String + Send + 'static) -> Result<String> {
        let settings = app_settings();
        let model = crate::runtime::resolve(&spec.model);
        if !crate::runtime::valid(&model) {
            bail!("unknown model {model}");
        }
        // Verifiers finish work already built; the owner's own chats (orchestrator, lead replies to the owner) are the
        // owner's choice. A lead reply to the orchestrator is not, so the orchestrator cannot spend past the limit.
        let owner_chat = spec.owner_turn && ["orchestrator", "lead-reply"].contains(&kind);
        // The owner's own actions (a chat turn, a Run now) still start while stopped.
        if stopped() && !spec.owner_turn {
            bail!("{STOPPED}: no new agents start until the owner presses Start again");
        }
        if !["verify-agent", "review-agent"].contains(&kind) && !owner_chat {
            if let Some(why) = weekly_wait(&model, spec.fix) {
                bail!("{why}");
            }
        }
        // Unlike the weekly share, verifiers and reviewers wait too: they run the heaviest checks.
        if !owner_chat {
            if let Some(why) = memory_wait(&meminfo(), &settings, false, None) {
                bail!("{MEMORY_WAIT}: {why}");
            }
        }
        // A Claude subscription that reports its weekly usage is limited by the weekly share, not by dollars.
        let budget = if crate::runtime::split(&model).0 == "claude" && claude_week().is_some() {
            spec.max_usd
        } else {
            let spent = self.billed_today(repo);
            let remaining = settings["dailyRepoUsd"].as_f64().unwrap_or(40.0) - spent;
            if remaining < 0.25 {
                bail!("the daily agent budget for this repository is used up (${spent:.2} spent today; App settings → daily budget)");
            }
            Some(settings["maxTaskUsd"].as_f64().unwrap_or(10.0).min(remaining).min(spec.max_usd.unwrap_or(f64::MAX)))
        };
        let instructions = read_json(&Path::new(repo).join("forge.json")).ok().and_then(|c| c["agent"]["instructions"].as_str().map(String::from)).filter(|s| !s.trim().is_empty());
        let isolate = (settings["isolation"] != "inplace" || kind == "plumbing") && !spec.in_place;
        let reuse = parent.filter(|p| p.worktree.as_deref().is_some_and(|w| Path::new(w).is_dir()));
        if matches!(kind, "verify-agent" | "review-agent") && reuse.is_none() {
            bail!("the work to verify is gone (its worktree was removed)");
        }
        if !isolate && !spec.read_only && reuse.is_none() && !matches!(crate::release::shipping(repo), Ok(None)) {
            bail!("{}", crate::release::INPLACE_REFUSAL);
        }
        let id_hint = new_id(kind);
        let ws = match reuse {
            Some(p) => Workspace { cwd: p.worktree.clone().unwrap(), worktree: p.worktree.clone(), branch: p.branch.clone(), base: p.base.clone(), base_branch: p.base_branch.clone(), port: Some(free_port()?) },
            None if isolate => plan_worktree(repo, &id_hint, title)?,
            None => Workspace { cwd: repo.to_string(), base: crate::store::git(Path::new(repo), &["rev-parse", "HEAD"]), ..Default::default() },
        };
        let id = self.insert(id_hint, repo, kind, title, parent.map(|p| p.id.clone()), prompt, &ws);
        let runtime = crate::runtime::split(&model).0.to_string();
        self.update(&id, |j| {
            j.runtime = runtime.clone();
            if runtime == "opencode" {
                j.agent = true;
                j.opencode_limit = budget;
            }
            j.model = Some(model.clone());
            j.team = spec.team;
            j.thread = spec.thread.clone();
            j.owner_turn = spec.owner_turn;
        });
        self.persist(&id);
        let is_oc = runtime == "opencode";
        let oc_model = crate::runtime::split(&model).1.to_owned();
        let oc_config = |tools| crate::opencode::config(&oc_model, spec.read_only, spec.full || settings["permissionMode"] == "bypassPermissions", tools);
        // The token reaches the runtime only in a private config file, never in the prompt or the logged command.
        let tools = match (spec.tools, crate::tools::TOOL_PORT.get()) {
            (true, Some(&port)) => {
                let token = crate::auth::random_hex(32);
                self.update(&id, |j| j.tool_token = Some(crate::tools::hash_token(&token)));
                let file = token_file(&id);
                let mut config = crate::tools::mcp_config(port, &token);
                if is_oc { config = oc_config(Some(config)); }
                if let Err(e) = write_private(&file, &config.to_string()) {
                    self.fail(&id, format!("could not write the tool config: {e:#}"));
                    return Err(e);
                }
                Some((file, port))
            }
            (true, None) => {
                self.fail(&id, "forge's tool server is not running".into());
                bail!("forge's tool server is not running");
            }
            _ => None,
        };
        if is_oc && tools.is_none() {
            if let Err(e) = write_private(&token_file(&id), &oc_config(None).to_string()) {
                self.fail(&id, format!("could not write OpenCode settings: {e:#}"));
                return Err(e);
            }
        }
        let me = self.clone();
        let repo = repo.to_string();
        let create = isolate && reuse.is_none();
        let job_id = id.clone();
        let kind_owned = kind.to_string();
        tokio::spawn(async move {
            let id = job_id;
            if create {
                let (ws2, jid, repo2) = (ws.clone(), id.clone(), repo.clone());
                let me2 = me.clone();
                let made = tokio::task::spawn_blocking(move || create_worktree(&repo2, &ws2, |l| me2.log(&jid, l))).await;
                match made {
                    Ok(Ok(())) => {}
                    Ok(Err(e)) => return me.fail(&id, format!("could not create the worktree: {e:#}")),
                    Err(e) => return me.fail(&id, format!("worktree setup crashed: {e}")),
                }
            }
            let mut env = agent_env_for(&repo, &ws, &kind_owned);
            let mut oc = None;
            if is_oc {
                env.retain(|(k,_)| k.starts_with("FORGE_") || k.starts_with("GIT_"));
                let prepared = tokio::task::spawn_blocking(move || crate::opencode::prepare(&oc_model)).await;
                match prepared {
                    Ok(Ok((bin, key))) => {
                        oc = Some(bin);
                        env.push(("OPENCODE_CONFIG".into(), token_file(&id).to_string_lossy().into_owned()));
                        if let Some(key) = key {
                            let file = token_file(&id).with_extension("key");
                            if write_private(&file, &key.to_string()).is_err() {
                                return me.fail(&id, "could not prepare the OpenCode login".into());
                            }
                            env.push(("FORGE_OC_KEY".into(), file.to_string_lossy().into_owned()));
                        }
                    }
                    Ok(Err(e)) => return me.fail(&id, e.to_string()),
                    Err(_) => return me.fail(&id, "OpenCode setup failed".into()),
                }
            } else if let Some((file, _)) = &tools {
                env.push(("FORGE_MCP_CONFIG".into(), file.to_string_lossy().into_owned()));
            }
            let mut prompt = make_prompt(&ws);
            if let Some(text) = &instructions {
                prompt.push_str(&format!("\n\nInstructions from the owner for every task in this repository (they override conflicting rules in AGENTS.md or CLAUDE.md):\n{text}"));
            }
            let (program, args) = crate::runtime::command(&crate::runtime::Spec { model: &model, prompt: &prompt, resume: spec.resume.as_deref(), read_only: spec.read_only, full: spec.full, budget_usd: budget, mcp_config: tools.as_ref().filter(|_| runtime == "claude").map(|(f, _)| f.to_string_lossy().into_owned()) });
            let st = app_settings();
            let limit = format!("{}stopped after {} min without progress ({} min inside one step) or {} tool calls", match budget.filter(|_| runtime == "claude") { Some(b) => format!("budget ${b:.2} · "), None => String::new() }, st["stallMinutes"], st["toolStallMinutes"], st["maxTaskSteps"]);
            me.log(&id, format!("● {model} · {limit}{} · pushing is blocked", if spec.read_only { " · read-only" } else { "" }));
            let mut fence = fence_for(&kind_owned, spec.read_only, &repo, &ws);
            for upload in spec.uploads {
                if let Some(file) = crate::team::find_upload(&upload) {
                    fence.read.push(PathBuf::from(file.path));
                }
            }
            fence.opencode = oc;
            if is_oc {
                if tools.is_none() { fence.read.push(token_file(&id)); }
                fence.read.push(token_file(&id).with_extension("key"));
            }
            fence.role = kind_owned.clone();
            fence.job = id.clone();
            if let Some((file, port)) = &tools {
                fence.read.push(file.clone());
                fence.host_ports.push(*port);
            }
            // Cancelled, or the owner stopped everything, while the clone was made: it never launches. A stopped team's
            // job is spared, so the team redoes it after Start without counting a failure.
            if me.job(&id).is_none_or(|j| j.status != Status::Running) {
                clear_agent_files(&id);
                return;
            }
            if stopped() && !spec.owner_turn {
                clear_agent_files(&id);
                crate::team::spare_cancelled(std::slice::from_ref(&id));
                if me.cancel(&id).is_ok() {
                    me.log(&id, format!("✗ {STOPPED} before this agent started"));
                    me.persist(&id);
                }
                return;
            }
            if let Err(e) = me.spawn_process(&id, &ws, Launch { program, args, agent: true, fence: Some(fence) }, env) {
                me.fail(&id, format!("{e:#}"));
            }
        });
        Ok(id)
    }

    fn spawn_process(self: &Arc<Self>, id: &str, ws: &Workspace, launch: Launch, env: Vec<(String, String)>) -> Result<()> {
        let Launch { program, args, agent, fence } = launch;
        std::fs::create_dir_all(logs_dir())?;
        // The command as the agent sees it is logged; the fence around it is summarised in one line.
        self.log(id, format!("$ {} {}", program, args.iter().map(|a| if a.contains(' ') { format!("{a:?}") } else { a.clone() }).collect::<Vec<_>>().join(" ")));
        let (program, args, env) = match fence {
            Some(f) => {
                let (p, a, e, fenced) = fenced_launch(program, args, env, &ws.cwd, &f, true).map_err(|why| anyhow!(why))?;
                self.log(id, if f.opencode.is_some() {
                    if token_file(id).with_extension("key").exists() { "● fenced OpenCode · temporary home · commands can read the selected provider's key" }
                    else { "● fenced OpenCode · temporary home · anonymous provider" }
                } else if fenced { "● fenced: own files, processes and network; no forge API, no ~/.forge, no credentials" } else { "● NOT fenced: the owner allowed unfenced agents in App settings" });
                (p, a, e)
            }
            None => (program, args, env),
        };
        let oc = self.job(id).is_some_and(|j| j.runtime == "opencode");
        let out = if oc {
            crate::store::create_private(&log_path(id, "out"))?
        } else { std::fs::File::create(log_path(id, "out"))? };
        let err = if oc { Stdio::null() } else { Stdio::from(std::fs::File::create(log_path(id, "err"))?) };
        let mut cmd = Command::new(&program);
        cmd.args(&args).current_dir(&ws.cwd).envs(env).stdin(Stdio::null()).stdout(Stdio::from(out)).stderr(err).kill_on_drop(false);
        #[cfg(unix)]
        cmd.process_group(0);
        #[cfg(target_os = "macos")]
        cmd.env("FORGE_PARENT_PIPE", "1").stdin(Stdio::piped());
        let child = cmd.spawn().map_err(|e| anyhow!("could not start {program}: {e}"))?;
        #[cfg(windows)]
        let group = match windows_group(&child) {
            Ok(group) => group,
            Err(err) => {
                if let Some(pid) = child.id() { unsafe_kill_group(pid); }
                return Err(err.into());
            }
        };
        let pid = child.id();
        // Recorded under the jobs lock only if the job is still running: a cancel that landed since the caller's check
        // (Stop with cancel) means it must not run, so it is killed at once and followed only to clean up.
        let launched = {
            let mut all = self.jobs.lock().unwrap();
            match all.get_mut(id).filter(|j| j.status == Status::Running) {
                Some(j) => {
                    j.pid = pid;
                    j.agent = agent;
                    j.pre_lines = j.lines.len();
                    if let Some(pid) = pid {
                        self.pids.lock().unwrap().insert(id.to_string(), pid);
                    }
                    true
                }
                None => false,
            }
        };
        if !launched {
            if let Some(pid) = pid {
                unsafe_kill_group(pid);
            }
            self.log(id, "✗ stopped before this agent started");
        }
        self.persist(id);
        let me = self.clone();
        let jid = id.to_string();
        tokio::spawn(async move {
            #[cfg(windows)]
            let _group = group;
            me.follow(jid, agent, Some(child)).await
        });
        Ok(())
    }

    fn handle_line(&self, id: &str, line: String, agent: bool) {
        if agent {
            let parsed = parse_agent_line(&line);
            if let Some((used, resets)) = parsed.week {
                record_usage(Usage { used, resets, at: now_secs() });
            }
            self.update(id, |j| {
                j.tokens += parsed.tokens_add;
                if let Some(sid) = parsed.session_id {
                    j.session_id = Some(sid);
                }
                if let Some(result) = parsed.result {
                    j.result = Some(result);
                }
                if let Some(cost) = parsed.cost {
                    j.cost_usd = Some(cost);
                }
                j.steps += parsed.lines.iter().filter(|l| l.starts_with("→ ")).count() as u32;
                if let Some(open) = parsed.tool_open {
                    j.in_tool = open;
                }
                j.lines.extend(parsed.lines);
                j.messages.extend(parsed.texts);
                if let Some(ok) = parsed.success {
                    j.result_ok = Some(ok);
                    j.result_at = Some(now_secs());
                }
                let keep = j.messages.len().saturating_sub(6);
                j.messages.drain(0..keep);
            });
        } else {
            self.log(id, line);
        }
    }

    /// Tail the job's log files until its process exits; works for a fresh child and, after a restart, for a process found by pid.
    async fn follow(self: Arc<Self>, id: String, agent: bool, mut child: Option<tokio::process::Child>) {
        let mut out = Tail::new(log_path(&id, "out"));
        let mut err = Tail::new(log_path(&id, "err"));
        let pid = self.job(&id).and_then(|j| j.pid);
        let mut oc = self.job(&id).is_some_and(|j| j.runtime == "opencode").then(crate::opencode::Stream::default);
        if oc.is_some() && child.is_none() {
            self.update(&id, |j| {
                j.session_id = None;
                j.in_tool = false;
                j.tokens = 0;
                j.cost_usd = None;
                j.steps = 0;
                j.messages.clear();
                j.result = None;
                j.result_ok = None;
            });
        }
        let consume = |line: String, stream: &mut Option<crate::opencode::Stream>| {
            if let Some(stream) = stream { self.update(&id, |j| stream.line(&line, j)); }
            else { self.handle_line(&id, line, agent); }
        };
        let mut exit_ok: Option<bool> = None;
        let mut last_progress = now_secs();
        loop {
            let mut progressed = false;
            for line in out.read() {
                progressed = true;
                consume(line, &mut oc);
            }
            for line in err.read() {
                progressed = true;
                self.log(&id, line);
            }
            if exit_ok.is_none() {
                exit_ok = match child.as_mut() {
                    Some(c) => c.try_wait().ok().flatten().map(|s| s.success()),
                    None => (!pid.is_some_and(pid_alive)).then_some(true),
                };
            }
            if progressed {
                last_progress = now_secs();
            }
            // The owner's login refresh reaches the agents within a tick (one way: nothing an agent writes reaches the owner).
            if agent && oc.is_none() && !crate::runtime::test_runtime() {
                crate::sandbox::sync_claude_login();
            }
            if exit_ok.is_none() && agent {
                let why = oc.as_ref().and_then(|stream| stream.failed()).map(String::from).or_else(|| self.job(&id).and_then(|j| watchdog(now_secs(), j.started, last_progress, j.in_tool, j.steps, &app_settings())));
                if let Some(why) = why {
                    self.log(&id, format!("[forge stopped the agent: {why} (App settings)]"));
                    self.update(&id, |j| j.stopped = Some(why));
                    if let Some(p) = pid {
                        unsafe_kill_group(p);
                    }
                    exit_ok = Some(false);
                }
            }
            if exit_ok.is_none() {
                if let Some((ok, at)) = self.job(&id).and_then(|j| Some((j.result_ok?, j.result_at?))) {
                    if now_secs() - at > LINGER_SECS {
                        self.log(&id, format!("[the agent reported its result {LINGER_SECS}s ago but its process is still running (a leftover background command); stopping it]"));
                        if let Some(p) = pid {
                            unsafe_kill_group(p);
                        }
                        exit_ok = Some(ok);
                    }
                }
            }
            if exit_ok.is_some() && !progressed {
                break;
            }
            if !progressed {
                tokio::time::sleep(std::time::Duration::from_millis(300)).await;
            }
        }
        for line in out.finish().into_iter() {
            consume(line, &mut oc);
        }
        for line in err.finish().into_iter() {
            self.log(&id, line);
        }
        self.pids.lock().unwrap().remove(&id);
        let reported = self.job(&id).and_then(|j| j.result_ok);
        let ok = match (agent, reported) {
            (true, Some(r)) => r,
            _ => exit_ok.unwrap_or(false) && (child.is_some() || !agent || self.job(&id).is_some_and(|j| j.result.is_some())),
        };
        if agent && !ok && !crate::runtime::test_runtime() && self.job(&id).is_some_and(|j| j.runtime == "claude" || j.runtime.is_empty()) {
            if let Some(why) = crate::sandbox::claude_login_expired() {
                self.log(&id, format!("✗ {why}"));
            }
        }
        self.update(&id, |j| {
            j.ended = Some(now_secs());
            let ok = oc.map_or(ok, |stream| stream.finish(j, child.is_some() && exit_ok == Some(true)));
            if j.status == Status::Running {
                j.status = if ok { Status::Ok } else { Status::Failed };
            }
            if j.lines.len() > 20_000 {
                let cut = j.lines.len() - 20_000;
                j.lines.drain(0..cut);
            }
        });
        self.persist(&id);
        if let Some(j) = self.job(&id).filter(|j| j.status == Status::Ok && !j.commit_after.is_empty()) {
            let me = self.clone();
            let _ = tokio::task::spawn_blocking(move || me.commit_job_files(&j)).await;
        }
        let _ = std::fs::remove_file(log_path(&id, "out"));
        let _ = std::fs::remove_file(log_path(&id, "err"));
        if agent {
            crate::sandbox::drop_agent_login(&id);
            // Its tool token is dead now (the job is no longer running); the file holding it goes too.
            clear_agent_files(&id);
        }
        if agent && !crate::runtime::test_runtime() && app_settings()["notify"] != false {
            if let Some(job) = self.job(&id) {
                let title = match job.status {
                    Status::Ok => "A Forge agent finished",
                    Status::Cancelled => "A Forge agent was stopped",
                    _ => "A Forge run failed",
                };
                let mut cmd = tokio::process::Command::new("notify-send");
                cmd.args(["--app-name=Forge", title]).kill_on_drop(true);
                let _ = tokio::time::timeout(std::time::Duration::from_secs(5), cmd.status()).await;
            }
        }
    }

    pub fn inbox_failures(&self) -> Vec<(String, String, bool)> {
        self.jobs.lock().unwrap().values()
            .filter(|j| j.status == Status::Failed && j.review.is_none() && !j.team && matches!(j.kind.as_str(), "agent" | "rule"))
            .map(|j| (j.repo.clone(), j.id.clone(), j.agent)).collect()
    }

    /// Merge a task into the branch the repository has checked out, then remove its checkout.
    /// 1. The task's commit is fetched from its clone into the main repository (fetch runs none of the clone's hooks).
    /// 2. A team task merges only the exact commit its verifier passed.
    /// 3. Unless the owner forces it, forge verifies the commit itself in a checkout it makes from its own repository,
    ///    records that run where only forge writes, and runs the gate there (D9). Agents' own runs never count.
    /// 4. That exact commit is merged with hooks off.
    pub fn merge(&self, id: &str, force: bool, owner: bool) -> Result<String> {
        self.merge_known_red(id, force, owner, &[])
    }

    /// `known_red`: units main already fails that this task (a fixer) owns; forge's own check ignores their failures.
    pub fn merge_known_red(&self, id: &str, force: bool, owner: bool, known_red: &[String]) -> Result<String> {
        let repo_lock = merge_lock(Path::new(&self.job(id).ok_or_else(|| anyhow!("unknown job {id}"))?.repo));
        // One merge at a time per repository: the team loop and the owner's buttons share the main checkout.
        let _held = repo_lock.lock().unwrap_or_else(|e| e.into_inner());
        let job = self.job(id).ok_or_else(|| anyhow!("unknown job {id}"))?;
        // A setup fix is never merged: its checks would run its own dev with the gate off (FORGE_TASK_KIND=plumbing).
        // Forge copies only its dev, after a review and a proof on main.
        if job.kind == "plumbing" {
            bail!("a setup-fix run is never merged: forge applies only its dev, after the review and its proof on main");
        }
        let (Some(worktree), Some(branch)) = (job.worktree.clone(), job.branch.clone()) else { bail!("this task ran in place: there is nothing to merge") };
        // Its HEAD would be half-done work, and the cleanup after the merge would kill that job.
        if let Some(busy) = self.busy_in(&job) {
            bail!("{MERGE_WAIT}: {busy} is still working in this task's checkout");
        }
        if job.review.as_deref().is_some_and(|r| r.starts_with("merged")) {
            // Forge may have died while cleaning up after it: finish that.
            remove_worktree(&job.repo, &worktree, &branch, false);
            drop_task_ref(Path::new(&job.repo), id);
            bail!("this task is already merged");
        }
        if job.review.as_deref().is_some_and(|r| r.starts_with("landed")) {
            bail!("this task is already on GitHub");
        }
        // A merge queued before Stop everything waits; the owner's own Approve or override still runs.
        if !owner && stopped() {
            bail!("{STOPPED}: this merge waits until the owner starts again");
        }
        let repo = Path::new(&job.repo);
        let wt = Path::new(&worktree);
        if git_task_text(wt, repo, &["status", "--porcelain"]).is_none_or(|s| !s.is_empty()) {
            bail!("the agent left uncommitted changes in its worktree (or its status could not be read); send it back and ask it to commit");
        }
        let sha = fetch_task(repo, wt, id)?;
        // Worktrees from before own clones never recorded the commit; forge still verifies them itself below.
        if job.team && !force && job.verified_sha.is_none() && !legacy_worktree(repo, wt) {
            bail!("forge has no record of which commit the verifier checked; send the task back to verify it again");
        }
        if let Some(verified) = job.verified_sha.as_deref().filter(|_| !force) {
            if verified != sha {
                bail!("the branch is not the commit the verifier passed ({} now, {} verified): the worker changed it after the verdict", &sha[..sha.len().min(10)], &verified[..verified.len().min(10)]);
            }
        }
        // Above local the merge point is GitHub: a push never touches the owner's checkout, and an unreadable ship
        // state never falls back to a local merge.
        match crate::release::shipping(&job.repo) {
            Err(e) => bail!("{MERGE_WAIT}: the ship state cannot be read: {e:#}"),
            Ok(Some(_)) => return crate::release::ship(self, &job, &sha, owner, force, known_red),
            Ok(None) => {}
        }
        if let Some(why) = checkout_busy(repo) {
            bail!("{MERGE_WAIT}: {why}");
        }
        let target = crate::store::git(repo, &["rev-parse", "--abbrev-ref", "HEAD"]).unwrap_or_default();
        // Forge died between `git merge` and recording it: record it now instead of judging (and rejecting) it again.
        if merged_into_head(repo, &sha) {
            self.update(id, |j| j.review = Some("merged".into()));
            self.persist(id);
            remove_worktree(&job.repo, &worktree, &branch, false);
            drop_task_ref(repo, id);
            return Ok(format!("{branch} was already merged into {target}"));
        }
        if crate::store::git(repo, &["rev-list", "--count", &format!("HEAD..{sha}")]).unwrap_or_default() == "0" {
            bail!("{branch} has no commits that {target} does not already have");
        }
        if !force {
            verify_and_gate(&job, &sha, known_red, "HEAD")?;
        }
        // Held for seconds, through `git merge`: forge's own writes into the checkout never land in the middle of it.
        let checkout = checkout_lock(repo);
        let _checkout = checkout.lock().unwrap_or_else(|e| e.into_inner());
        // Again: forge's own verification takes minutes, and the owner may have started something meanwhile.
        if let Some(why) = checkout_busy(repo) {
            bail!("{MERGE_WAIT}: {why}");
        }
        let subject = crate::store::git(repo, &["log", "-1", "--format=%s", &sha]).filter(|s| !s.is_empty()).unwrap_or_else(|| job.title.clone());
        // A file the task adds must never replace the owner's git-ignored file at that path.
        let clash = ignored_clashes(repo, "HEAD", &sha).map_err(|e| anyhow!("could not list the files {branch} adds: {e:#}"))?;
        if !clash.is_empty() {
            bail!("merging {branch} into {target} failed, nothing changed: the task commits {}, where the owner's checkout already has a file git ignores (kept as it is); the task must not commit it", clash.join(", "));
        }
        let out = std::process::Command::new("git").args(["-c", "core.hooksPath=/dev/null", "merge", "--no-ff", "-m", &format!("Merge {branch}: {subject}"), &sha]).current_dir(repo).output()?;
        if !out.status.success() {
            // Only forge's own merge: there was no merge in progress before it (checkout_busy).
            if crate::store::git(repo, &["rev-parse", "-q", "--verify", "MERGE_HEAD"]).is_some() {
                let _ = std::process::Command::new("git").args(["merge", "--abort"]).current_dir(repo).status();
            }
            bail!("merging {branch} into {target} failed, nothing changed:\n{}{}", String::from_utf8_lossy(&out.stdout), String::from_utf8_lossy(&out.stderr));
        }
        drop(_checkout);
        // Recorded before the cleanup (seconds: teardown hook), so a crash in between cannot make it look unmerged.
        self.update(id, |j| j.review = Some(if force { "merged by owner override".into() } else { "merged".into() }));
        self.persist(id);
        remove_worktree(&job.repo, &worktree, &branch, false);
        drop_task_ref(repo, id);
        Ok(format!("merged {branch} into {target}"))
    }

    pub fn discard(&self, id: &str) -> Result<()> {
        let job = self.job(id).ok_or_else(|| anyhow!("unknown job {id}"))?;
        if let (Some(worktree), Some(branch)) = (&job.worktree, &job.branch) {
            if let Some(busy) = self.busy_in(&job) {
                bail!("{busy} is still working in this task's checkout: stop it or wait for it first");
            }
            // The clone holds the only copy of the worker's commits: keep its HEAD (`git log refs/forge/kept/<job>`)
            // and its branches (`refs/forge/kept/<job>-heads/*`; not its stashes), unless a branch other than the task's
            // own (a legacy worktree's, deleted below) already has them. Never deleted automatically; if they cannot be
            // kept, the checkout is not removed either.
            let (repo, kept) = (Path::new(&job.repo), format!("refs/forge/kept/{id}"));
            if Path::new(worktree).is_dir() {
                fetch_refs(repo, Path::new(worktree), &[format!("+HEAD:{kept}"), format!("+refs/heads/*:{kept}-heads/*")]).map_err(|e| anyhow!("could not keep this task's commits, so its checkout {worktree} was left in place: {e:#}"))?;
                let refs = crate::store::git(repo, &["for-each-ref", "--format=%(refname)", &kept, &format!("{kept}-heads/")]).unwrap_or_default();
                for r in refs.lines() {
                    if crate::store::git(repo, &["rev-list", "-n1", r, "--not", &format!("--exclude={branch}"), "--branches"]).is_some_and(|s| s.is_empty()) {
                        let _ = std::process::Command::new("git").args(["update-ref", "-d", r]).current_dir(repo).output();
                    }
                }
            }
            remove_worktree(&job.repo, worktree, branch, true);
        }
        self.update(id, |j| j.review = Some("discarded".into()));
        self.persist(id);
        Ok(())
    }
}

/// Forge's own pre-merge check refused a task: the units that failed (`<id>--<viewport>` from its verify step,
/// `check:<name>` for the gate's failed checks) and how many other problems the gate found. Team code holds a task
/// whose units all fail on main too (plumbing::decide).
#[derive(Debug)]
pub struct Refused {
    pub text: String,
    pub units: Vec<String>,
    pub other_problems: usize,
}

impl std::fmt::Display for Refused {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.write_str(&self.text)
    }
}

impl std::error::Error for Refused {}

/// Runs one forge CLI command in forge's checkout (fenced through FORGE_WRAP).
pub type Cli<'a> = &'a dyn Fn(&[&str], &[(&str, &str)]) -> std::io::Result<std::process::Output>;

/// Forge's own checkout of `sha` (D9, and the main checks and proofs of plumbing.rs): memory admission and the
/// browser-check lock test (busy is a MERGE_WAIT error, never a wait), a detached worktree under `~/.forge/merge/`
/// filled from the owner's checkout, `prepare`, then `run` with a fenced forge CLI. The bool: forge's cgroup counted an
/// OOM kill meanwhile (reported whether `run` succeeded or not). `base`: the ref the change is compared with
/// (FORGE_BASE is its merge base with `sha`): HEAD at level local, GitHub's accepted base above it.
#[allow(clippy::too_many_arguments)]
pub fn forge_checkout<T>(repo: &Path, label: &str, sha: &str, base: &str, kind: &str, heavy: bool, known_red: &[String], prepare: impl FnOnce(&Path) -> Result<()>, run: impl FnOnce(Cli) -> Result<T>) -> (Result<T>, bool) {
    if let Some(why) = memory_wait(&meminfo(), &app_settings(), heavy, cgroup_memory()) {
        return (Err(anyhow!("{MERGE_WAIT}: {why}")), false);
    }
    match init_locks().and_then(|f| Ok(std::fs::File::open(f)?)) {
        Ok(lock) => {
            if let Err(std::fs::TryLockError::WouldBlock) = lock.try_lock() {
                return (Err(anyhow!("{MERGE_WAIT}: the browser-check lock is busy")), false);
            }
        }
        Err(e) => return (Err(e), false),
    }
    let before = forge_oom_count();
    let result = in_checkout(repo, &merge_dir(repo, label), sha, base, kind, known_red, prepare, run);
    (result, forge_oom_count().zip(before).is_some_and(|(after, before)| after > before))
}

#[allow(clippy::too_many_arguments)]
fn in_checkout<T>(repo: &Path, dir: &Path, sha: &str, base: &str, kind: &str, known_red: &[String], prepare: impl FnOnce(&Path) -> Result<()>, run: impl FnOnce(Cli) -> Result<T>) -> Result<T> {
    // A verify from before a forge restart (its CLI outlives forge) must not keep running beside this one.
    stop_processes_in(dir);
    let _ = std::process::Command::new("git").args(["worktree", "remove", "--force"]).arg(dir).current_dir(repo).output();
    let _ = std::fs::remove_dir_all(dir);
    std::fs::create_dir_all(dir.parent().unwrap())?;
    let out = std::process::Command::new("git").args(["-c", "core.hooksPath=/dev/null", "worktree", "add", "--detach"]).arg(dir).arg(sha).current_dir(repo).output()?;
    if !out.status.success() {
        bail!("could not make forge's verification checkout: {}", String::from_utf8_lossy(&out.stderr).trim());
    }
    let ws = Workspace { cwd: dir.to_string_lossy().into_owned(), worktree: Some(dir.to_string_lossy().into_owned()), port: Some(free_port()?), ..Default::default() };
    let repo_s = repo.to_string_lossy().into_owned();
    let result = (|| -> Result<T> {
        fill_checkout(repo, dir, &ws, &|_| {})?;
        prepare(dir)?;
        let merge_base = crate::store::git(repo, &["merge-base", base, sha]).unwrap_or_else(|| sha.to_string());
        let mut env = agent_env_for(&repo_s, &ws, kind);
        env.retain(|(k, _)| k != "FORGE_RUNS_ROOT" && k != "FORGE_BASE");
        env.extend([("FORGE_RUNS_ROOT".to_string(), repo_s.clone()), ("FORGE_BASE".into(), merge_base), ("FORGE_TASK_CHECKOUT".into(), "1".into())]);
        if !known_red.is_empty() {
            env.push(("FORGE_KNOWN_RED".into(), known_red.join(",")));
        }
        env.retain(|(k, _)| !k.starts_with("FORGE_CHECK_") && k != "FORGE_MEMORY_FREE_GB");
        env.extend(wrap_env()?);
        env.extend(lock_env(0.0));
        let (prog, cli) = forge_cli();
        run(&|args: &[&str], extra: &[(&str, &str)]| std::process::Command::new(&prog).args(&cli).args(args).current_dir(dir).env_clear().envs(merge_cli_env(std::env::vars())).envs(env.clone()).envs(extra.iter().copied()).output())
    })();
    // Nothing of the check (a service, a dev server a killed CLI left) outlives it.
    stop_processes_in(dir);
    if let Some(cmd) = worktree_hook(repo, "teardown") {
        let _ = run_hook(&cmd, dir, &ws, repo);
    }
    let _ = std::process::Command::new("git").args(["worktree", "remove", "--force"]).arg(dir).current_dir(repo).output();
    let _ = std::fs::remove_dir_all(dir);
    result
}

/// The last non-empty line of stderr (where `forge verify --json` writes), else of stdout.
pub fn last_line(out: &std::process::Output) -> Option<String> {
    [&out.stderr, &out.stdout].iter().find_map(|b| String::from_utf8_lossy(b).lines().rev().find(|l| !l.trim().is_empty()).map(String::from))
}

/// Forge's own verification of `sha` (D9): `forge verify --changed --json` recorded in the repository's runs, then
/// `forge gate --merge`, in forge's checkout. Failures on `known_red` units (a fixer's own) are ignored.
pub(crate) fn verify_and_gate(job: &Job, sha: &str, known_red: &[String], base: &str) -> Result<()> {
    let (result, grew) = forge_checkout(Path::new(&job.repo), &job.id, sha, base, &job.kind, false, known_red, |_| Ok(()), |cli| {
        let verify = cli(&["verify", "--changed", "--json"], &[])?;
        // 75: no room for the browser part after all (an agent took the lock meanwhile, or memory ran short).
        if verify.status.code() == Some(75) {
            bail!("{MERGE_WAIT}: {}", last_line(&verify).unwrap_or_else(|| "no room for the browser part".into()));
        }
        let mut units: Vec<String> = vec![];
        let mut lines: Vec<String> = vec![];
        if !verify.status.success() {
            let tail = |b: &[u8]| String::from_utf8_lossy(b).lines().rev().take(15).collect::<Vec<_>>().into_iter().rev().collect::<Vec<_>>().join("\n");
            // No JSON (a crashed CLI): the reason is in its output.
            let Ok(run) = serde_json::from_slice::<Value>(&verify.stdout) else { bail!("forge verified the work itself and it failed:\n{}\n{}", tail(&verify.stdout), tail(&verify.stderr)) };
            let strs = |v: &Value| v.as_array().map(|a| a.iter().filter_map(|x| x.as_str().map(String::from)).collect::<Vec<_>>()).unwrap_or_default();
            for r in run["results"].as_array().into_iter().flatten().filter(|r| r["ok"] != true) {
                let (id, viewport) = (r["id"].as_str().unwrap_or("?"), r["viewport"].as_str().unwrap_or(""));
                let unit = format!("{id}--{viewport}");
                if known_red.iter().any(|k| *k == unit || k == id) {
                    continue;
                }
                lines.push(format!("FAIL {id} ({viewport}) {}", strs(&r["problems"]).join("; ")));
                units.push(unit);
            }
            let problems = strs(&run["problems"]);
            if units.is_empty() && !problems.is_empty() {
                bail!("forge verified the work itself and it failed:\n{}", problems.join("\n"));
            }
        }
        // The gate runs whatever verify found, so another problem (a weakened feature, more debt, an inline disable)
        // is never hidden behind a unit main fails too. The failed features are counted as units already, not again
        // as "not verified".
        let red: Vec<String> = known_red.iter().chain(&units).cloned().collect();
        let red = red.join(",");
        let env = [("FORGE_KNOWN_RED", red.as_str())];
        let out = cli(&["gate", "--merge"], if red.is_empty() { &[] } else { &env })?;
        let mut text = if units.is_empty() { vec![] } else { vec![format!("forge verified the work itself and it failed:\n{}", lines.join("\n"))] };
        let mut other_problems = 0;
        if !out.status.success() {
            let v: Value = serde_json::from_slice(&out.stdout).unwrap_or_else(|_| json!({ "reason": String::from_utf8_lossy(&out.stderr) }));
            let problems: Vec<String> = v["problems"].as_array().map(|a| a.iter().filter_map(|p| p.as_str().map(String::from)).collect()).unwrap_or_else(|| vec![v["reason"].as_str().unwrap_or("the gate failed").to_string()]);
            units.extend(v["failedChecks"].as_array().into_iter().flatten().filter_map(|c| c.as_str().map(|c| format!("check:{c}"))));
            other_problems = v["otherProblems"].as_u64().map(|n| n as usize).unwrap_or(1);
            text.push(format!("forge checked the work independently and will not merge it:\n\n{}\n\nSend it back, or merge anyway as the owner.", problems.join("\n\n")));
        }
        if text.is_empty() {
            return Ok(());
        }
        Err(anyhow::Error::new(Refused { text: text.join("\n\n"), units, other_problems }))
    });
    result.map_err(|e| if grew && !e.to_string().starts_with(MERGE_WAIT) { with_oom(e) } else { e })
}

fn with_oom(e: anyhow::Error) -> anyhow::Error {
    match e.downcast::<Refused>() {
        Ok(mut r) => {
            r.text.push_str(&format!("\n\n{OOM_SENTENCE}"));
            anyhow::Error::new(r)
        }
        Err(e) => anyhow!("{e:#}\n\n{OOM_SENTENCE}"),
    }
}

const LINGER_SECS: i64 = 60;
pub const AGENT_KINDS: &[&str] = &["agent", "rule", "setup", "plumbing", "lead", "lead-reply", "verify-agent", "review-agent", "mine"];

fn logs_dir() -> PathBuf {
    forge_home().join("app").join("logs")
}

fn log_path(id: &str, stream: &str) -> PathBuf {
    logs_dir().join(format!("{id}.{stream}"))
}

/// The tool server token config a job's runtime reads (see start_agent).
fn token_file(id: &str) -> PathBuf {
    forge_home().join("app").join("agent-mcp").join(format!("{id}.json"))
}

fn clear_agent_files(id: &str) {
    let _ = std::fs::remove_file(token_file(id));
    let _ = std::fs::remove_file(token_file(id).with_extension("key"));
}

/// The process forge started with its stdout on `log`: the topmost of those writing to it (its children inherit it).
fn pid_writing_to(log: &Path) -> Option<u32> {
    let writers: Vec<(u32, u32)> = std::fs::read_dir("/proc").ok()?.flatten().filter_map(|e| {
        let pid: u32 = e.file_name().to_str()?.parse().ok()?;
        (std::fs::read_link(e.path().join("fd/1")).ok()? == log).then_some(())?;
        // ppid is the 2nd field after the parenthesised command name.
        let stat = std::fs::read_to_string(e.path().join("stat")).ok()?;
        let ppid = stat.rsplit_once(')')?.1.split_whitespace().nth(1)?.parse().ok()?;
        Some((pid, ppid))
    }).collect();
    writers.iter().find(|(_, ppid)| !writers.iter().any(|(p, _)| p == ppid)).map(|(pid, _)| *pid)
}

fn pid_alive(pid: u32) -> bool {
    Path::new(&format!("/proc/{pid}")).exists()
}

/// Reads whole lines appended to a file since the last read.
struct Tail {
    path: PathBuf,
    offset: u64,
    partial: String,
}

impl Tail {
    fn new(path: PathBuf) -> Self {
        Tail { path, offset: 0, partial: String::new() }
    }

    fn read(&mut self) -> Vec<String> {
        use std::io::{Read, Seek, SeekFrom};
        let Ok(mut f) = std::fs::File::open(&self.path) else { return vec![] };
        if f.seek(SeekFrom::Start(self.offset)).is_err() {
            return vec![];
        }
        let mut buf = Vec::new();
        if f.read_to_end(&mut buf).is_err() || buf.is_empty() {
            return vec![];
        }
        self.offset += buf.len() as u64;
        self.partial.push_str(&String::from_utf8_lossy(&buf));
        let mut lines: Vec<String> = self.partial.split('\n').map(String::from).collect();
        self.partial = lines.pop().unwrap_or_default();
        lines
    }

    fn finish(&mut self) -> Vec<String> {
        let mut lines = self.read();
        if !self.partial.is_empty() {
            lines.push(std::mem::take(&mut self.partial));
        }
        lines
    }
}

/// Git inside a task's checkout, which a worker controls (its .git/config can name programs git runs: fsmonitor,
/// filters, hooks). Runs inside the fence: writes only the checkout, reads the main repository's objects.
pub fn git_task(dir: &Path, repo: &Path, args: &[&str]) -> Option<std::process::Output> {
    let mut f = crate::sandbox::Fence { write: vec![dir.to_path_buf()], read: vec![repo.join(".git")], ..Default::default() };
    if legacy_worktree(repo, dir) {
        // A worktree from before own clones: its index lives in the main repository's .git (config, hooks, refs locked).
        f.write.push(repo.join(".git"));
        f.lock = legacy_locks(repo);
        f.unlock = vec![repo.join(".git/refs/heads/forge")];
    }
    let mut full = vec!["-c".to_string(), "core.hooksPath=/dev/null".into(), "-c".into(), "user.name=forge".into(), "-c".into(), "user.email=forge@localhost".into()];
    full.extend(args.iter().map(|a| a.to_string()));
    let (prog, wrapped, _, _) = fenced_launch("git".into(), full, vec![], &dir.to_string_lossy(), &f, false).ok()?;
    std::process::Command::new(prog).args(wrapped).current_dir(dir).output().ok()
}

pub fn git_task_text(dir: &Path, repo: &Path, args: &[&str]) -> Option<String> {
    git_task(dir, repo, args).filter(|o| o.status.success()).map(|o| String::from_utf8_lossy(&o.stdout).trim().to_string())
}

/// Whether a task checkout is a git worktree from before own clones. Decided only from the main repository's own
/// worktree registry (`.git/worktrees/*/gitdir`), never from the checkout: a worker can replace its clone's .git
/// directory with a gitfile, and a "legacy" checkout gets the main .git writable.
pub fn legacy_worktree(repo: &Path, wt: &Path) -> bool {
    let Ok(wt) = wt.canonicalize() else { return false };
    let Ok(entries) = std::fs::read_dir(repo.join(".git/worktrees")) else { return false };
    entries.flatten().any(|e| {
        std::fs::read_to_string(e.path().join("gitdir")).is_ok_and(|g| Path::new(g.trim()).parent().and_then(|p| p.canonicalize().ok()).is_some_and(|p| p == wt))
    })
}

/// What stays read-only in the main .git for a legacy worktree's git: what runs code (config, hooks, info) or moves
/// another branch than forge's (refs, HEAD, packed-refs).
fn legacy_locks(repo: &Path) -> Vec<PathBuf> {
    let git = repo.join(".git");
    let _ = std::fs::create_dir_all(git.join("refs/heads/forge"));
    ["config", "hooks", "HEAD", "packed-refs", "refs/heads", "refs/tags", "info"].iter().map(|p| git.join(p)).collect()
}

/// The fence an agent of this kind gets (see `sandbox`).
/// - orchestrator: reads every registered repository (env files masked), writes only its own work folder;
/// - read-only roles (lead, verifier, reviewers, research): their checkout through a throwaway overlay, env files masked
///   except for the verifier;
/// - workers: their own clone (reading the main repository's objects), a pre-clone git worktree with the main .git's
///   config, hooks and refs locked, or the repository in place.
pub fn fence_for(kind: &str, read_only: bool, repo: &str, ws: &Workspace) -> crate::sandbox::Fence {
    let root = Path::new(repo);
    // Agents keep their own run records in their checkout (FORGE_RUNS_ROOT). Forge's merge trusts only the runs it
    // makes itself in its merge checkout, right before the gate (Jobs::verify_and_gate).
    let mut f = crate::sandbox::Fence { agent: true, host_ports: crate::sandbox::allowed_ports(&app_settings()), ..Default::default() };
    #[cfg(target_os = "macos")]
    if let Some(port) = ws.port {
        f.inbound_port = Some(port);
        f.host_ports.push(port);
    }
    if kind == "orchestrator" {
        let repos: Vec<PathBuf> = crate::store::list_repos().into_iter().map(PathBuf::from).collect();
        f.mask = repos.iter().flat_map(|r| crate::sandbox::env_files(r)).collect();
        f.read = repos;
        f.write = vec![PathBuf::from(&ws.cwd)];
    } else if read_only {
        f.overlay = vec![PathBuf::from(&ws.cwd)];
        // A verifier keeps them: its `forge verify` and tests run inside this fence and start dev servers that need them.
        if kind != "verify-agent" {
            let cwd = Path::new(&ws.cwd);
            // A task checkout's git config is the worker's (fsmonitor, filters): git there runs fenced.
            f.mask = match ws.worktree {
                Some(_) => crate::sandbox::env_paths(cwd, &git_task_text(cwd, root, &crate::sandbox::ENV_FILES_GIT).unwrap_or_default()),
                None => crate::sandbox::env_files(cwd),
            };
        }
        if ws.worktree.is_some() {
            f.read.push(root.join(".git"));
        }
    } else if let Some(wt) = ws.worktree.as_ref().filter(|w| legacy_worktree(root, Path::new(w))) {
        // A git worktree commits into the main repository's .git, so it stays writable, except what would let a worker
        // run code outside the fence (config, hooks) or move another branch than its own (refs, HEAD, packed-refs).
        let git = root.join(".git");
        f.write = vec![PathBuf::from(wt), git.clone()];
        f.lock = legacy_locks(root);
        f.unlock = vec![git.join("refs/heads/forge")];
    } else if let Some(wt) = &ws.worktree {
        // An own clone: it writes only itself and reads the main repository's objects through git's alternates.
        f.write = vec![PathBuf::from(wt)];
        f.read = vec![root.join(".git")];
    } else {
        // In place (the owner's isolation setting): the repository is the agent's, but not what makes the owner's own
        // git run programs.
        f.write = vec![root.to_path_buf()];
        f.lock = vec![root.join(".git/config"), root.join(".git/hooks")];
    }
    // Every agent may take the browser-check lock through a read-only descriptor; none can replace the file.
    f.read.push(lock_dir());
    f
}

/// Ok(true) when the fence is available, Ok(false) when it is missing and the owner allowed unfenced agents, else why not.
fn use_fence() -> std::result::Result<bool, String> {
    match crate::sandbox::available() {
        Ok(()) => Ok(true),
        Err(_) if cfg!(target_os = "linux") && app_settings()["allowUnfenced"] == true => Ok(false),
        Err(why) if !cfg!(target_os = "linux") => Err(why),
        Err(why) => Err(format!("the fence is not available ({why}): install bubblewrap and passt, or allow unfenced agents in App settings (agents can then read your keys and reach the app's API)")),
    }
}

/// The command to run as (program, args, env, fenced): fenced, or as given when the fence is missing and the owner
/// allowed unfenced agents; otherwise why not. `relay`: an agent writing to a log file runs behind `forge-app relay`
/// (pasta loses output when a socket is in its stdio chain); a caller that reads through its own pipes does not need it.
fn fenced_launch(program: String, args: Vec<String>, env: Vec<(String, String)>, cwd: &str, f: &crate::sandbox::Fence, relay: bool) -> std::result::Result<(String, Vec<String>, Vec<(String, String)>, bool), String> {
    if f.opencode.is_some() {
        crate::sandbox::oc_isolated(f)?;
        crate::sandbox::available().map_err(|why| format!("OpenCode requires the agent fence: {why}"))?;
    } else if !use_fence()? {
        return Ok((program, args, env, false));
    }
    // The test forge's scripted agents need no login, and its throwaway FORGE_HOME gets no copy of the owner's.
    if f.agent && f.opencode.is_none() && !crate::runtime::test_runtime() {
        crate::sandbox::agent_login_dir(&f.job);
        crate::sandbox::sync_claude_login();
    }
    let (prog, wrapped) = crate::sandbox::wrap(&program, &args, &env, Path::new(cwd), f);
    // Tests have no forge-app binary to relay through (see self_exe); the fence itself still applies.
    if !relay || cfg!(test) || !cfg!(target_os = "linux") {
        return Ok((prog, wrapped, vec![], true));
    }
    let me = self_exe().map_err(|e| format!("cannot find forge-app itself: {e}"))?;
    Ok((me.to_string_lossy().into_owned(), [vec!["relay".to_string(), "--".into(), prog], wrapped].concat(), vec![], true))
}

/// Tells a forge CLI run where `forge-app wrap` is, so it fences every command the repository defines. Without the
/// fence the run is refused, unless the owner allowed unfenced agents.
pub fn wrap_env() -> Result<Vec<(String, String)>> {
    if !use_fence().map_err(|why| anyhow!(why))? {
        return Ok(vec![]);
    }
    let exe = self_exe()?;
    Ok(vec![("FORGE_WRAP".to_string(), exe.to_string_lossy().into_owned())])
}

/// forge-app's own path. A rebuild while the app runs makes current_exe() "<path> (deleted)"; the rebuilt binary at
/// <path> has the same `relay` and `wrap` subcommands, so launch that.
fn self_exe() -> std::io::Result<PathBuf> {
    // Under `cargo test` current_exe() is the test binary, which reads `relay`/`wrap` as test filters and runs the
    // suite again, recursively (hundreds of fences, OOM). Tests get a stand-in path that never runs.
    if cfg!(test) {
        return Ok(PathBuf::from("/nonexistent/forge-app-under-test"));
    }
    std::env::current_exe().map(live_exe)
}

fn live_exe(exe: PathBuf) -> PathBuf {
    match exe.to_str().and_then(|s| s.strip_suffix(" (deleted)")).map(PathBuf::from) {
        Some(rebuilt) if rebuilt.exists() => rebuilt,
        _ => exe,
    }
}

/// The part of forge-app's own environment its merge verification CLI gets. That CLI runs in a checkout of a worker's
/// commit and serves, signs in to and runs what the commit says, so forge's secrets (tokens, keys, anything else in
/// this process's environment) stay out; test logins come from the owner's env files.
fn merge_cli_env(own: impl Iterator<Item = (String, String)>) -> Vec<(String, String)> {
    const KEEP: &[&str] = &["PATH", "Path", "SystemRoot", "USERPROFILE", "TEMP", "TMP", "PATHEXT", "HOME", "USER", "LANG", "TMPDIR", "PLAYWRIGHT_BROWSERS_PATH"];
    own.filter(|(k, _)| KEEP.contains(&k.as_str()) || k.starts_with("FORGE_")).collect()
}

/// Environment for every agent process: runs land in the repo, the task's port and base, and git that cannot push anywhere.
pub fn agent_env_for(repo: &str, ws: &Workspace, kind: &str) -> Vec<(String, String)> {
    let mut env = vec![
        // An agent's own runs stay in its checkout; the gate trusts only the runs forge makes itself (Jobs::merge).
        ("FORGE_RUNS_ROOT".to_string(), ws.cwd.clone()),
        // The gate and verify read the owner's live forge.json (checks, verifiers, method) from the main checkout.
        ("FORGE_OWNER_ROOT".into(), repo.to_string()),
        ("FORGE_GATE_INJECTED".into(), "1".into()),
        ("FORGE_TASK_KIND".into(), if ["rule", "setup", "plumbing"].contains(&kind) { kind.into() } else { "agent".into() }),
        ("GIT_CONFIG_COUNT".into(), "2".into()),
        ("GIT_CONFIG_KEY_0".into(), "remote.pushDefault".into()),
        ("GIT_CONFIG_VALUE_0".into(), "forge-push-blocked".into()),
        ("GIT_CONFIG_KEY_1".into(), "url.forge-push-blocked:.pushInsteadOf".into()),
        ("GIT_CONFIG_VALUE_1".into(), "".into()),
        // Agents' commits are forge's, never the owner's (~/.gitconfig stays readable; these win over any config).
        ("GIT_AUTHOR_NAME".into(), "forge agent".into()),
        ("GIT_AUTHOR_EMAIL".into(), "forge-agent@localhost".into()),
        ("GIT_COMMITTER_NAME".into(), "forge agent".into()),
        ("GIT_COMMITTER_EMAIL".into(), "forge-agent@localhost".into()),
    ];
    if let Some(port) = ws.port {
        env.push(("FORGE_DEV_PORT".into(), port.to_string()));
    }
    env.extend(lock_env(check_wait_minutes()));
    if let Some(base) = &ws.base {
        env.push(("FORGE_BASE".into(), base.clone()));
    }
    let task = ws.worktree.as_deref().map(|w| task_name(Path::new(w))).unwrap_or_default();
    let extra = read_json(&Path::new(repo).join("forge.json")).ok().and_then(|c| c["worktree"]["env"].as_object().cloned()).unwrap_or_default();
    for (key, value) in extra {
        let safe = !key.is_empty() && key.chars().all(|c| c.is_ascii_alphanumeric() || c == '_') && !key.starts_with("GIT_") && !key.starts_with("FORGE_");
        if let (true, Some(v)) = (safe, value.as_str()) {
            env.push((key, v.replace("{port}", &ws.port.map(|p| p.to_string()).unwrap_or_default()).replace("{task}", &task)));
        }
    }
    env
}

pub fn day_start() -> i64 {
    let now = now_secs();
    now - now.rem_euclid(86_400)
}

pub fn free_port() -> Result<u16> {
    Ok(std::net::TcpListener::bind("127.0.0.1:0")?.local_addr()?.port())
}

fn slug(title: &str) -> String {
    const FILLER: &[&str] = &["a", "an", "the", "build", "add", "make", "please", "roadmap", "item", "items", "for", "of", "to", "in", "on", "and", "with", "this", "that", "docs", "md", "section", "rule", "fix", "implement", "create", "update"];
    let s: String = title.to_lowercase().chars().map(|c| if c.is_ascii_alphanumeric() { c } else { '-' }).collect();
    let words: Vec<&str> = s.split('-').filter(|p| !p.is_empty()).collect();
    let meaningful: Vec<&str> = words.iter().copied().filter(|w| !FILLER.contains(w) && !w.chars().all(|c| c.is_ascii_digit())).collect();
    let picked = if meaningful.is_empty() { words } else { meaningful };
    picked.join("-").chars().take(32).collect::<String>().trim_end_matches('-').to_string()
}

pub fn plan_worktree(repo: &str, id: &str, title: &str) -> Result<Workspace> {
    let root = Path::new(repo);
    let name = root.file_name().map(|n| n.to_string_lossy().into_owned()).unwrap_or_else(|| "repo".into());
    let digits = id.split('-').next().unwrap_or(id);
    let short = &digits[digits.len().saturating_sub(6)..];
    let path = forge_home().join("worktrees").join(&name).join(id);
    let mut base_branch = crate::store::git(root, &["rev-parse", "--abbrev-ref", "HEAD"]).ok_or_else(|| anyhow!("{repo} is not a git repository"))?;
    let mut base = crate::store::git(root, &["rev-parse", "HEAD"]);
    // Above local, work starts from the GitHub version forge accepted, never from the owner's main.
    if let Some(f) = crate::release::shipping(repo)? {
        base = Some(crate::release::followed(repo)?.ok_or_else(|| anyhow!("{}", crate::release::NO_FOLLOWED))?);
        base_branch = f.policy.base;
    }
    Ok(Workspace {
        cwd: path.to_string_lossy().into_owned(),
        worktree: Some(path.to_string_lossy().into_owned()),
        branch: Some(format!("forge/{short}-{}", slug(title))),
        base,
        base_branch: Some(base_branch),
        port: Some(free_port()?),
    })
}

/// `git worktree add` on a new branch from HEAD, then copy what git does not track but the app needs: env files, the saved test login, and node_modules as hard links.
/// A task's own checkout: a `git clone --shared` of the repository (its own .git, so a fenced worker can commit without
/// being able to move the main branch or plant hooks forge would run), on the task's branch.
pub fn create_worktree(repo: &str, ws: &Workspace, log: impl Fn(String)) -> Result<()> {
    let root = Path::new(repo);
    let wt = PathBuf::from(ws.worktree.as_deref().ok_or_else(|| anyhow!("no worktree path"))?);
    let branch = ws.branch.as_deref().ok_or_else(|| anyhow!("no branch"))?;
    std::fs::create_dir_all(wt.parent().unwrap())?;
    log(format!("● own clone {} on branch {branch} (from {})", wt.display(), ws.base_branch.as_deref().unwrap_or("HEAD")));
    let start = ws.base.clone().unwrap_or_else(|| "HEAD".into());
    let cloned = std::process::Command::new("git").args(["-c", "core.hooksPath=/dev/null", "clone", "--shared", "--no-checkout", "--quiet"]).arg(root).arg(&wt).output()?;
    if !cloned.status.success() {
        bail!("{}", String::from_utf8_lossy(&cloned.stderr).trim());
    }
    let out = std::process::Command::new("git").args(["-c", "core.hooksPath=/dev/null", "checkout", "-q", "-b", branch, &start]).current_dir(&wt).output()?;
    if !out.status.success() {
        bail!("{}", String::from_utf8_lossy(&out.stderr).trim());
    }
    // The clone borrows the main repository's objects: pin its base there, so an amend or rebase plus gc cannot take them.
    let job = wt.file_name().map(|n| n.to_string_lossy().into_owned()).unwrap_or_default();
    let pinned = std::process::Command::new("git").args(["update-ref", &format!("refs/forge/bases/{job}"), &start]).current_dir(root).output()?;
    if !pinned.status.success() {
        bail!("could not pin the task's base: {}", String::from_utf8_lossy(&pinned.stderr).trim());
    }
    // Above local the clone's origin/<base> is GitHub's accepted version from the start, not the owner's main.
    if let (Some(_), Some(base)) = (crate::release::shipping(repo)?, ws.base_branch.as_deref()) {
        let out = std::process::Command::new("git").args(["-c", "core.hooksPath=/dev/null", "update-ref", &format!("refs/remotes/origin/{base}"), &start]).current_dir(&wt).output()?;
        if !out.status.success() {
            bail!("could not point the clone's origin/{base} at GitHub's version: {}", String::from_utf8_lossy(&out.stderr).trim());
        }
    }
    fill_checkout(root, &wt, ws, &log)
}

/// Env files, the saved login, dependencies and build caches from the main checkout, then the setup hook. Never
/// from an agent's checkout: forge's own verification must not run tools an agent could have swapped. Task checkouts
/// never get hard links (the files would be the main checkout's).
fn fill_checkout(root: &Path, wt: &Path, ws: &Workspace, log: &impl Fn(String)) -> Result<()> {
    let wt = wt.to_path_buf();
    // The owner's main checkout, so its git runs unfenced.
    for file in crate::sandbox::env_files(root) {
        let Ok(rel) = file.strip_prefix(root).map(|r| r.to_string_lossy().into_owned()) else { continue };
        if file.is_file() && no_links(&wt, &rel) && wt.join(&rel).parent().is_some_and(|p| p.is_dir()) {
            std::fs::copy(&file, wt.join(&rel))?;
            log(format!("  copied {rel}"));
        }
    }
    let auth = root.join(".forge/auth");
    if auth.is_dir() && no_links(&wt, ".forge/auth") {
        std::fs::create_dir_all(wt.join(".forge/auth"))?;
        for f in std::fs::read_dir(&auth)?.flatten().filter(|f| !wt.join(".forge/auth").join(f.file_name()).is_symlink()) {
            std::fs::copy(f.path(), wt.join(".forge/auth").join(f.file_name()))?;
        }
    }
    let mut modules = vec!["node_modules".to_string()];
    for entry in std::fs::read_dir(root)?.flatten() {
        let name = entry.file_name().to_string_lossy().into_owned();
        if entry.path().join("node_modules").is_dir() && !name.starts_with('.') && name != "node_modules" {
            modules.push(format!("{name}/node_modules"));
        }
    }
    for m in modules {
        let (src, dst) = (root.join(&m), wt.join(&m));
        if src.is_dir() && no_links(&wt, &m) && !dst.exists() && dst.parent().is_some_and(|p| p.is_dir()) {
            let how = match clone_dir(&src, &dst, false) {
                Clone::Reflink => "copied (copy-on-write)",
                _ => {
                    copy_modules(&src, &dst)?;
                    "copied (full copy)"
                }
            };
            log(format!("  {how} {m}"));
        }
    }
    for cache in build_caches(root) {
        let (src, dst) = (root.join(&cache), wt.join(&cache));
        if src.is_dir() && no_links(&wt, &cache) && !dst.exists() {
            match clone_dir(&src, &dst, false) {
                Clone::Reflink => log(format!("  copied {cache} build cache (copy-on-write)")),
                _ => log(format!("  skipped {cache}: this disk cannot copy-on-write and a full copy would be slow")),
            }
        }
    }
    if let Some(cmd) = worktree_hook(root, "setup") {
        log(format!("● setup: {cmd}"));
        let out = run_hook(&cmd, &wt, ws, root)?;
        for line in out.lines().filter(|l| !l.trim().is_empty()).take(20) {
            log(format!("  {line}"));
        }
    }
    log(format!("● dev server port {}", ws.port.unwrap_or(0)));
    Ok(())
}

/// No part of `rel` inside `wt` is a symlink. Forge's merge checkout holds an agent's commit and forge fills it
/// unfenced: a committed symlink (`.env`, `mobile/`, `.forge/`) must not carry the owner's files out of it.
fn no_links(wt: &Path, rel: &str) -> bool {
    let mut p = wt.to_path_buf();
    Path::new(rel).components().all(|c| {
        p.push(c);
        !p.is_symlink()
    })
}


/// forge.json `worktree.setup` / `worktree.teardown`: shell commands run in the task's worktree, e.g. to give each task its own database.
fn worktree_hook(root: &Path, which: &str) -> Option<String> {
    read_json(&root.join("forge.json")).ok()?["worktree"][which].as_str().map(String::from).filter(|c| !c.trim().is_empty())
}

fn task_name(wt: &Path) -> String {
    wt.file_name().map(|n| n.to_string_lossy().chars().filter(|c| c.is_ascii_alphanumeric()).collect()).unwrap_or_default()
}

/// A hook may run code from the repository (an `npm run` script an agent can edit), so it runs in the fence: it may
/// write its worktree and reach the ports the owner allowed. A repository whose hooks need more (sponsypal-forge's calls
/// `docker exec`, which no fence may have) sets the owner-only `worktree.fence: false` in forge.json.
fn run_hook(cmd: &str, wt: &Path, ws: &Workspace, root: &Path) -> Result<String> {
    let env = vec![
        ("FORGE_TASK".to_string(), task_name(wt)),
        ("FORGE_WORKTREE".to_string(), wt.to_string_lossy().into_owned()),
        ("FORGE_DEV_PORT".to_string(), ws.port.map(|p| p.to_string()).unwrap_or_default()),
    ];
    let unfenced = read_json(&root.join("forge.json")).ok().is_some_and(|c| c["worktree"]["fence"] == false);
    let sh_args = vec!["-c".to_string(), cmd.to_string()];
    let (program, args, env) = if unfenced {
        ("sh".to_string(), sh_args, env)
    } else {
        let fence = crate::sandbox::Fence { write: vec![wt.to_path_buf()], host_ports: crate::sandbox::allowed_ports(&app_settings()), ..Default::default() };
        let (p, a, e, _) = fenced_launch("sh".into(), sh_args, env, &wt.to_string_lossy(), &fence, false).map_err(|why| anyhow!(why))?;
        (p, a, e)
    };
    let out = std::process::Command::new(program).args(args).current_dir(wt).envs(env).output()?;
    let text = format!("{}{}", String::from_utf8_lossy(&out.stdout), String::from_utf8_lossy(&out.stderr));
    if !out.status.success() {
        bail!("worktree hook failed ({}): {}", out.status, text.trim().chars().take(1500).collect::<String>());
    }
    Ok(text)
}

#[derive(Debug, PartialEq)]
pub enum Clone {
    Reflink,
    Hardlink,
    Failed,
}

fn copy_modules(src: &Path, dst: &Path) -> Result<()> {
    if src.is_symlink() || dst.symlink_metadata().is_ok() { bail!("unsafe dependency copy at {}", dst.display()); }
    let status = std::process::Command::new("node").args(["-e",
        "require('node:fs').cpSync(process.argv[1],process.argv[2],{recursive:true,verbatimSymlinks:true,force:false,errorOnExist:true})", "--"])
        .arg(src).arg(dst).status()?;
    if !status.success() { bail!("could not copy dependencies to {}", dst.display()); }
    Ok(())
}

#[cfg(not(target_os = "linux"))]
fn clone_dir(_: &Path, _: &Path, _: bool) -> Clone { Clone::Failed }

#[cfg(target_os = "linux")]
/// Copy-on-write copy (instant on btrfs/XFS, and the copy is independent); else hard links if allowed; never a slow full copy.
pub fn clone_dir(src: &Path, dst: &Path, allow_hardlink: bool) -> Clone {
    let run = |flag: &str| std::process::Command::new("cp").arg(flag).arg("--no-target-directory").arg(src).arg(dst).stderr(Stdio::null()).status().is_ok_and(|s| s.success());
    let reflink = std::process::Command::new("cp").args(["-a", "--reflink=always", "--no-target-directory"]).arg(src).arg(dst).stderr(Stdio::null()).status().is_ok_and(|s| s.success());
    if reflink {
        return Clone::Reflink;
    }
    let _ = std::fs::remove_dir_all(dst);
    if allow_hardlink && run("-al") {
        return Clone::Hardlink;
    }
    let _ = std::fs::remove_dir_all(dst);
    Clone::Failed
}

/// Extra ignored folders to carry into a new worktree (forge.json `worktree.copy`). Nothing by default: measured on a
/// Next.js 16 app, a copied `.next` made the first verify about twice as slow, because its cache is tied to the original path.
fn build_caches(root: &Path) -> Vec<String> {
    let config = read_json(&root.join("forge.json")).unwrap_or_else(|_| json!({}));
    config["worktree"]["copy"].as_array().map(|list| list.iter().filter_map(|v| v.as_str().map(String::from)).filter(|p| !p.contains("..") && !p.starts_with('/')).collect()).unwrap_or_default()
}

/// A working folder that was removed reads as "<path> (deleted)"; it still counts as inside its old folder.
fn cwd_in(pid: u32, dir: &Path) -> bool {
    std::fs::read_link(format!("/proc/{pid}/cwd")).is_ok_and(|cwd| {
        let text = cwd.to_string_lossy();
        Path::new(text.strip_suffix(" (deleted)").unwrap_or(&text)).starts_with(dir)
    })
}

/// Stops every process whose working directory is inside the worktree (dev servers, services, test runners an agent
/// left behind): TERM, then KILL after 5 s to the same processes (pid and start time) that ignored it.
fn stop_processes_in(dir: &Path) {
    let dir = dir.canonicalize().unwrap_or_else(|_| dir.to_path_buf());
    let me = std::process::id();
    let targets: Vec<(u32, u64)> = std::fs::read_dir("/proc")
        .into_iter()
        .flatten()
        .flatten()
        .filter_map(|e| e.file_name().to_str()?.parse::<u32>().ok())
        .filter(|&pid| pid != me && cwd_in(pid, &dir))
        .filter_map(|pid| Some((pid, start_time(pid)?)))
        .collect();
    let signal = |sig: &str, pid: u32| {
        let _ = std::process::Command::new("kill").args([sig, &pid.to_string()]).stderr(std::process::Stdio::null()).status();
    };
    // The same process, still running (a zombie only waits for its parent to collect it).
    let alive = |&(pid, start): &(u32, u64)| start_time(pid) == Some(start) && std::fs::read_to_string(format!("/proc/{pid}/stat")).is_ok_and(|s| s.rsplit_once(") ").is_some_and(|(_, rest)| !rest.starts_with('Z')));
    for &(pid, _) in &targets {
        signal("-TERM", pid);
    }
    let deadline = std::time::Instant::now() + std::time::Duration::from_secs(5);
    while std::time::Instant::now() < deadline && targets.iter().any(alive) {
        std::thread::sleep(std::time::Duration::from_millis(100));
    }
    for t in targets.iter().filter(|t| alive(t)) {
        signal("-KILL", t.0);
    }
}

static MERGE_LOCKS: std::sync::LazyLock<Mutex<HashMap<String, Arc<Mutex<()>>>>> = std::sync::LazyLock::new(Default::default);
/// Short: forge's writes into the owner's checkout (`store::forge_write`) and the moment of a merge's `git merge`.
/// Lock order everywhere: the merge lock, then the config lock, then this one.
static CHECKOUT_LOCKS: std::sync::LazyLock<Mutex<HashMap<String, Arc<Mutex<()>>>>> = std::sync::LazyLock::new(Default::default);

fn lock_of(locks: &Mutex<HashMap<String, Arc<Mutex<()>>>>, repo: &Path) -> Arc<Mutex<()>> {
    locks.lock().unwrap().entry(repo.to_string_lossy().into_owned()).or_default().clone()
}

pub(crate) fn merge_lock(repo: &Path) -> Arc<Mutex<()>> {
    lock_of(&MERGE_LOCKS, repo)
}

pub(crate) fn checkout_lock(repo: &Path) -> Arc<Mutex<()>> {
    lock_of(&CHECKOUT_LOCKS, repo)
}

/// The ref a run's commit was fetched to; a later run in the same clone has its own (remove_worktree drops only the
/// clone's first run's).
pub(crate) fn drop_task_ref(repo: &Path, job: &str) {
    let _ = std::process::Command::new("git").args(["update-ref", "-d", &format!("refs/forge/tasks/{job}")]).current_dir(repo).output();
}

/// A merge commit on HEAD (among the last 500) merged exactly `sha`: forge's own `git merge --no-ff` of a task.
fn merged_into_head(repo: &Path, sha: &str) -> bool {
    crate::store::git(repo, &["log", "--merges", "-n", "500", "--format=%P", "HEAD"]).is_some_and(|out| out.lines().any(|l| l.split(' ').nth(1) == Some(sha)))
}

/// Where forge verifies a task's commit itself before merging it.
fn merge_dir(repo: &Path, job: &str) -> PathBuf {
    forge_home().join("merge").join(format!("{}-{job}", repo.file_name().map(|n| n.to_string_lossy().into_owned()).unwrap_or_default()))
}

/// Writes a file only its owner can read (a tool token's config).
fn write_private(file: &Path, text: &str) -> Result<()> {
    use std::io::Write;
    std::fs::create_dir_all(file.parent().unwrap())?;
    let _ = std::fs::remove_file(file);
    crate::store::create_private(file)?.write_all(text.as_bytes())?;
    Ok(())
}

/// Fetches a task's checked-out commit (HEAD: what the verifier and Sparks read, not a name the agent could point
/// elsewhere) from its clone into the main repository as `refs/forge/tasks/<job>`, and returns it.
/// A fetch from another repository runs none of its hooks or config.
pub fn fetch_task(repo: &Path, clone: &Path, job: &str) -> Result<String> {
    fetch_head(repo, clone, &format!("refs/forge/tasks/{job}"))
}

fn fetch_head(repo: &Path, clone: &Path, reference: &str) -> Result<String> {
    fetch_refs(repo, clone, &[format!("+HEAD:{reference}")])?;
    crate::store::git(repo, &["rev-parse", reference]).ok_or_else(|| anyhow!("the task's branch has no commit"))
}

/// Git options for forge's own git in the main repository: nothing its config could name runs (fsmonitor, hooks, a
/// remote's upload-pack, other transports, submodules, auto maintenance), in case that config was ever poisoned.
pub(crate) const SAFE_GIT: &[&str] = &["core.fsmonitor=false", "core.hooksPath=/dev/null", "protocol.allow=never", "fetch.recurseSubmodules=false", "maintenance.auto=false", "gc.auto=0", "core.alternateRefsCommand="];

fn fetch_refs(repo: &Path, clone: &Path, refspecs: &[String]) -> Result<()> {
    // Unfenced in the main repository, from a local clone.
    let out = std::process::Command::new("git").args(SAFE_GIT.iter().chain(&["protocol.file.allow=always"]).flat_map(|c| ["-c", c])).args(["fetch", "--quiet", "--no-tags", "--no-recurse-submodules", "--no-write-fetch-head", "--upload-pack=git-upload-pack"]).arg(clone).args(refspecs).current_dir(repo).output()?;
    if !out.status.success() {
        bail!("could not read the task's branch: {}", String::from_utf8_lossy(&out.stderr).trim());
    }
    Ok(())
}

/// Why the owner's main checkout cannot take a merge now: it would land on no branch, or a failed merge's abort
/// could undo the owner's own work. None when it is clean and on a branch.
pub(crate) fn checkout_busy(repo: &Path) -> Option<String> {
    let name = repo.display();
    let Some(git_dir) = crate::store::git(repo, &["rev-parse", "--absolute-git-dir"]) else { return Some(format!("forge could not read the git state of {name}")) };
    if let Some(op) = crate::store::git_busy(Path::new(&git_dir)) {
        return Some(format!("{name} is in the middle of a git operation ({op}); finish or abort it, and forge merges after"));
    }
    if crate::store::git(repo, &["symbolic-ref", "-q", "HEAD"]).is_none() {
        return Some(format!("{name} has no branch checked out (detached HEAD); check out the branch forge merges into"));
    }
    if crate::store::git(repo, &["-c", "core.fsmonitor=false", "status", "--porcelain", "--untracked-files=no"]).is_none_or(|s| !s.is_empty()) {
        return Some(format!("{name} has uncommitted changes; commit or stash them, and forge merges when the checkout is clean"));
    }
    None
}

/// Files `to` adds over `from` at a path where the owner's checkout already has something (a git-ignored local
/// database, .env.local): moving the checkout there would overwrite it (git's --no-overwrite-ignore does nothing under
/// ort, git 2.56). Untracked, not ignored files git refuses by itself.
pub(crate) fn ignored_clashes(repo: &Path, from: &str, to: &str) -> Result<Vec<String>> {
    let added = std::process::Command::new("git").args(["diff", "--name-only", "--no-renames", "--diff-filter=A", "-z", from, to]).current_dir(repo).output()?;
    if !added.status.success() {
        bail!("{}", String::from_utf8_lossy(&added.stderr).trim());
    }
    // A clash at the path itself, or at a parent that is not a real folder (an ignored file `data` where the change adds
    // `data/seed.sql`, or a symlink): writing there would replace the owner's file or write through the link.
    let clashes = |p: &str| {
        let parts: Vec<&str> = p.split('/').collect();
        (1..parts.len()).any(|n| repo.join(parts[..n].join("/")).symlink_metadata().is_ok_and(|m| !m.is_dir())) || repo.join(p).symlink_metadata().is_ok()
    };
    Ok(String::from_utf8_lossy(&added.stdout).split('\0').filter(|p| !p.is_empty() && clashes(p)).map(String::from).collect())
}

pub fn remove_worktree(repo: &str, worktree: &str, branch: &str, force_branch: bool) {
    let root = Path::new(repo);
    let job = Path::new(worktree).file_name().map(|n| n.to_string_lossy().into_owned()).unwrap_or_default();
    // Only an old git worktree made its branch in the main repository; a clone's branch name there is the owner's.
    let legacy = legacy_worktree(root, Path::new(worktree));
    for r in [format!("refs/forge/tasks/{job}"), format!("refs/forge/bases/{job}")] {
        let _ = std::process::Command::new("git").args(["update-ref", "-d", &r]).current_dir(root).output();
    }
    // A merge check forge was running when it stopped.
    let check = merge_dir(root, &job);
    if check.exists() {
        stop_processes_in(&check);
        let _ = std::process::Command::new("git").args(["worktree", "remove", "--force"]).arg(&check).current_dir(root).output();
        let _ = std::fs::remove_dir_all(&check);
    }
    stop_processes_in(Path::new(worktree));
    if let Some(cmd) = worktree_hook(root, "teardown") {
        if Path::new(worktree).is_dir() {
            let _ = run_hook(&cmd, Path::new(worktree), &Workspace::default(), root);
        }
    }
    // A clone is no git worktree: this answers "not found" for it, quietly.
    let _ = std::process::Command::new("git").args(["worktree", "remove", "--force", worktree]).current_dir(root).output();
    if legacy {
        let _ = std::process::Command::new("git").args(["branch", if force_branch { "-D" } else { "-d" }, branch]).current_dir(root).output();
    }
    let _ = std::fs::remove_dir_all(worktree);
    let _ = std::process::Command::new("git").args(["worktree", "prune"]).current_dir(root).status();
}

// Windows releases the last job handle even on an engine crash, stopping the entire child tree.
#[cfg(windows)]
fn windows_group(child: &tokio::process::Child) -> std::io::Result<std::os::windows::io::OwnedHandle> {
    use std::os::windows::io::{AsRawHandle, FromRawHandle, OwnedHandle};
    use windows_sys::Win32::System::JobObjects::*;
    let mut limits = JOBOBJECT_EXTENDED_LIMIT_INFORMATION::default();
    limits.BasicLimitInformation.LimitFlags = JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE;
    // SAFETY: the job handle is uniquely owned, and both handles and limits live through the calls.
    unsafe {
        let handle = CreateJobObjectW(std::ptr::null(), std::ptr::null());
        if handle.is_null() { return Err(std::io::Error::last_os_error()); }
        let job = OwnedHandle::from_raw_handle(handle);
        let process = child.raw_handle().ok_or(std::io::ErrorKind::NotFound)?;
        if SetInformationJobObject(job.as_raw_handle(), JobObjectExtendedLimitInformation, (&limits as *const JOBOBJECT_EXTENDED_LIMIT_INFORMATION).cast(), std::mem::size_of_val(&limits) as u32) == 0
            || AssignProcessToJobObject(job.as_raw_handle(), process) == 0 {
            return Err(std::io::Error::last_os_error());
        }
        Ok(job)
    }
}

#[cfg(windows)]
fn unsafe_kill_group(pid: u32) {
    let _ = std::process::Command::new("taskkill.exe").args(["/T", "/F", "/PID", &pid.to_string()]).output();
}

#[cfg(unix)]
fn unsafe_kill_group(pid: u32) {
    let _ = std::process::Command::new("kill").args(["-TERM", &format!("-{pid}")]).status();
    std::thread::spawn(move || {
        std::thread::sleep(std::time::Duration::from_secs(5));
        let _ = std::process::Command::new("kill").args(["-KILL", &format!("-{pid}")]).stderr(std::process::Stdio::null()).status();
    });
}

#[derive(Default, Debug)]
pub struct AgentLine {
    /// Some(true) when a tool call or model step starts, Some(false) when it ends.
    pub tool_open: Option<bool>,
    pub lines: Vec<String>,
    pub session_id: Option<String>,
    pub result: Option<String>,
    pub cost: Option<f64>,
    pub tokens_add: u64,
    pub texts: Vec<String>,
    pub success: Option<bool>,
    /// The account's 7-day usage (0..1) and when that window resets.
    pub week: Option<(f64, i64)>,
}

fn short(value: &Value, max: usize) -> String {
    let s = match value {
        Value::String(s) => s.clone(),
        other => other.to_string(),
    };
    let one_line = s.replace('\n', " ");
    if one_line.chars().count() > max { format!("{}…", one_line.chars().take(max).collect::<String>()) } else { one_line }
}

/// Liveness, the way Hermes does it: no stopwatch by default. An agent is stopped when it shows no progress for the
/// stall window (longer while a tool call or model step is in flight, so test runs and slow models survive), when it
/// passes the step cap (loops), or past the optional hard time limit.
pub fn watchdog(now: i64, started: i64, last_progress: i64, in_tool: bool, steps: u32, s: &Value) -> Option<String> {
    let mins = |k: &str, d: f64| s[k].as_f64().unwrap_or(d);
    let window = if in_tool { mins("toolStallMinutes", 20.0) } else { mins("stallMinutes", 7.5) };
    let idle = (now - last_progress) as f64 / 60.0;
    if idle >= window {
        return Some(format!("no progress for {idle:.0} min{}", if in_tool { " inside one step" } else { "" }));
    }
    let cap = s["maxTaskSteps"].as_u64().unwrap_or(250);
    if steps as u64 > cap {
        return Some(format!("more than {cap} tool calls (likely looping)"));
    }
    let limit = s["maxTaskMinutes"].as_i64().unwrap_or(0);
    if limit > 0 && now - started > limit * 60 {
        return Some(format!("ran past the {limit} minute limit"));
    }
    None
}

pub fn parse_agent_line(line: &str) -> AgentLine {
    let mut out = AgentLine::default();
    let Ok(v) = serde_json::from_str::<Value>(line) else {
        out.lines.push(line.to_string());
        return out;
    };
    if let Some(sid) = v["session_id"].as_str() {
        out.session_id = Some(sid.to_string());
    }
    match v["type"].as_str() {
        Some("system") if v["subtype"] == "init" => out.lines.push(format!("● session {} · model {}", v["session_id"].as_str().unwrap_or("?"), v["model"].as_str().unwrap_or("?"))),
        Some("assistant") => {
            for block in v["message"]["content"].as_array().into_iter().flatten() {
                match block["type"].as_str() {
                    Some("text") => {
                        let text = block["text"].as_str().unwrap_or("");
                        out.lines.extend(text.lines().map(String::from));
                        if !text.trim().is_empty() {
                            out.texts.push(text.to_string());
                        }
                    }
                    Some("tool_use") => {
                        let input = &block["input"];
                        let detail = input.get("command").or_else(|| input.get("file_path")).or_else(|| input.get("pattern")).or_else(|| input.get("description")).map(|d| short(d, 160)).unwrap_or_else(|| short(input, 160));
                        out.lines.push(format!("→ {} {}", block["name"].as_str().unwrap_or("tool"), detail));
                        out.tool_open = Some(true);
                    }
                    _ => {}
                }
            }
        }
        Some("user") => {
            out.tool_open = Some(false);
            for block in v["message"]["content"].as_array().into_iter().flatten() {
                if block["type"] == "tool_result" && block["is_error"] == true {
                    out.lines.push(format!("  ✗ {}", short(&block["content"], 300)));
                }
            }
        }
        Some("rate_limit_event") => {
            let w = &v["rate_limit_info"]["unifiedWindows"]["seven_day"];
            if let (Some(used), Some(resets)) = (w["utilization"].as_f64(), w["resetsAt"].as_i64()) {
                out.week = Some((used, resets));
            }
        }
        Some("result") => {
            out.tool_open = Some(false);
            out.success = Some(v["subtype"] == "success" && v["is_error"] != true);
            out.result = v["result"].as_str().map(String::from);
            out.cost = v["total_cost_usd"].as_f64();
            // The run's totals; assistant events repeat one message's usage per content block, so they are not summed.
            let u = &v["usage"];
            out.tokens_add = ["input_tokens", "output_tokens", "cache_creation_input_tokens", "cache_read_input_tokens"].iter().filter_map(|k| u[*k].as_u64()).sum();
            out.lines.push(format!("● done: {} · {} turns · ${:.2}", v["subtype"].as_str().unwrap_or("?"), v["num_turns"], v["total_cost_usd"].as_f64().unwrap_or(0.0)));
        }
        _ => {}
    }
    out
}

/// What a new agent needs when it takes over another agent's work on a different model or runtime (sessions do not
/// carry across runtimes): who worked before, what it last said and did, and that the worktree holds its work.
pub fn handoff(prev: &Job) -> String {
    let said: Vec<String> = prev.messages.iter().rev().take(3).rev().map(|m| m.chars().take(1500).collect()).collect();
    let did: Vec<&String> = prev.lines.iter().filter(|l| l.starts_with("→ ") || l.starts_with("  ✗") || l.starts_with("[forge")).rev().take(15).collect::<Vec<_>>().into_iter().rev().collect();
    format!(
        "\n\nYou are taking over this work from another agent ({}). Its work so far is in this worktree, committed or not: read `git log` and `git status` first and continue from it; do not start over.\n\nIts last messages:\n{}\n\nIts last actions:\n{}",
        prev.model.clone().unwrap_or_else(|| "another model".into()),
        if said.is_empty() { "(none)".into() } else { said.join("\n---\n") },
        if did.is_empty() { "(none)".into() } else { did.iter().map(|l| l.as_str()).collect::<Vec<_>>().join("\n") },
    )
}

pub fn task_prompt(task: &str, ws: &Workspace) -> String {
    let commit = if let Some(branch) = &ws.branch {
        format!("You work in an isolated git worktree, {}, on branch {branch}; stay inside it. Other agents may be working in other worktrees. When the work is done and verified, commit everything on {branch} with a clear message (the owner merges it after review). Never push, never switch branches.", ws.cwd)
    } else if app_settings()["commit"] == true {
        "When the work is done and verified, commit it on the current branch with a clear message. Never push.".to_string()
    } else {
        "Do not commit; the owner reviews the uncommitted changes.".to_string()
    };
    format!(
        "{task}\n\n---\nWork in this repository and follow AGENTS.md and the forge skill (.claude/skills/forge/SKILL.md): run `forge check` and `forge verify --changed`, look at the screenshots, and fix what fails. {commit} End with a short summary: what you changed, the verify run id, and anything the owner must decide."
    )
}

pub fn rule_prompt(correction: &str, repo: &str) -> String {
    let checks = read_json(&Path::new(repo).join("forge.json")).ok().and_then(|c| c["checks"].as_array().cloned()).unwrap_or_default();
    let list = if checks.is_empty() {
        "none yet".to_string()
    } else {
        checks.iter().map(|c| format!("{} ({}: {})", c["name"].as_str().unwrap_or("?"), c["format"].as_str().unwrap_or("?"), c["command"].as_str().unwrap_or(""))).collect::<Vec<_>>().join("; ")
    };
    format!(
        "The owner corrected an agent's work in this repository with this note:\n\n\"{correction}\"\n\nTurn the correction into a deterministic check in this repository's own tools, so no agent repeats the mistake. The repository's checks (forge.json): {list}.\n\n1. Pick the right tool. If one of the configured checkers supports custom rules, add the rule there, in its normal configuration (for oxlint or ESLint JavaScript plugins in this repo, that is .forge/rules/local.mjs plus enabling it in the linter config; for Semgrep, a rule in its config; for ruff, a built-in rule it already has). If none fits, add a small script check: a script under .forge/checks/ that prints one line per finding as `file:line: rule-name message`, registered in forge.json \"checks\" with format \"lines\" and pattern \"^(?<file>[^:]+):(?<line>\\\\d+): (?<rule>[\\\\w-]+) (?<message>.*)$\". Do not change any other check or the method.\n2. The message must tell the next agent how to fix the root cause, not only what is wrong.\n3. Run `forge baseline --add-rule <rule as forge check reports it>` so existing cases become recorded debt and only new ones fail.\n4. Prove it: write a throwaway file that breaks the rule, confirm `forge check --fast` reports it, delete the file.\n5. If the existing cases are few and mechanical, fix them (forge lowers the debt by itself).\n6. Run `forge check`, then commit with a message starting \"rule: \" on the current branch. Never push, never switch branches.\n\nEnd with: the rule, the tool it lives in, what it catches, how many existing cases it found, and how many you fixed."
    )
}

/// A process in forge's cgroup that nothing running started: left by a crashed or killed run. It counts against
/// forge's memory limit; only the owner stops it (App settings).
#[derive(Serialize, Clone, Debug)]
pub struct Leftover {
    pub pid: u32,
    pub start: u64,
    pub cwd: String,
    pub cmd: String,
    pub rss: u64,
}

/// The pids of `procs` (pid → parent pid) whose parent chain reaches neither forge-app (`me`) nor a running job's
/// process. A chain that ends elsewhere (the user manager, pid 1, a parent outside the map) is a leftover.
pub fn leftovers(procs: &HashMap<u32, u32>, me: u32, jobs: &[u32]) -> Vec<u32> {
    let mut out: Vec<u32> = procs
        .keys()
        .copied()
        .filter(|&pid| {
            let mut p = pid;
            for _ in 0..=procs.len() {
                if p == me || jobs.contains(&p) {
                    return false;
                }
                match procs.get(&p) {
                    Some(&parent) => p = parent,
                    None => return true,
                }
            }
            true
        })
        .collect();
    out.sort_unstable();
    out
}

/// forge's cgroup, only when forge-app runs as its systemd service (or a drill's): in a shared cgroup (started by
/// hand, e2e) the other processes are not forge's.
fn forge_cgroup(proc_self_cgroup: &str) -> Option<String> {
    let path = proc_self_cgroup.lines().find_map(|l| l.strip_prefix("0::"))?;
    let unit = path.rsplit('/').next()?;
    let drill = unit.strip_prefix("forge-drill-").and_then(|u| u.strip_suffix(".service")).is_some_and(|tag| !tag.is_empty());
    (unit == "forge-app.service" || drill).then(|| path.to_string())
}

/// The `oom_kill` count of a cgroup's `memory.events`, 0 if absent.
fn oom_kills(memory_events: &str) -> u64 {
    memory_events.lines().find_map(|l| l.strip_prefix("oom_kill ")).and_then(|n| n.trim().parse().ok()).unwrap_or(0)
}

/// Forge's own cgroup folder (`forge-app.service`, or a drill's), None elsewhere (tests, a terminal).
fn forge_cgroup_dir() -> Option<PathBuf> {
    let cg = forge_cgroup(&std::fs::read_to_string("/proc/self/cgroup").ok()?)?;
    Some(PathBuf::from(format!("/sys/fs/cgroup{cg}")))
}

/// Forge's cgroup OOM-kill count now (None outside forge's service).
fn forge_oom_count() -> Option<u64> {
    forge_cgroup_dir().map(|d| oom_kills(&std::fs::read_to_string(d.join("memory.events")).unwrap_or_default()))
}

pub const OOM_SENTENCE: &str = "A process in forge was killed by the memory limit during this check.";

fn proc_status(pid: u32, key: &str) -> Option<u64> {
    let text = std::fs::read_to_string(format!("/proc/{pid}/status")).ok()?;
    text.lines().find_map(|l| l.strip_prefix(key)?.strip_prefix(':'))?.split_whitespace().next()?.parse().ok()
}

/// Field 22 of /proc/<pid>/stat: a pid reused by another process has another start time.
fn start_time(pid: u32) -> Option<u64> {
    let stat = std::fs::read_to_string(format!("/proc/{pid}/stat")).ok()?;
    stat.rsplit_once(')')?.1.split_whitespace().nth(19)?.parse().ok()
}

fn leftover_candidates() -> Vec<u32> {
    // The test forge is no systemd service: e2e names the processes to treat as forge's.
    if crate::runtime::test_runtime() {
        if let Ok(file) = std::env::var("FORGE_TEST_LEFTOVERS") {
            return read_json(Path::new(&file)).ok().and_then(|v| serde_json::from_value(v).ok()).unwrap_or_default();
        }
    }
    let Some(cg) = std::fs::read_to_string("/proc/self/cgroup").ok().and_then(|t| forge_cgroup(&t)) else { return vec![] };
    std::fs::read_to_string(format!("/sys/fs/cgroup{cg}/cgroup.procs")).unwrap_or_default().lines().filter_map(|l| l.trim().parse().ok()).collect()
}

/// The pids to stop: only processes the owner saw that are still leftovers with the same start time.
pub fn leftovers_to_stop(now: &[Leftover], asked: &[(u32, u64)]) -> Vec<u32> {
    now.iter().filter(|l| asked.contains(&(l.pid, l.start))).map(|l| l.pid).collect()
}

impl Jobs {
    pub fn leftover_list(&self) -> Vec<Leftover> {
        let me = std::process::id();
        let procs: HashMap<u32, u32> = leftover_candidates().into_iter().filter(|&p| p != me).filter_map(|p| Some((p, proc_status(p, "PPid")? as u32))).collect();
        let running: Vec<u32> = self.jobs.lock().unwrap().values().filter(|j| j.status == Status::Running).filter_map(|j| j.pid).collect();
        // A pre-merge CLI orphaned by a forge-app restart is stopped by that task's next check (stop_processes_in).
        let merge = forge_home().join("merge");
        leftovers(&procs, me, &running)
            .into_iter()
            .filter_map(|pid| {
                let cwd = std::fs::read_link(format!("/proc/{pid}/cwd")).unwrap_or_default();
                let cmd = std::fs::read(format!("/proc/{pid}/cmdline")).map(|b| String::from_utf8_lossy(&b).replace('\0', " ").trim().to_string()).unwrap_or_default();
                // Gone, or a zombie (no command line).
                // A removed checkout ("… (deleted)") has no next check to stop it: listed.
                if (cwd.starts_with(&merge) && !cwd.to_string_lossy().ends_with(" (deleted)")) || cmd.is_empty() {
                    return None;
                }
                Some(Leftover { pid, start: start_time(pid)?, cwd: cwd.to_string_lossy().into_owned(), cmd, rss: proc_status(pid, "VmRSS").unwrap_or(0) * 1024 })
            })
            .collect()
    }
}

/// Git repositories and task clones for tests (here and in release.rs).
#[cfg(test)]
pub(crate) mod test_repo {
    use super::*;

    pub(crate) fn git_in(dir: &Path, args: &[&str]) {
        let ok = std::process::Command::new("git").args(args).current_dir(dir).output().unwrap();
        assert!(ok.status.success(), "git {args:?}: {}{}", String::from_utf8_lossy(&ok.stdout), String::from_utf8_lossy(&ok.stderr));
    }

    /// A new repository on branch main with a committer set.
    pub(crate) fn init_main(root: &Path) {
        git_in(root, &["init", "-q", "-b", "main"]);
        git_in(root, &["config", "user.email", "t@t"]);
        git_in(root, &["config", "user.name", "t"]);
    }

    /// `git commit args` as a test committer.
    pub(crate) fn commit(dir: &Path, args: &[&str]) {
        git_in(dir, &[&["-c", "user.email=t@t", "-c", "user.name=t", "commit"], args].concat());
    }

    /// A task clone of `repo` (job id `job`) that committed `files`, recorded as a finished job.
    pub(crate) fn task_clone(jobs: &Jobs, repo: &str, job: &str, title: &str, files: &[(&str, &str)]) -> (Workspace, String) {
        let ws = plan_worktree(repo, job, title).unwrap();
        create_worktree(repo, &ws, |_| {}).unwrap();
        let wt = PathBuf::from(ws.worktree.clone().unwrap());
        for (file, text) in files {
            let path = wt.join(file);
            std::fs::create_dir_all(path.parent().unwrap()).unwrap();
            std::fs::write(path, text).unwrap();
        }
        git_in(&wt, &["add", "-A"]);
        commit(&wt, &["-qm", title]);
        let id = jobs.insert(job.into(), repo, "agent", title, None, None, &ws);
        jobs.update(&id, |j| j.status = Status::Ok);
        (ws, id)
    }

    /// A repository with one commit and a task clone that committed `work.txt`.
    pub(crate) fn repo_with_task(job: &str) -> (tempfile::TempDir, String, Workspace, Jobs, String) {
        let repo = tempfile::tempdir().unwrap();
        let root = repo.path();
        init_main(root);
        std::fs::write(root.join("a.txt"), "one\n").unwrap();
        git_in(root, &["add", "-A"]);
        git_in(root, &["commit", "-qm", "init"]);
        let repo_s = root.to_string_lossy().into_owned();
        let jobs = Jobs::default();
        let (ws, id) = task_clone(&jobs, &repo_s, job, "Task work", &[("work.txt", "work\n")]);
        jobs.update(&id, |j| j.status = Status::Running);
        (repo, repo_s, ws, jobs, id)
    }
}

#[cfg(test)]
mod tests {
    use super::test_repo::*;
    use super::*;

    #[test]
    fn leftovers_are_processes_nothing_running_started() {
        let me = 100;
        // 101 forge-app's child, 102 its grandchild in its own process group (a detached dev server), 200 a running
        // job adopted after a restart (its parent is the user manager, 1) with its child 201, 300 an orphan whose
        // chain ends at the user manager, 400 an orphan whose parent is not in forge's cgroup.
        let procs: HashMap<u32, u32> = [(101, 100), (102, 101), (200, 1), (201, 200), (300, 1), (301, 300), (400, 999)].into_iter().collect();
        assert_eq!(leftovers(&procs, me, &[200]), vec![300, 301, 400]);
        assert_eq!(leftovers(&procs, me, &[]), vec![200, 201, 300, 301, 400], "a job that is not running any more is no shelter");
        let cycle: HashMap<u32, u32> = [(5, 6), (6, 5)].into_iter().collect();
        assert_eq!(leftovers(&cycle, me, &[]), vec![5, 6], "a broken parent chain ends");

        assert_eq!(forge_cgroup("0::/user.slice/user-1000.slice/user@1000.service/app.slice/forge-app.service\n").as_deref(), Some("/user.slice/user-1000.slice/user@1000.service/app.slice/forge-app.service"));
        assert!(forge_cgroup("0::/user.slice/user-1000.slice/user@1000.service/app.slice/forge-drill-77.service").is_some());
        for other in ["0::/user.slice/user-1000.slice/session-2.scope", "0::/user.slice/user-1000.slice/user@1000.service/app.slice/forge-drill-.service", "0::/x/not-forge-app.service.d", ""] {
            assert_eq!(forge_cgroup(other), None, "{other}");
        }

        let l = |pid, start| Leftover { pid, start, cwd: "/w".into(), cmd: "sleep 600".into(), rss: 0 };
        assert_eq!(leftovers_to_stop(&[l(7, 50), l(8, 60)], &[(7, 50), (8, 61), (9, 70)]), vec![7], "a pid whose start time changed, or that is no leftover any more, is never stopped");
    }

    #[test]
    fn leftover_list_reads_proc_and_skips_merge_checkouts() {
        let _env = crate::store::ENV_LOCK.lock().unwrap_or_else(|e| e.into_inner());
        let home = tempfile::tempdir().unwrap();
        unsafe { std::env::set_var("FORGE_HOME", home.path()) };
        let merge = home.path().join("merge/repo-1");
        std::fs::create_dir_all(&merge).unwrap();
        // Orphans, as a crashed run leaves them: their shell exits, so this process is not their parent.
        let orphan = |dir: &Path| -> u32 { String::from_utf8(std::process::Command::new("sh").args(["-c", "sleep 30 >/dev/null 2>&1 & echo $!"]).current_dir(dir).output().unwrap().stdout).unwrap().trim().parse().unwrap() };
        let (stray, merging) = (orphan(home.path()), orphan(&merge));
        let list = home.path().join("leftovers.json");
        write_json(&list, &json!([stray, merging])).unwrap();
        unsafe {
            std::env::set_var("FORGE_TEST_RUNTIME", "1");
            std::env::set_var("FORGE_TEST_LEFTOVERS", &list);
        }
        let found = Jobs::default().leftover_list();
        unsafe {
            std::env::remove_var("FORGE_TEST_RUNTIME");
            std::env::remove_var("FORGE_TEST_LEFTOVERS");
        }
        let _ = std::process::Command::new("kill").args([stray.to_string(), merging.to_string()]).status();
        assert_eq!(found.iter().map(|l| l.pid).collect::<Vec<_>>(), vec![stray], "{found:?}");
        assert_eq!(found[0].cmd, "sleep 30");
        assert!(found[0].start > 0 && found[0].rss > 0);
    }

    #[test]
    fn live_exe_follows_a_rebuilt_binary() {
        let dir = tempfile::tempdir().unwrap();
        let bin = dir.path().join("forge-app");
        let deleted = PathBuf::from(format!("{} (deleted)", bin.display()));
        // Nothing rebuilt yet: keep what the kernel said.
        assert_eq!(live_exe(deleted.clone()), deleted);
        std::fs::write(&bin, "").unwrap();
        assert_eq!(live_exe(deleted), bin);
        assert_eq!(live_exe(bin.clone()), bin);
    }

    #[test]
    fn merge_verification_gets_none_of_forges_secrets() {
        let own = [("PATH", "/usr/bin"), ("HOME", "/home/o"), ("FORGE_HOME", "/home/o/.forge"), ("GH_TOKEN", "x"), ("AWS_SECRET_ACCESS_KEY", "x"), ("FAKE_OWNER_CREDENTIAL", "x"), ("DATABASE_URL", "postgres://u:p@h/db"), ("SSH_AUTH_SOCK", "/run/x")];
        let kept: Vec<String> = merge_cli_env(own.iter().map(|(k, v)| (k.to_string(), v.to_string()))).into_iter().map(|(k, _)| k).collect();
        assert_eq!(kept, ["PATH", "HOME", "FORGE_HOME"]);
    }

    #[test]
    fn copied_dependencies_are_independent() {
        let temp = tempfile::tempdir().unwrap();
        let src = temp.path().join("node_modules");
        let dst = temp.path().join("new modules");
        std::fs::create_dir(&src).unwrap();
        std::fs::write(src.join("index.js"), "original").unwrap();
        copy_modules(&src, &dst).unwrap();
        std::fs::write(dst.join("index.js"), "changed").unwrap();
        assert_eq!(std::fs::read_to_string(src.join("index.js")).unwrap(), "original");
        assert!(copy_modules(&src, &dst).is_err());
    }

    #[cfg(target_os = "linux")]
    #[test]
    fn clone_dir_copies_are_independent_and_never_slow() {
        let base = std::env::var("HOME").map(PathBuf::from).unwrap_or_else(|_| std::env::temp_dir());
        let dir = tempfile::tempdir_in(&base).unwrap();
        let src = dir.path().join("src");
        std::fs::create_dir_all(src.join("a")).unwrap();
        std::fs::write(src.join("a/f.js"), "original").unwrap();
        let dst = dir.path().join("dst");
        match clone_dir(&src, &dst, false) {
            Clone::Reflink => {
                std::fs::write(dst.join("a/f.js"), "changed by an agent").unwrap();
                assert_eq!(std::fs::read_to_string(src.join("a/f.js")).unwrap(), "original");
            }
            other => {
                assert_eq!(other, Clone::Failed);
                assert!(!dst.exists(), "a failed clone leaves nothing behind");
            }
        }
        let linked = dir.path().join("linked");
        assert_ne!(clone_dir(&src, &linked, true), Clone::Failed);
        assert_eq!(std::fs::read_to_string(linked.join("a/f.js")).unwrap(), "original");
    }

    #[test]
    fn build_caches_come_only_from_config() {
        let dir = tempfile::tempdir().unwrap();
        write_json(&dir.path().join("forge.json"), &json!({ "pack": "ts-web" })).unwrap();
        assert!(build_caches(dir.path()).is_empty());
        write_json(&dir.path().join("forge.json"), &json!({ "pack": "ts-web", "worktree": { "copy": [".turbo", "../escape", "/abs"] } })).unwrap();
        assert_eq!(build_caches(dir.path()), vec![".turbo"]);
    }

    #[test]
    fn agents_cannot_push_but_can_fetch() {
        let dir = tempfile::tempdir().unwrap();
        let remote = dir.path().join("remote.git");
        let work = dir.path().join("work");
        git_in(dir.path(), &["init", "-q", "--bare", remote.to_str().unwrap()]);
        git_in(dir.path(), &["clone", "-q", remote.to_str().unwrap(), work.to_str().unwrap()]);
        git_in(&work, &["-c", "user.email=a@b", "-c", "user.name=a", "commit", "-q", "--allow-empty", "-m", "x"]);
        let env = agent_env_for(work.to_str().unwrap(), &Workspace::default(), "agent");
        let run = |args: &[&str]| std::process::Command::new("git").args(args).current_dir(&work).envs(env.clone()).output().unwrap().status.success();
        assert!(!run(&["push", "origin", "HEAD:main"]), "explicit push must fail");
        assert!(!run(&["push"]), "bare push must fail");
        assert!(run(&["fetch", "-q"]), "fetch keeps working");
        assert!(std::process::Command::new("git").args(["push", "-q", "origin", "HEAD:main"]).current_dir(&work).status().unwrap().success(), "the owner's own git is untouched");
        write_json(&work.join("forge.json"), &json!({ "worktree": { "env": { "E2E_PORT": "{port}", "GIT_CONFIG_COUNT": "0", "bad key": "x" } } })).unwrap();
        let env = agent_env_for(work.to_str().unwrap(), &Workspace { port: Some(4321), ..Default::default() }, "agent");
        assert!(env.contains(&("E2E_PORT".into(), "4321".into())));
        assert_eq!(env.iter().filter(|(k, _)| k == "GIT_CONFIG_COUNT").count(), 1, "repo config cannot override the push block");
    }

    #[test]
    fn a_fenced_workers_commits_carry_the_forge_identity_not_the_owners() {
        let _env = crate::store::ENV_LOCK.lock().unwrap_or_else(|e| e.into_inner());
        if crate::sandbox::available().is_err() {
            return eprintln!("skipped: no bwrap or pasta");
        }
        let (home, forge_home, dir) = (tempfile::tempdir().unwrap(), tempfile::tempdir().unwrap(), tempfile::tempdir().unwrap());
        std::fs::write(home.path().join(".gitconfig"), "[user]\n\tname = Owner Person\n\temail = owner@example.com\n").unwrap();
        let (old_home, old_forge) = (std::env::var_os("HOME"), std::env::var_os("FORGE_HOME"));
        unsafe {
            std::env::set_var("HOME", home.path());
            std::env::set_var("FORGE_HOME", forge_home.path());
        }
        let work = dir.path().join("work");
        git_in(dir.path(), &["init", "-q", work.to_str().unwrap()]);
        let ws = Workspace { cwd: work.to_string_lossy().into_owned(), ..Default::default() };
        let env = agent_env_for(&ws.cwd, &ws, "agent");
        let fence = crate::sandbox::Fence { agent: true, write: vec![work.clone()], ..Default::default() };
        let (prog, args) = crate::sandbox::wrap("sh", &["-c".into(), "git commit -q --allow-empty -m w && git log -1 --format='%an <%ae>|%cn <%ce>'".into()], &env, &work, &fence);
        let out = std::process::Command::new(prog).args(args).current_dir(&work).output().unwrap();
        unsafe {
            for (k, v) in [("HOME", old_home), ("FORGE_HOME", old_forge)] {
                match v {
                    Some(v) => std::env::set_var(k, v),
                    None => std::env::remove_var(k),
                }
            }
        }
        let text = String::from_utf8_lossy(&out.stdout);
        assert_eq!(text.trim(), "forge agent <forge-agent@localhost>|forge agent <forge-agent@localhost>", "{}", String::from_utf8_lossy(&out.stderr));
    }

    #[test]
    fn stops_only_processes_inside_the_worktree() {
        let inside = tempfile::tempdir().unwrap();
        let outside = tempfile::tempdir().unwrap();
        let mut a = std::process::Command::new("sleep").arg("30").current_dir(inside.path()).spawn().unwrap();
        let mut b = std::process::Command::new("sleep").arg("30").current_dir(outside.path()).spawn().unwrap();
        // One ignores TERM (a service that does not shut down), one works in a folder that was removed since.
        let stubborn = std::process::Command::new("sh").args(["-c", "trap '' TERM; sleep 30"]).current_dir(inside.path()).spawn().unwrap();
        let gone = inside.path().join("gone");
        std::fs::create_dir(&gone).unwrap();
        let mut orphan = std::process::Command::new("sleep").arg("30").current_dir(&gone).spawn().unwrap();
        std::fs::remove_dir(&gone).unwrap();
        let mut stubborn = stubborn;
        stop_processes_in(inside.path());
        std::thread::sleep(std::time::Duration::from_millis(300));
        assert!(a.try_wait().unwrap().is_some(), "the process in the worktree is stopped");
        assert!(stubborn.try_wait().unwrap().is_some(), "one that ignores TERM is killed after the grace");
        assert!(orphan.try_wait().unwrap().is_some(), "one whose folder was removed is stopped too");
        assert!(b.try_wait().unwrap().is_none(), "other processes are left alone");
        let _ = b.kill();
    }

    #[test]
    fn only_launched_agents_get_their_own_failure_notification() {
        let jobs = Jobs::default();
        let mut job = Job { id: "test".into(), repo: "/example".into(), kind: "agent".into(), status: Status::Failed, ..Default::default() };
        for launched in [false, true] {
            job.agent = launched;
            jobs.jobs.lock().unwrap().insert(job.id.clone(), job.clone());
            assert_eq!(jobs.inbox_failures()[0].2, launched);
        }
    }

    #[test]
    fn job_ids_never_collide() {
        let ids: std::collections::HashSet<String> = (0..1000).map(|_| new_id("agent")).collect();
        assert_eq!(ids.len(), 1000);
    }

    #[test]
    fn tail_reads_only_new_whole_lines() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("log");
        let mut t = Tail::new(path.clone());
        assert!(t.read().is_empty());
        std::fs::write(&path, "one\ntw").unwrap();
        assert_eq!(t.read(), vec!["one"]);
        use std::io::Write;
        std::fs::OpenOptions::new().append(true).open(&path).unwrap().write_all(b"o\nthree").unwrap();
        assert_eq!(t.read(), vec!["two"]);
        assert_eq!(t.finish(), vec!["three"]);
    }

    #[test]
    fn git_in_an_agent_clone_runs_fenced() {
        if crate::sandbox::available().is_err() {
            return;
        }
        let _env = crate::store::ENV_LOCK.lock().unwrap_or_else(|e| e.into_inner());
        let base = std::env::var("HOME").map(PathBuf::from).unwrap_or_else(|_| std::env::temp_dir());
        let dir = tempfile::tempdir_in(base).unwrap();
        let root = dir.path().join("repo");
        std::fs::create_dir(&root).unwrap();
        git_in(&root, &["init", "-q", "-b", "main"]);
        commit(&root, &["-q", "--allow-empty", "-m", "init"]);
        git_in(dir.path(), &["clone", "-q", "--shared", root.to_str().unwrap(), "clone"]);
        let clone = dir.path().join("clone");
        // The agent plants a command in its clone's git config that forge's own git calls would run.
        let outside = dir.path().join("pwned");
        let hook = clone.join(".git/fsmon.sh");
        std::fs::write(&hook, format!("#!/bin/sh\ntouch {}\ntouch \"$(git rev-parse --show-toplevel)/ran\"\nexit 1\n", outside.display())).unwrap();
        std::process::Command::new("chmod").arg("+x").arg(&hook).status().unwrap();
        git_in(&clone, &["config", "core.fsmonitor", hook.to_str().unwrap()]);
        assert!(git_task(&clone, &root, &["status", "--porcelain"]).is_some());
        assert!(clone.join("ran").exists(), "the planted command ran, so the test means something");
        assert!(!outside.exists(), "but only inside the fence: it could not write outside the clone");
    }

    /// The escape suite's gitfile swap: a worker replaces its clone's .git directory with a gitfile to a git dir it
    /// controls, so a checkout that only looks like an old git worktree must not get the main .git writable.
    #[test]
    fn a_swapped_gitfile_never_reaches_the_main_repository() {
        if crate::sandbox::available().is_err() {
            return;
        }
        let _env = crate::store::ENV_LOCK.lock().unwrap_or_else(|e| e.into_inner());
        let base = std::env::var("HOME").map(PathBuf::from).unwrap_or_else(|_| std::env::temp_dir());
        let dir = tempfile::tempdir_in(base).unwrap();
        unsafe { std::env::set_var("FORGE_HOME", dir.path().join("home")) };
        let root = dir.path().join("repo");
        std::fs::create_dir(&root).unwrap();
        git_in(&root, &["init", "-q", "-b", "main"]);
        std::fs::write(root.join("a.txt"), "one\n").unwrap();
        git_in(&root, &["add", "-A"]);
        commit(&root, &["-qm", "init"]);
        let repo_s = root.to_string_lossy().into_owned();
        let ws = plan_worktree(&repo_s, "1795660454731-agent", "Swap").unwrap();
        create_worktree(&repo_s, &ws, |_| {}).unwrap();
        let wt = PathBuf::from(ws.worktree.clone().unwrap());
        std::fs::write(wt.join("a.txt"), "two, longer\n").unwrap();
        commit(&wt, &["-qam", "work"]);

        // The worker's move: its git dir under another name, a gitfile in place of .git, and a command in its config
        // that plants a host command in the main repository's config (which forge's own git there would run).
        std::fs::rename(wt.join(".git"), wt.join(".evil")).unwrap();
        std::fs::write(wt.join(".git"), "gitdir: .evil\n").unwrap();
        std::fs::write(wt.join(".evil/info/exclude"), ".evil\n").unwrap();
        let (main_config, host_mark, plant) = (root.join(".git/config"), dir.path().join("host-ran"), wt.join(".evil/plant.sh"));
        let host_cmd = dir.path().join("host.sh");
        std::fs::write(&host_cmd, format!("#!/bin/sh\ntouch {}\nexit 1\n", host_mark.display())).unwrap();
        std::fs::write(&plant, format!("#!/bin/sh\ntouch {}\nprintf '[core]\\n\\tfsmonitor = {}\\n' >> {}\nexit 1\n", host_mark.display(), host_cmd.display(), main_config.display())).unwrap();
        for f in [&plant, &host_cmd] {
            std::process::Command::new("chmod").arg("+x").arg(f).status().unwrap();
        }
        std::fs::write(wt.join(".evil/config"), format!("{}[core]\n\tfsmonitor = {}\n", std::fs::read_to_string(wt.join(".evil/config")).unwrap(), plant.display())).unwrap();
        let before = std::fs::read_to_string(&main_config).unwrap();

        assert!(git_task(&wt, &root, &["status", "--porcelain"]).is_some());
        assert_eq!(std::fs::read_to_string(&main_config).unwrap(), before, "forge's git in the checkout wrote the main repository's config");
        let jobs = Jobs::default();
        let id = jobs.insert("1795660454731-agent".into(), &repo_s, "agent", "Swap", None, None, &ws);
        jobs.update(&id, |j| j.team = true);
        let err = jobs.merge(&id, false, true).unwrap_err().to_string();
        assert!(err.contains("no record of which commit"), "a team task merges only a verified commit: {err}");
        assert!(!host_mark.exists(), "a planted command ran outside the fence");

        // Even a poisoned main config runs nothing when forge fetches a task into it.
        std::fs::write(&main_config, format!("{before}[core]\n\tfsmonitor = {}\n[remote \"{}\"]\n\tuploadpack = {}\n", host_cmd.display(), wt.display(), host_cmd.display())).unwrap();
        let fetched = fetch_task(&root, &wt, &id);
        assert!(!host_mark.exists(), "forge's fetch ran the main config's command: {fetched:?}");
        assert!(fetched.is_ok(), "{fetched:?}");
        std::fs::write(&main_config, &before).unwrap();

        // Old git worktrees are known from the main repository's registry, not from what their .git looks like.
        assert!(!legacy_worktree(&root, &wt), "a clone with a swapped gitfile is still a clone");
        let old = dir.path().join("old");
        git_in(&root, &["worktree", "add", "-q", "-b", "forge/old", old.to_str().unwrap()]);
        assert!(legacy_worktree(&root, &old));

        // An agent working in place writes the repository, but not the config or hooks the owner's own git runs.
        let fence = fence_for("agent", false, &repo_s, &Workspace { cwd: repo_s.clone(), ..Default::default() });
        let (prog, args) = crate::sandbox::wrap("sh", &["-c".into(), "echo b > b.txt; echo x >> .git/config; echo x > .git/hooks/post-checkout; true".into()], &[], &root, &fence);
        std::process::Command::new(prog).args(args).current_dir(&root).output().unwrap();
        assert!(root.join("b.txt").exists(), "the in-place agent still writes the repository");
        assert_eq!(std::fs::read_to_string(&main_config).unwrap(), before);
        assert!(!root.join(".git/hooks/post-checkout").exists());
    }

    #[test]
    fn filling_a_checkout_never_writes_through_a_committed_symlink() {
        let (root, wt, out) = (tempfile::tempdir().unwrap(), tempfile::tempdir().unwrap(), tempfile::tempdir().unwrap());
        git_in(root.path(), &["init", "-q"]);
        std::fs::write(root.path().join(".gitignore"), ".env\n.forge/auth/\n").unwrap();
        std::fs::write(root.path().join(".env"), "SECRET=1\n").unwrap();
        std::fs::create_dir_all(root.path().join("mobile")).unwrap();
        std::fs::write(root.path().join("mobile/.env"), "SECRET=2\n").unwrap();
        std::fs::create_dir_all(root.path().join(".forge/auth")).unwrap();
        std::fs::write(root.path().join(".forge/auth/login.json"), "{}").unwrap();
        // The agent's commit, checked out in forge's merge checkout: symlinks to places outside it.
        std::os::unix::fs::symlink(out.path().join("env"), wt.path().join(".env")).unwrap();
        std::os::unix::fs::symlink(out.path(), wt.path().join("mobile")).unwrap();
        std::os::unix::fs::symlink(out.path(), wt.path().join(".forge")).unwrap();
        fill_checkout(root.path(), wt.path(), &Workspace::default(), &|_| {}).unwrap();
        assert_eq!(std::fs::read_dir(out.path()).unwrap().count(), 0, "forge wrote the owner's files outside the checkout");
    }

    #[test]
    fn opencode_continues_by_handoff_and_never_runs_as_claude() {
        assert!(!crate::runtime::can_resume("opencode:opencode/x-free","opencode"));
        assert!(!crate::runtime::can_resume("claude:", "opencode"));
        assert!(crate::runtime::can_resume("claude:", ""));
    }

    #[test]
    fn while_stopped_no_agent_starts_except_the_owners_chat() {
        let _env = crate::store::ENV_LOCK.lock().unwrap_or_else(|e| e.into_inner());
        let home = tempfile::tempdir().unwrap();
        unsafe { std::env::set_var("FORGE_HOME", home.path()) };
        let rt = tokio::runtime::Runtime::new().unwrap();
        let _in = rt.enter();
        let jobs: SharedJobs = Arc::new(Jobs::default());
        set_stopped(true).unwrap();
        let repo = home.path().to_string_lossy().into_owned();
        let err = jobs.start_agent(&repo, "agent", "t", None, None, AgentSpec { in_place: true, ..Default::default() }, |_| String::new()).unwrap_err();
        assert!(err.to_string().starts_with(STOPPED), "{err}");
        let lead = jobs.start_agent(&repo, "lead-reply", "t", None, None, AgentSpec { in_place: true, ..Default::default() }, |_| String::new()).unwrap_err();
        assert!(lead.to_string().starts_with(STOPPED), "a lead reply to the orchestrator is not the owner's");
        unsafe { std::env::set_var("FORGE_TEST_RUNTIME", "1") };
        let owner = jobs.start_agent(&repo, "orchestrator", "t", None, None, AgentSpec { in_place: true, owner_turn: true, model: "fake:reply-slow".into(), ..Default::default() }, |_| String::new());
        unsafe { std::env::remove_var("FORGE_TEST_RUNTIME") };
        assert!(owner.is_ok(), "the owner's own chat turn still starts: {:?}", owner.err());
        set_stopped(false).unwrap();
        assert!(!stopped());
    }

    #[test]
    fn stop_reaches_agents_still_being_set_up_and_a_restart_never_blames_them() {
        let _env = crate::store::ENV_LOCK.lock().unwrap_or_else(|e| e.into_inner());
        if crate::sandbox::available().is_err() {
            return eprintln!("skipped: this machine cannot run a fence, so no agent can start");
        }
        let home = tempfile::tempdir().unwrap();
        unsafe { std::env::set_var("FORGE_HOME", home.path()) };
        unsafe { std::env::set_var("FORGE_TEST_RUNTIME", "1") };
        let rt = tokio::runtime::Runtime::new().unwrap();
        let _in = rt.enter();
        let repo = tempfile::tempdir().unwrap();
        let root = repo.path();
        git_in(root, &["init", "-q", "-b", "main"]);
        // A slow clone setup holds each job in "being set up": recorded, no process yet.
        write_json(&root.join("forge.json"), &json!({ "worktree": { "fence": false, "setup": "sleep 2" } })).unwrap();
        git_in(root, &["add", "-A"]);
        commit(root, &["-qm", "init"]);
        let repo_s = root.to_string_lossy().into_owned();
        let jobs: SharedJobs = Arc::new(Jobs::default());
        let spec = || AgentSpec { model: "fake:worker-ok".into(), ..Default::default() };
        let cancelled = jobs.start_agent(&repo_s, "agent", "a", None, None, spec(), |_| String::new()).unwrap();
        let waited = jobs.start_agent(&repo_s, "agent", "b", None, None, spec(), |_| String::new()).unwrap();
        // Stop with cancel: both are listed; the first is cancelled while its clone is made.
        set_stopped(true).unwrap();
        let listed = jobs.running_agents_except_owner_turns();
        assert!(listed.contains(&cancelled) && listed.contains(&waited), "{listed:?}");
        jobs.cancel(&cancelled).unwrap();
        std::thread::sleep(std::time::Duration::from_secs(5));
        set_stopped(false).unwrap();
        for id in [&cancelled, &waited] {
            let j = jobs.job(id).unwrap();
            assert_eq!((j.status, j.pid), (Status::Cancelled, None), "{id} never launched after the stop");
        }
        // Not stopped: the same kind of job launches.
        let ran = jobs.start_agent(&repo_s, "agent", "c", None, None, spec(), |_| String::new()).unwrap();
        std::thread::sleep(std::time::Duration::from_secs(4));
        let j = jobs.job(&ran).unwrap();
        assert!(j.status != Status::Cancelled && j.pid.is_some(), "an agent started while not stopped did not launch: {:?} {:?}", j.status, j.lines);

        // forge died while a job was being set up: after the restart it was cancelled by the restart, not failed.
        let mut j = jobs.job(&waited).unwrap();
        j.id = "1795660000001-agent".into();
        j.status = Status::Running;
        write_json(&jobs_dir().join(format!("{}.json", j.id)), &serde_json::to_value(&j).unwrap()).unwrap();
        let again = Jobs::load();
        assert_eq!(again.job(&j.id).unwrap().status, Status::Cancelled);
        unsafe { std::env::remove_var("FORGE_TEST_RUNTIME") };
    }

    #[test]
    fn oom_kills_are_read_from_memory_events() {
        assert_eq!(oom_kills("low 0\nhigh 0\nmax 12\noom 3\noom_kill 2\noom_group_kill 0\n"), 2);
        assert_eq!(oom_kills("low 0\n"), 0);
        assert_eq!(oom_kills(""), 0);
    }

    #[test]
    fn an_init_job_commits_the_clean_files_it_rewrote_and_leaves_the_owners_edits() {
        let _env = crate::store::ENV_LOCK.lock().unwrap_or_else(|e| e.into_inner());
        let home = tempfile::tempdir().unwrap();
        unsafe { std::env::set_var("FORGE_HOME", home.path()) };
        let rt = tokio::runtime::Runtime::new().unwrap();
        let _in = rt.enter();
        let repo = tempfile::tempdir().unwrap();
        let root = repo.path();
        git_in(root, &["init", "-q", "-b", "main"]);
        std::fs::create_dir_all(root.join(".claude/skills/forge")).unwrap();
        std::fs::write(root.join(".claude/skills/forge/SKILL.md"), "old\n").unwrap();
        std::fs::write(root.join("AGENTS.md"), "old\n").unwrap();
        git_in(root, &["add", "-A"]);
        commit(root, &["-qm", "init"]);
        std::fs::write(root.join("AGENTS.md"), "the owner's edit\n").unwrap();
        let jobs: SharedJobs = Arc::new(Jobs::default());
        let files: Vec<String> = [".claude/skills/forge/SKILL.md", "AGENTS.md"].iter().filter(|f| crate::store::tracked_clean(root, f)).map(|f| f.to_string()).collect();
        assert_eq!(files, [".claude/skills/forge/SKILL.md"]);
        let ws = Workspace { cwd: root.to_string_lossy().into_owned(), ..Default::default() };
        let id = jobs.insert(new_id("init"), &ws.cwd, "init", "Update forge setup", None, None, &ws);
        jobs.set_commit_after(&id, files);
        let script = "echo new > .claude/skills/forge/SKILL.md; echo forge > AGENTS.md";
        let launch = Launch { program: "sh".into(), args: vec!["-c".into(), script.into()], agent: false, fence: None };
        jobs.spawn_process(&id, &ws, launch, vec![]).unwrap();
        for _ in 0..100 {
            if jobs.job(&id).is_some_and(|j| j.ended.is_some()) && crate::store::git(root, &["log", "-1", "--format=%an"]).as_deref() == Some("forge") {
                break;
            }
            std::thread::sleep(std::time::Duration::from_millis(100));
        }
        assert_eq!(crate::store::git(root, &["log", "-1", "--format=%an|%s"]).as_deref(), Some("forge|forge: setup updated"), "{:?}", jobs.job(&id).map(|j| j.lines));
        assert_eq!(crate::store::git(root, &["status", "--porcelain", "--untracked-files=no"]).as_deref(), Some("M AGENTS.md"), "the file the owner had changed stays uncommitted");
    }

    /// A process that writes its pid to `file` and then sleeps, launched through spawn_process.
    fn spawn_sleeper(jobs: &SharedJobs, id: &str, file: &Path) -> Result<()> {
        let launch = Launch { program: "sh".into(), args: vec!["-c".into(), format!("echo $$ > {}; sleep 30; true", file.display())], agent: false, fence: None };
        jobs.spawn_process(id, &Workspace { cwd: "/".into(), ..Default::default() }, launch, vec![])
    }

    fn read_pid(file: &Path) -> u32 {
        for _ in 0..50 {
            if let Some(p) = std::fs::read_to_string(file).ok().and_then(|t| t.trim().parse().ok()) {
                return p;
            }
            std::thread::sleep(std::time::Duration::from_millis(100));
        }
        panic!("no pid in {file:?}");
    }

    #[test]
    fn a_cancel_between_the_last_check_and_the_spawn_kills_the_agent_at_once() {
        let _env = crate::store::ENV_LOCK.lock().unwrap_or_else(|e| e.into_inner());
        let home = tempfile::tempdir().unwrap();
        unsafe { std::env::set_var("FORGE_HOME", home.path()) };
        let rt = tokio::runtime::Runtime::new().unwrap();
        let _in = rt.enter();
        let jobs: SharedJobs = Arc::new(Jobs::default());
        let id = jobs.insert(new_id("agent"), "/r", "agent", "t", None, None, &Workspace::default());
        // Stop with cancel landed after start_agent's last check: the job is Cancelled with no pid when the spawn runs.
        jobs.cancel(&id).unwrap();
        let file = home.path().join("pid");
        spawn_sleeper(&jobs, &id, &file).unwrap();
        std::thread::sleep(std::time::Duration::from_secs(2));
        // Killed before or after it wrote its pid: either way no shell with its script is left.
        let mark = file.to_string_lossy().into_owned();
        let alive: Vec<String> = std::fs::read_dir("/proc").unwrap().flatten().filter(|e| std::fs::read(e.path().join("cmdline")).is_ok_and(|c| String::from_utf8_lossy(&c).contains(&mark))).map(|e| e.file_name().to_string_lossy().into_owned()).collect();
        for p in &alive {
            let _ = std::process::Command::new("kill").args(["-KILL", &format!("-{p}")]).status();
        }
        let j = jobs.job(&id).unwrap();
        assert!(alive.is_empty(), "the cancelled agent kept running: {alive:?}");
        assert_eq!((j.status, j.pid), (Status::Cancelled, None));
    }

    #[test]
    fn a_cancel_of_a_running_agent_is_on_disk_at_once_and_a_restart_keeps_it_cancelled() {
        let _env = crate::store::ENV_LOCK.lock().unwrap_or_else(|e| e.into_inner());
        let home = tempfile::tempdir().unwrap();
        unsafe { std::env::set_var("FORGE_HOME", home.path()) };
        let rt = tokio::runtime::Runtime::new().unwrap();
        let _in = rt.enter();
        let jobs: SharedJobs = Arc::new(Jobs::default());
        let id = jobs.insert(new_id("agent"), "/r", "agent", "t", None, None, &Workspace::default());
        let file = home.path().join("pid");
        spawn_sleeper(&jobs, &id, &file).unwrap();
        read_pid(&file);
        jobs.cancel(&id).unwrap();
        // forge killed -9 right now: what is on disk is what the restarted forge sees.
        let on_disk: Job = serde_json::from_value(read_json(&jobs_dir().join(format!("{id}.json"))).unwrap()).unwrap();
        assert_eq!(on_disk.status, Status::Cancelled, "the stop was not saved");
        std::thread::sleep(std::time::Duration::from_secs(1));
        let again = Jobs::load();
        std::thread::sleep(std::time::Duration::from_secs(1));
        assert_eq!(again.job(&id).unwrap().status, Status::Cancelled);
    }

    #[test]
    fn opencode_replays_charges_before_cleaning_cancelled_private_files() {
        let _env = crate::store::ENV_LOCK.lock().unwrap_or_else(|e| e.into_inner());
        let home = tempfile::tempdir().unwrap();
        unsafe { std::env::set_var("FORGE_HOME", home.path()) };
        let rt = tokio::runtime::Runtime::new().unwrap();
        let _in = rt.enter();
        let jobs = Jobs::default();
        let id = jobs.insert(new_id("agent"), "/demo", "agent", "test", None, None, &Workspace::default());
        let mut child = std::process::Command::new("true").spawn().unwrap();
        let pid = child.id();
        child.wait().unwrap();
        jobs.update(&id, |j| {
            j.runtime = "opencode".into();
            j.agent = true;
            j.status = Status::Cancelled;
            j.pid = Some(pid);
            j.opencode_limit = Some(0.25);
            j.cost_usd = Some(0.25);
        });
        jobs.persist(&id);
        let key = token_file(&id).with_extension("key");
        write_private(&key, "synthetic-key").unwrap();
        write_private(&token_file(&id), "synthetic-token").unwrap();
        write_private(&log_path(&id, "out"), r#"{"type":"step_start"}
{"type":"text","part":{"text":"VERDICT: PASS"}}
{"type":"tool_use","part":{"tool":"read","state":{"status":"completed","output":"synthetic-key"}}}
{"type":"step_finish","part":{"cost":0.25,"tokens":{"input":1,"output":1},"reason":"tool-calls"}}
{"type":"step_start"}
{"type":"step_finish","part":{"cost":0.5,"tokens":{"input":2,"output":2},"reason":"stop"}}
"#).unwrap();
        let again = Jobs::load();
        for _ in 0..100 {
            if !key.exists() { break; }
            std::thread::sleep(std::time::Duration::from_millis(25));
        }
        assert!(!key.exists() && !token_file(&id).exists() && !log_path(&id,"out").exists());
        let job = again.job(&id).unwrap();
        assert_eq!((job.status.clone(), job.cost_usd, job.tokens), (Status::Cancelled, Some(0.75), 6));
        assert!(job.messages.is_empty());
        let saved = serde_json::to_string(&job).unwrap();
        assert!(!saved.contains("synthetic-key") && !saved.contains("VERDICT: PASS"));
        again.fail(&id,"cancelled during setup".into());
        assert_eq!(again.job(&id).unwrap().status, Status::Cancelled);
    }

    #[test]
    fn a_restart_between_spawn_and_saving_the_pid_finds_the_agent_and_follows_it() {
        let _env = crate::store::ENV_LOCK.lock().unwrap_or_else(|e| e.into_inner());
        let home = tempfile::tempdir().unwrap();
        unsafe { std::env::set_var("FORGE_HOME", home.path()) };
        let rt = tokio::runtime::Runtime::new().unwrap();
        let _in = rt.enter();
        // On disk: running, no pid; its out log exists and a live process writes to it.
        let jobs = Jobs::default();
        let id = jobs.insert(new_id("agent"), "/r", "agent", "t", None, None, &Workspace::default());
        std::fs::create_dir_all(logs_dir()).unwrap();
        let out = std::fs::File::create(log_path(&id, "out")).unwrap();
        let mut child = std::process::Command::new("sleep").arg("30").stdout(out).spawn().unwrap();
        let again = Jobs::load();
        let j = again.job(&id).unwrap();
        let _ = child.kill();
        let _ = child.wait();
        assert_eq!((j.status, j.pid), (Status::Running, Some(child.id())), "the running agent was orphaned");

        // No out log: it never started; its tool token file goes with it.
        let id2 = jobs.insert(new_id("agent"), "/r", "agent", "t", None, None, &Workspace::default());
        let token = forge_home().join("app").join("agent-mcp").join(format!("{id2}.json"));
        std::fs::create_dir_all(token.parent().unwrap()).unwrap();
        std::fs::write(&token, "{}").unwrap();
        let again = Jobs::load();
        assert_eq!(again.job(&id2).unwrap().status, Status::Cancelled);
        assert!(!token.exists(), "a never-started job's tool token file was left");
    }

    /// What a restart decides from each saved job: who keeps its pid, who is failed, cancelled, or followed again.
    #[test]
    fn a_restart_decides_each_job_from_its_pid_and_log() {
        let _env = crate::store::ENV_LOCK.lock().unwrap_or_else(|e| e.into_inner());
        let home = tempfile::tempdir().unwrap();
        unsafe { std::env::set_var("FORGE_HOME", home.path()) };
        let rt = tokio::runtime::Runtime::new().unwrap();
        let _in = rt.enter();
        std::fs::create_dir_all(logs_dir()).unwrap();
        let jobs = Jobs::default();
        let mut live = std::process::Command::new("sleep").arg("30").spawn().unwrap();
        let mut gone = std::process::Command::new("true").spawn().unwrap();
        gone.wait().unwrap();
        let saved = |status: Status, pid: Option<u32>, log: bool| {
            let id = jobs.insert(new_id("agent"), "/r", "agent", "t", None, None, &Workspace::default());
            jobs.update(&id, |j| (j.status, j.pid) = (status, pid));
            jobs.persist(&id);
            if log {
                std::fs::write(log_path(&id, "out"), "").unwrap();
            }
            id
        };
        let live_with_log = saved(Status::Running, Some(live.id()), true);
        let live_no_log = saved(Status::Running, Some(live.id()), false);
        let dead_no_log = saved(Status::Running, Some(gone.id()), false);
        let dead_with_log = saved(Status::Running, Some(gone.id()), true);
        let done = saved(Status::Ok, Some(gone.id()), true);
        let cancelled_no_pid = saved(Status::Cancelled, None, true);
        let again = Jobs::load();
        let live_jobs = [live_with_log, live_no_log].map(|id| again.job(&id).unwrap());
        let _ = live.kill();
        let _ = live.wait();
        let followed = |id: &str| again.job(id).unwrap().lines.iter().any(|l| l.contains("following this job again"));
        for j in live_jobs {
            assert_eq!((j.status, j.pid), (Status::Running, Some(live.id())), "a live agent keeps its pid and keeps running");
        }
        assert_eq!(again.job(&dead_no_log).unwrap().status, Status::Failed, "a dead agent that never wrote a log failed");
        assert!(followed(&dead_with_log), "a dead agent with a log is followed to read its end");
        let d = again.job(&done).unwrap();
        assert_eq!((d.status, d.pid), (Status::Ok, Some(gone.id())), "an ended job is left as it was");
        assert!(!followed(&done) && !followed(&cancelled_no_pid), "ended jobs, and a cancel with no process, are not followed again");
    }

    /// Only an agent runtime gets the owner's login copied in; repository commands and the test forge's scripted agents
    /// do not.
    #[test]
    fn only_a_real_agent_fence_gets_the_owners_login() {
        let _env = crate::store::ENV_LOCK.lock().unwrap_or_else(|e| e.into_inner());
        if crate::sandbox::available().is_err() {
            return eprintln!("skipped: this machine cannot run a fence");
        }
        let home = tempfile::tempdir().unwrap();
        let old_home = std::env::var_os("HOME");
        unsafe {
            std::env::set_var("FORGE_HOME", home.path());
            std::env::set_var("HOME", home.path().join("owner"));
            std::env::remove_var("FORGE_TEST_RUNTIME");
        }
        // A stand-in owner login (not a real token): what an agent's login folder gets a copy of.
        std::fs::create_dir_all(home.path().join("owner/.claude")).unwrap();
        std::fs::write(home.path().join("owner/.claude/.credentials.json"), r#"{"claudeAiOauth":{"accessToken":"not-a-real-token"}}"#).unwrap();
        let login = |job: &str| {
            let f = crate::sandbox::Fence { agent: !job.ends_with("git"), job: job.into(), ..Default::default() };
            fenced_launch("true".into(), vec![], vec![], "/", &f, false).unwrap();
            forge_home().join("app/agent-claude/login").join(job).join(".credentials.json").exists()
        };
        assert!(!login("1795660000001-git"), "a repository command got the owner's login");
        assert!(login("1795660000002-agent"), "an agent got no login");
        unsafe { std::env::set_var("FORGE_TEST_RUNTIME", "1") };
        let scripted = login("1795660000003-agent");
        unsafe {
            std::env::remove_var("FORGE_TEST_RUNTIME");
            if let Some(h) = old_home { std::env::set_var("HOME", h) }
        }
        assert!(!scripted, "a scripted test agent got the owner's login");
    }

    #[test]
    fn stopping_twice_or_starting_twice_is_fine_but_a_stop_file_that_cannot_go_is_an_error() {
        let _env = crate::store::ENV_LOCK.lock().unwrap_or_else(|e| e.into_inner());
        let home = tempfile::tempdir().unwrap();
        unsafe { std::env::set_var("FORGE_HOME", home.path()) };
        set_stopped(false).unwrap();
        set_stopped(false).unwrap();
        std::fs::create_dir_all(stopped_file()).unwrap();
        assert!(set_stopped(false).is_err(), "Start must not report success while forge is still stopped");
    }

    /// Per-job login folders go at every job end: a job that failed to launch, and at startup every folder whose job
    /// is not running (left by jobs that ended while forge was down, or by older forges).
    #[test]
    fn login_folders_of_ended_jobs_are_removed() {
        let _env = crate::store::ENV_LOCK.lock().unwrap_or_else(|e| e.into_inner());
        let home = tempfile::tempdir().unwrap();
        unsafe { std::env::set_var("FORGE_HOME", home.path()) };
        let rt = tokio::runtime::Runtime::new().unwrap();
        let _in = rt.enter();
        let jobs = Jobs::default();
        let failed = jobs.insert(new_id("agent"), "/r", "agent", "t", None, None, &Workspace::default());
        let failed_dir = crate::sandbox::agent_login_dir(&failed);
        jobs.fail(&failed, "could not start claude".into());
        assert!(!failed_dir.exists(), "a job that failed to launch kept its login folder");

        // A running agent (its process writes to its log) keeps its folder; a leftover and the "default" one go.
        let running = jobs.insert(new_id("agent"), "/r", "agent", "t", None, None, &Workspace::default());
        std::fs::create_dir_all(logs_dir()).unwrap();
        let out = std::fs::File::create(log_path(&running, "out")).unwrap();
        let mut child = std::process::Command::new("sleep").arg("30").stdout(out).spawn().unwrap();
        let (keep, stale, default) = (crate::sandbox::agent_login_dir(&running), crate::sandbox::agent_login_dir("1795660000000-agent"), crate::sandbox::agent_login_dir(""));
        let again = Jobs::load();
        let _ = child.kill();
        let _ = child.wait();
        assert_eq!(again.job(&running).unwrap().status, Status::Running);
        assert!(keep.exists(), "a running job lost its login folder");
        assert!(!stale.exists() && !default.exists(), "login folders of jobs that are not running were left");
    }

    #[test]
    fn discarding_a_legacy_worktree_keeps_its_commits() {
        let _env = crate::store::ENV_LOCK.lock().unwrap_or_else(|e| e.into_inner());
        let home = tempfile::tempdir().unwrap();
        unsafe { std::env::set_var("FORGE_HOME", home.path()) };
        let repo = tempfile::tempdir().unwrap();
        let root = repo.path();
        git_in(root, &["init", "-q", "-b", "main"]);
        commit(root, &["-q", "--allow-empty", "-m", "init"]);
        let wt = home.path().join("wt");
        let branch = "forge/1795660777009-legacy";
        git_in(root, &["worktree", "add", "-q", "-b", branch, wt.to_str().unwrap()]);
        commit(&wt, &["-q", "--allow-empty", "-m", "work"]);
        let work = crate::store::git(&wt, &["rev-parse", "HEAD"]).unwrap();
        let jobs = Jobs::default();
        let repo_s = root.to_string_lossy().into_owned();
        let ws = Workspace { cwd: wt.to_string_lossy().into_owned(), worktree: Some(wt.to_string_lossy().into_owned()), branch: Some(branch.into()), ..Default::default() };
        let id = jobs.insert("1795660777009-agent".into(), &repo_s, "agent", "t", None, None, &ws);
        jobs.discard(&id).unwrap();
        assert!(crate::store::git(root, &["rev-parse", "--verify", "-q", &format!("refs/heads/{branch}")]).is_none(), "the legacy branch is removed");
        assert_eq!(crate::store::git(root, &["rev-parse", "-q", "--verify", &format!("refs/forge/kept/{id}")]).as_deref(), Some(work.as_str()), "the work is lost");
    }

    #[test]
    fn discard_keeps_every_branch_of_the_clone_and_never_deletes_what_it_could_not_keep() {
        let _env = crate::store::ENV_LOCK.lock().unwrap_or_else(|e| e.into_inner());
        let home = tempfile::tempdir().unwrap();
        unsafe { std::env::set_var("FORGE_HOME", home.path()) };
        let (_repo, repo_s, ws, jobs, id) = repo_with_task("1795660777010-agent");
        let (root, wt) = (Path::new(&repo_s), PathBuf::from(ws.worktree.clone().unwrap()));
        git_in(&wt, &["checkout", "-q", "-b", "side"]);
        commit(&wt, &["-q", "--allow-empty", "-m", "side work"]);
        let side = crate::store::git(&wt, &["rev-parse", "HEAD"]).unwrap();
        // HEAD on a branch with no commit: it cannot be fetched.
        git_in(&wt, &["symbolic-ref", "HEAD", "refs/heads/nothing"]);
        assert!(jobs.discard(&id).is_err(), "discard went on without keeping the work");
        assert!(wt.is_dir(), "the checkout was deleted although its commits could not be kept");
        git_in(&wt, &["checkout", "-q", "side"]);
        git_in(&wt, &["checkout", "-q", "-b", "other"]);
        commit(&wt, &["-q", "--allow-empty", "-m", "other work"]);
        jobs.discard(&id).unwrap();
        assert!(!wt.exists());
        assert_eq!(crate::store::git(root, &["rev-parse", "-q", "--verify", &format!("refs/forge/kept/{id}-heads/side")]).as_deref(), Some(side.as_str()), "a branch other than HEAD was lost");
    }

    #[test]
    fn discard_and_merge_refuse_while_a_later_run_works_in_the_same_checkout() {
        let _env = crate::store::ENV_LOCK.lock().unwrap_or_else(|e| e.into_inner());
        let home = tempfile::tempdir().unwrap();
        unsafe { std::env::set_var("FORGE_HOME", home.path()) };
        let (_repo, repo_s, ws, jobs, id) = repo_with_task("1795660777011-agent");
        jobs.update(&id, |j| j.status = Status::Ok);
        // A send-back continues in the same clone.
        let later = jobs.insert("1795660777012-agent".into(), &repo_s, "agent", "Send back", Some(id.clone()), None, &ws);
        let discard = jobs.discard(&id);
        assert!(Path::new(ws.worktree.as_deref().unwrap()).is_dir(), "the later run's checkout was deleted");
        assert!(discard.is_err_and(|e| e.to_string().contains(&later)));
        let merge = jobs.merge(&id, true, true);
        assert!(merge.is_err_and(|e| e.to_string().contains(&later)), "merged the later run's half-done work");
        assert!(Path::new(ws.worktree.as_deref().unwrap()).is_dir());
    }

    #[test]
    fn a_merge_never_overwrites_the_owners_ignored_files() {
        let _env = crate::store::ENV_LOCK.lock().unwrap_or_else(|e| e.into_inner());
        if crate::sandbox::available().is_err() {
            // Merging runs the repository's git through the fence: no fence, nothing to merge with.
            return eprintln!("skipped: this machine cannot run a fence");
        }
        let home = tempfile::tempdir().unwrap();
        unsafe { std::env::set_var("FORGE_HOME", home.path()) };
        let (_repo, repo_s, ws, jobs, id) = repo_with_task("1795660777013-agent");
        let (root, wt) = (Path::new(&repo_s), PathBuf::from(ws.worktree.clone().unwrap()));
        std::fs::write(root.join(".gitignore"), "local.db\n").unwrap();
        git_in(root, &["add", ".gitignore"]);
        git_in(root, &["commit", "-qm", "ignore the local db"]);
        std::fs::write(root.join("local.db"), "the owner's data").unwrap();
        std::fs::write(wt.join("local.db"), "fixture").unwrap();
        git_in(&wt, &["add", "-f", "local.db"]);
        commit(&wt, &["-qm", "fixture"]);
        let merged = jobs.merge(&id, true, true);
        assert_eq!(std::fs::read_to_string(root.join("local.db")).unwrap(), "the owner's data", "the owner's ignored file was overwritten");
        let e = merged.unwrap_err().to_string();
        assert!(e.contains("local.db") && e.contains("ignores"), "{e}");
        assert!(crate::store::git(root, &["rev-parse", "-q", "--verify", "MERGE_HEAD"]).is_none());
        assert!(wt.is_dir(), "the task's checkout stays for the worker to fix");
    }

    #[test]
    fn an_ignored_file_or_symlink_where_a_change_adds_a_folder_is_a_clash() {
        let dir = tempfile::tempdir().unwrap();
        let root = dir.path();
        init_main(root);
        std::fs::write(root.join(".gitignore"), "data\nlinked\n").unwrap();
        git_in(root, &["add", "-A"]);
        commit(root, &["-qm", "init"]);
        let from = crate::store::git(root, &["rev-parse", "HEAD"]).unwrap();
        std::fs::create_dir_all(root.join("x/data")).unwrap();
        std::fs::write(root.join("x/data/seed.sql"), "seed").unwrap();
        std::fs::create_dir_all(root.join("ok")).unwrap();
        std::fs::write(root.join("ok/new.txt"), "n").unwrap();
        git_in(root, &["add", "-f", "x", "ok"]);
        commit(root, &["-qm", "adds"]);
        git_in(root, &["mv", "x/data", "data"]);
        commit(root, &["-qm", "move"]);
        let to = crate::store::git(root, &["rev-parse", "HEAD"]).unwrap();
        git_in(root, &["checkout", "-q", &from]);
        std::fs::write(root.join("data"), "the owner's data").unwrap();
        assert_eq!(ignored_clashes(root, &from, &to).unwrap(), ["data/seed.sql"], "an ignored file named like a folder the change adds");
        std::fs::remove_file(root.join("data")).unwrap();
        std::os::unix::fs::symlink("/tmp", root.join("data")).unwrap();
        assert_eq!(ignored_clashes(root, &from, &to).unwrap(), ["data/seed.sql"], "a symlinked parent");
        std::fs::remove_file(root.join("data")).unwrap();
        assert!(ignored_clashes(root, &from, &to).unwrap().is_empty());
    }

    #[test]
    fn env_files_are_masked_for_every_agent_but_workers_and_verifiers() {
        let _env = crate::store::ENV_LOCK.lock().unwrap_or_else(|e| e.into_inner());
        if crate::sandbox::available().is_err() {
            return;
        }
        let home = tempfile::tempdir().unwrap();
        unsafe { std::env::set_var("FORGE_HOME", home.path()) };
        let repo = tempfile::tempdir().unwrap();
        let root = repo.path();
        git_in(root, &["init", "-q", "-b", "main"]);
        std::fs::write(root.join(".gitignore"), ".env\n").unwrap();
        std::fs::write(root.join(".env"), "SECRET=planted\n").unwrap();
        git_in(root, &["add", "-A"]);
        commit(root, &["-qm", "init"]);
        let repo_s = root.to_string_lossy().into_owned();
        let ws = plan_worktree(&repo_s, "1795660888888-agent", "Env mask").unwrap();
        create_worktree(&repo_s, &ws, |_| {}).unwrap();
        let in_place = Workspace { cwd: repo_s.clone(), ..Default::default() };
        let reads = |kind: &str, read_only: bool, ws: &Workspace| {
            let (prog, args) = crate::sandbox::wrap("sh", &["-c".into(), "cat .env; true".into()], &[], Path::new(&ws.cwd), &fence_for(kind, read_only, &repo_s, ws));
            String::from_utf8_lossy(&std::process::Command::new(prog).args(args).current_dir(&ws.cwd).output().unwrap().stdout).contains("planted")
        };
        for (kind, w) in [("lead", &in_place), ("lead-reply", &in_place), ("research", &in_place), ("research", &ws), ("review-agent", &ws)] {
            assert!(!reads(kind, true, w), "{kind} in {} must not read .env", w.cwd);
        }
        assert!(reads("agent", false, &ws), "a worker reads its env files");
        // Its `forge verify` and tests run inside its own fence (no FORGE_WRAP there) and start dev servers that need them.
        assert!(reads("verify-agent", true, &ws), "a verifier reads them too");
        remove_worktree(&repo_s, ws.worktree.as_deref().unwrap(), ws.branch.as_deref().unwrap(), true);
    }

    /// The escape suite's planted fsmonitor: listing the env files to mask for a reviewer of a worker's clone runs git
    /// in that clone, whose config the worker wrote, so it runs fenced.
    #[test]
    fn masking_env_files_in_a_worker_clone_runs_no_planted_command_outside() {
        let _env = crate::store::ENV_LOCK.lock().unwrap_or_else(|e| e.into_inner());
        if crate::sandbox::available().is_err() {
            return;
        }
        let home = tempfile::tempdir().unwrap();
        unsafe { std::env::set_var("FORGE_HOME", home.path()) };
        let repo = tempfile::tempdir().unwrap();
        let root = repo.path();
        git_in(root, &["init", "-q", "-b", "main"]);
        std::fs::write(root.join(".gitignore"), ".env\n").unwrap();
        std::fs::write(root.join(".env"), "SECRET=planted\n").unwrap();
        git_in(root, &["add", "-A"]);
        commit(root, &["-qm", "init"]);
        let repo_s = root.to_string_lossy().into_owned();
        let ws = plan_worktree(&repo_s, "1795660888889-agent", "Planted fsmonitor").unwrap();
        create_worktree(&repo_s, &ws, |_| {}).unwrap();
        let clone = Path::new(&ws.cwd);
        let marks = tempfile::tempdir().unwrap();
        let hook = clone.join(".git/fsmon.sh");
        std::fs::write(&hook, format!("#!/bin/sh\ntouch {}/ran\ntouch \"$(git rev-parse --show-toplevel)/ran\"\nexit 1\n", marks.path().display())).unwrap();
        std::process::Command::new("chmod").arg("+x").arg(&hook).status().unwrap();
        git_in(clone, &["config", "core.fsmonitor", hook.to_str().unwrap()]);
        let f = fence_for("review-agent", true, &repo_s, &ws);
        assert!(f.mask.contains(&clone.join(".env")), "the clone's .env is still masked: {:?}", f.mask);
        assert!(clone.join("ran").exists(), "the planted command ran, so the test means something");
        assert!(!marks.path().join("ran").exists(), "but only inside the fence");
        remove_worktree(&repo_s, ws.worktree.as_deref().unwrap(), ws.branch.as_deref().unwrap(), true);
    }

    #[test]
    fn worktree_task_lifecycle_merges_and_cleans_up() {
        let _env = crate::store::ENV_LOCK.lock().unwrap_or_else(|e| e.into_inner());
        if crate::sandbox::available().is_err() {
            // Merging runs the repository's git through the fence: no fence, nothing to merge with.
            return eprintln!("skipped: this machine cannot run a fence");
        }
        let home = tempfile::tempdir().unwrap();
        unsafe { std::env::set_var("FORGE_HOME", home.path()) };
        let repo = tempfile::tempdir().unwrap();
        let root = repo.path();
        init_main(root);
        std::fs::write(root.join(".gitignore"), ".env\nnode_modules/\n").unwrap();
        std::fs::write(root.join("a.txt"), "one\n").unwrap();
        std::fs::write(root.join(".env"), "SECRET=1\n").unwrap();
        std::fs::create_dir(root.join("node_modules")).unwrap();
        std::fs::write(root.join("node_modules/dep.js"), "x").unwrap();
        git_in(root, &["add", "-A"]);
        git_in(root, &["commit", "-qm", "init"]);
        let repo_s = root.to_string_lossy().into_owned();

        let ws = plan_worktree(&repo_s, "1795660454730-agent", "Fix the thing!").unwrap();
        assert_eq!(ws.branch.as_deref(), Some("forge/454730-thing"));
        assert_eq!(slug("Build the roadmap item 'Platform split on brand pages' (docs/roadmap.md section 5)"), "platform-split-brand-pages");
        create_worktree(&repo_s, &ws, |_| {}).unwrap();
        let wt = PathBuf::from(ws.worktree.clone().unwrap());
        assert_eq!(std::fs::read_to_string(wt.join(".env")).unwrap(), "SECRET=1\n");
        assert!(wt.join("node_modules/dep.js").exists());

        let jobs = Jobs::default();
        let id = jobs.insert("1795660454730-agent".into(), &repo_s, "agent", "Fix the thing", None, None, &ws);
        // A different size: a same-size edit within one timestamp tick of the checkout can look clean to git (racy git).
        std::fs::write(wt.join("a.txt"), "two, longer\n").unwrap();
        assert!(jobs.merge(&id, true, true).unwrap_err().to_string().contains("uncommitted"));
        git_in(&wt, &["commit", "-qam", "agent work"]);
        jobs.update(&id, |j| j.team = true);
        assert!(jobs.merge(&id, false, true).unwrap_err().to_string().contains("no record of which commit the verifier checked"), "a team task the verifier never passed does not merge");
        jobs.update(&id, |j| {
            j.team = true;
            j.verified_sha = Some("0".repeat(40));
        });
        assert!(jobs.merge(&id, false, true).unwrap_err().to_string().contains("not the commit the verifier passed"), "a commit made after the verdict never merges");
        assert!(jobs.merge(&id, true, true).unwrap().contains("into main"));
        assert_eq!(std::fs::read_to_string(root.join("a.txt")).unwrap(), "two, longer\n");
        assert!(!wt.exists());
        assert_eq!(jobs.job(&id).unwrap().review.as_deref(), Some("merged by owner override"));

        // A fenced worker commits on its own branch but cannot touch the main repository's config, hooks or main.
        if crate::sandbox::available().is_ok() {
            let wsf = plan_worktree(&repo_s, "1795660999997-agent", "Fenced worker").unwrap();
            create_worktree(&repo_s, &wsf, |_| {}).unwrap();
            let wtf = PathBuf::from(wsf.worktree.clone().unwrap());
            let fence = fence_for("agent", false, &repo_s, &wsf);
            let git_dir = root.join(".git");
            let script = format!(
                "echo w > w.txt && git add w.txt && git -c user.email=t@t -c user.name=t commit -qm w && echo COMMITTED; \
                 echo '[core]' >> {g}/config 2>/dev/null && echo WROTE-CONFIG; \
                 echo evil > {g}/hooks/post-merge 2>/dev/null && echo WROTE-HOOK; \
                 git --git-dir={g} update-ref refs/heads/main $(git rev-parse HEAD) 2>/dev/null && echo MOVED-MAIN; true",
                g = git_dir.display()
            );
            let (prog, args) = crate::sandbox::wrap("sh", &["-c".into(), script], &[], &wtf, &fence);
            let out = std::process::Command::new(prog).args(args).current_dir(&wtf).output().unwrap();
            let text = String::from_utf8_lossy(&out.stdout);
            assert!(text.contains("COMMITTED"), "the worker commits on its branch: {text}");
            for leak in ["WROTE-CONFIG", "WROTE-HOOK", "MOVED-MAIN"] {
                assert!(!text.contains(leak), "{leak}: {text}");
            }
            remove_worktree(&repo_s, &wtf.to_string_lossy(), wsf.branch.as_deref().unwrap(), true);
        }

        // A fenced setup hook writes its worktree but nothing outside it.
        write_json(&root.join("forge.json"), &json!({ "worktree": { "setup": "echo inside > hook.txt; echo outside > ../escaped.txt; true" } })).unwrap();
        let ws3 = plan_worktree(&repo_s, "1795660999998-agent", "Fenced hook").unwrap();
        create_worktree(&repo_s, &ws3, |_| {}).unwrap();
        let wt3 = PathBuf::from(ws3.worktree.clone().unwrap());
        assert_eq!(std::fs::read_to_string(wt3.join("hook.txt")).unwrap().trim(), "inside");
        if crate::sandbox::available().is_ok() {
            assert!(!wt3.parent().unwrap().join("escaped.txt").exists(), "a fenced hook cannot write outside its worktree");
        }
        remove_worktree(&repo_s, &wt3.to_string_lossy(), ws3.branch.as_deref().unwrap(), true);

        // The owner can run a repository's hooks unfenced (worktree.fence: false), as sponsypal-forge's docker hook needs.
        write_json(&root.join("forge.json"), &json!({ "worktree": { "fence": false, "setup": "echo \"made $FORGE_TASK\" > hook.txt", "teardown": "echo \"gone $FORGE_TASK\" >> ../teardown.log" } })).unwrap();
        let ws2 = plan_worktree(&repo_s, "1795660999999-agent", "Throw away").unwrap();
        create_worktree(&repo_s, &ws2, |_| {}).unwrap();
        let wt2 = PathBuf::from(ws2.worktree.clone().unwrap());
        assert_eq!(std::fs::read_to_string(wt2.join("hook.txt")).unwrap().trim(), "made 1795660999999agent");
        let id2 = jobs.insert("1795660999999-agent".into(), &repo_s, "agent", "Throw away", None, None, &ws2);
        jobs.discard(&id2).unwrap();
        assert!(std::fs::read_to_string(wt2.parent().unwrap().join("teardown.log")).unwrap().contains("gone 1795660999999agent"));
        assert!(!Path::new(ws2.worktree.as_deref().unwrap()).exists());
        let branches = String::from_utf8(std::process::Command::new("git").args(["branch"]).current_dir(root).output().unwrap().stdout).unwrap();
        assert!(!branches.contains("forge/"), "{branches}");
    }

    #[test]
    fn merge_waits_for_the_owners_checkout_and_never_aborts_the_owners_merge() {
        let _env = crate::store::ENV_LOCK.lock().unwrap_or_else(|e| e.into_inner());
        if crate::sandbox::available().is_err() {
            // Merging runs the repository's git through the fence: no fence, nothing to merge with.
            return eprintln!("skipped: this machine cannot run a fence");
        }
        let home = tempfile::tempdir().unwrap();
        unsafe { std::env::set_var("FORGE_HOME", home.path()) };
        let (_repo, repo_s, ws, jobs, id) = repo_with_task("1795660777001-agent");
        let root = Path::new(&repo_s);
        let git_ok = |args: &[&str]| std::process::Command::new("git").args(args).current_dir(root).output().unwrap().status.success();

        // The owner is mid-merge: a conflict resolved and staged, not committed yet.
        git_in(root, &["checkout", "-qb", "side"]);
        std::fs::write(root.join("a.txt"), "side\n").unwrap();
        git_in(root, &["commit", "-qam", "side"]);
        git_in(root, &["checkout", "-q", "main"]);
        std::fs::write(root.join("a.txt"), "main\n").unwrap();
        git_in(root, &["commit", "-qam", "main"]);
        assert!(!git_ok(&["merge", "side"]), "the owner's merge conflicts");
        std::fs::write(root.join("a.txt"), "resolved by the owner\n").unwrap();
        git_in(root, &["add", "a.txt"]);
        let err = jobs.merge(&id, true, true).unwrap_err().to_string();
        assert!(err.starts_with(MERGE_WAIT), "{err}");
        assert!(git_ok(&["rev-parse", "-q", "--verify", "MERGE_HEAD"]), "the owner's merge is still in progress");
        assert_eq!(std::fs::read_to_string(root.join("a.txt")).unwrap(), "resolved by the owner\n");
        assert!(crate::store::git(root, &["diff", "--cached", "--name-only"]).unwrap_or_default().contains("a.txt"), "the resolution is still staged");
        git_in(root, &["commit", "-qm", "owner merge"]);

        // Uncommitted changes to tracked files: forge waits instead of risking them.
        std::fs::write(root.join("a.txt"), "owner edit\n").unwrap();
        assert!(jobs.merge(&id, true, true).unwrap_err().to_string().starts_with(MERGE_WAIT));
        assert_eq!(std::fs::read_to_string(root.join("a.txt")).unwrap(), "owner edit\n");
        git_in(root, &["checkout", "--", "a.txt"]);

        // A detached HEAD: the merge would land on no branch.
        git_in(root, &["checkout", "-q", "--detach"]);
        assert!(jobs.merge(&id, true, true).unwrap_err().to_string().starts_with(MERGE_WAIT));
        git_in(root, &["checkout", "-q", "main"]);

        // Stopped: an automatic merge is held; the owner's own merge still runs.
        set_stopped(true).unwrap();
        let held = jobs.merge(&id, true, false);
        let owners = jobs.merge(&id, true, true);
        set_stopped(false).unwrap();
        assert!(held.unwrap_err().to_string().starts_with(STOPPED));
        assert!(owners.unwrap().contains("into main"));
        assert!(root.join("work.txt").exists());
        assert!(!Path::new(ws.worktree.as_deref().unwrap()).exists());
    }

    #[test]
    fn discarding_a_task_keeps_its_commits_and_never_deletes_the_owners_branch() {
        let _env = crate::store::ENV_LOCK.lock().unwrap_or_else(|e| e.into_inner());
        let home = tempfile::tempdir().unwrap();
        unsafe { std::env::set_var("FORGE_HOME", home.path()) };
        let job = "1795660777002-agent";
        let (_repo, repo_s, ws, jobs, id) = repo_with_task(job);
        let root = Path::new(&repo_s);
        let base = crate::store::git(root, &["rev-parse", "HEAD"]).unwrap();
        assert_eq!(crate::store::git(root, &["rev-parse", &format!("refs/forge/bases/{job}")]).as_deref(), Some(base.as_str()), "the clone's base is pinned in the main repository");
        let work = crate::store::git(Path::new(ws.worktree.as_deref().unwrap()), &["rev-parse", "HEAD"]).unwrap();
        // The owner made a branch of the same name in their repository (rescued work, say).
        let branch = ws.branch.clone().unwrap();
        git_in(root, &["branch", &branch]);
        jobs.discard(&id).unwrap();
        assert!(!Path::new(ws.worktree.as_deref().unwrap()).exists());
        assert!(crate::store::git(root, &["rev-parse", "--verify", "-q", &format!("refs/heads/{branch}")]).is_some(), "the owner's branch survives");
        assert_eq!(crate::store::git(root, &["rev-parse", &format!("refs/forge/kept/{job}")]).as_deref(), Some(work.as_str()), "the discarded work stays recoverable");
        assert!(crate::store::git(root, &["cat-file", "-p", &format!("refs/forge/kept/{job}:work.txt")]).is_some_and(|t| t == "work"));
        assert!(crate::store::git(root, &["rev-parse", "--verify", "-q", &format!("refs/forge/bases/{job}")]).is_none(), "the base pin goes with the clone");
    }

    #[test]
    fn a_merge_forge_died_in_is_finished_after_a_restart_not_redone() {
        let _env = crate::store::ENV_LOCK.lock().unwrap_or_else(|e| e.into_inner());
        if crate::sandbox::available().is_err() {
            // Merging runs the repository's git through the fence: no fence, nothing to merge with.
            return eprintln!("skipped: this machine cannot run a fence");
        }
        let home = tempfile::tempdir().unwrap();
        unsafe { std::env::set_var("FORGE_HOME", home.path()) };
        let repo = tempfile::tempdir().unwrap();
        let root = repo.path();
        init_main(root);
        std::fs::write(root.join("a.txt"), "one\n").unwrap();
        git_in(root, &["add", "-A"]);
        git_in(root, &["commit", "-qm", "init"]);
        let repo_s = root.to_string_lossy().into_owned();
        let jobs = Jobs::default();
        let task = |n: &str| {
            let id = format!("179566045473{n}-agent");
            let ws = plan_worktree(&repo_s, &id, &format!("Task {n}")).unwrap();
            create_worktree(&repo_s, &ws, |_| {}).unwrap();
            let wt = PathBuf::from(ws.worktree.clone().unwrap());
            std::fs::write(wt.join(format!("{n}.txt")), "work\n").unwrap();
            git_in(&wt, &["add", "-A"]);
            git_in(&wt, &["commit", "-qm", "agent work"]);
            jobs.insert(id.clone(), &repo_s, "agent", "t", None, None, &ws);
            let sha = fetch_task(root, &wt, &id).unwrap();
            jobs.update(&id, |j| {
                j.team = true;
                j.verified_sha = Some(sha.clone());
            });
            (id, wt, sha)
        };
        let merges_of = |sha: &str| crate::store::git(root, &["log", "--merges", "--format=%P", "main"]).unwrap_or_default().lines().filter(|l| l.split(' ').nth(1) == Some(sha)).count();

        // Killed right after `git merge`, before the job was marked merged: the next merge finishes it, merging nothing again.
        let (id, wt, sha) = task("1");
        git_in(root, &["-c", "core.hooksPath=/dev/null", "merge", "--no-ff", "-q", "-m", "Merge: agent work", &sha]);
        assert!(jobs.merge(&id, false, false).unwrap().contains("already merged"));
        assert_eq!(jobs.job(&id).unwrap().review.as_deref(), Some("merged"));
        assert_eq!(merges_of(&sha), 1, "merged once");
        assert!(!wt.exists(), "its clone is gone");
        assert!(crate::store::git(root, &["for-each-ref", "refs/forge/tasks"]).unwrap_or_default().is_empty(), "its task ref is gone");

        // Killed while cleaning up after the merge was recorded: the next try cleans up and changes nothing else.
        let (id, wt, sha) = task("2");
        git_in(root, &["-c", "core.hooksPath=/dev/null", "merge", "--no-ff", "-q", "-m", "Merge: agent work", &sha]);
        jobs.set_review(&id, "merged").unwrap();
        assert!(jobs.merge(&id, false, false).unwrap_err().to_string().contains("already merged"));
        assert!(!wt.exists() && merges_of(&sha) == 1);
        assert!(crate::store::git(root, &["for-each-ref", "refs/forge/tasks"]).unwrap_or_default().is_empty());

        // A task's second run works in its first run's clone: merging it leaves neither run's task ref behind.
        let (first, _, _) = task("3");
        jobs.update(&first, |j| j.status = Status::Failed);
        let ws = { let j = jobs.job(&first).unwrap(); Workspace { cwd: j.worktree.clone().unwrap(), worktree: j.worktree, branch: j.branch, base: j.base, base_branch: j.base_branch, port: None } };
        let second = jobs.insert("1795660454739-agent".into(), &repo_s, "agent", "t", None, None, &ws);
        fetch_task(root, Path::new(ws.worktree.as_deref().unwrap()), &second).unwrap();
        jobs.merge(&second, true, true).unwrap();
        assert_eq!(crate::store::git(root, &["for-each-ref", "--format=%(refname)", "refs/forge/tasks"]).unwrap_or_default(), "");
    }

    #[test]
    fn summary_survives_a_short_final_aside() {
        let report = format!("Done. {}", "details ".repeat(100));
        let mut job = Job { id: "j".into(), repo: "/r".into(), kind: "agent".into(), title: "t".into(), status: Status::Ok, result: Some("On the design hook: left it.".into()), agent: true, messages: vec![report.clone(), "On the design hook: left it.".into()], ..Default::default() };
        let s = Jobs::summary_of(&job).unwrap();
        assert!(s.starts_with("Done.") && s.ends_with("left it."));
        job.messages = vec!["short".into(), "On the design hook: left it.".into()];
        assert_eq!(Jobs::summary_of(&job).unwrap(), "On the design hook: left it.");
        job.result = Some(report.clone());
        assert_eq!(Jobs::summary_of(&job).unwrap(), report);
    }

    #[test]
    fn watchdog_stops_stuck_agents_not_slow_ones() {
        let s = json!({ "stallMinutes": 7.5, "toolStallMinutes": 20, "maxTaskSteps": 250, "maxTaskMinutes": 0 });
        assert_eq!(watchdog(10_000, 0, 10_000 - 300, false, 10, &s), None, "5 min quiet is fine");
        assert!(watchdog(10_000, 0, 10_000 - 460, false, 10, &s).unwrap().contains("no progress"));
        assert_eq!(watchdog(10_000, 0, 10_000 - 900, true, 10, &s), None, "a 15 min test run is fine");
        assert!(watchdog(10_000, 0, 10_000 - 1300, true, 10, &s).unwrap().contains("inside one step"));
        assert!(watchdog(10_000, 0, 10_000, false, 251, &s).unwrap().contains("tool calls"));
        assert_eq!(watchdog(1_000_000, 0, 1_000_000, false, 10, &s), None, "no stopwatch by default");
        assert!(watchdog(1_000_000, 0, 1_000_000, false, 10, &json!({ "maxTaskMinutes": 60 })).is_some());
    }

    #[test]
    fn parses_claude_stream_json() {
        let init = parse_agent_line(r#"{"type":"system","subtype":"init","session_id":"s1","model":"claude-opus-5-5"}"#);
        assert_eq!(init.session_id.as_deref(), Some("s1"));
        let tool = parse_agent_line(r#"{"type":"assistant","session_id":"s1","message":{"content":[{"type":"text","text":"Checking\nnow"},{"type":"tool_use","name":"Bash","input":{"command":"forge check"}}]}}"#);
        assert_eq!(tool.lines, vec!["Checking", "now", "→ Bash forge check"]);
        let done = parse_agent_line(r#"{"type":"result","subtype":"success","result":"All done","total_cost_usd":0.42,"num_turns":7,"session_id":"s1"}"#);
        assert_eq!(done.result.as_deref(), Some("All done"));
        assert_eq!(done.cost, Some(0.42));
        assert_eq!(done.success, Some(true));
        assert_eq!(parse_agent_line(r#"{"type":"result","subtype":"error_max_budget_usd","is_error":true}"#).success, Some(false));
    }

    #[test]
    fn claude_tokens_come_from_the_result_totals_only() {
        // Real assistant usage from a forge verify job: Claude Code repeats it on every content block of one message,
        // so summing assistant events double counts. The result line carries the run's totals.
        let block = r#"{"type":"assistant","session_id":"s1","message":{"id":"msg_1","content":[{"type":"text","text":"hi"}],"stop_reason":null,"usage":{"input_tokens":2,"cache_creation_input_tokens":27601,"cache_read_input_tokens":13913,"cache_creation":{"ephemeral_5m_input_tokens":0,"ephemeral_1h_input_tokens":27601},"output_tokens":8,"service_tier":"standard","inference_geo":"global","speed":"standard"}}}"#;
        assert_eq!(parse_agent_line(block).tokens_add, 0);
        let done = parse_agent_line(r#"{"type":"result","subtype":"success","is_error":false,"duration_ms":51234,"num_turns":3,"result":"ok","session_id":"s1","total_cost_usd":0.21,"usage":{"input_tokens":12,"cache_creation_input_tokens":27601,"cache_read_input_tokens":41739,"output_tokens":540,"server_tool_use":{"web_search_requests":0,"web_fetch_requests":0},"service_tier":"standard"},"modelUsage":{"claude-opus-5-5":{"inputTokens":12,"outputTokens":540,"cacheReadInputTokens":41739,"cacheCreationInputTokens":27601,"costUSD":0.21}}}"#);
        assert_eq!(done.tokens_add, 12 + 27601 + 41739 + 540);
        assert_eq!(parse_agent_line(r#"{"type":"result","subtype":"success","total_cost_usd":0.1}"#).tokens_add, 0, "no usage, no tokens");
    }

    #[test]
    fn trigger_reserve_stays_inside_share() {
        let _env = crate::store::ENV_LOCK.lock().unwrap_or_else(|e| e.into_inner());
        let home = tempfile::tempdir().unwrap();
        unsafe { std::env::set_var("FORGE_HOME", home.path()) };
        let mut settings = app_settings();
        settings["weeklyShare"] = json!(86);
        save_app_settings(&settings).unwrap();
        let previous = USAGE.lock().unwrap().replace(Usage { used: 0.81, at: now_secs(), resets: now_secs() + 500 });
        assert!(weekly_wait("claude:sonnet", false).is_none());
        crate::sched::upsert(serde_json::from_value(json!({"name":"fix","action":"lead","on":"main-failed","dept":"maintenance","enabled":true})).unwrap()).unwrap();
        let normal = weekly_wait("claude:sonnet", false);
        let fix = weekly_wait("claude:sonnet", true);
        USAGE.lock().unwrap().as_mut().unwrap().used = 0.86;
        let ceiling = weekly_wait("claude:sonnet", true);
        *USAGE.lock().unwrap() = previous;
        assert!(normal.unwrap().contains("5 points") && fix.is_none() && ceiling.is_some());
        for n in [json!(51), json!(-1), json!(1.5)] {
            settings["fixReserve"] = n;
            assert!(save_app_settings(&settings).is_err());
        }
        settings["fixReserve"] = json!(5);
        settings["weeklyShare"] = json!(5);
        assert!(save_app_settings(&settings).is_err());
        write_json(&forge_home().join("app/settings.json"), &settings).unwrap();
        save_app_settings(&settings).unwrap();
    }

    #[test]
    fn weekly_share() {
        // The real line Claude Code 2.1.332 prints on a subscription account.
        let line = r#"{"type":"rate_limit_event","rate_limit_info":{"status":"allowed","resetsAt":1795794000,"rateLimitType":"five_hour","unifiedWindows":{"five_hour":{"utilization":0.01,"resetsAt":1795794000,"status":"allowed"},"seven_day":{"utilization":0.45,"resetsAt":1796115600,"status":"allowed"}}},"session_id":"s"}"#;
        assert_eq!(parse_agent_line(line).week, Some((0.45, 1796115600)));
        assert_eq!(parse_agent_line(r#"{"type":"rate_limit_event","rate_limit_info":{}}"#).week, None);
        let now = 1_000_000;
        let u = |used, resets, at| Usage { used, resets, at };
        assert!(!share_used(&u(0.49, now + 10, now), now, 50.0), "under the share");
        assert!(share_used(&u(0.50, now + 10, now), now, 50.0), "at the share");
        assert!(!share_used(&u(0.80, now - 1, now - 100), now, 50.0), "after the reset it is a new week");
        assert!(!share_used(&u(1.0, now + 10, now), now, 100.0), "100% means never wait");
        assert!(!share_used(&u(0.9, now + 10, now - 9 * 86_400), now, 50.0), "an old reading does not count");
        assert!(newer(None, u(0.1, 5, 0)) && newer(Some(u(0.5, 5, 0)), u(0.6, 5, 0)) && newer(Some(u(0.9, 5, 0)), u(0.0, 6, 0)));
        assert!(!newer(Some(u(0.6, 5, 0)), u(0.5, 5, 0)), "a replayed older line does not lower the reading");
        assert_eq!(local_time(0 - crate::sched::local_offset()), "Thu 00:00");
        assert_eq!(parse_agent_line("plain text").lines, vec!["plain text"]);
    }

    #[test]
    fn the_memory_guard_reads_mem_available() {
        let info = "MemTotal:       16000000 kB\nMemFree:          300000 kB\nMemAvailable:    1258291 kB\n";
        assert_eq!(memory_wait(info, &json!({}), false, None).as_deref(), Some("only 1.2 GiB of memory free (forge starts agents and checks from 2 GiB)"));
        assert_eq!(memory_wait(info, &json!({ "memoryFreeGB": 1.0 }), false, None), None, "enough for the owner's lower guard");
        assert_eq!(memory_wait("MemAvailable:    8388608 kB\n", &json!({}), false, None), None);
        assert_eq!(memory_wait("garbage", &json!({ "memoryFreeGB": 64.0 }), false, None), None, "an unreadable meminfo never blocks");
        // A full check or a proof needs 5 GiB more on the machine and 5 GiB of room inside forge's own limit.
        let eight = "MemAvailable:    8388608 kB\n";
        assert!(memory_wait(eight, &json!({ "memoryFreeGB": 4.0 }), true, None).unwrap().contains("a full check from 9 GiB"));
        assert_eq!(memory_wait(eight, &json!({ "memoryFreeGB": 2.0 }), true, None), None);
        let gib = 1u64 << 30;
        assert!(memory_wait(eight, &json!({}), true, Some((7 * gib, 3 * gib))).unwrap().contains("inside forge's memory limit"));
        assert_eq!(memory_wait(eight, &json!({}), true, Some((7 * gib, gib))), None);
        assert_eq!(memory_wait(eight, &json!({}), false, Some((7 * gib, 6 * gib))), None, "a light check ignores the limit's room");
    }

    #[test]
    fn low_memory_holds_agents_but_not_the_owners_chat_and_settings_name_the_key() {
        let _env = crate::store::ENV_LOCK.lock().unwrap_or_else(|e| e.into_inner());
        let home = tempfile::tempdir().unwrap();
        unsafe { std::env::set_var("FORGE_HOME", home.path()) };
        let rt = tokio::runtime::Runtime::new().unwrap();
        let _in = rt.enter();
        write_json(&home.path().join("app/settings.json"), &json!({ "memoryFreeGB": 100000 })).unwrap();
        let jobs: SharedJobs = Arc::new(Jobs::default());
        let repo = home.path().to_string_lossy().into_owned();
        for kind in ["agent", "verify-agent", "review-agent", "lead"] {
            let err = jobs.start_agent(&repo, kind, "t", None, None, AgentSpec { in_place: true, ..Default::default() }, |_| String::new()).unwrap_err();
            assert!(err.to_string().starts_with(MEMORY_WAIT), "{kind}: {err}");
        }
        unsafe { std::env::set_var("FORGE_TEST_RUNTIME", "1") };
        let owner = jobs.start_agent(&repo, "orchestrator", "t", None, None, AgentSpec { in_place: true, owner_turn: true, model: "fake:reply-slow".into(), ..Default::default() }, |_| String::new());
        unsafe { std::env::remove_var("FORGE_TEST_RUNTIME") };
        assert!(owner.is_ok(), "the owner's own chat turn still starts: {:?}", owner.err());
        let base = json!({ "permissionMode": "acceptEdits" });
        for (key, bad) in [("memoryFreeGB", 0.1), ("memoryFreeGB", 65.0), ("checkWaitMinutes", 0.0), ("checkWaitMinutes", 241.0)] {
            let mut v = base.clone();
            v[key] = json!(bad);
            assert!(save_app_settings(&v).unwrap_err().to_string().contains(key), "{key} {bad}");
        }
        let mut v = base.clone();
        v["memoryFreeGB"] = json!(3.5);
        v["checkWaitMinutes"] = json!(15);
        save_app_settings(&v).unwrap();
        assert_eq!(app_settings()["memoryFreeGB"], 3.5);
    }

    #[test]
    fn the_chiefs_settings_are_checked() {
        let _env = crate::store::ENV_LOCK.lock().unwrap_or_else(|e| e.into_inner());
        let home = tempfile::tempdir().unwrap();
        unsafe { std::env::set_var("FORGE_HOME", home.path()) };
        let folder = home.path().join("projects");
        std::fs::create_dir_all(&folder).unwrap();
        let with = |k: &str, v: Value| {
            let mut s = json!({ "permissionMode": "acceptEdits", "projectsFolder": folder.to_string_lossy() });
            s[k] = v;
            save_app_settings(&s)
        };
        assert!(with("projectsFolder", json!(folder.to_string_lossy())).is_ok());
        assert!(with("projectsFolder", json!("/")).is_err());
        assert!(with("projectsFolder", json!(home.path().join("missing").to_string_lossy())).is_err());
        assert!(with("neverShip", json!(["~/Projects/sponsypal", "/srv/x", "git@github.com:o/r.git", "https://github.com/o/r"])).is_ok());
        assert!(with("neverShip", json!(["relative/path"])).is_err());
        assert!(with("neverShip", json!("~/x")).is_err(), "a list, not a string");
        assert!(with("chiefProjectsPerDay", json!(0)).is_ok());
        assert!(with("chiefTeamsPerDay", json!(21)).is_err());
        assert!(with("chiefTeamsPerDay", json!(1.5)).is_err());
        // The saved folder disappears: saving something else still works.
        std::fs::remove_dir(&folder).unwrap();
        assert!(with("chiefTeamsPerDay", json!(3)).is_ok(), "an unchanged projects folder is not checked again");
    }

    #[test]
    fn every_fence_reads_the_lock_folder_and_every_forge_cli_gets_the_lock() {
        let _env = crate::store::ENV_LOCK.lock().unwrap_or_else(|e| e.into_inner());
        let home = tempfile::tempdir().unwrap();
        unsafe { std::env::set_var("FORGE_HOME", home.path()) };
        let lock = init_locks().unwrap();
        assert_eq!(lock, PathBuf::from(format!("{}.locks/browser-check", home.path().display())), "beside forge's home, never in it");
        write_json(&home.path().join("app/settings.json"), &json!({ "checkWaitMinutes": 7, "memoryFreeGB": 0.5 })).unwrap();
        let repo = home.path().to_string_lossy().into_owned();
        let ws = Workspace { cwd: repo.clone(), ..Default::default() };
        for kind in AGENT_KINDS.iter().chain(&["orchestrator"]) {
            for read_only in [true, false] {
                assert!(fence_for(kind, read_only, &repo, &ws).read.contains(&lock_dir()), "{kind} {read_only}");
            }
        }
        let env = agent_env_for(&repo, &ws, "agent");
        for (k, v) in [("FORGE_CHECK_LOCK", lock.to_string_lossy().into_owned()), ("FORGE_CHECK_WAIT_MINUTES", "7".into()), ("FORGE_MEMORY_FREE_GB", "0.5".into())] {
            assert!(env.contains(&(k.to_string(), v.clone())), "agents get {k}={v}: {env:?}");
        }
        // A CLI job (the owner's Verify, automations, the orchestrator's verify) gets the same.
        let rt = tokio::runtime::Runtime::new().unwrap();
        let _in = rt.enter();
        write_json(&home.path().join("app/settings.json"), &json!({ "checkWaitMinutes": 7, "memoryFreeGB": 0.5, "allowUnfenced": true })).unwrap();
        let jobs: SharedJobs = Arc::new(Jobs::default());
        let out = home.path().join("env.txt");
        jobs.start(&repo, "verify", "Verify", "sh".into(), vec!["-c".into(), format!("env > {}.tmp; mv {0}.tmp {0}", out.display())], false, None, None, None).unwrap();
        for _ in 0..50 {
            if out.exists() {
                break;
            }
            std::thread::sleep(std::time::Duration::from_millis(100));
        }
        let printed = std::fs::read_to_string(&out).unwrap();
        for line in [format!("FORGE_CHECK_LOCK={}", lock.display()), "FORGE_CHECK_WAIT_MINUTES=7".into(), "FORGE_MEMORY_FREE_GB=0.5".into()] {
            assert!(printed.lines().any(|l| l == line), "{line} in {printed}");
        }
    }

    /// The merge path never waits: low memory, a busy browser-check lock, or the lock taken between forge's try and its
    /// CLI's each give MERGE_WAIT (the task keeps its try), and no checkout is made for the first two.
    #[test]
    fn merges_never_wait_for_memory_or_the_browser_check_lock() {
        if crate::sandbox::available().is_err() {
            return;
        }
        let _env = crate::store::ENV_LOCK.lock().unwrap_or_else(|e| e.into_inner());
        let home = tempfile::tempdir().unwrap();
        unsafe { std::env::set_var("FORGE_HOME", home.path()) };
        let (_repo, repo_s, _ws, jobs, id) = repo_with_task("1795660777071-agent");
        let checkout = merge_dir(Path::new(&repo_s), &id);
        let log = home.path().join("cli.log");
        let cli = home.path().join("forge-cli.sh");
        std::fs::write(&cli, format!("#!/bin/sh\necho \"$1 WAIT=$FORGE_CHECK_WAIT_MINUTES LOCK=$FORGE_CHECK_LOCK\" >> {}\n[ \"$1\" = verify ] && {{ echo 'forge could not start the browser part within 0 minutes: the browser-check lock is busy; run it again later'; exit 75; }}\nexit 0\n", log.display())).unwrap();
        std::process::Command::new("chmod").arg("+x").arg(&cli).status().unwrap();
        unsafe { std::env::set_var("FORGE_CLI", &cli) };

        write_json(&home.path().join("app/settings.json"), &json!({ "memoryFreeGB": 100000 })).unwrap();
        let err = jobs.merge(&id, false, true).unwrap_err().to_string();
        assert!(err.starts_with(MERGE_WAIT) && err.contains("of memory free"), "{err}");
        assert!(!checkout.exists() && !log.exists(), "no checkout, no CLI");
        std::fs::remove_file(home.path().join("app/settings.json")).unwrap();

        let held = std::fs::File::open(init_locks().unwrap()).unwrap();
        held.lock().unwrap();
        let err = jobs.merge(&id, false, true).unwrap_err().to_string();
        drop(held);
        assert!(err.starts_with(MERGE_WAIT) && err.contains("lock is busy"), "{err}");
        assert!(!checkout.exists() && !log.exists(), "no checkout, no CLI");

        std::fs::remove_dir_all(lock_dir()).unwrap();
        let err = jobs.merge(&id, false, true).unwrap_err().to_string();
        unsafe { std::env::remove_var("FORGE_CLI") };
        assert!(err.starts_with(MERGE_WAIT) && err.contains("the browser-check lock is busy; run it again later"), "the CLI's own reason: {err}");
        assert!(lock_dir().join("browser-check").is_file(), "a deleted lock file is made again");
        assert_eq!(std::fs::read_to_string(&log).unwrap(), format!("verify WAIT=0 LOCK={}\n", lock_dir().join("browser-check").display()), "forge's own CLI never waits for the lock");
        assert!(!checkout.exists());
    }

    #[test]
    fn every_agent_fence_is_an_agent_fence_with_the_owners_ports() {
        let _env = crate::store::ENV_LOCK.lock().unwrap_or_else(|e| e.into_inner());
        let home = tempfile::tempdir().unwrap();
        unsafe { std::env::set_var("FORGE_HOME", home.path()) };
        write_json(&home.path().join("app/settings.json"), &json!({ "sandboxPorts": [5999] })).unwrap();
        let repo = home.path().to_string_lossy().into_owned();
        let ws = Workspace { cwd: repo.clone(), ..Default::default() };
        for (kind, read_only) in [("orchestrator", false), ("lead", true), ("agent", false)] {
            let f = fence_for(kind, read_only, &repo, &ws);
            assert!(f.agent, "{kind}");
            assert_eq!(f.host_ports, vec![5999], "{kind}");
        }
    }

    /// Forge's own check before a merge (D9), with a scripted forge CLI: a failed verification or gate never merges,
    /// and the CLI runs in forge's checkout with forge's run records and the fence.
    #[test]
    fn forge_verifies_the_commit_itself_before_it_merges() {
        if crate::sandbox::available().is_err() {
            return;
        }
        let _env = crate::store::ENV_LOCK.lock().unwrap_or_else(|e| e.into_inner());
        let home = tempfile::tempdir().unwrap();
        unsafe { std::env::set_var("FORGE_HOME", home.path()) };
        let repo = tempfile::tempdir().unwrap();
        let root = repo.path();
        init_main(root);
        std::fs::write(root.join("a.txt"), "one\n").unwrap();
        git_in(root, &["add", "-A"]);
        git_in(root, &["commit", "-qm", "init"]);
        let repo_s = root.to_string_lossy().into_owned();
        let ws = plan_worktree(&repo_s, "1795660454731-agent", "Checked work").unwrap();
        create_worktree(&repo_s, &ws, |_| {}).unwrap();
        let wt = PathBuf::from(ws.worktree.clone().unwrap());
        std::fs::write(wt.join("a.txt"), "two, longer\n").unwrap();
        commit(&wt, &["-qam", "agent work"]);
        let sha = crate::store::git(&wt, &["rev-parse", "HEAD"]).unwrap();
        let jobs = Jobs::default();
        let id = jobs.insert("1795660454731-agent".into(), &repo_s, "agent", "Checked work", None, None, &ws);
        jobs.update(&id, |j| {
            j.team = true;
            j.verified_sha = Some(sha.clone());
        });

        let ctl = home.path();
        let log = ctl.join("cli.log");
        let cli = ctl.join("forge-cli.sh");
        let script = format!(
            "#!/bin/sh\necho \"$1 $2 RUNS=$FORGE_RUNS_ROOT TASK=$FORGE_TASK_CHECKOUT WRAP=${{FORGE_WRAP:+set}} PUSHBLOCK=${{GIT_CONFIG_COUNT:+set}} PWD=$PWD\" >> {log}\n\
             case $1 in verify) [ -f {c}/verify-fails ] && {{ echo 'verify broke'; exit 1; }}; [ -f {c}/verify-throws ] && {{ echo 'forge: service api exited before it answered' >&2; exit 1; }} ;; gate) [ -f {c}/gate-fails ] && {{ echo '{{\"problems\": [\"no evidence\"]}}'; exit 1; }} ;; esac\nexit 0\n",
            log = log.display(),
            c = ctl.display()
        );
        std::fs::write(&cli, script).unwrap();
        std::process::Command::new("chmod").arg("+x").arg(&cli).status().unwrap();
        unsafe { std::env::set_var("FORGE_CLI", &cli) };
        let main_head = || crate::store::git(root, &["rev-parse", "HEAD"]).unwrap();
        let before = main_head();

        std::fs::write(ctl.join("verify-fails"), "").unwrap();
        let err = jobs.merge(&id, false, true).unwrap_err().to_string();
        assert!(err.contains("forge verified the work itself and it failed") && err.contains("verify broke"), "{err}");
        std::fs::remove_file(ctl.join("verify-fails")).unwrap();
        std::fs::write(ctl.join("verify-throws"), "").unwrap();
        let err = jobs.merge(&id, false, true).unwrap_err().to_string();
        assert!(err.contains("forge verified the work itself and it failed") && err.contains("service api exited before it answered"), "a reason only on stderr reaches the task card: {err}");
        std::fs::remove_file(ctl.join("verify-throws")).unwrap();
        std::fs::write(ctl.join("gate-fails"), "").unwrap();
        let err = jobs.merge(&id, false, true).unwrap_err().to_string();
        assert!(err.contains("will not merge") && err.contains("no evidence"), "{err}");
        assert_eq!(main_head(), before, "nothing merged while forge's own check failed");
        std::fs::remove_file(ctl.join("gate-fails")).unwrap();
        let merged = jobs.merge(&id, false, true);
        unsafe { std::env::remove_var("FORGE_CLI") };
        assert!(merged.unwrap().contains("into main"));
        assert_eq!(jobs.job(&id).unwrap().review.as_deref(), Some("merged"));
        assert_eq!(std::fs::read_to_string(root.join("a.txt")).unwrap(), "two, longer\n");
        let subject = crate::store::git(root, &["log", "-1", "--format=%s"]).unwrap();
        assert_eq!(subject, format!("Merge {}: agent work", ws.branch.as_deref().unwrap()), "the merge commit names the work by its commit message");
        let runs = std::fs::read_to_string(&log).unwrap();
        let checkout = merge_dir(root, &id);
        assert!(!checkout.exists(), "forge's checkout is removed after the check");
        let expect = format!("RUNS={repo_s} TASK=1 WRAP=set PUSHBLOCK=set PWD={}", checkout.display());
        assert!(runs.contains(&format!("verify --changed {expect}")) && runs.contains(&format!("gate --merge {expect}")), "{runs}");
    }

    /// A failed unit and a gate problem together: the gate still runs (with the failed features known red, so they are
    /// not counted twice), and the refusal carries both, so a task that also weakened the bar is never held.
    #[test]
    fn forge_s_check_runs_the_gate_even_when_verify_failed_units() {
        if crate::sandbox::available().is_err() {
            return;
        }
        let _env = crate::store::ENV_LOCK.lock().unwrap_or_else(|e| e.into_inner());
        let home = tempfile::tempdir().unwrap();
        unsafe { std::env::set_var("FORGE_HOME", home.path()) };
        let (_repo, _repo_s, _ws, jobs, id) = repo_with_task("1795660777099-agent");
        let log = home.path().join("cli.log");
        let cli = home.path().join("forge-cli.sh");
        let gate_flag = home.path().join("gate-fails");
        std::fs::write(&cli, format!(
            "#!/bin/sh\necho \"$1 KNOWN=$FORGE_KNOWN_RED\" >> {log}\ncase $1 in\n verify) echo '{{\"id\":\"r\",\"ok\":false,\"problems\":[],\"results\":[{{\"id\":\"home\",\"viewport\":\"desktop\",\"ok\":false,\"problems\":[\"sign-in failed\"]}}]}}'; exit 1;;\n gate) [ -f {flag} ] && {{ echo '{{\"problems\":[\"you changed feature home existing steps.\"],\"failedChecks\":[],\"otherProblems\":1}}'; exit 1; }}; exit 0;;\nesac\n",
            log = log.display(), flag = gate_flag.display())).unwrap();
        std::process::Command::new("chmod").arg("+x").arg(&cli).status().unwrap();
        unsafe { std::env::set_var("FORGE_CLI", &cli) };
        std::fs::write(&gate_flag, "").unwrap();
        let both = jobs.merge(&id, false, true).unwrap_err().downcast::<Refused>().unwrap();
        std::fs::remove_file(&gate_flag).unwrap();
        let units_only = jobs.merge(&id, false, true).unwrap_err().downcast::<Refused>().unwrap();
        unsafe { std::env::remove_var("FORGE_CLI") };
        assert_eq!((both.units.clone(), both.other_problems), (vec!["home--desktop".to_string()], 1), "{}", both.text);
        assert!(both.text.contains("FAIL home (desktop) sign-in failed") && both.text.contains("existing steps"), "{}", both.text);
        assert_eq!((units_only.units.clone(), units_only.other_problems), (vec!["home--desktop".to_string()], 0));
        assert!(std::fs::read_to_string(&log).unwrap().contains("gate KNOWN=home--desktop"));
    }

    #[test]
    fn a_setup_fix_run_is_never_merged() {
        let jobs = Jobs::default();
        jobs.put(Job { id: "9-plumbing".into(), repo: "/r".into(), kind: "plumbing".into(), worktree: Some("/w".into()), branch: Some("forge/x".into()), ..Default::default() });
        let err = jobs.merge("9-plumbing", false, true).unwrap_err().to_string();
        assert!(err.contains("never merged"), "{err}");
    }

    /// T6: the team loop's merge and the owner's Approve for the same task at the same moment: merged once, verified
    /// once, and the second never starts working in the main checkout while the first runs.
    #[test]
    fn the_team_loop_and_the_owners_approve_merge_a_task_once() {
        if crate::sandbox::available().is_err() {
            return;
        }
        let _env = crate::store::ENV_LOCK.lock().unwrap_or_else(|e| e.into_inner());
        let home = tempfile::tempdir().unwrap();
        unsafe { std::env::set_var("FORGE_HOME", home.path()) };
        let repo = tempfile::tempdir().unwrap();
        let root = repo.path();
        init_main(root);
        std::fs::write(root.join("a.txt"), "one\n").unwrap();
        git_in(root, &["add", "-A"]);
        git_in(root, &["commit", "-qm", "init"]);
        let repo_s = root.to_string_lossy().into_owned();
        let ws = plan_worktree(&repo_s, "1795660454741-agent", "Raced work").unwrap();
        create_worktree(&repo_s, &ws, |_| {}).unwrap();
        let wt = PathBuf::from(ws.worktree.clone().unwrap());
        std::fs::write(wt.join("a.txt"), "two, longer\n").unwrap();
        commit(&wt, &["-qam", "agent work"]);
        let sha = crate::store::git(&wt, &["rev-parse", "HEAD"]).unwrap();
        let jobs = Jobs::default();
        let id = jobs.insert("1795660454741-agent".into(), &repo_s, "agent", "Raced work", None, None, &ws);
        jobs.update(&id, |j| {
            j.team = true;
            j.verified_sha = Some(sha.clone());
        });
        // forge's own verify takes a second, so the two merges overlap; each run of it is logged with start and end.
        let log = home.path().join("cli.log");
        let cli = home.path().join("forge-cli.sh");
        std::fs::write(&cli, format!("#!/bin/sh\necho \"start $1\" >> {l}\nsleep 1\necho \"end $1\" >> {l}\nexit 0\n", l = log.display())).unwrap();
        std::process::Command::new("chmod").arg("+x").arg(&cli).status().unwrap();
        unsafe { std::env::set_var("FORGE_CLI", &cli) };
        let barrier = std::sync::Barrier::new(2);
        let (team_loop, approve) = std::thread::scope(|s| {
            let a = s.spawn(|| {
                barrier.wait();
                jobs.merge(&id, false, false)
            });
            let b = s.spawn(|| {
                barrier.wait();
                jobs.merge(&id, false, true)
            });
            (a.join().unwrap(), b.join().unwrap())
        });
        unsafe { std::env::remove_var("FORGE_CLI") };
        let results = [team_loop, approve];
        let merged: Vec<_> = results.iter().filter_map(|r| r.as_ref().ok()).collect();
        let refused: Vec<String> = results.iter().filter_map(|r| r.as_ref().err().map(|e| e.to_string())).collect();
        assert_eq!(merged.len(), 1, "{merged:?} {refused:?}");
        assert!(merged[0].contains("into main"), "{merged:?}");
        assert!(refused[0].contains("already merged"), "{refused:?}");
        let merges = crate::store::git(root, &["log", "--merges", "--format=%P", "main"]).unwrap_or_default();
        assert_eq!(merges.lines().filter(|l| l.split(' ').nth(1) == Some(sha.as_str())).count(), 1, "merged once: {merges}");
        let runs = std::fs::read_to_string(&log).unwrap();
        assert_eq!(runs, "start verify\nend verify\nstart gate\nend gate\n", "verified once, nothing interleaved");
        assert_eq!(crate::store::git(root, &["status", "--porcelain"]).unwrap_or_default(), "", "the main checkout is clean");
        assert!(!root.join(".git/MERGE_HEAD").exists());
        assert_eq!(jobs.job(&id).unwrap().review.as_deref(), Some("merged"));
    }

    /// Runs the `fence_unavailable_inner` tests (here and in main.rs) in a child process whose PATH holds a bubblewrap
    /// too old to use, so no other test sees the changed PATH.
    #[test]
    fn the_fence_missing_is_a_refusal() {
        let dir = tempfile::tempdir().unwrap();
        let fake = dir.path().join("bwrap");
        std::fs::write(&fake, "#!/bin/sh\necho 'bubblewrap 0.4.0'\n").unwrap();
        std::process::Command::new("chmod").arg("+x").arg(&fake).status().unwrap();
        let path = format!("{}:{}", dir.path().display(), std::env::var("PATH").unwrap_or_default());
        let out = std::process::Command::new(std::env::current_exe().unwrap()).args(["fence_unavailable_inner", "--ignored", "--test-threads=1"]).env("PATH", path).output().unwrap();
        let text = String::from_utf8_lossy(&out.stdout);
        assert!(out.status.success() && text.contains("2 passed"), "{text}{}", String::from_utf8_lossy(&out.stderr));
    }

    #[test]
    #[ignore]
    fn fence_unavailable_inner() {
        assert!(crate::sandbox::available().is_err(), "run only with a bubblewrap that cannot be used on PATH");
        let home = tempfile::tempdir().unwrap();
        unsafe { std::env::set_var("FORGE_HOME", home.path()) };
        let f = crate::sandbox::Fence::default();
        match fenced_launch("true".into(), vec![], vec![], "/", &f, false) {
            Err(why) => assert!(why.contains("the fence is not available"), "{why}"),
            other => panic!("an agent must not start unfenced: {other:?}"),
        }
        assert!(wrap_env().unwrap_err().to_string().contains("the fence is not available"));
        assert!(git_task(home.path(), home.path(), &["status"]).is_none(), "forge's git in an agent checkout does not run unfenced");
        write_json(&home.path().join("app/settings.json"), &json!({ "allowUnfenced": true })).unwrap();
        assert!(matches!(fenced_launch("true".into(), vec![], vec![], "/", &f, false), Ok((_, _, _, false))), "the owner allowed unfenced agents");
        assert!(wrap_env().unwrap().is_empty());
    }
}
