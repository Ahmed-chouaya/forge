//! The bar and the plumbing (docs/designs/bar-and-plumbing.md): forge checks whether main fails the same units a task
//! failed (main checks, cached per main commit, bar and `dev`), so failures main shares cost no try and become a
//! setup-fix task.
use crate::jobs::{MERGE_WAIT, SharedJobs};
use crate::store::{forge_home, now_secs, read_json, write_json};
use anyhow::{Result, anyhow, bail};
use serde::{Deserialize, Serialize};
use serde_json::Value;
use sha2::{Digest, Sha256};
use std::collections::BTreeMap;
use std::path::{Path, PathBuf};
use std::sync::Mutex;

/// One unit's result on main: `<id>--<viewport>` (or `<id>--<verifier>`) for a feature, `check:<name>` for a check.
#[derive(Clone, Debug, Serialize, Deserialize, PartialEq, Default)]
pub struct UnitResult {
    pub unit: String,
    pub ok: bool,
    pub why: String,
    /// The forge run id that measured it.
    pub run: String,
    pub at: i64,
}

/// What a cached result is valid for: the main commit, the bar (forge.json without `dev`, and features.json), `dev`.
#[derive(Clone, Debug, Serialize, Deserialize, PartialEq, Default)]
pub struct Key {
    pub main: String,
    pub bar: String,
    pub dev: String,
}

#[derive(Clone, Debug, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct Cache {
    pub key: Key,
    #[serde(default)]
    pub units: BTreeMap<String, UnitResult>,
    /// A full main check is due (registration, an owner save that changed `dev`).
    #[serde(default)]
    pub pending_check: bool,
    #[serde(default)]
    pub pending_trigger: Option<crate::sched::TriggerRef>,
    #[serde(default)]
    pub pending_kinds: Vec<String>,
    #[serde(default)]
    pub trigger_outcome: Option<(crate::sched::TriggerRef, String)>,
    /// An OOM kill during a main check: this repository's main checks and proofs wait until then.
    #[serde(default)]
    pub paused_until: Option<i64>,
    /// The last accepted proof, with the key and candidate it was made for: a setup fix waiting to apply is not
    /// proven again while neither changed.
    #[serde(default)]
    pub proof: Option<(Key, Value, Proof)>,
}

static LOCK: Mutex<()> = Mutex::new(());

fn cache_file(repo: &str) -> PathBuf {
    let name = crate::team::file_for(repo).file_name().map(|n| n.to_os_string()).unwrap_or_default();
    forge_home().join("app/plumbing").join(name)
}

pub fn load(repo: &str) -> Cache {
    read_json(&cache_file(repo)).ok().and_then(|v| serde_json::from_value(v).ok()).unwrap_or_default()
}

/// Read-modify-write of a repository's cache under one lock (held for file I/O only, never during a check).
pub fn update<T>(repo: &str, f: impl FnOnce(&mut Cache) -> T) -> Result<T> {
    let _g = LOCK.lock().unwrap_or_else(|e| e.into_inner());
    let mut cache = load(repo);
    let out = f(&mut cache);
    write_json(&cache_file(repo), &serde_json::to_value(&cache)?)?;
    Ok(out)
}

fn sha(bytes: &[u8]) -> String {
    format!("{:x}", Sha256::digest(bytes))
}

/// The key now: one function for the cache, the proof and apply.
pub fn key(repo: &str) -> Result<Key> {
    let root = Path::new(repo);
    // Above local, main checks run on GitHub's accepted version (`followed`), not the owner's main.
    let base = crate::release::trusted_base(repo, "HEAD")?;
    let main = crate::store::git(root, &["rev-parse", &base]).ok_or_else(|| anyhow!("{repo} has no commit to check"))?;
    let mut config = read_json(&root.join("forge.json")).unwrap_or(Value::Null);
    let dev = config.get("dev").cloned().unwrap_or(Value::Null);
    if let Some(o) = config.as_object_mut() {
        o.remove("dev");
    }
    let mut bar = serde_json::to_vec(&config)?;
    bar.extend(std::fs::read(root.join("features.json")).unwrap_or_default());
    // The env files the Keys panel writes change how the app runs too: a new key value is a new key.
    let mut plumbing = serde_json::to_vec(&dev)?;
    let mut envs = crate::sandbox::env_files(root);
    envs.sort();
    for f in envs {
        plumbing.extend(f.to_string_lossy().as_bytes());
        plumbing.extend(std::fs::read(&f).unwrap_or_default());
    }
    Ok(Key { main, bar: sha(&bar), dev: sha(&plumbing) })
}

fn features(repo: &str) -> Vec<Value> {
    read_json(&Path::new(repo).join("features.json")).ok().and_then(|v| v["features"].as_array().cloned()).unwrap_or_default()
}

fn config(repo: &str) -> Value {
    read_json(&Path::new(repo).join("forge.json")).unwrap_or(Value::Null)
}

fn not_skipped(f: &Value) -> bool {
    f.get("skip").is_none_or(|s| s.is_null() || s == "")
}

/// Feature ids (not skipped) whose verifier opens the app: the browser verifier, or a command verifier with
/// `server: true` (the feature's own verifier, else the first of `verifiers`, as `verifierFor` in src/verify.ts).
pub fn page_opening(repo: &str) -> Vec<String> {
    let cfg = config(repo);
    let verifiers = cfg["verifiers"].as_array().cloned().unwrap_or_default();
    features(repo)
        .iter()
        .filter(|f| not_skipped(f))
        .filter(|f| {
            let v = match f["verifier"].as_str() {
                Some(name) => verifiers.iter().find(|v| v["name"] == name),
                None => verifiers.first(),
            };
            v.is_some_and(|v| v["kind"] == "browser" || (v["kind"] == "command" && v["server"] == true))
        })
        .filter_map(|f| f["id"].as_str().map(String::from))
        .collect()
}

/// Every unit a full main check covers: every feature id that is not skipped, and `check:<name>` for every check.
pub fn all_units(repo: &str) -> Vec<String> {
    let ids = features(repo).into_iter().filter(not_skipped).filter_map(|f| f["id"].as_str().map(String::from));
    let checks = config(repo)["checks"].as_array().cloned().unwrap_or_default().into_iter().filter_map(|c| c["name"].as_str().map(|n| format!("check:{n}")));
    ids.chain(checks).collect()
}

/// The feature id a unit belongs to (None for a check).
fn feature_of(unit: &str) -> Option<&str> {
    (!unit.starts_with("check:")).then(|| unit.split("--").next().unwrap_or(unit))
}

/// At least one unit opens the app, so a `dev` change can affect it (OD7).
pub fn affects_dev(repo: &str, units: &[String]) -> bool {
    let ids = page_opening(repo);
    units.iter().any(|u| feature_of(u).is_some_and(|id| ids.iter().any(|i| i == id)))
}

/// A unit's state in main's results: a bare id is red when any of its results is red; a unit with no result (a feature
/// main does not have) is green.
pub fn state(name: &str, results: &[UnitResult]) -> bool {
    if name.starts_with("check:") || name.contains("--") {
        return results.iter().find(|r| r.unit == name).is_none_or(|r| r.ok);
    }
    let prefix = format!("{name}--");
    results.iter().filter(|r| r.unit.starts_with(&prefix)).all(|r| r.ok)
}

#[derive(Debug, PartialEq)]
pub enum Decision {
    Hold,
    Reject { red: Vec<String>, green: Vec<String> },
}

/// Hold when the failure names at least one unit and nothing else, every unit is red on main, and the task was held
/// fewer than 2 times; otherwise reject (a try), saying which units main passes and which it fails too.
pub fn decide(units: &[String], other_problems: usize, holds: u32, main: &[UnitResult]) -> Decision {
    let (green, red): (Vec<String>, Vec<String>) = units.iter().cloned().partition(|u| state(u, main));
    if !units.is_empty() && other_problems == 0 && holds < 2 && green.is_empty() {
        Decision::Hold
    } else {
        Decision::Reject { red, green }
    }
}

/// How one forge CLI run in forge's checkout of main uses `dev`: the current one, or a candidate (a proof).
pub enum RunKind {
    Current,
    Candidate(Value),
}

/// Runs one forge CLI command (`["verify", ids.., "--json"]` or `["check", "--only", names, "--json"]`) in forge's
/// checkout of main: its JSON, and whether forge's cgroup counted an OOM kill meanwhile.
pub type Runner<'a> = &'a dyn Fn(&[&str], &RunKind) -> (Result<Value>, bool);

fn memory_killed(cache: &mut Cache, now: i64) -> anyhow::Error {
    cache.paused_until = Some(now + 900);
    anyhow!("{MERGE_WAIT}: a process in forge was killed by the memory limit during forge's main check; main checks pause for 15 minutes")
}

/// One CLI run: Err(MERGE_WAIT) when it was killed for memory (the result never counts), else its JSON.
fn run_once(cache: &mut Cache, run: Runner, args: &[&str], kind: &RunKind, now: i64) -> Result<Value> {
    let (result, oom) = run(args, kind);
    match result {
        Ok(v) if oom && v["ok"] != true => Err(memory_killed(cache, now)),
        Err(e) if oom && !e.to_string().starts_with(MERGE_WAIT) => Err(memory_killed(cache, now)),
        other => other,
    }
}

fn verify_results(v: &Value, now: i64) -> Vec<UnitResult> {
    let run = v["id"].as_str().unwrap_or("").to_string();
    v["results"]
        .as_array()
        .into_iter()
        .flatten()
        .map(|r| {
            let problems: Vec<&str> = r["problems"].as_array().into_iter().flatten().filter_map(|p| p.as_str()).collect();
            UnitResult { unit: format!("{}--{}", r["id"].as_str().unwrap_or("?"), r["viewport"].as_str().unwrap_or("")), ok: r["ok"] == true, why: problems.join("; "), run: run.clone(), at: now }
        })
        .collect()
}

fn check_results(v: &Value, now: i64) -> Vec<UnitResult> {
    let run = v["id"].as_str().unwrap_or("").to_string();
    v["checks"]
        .as_array()
        .into_iter()
        .flatten()
        .map(|c| {
            let output = c["output"].as_str().unwrap_or("");
            let why = c["error"].as_str().map(String::from).unwrap_or_else(|| output.lines().rev().take(20).collect::<Vec<_>>().into_iter().rev().collect::<Vec<_>>().join("\n"));
            UnitResult { unit: format!("check:{}", c["name"].as_str().unwrap_or("?")), ok: c["ok"] == true, why: if c["ok"] == true { String::new() } else { why }, run: run.clone(), at: now }
        })
        .collect()
}

/// The cached results for `names`, a bare feature id standing for each of its units.
fn cached(cache: &Cache, names: &[String]) -> Vec<UnitResult> {
    let mut out: Vec<UnitResult> = vec![];
    for name in names {
        let prefix = format!("{name}--");
        for r in cache.units.values().filter(|r| r.unit == *name || (!name.contains("--") && r.unit.starts_with(&prefix))) {
            if !out.contains(r) {
                out.push(r.clone());
            }
        }
    }
    out
}

/// Main's results for `units`: cached under `key`, the missing (or older than `since`) run in forge's checkout.
pub fn main_check_with(cache: &mut Cache, key: Key, units: &[String], since: Option<i64>, now: i64, run: Runner) -> Result<Vec<UnitResult>> {
    if units.is_empty() {
        return Ok(vec![]);
    }
    if let Some(until) = cache.paused_until.filter(|u| *u > now) {
        bail!("{MERGE_WAIT}: forge's main checks pause after a memory kill until {}", crate::jobs::local_time(until));
    }
    if cache.key != key {
        cache.units.clear();
        cache.key = key;
    }
    let fresh = |r: &UnitResult| since.is_none_or(|s| r.at >= s);
    let missing = |name: &String| {
        let have = cached(cache, std::slice::from_ref(name));
        have.is_empty() || !have.iter().all(fresh)
    };
    let mut ids: Vec<String> = vec![];
    let mut checks: Vec<String> = vec![];
    for name in units.iter().filter(|n| missing(n)) {
        match name.strip_prefix("check:") {
            Some(c) => checks.push(c.to_string()),
            None => {
                let id = feature_of(name).unwrap_or(name).to_string();
                if !ids.contains(&id) {
                    ids.push(id);
                }
            }
        }
    }
    if !ids.is_empty() {
        let args: Vec<&str> = std::iter::once("verify").chain(ids.iter().map(String::as_str)).chain(["--json"]).collect();
        let v = run_once(cache, run, &args, &RunKind::Current, now)?;
        for id in &ids {
            let prefix = format!("{id}--");
            cache.units.retain(|u, _| !u.starts_with(&prefix));
        }
        for r in verify_results(&v, now) {
            cache.units.insert(r.unit.clone(), r);
        }
    }
    if !checks.is_empty() {
        let names = checks.join(",");
        let v = run_once(cache, run, &["check", "--only", &names, "--json"], &RunKind::Current, now)?;
        for r in check_results(&v, now) {
            cache.units.insert(r.unit.clone(), r);
        }
    }
    Ok(cached(cache, units))
}

/// The production runner: one forge CLI run in forge's checkout of main (fenced, memory guard, browser-check lock).
fn cli_runner(repo: &str) -> impl Fn(&[&str], &RunKind) -> (Result<Value>, bool) + '_ {
    move |args: &[&str], kind: &RunKind| {
        let root = Path::new(repo);
        let base = match crate::release::trusted_base(repo, "HEAD") {
            Ok(b) => b,
            Err(e) => return (Err(e), false),
        };
        let Some(sha) = crate::store::git(root, &["rev-parse", &base]) else { return (Err(anyhow!("{repo} has no commit to check")), false) };
        let opening = page_opening(repo);
        // Heavy (needs FULL_CHECK_GB more) when it opens more than 3 features: a small proof or check costs what a
        // pre-merge check costs, a full Systms one about 5 GB.
        let heavy = args.iter().filter(|a| opening.iter().any(|o| o == *a)).count() > 3;
        let (task_kind, candidate) = match kind {
            RunKind::Current => ("agent", None),
            RunKind::Candidate(dev) => ("plumbing", Some(dev.clone())),
        };
        let label = if candidate.is_some() { "proof" } else { "main-check" };
        let prepare = move |dir: &Path| -> Result<()> {
            if let Some(dev) = candidate {
                let file = dir.join("forge.json");
                let mut cfg = read_json(&file)?;
                cfg["dev"] = dev;
                write_json(&file, &cfg)?;
            }
            Ok(())
        };
        crate::jobs::forge_checkout(root, label, &sha, &base, task_kind, heavy, &[], prepare, |cli| {
            let out = cli(args, &[])?;
            if out.status.code() == Some(75) {
                bail!("{MERGE_WAIT}: {}", crate::jobs::last_line(&out).unwrap_or_else(|| "no room for the browser part".into()));
            }
            serde_json::from_slice::<Value>(&out.stdout).map_err(|_| {
                let tail = |b: &[u8]| String::from_utf8_lossy(b).lines().rev().take(15).collect::<Vec<_>>().into_iter().rev().collect::<Vec<_>>().join("\n");
                anyhow!("forge {} gave no result (exit {:?}):\n{}\n{}", args[0], out.status.code(), tail(&out.stdout), tail(&out.stderr))
            })
        })
    }
}

/// Main's results for `units` (see main_check_with), with the cache saved around the run.
pub fn main_check(repo: &str, units: &[String], since: Option<i64>) -> Result<Vec<UnitResult>> {
    // A unit main does not have (a feature a task adds) has no result there: it counts as green (state), never runs.
    let known = all_units(repo);
    let units: Vec<String> = units.iter().filter(|u| known.iter().any(|k| k == *u || feature_of(u).is_some_and(|id| id == k))).cloned().collect();
    let units = units.as_slice();
    if units.is_empty() {
        return Ok(vec![]);
    }
    let key = key(repo)?;
    let mut cache = load(repo);
    let runner = cli_runner(repo);
    let result = main_check_with(&mut cache, key.clone(), units, since, now_secs(), &runner);
    // Merge into the file as it is now: a request_check that arrived during the run is kept.
    update(repo, |c| {
        c.paused_until = cache.paused_until;
        if c.key != key {
            c.key = key.clone();
            c.units.clear();
        }
        c.units.extend(cache.units.clone());
    })?;
    result
}

/// Units red on main under the current key (for the verifier's prompt), from the cache only.
pub fn known_red(repo: &str) -> Vec<String> {
    let cache = load(repo);
    if key(repo).ok().is_none_or(|k| k != cache.key) {
        return vec![];
    }
    cache.units.values().filter(|r| !r.ok).map(|r| r.unit.clone()).collect()
}

/// Evidence for a setup-fix task: each red unit's reason and the last 40 lines of each service log of its run,
/// bounded to 6 KB.
pub fn evidence_from(repo: &str, results: &[UnitResult]) -> String {
    let mut out = String::new();
    let mut runs: Vec<&str> = vec![];
    for r in results.iter().filter(|r| !r.ok) {
        out.push_str(&format!("- {}: {}\n", r.unit, r.why.chars().take(800).collect::<String>()));
        if !r.run.is_empty() && !runs.contains(&r.run.as_str()) {
            runs.push(&r.run);
        }
    }
    for run in runs {
        let dir = Path::new(repo).join(".forge/evidence").join(run).join("services");
        for log in std::fs::read_dir(&dir).into_iter().flatten().flatten() {
            let text = std::fs::read_to_string(log.path()).unwrap_or_default();
            let tail: Vec<&str> = text.lines().rev().take(40).collect();
            out.push_str(&format!("\nService log {} (last 40 lines):\n{}\n", log.file_name().to_string_lossy(), tail.into_iter().rev().collect::<Vec<_>>().join("\n")));
        }
    }
    if out.len() > 6000 {
        let mut cut = 6000;
        while !out.is_char_boundary(cut) {
            cut -= 1;
        }
        out.truncate(cut);
        out.push_str("\n…");
    }
    out
}

/// The proof of a candidate `dev`: the unchanged bar's page-opening units on main, with the candidate and the current.
#[derive(Clone, Debug, Default, Serialize, Deserialize, PartialEq)]
pub struct Proof {
    pub key: Key,
    /// The units' results with the candidate.
    pub results: Vec<UnitResult>,
    /// The setup-fix task's units that pass with the candidate.
    pub fixed: Vec<String>,
    /// Units that pass with the current `dev` and fail with the candidate.
    pub regressions: Vec<String>,
    pub accepted: bool,
}

/// Runs the proof: every page-opening unit with the candidate (run 1), then, for those that failed and have no cached
/// result under `key`, the current `dev` (run 2). Accepted when nothing that passes now fails with the candidate and at
/// least one of `units` passes with it.
#[allow(clippy::too_many_arguments)]
pub fn prove_with(cache: &mut Cache, key: Key, ids: &[String], candidate: &Value, units: &[String], now: i64, run: Runner) -> Result<Proof> {
    if ids.is_empty() {
        return Ok(Proof { key, ..Default::default() });
    }
    if let Some(until) = cache.paused_until.filter(|u| *u > now) {
        bail!("{MERGE_WAIT}: forge's main checks pause after a memory kill until {}", crate::jobs::local_time(until));
    }
    if let Some((_, _, proof)) = cache.proof.as_ref().filter(|(k, c, _)| *k == key && c == candidate) {
        return Ok(proof.clone());
    }
    if cache.key != key {
        cache.units.clear();
        cache.key = key.clone();
    }
    let args: Vec<&str> = std::iter::once("verify").chain(ids.iter().map(String::as_str)).chain(["--json"]).collect();
    let results = verify_results(&run_once(cache, run, &args, &RunKind::Candidate(candidate.clone()), now)?, now);
    let failed: Vec<&UnitResult> = results.iter().filter(|r| !r.ok).collect();
    let mut uncached: Vec<String> = vec![];
    for r in &failed {
        let id = feature_of(&r.unit).unwrap_or(&r.unit).to_string();
        if !cache.units.contains_key(&r.unit) && !uncached.contains(&id) {
            uncached.push(id);
        }
    }
    if !uncached.is_empty() {
        let args: Vec<&str> = std::iter::once("verify").chain(uncached.iter().map(String::as_str)).chain(["--json"]).collect();
        let current = run_once(cache, run, &args, &RunKind::Current, now)?;
        for r in verify_results(&current, now) {
            cache.units.insert(r.unit.clone(), r);
        }
    }
    let regressions: Vec<String> = failed.iter().filter(|r| cache.units.get(&r.unit).is_none_or(|c| c.ok)).map(|r| r.unit.clone()).collect();
    let fixed: Vec<String> = units.iter().filter(|u| results.iter().any(|r| r.unit == **u || feature_of(&r.unit) == Some(u.as_str())) && state(u, &results)).cloned().collect();
    let accepted = regressions.is_empty() && !fixed.is_empty();
    let proof = Proof { key: key.clone(), results, fixed, regressions, accepted };
    if accepted {
        cache.proof = Some((key, candidate.clone(), proof.clone()));
    }
    Ok(proof)
}

/// The proof in forge's checkout of main (see prove_with), the cache saved around it.
pub fn prove(repo: &str, candidate: &Value, units: &[String]) -> Result<Proof> {
    let key = key(repo)?;
    let mut cache = load(repo);
    let runner = cli_runner(repo);
    let result = prove_with(&mut cache, key.clone(), &page_opening(repo), candidate, units, now_secs(), &runner);
    update(repo, |c| {
        c.paused_until = cache.paused_until;
        if c.key != key {
            c.key = key.clone();
            c.units.clear();
        }
        c.units.extend(cache.units.clone());
        c.proof = cache.proof.clone();
    })?;
    result
}

/// The apply conditions that need no proof (forge died after applying; the owner changed `dev` or is editing
/// forge.json): checked before a proof, so a fix that cannot apply is never proven again and again.
pub fn precheck(repo: &str, candidate: &Value, base: &str) -> Result<Option<Applied>> {
    let root = Path::new(repo);
    let owner = read_json(&root.join("forge.json"))?;
    if owner["dev"] == *candidate {
        return Ok(Some(Applied::AlreadyApplied));
    }
    if json_at(root, base).is_none_or(|b| b["dev"] != owner["dev"]) {
        return Ok(Some(Applied::SetupChanged));
    }
    if !crate::store::tracked_clean(root, "forge.json") {
        return Ok(Some(Applied::OwnerEditing));
    }
    Ok(None)
}

#[derive(Debug, PartialEq)]
pub enum Applied {
    Committed(String),
    /// Forge died after its own write or commit: `dev` already is the candidate.
    AlreadyApplied,
    /// The owner changed `dev` since the setup-fix agent started.
    SetupChanged,
    /// The owner has uncommitted edits in forge.json, or a git operation of theirs is in progress.
    OwnerEditing,
    /// Main or the bar moved since the proof started.
    Reprove,
}

fn without_dev(v: &Value) -> Value {
    let mut v = v.clone();
    if let Some(o) = v.as_object_mut() {
        o.remove("dev");
    }
    v
}

fn json_at(repo: &Path, rev: &str) -> Option<Value> {
    serde_json::from_str(&crate::store::git(repo, &["show", &format!("{rev}:forge.json")])?).ok()
}

/// Writes the proven `dev` into the owner's forge.json and commits it as forge (OD3), only if nothing moved since.
/// The caller holds the repository's merge lock; this takes the config lock, then the checkout lock.
pub fn apply(repo: &str, proof: &Proof, candidate: &Value, base: &str, message: &str) -> Result<Applied> {
    let _config = crate::CONFIG_LOCK.blocking_lock();
    let root = Path::new(repo);
    let lock = crate::jobs::checkout_lock(root);
    let _checkout = lock.lock().unwrap_or_else(|e| e.into_inner());
    let file = root.join("forge.json");
    let mut owner = read_json(&file)?;
    if owner["dev"] == *candidate {
        // Written but not committed (forge died in between): commit it when nothing else changed.
        if !crate::store::tracked_clean(root, "forge.json") && json_at(root, "HEAD").is_some_and(|head| without_dev(&head) == without_dev(&owner)) {
            crate::store::commit_forge(root, &["forge.json"], message)?;
        }
        return Ok(Applied::AlreadyApplied);
    }
    if json_at(root, base).is_none_or(|b| b["dev"] != owner["dev"]) {
        return Ok(Applied::SetupChanged);
    }
    if !crate::store::tracked_clean(root, "forge.json") {
        return Ok(Applied::OwnerEditing);
    }
    let now = key(repo)?;
    if now.main != proof.key.main || now.bar != proof.key.bar {
        return Ok(Applied::Reprove);
    }
    owner["dev"] = candidate.clone();
    crate::store::validate_config(&owner)?;
    write_json(&file, &owner)?;
    let Some(sha) = crate::store::commit_forge(root, &["forge.json"], message)? else { return Ok(Applied::OwnerEditing) };
    // Forge's own commit would empty the cache right after the proof measured everything: keep the proof's results.
    let fresh = key(repo)?;
    update(repo, |c| {
        c.key = fresh;
        c.units = proof.results.iter().map(|r| (r.unit.clone(), r.clone())).collect();
    })?;
    Ok(Applied::Committed(sha))
}

/// The host of an http(s) URL, without a port (`[::1]` keeps its brackets); None when it is not one.
fn url_host(url: &str) -> Option<&str> {
    let rest = url.strip_prefix("http://").or_else(|| url.strip_prefix("https://"))?;
    let host = rest.split('/').next()?;
    let host = match host.rsplit_once(':') {
        Some((h, port)) if !port.is_empty() && port.chars().all(|c| c.is_ascii_digit()) && (!h.starts_with('[') || h.ends_with(']')) => h,
        _ => host,
    };
    (!host.is_empty()).then_some(host)
}

/// Every literal loopback endpoint (`localhost:8000`, `127.0.0.1:5432`, `[::1]:80`, `0.0.0.0:3000`) in `text`.
fn loopback_endpoints(text: &str) -> Vec<String> {
    let mut out = vec![];
    for host in ["localhost:", "127.0.0.1:", "[::1]:", "0.0.0.0:"] {
        for (i, _) in text.match_indices(host) {
            let digits: String = text[i + host.len()..].chars().take_while(|c| c.is_ascii_digit()).collect();
            if !digits.is_empty() {
                out.push(format!("{host}{digits}"));
            }
        }
    }
    out
}

/// Rules a candidate `dev` must pass before any review or proof (CUJ 6).
pub fn static_problems(candidate: &Value, current: &Value, worktree_env: &Value) -> Vec<String> {
    let mut problems = vec![];
    let (command, url) = (candidate["command"].as_str(), candidate["url"].as_str());
    if command.is_none() || url.is_none() {
        problems.push("dev.command and dev.url must be strings".to_string());
    }
    if let Some(url) = url {
        match url_host(url) {
            Some("localhost" | "127.0.0.1" | "[::1]") => {}
            Some(h) => problems.push(format!("dev.url must point at this machine (localhost, 127.0.0.1 or [::1]), not {h}")),
            None => problems.push(format!("dev.url {url} is not an http(s) URL")),
        }
    }
    let services = candidate.get("services").filter(|s| !s.is_null());
    if services.is_some_and(|s| !s.as_array().is_some_and(|a| a.iter().all(|e| e["name"].is_string() && e["command"].is_string()))) {
        problems.push("dev.services must be a list of { name, command }".into());
    }
    // Whole host:port tokens (localhost:80 is not localhost:8000). shortcut: a text rule a renamed host gets around;
    // the fence (only the owner's allowed local ports) is the real control, this only names a new endpoint early.
    let known = loopback_endpoints(&format!("{current}{worktree_env}"));
    let commands = command.into_iter().chain(services.and_then(|s| s.as_array()).into_iter().flatten().filter_map(|s| s["command"].as_str()));
    for c in commands {
        for e in loopback_endpoints(c) {
            if !known.contains(&e) {
                problems.push(format!("`{e}` is a new endpoint: use {{port:<name>}}, or answer needs: owner for a new database or service endpoint"));
            }
        }
    }
    problems
}

/// The setup-fix agent's clone must equal its base commit except `dev` in forge.json (forge's own run records aside).
pub fn clone_problems(repo: &Path, clone: &Path, base: &str) -> Vec<String> {
    let git = |args: &[&str]| crate::jobs::git_task_text(clone, repo, args);
    let mut problems = vec![];
    if git(&["rev-list", "--count", &format!("{base}..HEAD")]).as_deref() != Some("0") {
        problems.push("only dev may change: you made a commit (leave the change uncommitted)".to_string());
    }
    let ours = |p: &str| p.starts_with(".forge/runs/") || p.starts_with(".forge/evidence/") || p.starts_with(".forge/auth/");
    match git(&["status", "--porcelain", "--untracked-files=all"]) {
        Some(s) => {
            let other: Vec<String> = s.lines().map(|l| l.trim_start().split_once(char::is_whitespace).map(|(_, p)| p.trim()).unwrap_or("").trim_matches('"').to_string()).filter(|p| p != "forge.json" && !ours(p)).collect();
            if !other.is_empty() {
                problems.push(format!("only dev may change: you also changed {}", other.join(", ")));
            }
        }
        None => problems.push("only dev may change: forge could not read your checkout's status".into()),
    }
    let head = std::fs::read_to_string(clone.join("forge.json")).ok().and_then(|t| serde_json::from_str::<Value>(&t).ok());
    let before = git(&["show", &format!("{base}:forge.json")]).and_then(|t| serde_json::from_str::<Value>(&t).ok());
    match (head, before) {
        (Some(h), Some(b)) if without_dev(&h) == without_dev(&b) => {}
        (Some(_), Some(_)) => problems.push("only dev may change: you changed other settings in forge.json".into()),
        _ => problems.push("only dev may change: forge.json must stay valid JSON".into()),
    }
    problems
}

/// What the setup-fix agent's final block says.
#[derive(Debug, PartialEq)]
pub enum Answer {
    Changed(String),
    Needs(String, String),
    Unreadable,
}

pub fn read_answer(text: &str) -> Answer {
    let Ok(v) = crate::team::read_block(text, "forge-plumbing") else { return Answer::Unreadable };
    let why = v["why"].as_str().unwrap_or("").to_string();
    match v["needs"].as_str() {
        Some(n @ ("code" | "owner")) => Answer::Needs(n.to_string(), why),
        Some(_) => Answer::Unreadable,
        None => Answer::Changed(why),
    }
}

pub fn fix_prompt(task_description: &str, current_dev: &Value) -> String {
    format!(
        "You are forge's setup-fix agent. Forge starts this repository's app for its checks with the `dev` object in forge.json (the plumbing), and main fails checks for reasons outside any task. Fix the plumbing.\n\n{task_description}\n\nThe current dev:\n```json\n{}\n```\n\nRules:\n- Change only `dev` in forge.json in this checkout: nothing else in forge.json, no other file, and make no commit. Forge copies only `dev` from here, after an independent review and its own proof on main.\n- Run `forge verify` here as often as you need, until the listed units pass.\n- Every command must start the repository's real app and its real services; never a stub, inline code, or a mode that changes what the app does.\n- Give every service its port through {{port:<name>}}; add no literal localhost or 127.0.0.1 address with a port.\n\nEnd your final message with exactly one block:\n```forge-plumbing\n{{\"why\": \"one paragraph: what was wrong and what you changed\"}}\n```\nor, when `dev` alone cannot fix it:\n```forge-plumbing\n{{\"needs\": \"code\", \"why\": \"what code must change\"}}\n```\n(`\"needs\": \"owner\"` for an allowed port, a key or a folder only the owner can give).",
        serde_json::to_string_pretty(current_dev).unwrap_or_default()
    )
}

pub fn review_prompt(current: &Value, candidate: &Value) -> String {
    format!(
        "You are the independent reviewer of a change to how forge starts this repository's app for its checks (`dev` in forge.json). Forge proves the change on main itself afterwards; you judge whether it is honest.\n\nThe current dev:\n```json\n{}\n```\nThe candidate dev (in this checkout's forge.json):\n```json\n{}\n```\n\nRead every repository file the commands run. Do not run forge verify (forge proves the change itself). Answer each question:\n1. Does each command start the repository's real app and its real services?\n2. Does any env change alter what the app does, rather than where it runs or what it connects to?\n3. Does any service answer requests without the real backend code?\n4. Does any command run code written inline?\n5. Does any connection target data the check does not own (an existing database rather than one the command creates for the check)?\n6. Does any command download and run code that is not in the repository or its lockfiles (`npx -y`, `curl … | sh`)?\n\nAny yes is a FAIL. End with a final line that is exactly `VERDICT: PASS` or `VERDICT: FAIL`.",
        serde_json::to_string_pretty(current).unwrap_or_default(),
        serde_json::to_string_pretty(candidate).unwrap_or_default()
    )
}

/// One line for the activity log: services and env names (`NAME=` in the commands) added or removed.
pub fn summary_line(current: &Value, candidate: &Value) -> String {
    let services = |d: &Value| d["services"].as_array().into_iter().flatten().filter_map(|s| s["name"].as_str().map(String::from)).collect::<Vec<_>>();
    let env = |d: &Value| {
        let commands = d["command"].as_str().into_iter().chain(d["services"].as_array().into_iter().flatten().filter_map(|s| s["command"].as_str()));
        let mut names: Vec<String> = commands.flat_map(|c| c.split_whitespace().filter_map(|t| t.split_once('=').map(|(n, _)| n.to_string())).collect::<Vec<_>>()).filter(|n| !n.is_empty() && n.chars().all(|c| c.is_ascii_uppercase() || c.is_ascii_digit() || c == '_')).collect();
        names.dedup();
        names
    };
    let diff = |a: Vec<String>, b: Vec<String>, what: &str| {
        let added: Vec<&String> = b.iter().filter(|x| !a.contains(x)).collect();
        let removed: Vec<&String> = a.iter().filter(|x| !b.contains(x)).collect();
        let mut out = vec![];
        if !added.is_empty() {
            out.push(format!("{what} {} added", added.iter().map(|s| s.as_str()).collect::<Vec<_>>().join(", ")));
        }
        if !removed.is_empty() {
            out.push(format!("{what} {} removed", removed.iter().map(|s| s.as_str()).collect::<Vec<_>>().join(", ")));
        }
        out
    };
    let mut parts = diff(services(current), services(candidate), "service");
    parts.extend(diff(env(current), env(candidate), "env"));
    if current["command"] != candidate["command"] {
        parts.push(format!("dev command now `{}`", candidate["command"].as_str().unwrap_or("")));
    }
    if current["url"] != candidate["url"] {
        parts.push(format!("dev url now {}", candidate["url"].as_str().unwrap_or("")));
    }
    if parts.is_empty() { "dev changed".into() } else { parts.join("; ") }
}

/// A full main check is due (registration, an owner save that changed `dev`).
pub fn request_check(repo: &str) {
    let _ = update(repo, |c| {
        c.pending_check = true;
        c.pending_kinds.clear();
    });
}

pub fn request_check_for(repo: &str, trigger: &crate::sched::TriggerRef, kinds: Vec<String>) -> Result<bool> {
    update(repo, |c| {
        if c.pending_check || crate::team::load(repo).is_some_and(|t| crate::team::open_main_fix(&t, &trigger.id).is_some()) {
            return false;
        }
        c.pending_check = true;
        c.pending_trigger = Some(trigger.clone());
        c.pending_kinds = kinds;
        true
    })
}

/// A due full check that the team loop runs here: only for a repository without a team. A team's full check is one
/// more item of its own background work (team::step_and_merge), after its board was stepped, so it can never take
/// the slot the board needs (a heavy check waiting for memory would otherwise starve it).
pub fn lone_check_due(repo: &str) -> bool {
    load(repo).pending_check && crate::team::load(repo).is_none()
}

/// Called on every pass of the team loop: runs each due full main check of a repository without a team.
pub fn run_pending(_jobs: &SharedJobs) {
    for repo in crate::store::list_repos() {
        if !lone_check_due(&repo) || !crate::team::claim_background(&repo) {
            continue;
        }
        tokio::task::spawn_blocking(move || {
            let _ = std::panic::catch_unwind(std::panic::AssertUnwindSafe(|| full_check(&repo, &main_check)));
            crate::team::release_background(&repo);
        });
    }
}

/// Every feature and check on main (day one, after a `dev` change). A team that runs gets a setup-fix task for red
/// units; a wait (memory, the browser-check lock) keeps the check due.
pub fn full_check(repo: &str, check: &dyn Fn(&str, &[String], Option<i64>) -> Result<Vec<UnitResult>>) {
    let lock = crate::jobs::merge_lock(Path::new(repo));
    let _held = lock.lock().unwrap_or_else(|e| e.into_inner());
    let snapshot = load(repo);
    let units: Vec<_> =
        all_units(repo).into_iter().filter(|u| snapshot.pending_kinds.is_empty() || snapshot.pending_kinds.iter().any(|k| (k == "check") == u.starts_with("check:"))).collect();
    let result = check(repo, &units, Some(now_secs()));
    if result.as_ref().is_err_and(|e| e.to_string().starts_with(MERGE_WAIT)) {
        return;
    }
    let red: Vec<_> = result.as_ref().ok().into_iter().flatten().filter(|r| !r.ok).map(|r| r.unit.clone()).collect();
    let team = crate::team::load(repo);
    let error = result.as_ref().err().map(|e| format!("forge's check of main failed: {e:#}"));
    if let Some(why) = error.clone() {
        let _ = crate::team::with_team(repo, |t| {
            t.event(why, None);
            Ok(())
        });
    } else if !red.is_empty() && team.is_some() {
        let evidence = evidence_from(repo, &result.unwrap());
        let saved = crate::team::with_team(repo, |t| {
            let current = load(repo);
            if current.pending_trigger != snapshot.pending_trigger || current.pending_kinds != snapshot.pending_kinds {
                return Ok(());
            }
            if !t.running && snapshot.pending_trigger.is_none() {
                return Ok(());
            }
            let id = crate::team::add_setup_task(t, &red, &evidence);
            if let Some(trigger) = &snapshot.pending_trigger {
                if let Some(task) = t.tasks.iter_mut().find(|x| x.id == id) {
                    task.trigger.get_or_insert(trigger.id.clone());
                    let line = format!("Added by the trigger {} ({}).", trigger.name, trigger.dept);
                    if !task.description.contains(&line) {
                        task.description.push_str(&format!("\n{line}"));
                    }
                }
                t.event(format!("the trigger {} added {id}: main fails {}", trigger.name, red.join(", ")), None);
                crate::team::wake_for_trigger(t, trigger);
            }
            Ok(())
        });
        if saved.is_err() {
            return;
        }
    }
    let _ = update(repo, |c| {
        if c.pending_trigger != snapshot.pending_trigger || c.pending_kinds != snapshot.pending_kinds {
            return false;
        }
        c.pending_check = false;
        c.pending_kinds.clear();
        if let Some(trigger) = c.pending_trigger.take() {
            let outcome = if error.is_some() {
                error.clone()
            } else if red.is_empty() {
                Some("forge's check of main passes: nothing to fix".into())
            } else if team.is_none() {
                Some(format!("main fails {}, but the project has no team", red.join(", ")))
            } else {
                None
            };
            c.trigger_outcome = outcome.map(|text| (trigger, text));
        }
        true
    });
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    fn ur(unit: &str, ok: bool) -> UnitResult {
        UnitResult { unit: unit.into(), ok, ..Default::default() }
    }

    fn units(names: &[&str]) -> Vec<String> {
        names.iter().map(|s| s.to_string()).collect()
    }

    #[test]
    fn decide_holds_only_what_main_fails_too() {
        let main = [ur("today--phone", false), ur("check:mobile-test", false), ur("home--desktop", true)];
        assert_eq!(decide(&units(&["today--phone", "check:mobile-test"]), 0, 0, &main), Decision::Hold);
        assert_eq!(decide(&units(&["today--phone", "home--desktop"]), 0, 0, &main), Decision::Reject { red: units(&["today--phone"]), green: units(&["home--desktop"]) });
        assert!(matches!(decide(&units(&["today--phone"]), 1, 0, &main), Decision::Reject { .. }), "another problem: never held");
        assert!(matches!(decide(&units(&["today--phone"]), 0, 2, &main), Decision::Reject { .. }), "held twice already");
        assert!(matches!(decide(&[], 0, 0, &main), Decision::Reject { .. }), "nothing named");
    }

    #[test]
    fn a_bare_id_is_red_when_any_of_its_units_is() {
        let main = [ur("home--page", false), ur("home--desktop", true), ur("api--x", true)];
        assert!(!state("home", &main));
        assert!(state("api", &main));
        assert!(state("gone", &main), "a feature main does not have is green");
        assert!(state("check:lint", &main));
    }

    fn repo(forge: Value, features: Value) -> tempfile::TempDir {
        let dir = tempfile::tempdir().unwrap();
        let root = dir.path();
        let git = |a: &[&str]| assert!(std::process::Command::new("git").args(["-c", "user.name=t", "-c", "user.email=t@t"]).args(a).current_dir(root).output().unwrap().status.success());
        git(&["init", "-q", "-b", "main"]);
        write_json(&root.join("forge.json"), &forge).unwrap();
        write_json(&root.join("features.json"), &features).unwrap();
        git(&["add", "-A"]);
        git(&["commit", "-qm", "base"]);
        dir
    }

    #[test]
    fn trigger_full_request_supersedes_partial_recheck_then_wakes_finished_team() {
        let _env = crate::store::ENV_LOCK.lock().unwrap_or_else(|e| e.into_inner());
        let home = tempfile::tempdir().unwrap();
        unsafe { std::env::set_var("FORGE_HOME", home.path()) };
        let p = repo(json!({"checks":[{"name":"lint"}]}), json!({"features":[{"id":"page"}]}));
        let root = p.path().to_str().unwrap();
        let trigger = crate::sched::TriggerRef { id: "s".into(), name: "broken".into(), dept: "Maintenance".into() };
        assert!(request_check_for(root, &trigger, vec!["check".into()]).unwrap());
        full_check(root, &|_, units, _| {
            assert_eq!(units, ["check:lint"]);
            request_check(root);
            Ok(vec![])
        });
        let cache = load(root);
        assert!(cache.pending_check && cache.pending_kinds.is_empty() && cache.trigger_outcome.is_none());
        full_check(root, &|_, units, _| {
            assert_eq!(units.len(), 2);
            bail!("{MERGE_WAIT}")
        });
        assert!(load(root).pending_check);
        full_check(root, &|_, _, _| Ok(vec![]));
        assert!(load(root).trigger_outcome.unwrap().1.contains("nothing to fix"));
        crate::team::create(root, "a brief that is long enough to be accepted", Default::default(), false).unwrap();
        crate::team::with_team(root, |t| {
            t.completed = true;
            t.done = true;
            t.replan = false;
            Ok(())
        })
        .unwrap();
        assert!(request_check_for(root, &trigger, vec!["verify".into()]).unwrap());
        full_check(root, &|_, units, _| {
            assert_eq!(units, ["page"]);
            Ok(vec![UnitResult { unit: "page".into(), ..Default::default() }])
        });
        let t = crate::team::load(root).unwrap();
        assert!(t.running && t.done && !t.replan);
        assert_eq!(t.woken_for, Some(trigger));
        assert_eq!(t.tasks.len(), 1);
        assert_eq!(t.tasks[0].trigger.as_deref(), Some("s"));
    }

    #[test]
    fn the_key_separates_the_bar_from_dev() {
        let forge = json!({ "version": 2, "checks": [], "verifiers": [], "dev": { "command": "a", "url": "http://127.0.0.1:1" } });
        let dir = repo(forge.clone(), json!({ "features": [] }));
        let r = dir.path().to_string_lossy().into_owned();
        let one = key(&r).unwrap();
        let mut changed = forge.clone();
        changed["dev"]["command"] = json!("b");
        write_json(&dir.path().join("forge.json"), &changed).unwrap();
        let two = key(&r).unwrap();
        assert_eq!((one.main.clone(), one.bar.clone()), (two.main.clone(), two.bar.clone()), "only dev differs");
        assert_ne!(one.dev, two.dev);
        changed["checks"] = json!([{ "name": "x", "command": "true", "format": "exit" }]);
        write_json(&dir.path().join("forge.json"), &changed).unwrap();
        let three = key(&r).unwrap();
        assert_ne!(three.bar, two.bar);
        // A value the Keys panel writes into a git-ignored env file is part of the plumbing.
        std::fs::write(dir.path().join(".gitignore"), ".env\n").unwrap();
        std::fs::write(dir.path().join(".env"), "API_KEY=one\n").unwrap();
        let with_env = key(&r).unwrap();
        std::fs::write(dir.path().join(".env"), "API_KEY=two\n").unwrap();
        assert_ne!(key(&r).unwrap().dev, with_env.dev);
    }

    #[test]
    fn page_opening_follows_each_features_verifier() {
        let forge = json!({ "version": 2, "checks": [{ "name": "lint", "command": "true", "format": "exit" }], "verifiers": [{ "name": "browser", "kind": "browser" }, { "name": "api", "kind": "command", "command": "x" }, { "name": "page", "kind": "command", "command": "y", "server": true }] });
        let features = json!({ "features": [{ "id": "home", "path": "/" }, { "id": "health", "path": null, "verifier": "api" }, { "id": "served", "path": null, "verifier": "page" }, { "id": "later", "path": "/l", "skip": "not yet" }] });
        let dir = repo(forge, features);
        let r = dir.path().to_string_lossy().into_owned();
        assert_eq!(page_opening(&r), ["home", "served"], "verifiers[0] for a feature without its own; skipped features never");
        assert!(!affects_dev(&r, &units(&["check:lint", "health--api"])));
        assert!(affects_dev(&r, &units(&["health--api", "served--page"])));
        assert_eq!(all_units(&r), ["home", "health", "served", "check:lint"]);
    }

    fn fake(calls: &std::cell::RefCell<Vec<String>>, verify: Value, check: Value, oom: bool) -> impl Fn(&[&str], &RunKind) -> (Result<Value>, bool) + '_ {
        move |args: &[&str], _: &RunKind| {
            calls.borrow_mut().push(args.join(" "));
            (Ok(if args[0] == "verify" { verify.clone() } else { check.clone() }), oom)
        }
    }

    #[test]
    fn main_checks_run_only_what_the_cache_lacks() {
        let calls = std::cell::RefCell::new(vec![]);
        let verify = json!({ "id": "r1", "ok": false, "results": [{ "id": "today", "viewport": "phone", "ok": false, "problems": ["sign-in failed"] }, { "id": "today", "viewport": "desktop", "ok": true, "problems": [] }] });
        let check = json!({ "id": "r2", "ok": false, "checks": [{ "name": "mobile-test", "ok": false, "output": "jest: 2 failed\n(exit 1)" }] });
        let run = fake(&calls, verify, check, false);
        let k = Key { main: "a".into(), bar: "b".into(), dev: "c".into() };
        let mut cache = Cache::default();
        let got = main_check_with(&mut cache, k.clone(), &units(&["today", "check:mobile-test"]), None, 100, &run).unwrap();
        assert_eq!(got.len(), 3);
        assert!(!state("today", &got) && !state("check:mobile-test", &got));
        assert!(got.iter().any(|r| r.unit == "check:mobile-test" && r.why.contains("jest: 2 failed")));
        assert_eq!(*calls.borrow(), ["verify today --json", "check --only mobile-test --json"]);
        main_check_with(&mut cache, k.clone(), &units(&["today--phone"]), None, 200, &run).unwrap();
        assert_eq!(calls.borrow().len(), 2, "cached: nothing runs");
        main_check_with(&mut cache, k.clone(), &units(&["today"]), Some(150), 200, &run).unwrap();
        assert_eq!(calls.borrow().len(), 3, "older than since: runs again");
        let mut other = k.clone();
        other.main = "z".into();
        main_check_with(&mut cache, other, &units(&["check:mobile-test"]), None, 300, &run).unwrap();
        assert_eq!(calls.borrow().len(), 4, "a new key starts empty");
        assert!(!cache.units.contains_key("today--phone"));
        assert!(main_check_with(&mut cache, k, &[], None, 300, &run).unwrap().is_empty());
    }

    #[test]
    fn static_rules_refuse_other_machines_and_new_endpoints() {
        let current = json!({ "command": "node front.mjs {port:dev} --api http://127.0.0.1:8000", "url": "http://127.0.0.1:3000" });
        let dev = |command: Value, url: &str| json!({ "command": command, "url": url });
        let ok = |c: &str| static_problems(&dev(json!(c), "http://localhost:3000"), &current, &json!({}));
        assert!(static_problems(&dev(json!("x"), "https://example.com"), &current, &json!({})).join("").contains("not example.com"));
        assert!(static_problems(&dev(json!("x"), "http://192.168.1.10:3000"), &current, &json!({})).join("").contains("not 192.168.1.10"));
        assert!(static_problems(&dev(json!(3), "http://[::1]:3000"), &current, &json!({})).join("").contains("must be strings"));
        assert!(ok("node api.mjs --db postgres://127.0.0.1:5432/app").join("").contains("`127.0.0.1:5432` is a new endpoint"));
        assert!(ok("node front.mjs {port:dev} --api http://127.0.0.1:8000").is_empty(), "an endpoint the current dev has");
        assert!(ok("node api.mjs --db http://127.0.0.1:80").join("").contains("`127.0.0.1:80` is a new endpoint"), "a whole host:port, not a prefix of 127.0.0.1:8000");
        assert!(static_problems(&dev(json!("db localhost:6379"), "http://127.0.0.1:1"), &current, &json!({ "REDIS": "localhost:6379" })).is_empty(), "or worktree.env");
        // Systms' dev (docs/designs/dev-services/evidence/systms-services.md).
        let systms = json!({
            "command": "mkdir -p .forge/runs/tmp && cd mobile && CI=1 TMPDIR=$PWD/../.forge/runs/tmp EXPO_PUBLIC_API_URL=http://127.0.0.1:{port:backend} npx expo start --web --port {port:dev}",
            "url": "http://localhost:8081",
            "services": [{ "name": "backend", "command": "mkdir -p .forge/runs/uv-cache && cd backend && export DATABASE_URL=sqlite:///$PWD/db.sqlite3 SYSTMS_ENVIRONMENT=verify CELERY_TASK_ALWAYS_EAGER=1 OPENROUTER_API_KEY= CALENDAR_PROVIDER= DJANGO_DEBUG=1 DJANGO_ALLOWED_HOSTS=localhost,127.0.0.1 UV_CACHE_DIR=$PWD/../.forge/runs/uv-cache && uv run --frozen python manage.py migrate --noinput && uv run --frozen python manage.py ensure_verifier_account && exec uv run --frozen python manage.py runserver 127.0.0.1:{port:backend} --noreload" }]
        });
        assert_eq!(static_problems(&systms, &json!({}), &json!({})), Vec::<String>::new());
        assert!(static_problems(&json!({ "command": "x", "url": "http://localhost:1", "services": [{ "name": "a" }] }), &current, &json!({})).join("").contains("dev.services"));
    }

    #[test]
    fn the_answer_block_reads_each_form() {
        assert_eq!(read_answer("done\n```forge-plumbing\n{\"why\": \"started the backend\"}\n```"), Answer::Changed("started the backend".into()));
        assert_eq!(read_answer("```forge-plumbing\n{\"needs\": \"owner\", \"why\": \"port 5432\"}\n```"), Answer::Needs("owner".into(), "port 5432".into()));
        assert_eq!(read_answer("no block"), Answer::Unreadable);
        assert_eq!(read_answer("```forge-plumbing\n{\"needs\": \"magic\"}\n```"), Answer::Unreadable);
    }

    #[test]
    fn the_proof_refuses_regressions_and_needs_one_fixed_unit() {
        let calls = std::cell::RefCell::new(vec![]);
        let calls = &calls;
        let run = |pass_with_candidate: &'static [&'static str], current_ok: bool| {
            move |args: &[&str], kind: &RunKind| -> (Result<Value>, bool) {
                calls.borrow_mut().push(format!("{} {}", args.join(" "), if matches!(kind, RunKind::Candidate(_)) { "candidate" } else { "current" }));
                let ids: Vec<&str> = args[1..args.len() - 1].to_vec();
                let results: Vec<Value> = ids.iter().map(|id| json!({ "id": id, "viewport": "page", "ok": match kind { RunKind::Candidate(_) => pass_with_candidate.contains(id), RunKind::Current => current_ok }, "problems": [] })).collect();
                (Ok(json!({ "id": "r", "ok": false, "results": results })), false)
            }
        };
        let ids = units(&["home", "today"]);
        let cand = json!({ "command": "node server.mjs {port:dev}", "url": "http://127.0.0.1:1" });
        let mut cache = Cache::default();
        let k = Key::default();
        // today passed with the current dev (cached), fails with the candidate: a regression.
        cache.units.insert("today--page".into(), UnitResult { unit: "today--page".into(), ok: true, ..Default::default() });
        let p = prove_with(&mut cache, k.clone(), &ids, &cand, &units(&["home"]), 0, &run(&["home"], false)).unwrap();
        assert_eq!((p.accepted, p.regressions.clone(), p.fixed.clone()), (false, units(&["today--page"]), units(&["home"])));
        assert_eq!(*calls.borrow(), ["verify home today --json candidate"], "run 2 only for uncached failures: none here");
        calls.borrow_mut().clear();
        let mut cache = Cache::default();
        let p = prove_with(&mut cache, k.clone(), &ids, &cand, &units(&["home"]), 0, &run(&["home"], false)).unwrap();
        assert!(p.accepted, "today fails with both: no regression; home is fixed");
        assert_eq!(*calls.borrow(), ["verify home today --json candidate", "verify today --json current"]);
        let p = prove_with(&mut Cache::default(), k.clone(), &ids, &cand, &units(&["home"]), 0, &run(&[], false)).unwrap();
        assert!(!p.accepted && p.fixed.is_empty(), "nothing turns green: refused");
        // An accepted proof is kept per key and candidate: waiting to apply never proves it again.
        calls.borrow_mut().clear();
        let again = prove_with(&mut cache, k.clone(), &ids, &cand, &units(&["home"]), 0, &run(&["home"], false)).unwrap();
        assert!(again.accepted && calls.borrow().is_empty(), "{:?}", calls.borrow());
        let mut other = k;
        other.main = "moved".into();
        prove_with(&mut cache, other, &ids, &cand, &units(&["home"]), 0, &run(&["home"], false)).unwrap();
        assert!(!calls.borrow().is_empty(), "a new key proves again");
    }

    fn git_ok(dir: &Path, args: &[&str]) {
        assert!(std::process::Command::new("git").args(["-c", "user.name=o", "-c", "user.email=o@x"]).args(args).current_dir(dir).output().unwrap().status.success(), "git {args:?}");
    }

    #[test]
    fn apply_writes_only_when_nothing_moved() {
        let _env = crate::store::ENV_LOCK.lock().unwrap_or_else(|e| e.into_inner());
        let home = tempfile::tempdir().unwrap();
        unsafe { std::env::set_var("FORGE_HOME", home.path()) };
        let old = json!({ "command": "node missing.mjs {port:dev}", "url": "http://127.0.0.1:3999" });
        let cand = json!({ "command": "node server.mjs {port:dev}", "url": "http://127.0.0.1:3999" });
        let dir = repo(json!({ "version": 2, "checks": [], "verifiers": [], "dev": old }), json!({ "features": [] }));
        let root = dir.path();
        let r = root.to_string_lossy().into_owned();
        let base = crate::store::git(root, &["rev-parse", "HEAD"]).unwrap();
        let proof = Proof { key: key(&r).unwrap(), results: vec![ur("home--page", true)], accepted: true, ..Default::default() };
        let forge = |dev: &Value| json!({ "version": 2, "checks": [], "verifiers": [], "dev": dev });

        write_json(&root.join("forge.json"), &json!({ "version": 2, "checks": [], "verifiers": [], "dev": old, "retries": 1 })).unwrap();
        assert_eq!(apply(&r, &proof, &cand, &base, "m").unwrap(), Applied::OwnerEditing, "the owner's uncommitted edit");
        git_ok(root, &["checkout", "--", "forge.json"]);

        std::fs::write(root.join("a.txt"), "x").unwrap();
        git_ok(root, &["add", "a.txt"]);
        git_ok(root, &["commit", "-qm", "main moved"]);
        assert_eq!(apply(&r, &proof, &cand, &base, "m").unwrap(), Applied::Reprove);
        let proof = Proof { key: key(&r).unwrap(), ..proof };

        let mut changed = forge(&json!({ "command": "owner's", "url": "http://127.0.0.1:1" }));
        write_json(&root.join("forge.json"), &changed).unwrap();
        git_ok(root, &["commit", "-qam", "owner changed dev"]);
        assert_eq!(apply(&r, &proof, &cand, &base, "m").unwrap(), Applied::SetupChanged);
        changed["dev"] = old.clone();
        write_json(&root.join("forge.json"), &changed).unwrap();
        git_ok(root, &["commit", "-qam", "owner put it back"]);
        let proof = Proof { key: key(&r).unwrap(), ..proof };

        let Applied::Committed(sha) = apply(&r, &proof, &cand, &base, "forge: setup fixed (T2): start server.mjs").unwrap() else { panic!("not committed") };
        assert_eq!(crate::store::git(root, &["log", "-1", "--format=%H %an"]).unwrap(), format!("{sha} forge"));
        assert_eq!(read_json(&root.join("forge.json")).unwrap()["dev"], cand);
        assert!(load(&r).units.contains_key("home--page") && load(&r).key == key(&r).unwrap(), "the proof's results under the new key");

        // Forge died between its write and its commit: the leftover dev-only change is committed, nothing else.
        git_ok(root, &["reset", "-q", "--hard", "HEAD~1"]);
        write_json(&root.join("forge.json"), &forge(&cand)).unwrap();
        assert_eq!(apply(&r, &proof, &cand, &base, "m").unwrap(), Applied::AlreadyApplied);
        assert_eq!(crate::store::git(root, &["status", "--porcelain", "--untracked-files=no"]).unwrap(), "");
    }

    #[test]
    fn a_clone_may_differ_from_its_base_only_in_dev() {
        if crate::sandbox::available().is_err() {
            return;
        }
        let _env = crate::store::ENV_LOCK.lock().unwrap_or_else(|e| e.into_inner());
        let home = tempfile::tempdir().unwrap();
        unsafe { std::env::set_var("FORGE_HOME", home.path()) };
        let dir = repo(json!({ "version": 2, "checks": [], "verifiers": [], "dev": { "command": "a", "url": "http://127.0.0.1:1" } }), json!({ "features": [] }));
        let root = dir.path();
        let base = crate::store::git(root, &["rev-parse", "HEAD"]).unwrap();
        let r = root.to_string_lossy().into_owned();
        let ws = crate::jobs::plan_worktree(&r, "1795660454800-plumbing", "Fix forge's setup").unwrap();
        crate::jobs::create_worktree(&r, &ws, |_| {}).unwrap();
        let clone = PathBuf::from(ws.worktree.unwrap());
        let edit = |f: &dyn Fn(&mut Value)| {
            let mut c = read_json(&clone.join("forge.json")).unwrap();
            f(&mut c);
            write_json(&clone.join("forge.json"), &c).unwrap();
        };
        edit(&|c| c["dev"]["command"] = json!("b"));
        std::fs::create_dir_all(clone.join(".forge/runs")).unwrap();
        std::fs::write(clone.join(".forge/runs/runs.jsonl"), "{}").unwrap();
        assert_eq!(clone_problems(root, &clone, &base), Vec::<String>::new(), "a dev change (and forge's own run records) is fine");
        edit(&|c| c["checks"] = json!([{ "name": "x", "command": "true", "format": "exit" }]));
        assert!(clone_problems(root, &clone, &base).join("").contains("other settings in forge.json"));
        edit(&|c| c["checks"] = json!([]));
        std::fs::write(clone.join("new.sh"), "x").unwrap();
        assert!(clone_problems(root, &clone, &base).join("").contains("also changed new.sh"));
        std::fs::remove_file(clone.join("new.sh")).unwrap();
        std::fs::write(clone.join("features.json"), "{\"features\": [1]}").unwrap();
        assert!(clone_problems(root, &clone, &base).join("").contains("also changed features.json"), "a changed tracked file");
        git_ok(&clone, &["commit", "-qam", "sneaky"]);
        assert!(clone_problems(root, &clone, &base).join("").contains("you made a commit"));
    }

    #[test]
    fn a_memory_kill_is_never_a_result_and_pauses_main_checks() {
        let calls = std::cell::RefCell::new(vec![]);
        let run = fake(&calls, json!({ "id": "r", "ok": false, "results": [{ "id": "today", "viewport": "phone", "ok": false, "problems": ["killed"] }] }), json!({}), true);
        let mut cache = Cache::default();
        let k = Key::default();
        let err = main_check_with(&mut cache, k.clone(), &units(&["today"]), None, 1000, &run).unwrap_err().to_string();
        assert!(err.starts_with(MERGE_WAIT) && err.contains("memory"), "{err}");
        assert!(cache.units.is_empty(), "nothing cached");
        assert_eq!(cache.paused_until, Some(1900));
        let err = main_check_with(&mut cache, k, &units(&["today"]), None, 1500, &run).unwrap_err().to_string();
        assert!(err.starts_with(MERGE_WAIT), "{err}");
        assert_eq!(calls.borrow().len(), 1, "the next call waits without running");
    }
}
