//! OpenCode 2.5. Only the trusted CLI's catalog and provider export can use the owner's data.
use crate::{jobs::Job, runtime};
use anyhow::{Result, anyhow, ensure};
use serde_json::{Value, json};
use std::path::{Path, PathBuf};
use std::sync::Mutex;

pub const BIN: &str = "/tmp/forge-opencode";
const FREE: &str = "-free";

pub fn valid(name: &str) -> bool {
    let segment = |s: &str| s.starts_with(|c: char| c.is_ascii_alphanumeric()) && s.chars().all(|c| c.is_ascii_alphanumeric() || "-_.@".contains(c));
    let (base, variant) = name.split_once('#').unwrap_or((name, "default"));
    segment(variant) && base.contains('/') && base.split('/').all(segment)
}

pub fn executable() -> Option<PathBuf> {
    if runtime::test_runtime() {
        return Some(Path::new(env!("CARGO_MANIFEST_DIR")).join("../test/e2e/fake-opencode.sh"));
    }
    let home = PathBuf::from(std::env::var_os("HOME")?);
    std::env::split_paths(&std::env::var_os("PATH")?)
        .filter(|p| p.is_absolute())
        .chain([home.join(".opencode/bin")])
        .map(|p| p.join(if cfg!(windows) { "opencode.exe" } else { "opencode" }))
        .find(|p| {
            #[cfg(unix)]
            { use std::os::unix::fs::PermissionsExt;
              p.metadata().is_ok_and(|m| m.is_file() && m.permissions().mode() & 0o111 != 0) }
            #[cfg(windows)]
            { p.is_file() }
        })
        .and_then(|p| p.canonicalize().ok())
}

fn query(bin: &Path, args: &[&str], owner: bool) -> Option<Vec<u8>> {
    let home = tempfile::tempdir().ok()?;
    let mut cmd = std::process::Command::new(bin);
    cmd.args(args)
        .arg("--standalone")
        .current_dir(home.path())
        .env_clear()
        .env("HOME", home.path())
        .env("PATH", std::env::var_os("PATH")?)
        .env("OPENCODE_DISABLE_PROJECT_CONFIG", "1")
        .env("OPENCODE_DISABLE_AUTOUPDATE", "1");
    if owner && !runtime::test_runtime() {
        let data = std::env::var_os("XDG_DATA_HOME")
            .map(PathBuf::from)
            .unwrap_or(PathBuf::from(std::env::var_os("HOME")?).join(".local/share"));
        cmd.env("XDG_DATA_HOME", data);
    }
    #[cfg(windows)]
    cmd.env("USERPROFILE", home.path()).env("SystemRoot", std::env::var_os("SystemRoot")?);
    let stdout = tempfile::tempfile().ok()?;
    let mut child = cmd.stdout(stdout.try_clone().ok()?).stderr(std::process::Stdio::null()).stdin(std::process::Stdio::null()).spawn().ok()?;
    let start = std::time::Instant::now();
    while child.try_wait().ok()?.is_none() {
        if start.elapsed().as_secs() >= 15 {
            let _ = child.kill();
            let _ = child.wait();
            return None;
        }
        std::thread::sleep(std::time::Duration::from_millis(25));
    }
    let mut out = child.wait_with_output().ok()?;
    use std::io::{Read, Seek};
    let mut stdout = stdout;
    stdout.rewind().ok()?;
    stdout.read_to_end(&mut out.stdout).ok()?;
    out.status.success().then_some(out.stdout)
}

fn catalog(clean: &[u8], connected: &[u8]) -> Vec<String> {
    let mut names = Vec::new();
    for (data, anonymous) in [(clean, true), (connected, false)] {
        for m in String::from_utf8_lossy(data).lines().map(str::trim) {
            if valid(m)
                && !m.contains('#')
                && m.ends_with(FREE) == anonymous
                && (!anonymous || m.starts_with("opencode/"))
                && (anonymous || !clean.split(|b| *b == b'\n').any(|l| l == m.as_bytes()))
            {
                names.push(m.to_owned());
            }
        }
    }
    names.sort();
    names.dedup();
    names
}

pub fn models() -> Vec<String> {
    static CACHE: Mutex<Option<(i64, Vec<String>)>> = Mutex::new(None);
    let Some(bin) = executable() else { return vec![] };
    if runtime::test_runtime() {
        return catalog(b"opencode/fixture-free", b"opencode-go/fixture");
    }
    let mut cache = CACHE.lock().unwrap();
    let now = crate::store::now_secs();
    if let Some((at, names)) = &*cache
        && now - at < 600
    {
        return names.clone();
    }
    let clean = query(&bin, &["models"], false).unwrap_or_default();
    let connected = query(&bin, &["models"], true).unwrap_or_default();
    let names = catalog(&clean, &connected);
    *cache = Some((now, names.clone()));
    names
}

fn active_key(bytes: &[u8], provider: &str) -> Option<Value> {
    let v: Value = serde_json::from_slice(bytes).ok()?;
    let mut keys = v.as_array()?.iter().filter(|k| k["integrationID"] == provider && k["active"] == true);
    let k = keys.next()?;
    if keys.next().is_some() || k["value"]["type"] != "key" || k["value"]["key"].as_str()?.is_empty() {
        return None;
    }
    Some(json!([k]))
}

pub fn prepare(model: &str) -> Result<(PathBuf, Option<Value>)> {
    let bin = executable().ok_or_else(|| anyhow!("OpenCode was not found. Install OpenCode 2.5 or later."))?;
    let base = model.split('#').next().unwrap();
    ensure!(
        valid(model) && models().iter().any(|m| m == base),
        "OpenCode does not offer this model. Choose an available model."
    );
    let key =
        if base.ends_with(FREE) {
            None
        } else {
            let provider = base.split_once('/').unwrap().0;
            let export = query(&bin, &["auth", "export", provider], true).unwrap_or_default();
            Some(active_key(&export, provider).ok_or_else(|| {
                anyhow!("OpenCode needs an active API key for {provider}. Reconnect it with opencode auth login or choose a free model.")
            })?)
        };
    Ok((bin, key))
}

pub fn config(model: &str, read_only: bool, full: bool, tools: Option<Value>) -> Value {
    let mut shell = json!({"*": if full {"allow"} else {"deny"}});
    if !full {
        for name in ["forge", "npm", "npx", "node", "git", "ls", "cat", "grep", "rg", "find"] {
            shell[format!("{name} *")] = json!("allow");
        }
    }
    for deny in ["git push*", "git remote*", "git config*"] {
        shell[deny] = json!("deny");
    }
    let mut cfg = json!({
        "model":model, "small_model":model, "enabled_providers":[model.split('/').next().unwrap()],
        "share":"disabled","autoupdate":false,"snapshot":false,
        "permission":{"task":"deny","question":"deny","external_directory":"deny","edit": if read_only {"deny"} else {"allow"}, "bash":shell}
    });
    if let Some(tools) = tools {
        let mut server = tools["mcpServers"]["forge"].clone();
        server["type"] = json!("remote");
        server["oauth"] = json!(false);
        cfg["mcp"] = json!({"forge":server});
    }
    cfg
}

pub fn command(model: &str, prompt: &str) -> (String, Vec<String>) {
    let mut args = vec!["run", "--standalone", "--format", "json", "--auto", "--model", model, "--", prompt];
    if model.split('#').next().unwrap().ends_with(FREE) {
        return (BIN.into(), args.into_iter().map(String::from).collect());
    }
    args.splice(
        ..0,
        ["-ec", r#""$0" auth import --standalone "$FORGE_OC_KEY" >/dev/null 2>&1 && exec "$0" "$@""#, BIN],
    );
    ("/bin/sh".into(), args.into_iter().map(String::from).collect())
}

#[derive(Default)]
pub struct Stream {
    answer: String,
    active: bool,
    complete: bool,
    error: Option<&'static str>,
}

impl Stream {
    pub fn line(&mut self, line: &str, j: &mut Job) {
        let v: Value = serde_json::from_str(line).unwrap_or_default();
        let p = &v["part"];
        // A buffered charge can arrive after a stop, especially on replay.
        if v["type"] == "step_finish" {
            let Some(cost) = p["cost"].as_f64().filter(|n| *n >= 0.) else {
                self.error.get_or_insert("OpenCode did not report a valid step cost");
                return;
            };
            let total = j.cost_usd.unwrap_or_default() + cost;
            j.cost_usd = Some(total);
            if j.opencode_limit.is_some_and(|limit| total >= limit) {
                self.error.get_or_insert("OpenCode reached the task budget");
            }
            let t = &p["tokens"];
            if !t["input"].is_u64()
                || !t["output"].is_u64()
                || t.get("cache").is_some_and(|c| !c.is_object())
                || [t.get("reasoning"), t["cache"].get("read"), t["cache"].get("write")]
                    .into_iter()
                    .flatten()
                    .any(|n| !n.is_u64())
            {
                self.error.get_or_insert("OpenCode returned invalid token counts");
                return;
            }
            for v in [&t["input"], &t["output"], &t["reasoning"], &t["cache"]["read"], &t["cache"]["write"]] {
                j.tokens = j.tokens.saturating_add(v.as_u64().unwrap_or_default());
            }
        }
        if self.error.is_some() {
            return;
        }
        for id in [v.get("sessionID"), p.get("sessionID")].into_iter().flatten() {
            let Some(sid) = id
                .as_str()
                .filter(|s| s.starts_with("ses_") && s.len() < 100 && s.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'_'))
            else {
                self.error = Some("OpenCode returned an invalid session");
                return;
            };
            if j.session_id.as_deref().is_some_and(|expected| expected != sid) {
                self.error = Some("OpenCode returned a different session");
                return;
            }
            j.session_id.get_or_insert_with(|| sid.to_string());
        }
        match v["type"].as_str().unwrap_or("") {
            "step_start" if !self.active && !self.complete => {
                self.active = true;
                j.in_tool = true;
                self.answer.clear();
                j.lines.push("● OpenCode step".into());
            }
            "text" if self.active && p["text"].is_string() => self.answer.push_str(p["text"].as_str().unwrap()),
            "reasoning" if self.active && p["text"].is_string() => {}
            "tool_use"
                if self.active
                    && p["tool"].as_str().is_some_and(|s| !s.is_empty())
                    && matches!(p["state"]["status"].as_str(), Some("completed" | "error")) =>
            {
                j.steps = j.steps.saturating_add(1);
                let tool = p["tool"]
                    .as_str()
                    .unwrap_or("")
                    .chars()
                    .filter(|c| c.is_ascii_alphanumeric() || *c == '_')
                    .take(80)
                    .collect::<String>();
                j.lines.push(format!("→ {tool}"));
            }
            "step_finish" if self.active => {
                self.active = false;
                j.in_tool = false;
                if p["reason"] == "stop" && !self.answer.trim().is_empty() {
                    self.complete = true;
                } else if p["reason"] != "tool-calls" {
                    self.error = Some("OpenCode ended without a complete answer");
                }
            }
            "error" => {
                let msg = v["error"].to_string().to_ascii_lowercase();
                self.error = Some(if v["error"]["type"] == "provider.no-route" {
                    "OpenCode says this model is unavailable. Choose another model"
                } else if msg.contains("limit") || msg.contains("quota") || msg.contains("429") {
                    "OpenCode usage limit reached. Try later or choose another model"
                } else {
                    "OpenCode provider error. Check the selected model and login"
                });
            }
            _ => self.error = Some("OpenCode returned an unexpected event. Check the CLI version"),
        }
    }

    pub fn failed(&self) -> Option<&'static str> {
        self.error
    }

    pub fn finish(self, j: &mut Job, exited: bool) -> bool {
        j.in_tool = false;
        if self.error.is_none() && j.stopped.is_some() {
            // A watchdog stop hands the checkout back to the worker. A provider failure pauses the team.
            j.result_ok = None;
            return false;
        }
        let ok = exited && self.complete && self.error.is_none() && j.status == crate::jobs::Status::Running;
        let answer = if ok {
            self.answer
        } else {
            self.error
                .unwrap_or("OpenCode did not complete successfully. Check the model, login and CLI version.")
                .to_string()
        };
        j.result_ok = Some(ok);
        j.lines.push(answer.clone());
        if ok {
            j.messages.push(answer.clone());
        }
        j.result = Some(answer);
        ok
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn catalog_never_upgrades_anonymous_models_to_connected() {
        assert_eq!(
            catalog(
                b"opencode/z-free\nopencode/big-pickle\n",
                b"opencode/z-free\nopencode-go/x\nopencode/big-pickle\nopencode/gone-free\nother/y\nother/y\nx/-oops"
            ),
            ["opencode-go/x", "opencode/z-free", "other/y"]
        );
        for bad in [
            "",
            "/x",
            "--other/model",
            "x/../y",
            "x/#",
            "foo",
            "x/y#z#q",
            "x/y --auto",
            "x/y\n",
            "x/y#--help",
        ] {
            assert!(!valid(bad), "{bad}");
        }
        assert!(valid("openrouter/vendor/model#high"));
        let (program, args) = command("opencode/x-free#high", "--provider=untrusted");
        assert_eq!(program, BIN);
        assert!(args.ends_with(&["opencode/x-free#high".into(), "--".into(), "--provider=untrusted".into()]));
        assert!(!args.iter().any(|a| a.contains("import")));
        let (_, args) = command("opencode-go/x", "$(touch /unsafe)");
        assert_eq!(args.last().unwrap(), "$(touch /unsafe)");
        assert!(!args[1].contains("unsafe"));
    }

    #[test]
    fn import_only_the_selected_active_key() {
        let key = |name, active, t| json!({"integrationID":name,"active":active,"value":{"type":t,"key":name}});
        let go = key("opencode-go", true, "key");
        let other = key("other", true, "key");
        let keys = json!([go, other, key("opencode-go", false, "key")]).to_string();
        assert_eq!(active_key(keys.as_bytes(), "opencode-go"), Some(json!([go])));
        assert_eq!(active_key(keys.as_bytes(), "other"), Some(json!([other])));
        for bad in [json!([go, go]), json!([other]), json!([key("opencode-go", true, "oauth")]), json!([])] {
            assert_eq!(active_key(bad.to_string().as_bytes(), "opencode-go"), None);
        }
    }

    #[test]
    fn private_config_pins_both_models_and_respects_roles_and_tools() {
        let name = "opencode/fixture-free";
        let c = config(name, true, false, Some(crate::tools::mcp_config(12600, "dummy")));
        assert_eq!(c["model"], name);
        assert_eq!(c["small_model"], name);
        assert_eq!(c["enabled_providers"], json!(["opencode"]));
        assert_eq!(c["mcp"]["forge"]["headers"]["Authorization"], "Bearer dummy");
        assert_eq!(c["permission"]["edit"], "deny");
        assert_eq!(c["permission"]["task"], "deny");
        assert_eq!(c["permission"]["bash"]["*"], "deny");
        let worker = config(name, false, true, None);
        assert!(worker.get("mcp").is_none());
        assert_eq!(worker["permission"]["bash"]["git push*"], "deny");
        assert_eq!(worker["permission"]["edit"], "allow");
    }

    fn run(lines: &[&str], exit: bool, limit: Option<f64>) -> Job {
        let mut j = Job {
            opencode_limit: limit,
            ..Job::default()
        };
        let mut s = Stream::default();
        for l in lines {
            s.line(l, &mut j);
        }
        assert!(j.messages.is_empty() && j.result.is_none());
        s.finish(&mut j, exit);
        j
    }
    const START: &str = r#"{"type":"step_start","sessionID":"ses_test"}"#;
    const PASS: &str = r#"{"type":"text","part":{"text":"VERDICT: PASS"}}"#;
    const TOOL: &str = r#"{"type":"tool_use","part":{"tool":"read","state":{"status":"completed","output":"private-key"}}}"#;
    const NEXT: &str =
        r#"{"type":"step_finish","part":{"reason":"tool-calls","cost":0.25,"tokens":{"input":3,"output":2,"reasoning":4,"cache":{"read":6,"write":5}}}}"#;
    const STOP: &str = r#"{"type":"step_finish","part":{"reason":"stop","cost":0.5,"tokens":{"input":4,"output":2}}}"#;

    #[test]
    fn only_publish_the_final_step_and_count_each_charge_once() {
        let j = run(
            &[
                START,
                PASS,
                TOOL,
                NEXT,
                START,
                r#"{"type":"text","part":{"text":"NOT "}}"#,
                r#"{"type":"text","part":{"text":"READY"}}"#,
                STOP,
            ],
            true,
            None,
        );
        assert_eq!(j.result.as_deref(), Some("NOT READY"));
        assert_eq!(j.result_ok, Some(true));
        assert_eq!(j.messages, ["NOT READY"]);
        assert_eq!((j.steps, j.cost_usd, j.tokens), (1, Some(0.75), 26));
        assert_eq!(j.session_id.as_deref(), Some("ses_test"));
        assert!(!serde_json::to_string(&j).unwrap().contains("private-key"));
    }

    #[test]
    fn in_flight_step_uses_long_timeout_and_watchdog_stops_are_retriable() {
        let mut j = Job::default();
        let mut s = Stream::default();
        s.line(START, &mut j);
        assert!(j.in_tool);
        s.line(NEXT, &mut j);
        assert!(!j.in_tool);
        s.line(START, &mut j);
        j.stopped = Some("watchdog".into());
        assert!(!s.finish(&mut j, false));
        assert_eq!(j.result_ok, None);
        assert!(!j.in_tool);
    }

    #[test]
    fn malformed_events_cannot_leave_a_passing_verdict() {
        for broken in [
            r#"{"type":"text","part":{"text":false}}"#,
            r#"{"type":"tool_use","part":{}}"#,
            r#"{"type":"tool_use","part":{"tool":"read","state":{}}}"#,
            r#"{"type":"tool_use","part":{"tool":"shell","state":{"status":"bogus"}}}"#,
            r#"{"type":"text","sessionID":"ses_another","part":{"text":"VERDICT: PASS"}}"#,
            r#"{"type":"text","sessionID":"ses_test","part":{"sessionID":"ses_other","text":"VERDICT: PASS"}}"#,
            r#"{"type":"step_finish","part":{"tokens":{"input":1,"output":"bad"},"cost":0,"reason":"stop"}}"#,
        ] {
            let mut j = Job::default();
            let mut stream = Stream::default();
            for line in [START, PASS, broken] {
                stream.line(line, &mut j);
            }
            assert!(stream.failed().is_some());
            stream.line(STOP, &mut j);
            assert!(!stream.finish(&mut j, true));
            assert!(j.messages.is_empty());
        }
    }

    #[test]
    fn never_publish_a_verdict_from_a_failed_or_incomplete_run() {
        let err = r#"{"type":"error","error":{"type":"provider.no-route","message":"private-key"}}"#;
        for j in [
            run(&[START, PASS], true, None),
            run(&[START, PASS, STOP], false, None),
            run(&[START, PASS, TOOL, NEXT, err], true, None),
            run(&[START, PASS, STOP, err], true, None),
            run(&[START, PASS, STOP, "oops"], true, None),
            run(&[START, STOP], true, None),
            run(&[START, PASS, STOP], true, Some(0.50)),
        ] {
            assert_eq!(j.result_ok, Some(false));
            assert!(j.messages.is_empty());
            let saved = serde_json::to_string(&j).unwrap();
            assert!(!saved.contains("PASS") && !saved.contains("private-key"));
        }
        assert!(run(&[err], true, None).result.unwrap().contains("unavailable"));
    }
}
