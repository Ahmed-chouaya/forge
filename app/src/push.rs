use crate::{
    ApiError, ApiResult,
    auth::{self, Session},
    jobs::{self, SharedJobs},
    store,
};
use anyhow::{Result, anyhow, bail};
use axum::{
    Extension, Json,
    http::StatusCode,
    response::sse::{Event, Sse},
    response::{IntoResponse, Response},
};
use serde_json::{Value, json};
use std::{collections::HashSet, convert::Infallible, path::Path, process::Stdio, sync::LazyLock, time::Duration};
use tokio::{
    io::AsyncWriteExt,
    process::Command,
    sync::{Semaphore, broadcast, mpsc},
};

static EVENTS: LazyLock<broadcast::Sender<Value>> = LazyLock::new(|| broadcast::channel(32).0);
static STREAMS: Semaphore = Semaphore::const_new(32);
static PUSHES: Semaphore = Semaphore::const_new(4);
static KEYS: tokio::sync::Mutex<()> = tokio::sync::Mutex::const_new(());
const INTERVAL: Duration = Duration::from_secs(10);
const FAILURE: &str = "Push notifications are unavailable. Check the browser subscription and the Forge installation.";

async fn helper(input: Value) -> Result<Value> {
    let path = Path::new(env!("CARGO_MANIFEST_DIR")).join("../src/web-push.mjs");
    let run = async {
        let mut child =
            Command::new("node").arg(path).kill_on_drop(true).stdin(Stdio::piped()).stdout(Stdio::piped()).stderr(Stdio::null()).spawn()?;
        child.stdin.take().unwrap().write_all(&serde_json::to_vec(&input)?).await?;
        let out = child.wait_with_output().await?;
        if !out.status.success() {
            bail!(FAILURE)
        }
        Ok::<_, anyhow::Error>(serde_json::from_slice(&out.stdout)?)
    };
    tokio::time::timeout(Duration::from_secs(10), run).await.ok().and_then(Result::ok).ok_or_else(|| anyhow!(FAILURE))
}

async fn keys() -> Result<Value> {
    let _one = KEYS.lock().await;
    if let Some(keys) = store::secret("vapid") {
        return Ok(keys);
    }
    let keys = helper(json!({"action":"generate"})).await?;
    store::set_secret("vapid", Some(keys.clone()))?;
    Ok(keys)
}

fn device(session: Option<Extension<Session>>) -> Result<Session, ApiError> {
    session.map(|s| s.0).ok_or_else(|| ApiError(StatusCode::FORBIDDEN, "Sign in on your remote device first.".into()))
}

pub async fn get(session: Option<Extension<Session>>) -> ApiResult {
    let s = device(session)?;
    let enabled = auth::subscription(&s).flatten().is_some();
    Ok(Json(json!({"publicKey":keys().await?["publicKey"],"enabled":enabled})))
}

pub(crate) fn validate(value: &Value) -> Result<Value> {
    let endpoint = value["endpoint"].as_str().unwrap_or("");
    let allowed = ["https://fcm.googleapis.com/", "https://updates.push.services.mozilla.com/", "https://web.push.apple.com/"];
    let valid = |key: &str, n| {
        value["keys"][key].as_str().is_some_and(|s| s.len() == n && s.bytes().all(|c| c.is_ascii_alphanumeric() || c == b'-' || c == b'_'))
    };
    if endpoint.len() > 2048
        || !allowed.iter().any(|prefix| endpoint.starts_with(prefix) && endpoint.len() > prefix.len())
        || !endpoint.bytes().all(|c| c.is_ascii_graphic() && !matches!(c, b'#' | b'\\'))
        || !valid("p256dh", 87)
        || !valid("auth", 22)
    {
        bail!("Unsupported notification subscription.")
    }
    Ok(json!({"endpoint":endpoint,"keys":{"p256dh":value["keys"]["p256dh"],"auth":value["keys"]["auth"]}}))
}

pub async fn put(session: Option<Extension<Session>>, Json(body): Json<Value>) -> ApiResult {
    let s = device(session)?;
    let sub = body.get("subscription").ok_or_else(|| anyhow!("Missing subscription"))?;
    if sub.is_null() {
        auth::subscribe(&s, None, None)?;
    } else {
        let sub = validate(sub)?;
        let _permit = PUSHES.try_acquire().map_err(|_| anyhow!("Busy sending alerts. Try again shortly."))?;
        let pair = keys().await?;
        helper(json!({"action":"validate","subscription":sub,"keys":pair})).await?;
        auth::subscribe(&s, Some(sub), None)?;
    }
    Ok(Json(json!({"enabled":!sub.is_null()})))
}

pub async fn events(session: Option<Extension<Session>>) -> Response {
    let Ok(permit) = STREAMS.try_acquire() else { return StatusCode::TOO_MANY_REQUESTS.into_response() };
    let state = (EVENTS.subscribe(), session, permit);
    let stream = futures_util::stream::unfold(state, |(mut rx, session, permit)| async move {
        let msg = tokio::time::timeout(INTERVAL, rx.recv()).await;
        if session.as_ref().is_some_and(|s| auth::subscription(&s.0).is_none()) {
            return None;
        }
        let event = match msg {
            Err(_) => Event::default().comment("heartbeat"),
            Ok(Ok(v)) => Event::default().data(v.to_string()),
            Ok(Err(_)) => return None,
        };
        Some((Ok::<_, Infallible>(event), (rx, session, permit)))
    });
    Sse::new(stream).into_response()
}

type Sample = HashSet<(&'static str, String)>;

fn sample(jobs: &SharedJobs) -> Sample {
    let mut keys = Sample::new();
    let repos = store::list_repos();
    for root in &repos {
        if let Some(t) = crate::team::load(root) {
            for d in t.decisions.iter().filter(|d| d.answer.is_none()) {
                keys.insert(("decision", format!("{root}/{}", d.id)));
            }
        }
        if let Ok(state) = crate::release::load(root) {
            for d in state.deploys {
                if let Some(n) = d.notice {
                    keys.insert(("failure", format!("{root}/{}/{}/{n}", d.name, d.since)));
                }
            }
        }
    }
    for (root, id, launched) in jobs.inbox_failures() {
        if repos.contains(&root) {
            keys.insert((if launched { "agent" } else { "failure" }, id));
        }
    }
    for s in crate::sched::all() {
        if s.enabled && (s.action == "briefing" || repos.contains(&s.repo)) && s.last_note.as_deref().is_some_and(|n| n.starts_with("failed:")) {
            keys.insert(("failure", format!("{}/{:?}", s.id, s.last_run)));
        }
    }
    if let Some(id) = crate::orchestrator::load_thread(crate::orchestrator::BRIEFING).and_then(|t| t.last_briefing) {
        keys.insert(("briefing", id));
    }
    keys
}

fn changes(previous: &Sample, current: &Sample, notify: bool) -> Vec<Value> {
    let kinds: HashSet<_> = current.difference(previous).map(|(kind, _)| *kind).collect();
    let mut alerts = vec![];
    for (kind, title, link) in [
        ("decision", "Forge needs you", "#/inbox"),
        ("failure", "A Forge run failed", "#/inbox"),
        ("briefing", "Your briefing is ready", "#/c/briefing"),
    ] {
        let agent_only = kind == "failure" && !kinds.contains("failure") && kinds.contains("agent");
        if kinds.contains(kind) || agent_only {
            alerts.push(json!({"kind":kind,"title":title,"link":link,"native":notify,"agentOnly":agent_only}));
        }
    }
    alerts
}

async fn deliver(session: Session, subscription: Value, payload: Value) {
    if crate::runtime::test_runtime() || auth::subscription(&session).flatten().as_ref() != Some(&subscription) {
        return;
    }
    let Some(keys) = store::secret("vapid") else { return };
    let Ok(out) = helper(json!({"action":"send","subscription":subscription,"payload":payload,"keys":keys})).await else { return };
    if matches!(out["status"].as_u64(), Some(404 | 410)) {
        let _ = auth::subscribe(&session, None, Some(&subscription));
    }
}

pub fn start(jobs: SharedJobs) {
    let (send, mut recv) = mpsc::channel(64);
    tokio::spawn(async move {
        while let Some((session, sub, payload)) = recv.recv().await {
            let Ok(permit) = PUSHES.acquire().await else { break };
            tokio::spawn(async move {
                let _permit = permit;
                deliver(session, sub, payload).await;
            });
        }
    });
    tokio::spawn(async move {
        let mut previous = None;
        loop {
            let jobs = jobs.clone();
            if let Ok((current, notify)) = tokio::task::spawn_blocking(move || (sample(&jobs), jobs::app_settings()["notify"] != false)).await {
                if let Some(last) = &previous {
                    for alert in changes(last, &current, notify) {
                        let _ = EVENTS.send(alert.clone());
                        if !crate::runtime::test_runtime() {
                            for (session, sub) in auth::subscriptions() {
                                let payload = json!({"title":alert["title"],"link":alert["link"]});
                                let _ = send.try_send((session, sub, payload));
                            }
                        }
                    }
                }
                previous = Some(current);
            }
            tokio::time::sleep(INTERVAL).await;
        }
    });
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn private_details_and_repeats_never_reach_clients() {
        let first = Sample::from([("decision", "secret1".into()), ("decision", "secret2".into()), ("agent", "secret3".into())]);
        let diff = changes(&Sample::new(), &first, true);
        assert_eq!(diff.len(), 2);
        assert_eq!(diff[1]["agentOnly"], true);
        assert!(!json!(diff).to_string().contains("secret"));
        assert!(changes(&first, &first, true).is_empty());
        let new = Sample::from([("briefing", "secret".into())]);
        let diff = changes(&first, &new, false);
        assert_eq!(diff[0]["native"], false);
        assert_eq!(diff[0]["link"], "#/c/briefing");
    }
    #[test]
    fn only_browser_provider_endpoints_accept_well_formed_keys() {
        let subscription = |url: &str| json!({"endpoint":url,"keys":{"p256dh":"a".repeat(87),"auth":"b".repeat(22)}});
        for url in [
            "http://localhost/",
            "https://fcm.googleapis.com@evil.org/",
            "https://web.push.apple.com.foo/t",
            "https://updates.push.services.mozilla.com:3030/u",
            "https://fcm.googleapis.com/x#fragment",
        ] {
            assert!(validate(&subscription(url)).is_err());
        }
        assert!(validate(&subscription("https://web.push.apple.com/push/id")).is_ok());
    }
}
