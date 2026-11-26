mod auth;
mod jobs;
mod mine;
mod sched;
mod store;

use axum::body::Body;
use axum::extract::{Path as UrlPath, Query, State};
use axum::http::{StatusCode, Uri, header};
use axum::response::{IntoResponse, Response};
use axum::routing::{get, post};
use axum::{Json, Router};
use jobs::{Jobs, SharedJobs, agent_args, forge_cli, rule_prompt, task_prompt};
use rust_embed::RustEmbed;
use serde::Deserialize;
use serde_json::{Value, json};
use std::path::{Path, PathBuf};
use store::*;

#[derive(RustEmbed)]
#[folder = "$CARGO_MANIFEST_DIR/../web/dist"]
struct Assets;

pub struct ApiError(pub StatusCode, pub String);

impl IntoResponse for ApiError {
    fn into_response(self) -> Response {
        (self.0, Json(json!({ "error": self.1 }))).into_response()
    }
}

impl From<anyhow::Error> for ApiError {
    fn from(e: anyhow::Error) -> Self {
        ApiError(StatusCode::BAD_REQUEST, format!("{e:#}"))
    }
}

type ApiResult<T = Json<Value>> = Result<T, ApiError>;

fn repo(id: usize) -> Result<PathBuf, ApiError> {
    let root = repo_at(id).map_err(|e| ApiError(StatusCode::NOT_FOUND, e.to_string()))?;
    if !root.is_dir() {
        return Err(ApiError(StatusCode::NOT_FOUND, format!("{} no longer exists", root.display())));
    }
    Ok(root)
}

fn root_str(root: &Path) -> String {
    root.to_string_lossy().into_owned()
}

async fn list_repos_api(State(jobs): State<SharedJobs>) -> ApiResult {
    let settings = jobs::app_settings();
    let repos: Vec<Value> = list_repos()
        .iter()
        .enumerate()
        .map(|(i, r)| {
            let root = PathBuf::from(r);
            let name = root.file_name().map(|n| n.to_string_lossy().into_owned()).unwrap_or_default();
            let today = jobs.spent_since(r, jobs::day_start());
            let spend = json!({ "today": today, "week": jobs.spent_since(r, jobs::day_start() - 6 * 86_400), "dailyLimit": settings["dailyRepoUsd"], "taskLimit": settings["maxTaskUsd"] });
            json!({ "id": i, "root": r, "name": name, "exists": root.is_dir(), "stats": root.is_dir().then(|| stats(&root)), "spend": spend })
        })
        .collect();
    Ok(Json(json!(repos)))
}

#[derive(Deserialize)]
struct AddRepo {
    path: String,
}

async fn add_repo(State(jobs): State<SharedJobs>, Json(body): Json<AddRepo>) -> ApiResult {
    let path = PathBuf::from(body.path.trim().replace('~', &std::env::var("HOME").unwrap_or_default()));
    if !path.is_dir() {
        return Err(ApiError(StatusCode::BAD_REQUEST, format!("{} is not a folder", path.display())));
    }
    let top = git(&path, &["rev-parse", "--show-toplevel"]).ok_or_else(|| ApiError(StatusCode::BAD_REQUEST, "not inside a git repository".into()))?;
    let mut repos = list_repos();
    if !repos.contains(&top) {
        repos.push(top.clone());
        set_repos(&repos)?;
    }
    let id = repos.iter().position(|r| r == &top).unwrap();
    let job = if PathBuf::from(&top).join("forge.json").exists() {
        None
    } else {
        let (prog, mut args) = forge_cli();
        args.push("init".into());
        Some(jobs.start(&top, "init", "Set up forge", prog, args, false, None, None)?)
    };
    Ok(Json(json!({ "id": id, "root": top, "job": job })))
}

async fn remove_repo(UrlPath(id): UrlPath<usize>) -> ApiResult {
    let mut repos = list_repos();
    if id >= repos.len() {
        return Err(ApiError(StatusCode::NOT_FOUND, "unknown repo".into()));
    }
    repos.remove(id);
    set_repos(&repos)?;
    Ok(Json(json!({ "ok": true })))
}

#[derive(Deserialize)]
struct RunsQuery {
    limit: Option<usize>,
}

async fn runs_api(UrlPath(id): UrlPath<usize>, Query(q): Query<RunsQuery>) -> ApiResult {
    let root = repo(id)?;
    let runs: Vec<Value> = read_runs(&root).iter().rev().take(q.limit.unwrap_or(200)).map(summarize_run).collect();
    Ok(Json(json!(runs)))
}

async fn run_api(UrlPath((id, run_id)): UrlPath<(usize, String)>) -> ApiResult {
    let root = repo(id)?;
    read_runs(&root).into_iter().find(|r| r["id"] == run_id.as_str()).map(Json).ok_or(ApiError(StatusCode::NOT_FOUND, "unknown run".into()))
}

async fn evidence(UrlPath((id, run, feature, file)): UrlPath<(usize, String, String, String)>) -> Result<Response, ApiError> {
    let root = repo(id)?;
    let path = safe_evidence_path(&root, &run, &feature, &file).ok_or(ApiError(StatusCode::NOT_FOUND, "no such evidence".into()))?;
    let bytes = tokio::fs::read(&path).await.map_err(|e| ApiError(StatusCode::NOT_FOUND, e.to_string()))?;
    let mime = evidence_type(&file).unwrap_or("application/octet-stream");
    Ok((
        [(header::CONTENT_TYPE, mime), (header::CACHE_CONTROL, "max-age=3600"), (header::X_CONTENT_TYPE_OPTIONS, "nosniff"), (header::CONTENT_SECURITY_POLICY, "sandbox; default-src 'none'; img-src 'self'; media-src 'self'")],
        bytes,
    )
        .into_response())
}

fn file_api(root: &Path, name: &str) -> ApiResult {
    Ok(Json(read_json(&root.join(name))?))
}

async fn get_config(UrlPath(id): UrlPath<usize>) -> ApiResult {
    file_api(&repo(id)?, "forge.json")
}

async fn put_config(UrlPath(id): UrlPath<usize>, Json(body): Json<Value>) -> ApiResult {
    let root = repo(id)?;
    validate_config(&body)?;
    write_json(&root.join("forge.json"), &body)?;
    Ok(Json(body))
}

async fn get_features(UrlPath(id): UrlPath<usize>) -> ApiResult {
    file_api(&repo(id)?, "features.json")
}

async fn put_features(UrlPath(id): UrlPath<usize>, Json(body): Json<Value>) -> ApiResult {
    let root = repo(id)?;
    validate_features(&body)?;
    write_json(&root.join("features.json"), &body)?;
    Ok(Json(body))
}

async fn get_rules(UrlPath(id): UrlPath<usize>) -> ApiResult {
    Ok(Json(rules(&repo(id)?)?))
}

#[derive(Deserialize)]
struct Toggle {
    name: Option<String>,
    on: bool,
}

async fn put_rule(UrlPath(id): UrlPath<usize>, Json(t): Json<Toggle>) -> ApiResult {
    let root = repo(id)?;
    set_rule(&root, t.name.as_deref().unwrap_or(""), t.on)?;
    Ok(Json(rules(&root)?))
}

async fn put_gate(UrlPath(id): UrlPath<usize>, Json(t): Json<Toggle>) -> ApiResult {
    let root = repo(id)?;
    set_gate(&root, t.on)?;
    Ok(Json(rules(&root)?))
}

async fn get_method(UrlPath(id): UrlPath<usize>) -> ApiResult {
    Ok(Json(method(&repo(id)?)?))
}

async fn put_method(UrlPath(id): UrlPath<usize>, Json(body): Json<Value>) -> ApiResult {
    Ok(Json(set_method(&repo(id)?, &body)?))
}

async fn list_presets() -> ApiResult {
    let (prog, mut args) = forge_cli();
    args.extend(["preset".into(), "list".into(), "--json".into()]);
    let out = tokio::process::Command::new(prog).args(args).output().await.map_err(|e| ApiError(StatusCode::INTERNAL_SERVER_ERROR, e.to_string()))?;
    Ok(Json(serde_json::from_slice(&out.stdout).map_err(|e| ApiError(StatusCode::INTERNAL_SERVER_ERROR, format!("forge preset list: {e}")))?))
}

#[derive(Deserialize)]
struct ApplyPreset {
    name: String,
}

async fn apply_preset(State(jobs): State<SharedJobs>, UrlPath(id): UrlPath<usize>, Json(body): Json<ApplyPreset>) -> ApiResult {
    let root = repo(id)?;
    if !body.name.chars().all(|c| c.is_ascii_alphanumeric() || c == '-') {
        return Err(ApiError(StatusCode::BAD_REQUEST, "bad preset name".into()));
    }
    let (prog, mut args) = forge_cli();
    args.extend(["preset".into(), "apply".into(), body.name.clone()]);
    let job = jobs.start(&root_str(&root), "init", &format!("Apply preset {}", body.name), prog, args, false, None, None)?;
    Ok(Json(json!({ "job": job })))
}

async fn get_debt(UrlPath(id): UrlPath<usize>) -> ApiResult {
    Ok(Json(debt(&repo(id)?)))
}

#[derive(Deserialize, Clone, Default)]
pub struct StartJob {
    pub kind: String,
    #[serde(default)]
    pub features: Vec<String>,
    #[serde(default)]
    pub changed: bool,
    #[serde(default)]
    pub prompt: String,
    #[serde(default)]
    pub title: Option<String>,
}

async fn start_job(State(jobs): State<SharedJobs>, UrlPath(id): UrlPath<usize>, Json(body): Json<StartJob>) -> ApiResult {
    let root = repo(id)?;
    let job = launch(&jobs, &root_str(&root), &body)?;
    Ok(Json(json!({ "job": job })))
}

/// Starts any job kind for a repository; shared by the API and the scheduler so both get the same checks.
pub fn launch(jobs: &SharedJobs, r: &str, body: &StartJob) -> Result<String, ApiError> {
    let r = r.to_string();
    let (prog, mut args) = forge_cli();
    let (title, agent, prompt, program) = match body.kind.as_str() {
        "check" => {
            args.push("check".into());
            ("Check".to_string(), false, None, prog)
        }
        "verify" => {
            let blockers: &[&str] = if jobs::app_settings()["isolation"] == "inplace" { &["verify", "agent", "rule"] } else { &["verify"] };
            if let Some(busy) = jobs.running(&r, blockers) {
                return Err(ApiError(StatusCode::CONFLICT, format!("wait for {busy} to finish: it uses the same dev server")));
            }
            args.push("verify".into());
            for f in &body.features {
                if !f.chars().all(|c| c.is_alphanumeric() || "-_".contains(c)) {
                    return Err(ApiError(StatusCode::BAD_REQUEST, format!("bad feature id {f}")));
                }
                args.push(f.clone());
            }
            if body.changed {
                args.push("--changed".into());
            }
            let what = if body.changed { "changed".to_string() } else if body.features.is_empty() { "all".to_string() } else { body.features.join(", ") };
            (format!("Verify {what}"), false, None, prog)
        }
        "discover" => {
            args.push("discover".into());
            ("Discover pages".to_string(), false, None, prog)
        }
        "init" => {
            args.push("init".into());
            ("Update forge setup".to_string(), false, None, prog)
        }
        "agent" | "rule" => {
            let text = body.prompt.trim().to_string();
            if text.is_empty() {
                return Err(ApiError(StatusCode::BAD_REQUEST, "write what the agent should do".into()));
            }
            ensure_agent_slot(jobs, &r)?;
            let title = body.title.clone().unwrap_or_else(|| format!("{}{}", if body.kind == "rule" { "Rule: " } else { "" }, text.lines().next().unwrap_or("").chars().take(90).collect::<String>()));
            let is_rule = body.kind == "rule";
            let t = text.clone();
            let repo_root = r.clone();
            return Ok(jobs.start_agent(&r, &body.kind, &title, Some(text), None, move |ws| agent_args(&if is_rule { rule_prompt(&t, &repo_root) } else { task_prompt(&t, ws) }, None))?);
        }
        other => return Err(ApiError(StatusCode::BAD_REQUEST, format!("unknown job kind {other}"))),
    };
    Ok(jobs.start(&r, &body.kind, &body.title.clone().unwrap_or(title), program, args, agent, None, prompt)?)
}

fn ensure_agent_slot(jobs: &SharedJobs, repo: &str) -> Result<(), ApiError> {
    let blockers: &[&str] = if jobs::app_settings()["isolation"] == "inplace" { &["agent", "rule", "verify", "init"] } else { &["init"] };
    if let Some(busy) = jobs.running(repo, blockers) {
        let why = if blockers.len() > 1 { "agents work in place (App settings), so one at a time per repository" } else { "the forge setup is being updated" };
        return Err(ApiError(StatusCode::CONFLICT, format!("{why}: {busy} is still running")));
    }
    Ok(())
}

#[derive(Deserialize)]
struct JobsQuery {
    repo: Option<usize>,
}

async fn list_jobs(State(jobs): State<SharedJobs>, Query(q): Query<JobsQuery>) -> ApiResult {
    let filter = match q.repo {
        Some(id) => Some(root_str(&repo(id)?)),
        None => None,
    };
    Ok(Json(json!(jobs.list(filter.as_deref()))))
}

#[derive(Deserialize)]
struct Since {
    since: Option<usize>,
}

async fn get_job(State(jobs): State<SharedJobs>, UrlPath(id): UrlPath<String>, Query(q): Query<Since>) -> ApiResult {
    jobs.get(&id, q.since.unwrap_or(0)).map(Json).ok_or(ApiError(StatusCode::NOT_FOUND, "unknown job".into()))
}

async fn cancel_job(State(jobs): State<SharedJobs>, UrlPath(id): UrlPath<String>) -> ApiResult {
    jobs.cancel(&id)?;
    Ok(Json(json!({ "ok": true })))
}

#[derive(Deserialize)]
struct Review {
    action: String,
    #[serde(default)]
    note: String,
}

async fn review_job(State(jobs): State<SharedJobs>, UrlPath(id): UrlPath<String>, Json(body): Json<Review>) -> ApiResult {
    match body.action.as_str() {
        "approve" => {
            let job = jobs.job(&id).ok_or(ApiError(StatusCode::NOT_FOUND, "unknown job".into()))?;
            if job.status == jobs::Status::Running {
                return Err(ApiError(StatusCode::CONFLICT, "the agent is still working".into()));
            }
            if job.worktree.as_deref().is_some_and(|w| Path::new(w).is_dir()) {
                let (j, jid) = (jobs.clone(), id.clone());
                let msg = tokio::task::spawn_blocking(move || j.merge(&jid, false)).await.map_err(|e| ApiError(StatusCode::INTERNAL_SERVER_ERROR, e.to_string()))??;
                return Ok(Json(json!({ "ok": true, "message": msg })));
            }
            jobs.set_review(&id, "approved")?;
            Ok(Json(json!({ "ok": true })))
        }
        "force-merge" => {
            let (j, jid) = (jobs.clone(), id.clone());
            let msg = tokio::task::spawn_blocking(move || j.merge(&jid, true)).await.map_err(|e| ApiError(StatusCode::INTERNAL_SERVER_ERROR, e.to_string()))??;
            Ok(Json(json!({ "ok": true, "message": msg })))
        }
        "dismiss" => {
            jobs.discard(&id)?;
            Ok(Json(json!({ "ok": true })))
        }
        "sendback" => {
            let note = body.note.trim().to_string();
            if note.is_empty() {
                return Err(ApiError(StatusCode::BAD_REQUEST, "say what to change".into()));
            }
            let parent = jobs.job(&id).ok_or(ApiError(StatusCode::NOT_FOUND, "unknown job".into()))?;
            let session = parent.session_id.clone().ok_or(ApiError(StatusCode::BAD_REQUEST, "this job has no agent session to continue".into()))?;
            if parent.worktree.is_none() {
                ensure_agent_slot(&jobs, &parent.repo)?;
            }
            if let Some(busy) = jobs.running(&parent.repo, &["agent", "rule"]).filter(|b| jobs.job(b).is_some_and(|j| j.worktree.is_some() && j.worktree == parent.worktree)) {
                return Err(ApiError(StatusCode::CONFLICT, format!("{busy} is still working in this worktree")));
            }
            jobs.set_review(&id, "sent back")?;
            let prompt = format!("The owner reviewed your work and sent it back:\n\n\"{note}\"\n\nFix it, then run forge check and forge verify --changed again{}. End with a short summary.", if parent.branch.is_some() { ", and commit on your branch" } else { "" });
            let title = format!("Send back: {}", note.chars().take(80).collect::<String>());
            let new = jobs.start_agent(&parent.repo.clone(), "agent", &title, Some(note), Some(&parent), move |_| agent_args(&prompt, Some(&session)))?;
            Ok(Json(json!({ "job": new })))
        }
        "rule" => {
            let note = body.note.trim().to_string();
            if note.is_empty() {
                return Err(ApiError(StatusCode::BAD_REQUEST, "describe the correction to turn into a rule".into()));
            }
            let repo_root = jobs.repo_of(&id).ok_or(ApiError(StatusCode::NOT_FOUND, "unknown job".into()))?;
            ensure_agent_slot(&jobs, &repo_root)?;
            let title = format!("Rule: {}", note.chars().take(80).collect::<String>());
            let n = note.clone();
            let rr = repo_root.clone();
            let new = jobs.start_agent(&repo_root, "rule", &title, Some(note), None, move |_| agent_args(&rule_prompt(&n, &rr), None))?;
            Ok(Json(json!({ "job": new })))
        }
        other => Err(ApiError(StatusCode::BAD_REQUEST, format!("unknown review action {other}"))),
    }
}

fn commits(dir: &Path, range: &str) -> Vec<Value> {
    git(dir, &["log", "-30", "--format=%h\x1f%s\x1f%cr\x1f%an", range])
        .unwrap_or_default()
        .lines()
        .filter_map(|l| {
            let p: Vec<&str> = l.split('\x1f').collect();
            (p.len() == 4).then(|| json!({ "sha": p[0], "subject": p[1], "when": p[2], "author": p[3] }))
        })
        .collect()
}

async fn job_diff(State(jobs): State<SharedJobs>, UrlPath(id): UrlPath<String>) -> ApiResult {
    let job = jobs.job(&id).ok_or(ApiError(StatusCode::NOT_FOUND, "unknown job".into()))?;
    let Some(wt) = job.worktree.as_deref().filter(|w| Path::new(w).is_dir()) else {
        return Ok(Json(json!({ "isolated": job.worktree.is_some(), "exists": false })));
    };
    let wt = Path::new(wt);
    let since_fork = job.base_branch.as_deref().and_then(|b| git(wt, &["merge-base", b, "HEAD"]));
    let base = since_fork.or_else(|| job.base.clone()).unwrap_or_else(|| "HEAD".into());
    Ok(Json(json!({
        "isolated": true,
        "exists": true,
        "branch": job.branch,
        "baseBranch": job.base_branch,
        "committed": git(wt, &["diff", "--stat", &format!("{base}..HEAD")]).unwrap_or_default(),
        "uncommitted": git(wt, &["diff", "--stat", "HEAD"]).unwrap_or_default(),
        "untracked": git(wt, &["ls-files", "--others", "--exclude-standard"]).unwrap_or_default().lines().count(),
        "commits": commits(wt, &format!("{base}..HEAD")).into_iter().filter(|c| !c["subject"].as_str().unwrap_or("").starts_with("Merge ")).collect::<Vec<_>>(),
    })))
}

async fn diff_api(UrlPath(id): UrlPath<usize>) -> ApiResult {
    let root = repo(id)?;
    let stat = git(&root, &["diff", "--stat", "HEAD"]).unwrap_or_default();
    let log = git(&root, &["log", "-15", "--format=%h\x1f%s\x1f%cr\x1f%an"]).unwrap_or_default();
    let commits: Vec<Value> = log
        .lines()
        .filter_map(|l| {
            let p: Vec<&str> = l.split('\x1f').collect();
            (p.len() == 4).then(|| json!({ "sha": p[0], "subject": p[1], "when": p[2], "author": p[3] }))
        })
        .collect();
    Ok(Json(json!({ "uncommitted": stat, "commits": commits })))
}

async fn get_settings() -> ApiResult {
    Ok(Json(jobs::app_settings()))
}

async fn put_settings(Json(body): Json<Value>) -> ApiResult {
    let mut body = body;
    if body.get("isolation").is_none() {
        body["isolation"] = json!("worktree");
    }
    jobs::save_app_settings(&body)?;
    Ok(Json(jobs::app_settings()))
}

async fn all_schedules() -> ApiResult {
    Ok(Json(sched::to_json(sched::all())))
}

async fn list_schedules(UrlPath(id): UrlPath<usize>) -> ApiResult {
    Ok(Json(sched::to_json(sched::for_repo(&root_str(&repo(id)?)))))
}

async fn create_schedule(UrlPath(id): UrlPath<usize>, Json(mut body): Json<sched::Schedule>) -> ApiResult {
    body.repo = root_str(&repo(id)?);
    body.id = String::new();
    Ok(Json(serde_json::to_value(sched::upsert(body)?).unwrap()))
}

async fn update_schedule(UrlPath(sid): UrlPath<String>, Json(mut body): Json<sched::Schedule>) -> ApiResult {
    let existing = sched::all().into_iter().find(|s| s.id == sid).ok_or(ApiError(StatusCode::NOT_FOUND, "unknown automation".into()))?;
    body.id = sid;
    body.repo = existing.repo;
    Ok(Json(serde_json::to_value(sched::upsert(body)?).unwrap()))
}

async fn delete_schedule(UrlPath(sid): UrlPath<String>) -> ApiResult {
    sched::remove(&sid)?;
    Ok(Json(json!({ "ok": true })))
}

async fn run_schedule(State(jobs): State<SharedJobs>, UrlPath(sid): UrlPath<String>) -> ApiResult {
    let job = tokio::task::spawn_blocking(move || sched::run_now(&jobs, &sid)).await.map_err(|e| ApiError(StatusCode::INTERNAL_SERVER_ERROR, e.to_string()))??;
    Ok(Json(json!({ "job": job })))
}

async fn start_mining(State(jobs): State<SharedJobs>, UrlPath(id): UrlPath<usize>) -> ApiResult {
    let root = repo(id)?;
    let r = root_str(&root);
    if let Some(busy) = jobs.running(&r, &["mine"]) {
        return Err(ApiError(StatusCode::CONFLICT, format!("already reading your history ({busy})")));
    }
    let found = mine::extract_corrections(&root, 200);
    if found.is_empty() {
        return Err(ApiError(StatusCode::BAD_REQUEST, "no corrections found in your Claude Code sessions for this repository".into()));
    }
    let file = mine::corrections_file(&root);
    write_json(&file, &json!(found))?;
    let args = vec![
        "-p".to_string(), mine::prompt(&file, found.len()), "--output-format".into(), "stream-json".into(), "--verbose".into(),
        "--permission-mode".into(), "default".into(), "--allowedTools".into(), "Read Grep Glob".into(),
        "--disallowedTools".into(), "Edit Write Bash NotebookEdit".into(), "--max-budget-usd".into(), "2".into(),
    ];
    let job = jobs.start(&r, "mine", &format!("Read {} corrections from your sessions", found.len()), "claude".into(), args, true, None, None)?;
    Ok(Json(json!({ "job": job, "corrections": found.len() })))
}

async fn rule_ideas(State(jobs): State<SharedJobs>, UrlPath(id): UrlPath<usize>) -> ApiResult {
    let root = repo(id)?;
    let r = root_str(&root);
    let latest = jobs.list(Some(&r)).into_iter().find(|j| j["kind"] == "mine");
    let ignored = mine::ignored(&root);
    let (job, status, candidates) = match &latest {
        Some(j) => {
            let full = jobs.job(j["id"].as_str().unwrap_or("")).and_then(|j| j.result).unwrap_or_default();
            let list: Vec<Value> = mine::parse_candidates(&full).into_iter().filter(|c| !ignored.iter().any(|i| Some(i.as_str()) == c["title"].as_str())).collect();
            (j["id"].clone(), j["status"].clone(), list)
        }
        None => (Value::Null, Value::Null, vec![]),
    };
    Ok(Json(json!({ "job": job, "status": status, "ideas": candidates })))
}

#[derive(Deserialize)]
struct IgnoreIdea {
    title: String,
}

async fn ignore_idea(UrlPath(id): UrlPath<usize>, Json(body): Json<IgnoreIdea>) -> ApiResult {
    mine::ignore(&repo(id)?, &body.title)?;
    Ok(Json(json!({ "ok": true })))
}

async fn health() -> ApiResult {
    let (prog, args) = forge_cli();
    let has = |p: &str| std::process::Command::new(p).arg("--version").output().is_ok_and(|o| o.status.success());
    Ok(Json(json!({ "forgeCli": format!("{prog} {}", args.join(" ")), "claude": has("claude"), "node": has("node"), "git": has("git") })))
}

async fn static_file(uri: Uri) -> Response {
    let path = uri.path().trim_start_matches('/');
    let file = if path.is_empty() || Assets::get(path).is_none() { "index.html" } else { path };
    match Assets::get(file) {
        Some(content) => {
            let mime = mime_guess::from_path(file).first_or_octet_stream();
            let cache = if file == "index.html" { "no-store" } else { "max-age=31536000, immutable" };
            ([(header::CONTENT_TYPE, mime.as_ref().to_string()), (header::CACHE_CONTROL, cache.to_string())], Body::from(content.data.into_owned())).into_response()
        }
        None => (StatusCode::NOT_FOUND, "the web UI was not built: run `npm run build` in web/").into_response(),
    }
}

fn is_local(req: &axum::extract::Request) -> bool {
    let host = req.headers().get(header::HOST).and_then(|h| h.to_str().ok()).unwrap_or("");
    let host_name = host.rsplit_once(':').map(|(h, _)| h).unwrap_or(host);
    let peer_loopback = req.extensions().get::<axum::extract::ConnectInfo<std::net::SocketAddr>>().is_none_or(|c| c.0.ip().is_loopback());
    peer_loopback && ["127.0.0.1", "localhost", "[::1]"].contains(&host_name)
}

async fn guard(req: axum::extract::Request, next: axum::middleware::Next) -> Response {
    let path = req.uri().path().to_string();
    let write = !matches!(*req.method(), axum::http::Method::GET | axum::http::Method::HEAD);
    if write && req.headers().get("x-forge").is_none() {
        return (StatusCode::FORBIDDEN, "missing x-forge header").into_response();
    }
    if is_local(&req) {
        return next.run(req).await;
    }
    if !auth::enabled() {
        return (StatusCode::FORBIDDEN, "remote access is off: open the app on this machine, App settings → Remote access").into_response();
    }
    let cookie = req.headers().get(header::COOKIE).and_then(|c| c.to_str().ok()).unwrap_or("");
    let public = path == "/api/login" || path == "/api/remote" || !path.starts_with("/api/");
    if public || auth::valid_session(cookie) {
        return next.run(req).await;
    }
    (StatusCode::UNAUTHORIZED, Json(json!({ "error": "login required", "login": true }))).into_response()
}

#[derive(Deserialize)]
struct Password {
    password: String,
}

async fn login(Json(body): Json<Password>) -> Response {
    match auth::login(&body.password) {
        Some(token) => ([(header::SET_COOKIE, format!("forge_session={token}; HttpOnly; SameSite=Strict; Path=/; Max-Age=2592000"))], Json(json!({ "ok": true }))).into_response(),
        None => {
            tokio::time::sleep(std::time::Duration::from_secs(1)).await;
            ApiError(StatusCode::UNAUTHORIZED, "wrong password".into()).into_response()
        }
    }
}

async fn remote_status(req: axum::extract::Request) -> ApiResult {
    Ok(Json(json!({ "enabled": auth::enabled(), "local": is_local(&req) })))
}

async fn set_remote(req: axum::extract::Request) -> ApiResult {
    if !is_local(&req) {
        return Err(ApiError(StatusCode::FORBIDDEN, "change remote access from this machine only".into()));
    }
    let bytes = axum::body::to_bytes(req.into_body(), 64 * 1024).await.map_err(|e| ApiError(StatusCode::BAD_REQUEST, e.to_string()))?;
    let body: Value = serde_json::from_slice(&bytes).map_err(|e| ApiError(StatusCode::BAD_REQUEST, e.to_string()))?;
    match body["password"].as_str() {
        Some(p) => auth::set_password(p)?,
        None => auth::disable()?,
    }
    Ok(Json(json!({ "enabled": auth::enabled() })))
}

fn router(jobs: SharedJobs) -> Router {
    Router::new()
        .route("/api/health", get(health))
        .route("/api/login", post(login))
        .route("/api/remote", get(remote_status).put(set_remote))
        .route("/api/settings", get(get_settings).put(put_settings))
        .route("/api/repos", get(list_repos_api).post(add_repo))
        .route("/api/repos/{id}", axum::routing::delete(remove_repo))
        .route("/api/repos/{id}/runs", get(runs_api))
        .route("/api/repos/{id}/runs/{run}", get(run_api))
        .route("/api/repos/{id}/evidence/{run}/{feature}/{file}", get(evidence))
        .route("/api/repos/{id}/config", get(get_config).put(put_config))
        .route("/api/repos/{id}/features", get(get_features).put(put_features))
        .route("/api/repos/{id}/rules", get(get_rules).put(put_rule))
        .route("/api/repos/{id}/gate", axum::routing::put(put_gate))
        .route("/api/repos/{id}/debt", get(get_debt))
        .route("/api/repos/{id}/method", get(get_method).put(put_method))
        .route("/api/repos/{id}/preset", post(apply_preset))
        .route("/api/presets", get(list_presets))
        .route("/api/repos/{id}/git", get(diff_api))
        .route("/api/repos/{id}/jobs", post(start_job))
        .route("/api/repos/{id}/schedules", get(list_schedules).post(create_schedule))
        .route("/api/schedules", get(all_schedules))
        .route("/api/schedules/{sid}", axum::routing::put(update_schedule).delete(delete_schedule))
        .route("/api/schedules/{sid}/run", post(run_schedule))
        .route("/api/repos/{id}/mine", post(start_mining))
        .route("/api/repos/{id}/rule-ideas", get(rule_ideas))
        .route("/api/repos/{id}/rule-ideas/ignore", post(ignore_idea))
        .route("/api/jobs", get(list_jobs))
        .route("/api/jobs/{id}", get(get_job))
        .route("/api/jobs/{id}/cancel", post(cancel_job))
        .route("/api/jobs/{id}/review", post(review_job))
        .route("/api/jobs/{id}/diff", get(job_diff))
        .fallback(static_file)
        .layer(axum::middleware::from_fn(guard))
        .with_state(jobs)
}

#[tokio::main]
async fn main() -> anyhow::Result<()> {
    let args: Vec<String> = std::env::args().collect();
    let flag = |name: &str| args.iter().position(|a| a == name).and_then(|i| args.get(i + 1)).cloned();
    let port: u16 = flag("--port").and_then(|p| p.parse().ok()).unwrap_or(4545);
    let host = flag("--host").unwrap_or_else(|| "127.0.0.1".into());
    let listener = match tokio::net::TcpListener::bind((host.as_str(), port)).await {
        Ok(l) => l,
        Err(e) if e.kind() == std::io::ErrorKind::AddrInUse => anyhow::bail!("port {port} is already in use: is the forge app already running? Open http://{host}:{port} or pass --port"),
        Err(e) => return Err(e.into()),
    };
    println!("forge app: http://{host}:{port}");
    if args.iter().any(|a| a == "--open") {
        let _ = std::process::Command::new("xdg-open").arg(format!("http://{host}:{port}")).spawn();
    }
    let jobs = Jobs::load();
    sched::spawn_loop(jobs.clone());
    axum::serve(listener, router(jobs).into_make_service_with_connect_info::<std::net::SocketAddr>()).await?;
    Ok(())
}
