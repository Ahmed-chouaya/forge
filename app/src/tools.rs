//! The tool server agents call (Phase 2): MCP over HTTP on its own port, reachable from inside the fence. Every action
//! goes through the same API route the owner's buttons use, inside the role's allowlist (`ALLOW`); owner-only
//! changes become proposal cards the owner applies.

use crate::jobs::SharedJobs;
use crate::orchestrator::{self, Card};
use crate::store::list_repos;
use axum::body::Body;
use axum::http::{HeaderMap, Request, StatusCode};
use axum::response::{IntoResponse, Response};
use axum::Json;
use serde_json::{json, Value};
use sha2::{Digest, Sha256};
use std::sync::OnceLock;
use tower::ServiceExt;

pub static TOOL_PORT: OnceLock<u16> = OnceLock::new();

/// Who is calling, set only by in-process code (the tool server); the browser can never send it.
#[derive(Clone, Debug)]
pub struct Caller {
    pub thread: Option<String>,
    /// The turn was started by an owner message: only then may it change anything.
    pub owner_turn: bool,
}

/// A request forge makes to itself for the owner (applying a proposal): treated like the owner's own browser.
#[derive(Clone, Debug)]
pub struct Internal;

enum Keys {
    Any,
    /// The body may hold only these keys.
    Only(&'static [&'static str]),
    /// The body's field must be one of these values.
    FieldIn(&'static str, &'static [&'static str]),
}

struct Allow {
    method: &'static str,
    pattern: &'static str,
    keys: Keys,
    doc: &'static str,
}

const READ: &[&str] = &[
    "/api/repos", "/api/repos/{id}/runs", "/api/repos/{id}/runs/{run}", "/api/repos/{id}/config", "/api/repos/{id}/features", "/api/repos/{id}/rules", "/api/repos/{id}/debt",
    "/api/repos/{id}/method", "/api/repos/{id}/git", "/api/repos/{id}/schedules", "/api/repos/{id}/team", "/api/repos/{id}/backlog", "/api/repos/{id}/rule-ideas", "/api/presets",
    "/api/schedules", "/api/models", "/api/settings", "/api/jobs", "/api/jobs/{id}", "/api/jobs/{id}/diff", "/api/chats", "/api/chats/{tid}",
];

/// The orchestrator's writes (D2 a). Rules that need current state live in the route handlers (see `doc`).
const ALLOW: &[Allow] = &[
    Allow { method: "POST", pattern: "/api/repos/{id}/team/chat", keys: Keys::Only(&["text"]), doc: "{text}: message the team lead (it sees \"From the orchestrator:\")" },
    Allow { method: "PUT", pattern: "/api/repos/{id}/team", keys: Keys::Only(&["running", "maxAgents"]), doc: "{running?: bool, maxAgents?: lower than now}: start or pause a team, or run fewer agents" },
    Allow { method: "POST", pattern: "/api/repos/{id}/team/meeting", keys: Keys::Any, doc: "{}: ask the lead for a report now" },
    Allow { method: "POST", pattern: "/api/repos/{id}/team/tasks/{tid}", keys: Keys::FieldIn("action", &["retry", "cancel"]), doc: "{action: \"retry\" | \"cancel\", note?}: retry a blocked task (once per task) or cancel one" },
    Allow { method: "POST", pattern: "/api/repos/{id}/jobs", keys: Keys::FieldIn("kind", &["check", "verify", "discover"]), doc: "{kind: \"check\" | \"verify\" | \"discover\", features?: [ids]}: run checks, verification or page discovery" },
    Allow { method: "POST", pattern: "/api/jobs/{id}/cancel", keys: Keys::Any, doc: "{}: cancel a job this chat started" },
    Allow { method: "POST", pattern: "/api/jobs/{id}/review", keys: Keys::FieldIn("action", &["sendback"]), doc: "{action: \"sendback\", note}: send a solo agent task waiting for review back to its agent" },
    Allow { method: "POST", pattern: "/api/schedules/{sid}/run", keys: Keys::Any, doc: "{}: run an automation now (only check, verify or discover automations)" },
    Allow { method: "POST", pattern: "/api/chats/{tid}/act", keys: Keys::FieldIn("action", &["plan", "research", "drop"]), doc: "{repo: id, idea: \"B3\", action: \"plan\" | \"research\" | \"drop\"}: act on a backlog idea" },
    Allow { method: "POST", pattern: "/api/repos/{id}/backlog", keys: Keys::Only(&["title", "note"]), doc: "{title, note}: add an idea to a project's backlog" },
];

/// Checks a request an agent makes against its allowlist. `matched` is axum's route pattern after routing.
pub fn allowed(method: &str, matched: &str, body: &Value) -> Result<(), String> {
    if method == "GET" {
        return if READ.contains(&matched) { Ok(()) } else { Err(format!("GET {matched} is not open to agents")) };
    }
    let rule = ALLOW.iter().find(|a| a.method == method && a.pattern == matched).ok_or_else(|| format!("{method} {matched} is owner-only: propose the change instead, or ask the owner"))?;
    match &rule.keys {
        Keys::Any => Ok(()),
        Keys::Only(keys) => match body.as_object() {
            Some(o) => o.keys().find(|k| !keys.contains(&k.as_str())).map_or(Ok(()), |k| Err(format!("{method} {matched}: \"{k}\" is owner-only"))),
            None if body.is_null() => Ok(()),
            None => Err("the body must be a JSON object".into()),
        },
        Keys::FieldIn(field, values) => match body[*field].as_str() {
            Some(v) if values.contains(&v) => Ok(()),
            v => Err(format!("{method} {matched}: {field} {} is owner-only (allowed: {})", v.unwrap_or("(missing)"), values.join(", "))),
        },
    }
}

pub fn hash_token(token: &str) -> String {
    hex(&Sha256::digest(token.as_bytes()))
}

fn hex(bytes: &[u8]) -> String {
    bytes.iter().map(|b| format!("{b:02x}")).collect()
}

fn caller_for(jobs: &SharedJobs, token: &str) -> Option<Caller> {
    if token.is_empty() {
        return None;
    }
    jobs.tool_caller(&hash_token(token)).map(|(thread, owner_turn)| Caller { thread, owner_turn })
}

/// Repositories are named by folder name in paths; ids are list positions that shift, so they are refused.
pub fn resolve_path(path: &str) -> Result<String, String> {
    let Some(rest) = path.strip_prefix("/api/repos/") else { return Ok(path.to_string()) };
    let (name, tail) = rest.split_once('/').map_or((rest, ""), |(n, t)| (n, t));
    if name.parse::<usize>().is_ok() {
        return Err(format!("name the repository by its folder name, not the number {name}"));
    }
    let repos = list_repos();
    let hits: Vec<usize> = repos.iter().enumerate().filter(|(_, r)| repo_name(r) == name).map(|(i, _)| i).collect();
    match hits.as_slice() {
        [i] => Ok(format!("/api/repos/{i}{}", if tail.is_empty() { String::new() } else { format!("/{tail}") })),
        [] => Err(format!("no registered repository is called {name}")),
        _ => Err(format!("more than one registered repository is called {name}")),
    }
}

fn repo_name(repo: &str) -> String {
    std::path::Path::new(repo).file_name().map(|n| n.to_string_lossy().into_owned()).unwrap_or_default()
}

/// Adds `repoName` next to fields that hold a repository id, so the agent can name it in its next call.
fn name_repos(v: &mut Value, repos: &[String]) {
    match v {
        Value::Object(o) => {
            for key in ["repo", "repoId"] {
                if let Some(name) = o.get(key).and_then(|x| x.as_u64()).and_then(|i| repos.get(i as usize)).map(|r| repo_name(r)) {
                    o.insert("repoName".into(), json!(name));
                }
            }
            o.values_mut().for_each(|x| name_repos(x, repos));
        }
        Value::Array(a) => a.iter_mut().for_each(|x| name_repos(x, repos)),
        _ => {}
    }
}

/// Runs one request through forge's own router, as `caller` (None: as the owner, for proposals).
pub async fn call_api(jobs: &SharedJobs, caller: Option<Caller>, method: &str, path: &str, body: Option<&Value>) -> (u16, Value) {
    let mut req = Request::builder().method(method).uri(path).header("x-forge", "1").header("content-type", "application/json");
    req = match caller {
        Some(c) => req.extension(c),
        None => req.extension(Internal),
    };
    let Ok(req) = req.body(body.map_or(Body::empty(), |b| Body::from(b.to_string()))) else {
        return (400, json!({ "error": "not a valid method or path" }));
    };
    let res = crate::router(jobs.clone()).oneshot(req).await.unwrap_or_else(|e| match e {});
    let status = res.status().as_u16();
    let bytes = axum::body::to_bytes(res.into_body(), 8 * 1024 * 1024).await.unwrap_or_default();
    let value = serde_json::from_slice(&bytes).unwrap_or_else(|_| json!(String::from_utf8_lossy(&bytes).chars().take(4000).collect::<String>()));
    (status, value)
}

async fn forge_api(jobs: &SharedJobs, caller: &Caller, args: &Value) -> Result<Value, String> {
    let method = args["method"].as_str().unwrap_or("GET").to_uppercase();
    let path = args["path"].as_str().unwrap_or("");
    if !path.starts_with("/api/") || path.contains("..") || path.contains('?') {
        return Err("path must be an /api/ route without a query string".into());
    }
    if method != "GET" && !caller.owner_turn {
        return Err("writes need a turn the owner started".into());
    }
    let resolved = resolve_path(path)?;
    let body = args.get("body").filter(|b| !b.is_null());
    let (status, mut value) = call_api(jobs, Some(caller.clone()), &method, &resolved, body).await;
    name_repos(&mut value, &list_repos());
    if method != "GET" && (200..300).contains(&status) {
        if let Some(thread) = &caller.thread {
            let what = body.and_then(|b| b["action"].as_str().or(b["kind"].as_str())).map(|a| format!(" {a}")).unwrap_or_default();
            orchestrator::add_card(thread, Card::action(&method, path, status, &format!("{method} {path}{what}")));
        }
    }
    Ok(json!({ "status": status, "body": value }))
}

/// The JSON values of `keys` in `current`, hashed: a proposal is applied only if they did not change since.
pub fn base_hash(current: &Value, keys: &[String]) -> String {
    let picked: Vec<Value> = keys.iter().map(|k| current.get(k).cloned().unwrap_or(Value::Null)).collect();
    hex(&Sha256::digest(Value::Array(picked).to_string().as_bytes()))
}

/// What a proposal changes: a project's config, method or features file, or its team (brief and models).
pub fn proposal_target(path: &str) -> Result<&'static str, String> {
    match path.rsplit('/').next().unwrap_or("") {
        "config" => Ok("config"),
        "features" => Ok("features"),
        "method" => Ok("method"),
        "team" => Ok("team"),
        _ => Err("only a project's config, method, features, or the team's brief and models can be proposed".into()),
    }
}

async fn propose(jobs: &SharedJobs, caller: &Caller, args: &Value) -> Result<Value, String> {
    let path = args["path"].as_str().unwrap_or("");
    let resolved = resolve_path(path)?;
    let segments: Vec<&str> = resolved.trim_start_matches("/api/repos/").split('/').collect();
    if !resolved.starts_with("/api/repos/") || segments.len() != 2 {
        return Err("propose takes /api/repos/<name>/config, …/method, …/features or …/team".into());
    }
    let kind = proposal_target(&resolved)?;
    let patch = args["patch"].as_object().cloned().ok_or("patch must be an object of the keys to change")?;
    if patch.is_empty() {
        return Err("the patch changes nothing".into());
    }
    if kind == "team" && patch.keys().any(|k| k != "brief" && k != "models") {
        return Err("for a team, only brief and models can be proposed".into());
    }
    let current = current_value(jobs, &resolved, kind).await?;
    let keys: Vec<String> = patch.keys().cloned().collect();
    let before: serde_json::Map<String, Value> = keys.iter().map(|k| (k.clone(), current.get(k).cloned().unwrap_or(Value::Null))).collect();
    let card = Card::proposal(path, Value::Object(patch.clone()), Value::Object(before.clone()), base_hash(&current, &keys), args["why"].as_str().unwrap_or(""));
    let id = card.id.clone();
    if let Some(thread) = &caller.thread {
        orchestrator::add_card(thread, card);
    }
    Ok(json!({ "proposal": id, "before": before, "after": patch, "note": "The owner sees this as a card with Apply and Decline. Nothing changed yet." }))
}

/// The current object a proposal patches, read through the router as the owner.
pub async fn current_value(jobs: &SharedJobs, resolved: &str, kind: &str) -> Result<Value, String> {
    let (status, value) = call_api(jobs, None, "GET", resolved, None).await;
    if status != 200 {
        return Err(format!("could not read {resolved}: {value}"));
    }
    Ok(if kind == "team" { value["team"].clone() } else { value })
}

fn tool_list() -> Value {
    let writes: Vec<String> = ALLOW.iter().map(|a| format!("- {} {} {}", a.method, a.pattern, a.doc)).collect();
    json!([
        {
            "name": "forge_api",
            "description": format!("Call forge's own API, the same routes the owner's buttons use. Name repositories by folder name: /api/repos/Systms/team. Reads (GET): {}. Writes:\n{}\nEverything else is owner-only: use propose for config, method, features, or a team's brief and models.", READ.join(", "), writes.join("\n")),
            "inputSchema": { "type": "object", "properties": { "method": { "type": "string", "enum": ["GET", "POST", "PUT"] }, "path": { "type": "string" }, "body": { "type": "object" } }, "required": ["method", "path"] }
        },
        {
            "name": "propose",
            "description": "Propose an owner-only change: the owner sees a card with the before and after and decides. path: /api/repos/<name>/config | method | features | team. patch: the top-level keys to set (for team, only brief or models).",
            "inputSchema": { "type": "object", "properties": { "path": { "type": "string" }, "patch": { "type": "object" }, "why": { "type": "string" } }, "required": ["path", "patch", "why"] }
        }
    ])
}

/// `POST /mcp` on the tool port: the stateless MCP subset (initialize, tools/list, tools/call).
pub async fn mcp(axum::extract::State(jobs): axum::extract::State<SharedJobs>, headers: HeaderMap, Json(rpc): Json<Value>) -> Response {
    if headers.contains_key("origin") {
        return (StatusCode::FORBIDDEN, "no browser requests").into_response();
    }
    let token = headers.get("authorization").and_then(|v| v.to_str().ok()).and_then(|v| v.strip_prefix("Bearer ")).unwrap_or("");
    let Some(caller) = caller_for(&jobs, token) else {
        return (StatusCode::UNAUTHORIZED, "unknown or finished job").into_response();
    };
    let id = rpc["id"].clone();
    let reply = |result: Value| Json(json!({ "jsonrpc": "2.0", "id": id, "result": result })).into_response();
    match rpc["method"].as_str().unwrap_or("") {
        "initialize" => reply(json!({ "protocolVersion": "2025-06-18", "capabilities": { "tools": {} }, "serverInfo": { "name": "forge", "version": "1" } })),
        m if m.starts_with("notifications/") => StatusCode::ACCEPTED.into_response(),
        "tools/list" => reply(json!({ "tools": tool_list() })),
        "tools/call" => {
            let args = &rpc["params"]["arguments"];
            let out = match rpc["params"]["name"].as_str().unwrap_or("") {
                "forge_api" => forge_api(&jobs, &caller, args).await,
                "propose" => propose(&jobs, &caller, args).await,
                other => Err(format!("unknown tool {other}")),
            };
            let (text, error) = match out {
                Ok(v) => (v.to_string(), false),
                Err(e) => (e, true),
            };
            reply(json!({ "content": [{ "type": "text", "text": text }], "isError": error }))
        }
        other => Json(json!({ "jsonrpc": "2.0", "id": id, "error": { "code": -32601, "message": format!("unknown method {other}") } })).into_response(),
    }
}

/// The tool listener: only `POST /mcp`, on a port the system picks.
pub async fn serve(jobs: SharedJobs) -> anyhow::Result<()> {
    let listener = tokio::net::TcpListener::bind(("127.0.0.1", 0)).await?;
    let _ = TOOL_PORT.set(listener.local_addr()?.port());
    let app = axum::Router::new().route("/mcp", axum::routing::post(mcp)).with_state(jobs);
    tokio::spawn(async move {
        let _ = axum::serve(listener, app).await;
    });
    Ok(())
}

/// The MCP config a tool-using job's runtime reads (Claude Code's and the fake runtime's format; OpenCode's too
/// through `opencode_config`).
pub fn mcp_config(port: u16, token: &str) -> Value {
    json!({ "mcpServers": { "forge": { "type": "http", "url": format!("http://127.0.0.1:{port}/mcp"), "headers": { "Authorization": format!("Bearer {token}") } } } })
}

pub fn opencode_config(port: u16, token: &str) -> Value {
    json!({ "mcp": { "forge": { "type": "remote", "url": format!("http://127.0.0.1:{port}/mcp"), "headers": { "Authorization": format!("Bearer {token}") }, "enabled": true } } })
}

/// A request the owner's browser could not have made for an agent. Used by `guard`.
pub fn check_request(caller: &Caller, method: &str, matched: Option<&str>, body: &Value) -> Result<(), String> {
    let Some(matched) = matched else { return Err("not an API route".into()) };
    if method != "GET" && !caller.owner_turn {
        return Err("writes need a turn the owner started".into());
    }
    allowed(method, matched, body)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn owner_only_routes_stay_owner_only() {
        let owner_only = [
            ("PUT", "/api/settings"), ("PUT", "/api/repos/{id}/config"), ("PUT", "/api/repos/{id}/method"), ("PUT", "/api/repos/{id}/features"), ("PUT", "/api/repos/{id}/gate"),
            ("POST", "/api/repos/{id}/team/decisions/{did}"), ("POST", "/api/repos/{id}/team/keys/{name}"), ("POST", "/api/repos"), ("DELETE", "/api/repos/{id}"), ("PUT", "/api/remote"),
            ("POST", "/api/repos/{id}/schedules"), ("PUT", "/api/schedules/{sid}"), ("POST", "/api/projects"), ("POST", "/api/uploads"), ("POST", "/api/repos/{id}/preset"),
        ];
        for (m, p) in owner_only {
            assert!(allowed(m, p, &json!({})).is_err(), "{m} {p} must be owner-only");
        }
        for p in ["/api/health", "/api/remote", "/api/repos/{id}/evidence/{run}/{feature}/{file}", "/api/uploads/{uid}/{name}", "/api/repos/{id}/files/{*path}"] {
            assert!(allowed("GET", p, &Value::Null).is_err(), "GET {p} is not for agents");
        }
    }

    #[test]
    fn body_rules_hold() {
        assert!(allowed("PUT", "/api/repos/{id}/team", &json!({ "running": false })).is_ok());
        assert!(allowed("PUT", "/api/repos/{id}/team", &json!({ "brief": "new brief text here" })).is_err(), "the brief is the owner's");
        assert!(allowed("PUT", "/api/repos/{id}/team", &json!({ "running": true, "autoMerge": true })).is_err());
        assert!(allowed("POST", "/api/jobs/{id}/review", &json!({ "action": "approve" })).is_err(), "approving is the owner's");
        assert!(allowed("POST", "/api/jobs/{id}/review", &json!({ "action": "sendback", "note": "x" })).is_ok());
        assert!(allowed("POST", "/api/repos/{id}/jobs", &json!({ "kind": "agent" })).is_err(), "agents start no agents");
        assert!(allowed("POST", "/api/repos/{id}/jobs", &json!({ "kind": "verify" })).is_ok());
        assert!(allowed("POST", "/api/repos/{id}/team/tasks/{tid}", &json!({ "action": "retry" })).is_ok());
    }

    #[test]
    fn writes_need_an_owner_turn_and_numbers_are_not_names() {
        let c = Caller { thread: None, owner_turn: false };
        assert!(check_request(&c, "POST", Some("/api/repos/{id}/team/meeting"), &json!({})).unwrap_err().contains("owner started"));
        assert!(check_request(&c, "GET", Some("/api/repos"), &Value::Null).is_ok());
        assert!(check_request(&c, "GET", None, &Value::Null).is_err(), "the fallback route is never an agent's");
        assert!(resolve_path("/api/repos/0/team").unwrap_err().contains("folder name"));
        assert_eq!(resolve_path("/api/jobs").unwrap(), "/api/jobs");
        assert!(proposal_target("/api/settings").is_err(), "app settings cannot be proposed");
    }

    #[tokio::test]
    async fn the_tool_server_refuses_strangers_and_unknown_routes() {
        let jobs: SharedJobs = std::sync::Arc::new(crate::jobs::Jobs::default());
        let app = axum::Router::new().route("/mcp", axum::routing::post(mcp)).with_state(jobs.clone());
        let call = |headers: &[(&str, &str)]| {
            let mut req = Request::builder().method("POST").uri("/mcp").header("content-type", "application/json");
            for (k, v) in headers {
                req = req.header(*k, *v);
            }
            app.clone().oneshot(req.body(Body::from(json!({ "jsonrpc": "2.0", "id": 1, "method": "tools/list" }).to_string())).unwrap())
        };
        assert_eq!(call(&[("authorization", "Bearer nope")]).await.unwrap().status(), StatusCode::UNAUTHORIZED);
        assert_eq!(call(&[]).await.unwrap().status(), StatusCode::UNAUTHORIZED);
        assert_eq!(call(&[("authorization", "Bearer nope"), ("origin", "http://evil")]).await.unwrap().status(), StatusCode::FORBIDDEN);
        // An agent's write to a route that does not exist fails instead of getting the app's page.
        let agent = Caller { thread: None, owner_turn: true };
        assert_eq!(call_api(&jobs, Some(agent.clone()), "PUT", "/api/repos/0/team/", Some(&json!({ "running": true }))).await.0, 404);
        assert_eq!(call_api(&jobs, Some(agent.clone()), "PUT", "/api/settings", Some(&json!({}))).await.0, 403);
        assert_eq!(call_api(&jobs, Some(agent), "GE T", "/api/jobs", None).await.0, 400);
    }

    #[test]
    fn proposals_hash_only_the_keys_they_touch() {
        let a = json!({ "checks": [1], "dev": { "url": "x" } });
        let b = json!({ "checks": [1], "dev": { "url": "y" } });
        let keys = vec!["checks".to_string()];
        assert_eq!(base_hash(&a, &keys), base_hash(&b, &keys), "a change elsewhere does not make it stale");
        assert_ne!(base_hash(&a, &["dev".to_string()]), base_hash(&b, &["dev".to_string()]));
    }
}
