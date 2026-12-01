mod auth;
mod jobs;
mod keys;
mod mine;
mod orchestrator;
mod plumbing;
mod runtime;
mod sandbox;
mod sched;
mod store;
mod team;
mod temper;
mod tools;
#[cfg(test)]
mod prop_tests;

use axum::body::Body;
use axum::extract::{Path as UrlPath, Query, State};
use axum::http::{StatusCode, Uri, header};
use axum::response::{IntoResponse, Response};
use axum::routing::{get, post};
use axum::{Json, Router};
use jobs::{AgentSpec, Jobs, SharedJobs, forge_cli, rule_prompt, task_prompt};
/// The agent calling through forge's tool server, when there is one (`tools::Caller`).
type AgentCaller = Option<axum::Extension<tools::Caller>>;

/// Who acted, for team events: an agent's call comes from the orchestrator.
fn who(caller: &AgentCaller) -> &'static str {
    if caller.is_some() { "the orchestrator" } else { "the owner" }
}

fn agent_refused(why: &str) -> ApiError {
    ApiError(StatusCode::FORBIDDEN, why.to_string())
}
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
            let team = team::load(r).map(|t| json!({ "running": t.running, "done": t.done, "decisions": t.decisions.iter().filter(|d| d.answer.is_none()).count(), "blocked": t.tasks.iter().filter(|x| x.status == team::TaskStatus::Blocked && !x.awaiting_lead).count(), "review": t.tasks.iter().filter(|x| x.status == team::TaskStatus::Review).count(), "pausedReason": t.paused_reason, "keys": t.keys.iter().filter(|k| !keys::is_set(&PathBuf::from(r).join(&k.file), &k.name)).count() }));
            json!({ "id": i, "root": r, "name": name, "exists": root.is_dir(), "stats": root.is_dir().then(|| stats(&root)), "spend": spend, "team": team })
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
    let root = PathBuf::from(&top);
    let job = if !root.join("forge.json").exists() {
        Some(start_init(&jobs, &top, "Set up forge", vec!["init".into()])?)
    } else if !root.join(".claude/skills/forge/SKILL.md").exists() {
        // Already set up elsewhere: add only the missing agent files, the owner's forge.json and files stay as they are.
        Some(start_init(&jobs, &top, "Add forge's agent files", vec!["init".into(), "--agents-only".into()])?)
    } else {
        None
    };
    // Day one: forge checks every feature and check on main once, so a broken setup shows at once.
    if root.join("forge.json").exists() {
        plumbing::request_check(&top);
    }
    Ok(Json(json!({ "id": id, "root": top, "job": job })))
}

async fn remove_repo(UrlPath(id): UrlPath<usize>) -> ApiResult {
    let mut repos = list_repos();
    if id >= repos.len() {
        return Err(ApiError(StatusCode::NOT_FOUND, "unknown repo".into()));
    }
    let gone = repos.remove(id);
    set_repos(&repos)?;
    team::remove(&gone);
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

/// A file the team committed to the repository, for the owner to look at (mockups, plans, images). Only files git
/// tracks (never ignored ones such as .env), never dotfiles, served sandboxed with no scripts.
/// The file to show and its type, or None: only files git tracks (never ignored ones such as .env), never dotfiles
/// or paths that leave the repository, only types a browser can show safely.
fn repo_file_path(root: &Path, rel: &str) -> Option<(PathBuf, &'static str)> {
    let mut rel = rel.trim_matches('/').to_string();
    if rel.is_empty() || rel.split('/').any(|p| p.is_empty() || p.starts_with('.')) {
        return None;
    }
    if root.join(&rel).is_dir() {
        rel = format!("{rel}/index.html");
    }
    let tracked = std::process::Command::new("git").args(["ls-files", "--error-unmatch", "--", &rel]).current_dir(root).output().is_ok_and(|o| o.status.success());
    if !tracked {
        return None;
    }
    let mime = match rel.rsplit('.').next().unwrap_or("").to_lowercase().as_str() {
        "html" | "htm" => "text/html; charset=utf-8",
        "css" => "text/css; charset=utf-8",
        "png" => "image/png",
        "jpg" | "jpeg" => "image/jpeg",
        "gif" => "image/gif",
        "webp" => "image/webp",
        "svg" => "image/svg+xml",
        "pdf" => "application/pdf",
        "woff2" => "font/woff2",
        "md" | "txt" | "json" | "csv" | "yml" | "yaml" | "toml" => "text/plain; charset=utf-8",
        _ => return None,
    };
    Some((root.join(rel), mime))
}

/// A file the team committed, for the owner to look at (mockups, plans, images); served sandboxed with no scripts.
async fn repo_file(UrlPath((id, rel)): UrlPath<(usize, String)>) -> Result<Response, ApiError> {
    let root = repo(id)?;
    let (path, mime) = repo_file_path(&root, &rel).ok_or(ApiError(StatusCode::NOT_FOUND, "no such file in the repository".into()))?;
    let bytes = tokio::fs::read(&path).await.map_err(|_| ApiError(StatusCode::NOT_FOUND, "no such file in the repository".into()))?;
    Ok((
        [(header::CONTENT_TYPE, mime), (header::CACHE_CONTROL, "no-cache"), (header::X_CONTENT_TYPE_OPTIONS, "nosniff"), (header::CONTENT_SECURITY_POLICY, "sandbox allow-popups; default-src 'none'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; font-src 'self' data:; media-src 'self'")],
        bytes,
    )
        .into_response())
}

#[cfg(test)]
mod file_tests {
    use super::*;

    #[test]
    fn sign_in_is_rate_limited_per_address() {
        let ip: std::net::IpAddr = "10.9.8.7".parse().unwrap();
        for _ in 0..5 {
            assert!(login_allowed(ip));
        }
        assert!(!login_allowed(ip), "the sixth attempt within a minute is refused");
        assert!(login_allowed("10.9.8.6".parse().unwrap()), "other addresses are not affected");
    }

    #[test]
    fn owner_sees_only_tracked_safe_files() {
        let dir = tempfile::tempdir().unwrap();
        let root = dir.path();
        let git = |a: &[&str]| assert!(std::process::Command::new("git").args(a).current_dir(root).output().unwrap().status.success());
        git(&["init", "-q"]);
        std::fs::create_dir_all(root.join("docs/m")).unwrap();
        std::fs::write(root.join("docs/m/index.html"), "<p>hi</p>").unwrap();
        std::fs::write(root.join(".gitignore"), ".env\n").unwrap();
        std::fs::write(root.join(".env"), "SECRET=1").unwrap();
        std::fs::write(root.join("docs/run.sh"), "x").unwrap();
        git(&["add", "-A"]);
        assert_eq!(repo_file_path(root, "docs/m/").unwrap().1, "text/html; charset=utf-8", "a folder opens its index.html");
        assert!(repo_file_path(root, ".env").is_none());
        assert!(repo_file_path(root, "docs/../.env").is_none());
        assert!(repo_file_path(root, ".gitignore").is_none(), "no dotfiles");
        assert!(repo_file_path(root, "docs/run.sh").is_none(), "only types a browser shows safely");
        std::fs::write(root.join("docs/new.html"), "x").unwrap();
        assert!(repo_file_path(root, "docs/new.html").is_none(), "only committed or staged files");
    }

    /// A temporary FORGE_HOME with one registered project `proj` (forge.json version 2, no checks).
    fn home_with_project() -> (tempfile::TempDir, PathBuf) {
        let home = tempfile::tempdir().unwrap();
        unsafe { std::env::set_var("FORGE_HOME", home.path()) };
        let proj = home.path().join("proj");
        std::fs::create_dir_all(&proj).unwrap();
        write_json(&proj.join("forge.json"), &json!({ "version": 2, "checks": [], "verifiers": [] })).unwrap();
        store::set_repos(&[proj.to_string_lossy().into_owned()]).unwrap();
        (home, proj)
    }

    #[test]
    fn the_lead_chat_links_helper_results_and_the_chat_an_orchestrator_line_came_from() {
        let _env = store::ENV_LOCK.lock().unwrap_or_else(|e| e.into_inner());
        let (_home, proj) = home_with_project();
        let root = proj.to_string_lossy().into_owned();
        let jobs: SharedJobs = std::sync::Arc::new(Jobs::default());
        jobs.put(serde_json::from_value(json!({ "id": "h1", "repo": root, "kind": "research", "title": "Helper: README", "status": "ok", "started": 0, "ended": 1 })).unwrap());
        jobs.put(serde_json::from_value(json!({ "id": "h2", "repo": root, "kind": "research", "title": "Helper: tests", "status": "running", "started": 0, "ended": null })).unwrap());
        let thread = orchestrator::create_thread("move the project", "", vec![]).unwrap();
        let card = orchestrator::Card::action("POST", "/api/repos/proj/team/chat", 200, "POST /api/repos/proj/team/chat");
        let at = card.at.unwrap();
        orchestrator::with_thread(&thread.id, |t| {
            t.messages[0].cards.push(card);
            Ok(())
        })
        .unwrap();
        team::create(&root, "a brief that is long enough to be accepted", team::Models::default(), false).unwrap();
        let t = team::with_team(&root, |t| {
            t.chat.push(team::Said { by: "orchestrator".into(), text: "Plan the hello file.".into(), at, files: vec![], thread: Some(thread.id.clone()) });
            t.chat.push(team::Said { by: "delegate".into(), text: "Helper: README (done):\n\nIt says hi.".into(), at, files: vec![], thread: None });
            // Written before lines stored their chat, at the very second of the card: no guessed link.
            t.chat.push(team::Said { by: "orchestrator".into(), text: "An old line.".into(), at, files: vec![], thread: None });
            t.chat_delegates = vec!["h1".into(), "h2".into()];
            t.chat_reported = vec!["h1".into()];
            Ok(t.clone())
        })
        .unwrap();
        let mut v = team::view(&jobs, &t);
        lead_chat_links(&jobs, &t, &mut v);
        assert_eq!(v["chat"][0]["fromChat"]["id"], thread.id.as_str(), "{v}");
        assert_eq!((v["chat"][1]["job"]["id"].clone(), v["chat"][1]["job"]["state"].clone()), (json!("h1"), json!("ok")), "{}", v["chat"]);
        assert_eq!(v["helpers"].as_array().unwrap().iter().map(|h| h["id"].clone()).collect::<Vec<_>>(), [json!("h2")]);
        assert!(v["chat"][2].get("fromChat").is_none(), "{}", v["chat"]);
    }

    #[tokio::test]
    async fn a_stale_proposal_never_writes() {
        let _env = store::ENV_LOCK.lock().unwrap_or_else(|e| e.into_inner());
        let (_home, proj) = home_with_project();
        let jobs: SharedJobs = std::sync::Arc::new(Jobs::default());
        let thread = orchestrator::create_thread("change the checks", "", vec![]).unwrap();
        let path = "/api/repos/proj/config";
        let patch = json!({ "checks": [{ "name": "a", "command": "true", "format": "exit" }] });
        let current = read_json(&proj.join("forge.json")).unwrap();
        let fresh = orchestrator::Card::proposal(path, patch.clone(), json!({ "checks": [] }), tools::base_hash(&current, &["checks".into()]), "why");
        let stale = orchestrator::Card::proposal(path, patch.clone(), json!({ "checks": [] }), "made from other settings".into(), "why");
        let (fresh_id, stale_id) = (fresh.id.clone(), stale.id.clone());
        orchestrator::with_thread(&thread.id, |t| {
            t.messages[0].cards.extend([fresh, stale]);
            Ok(())
        })
        .unwrap();
        async fn decide_as_owner(jobs: &SharedJobs, id: &str, d: &str) -> (u16, Value) {
            tools::call_api(jobs, None, "POST", &format!("/api/proposals/{id}"), Some(&json!({ "decision": d }))).await
        }
        let state = |id: &str| orchestrator::find_card(id).unwrap().1.state.unwrap();

        let (status, body) = decide_as_owner(&jobs, &stale_id, "apply").await;
        assert_eq!(status, 409, "{body}");
        assert!(body["error"].as_str().unwrap().contains("stale"), "{body}");
        assert_eq!(state(&stale_id), "stale");
        assert_eq!(read_json(&proj.join("forge.json")).unwrap()["checks"], json!([]), "a stale proposal changes nothing");

        let (status, body) = decide_as_owner(&jobs, &fresh_id, "apply").await;
        assert_eq!(status, 200, "{body}");
        assert_eq!(state(&fresh_id), "applied");
        assert_eq!(read_json(&proj.join("forge.json")).unwrap()["checks"], patch["checks"]);
        assert_eq!(decide_as_owner(&jobs, &fresh_id, "apply").await.0, 409, "a decided proposal is not applied twice");
    }

    #[tokio::test]
    async fn a_proposal_left_applying_by_a_crash_is_settled_at_startup() {
        let _env = store::ENV_LOCK.lock().unwrap_or_else(|e| e.into_inner());
        let (_home, proj) = home_with_project();
        let jobs: SharedJobs = std::sync::Arc::new(Jobs::default());
        let thread = orchestrator::create_thread("change the checks", "", vec![]).unwrap();
        let path = "/api/repos/proj/config";
        let current = read_json(&proj.join("forge.json")).unwrap();
        let card = |name: &str| orchestrator::Card::proposal(path, json!({ "checks": [{ "name": name, "command": "true", "format": "exit" }] }), json!({ "checks": [] }), tools::base_hash(&current, &["checks".into()]), "why");
        // Killed after the claim, before the PUT (nothing written), and after the PUT, before the card was marked.
        let (before_put, after_put) = (card("a"), card("b"));
        let (a, b) = (before_put.id.clone(), after_put.id.clone());
        orchestrator::with_thread(&thread.id, |t| {
            for mut c in [before_put, after_put] {
                c.state = Some("applying".into());
                t.messages[0].cards.push(c);
            }
            Ok(())
        })
        .unwrap();
        let mut written = current.clone();
        written["checks"] = json!([{ "name": "b", "command": "true", "format": "exit" }]);
        write_json(&proj.join("forge.json"), &written).unwrap();
        recover_proposals(&jobs).await;
        let state = |id: &str| orchestrator::find_card(id).unwrap().1.state.unwrap();
        assert_eq!(state(&b), "applied", "its change is in the file");
        assert_eq!(state(&a), "open", "nothing was written: the owner decides again");
        assert_eq!(read_json(&proj.join("forge.json")).unwrap(), written, "settling writes nothing");
    }

    #[tokio::test]
    async fn the_stopped_state_keeps_what_the_stop_did_until_start_again() {
        let _env = store::ENV_LOCK.lock().unwrap_or_else(|e| e.into_inner());
        let (_home, _proj) = home_with_project();
        let jobs: SharedJobs = std::sync::Arc::new(Jobs::default());
        jobs.put(serde_json::from_value(json!({ "id": "w1", "repo": "/r", "kind": "task", "title": "T1", "status": "running", "started": 0, "ended": null, "agent": true })).unwrap());
        assert!(stop_all(State(jobs.clone()), Some(Json(StopAll { cancel: false }))).await.is_ok());
        let Json(state) = stop_state().await.ok().unwrap();
        assert_eq!((state["stopped"].clone(), state["cancelled"].clone(), state["leftRunning"].clone()), (json!(true), json!(0), json!(1)), "{state}");
        assert!(start_all().await.is_ok());
        let Json(state) = stop_state().await.ok().unwrap();
        assert_eq!((state["stopped"].clone(), state["cancelled"].clone()), (json!(false), Value::Null), "Start again clears it: {state}");
    }

    #[tokio::test]
    async fn while_stopped_agents_start_no_checks_or_automations() {
        let _env = store::ENV_LOCK.lock().unwrap_or_else(|e| e.into_inner());
        let (_home, _proj) = home_with_project();
        let jobs: SharedJobs = std::sync::Arc::new(Jobs::default());
        jobs::set_stopped(true).unwrap();
        let agent = tools::Caller { thread: None, owner_turn: true, lead_repo: None };
        let start = tools::call_api(&jobs, Some(agent.clone()), "POST", "/api/repos/0/jobs", Some(&json!({ "kind": "check" }))).await;
        let run = tools::call_api(&jobs, Some(agent), "POST", "/api/schedules/s1/run", None).await;
        jobs::set_stopped(false).unwrap();
        assert_eq!(start.0, 409, "{}", start.1);
        assert!(start.1["error"].as_str().unwrap().starts_with(jobs::STOPPED));
        assert_eq!(run.0, 409, "{}", run.1);
        assert!(run.1["error"].as_str().unwrap().starts_with(jobs::STOPPED));
    }

    #[tokio::test]
    async fn an_agent_reaches_only_the_api() {
        let jobs: SharedJobs = std::sync::Arc::new(Jobs::default());
        let agent = tools::Caller { thread: None, owner_turn: true, lead_repo: None };
        for path in ["/", "/index.html", "/assets/x.js"] {
            assert_eq!(tools::call_api(&jobs, Some(agent.clone()), "GET", path, None).await.0, 403, "{path}");
        }
    }

    /// A request as a browser sends it (no in-process extension), through the guard and the whole router.
    async fn browser(jobs: &SharedJobs, method: &str, path: &str, headers: &[(&str, &str)], body: Option<Value>, peer: Option<&str>) -> (u16, String) {
        use tower::ServiceExt;
        let mut req = axum::http::Request::builder().method(method).uri(path).header("content-type", "application/json");
        for (k, v) in headers {
            req = req.header(*k, *v);
        }
        if let Some(p) = peer {
            req = req.extension(axum::extract::ConnectInfo::<std::net::SocketAddr>(p.parse().unwrap()));
        }
        let req = req.body(body.map_or(Body::empty(), |b| Body::from(b.to_string()))).unwrap();
        let res = router(jobs.clone()).oneshot(req).await.unwrap();
        let status = res.status().as_u16();
        (status, String::from_utf8_lossy(&axum::body::to_bytes(res.into_body(), 1 << 20).await.unwrap()).into_owned())
    }

    /// The web app's own guards: a web page cannot write (no x-forge header), and a DNS-rebinding page (a foreign Host)
    /// or another machine cannot reach the API while remote access is off.
    #[tokio::test]
    async fn the_web_app_refuses_writes_without_its_header_and_foreign_hosts() {
        let _env = store::ENV_LOCK.lock().unwrap_or_else(|e| e.into_inner());
        let (_home, proj) = home_with_project();
        let jobs: SharedJobs = std::sync::Arc::new(Jobs::default());
        let local = ("host", "127.0.0.1:4545");
        let body = json!({ "version": 2, "checks": [], "verifiers": [], "agent": { "instructions": "written" } });

        let (status, text) = browser(&jobs, "PUT", "/api/repos/0/config", &[local], Some(body.clone()), None).await;
        assert_eq!((status, text.as_str()), (403, "missing x-forge header"));
        assert!(read_json(&proj.join("forge.json")).unwrap().get("agent").is_none(), "nothing was written");
        assert_eq!(browser(&jobs, "PUT", "/api/repos/0/config", &[local, ("x-forge", "1")], Some(body), None).await.0, 200, "the app's own write passes");

        assert!(!auth::enabled());
        assert_eq!(browser(&jobs, "GET", "/api/settings", &[local], None, Some("127.0.0.1:50000")).await.0, 200);
        for host in ["evil.example", "evil.example:4545", "127.0.0.1.evil.example:4545", "192.168.1.5:4545"] {
            let (status, text) = browser(&jobs, "GET", "/api/settings", &[("host", host)], None, Some("127.0.0.1:50000")).await;
            assert_eq!(status, 403, "{host}: {text}");
            assert!(text.contains("remote access is off"), "{host}: {text}");
        }
        let (status, text) = browser(&jobs, "GET", "/api/settings", &[local], None, Some("192.168.1.9:50000")).await;
        assert_eq!(status, 403, "another machine naming 127.0.0.1 in Host: {text}");
    }

    #[tokio::test]
    async fn a_settings_save_leaves_the_checkout_clean_and_a_misspelled_team_key_is_an_error() {
        let _env = store::ENV_LOCK.lock().unwrap_or_else(|e| e.into_inner());
        let (_home, proj) = home_with_project();
        let git = |a: &[&str]| assert!(std::process::Command::new("git").args(["-c", "user.name=o", "-c", "user.email=o@x"]).args(a).current_dir(&proj).output().unwrap().status.success(), "{a:?}");
        git(&["init", "-q", "-b", "main"]);
        git(&["add", "-A"]);
        git(&["commit", "-qm", "base"]);
        let jobs: SharedJobs = std::sync::Arc::new(Jobs::default());
        let h = [("host", "127.0.0.1:4545"), ("x-forge", "1")];
        let body = json!({ "version": 2, "checks": [], "verifiers": [], "agent": { "instructions": "saved" } });
        assert_eq!(browser(&jobs, "PUT", "/api/repos/0/config", &h, Some(body), None).await.0, 200);
        assert_eq!(git_out(&proj, &["status", "--porcelain", "--untracked-files=no"]), "", "forge committed its own write");
        assert_eq!(git_out(&proj, &["log", "-1", "--format=%an"]), "forge");

        team::create(&root_str(&proj), "a brief that is long enough to be accepted", team::Models::default(), false).unwrap();
        let (status, text) = browser(&jobs, "PUT", "/api/repos/0/team", &h, Some(json!({ "max_agents": 2 })), None).await;
        assert!(status >= 400 && text.contains("max_agents"), "{status} {text}");
        assert_eq!(browser(&jobs, "PUT", "/api/repos/0/team", &h, Some(json!({ "maxAgents": 2 })), None).await.0, 200);
        assert_eq!(team::load(&root_str(&proj)).unwrap().max_agents, 2);
    }

    #[tokio::test]
    async fn only_the_owner_lets_a_setup_fix_run_after_the_setup_kept_breaking() {
        let _env = store::ENV_LOCK.lock().unwrap_or_else(|e| e.into_inner());
        let (_home, proj) = home_with_project();
        let root = root_str(&proj);
        team::create(&root, "a brief that is long enough to be accepted", team::Models::default(), false).unwrap();
        team::with_team(&root, |t| {
            let note = format!("{} (T1, T2, this one): the owner decides", team::OD5_MARK);
            t.tasks.push(team::Task { id: "T3".into(), kind: "plumbing".into(), status: team::TaskStatus::Blocked, note: Some(note), ..Default::default() });
            Ok(())
        })
        .unwrap();
        let jobs: SharedJobs = std::sync::Arc::new(Jobs::default());
        let agent = tools::Caller { thread: None, owner_turn: true, lead_repo: None };
        let (status, body) = tools::call_api(&jobs, Some(agent), "POST", "/api/repos/0/team/tasks/T3", Some(&json!({ "action": "retry" }))).await;
        assert!(status >= 400 && body.to_string().contains("waits for the owner"), "{status} {body}");
        let (status, body) = tools::call_api(&jobs, None, "POST", "/api/repos/0/team/tasks/T3", Some(&json!({ "action": "retry" }))).await;
        assert_eq!(status, 200, "{body}");
        assert_eq!(team::load(&root).unwrap().tasks[0].status, team::TaskStatus::Todo);
    }

    fn git_out(dir: &Path, args: &[&str]) -> String {
        String::from_utf8_lossy(&std::process::Command::new("git").args(args).current_dir(dir).output().unwrap().stdout).trim().to_string()
    }

    /// P3: an Apply racing a Settings save never overwrites the save with the whole file it merged.
    #[tokio::test(flavor = "multi_thread", worker_threads = 4)]
    async fn apply_never_overwrites_a_settings_save_made_at_the_same_time() {
        let _env = store::ENV_LOCK.lock().unwrap_or_else(|e| e.into_inner());
        let (_home, proj) = home_with_project();
        let jobs: SharedJobs = std::sync::Arc::new(Jobs::default());
        let thread = orchestrator::create_thread("change the checks", "", vec![]).unwrap();
        let path = "/api/repos/proj/config";
        for i in 0..40 {
            let current = read_json(&proj.join("forge.json")).unwrap();
            let patch = json!({ "checks": [{ "name": format!("p{i}"), "command": "true", "format": "exit" }] });
            let card = orchestrator::Card::proposal(path, patch, json!({ "checks": current["checks"] }), tools::base_hash(&current, &["checks".into()]), "why");
            let id = card.id.clone();
            orchestrator::with_thread(&thread.id, |t| {
                t.messages[0].cards.push(card);
                Ok(())
            })
            .unwrap();
            // The Settings page saves the whole file it loaded, with another key changed.
            let mut saved = current.clone();
            saved["agent"] = json!({ "instructions": format!("owner {i}") });
            let barrier = std::sync::Arc::new(tokio::sync::Barrier::new(2));
            let (j1, b1, id1) = (jobs.clone(), barrier.clone(), id.clone());
            let apply = tokio::spawn(async move {
                b1.wait().await;
                tools::call_api(&j1, None, "POST", &format!("/api/proposals/{id1}"), Some(&json!({ "decision": "apply" }))).await
            });
            let (j2, b2) = (jobs.clone(), barrier);
            let save = tokio::spawn(async move {
                b2.wait().await;
                browser(&j2, "PUT", "/api/repos/0/config", &[("host", "127.0.0.1:4545"), ("x-forge", "1")], Some(saved), None).await
            });
            let (applied, saved) = (apply.await.unwrap(), save.await.unwrap());
            assert_eq!(saved.0, 200, "{saved:?}");
            let file = read_json(&proj.join("forge.json")).unwrap();
            assert_eq!(file["agent"]["instructions"], format!("owner {i}"), "round {i}: the Settings save was lost (apply {applied:?})");
            let state = orchestrator::find_card(&id).unwrap().1.state.unwrap();
            assert!(state == "applied" || state == "stale", "round {i}: {state} {applied:?}");
        }
    }

    /// Run by `jobs::tests::the_fence_missing_is_a_refusal` with a bubblewrap too old to use on PATH.
    #[test]
    #[ignore]
    fn fence_unavailable_inner() {
        let home = tempfile::tempdir().unwrap();
        unsafe { std::env::set_var("FORGE_HOME", home.path()) };
        // With the fence available, wrap_command would run the command and exit this process.
        assert!(sandbox::available().is_err(), "run only with a bubblewrap that cannot be used on PATH");
        let err = wrap_command(&["--".into(), "true".into()]).unwrap_err();
        assert!(err.to_string().contains("the fence is not available"), "{err}");
    }
}

fn file_api(root: &Path, name: &str) -> ApiResult {
    Ok(Json(read_json(&root.join(name))?))
}

async fn get_config(UrlPath(id): UrlPath<usize>) -> ApiResult {
    file_api(&repo(id)?, "forge.json")
}

/// Writes to a project's settings files, and a proposal's compare-and-write, take turns (`decide_proposal`).
pub(crate) static CONFIG_LOCK: tokio::sync::Mutex<()> = tokio::sync::Mutex::const_new(());

/// Taken unless the request comes from a proposal being applied, which already holds it.
async fn config_lock(held: &Option<axum::Extension<tools::Internal>>) -> Option<tokio::sync::MutexGuard<'static, ()>> {
    if held.is_some() { None } else { Some(CONFIG_LOCK.lock().await) }
}

async fn put_config(held: Option<axum::Extension<tools::Internal>>, UrlPath(id): UrlPath<usize>, Json(body): Json<Value>) -> ApiResult {
    let _lock = config_lock(&held).await;
    let root = repo(id)?;
    validate_config(&body)?;
    let old_dev = read_json(&root.join("forge.json")).ok().map(|c| c["dev"].clone());
    write_owner_file(&root, "forge.json", &body, "forge: settings saved (forge.json)").await?;
    if old_dev.is_some_and(|d| d != body["dev"]) {
        plumbing::request_check(&root_str(&root));
    }
    Ok(Json(body))
}

/// The owner's save, committed as forge when the file was clean (store::forge_write).
async fn write_owner_file(root: &Path, rel: &'static str, body: &Value, message: &'static str) -> Result<(), ApiError> {
    let (root, bytes) = (root.to_path_buf(), json_bytes(body)?);
    blocking(move || forge_write(&root, rel, &bytes, message)).await?;
    Ok(())
}

async fn get_features(UrlPath(id): UrlPath<usize>) -> ApiResult {
    file_api(&repo(id)?, "features.json")
}

async fn put_features(held: Option<axum::Extension<tools::Internal>>, UrlPath(id): UrlPath<usize>, Json(body): Json<Value>) -> ApiResult {
    let _lock = config_lock(&held).await;
    let root = repo(id)?;
    validate_features(&body)?;
    write_owner_file(&root, "features.json", &body, "forge: settings saved (features.json)").await?;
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

/// Runs a write into the owner's checkout (it may wait seconds for the checkout lock) off the async threads.
async fn blocking<T: Send + 'static>(f: impl FnOnce() -> anyhow::Result<T> + Send + 'static) -> Result<T, ApiError> {
    Ok(tokio::task::spawn_blocking(f).await.map_err(|e| ApiError(StatusCode::INTERNAL_SERVER_ERROR, e.to_string()))??)
}

async fn put_rule(UrlPath(id): UrlPath<usize>, Json(t): Json<Toggle>) -> ApiResult {
    let root = repo(id)?;
    let r = root.clone();
    blocking(move || set_rule(&r, t.name.as_deref().unwrap_or(""), t.on)).await?;
    Ok(Json(rules(&root)?))
}

async fn put_gate(UrlPath(id): UrlPath<usize>, Json(t): Json<Toggle>) -> ApiResult {
    let root = repo(id)?;
    let r = root.clone();
    blocking(move || set_gate(&r, t.on)).await?;
    Ok(Json(rules(&root)?))
}

async fn get_method(UrlPath(id): UrlPath<usize>) -> ApiResult {
    Ok(Json(method(&repo(id)?)?))
}

async fn put_method(held: Option<axum::Extension<tools::Internal>>, UrlPath(id): UrlPath<usize>, Json(body): Json<Value>) -> ApiResult {
    let _lock = config_lock(&held).await;
    let root = repo(id)?;
    Ok(Json(blocking(move || set_method(&root, &body)).await?))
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
    let job = start_init(&jobs, &root_str(&root), &format!("Apply preset {}", body.name), vec!["preset".into(), "apply".into(), body.name.clone()])?;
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
    /// "runtime:model"; empty means App settings → model.
    #[serde(default)]
    pub model: String,
}

async fn start_job(State(jobs): State<SharedJobs>, caller: AgentCaller, UrlPath(id): UrlPath<usize>, Json(body): Json<StartJob>) -> ApiResult {
    let root = repo(id)?;
    if caller.is_some() && !["check", "verify", "discover"].contains(&body.kind.as_str()) {
        return Err(agent_refused("agents start only checks, verification or discovery"));
    }
    if caller.is_some() && jobs::stopped() {
        return Err(ApiError(StatusCode::CONFLICT, jobs::STOPPED.into()));
    }
    let job = launch(&jobs, &root_str(&root), &body, caller.is_none())?;
    if let Some(thread) = caller.as_ref().and_then(|c| c.thread.clone()) {
        jobs.set_thread(&job, &thread);
    }
    Ok(Json(json!({ "job": job })))
}

/// Starts any job kind for a repository; shared by the API and the scheduler so both get the same checks.
/// `owner`: the owner pressed a button for it (not an automation or an agent), so it starts even while stopped.
pub fn launch(jobs: &SharedJobs, r: &str, body: &StartJob, owner: bool) -> Result<String, ApiError> {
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
        "init" => return Ok(start_init(jobs, &r, &body.title.clone().unwrap_or_else(|| "Update forge setup".into()), vec!["init".into()])?),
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
            let spec = AgentSpec { model: body.model.clone(), owner_turn: owner, ..Default::default() };
            return Ok(jobs.start_agent(&r, &body.kind, &title, Some(text), None, spec, move |ws| if is_rule { rule_prompt(&t, &repo_root) } else { task_prompt(&t, ws) })?);
        }
        other => return Err(ApiError(StatusCode::BAD_REQUEST, format!("unknown job kind {other}"))),
    };
    Ok(jobs.start(&r, &body.kind, &body.title.clone().unwrap_or(title), program, args, agent, None, prompt, None)?)
}

/// The files `forge init` and `forge preset apply` may write (src/init.ts, src/presets.ts).
const INIT_FILES: &[&str] = &["forge.json", "features.json", "AGENTS.md", "CLAUDE.md", ".gitignore", ".claude/settings.json", ".claude/skills/forge/SKILL.md", ".forge/baseline.json", ".oxlintrc.json"];

/// Every `init` job: the files among INIT_FILES that are tracked and clean now are committed as forge if the job ends
/// well (OD3), so "Update forge setup" never leaves the owner's checkout dirty.
fn start_init(jobs: &SharedJobs, root: &str, title: &str, args: Vec<String>) -> anyhow::Result<String> {
    let commit_after: Vec<String> = INIT_FILES.iter().filter(|f| tracked_clean(Path::new(root), f)).map(|f| f.to_string()).collect();
    let (prog, mut cli) = forge_cli();
    cli.extend(args);
    let id = jobs.start(root, "init", title, prog, cli, false, None, None, None)?;
    jobs.set_commit_after(&id, commit_after);
    Ok(id)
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

async fn cancel_job(State(jobs): State<SharedJobs>, caller: AgentCaller, UrlPath(id): UrlPath<String>) -> ApiResult {
    if let Some(c) = &caller {
        let mine = jobs.job(&id).is_some_and(|j| j.thread.is_some() && j.thread == c.thread);
        if !mine {
            return Err(agent_refused("you can cancel only jobs this chat started"));
        }
    }
    jobs.cancel(&id)?;
    Ok(Json(json!({ "ok": true })))
}

#[derive(Deserialize)]
struct Review {
    action: String,
    #[serde(default)]
    note: String,
    /// Send back on another model ("runtime:model"); empty keeps the task's model.
    #[serde(default)]
    model: String,
}

async fn review_job(State(jobs): State<SharedJobs>, caller: AgentCaller, UrlPath(id): UrlPath<String>, Json(body): Json<Review>) -> ApiResult {
    if caller.is_some() {
        let waiting = jobs.job(&id).is_some_and(|j| j.kind == "agent" && !j.team && j.status != jobs::Status::Running && j.review.is_none());
        if body.action != "sendback" || !body.model.is_empty() || !waiting {
            return Err(agent_refused("you can only send back a solo agent task that waits for the owner's review, on its own model"));
        }
    }
    match body.action.as_str() {
        "approve" => {
            let job = jobs.job(&id).ok_or(ApiError(StatusCode::NOT_FOUND, "unknown job".into()))?;
            if job.status == jobs::Status::Running {
                return Err(ApiError(StatusCode::CONFLICT, "the agent is still working".into()));
            }
            if job.worktree.as_deref().is_some_and(|w| Path::new(w).is_dir()) {
                let (j, jid) = (jobs.clone(), id.clone());
                let msg = tokio::task::spawn_blocking(move || j.merge(&jid, false, true)).await.map_err(|e| ApiError(StatusCode::INTERNAL_SERVER_ERROR, e.to_string()))??;
                return Ok(Json(json!({ "ok": true, "message": msg })));
            }
            jobs.set_review(&id, "approved")?;
            Ok(Json(json!({ "ok": true })))
        }
        "force-merge" => {
            let (j, jid) = (jobs.clone(), id.clone());
            let msg = tokio::task::spawn_blocking(move || j.merge(&jid, true, true)).await.map_err(|e| ApiError(StatusCode::INTERNAL_SERVER_ERROR, e.to_string()))??;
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
            let who = if caller.is_some() { "The orchestrator, for the owner, sends this back" } else { "The owner reviewed your work and sent it back" };
            let prompt = format!("{who}:\n\n\"{note}\"\n\nFix it, then run forge check and forge verify --changed again{}. End with a short summary.", if parent.branch.is_some() { ", and commit on your branch" } else { "" });
            let title = format!("Send back: {}", note.chars().take(80).collect::<String>());
            let model = if body.model.trim().is_empty() { parent.model.clone().unwrap_or_default() } else { body.model.trim().to_string() };
            if !runtime::valid(&runtime::resolve(&model)) {
                return Err(ApiError(StatusCode::BAD_REQUEST, format!("unknown model {model}")));
            }
            let same = runtime::split(&runtime::resolve(&model)).0 == if parent.runtime.is_empty() { "claude" } else { parent.runtime.as_str() };
            let prompt = if same { prompt } else { format!("{}{}", task_prompt(&format!("{}\n\n{prompt}", parent.prompt.clone().unwrap_or_default()), &jobs::Workspace { cwd: parent.worktree.clone().unwrap_or_else(|| parent.repo.clone()), branch: parent.branch.clone(), ..Default::default() }), jobs::handoff(&parent)) };
            let spec = AgentSpec { model, resume: same.then_some(session), owner_turn: caller.is_none(), ..Default::default() };
            let new = jobs.start_agent(&parent.repo.clone(), "agent", &title, Some(note), Some(&parent), spec, move |_| prompt)?;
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
            let new = jobs.start_agent(&repo_root, "rule", &title, Some(note), None, AgentSpec::default(), move |_| rule_prompt(&n, &rr))?;
            Ok(Json(json!({ "job": new })))
        }
        other => Err(ApiError(StatusCode::BAD_REQUEST, format!("unknown review action {other}"))),
    }
}

fn commits(log: Option<String>) -> Vec<Value> {
    log.unwrap_or_default()
        .lines()
        .filter_map(|l| {
            let p: Vec<&str> = l.split('\x1f').collect();
            (p.len() == 4).then(|| json!({ "sha": p[0], "subject": p[1], "when": p[2], "author": p[3] }))
        })
        .collect()
}

async fn job_diff(State(jobs): State<SharedJobs>, UrlPath(id): UrlPath<String>) -> ApiResult {
    let job = jobs.job(&id).ok_or(ApiError(StatusCode::NOT_FOUND, "unknown job".into()))?;
    if !job.worktree.as_deref().is_some_and(|w| Path::new(w).is_dir()) {
        return Ok(Json(json!({ "isolated": job.worktree.is_some(), "exists": false })));
    }
    // Fenced git takes a moment per call: keep it off the async workers.
    let diff = tokio::task::spawn_blocking(move || task_diff(&job)).await.map_err(|e| ApiError(StatusCode::INTERNAL_SERVER_ERROR, e.to_string()))?;
    Ok(Json(diff))
}

fn task_diff(job: &crate::jobs::Job) -> Value {
    let wt = Path::new(job.worktree.as_deref().unwrap_or_default());
    // The checkout is the agent's: its git config could run commands, so git runs fenced there.
    let git = |args: &[&str]| crate::jobs::git_task_text(wt, Path::new(&job.repo), args);
    let clone = !crate::jobs::legacy_worktree(Path::new(&job.repo), wt);
    let since_fork = job.base_branch.as_deref().and_then(|b| git(&["merge-base", &if clone { format!("refs/remotes/origin/{b}") } else { b.to_string() }, "HEAD"]));
    let base = since_fork.or_else(|| job.base.clone()).unwrap_or_else(|| "HEAD".into());
    json!({
        "isolated": true,
        "exists": true,
        "branch": job.branch,
        "baseBranch": job.base_branch,
        "committed": git(&["diff", "--no-ext-diff", "--stat", &format!("{base}..HEAD")]).unwrap_or_default(),
        "uncommitted": git(&["diff", "--no-ext-diff", "--stat", "HEAD"]).unwrap_or_default(),
        "untracked": git(&["ls-files", "--others", "--exclude-standard"]).unwrap_or_default().lines().count(),
        "commits": commits(git(&["log", "-30", "--format=%h\x1f%s\x1f%cr\x1f%an", &format!("{base}..HEAD")])).into_iter().filter(|c| !c["subject"].as_str().unwrap_or("").starts_with("Merge ")).collect::<Vec<_>>(),
    })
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

async fn run_schedule(State(jobs): State<SharedJobs>, caller: AgentCaller, UrlPath(sid): UrlPath<String>) -> ApiResult {
    if caller.is_some() && jobs::stopped() {
        return Err(ApiError(StatusCode::CONFLICT, jobs::STOPPED.into()));
    }
    if caller.is_some() && !sched::all().iter().any(|s| s.id == sid && ["check", "verify", "discover"].contains(&s.action.as_str())) {
        return Err(agent_refused("you can run only check, verify or discover automations"));
    }
    let job = tokio::task::spawn_blocking(move || sched::run_now(&jobs, &sid, caller.is_none())).await.map_err(|e| ApiError(StatusCode::INTERNAL_SERVER_ERROR, e.to_string()))??;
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
    let ws = jobs::Workspace { cwd: r.clone(), ..Default::default() };
    let fence = jobs::fence_for("mine", true, &r, &ws);
    let job = jobs.start(&r, "mine", &format!("Read {} corrections from your sessions", found.len()), "claude".into(), args, true, None, None, Some(fence))?;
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

async fn models_api() -> ApiResult {
    Ok(Json(tokio::task::spawn_blocking(runtime::models).await.map_err(|e| ApiError(StatusCode::INTERNAL_SERVER_ERROR, e.to_string()))?))
}

#[derive(Deserialize)]
struct NewProject {
    name: String,
    brief: String,
    #[serde(default)]
    models: team::Models,
    #[serde(default)]
    parent: Option<String>,
    #[serde(default = "yes")]
    start: bool,
}

fn yes() -> bool {
    true
}

/// A new project from a brief: an empty git repository with forge set up, registered, and a team that starts planning.
async fn create_project(Json(body): Json<NewProject>) -> ApiResult {
    let name = body.name.trim().to_string();
    if name.is_empty() || name.len() > 60 || !name.chars().all(|c| c.is_ascii_alphanumeric() || "-_".contains(c)) || name.starts_with('-') {
        return Err(ApiError(StatusCode::BAD_REQUEST, "name the project with letters, digits, - or _".into()));
    }
    let home = std::env::var("HOME").unwrap_or_default();
    let parent = PathBuf::from(body.parent.clone().filter(|p| !p.trim().is_empty()).unwrap_or_else(|| format!("{home}/Projects")).replace('~', &home));
    if !parent.is_dir() {
        return Err(ApiError(StatusCode::BAD_REQUEST, format!("{} is not a folder", parent.display())));
    }
    let root = parent.join(&name);
    if root.exists() {
        return Err(ApiError(StatusCode::CONFLICT, format!("{} already exists", root.display())));
    }
    if body.brief.trim().len() < 20 {
        return Err(ApiError(StatusCode::BAD_REQUEST, "write a brief of at least a sentence or two: what to build, for whom, and what matters".into()));
    }
    let r = root.clone();
    let brief = body.brief.trim().to_string();
    tokio::task::spawn_blocking(move || -> anyhow::Result<()> {
        std::fs::create_dir_all(&r)?;
        let run = |prog: &str, args: &[&str]| -> anyhow::Result<()> {
            let out = std::process::Command::new(prog).args(args).current_dir(&r).env("FORGE_RUNS_ROOT", &r).output()?;
            if !out.status.success() {
                anyhow::bail!("{prog} {}: {}", args.join(" "), String::from_utf8_lossy(&out.stderr).trim());
            }
            Ok(())
        };
        run("git", &["init", "-q", "-b", "main"])?;
        std::fs::write(r.join("README.md"), format!("# {}

{brief}
", r.file_name().unwrap().to_string_lossy()))?;
        let (prog, mut args) = forge_cli();
        args.push("init".into());
        run(&prog, &args.iter().map(String::as_str).collect::<Vec<_>>())?;
        run("git", &["add", "-A"])?;
        let identity = git(&r, &["config", "user.email"]).is_some_and(|e| !e.is_empty());
        if identity {
            run("git", &["commit", "-qm", "Start the project with forge"])?;
        } else {
            run("git", &["-c", "user.name=forge", "-c", "user.email=forge@localhost", "commit", "-qm", "Start the project with forge"])?;
        }
        Ok(())
    })
    .await
    .map_err(|e| ApiError(StatusCode::INTERNAL_SERVER_ERROR, e.to_string()))?
    .map_err(|e| {
        let _ = std::fs::remove_dir_all(&root);
        ApiError(StatusCode::INTERNAL_SERVER_ERROR, format!("could not create the project: {e:#}"))
    })?;
    let top = root.to_string_lossy().into_owned();
    let mut repos = list_repos();
    repos.push(top.clone());
    set_repos(&repos)?;
    team::create(&top, &body.brief, body.models, body.start)?;
    Ok(Json(json!({ "id": repos.len() - 1, "root": top })))
}

async fn get_team(State(jobs): State<SharedJobs>, UrlPath(id): UrlPath<usize>) -> ApiResult {
    let root = root_str(&repo(id)?);
    Ok(Json(match team::load(&root) {
        Some(t) => {
            let mut v = team::view(&jobs, &t);
            lead_chat_links(&jobs, &t, &mut v);
            json!({ "team": v })
        }
        None => json!({ "team": null }),
    }))
}

/// The lead chat as the Team page shows it, like the main chat: a helper's result names its job (card and log link),
/// an orchestrator line names the chat it came from, and helpers still running are listed.
fn lead_chat_links(jobs: &SharedJobs, t: &team::Team, v: &mut Value) {
    // Results were pushed in the order they were reported, and the chat keeps only its newest lines: match from the end.
    let mut reported = t.chat_reported.iter().rev();
    for (i, said) in t.chat.iter().enumerate().rev() {
        match said.by.as_str() {
            "delegate" => {
                if let Some(j) = reported.next().and_then(|id| jobs.job(id)).filter(|j| said.text.starts_with(&format!("{} (", j.title))) {
                    v["chat"][i]["job"] = json!({ "id": j.id, "title": j.title, "state": format!("{:?}", j.status).to_lowercase(), "model": j.model });
                }
            }
            "orchestrator" => {
                // Lines written before the thread was stored have none: they get no link rather than a guessed one.
                if let Some(chat) = said.thread.as_deref().and_then(orchestrator::load_thread) {
                    v["chat"][i]["fromChat"] = json!({ "id": chat.id, "title": chat.title });
                }
            }
            _ => {}
        }
    }
    v["helpers"] = json!(t.chat_delegates.iter().filter_map(|d| jobs.job(d)).filter(|j| j.status == jobs::Status::Running).map(|j| json!({ "id": j.id, "title": j.title, "model": j.model, "last": j.lines.last() })).collect::<Vec<_>>());
}

#[derive(Deserialize)]
struct NewTeam {
    brief: String,
    #[serde(default)]
    models: team::Models,
    #[serde(default)]
    start: bool,
}

async fn create_team(UrlPath(id): UrlPath<usize>, Json(body): Json<NewTeam>) -> ApiResult {
    let root = root_str(&repo(id)?);
    team::create(&root, &body.brief, body.models, body.start)?;
    Ok(Json(json!({ "ok": true })))
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct TeamPatch {
    running: Option<bool>,
    brief: Option<String>,
    models: Option<team::Models>,
    auto_merge: Option<bool>,
    max_agents: Option<usize>,
}

async fn update_team(State(jobs): State<SharedJobs>, caller: AgentCaller, held: Option<axum::Extension<tools::Internal>>, UrlPath(id): UrlPath<usize>, Json(p): Json<TeamPatch>) -> ApiResult {
    let _lock = config_lock(&held).await;
    let root = root_str(&repo(id)?);
    let mut stop = vec![];
    team::with_team(&root, |t| {
        if caller.is_some() {
            if p.models.is_some() || p.brief.is_some() || p.auto_merge.is_some() || p.max_agents.is_some_and(|n| n >= t.max_agents) {
                anyhow::bail!("you can start or pause a team, or lower its agents; the rest is the owner's (propose it)");
            }
        }
        if let Some(m) = &p.models {
            for r in [&m.lead, &m.worker, &m.verifier, &m.reviewer] {
                if !r.is_empty() && !runtime::valid(r) {
                    anyhow::bail!("unknown model {r}");
                }
            }
            stop = team::switch_models(&jobs, t, m.clone());
        }
        if let Some(b) = &p.brief {
            if b.trim().len() < 20 {
                anyhow::bail!("the brief is too short");
            }
            if b.trim() != t.brief {
                t.brief = b.trim().into();
                t.done = false;
                t.replan = true;
                t.events.push(team::Note { at: store::now_secs(), text: "the owner changed the brief; the lead will re-plan".into(), job: None });
            }
        }
        if let Some(a) = p.auto_merge {
            t.auto_merge = a;
        }
        if let Some(n) = p.max_agents {
            if !(1..=8).contains(&n) {
                anyhow::bail!("agents at once must be between 1 and 8");
            }
            t.max_agents = n;
        }
        if let Some(r) = p.running {
            team::set_running(t, r, who(&caller));
        }
        Ok(())
    })?;
    for j in &stop {
        let _ = jobs.cancel(j);
    }
    Ok(Json(json!({ "ok": true, "switched": stop.len() })))
}

async fn team_meeting(caller: AgentCaller, UrlPath(id): UrlPath<usize>) -> ApiResult {
    let root = root_str(&repo(id)?);
    team::with_team(&root, |t| {
        if t.lead_job.is_some() {
            anyhow::bail!("the lead is already writing a report");
        }
        if t.report_requested {
            anyhow::bail!("a report is already on its way");
        }
        t.replan = true;
        t.report_requested = true;
        t.events.push(team::Note { at: store::now_secs(), text: format!("{} asked the lead for a report", who(&caller)), job: None });
        Ok(())
    })?;
    Ok(Json(json!({ "ok": true })))
}

#[derive(Deserialize)]
struct Answer {
    answer: String,
    /// Ask the lead about the decision instead of answering it.
    #[serde(default)]
    ask: bool,
    /// Take the decision back to change the answer.
    #[serde(default)]
    reopen: bool,
    /// Upload ids from /api/uploads.
    #[serde(default)]
    files: Vec<String>,
}

#[derive(Deserialize)]
struct KeyValue {
    value: String,
}

/// The owner enters a key the team asked for; forge writes it to the env file and never returns it.
async fn set_key(UrlPath((id, name)): UrlPath<(usize, String)>, Json(body): Json<KeyValue>) -> ApiResult {
    let root = root_str(&repo(id)?);
    let msg = team::with_team(&root, |t| team::owner_key(t, &name, &body.value))?;
    Ok(Json(json!({ "ok": true, "message": msg })))
}

#[derive(Deserialize)]
struct ChatMessage {
    #[serde(default)]
    text: String,
    #[serde(default)]
    files: Vec<String>,
}

/// The owner writes to the lead directly: a question, new work, a change of plan.
async fn team_chat(caller: AgentCaller, UrlPath(id): UrlPath<usize>, Json(body): Json<ChatMessage>) -> ApiResult {
    let root = root_str(&repo(id)?);
    if caller.is_some() {
        if team::load(&root).is_none() {
            return Err(ApiError(StatusCode::NOT_FOUND, "this project has no team yet".into()));
        }
        team::with_team(&root, |t| team::orchestrator_chat(t, &body.text, caller.as_ref().filter(|c| c.lead_repo.is_none()).and_then(|c| c.thread.as_deref())))?;
        return Ok(Json(json!({ "ok": true })));
    }
    let mut files = vec![];
    for f in &body.files {
        files.push(team::find_upload(f).ok_or(ApiError(StatusCode::BAD_REQUEST, format!("unknown attachment {f}: upload it again")))?);
    }
    team::with_team(&root, |t| team::owner_chat(t, &body.text, files))?;
    Ok(Json(json!({ "ok": true })))
}


fn attachments(ids: &[String]) -> Result<Vec<team::Attachment>, ApiError> {
    ids.iter().map(|f| team::find_upload(f).ok_or(ApiError(StatusCode::BAD_REQUEST, format!("unknown attachment {f}: upload it again")))).collect()
}

async fn list_threads(State(jobs): State<SharedJobs>) -> ApiResult {
    let list: Vec<Value> = orchestrator::threads().iter().map(|t| json!({ "id": t.id, "title": t.title, "updated": t.messages.last().map(|m| m.at).unwrap_or(t.created), "busy": t.job.is_some() || t.due() || jobs.running_count(&t.delegates) > 0 })).collect();
    Ok(Json(json!(list)))
}

#[derive(Deserialize)]
struct NewThread {
    #[serde(default)]
    text: String,
    #[serde(default)]
    model: String,
    #[serde(default)]
    files: Vec<String>,
}

async fn create_thread(Json(body): Json<NewThread>) -> ApiResult {
    let t = orchestrator::create_thread(&body.text, &body.model, attachments(&body.files)?)?;
    Ok(Json(json!({ "id": t.id })))
}

async fn get_thread(State(jobs): State<SharedJobs>, UrlPath(tid): UrlPath<String>) -> ApiResult {
    let t = orchestrator::load_thread(&tid).ok_or(ApiError(StatusCode::NOT_FOUND, "that chat does not exist".into()))?;
    let mut v = orchestrator::view(&jobs, &t);
    tools::mark_open_proposals(&jobs, &mut v).await;
    Ok(Json(v))
}

async fn thread_message(UrlPath(tid): UrlPath<String>, Json(body): Json<ChatMessage>) -> ApiResult {
    orchestrator::owner_says(&tid, &body.text, attachments(&body.files)?)?;
    Ok(Json(json!({ "ok": true })))
}

#[derive(Deserialize)]
struct ThreadPatch {
    model: String,
}

async fn update_thread(UrlPath(tid): UrlPath<String>, Json(p): Json<ThreadPatch>) -> ApiResult {
    if !p.model.is_empty() && !runtime::valid(&runtime::resolve(&p.model)) {
        return Err(ApiError(StatusCode::BAD_REQUEST, format!("unknown model {}", p.model)));
    }
    orchestrator::with_thread(&tid, |t| {
        t.model = p.model.clone();
        Ok(())
    })?;
    Ok(Json(json!({ "ok": true })))
}

#[derive(Deserialize)]
struct IdeaAction {
    repo: usize,
    idea: String,
    action: String,
}

/// A button on a card: plan, research or drop a backlog idea without waiting for the orchestrator.
async fn thread_act(State(jobs): State<SharedJobs>, caller: AgentCaller, UrlPath(tid): UrlPath<String>, Json(a): Json<IdeaAction>) -> ApiResult {
    if caller.as_ref().is_some_and(|c| c.thread.as_deref() != Some(tid.as_str())) {
        return Err(agent_refused("act only in your own chat"));
    }
    let root = root_str(&repo(a.repo)?);
    let name = Path::new(&root).file_name().map(|f| f.to_string_lossy().to_string()).unwrap_or_default();
    let who = if caller.is_some() { "The orchestrator" } else { "You" };
    let (note, card) = match a.action.as_str() {
        "plan" => {
            let i = orchestrator::plan_idea(&root, &a.idea)?;
            (format!("{who} chose to plan {}. The {name} lead is adding the tasks.", i.id), Some(orchestrator::Card { kind: "plan".into(), repo: root.clone(), idea: Some(i.id), title: i.title, ..Default::default() }))
        }
        "research" => {
            let id = orchestrator::start_research(&jobs, &root, "", Some(&a.idea), Some(&tid))?;
            (format!("{who} chose to research {id} first. A read-only agent is on it (up to ${:.0}).", orchestrator::RESEARCH_CAP_USD), None)
        }
        "drop" => {
            orchestrator::drop_idea(&root, &a.idea)?;
            (format!("{who} dropped {} from the {name} backlog.", a.idea), None)
        }
        _ => return Err(ApiError(StatusCode::BAD_REQUEST, "action must be plan, research or drop".into())),
    };
    orchestrator::with_thread(&tid, |t| {
        t.messages.push(orchestrator::Message { by: "forge".into(), text: note.clone(), at: store::now_secs(), files: vec![], cards: card.into_iter().collect(), helper_turn: false });
        Ok(())
    })?;
    Ok(Json(json!({ "ok": true })))
}

async fn get_backlog(UrlPath(id): UrlPath<usize>) -> ApiResult {
    Ok(Json(json!(orchestrator::load_backlog(&root_str(&repo(id)?)))))
}

#[derive(Deserialize)]
struct NewIdea {
    title: String,
    #[serde(default)]
    note: String,
}

async fn add_idea(caller: AgentCaller, UrlPath(id): UrlPath<usize>, Json(b): Json<NewIdea>) -> ApiResult {
    if b.title.trim().is_empty() {
        return Err(ApiError(StatusCode::BAD_REQUEST, "an idea needs a title".into()));
    }
    let idea = orchestrator::add_idea(&root_str(&repo(id)?), b.title.trim(), b.note.trim(), caller.as_ref().and_then(|c| c.thread.as_deref()))?;
    Ok(Json(json!(idea)))
}

#[derive(Deserialize, Default)]
struct StopAll {
    #[serde(default)]
    cancel: bool,
}

/// The owner stops everything: no new agent, automation or merge starts (the owner's own chat turns and buttons still
/// work). With `cancel`, running agents are stopped too, except the owner's own chat turns.
async fn stop_all(State(jobs): State<SharedJobs>, body: Option<Json<StopAll>>) -> ApiResult {
    jobs::set_stopped(true)?;
    let running = jobs.running_agents_except_owner_turns();
    let cancelled = if body.is_some_and(|b| b.cancel) {
        team::spare_cancelled(&running);
        running.iter().filter(|id| jobs.cancel(id).is_ok()).count()
    } else {
        0
    };
    // Kept with the stopped state, so every tab's banner says what the stop did until Start again clears it.
    let state = json!({ "at": now_secs(), "cancelled": cancelled, "leftRunning": running.len() - cancelled });
    write_json(&stopped_json(), &state)?;
    Ok(Json(json!({ "stopped": true, "cancelled": cancelled, "leftRunning": running.len() - cancelled })))
}

// The file jobs::set_stopped writes; its presence is what "stopped" means.
fn stopped_json() -> PathBuf {
    forge_home().join("app").join("stopped.json")
}

async fn stop_state() -> ApiResult {
    let stopped = jobs::stopped();
    let state = if stopped { read_json(&stopped_json()).unwrap_or(json!({})) } else { json!({}) };
    Ok(Json(json!({ "stopped": stopped, "cancelled": state.get("cancelled"), "leftRunning": state.get("leftRunning") })))
}

async fn get_leftovers(State(jobs): State<SharedJobs>) -> ApiResult {
    Ok(Json(json!(jobs.leftover_list())))
}

#[derive(Deserialize)]
struct LeftoverRef {
    pid: u32,
    start: u64,
}

/// The owner's Stop for leftover processes: TERM each one still a leftover with the start time the owner saw, KILL
/// those still there after 5 s. Never anything else, never without this request.
async fn stop_leftovers(State(jobs): State<SharedJobs>, Json(body): Json<Vec<LeftoverRef>>) -> ApiResult {
    let asked: Vec<(u32, u64)> = body.iter().map(|p| (p.pid, p.start)).collect();
    let signal = |sig: &str, pids: &[u32]| {
        for pid in pids {
            let _ = std::process::Command::new("kill").args([sig, &pid.to_string()]).status();
        }
    };
    let pids = jobs::leftovers_to_stop(&jobs.leftover_list(), &asked);
    signal("-TERM", &pids);
    let later = jobs.clone();
    tokio::spawn(async move {
        tokio::time::sleep(std::time::Duration::from_secs(5)).await;
        signal("-KILL", &jobs::leftovers_to_stop(&later.leftover_list(), &asked));
    });
    Ok(Json(json!({ "stopped": pids })))
}

async fn start_all() -> ApiResult {
    jobs::set_stopped(false)?;
    Ok(Json(json!({ "stopped": false })))
}

#[derive(Deserialize)]
struct ProposalDecision {
    decision: String,
}

/// The owner applies or declines a change the orchestrator proposed. Apply writes only if the keys it changes still
/// hold the values the proposal was made from; otherwise it is stale.
async fn decide_proposal(State(jobs): State<SharedJobs>, UrlPath(card): UrlPath<String>, Json(d): Json<ProposalDecision>) -> ApiResult {
    if d.decision != "apply" && d.decision != "decline" {
        return Err(ApiError(StatusCode::BAD_REQUEST, "decision must be apply or decline".into()));
    }
    let (thread, c) = orchestrator::find_card(&card).ok_or(ApiError(StatusCode::NOT_FOUND, "unknown proposal".into()))?;
    // Claimed atomically, so a double click or Apply racing Decline acts once.
    let next = if d.decision == "decline" { "declined" } else { "applying" };
    if !orchestrator::swap_card_state(&thread, &card, "open", next)? {
        return Err(ApiError(StatusCode::CONFLICT, "this proposal was already decided".into()));
    }
    if d.decision == "decline" {
        return Ok(Json(json!({ "ok": true, "state": "declined" })));
    }
    // Its own task, so a browser that disconnects mid-apply cannot leave the card claimed and half done.
    let result = tokio::spawn(async move {
        let result = apply_proposal(&jobs, &c).await;
        let state = match &result {
            Ok(()) => "applied",
            Err(e) if e.0 == StatusCode::CONFLICT => "stale",
            Err(_) => "open",
        };
        orchestrator::swap_card_state(&thread, &card, "applying", state)?;
        result
    })
    .await
    .map_err(|e| ApiError(StatusCode::INTERNAL_SERVER_ERROR, format!("applying the proposal crashed: {e}")))?;
    result.map(|()| Json(json!({ "ok": true, "state": "applied" })))
}

/// At startup no apply is running, so a card still "applying" was cut off by a crash: applied if its change is in the
/// file, otherwise open again for the owner to decide (an Apply then re-checks it as usual).
async fn recover_proposals(jobs: &SharedJobs) {
    for t in orchestrator::threads() {
        for c in t.messages.iter().flat_map(|m| m.cards.iter()).filter(|c| c.state.as_deref() == Some("applying")) {
            let Ok(resolved) = tools::resolve_path(c.path.as_deref().unwrap_or_default()) else { continue };
            let Ok(kind) = tools::proposal_target(&resolved) else { continue };
            let current = tools::current_value(jobs, &resolved, kind).await.unwrap_or(Value::Null);
            let patch = c.patch.clone().and_then(|p| p.as_object().cloned()).unwrap_or_default();
            let done = !current.is_null() && patch.iter().all(|(k, v)| &current[k] == v);
            let _ = orchestrator::swap_card_state(&t.id, &c.id, "applying", if done { "applied" } else { "open" });
        }
    }
}

/// Re-reads what the proposal changes and writes it only if the keys it touches still hold the values it was made
/// from, under the settings lock so a Settings save cannot land between the compare and the write.
async fn apply_proposal(jobs: &SharedJobs, c: &orchestrator::Card) -> Result<(), ApiError> {
    let _lock = CONFIG_LOCK.lock().await;
    let resolved = tools::resolve_path(c.path.as_deref().unwrap_or_default()).map_err(|e| ApiError(StatusCode::BAD_REQUEST, e))?;
    let kind = tools::proposal_target(&resolved).map_err(|e| ApiError(StatusCode::BAD_REQUEST, e))?;
    let patch = c.patch.clone().and_then(|p| p.as_object().cloned()).unwrap_or_default();
    let keys: Vec<String> = patch.keys().cloned().collect();
    let current = tools::current_value(jobs, &resolved, kind).await.map_err(|e| ApiError(StatusCode::BAD_GATEWAY, e))?;
    if tools::base_hash(&current, &keys) != c.base_hash.clone().unwrap_or_default() {
        return Err(ApiError(StatusCode::CONFLICT, "the proposal is stale: these settings changed since it was made".into()));
    }
    let body = if kind == "team" {
        Value::Object(patch)
    } else {
        let mut merged = current;
        for (k, v) in patch {
            merged[k] = v;
        }
        merged
    };
    let (status, out) = tools::call_api(jobs, None, "PUT", &resolved, Some(&body)).await;
    if !(200..300).contains(&status) {
        return Err(ApiError(StatusCode::BAD_REQUEST, out["error"].as_str().map(String::from).unwrap_or_else(|| out.to_string())));
    }
    Ok(())
}

#[derive(Deserialize)]
struct UploadQuery {
    name: String,
}

/// The owner attaches a file (raw bytes in the body); it is kept under ~/.forge/app/uploads for agents to read.
async fn upload(Query(q): Query<UploadQuery>, body: axum::body::Bytes) -> ApiResult {
    let a = tokio::task::spawn_blocking(move || team::save_upload(&q.name, &body)).await.map_err(|e| ApiError(StatusCode::INTERNAL_SERVER_ERROR, e.to_string()))?.map_err(|e| ApiError(StatusCode::BAD_REQUEST, format!("{e:#}")))?;
    Ok(Json(json!({ "id": a.id, "name": a.name, "mime": a.mime, "size": a.size })))
}

async fn get_upload(UrlPath((uid, _name)): UrlPath<(String, String)>) -> Result<Response, ApiError> {
    let a = team::find_upload(&uid).ok_or(ApiError(StatusCode::NOT_FOUND, "no such attachment".into()))?;
    let bytes = tokio::fs::read(&a.path).await.map_err(|_| ApiError(StatusCode::NOT_FOUND, "no such attachment".into()))?;
    let mime: &'static str = team::attachment_mime(&a.name).unwrap_or("application/octet-stream");
    Ok(([(header::CONTENT_TYPE, mime), (header::CACHE_CONTROL, "max-age=86400"), (header::X_CONTENT_TYPE_OPTIONS, "nosniff"), (header::CONTENT_SECURITY_POLICY, "sandbox; default-src 'none'; img-src 'self'; style-src 'unsafe-inline'")], bytes).into_response())
}

async fn answer_decision(UrlPath((id, did)): UrlPath<(usize, String)>, Json(body): Json<Answer>) -> ApiResult {
    let root = root_str(&repo(id)?);
    let mut files = vec![];
    for f in &body.files {
        files.push(team::find_upload(f).ok_or(ApiError(StatusCode::BAD_REQUEST, format!("unknown attachment {f}: upload it again")))?);
    }
    team::with_team(&root, |t| if body.reopen { team::reopen(t, &did) } else { team::owner_reply(t, &did, &body.answer, body.ask, files) })?;
    Ok(Json(json!({ "ok": true })))
}

#[derive(Deserialize)]
struct TaskAction {
    action: String,
    #[serde(default)]
    note: String,
}

async fn task_action(State(jobs): State<SharedJobs>, caller: AgentCaller, UrlPath((id, tid)): UrlPath<(usize, String)>, Json(body): Json<TaskAction>) -> ApiResult {
    let root = root_str(&repo(id)?);
    let discard = team::with_team(&root, |t| {
        let task = t.tasks.iter_mut().find(|x| x.id == tid).ok_or_else(|| anyhow::anyhow!("unknown task {tid}"))?;
        let mut discard = None;
        match body.action.as_str() {
            "retry" => {
                if !matches!(task.status, team::TaskStatus::Blocked | team::TaskStatus::Cancelled) {
                    anyhow::bail!("only blocked or cancelled tasks can be retried");
                }
                if let Some(r) = &task.replaced_by {
                    anyhow::bail!("{tid} was replaced by {r}: its work continues there");
                }
                if caller.is_some() {
                    // OD5: the setup kept breaking, so only the owner lets another setup fix run.
                    if task.note.as_deref().is_some_and(|n| n.starts_with(team::OD5_MARK)) {
                        anyhow::bail!("{tid} waits for the owner: forge's setup needed fixing 3 times in 7 days");
                    }
                    if task.orchestrator_retries > 0 {
                        anyhow::bail!("the orchestrator already retried {tid} once; the owner decides now");
                    }
                    task.orchestrator_retries += 1;
                }
                task.status = team::TaskStatus::Todo;
                task.attempts = 0;
                // A setup-fix task looks at main again first.
                task.main_checked = false;
                task.note = None;
                task.verify_tries = 0;
                if !body.note.trim().is_empty() {
                    let who = if caller.is_some() { "The orchestrator (for the owner)" } else { "The owner" };
                    task.feedback = Some(format!("{who} says: {}\n\n{}", body.note.trim(), task.feedback.clone().unwrap_or_default()));
                }
            }
            "cancel" => {
                if matches!(task.status, team::TaskStatus::Working | team::TaskStatus::Verifying | team::TaskStatus::Merging) {
                    anyhow::bail!("wait for the current step to finish, or stop its agent first");
                }
                task.status = team::TaskStatus::Cancelled;
                task.finished = Some(store::now_secs());
                discard = task.worker_job.clone();
            }
            other => anyhow::bail!("unknown action {other}"),
        }
        t.events.push(team::Note { at: store::now_secs(), text: format!("{} {} {tid}", who(&caller), if body.action == "retry" { "retried" } else { "cancelled" }), job: None });
        Ok(discard)
    })?;
    if let Some(j) = discard {
        let _ = jobs.discard(&j);
    }
    Ok(Json(json!({ "ok": true })))
}

async fn health() -> ApiResult {
    let (prog, args) = forge_cli();
    let has = |p: &str| std::process::Command::new(p).arg("--version").output().is_ok_and(|o| o.status.success());
    let fence = match sandbox::available() {
        Ok(()) => json!({ "ok": true, "message": "Agents run fenced: own files, processes and network; no forge API, no ~/.forge, no credentials." }),
        Err(why) => json!({ "ok": false, "message": why }),
    };
    Ok(Json(json!({ "forgeCli": format!("{prog} {}", args.join(" ")), "claude": has("claude"), "node": has("node"), "git": has("git"), "fence": fence, "claudeWeek": jobs::claude_week().map(|u| json!({ "used": u.used, "resets": u.resets, "resetsText": jobs::local_time(u.resets) })) })))
}

async fn static_file(caller: AgentCaller, uri: Uri) -> Response {
    // An agent's call to a route that does not exist must fail, not get the app's page with a 200.
    if caller.is_some() {
        return ApiError(StatusCode::NOT_FOUND, format!("no route {}", uri.path())).into_response();
    }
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
    // In-process requests (the tool server, a proposal being applied): never from the network.
    if req.extensions().get::<tools::Caller>().is_some() {
        if !path.starts_with("/api/") {
            return (StatusCode::FORBIDDEN, "agents call only the API").into_response();
        }
        return next.run(req).await;
    }
    if req.extensions().get::<tools::Internal>().is_some() || is_local(&req) {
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

/// An agent's request, checked against its allowlist after routing (the route pattern, so encodings and `..` cannot
/// slip past) together with its body.
async fn agent_guard(req: axum::extract::Request, next: axum::middleware::Next) -> Response {
    let Some(caller) = req.extensions().get::<tools::Caller>().cloned() else { return next.run(req).await };
    let matched = req.extensions().get::<axum::extract::MatchedPath>().map(|m| m.as_str().to_string());
    let method = req.method().to_string();
    let (parts, body) = req.into_parts();
    let Ok(bytes) = axum::body::to_bytes(body, 1024 * 1024).await else { return (StatusCode::BAD_REQUEST, "body too large").into_response() };
    let value: Value = if bytes.is_empty() { Value::Null } else { serde_json::from_slice(&bytes).unwrap_or(Value::String("(not JSON)".into())) };
    if let Err(why) = tools::check_request(&caller, &method, matched.as_deref(), &value) {
        return ApiError(StatusCode::FORBIDDEN, why).into_response();
    }
    next.run(axum::extract::Request::from_parts(parts, Body::from(bytes))).await
}

#[derive(Deserialize)]
struct Password {
    password: String,
}

/// At most 5 sign-in attempts a minute per address.
static LOGINS: std::sync::Mutex<Option<std::collections::HashMap<std::net::IpAddr, Vec<std::time::Instant>>>> = std::sync::Mutex::new(None);

fn login_allowed(ip: std::net::IpAddr) -> bool {
    let mut guard = LOGINS.lock().unwrap_or_else(|e| e.into_inner());
    let map = guard.get_or_insert_with(Default::default);
    let now = std::time::Instant::now();
    let recent = map.entry(ip).or_default();
    recent.retain(|t| now.duration_since(*t).as_secs() < 60);
    if recent.len() >= 5 {
        return false;
    }
    recent.push(now);
    true
}

async fn login(connect: Option<axum::Extension<axum::extract::ConnectInfo<std::net::SocketAddr>>>, Json(body): Json<Password>) -> Response {
    let ip = connect.map(|c| c.0.0.ip()).unwrap_or(std::net::IpAddr::V4(std::net::Ipv4Addr::LOCALHOST));
    if !login_allowed(ip) {
        return ApiError(StatusCode::TOO_MANY_REQUESTS, "too many attempts; wait a minute".into()).into_response();
    }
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
        .route("/api/models", get(models_api))
        .route("/api/projects", post(create_project))
        .route("/api/repos/{id}/files/{*path}", get(repo_file))
        .route("/api/uploads", post(upload).layer(axum::extract::DefaultBodyLimit::max(16 * 1024 * 1024)))
        .route("/api/uploads/{uid}/{name}", get(get_upload))
        .route("/api/repos/{id}/team", get(get_team).post(create_team).put(update_team))
        .route("/api/repos/{id}/team/meeting", post(team_meeting))
        .route("/api/repos/{id}/team/chat", post(team_chat))
        .route("/api/repos/{id}/team/keys/{name}", post(set_key))
        .route("/api/repos/{id}/team/decisions/{did}", post(answer_decision))
        .route("/api/repos/{id}/team/tasks/{tid}", post(task_action))
        .route("/api/chats", get(list_threads).post(create_thread))
        .route("/api/chats/{tid}", get(get_thread).put(update_thread))
        .route("/api/chats/{tid}/messages", post(thread_message))
        .route("/api/chats/{tid}/act", post(thread_act))
        .route("/api/repos/{id}/backlog", get(get_backlog).post(add_idea))
        .route("/api/proposals/{card}", post(decide_proposal))
        .route("/api/stop-all", get(stop_state).post(stop_all))
        .route("/api/leftovers", get(get_leftovers))
        .route("/api/leftovers/stop", post(stop_leftovers))
        .route("/api/start-all", post(start_all))
        .route("/api/jobs", get(list_jobs))
        .route("/api/jobs/{id}", get(get_job))
        .route("/api/jobs/{id}/cancel", post(cancel_job))
        .route("/api/jobs/{id}/review", post(review_job))
        .route("/api/jobs/{id}/diff", get(job_diff))
        .route_layer(axum::middleware::from_fn(agent_guard))
        .fallback(static_file)
        .layer(axum::middleware::from_fn(guard))
        .with_state(jobs)
}

/// `forge-app relay -- command…`: runs a fenced command with its output going through real pipes to this process's own
/// output. pasta loses its child's output when its stdio is a socket somewhere up the chain (Node's child pipes are), so
/// fenced agents and commands always run behind this relay.
fn relay(args: &[String]) -> anyhow::Result<()> {
    let cmd = args.strip_prefix(&["--".to_string()]).unwrap_or(args);
    let Some((program, rest)) = cmd.split_first() else { anyhow::bail!("usage: forge-app relay -- command") };
    let mut child = std::process::Command::new(program).args(rest).stdin(std::process::Stdio::null()).stdout(std::process::Stdio::piped()).stderr(std::process::Stdio::piped()).spawn()?;
    let (mut out, mut err) = (child.stdout.take().unwrap(), child.stderr.take().unwrap());
    let relay_err = std::thread::spawn(move || std::io::copy(&mut err, &mut std::io::stderr()));
    if std::io::copy(&mut out, &mut std::io::stdout()).is_err() {
        // Our own output is gone: stop the fenced process rather than leave it running unseen.
        let _ = child.kill();
    }
    let _ = relay_err.join();
    std::process::exit(child.wait()?.code().unwrap_or(1));
}

/// `forge-app wrap [--cwd D] [--evidence D] [--inbound PORT] [--to-host PORT] -- command…`: runs one command a repository
/// defines (a check, a verifier command, a dev server, a worktree hook) inside the fence. The forge CLI calls it through
/// FORGE_WRAP. The checkout is mounted with a throwaway overlay; only the evidence folder keeps writes. The command gets
/// this process's environment without credentials.
fn wrap_command(args: &[String]) -> anyhow::Result<()> {
    let split = args.iter().position(|a| a == "--").ok_or_else(|| anyhow::anyhow!("usage: forge-app wrap [options] -- command"))?;
    let (opts, cmd) = (&args[..split], &args[split + 1..]);
    let opt = |name: &str| opts.iter().position(|a| a == name).and_then(|i| opts.get(i + 1)).cloned();
    let cwd = PathBuf::from(opt("--cwd").unwrap_or_else(|| std::env::current_dir().unwrap_or_default().to_string_lossy().into_owned()));
    let Some((program, rest)) = cmd.split_first() else { anyhow::bail!("nothing to run") };
    let port = |name: &str| opt(name).and_then(|p| p.parse::<u16>().ok());
    let settings = jobs::app_settings();
    let mut host_ports = sandbox::allowed_ports(&settings);
    // Repeatable: a run's dev server and services each reach the others' ports on the host.
    host_ports.extend(opts.windows(2).filter(|w| w[0] == "--to-host").filter_map(|w| w[1].parse::<u16>().ok()));
    let mut fence = sandbox::Fence { overlay: vec![cwd.clone()], inbound_port: port("--inbound"), host_ports, ..Default::default() };
    if let Some(dir) = opt("--evidence") {
        std::fs::create_dir_all(&dir)?;
        fence.write.push(PathBuf::from(dir));
    }
    let secret = |k: &str| ["_TOKEN", "_SECRET", "_KEY", "_PASSWORD"].iter().any(|s| k.ends_with(s)) || k == "SSH_AUTH_SOCK" || k == "FORGE_WRAP" || ["ANTHROPIC_", "OPENAI_", "OPENCODE_", "CLAUDE_CODE_", "CODEX_", "GH_", "GITHUB_", "AWS_"].iter().any(|p| k.starts_with(p));
    let env: Vec<(String, String)> = std::env::vars().filter(|(k, _)| !secret(k)).collect();
    sandbox::available().map_err(|why| anyhow::anyhow!("the fence is not available: {why}"))?;
    let (prog, wrapped) = sandbox::wrap(program, rest, &env, &cwd, &fence);
    std::env::set_current_dir(&cwd)?;
    relay(&[vec![prog], wrapped].concat())
}

#[tokio::main]
async fn main() -> anyhow::Result<()> {
    let args: Vec<String> = std::env::args().collect();
    if args.get(1).is_some_and(|a| a == "wrap") {
        return wrap_command(&args[2..]);
    }
    if args.get(1).is_some_and(|a| a == "relay") {
        return relay(&args[2..]);
    }
    let flag = |name: &str| args.iter().position(|a| a == name).and_then(|i| args.get(i + 1)).cloned();
    let port: u16 = flag("--port").and_then(|p| p.parse().ok()).unwrap_or(4545);
    let host = flag("--host").unwrap_or_else(|| "127.0.0.1".into());
    let listener = match tokio::net::TcpListener::bind((host.as_str(), port)).await {
        Ok(l) => l,
        Err(e) if e.kind() == std::io::ErrorKind::AddrInUse => anyhow::bail!("port {port} is already in use: is the forge app already running? Open http://{host}:{port} or pass --port"),
        Err(e) => return Err(e.into()),
    };
    println!("forge app: http://{host}:{port}");
    // Every fence leaves out the port this app really listens on (sandbox::forge_ports), also in child processes.
    unsafe { std::env::set_var("FORGE_APP_PORT", port.to_string()) };
    if args.iter().any(|a| a == "--open") {
        let _ = std::process::Command::new("xdg-open").arg(format!("http://{host}:{port}")).spawn();
    }
    if let Err(e) = jobs::init_locks() {
        eprintln!("forge could not create its browser-check lock in {}: {e:#}", jobs::lock_dir().display());
    }
    let jobs = Jobs::load();
    let left = jobs.leftover_list();
    if !left.is_empty() {
        println!("{} leftover processes from earlier runs (App settings lists them, with a Stop button)", left.len());
    }
    orchestrator::adopt(&jobs);
    team::adopt(&jobs);
    recover_proposals(&jobs).await;
    tools::serve(jobs.clone()).await?;
    sched::spawn_loop(jobs.clone());
    team::spawn_loop(jobs.clone());
    orchestrator::spawn_loop(jobs.clone());
    axum::serve(listener, router(jobs).into_make_service_with_connect_info::<std::net::SocketAddr>()).await?;
    Ok(())
}
