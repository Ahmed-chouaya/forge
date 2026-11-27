//! Agent runtimes: Claude Code and OpenCode. A model is chosen as "runtime:model", e.g.
//! "claude:claude-sonnet-5-5" or "opencode:opencode/deepseek-v4.1-flash-free"; "claude:" means Claude Code's default.
use crate::jobs::{AgentLine, app_settings, forge_cli};
use serde_json::{Value, json};
use std::sync::Mutex;

pub struct Spec<'a> {
    pub model: &'a str,
    pub prompt: &'a str,
    pub resume: Option<&'a str>,
    pub title: &'a str,
    /// No file edits (lead, verifier).
    pub read_only: bool,
    /// Every permission, as the owner chose for autonomous teams.
    pub full: bool,
    /// None: no dollar cap (a Claude subscription limited by the weekly share).
    pub budget_usd: Option<f64>,
    /// Forge's tool server config file (Claude Code); OpenCode reads it through OPENCODE_CONFIG.
    pub mcp_config: Option<String>,
}

/// Splits "runtime:model"; anything without a known runtime prefix is a Claude model name (older settings).
pub fn split(model_ref: &str) -> (&str, &str) {
    match model_ref.split_once(':') {
        Some((rt @ ("claude" | "opencode" | "fake"), m)) => (rt, m),
        _ => ("claude", model_ref),
    }
}

/// The model to use when none is given: App settings → model.
pub fn resolve(model_ref: &str) -> String {
    if !model_ref.trim().is_empty() {
        return model_ref.trim().to_string();
    }
    let m = app_settings()["model"].as_str().unwrap_or("").to_string();
    if m.contains(':') { m } else { format!("claude:{m}") }
}

pub fn valid(model_ref: &str) -> bool {
    let (rt, m) = split(model_ref);
    let known = rt == "claude" || rt == "opencode" || (rt == "fake" && test_runtime() && !m.contains('/') && !m.contains(".."));
    known && m.chars().all(|c| c.is_ascii_alphanumeric() || "-_./#@".contains(c))
}

/// The scripted test agent is accepted only in the throwaway forge e2e tests start (FORGE_TEST_RUNTIME=1).
pub fn test_runtime() -> bool {
    std::env::var("FORGE_TEST_RUNTIME").is_ok_and(|v| v == "1")
}

fn fake_dir() -> std::path::PathBuf {
    std::path::Path::new(env!("CARGO_MANIFEST_DIR")).join("../test/e2e")
}

pub fn command(spec: &Spec) -> (String, Vec<String>) {
    let (rt, model) = split(spec.model);
    if rt == "fake" {
        let dir = fake_dir();
        let script = dir.join("fake").join(format!("{model}.json"));
        return ("node".into(), vec![dir.join("fake-agent.mjs").to_string_lossy().into_owned(), script.to_string_lossy().into_owned()]);
    }
    if rt == "opencode" {
        let mut args: Vec<String> = vec!["run".into(), "--standalone".into(), "--format".into(), "json".into(), "--auto".into(), "--title".into(), spec.title.chars().take(80).collect()];
        if !model.is_empty() {
            args.extend(["--model".into(), model.into()]);
        }
        if spec.read_only {
            args.extend(["--agent".into(), "plan".into()]);
        }
        if let Some(s) = spec.resume {
            args.extend(["--session".into(), s.into()]);
        }
        args.extend(["--".into(), spec.prompt.into()]);
        return ("opencode".into(), args);
    }
    let s = app_settings();
    let mode = if spec.full { "bypassPermissions" } else { s["permissionMode"].as_str().unwrap_or("acceptEdits") };
    // --strict-mcp-config: agents do not inherit the owner's own MCP servers (forge passes its own when it has any).
    let mut args = vec!["-p".to_string(), spec.prompt.to_string(), "--output-format".into(), "stream-json".into(), "--verbose".into(), "--permission-mode".into(), mode.into(), "--strict-mcp-config".into()];
    if mode != "bypassPermissions" {
        args.extend(["--allowedTools".into(), "Bash(forge:*) Bash(npm:*) Bash(npx:*) Bash(node:*) Bash(git:*) Bash(ls:*) Bash(cat:*) Bash(grep:*) Bash(rg:*) Bash(find:*) Edit Write Read Glob Grep".into()]);
    }
    let mut denied = "Bash(git push:*) Bash(git remote:*) Bash(git config:*)".to_string();
    if spec.read_only {
        denied.push_str(" Edit Write NotebookEdit");
    } else {
        let (prog, cli) = forge_cli();
        let gate = format!("{} {} gate --injected", prog, cli.join(" ")).replace("  ", " ");
        args.extend(["--settings".into(), json!({ "hooks": { "Stop": [{ "hooks": [{ "type": "command", "command": gate, "timeout": 600 }] }] } }).to_string()]);
    }
    args.extend(["--disallowedTools".into(), denied]);
    if !model.is_empty() {
        args.extend(["--model".into(), model.into()]);
    }
    if let Some(sid) = spec.resume {
        args.extend(["--resume".into(), sid.into()]);
    }
    if let Some(f) = &spec.mcp_config {
        args.extend(["--mcp-config".into(), f.clone()]);
    }
    if let Some(b) = spec.budget_usd {
        args.extend(["--max-budget-usd".into(), format!("{b:.2}")]);
    }
    ("claude".into(), args)
}

fn short(value: &Value, max: usize) -> String {
    let s = match value {
        Value::String(s) => s.clone(),
        Value::Null => String::new(),
        other => other.to_string(),
    };
    let one_line = s.replace('\n', " ");
    if one_line.chars().count() > max { format!("{}…", one_line.chars().take(max).collect::<String>()) } else { one_line }
}

/// One line of `opencode run --format json`. OpenCode has no final result event: the last text is the result, and
/// success comes from the exit code (or an `error` event).
pub fn parse_opencode_line(line: &str) -> AgentLine {
    let mut out = AgentLine::default();
    let Ok(v) = serde_json::from_str::<Value>(line) else {
        if !line.trim().is_empty() {
            out.lines.push(line.to_string());
        }
        return out;
    };
    out.session_id = v["sessionID"].as_str().map(String::from);
    let part = &v["part"];
    match v["type"].as_str() {
        Some("text") => {
            let text = part["text"].as_str().unwrap_or("");
            out.lines.extend(text.lines().map(String::from));
            if !text.trim().is_empty() {
                out.texts.push(text.to_string());
                out.result = Some(text.to_string());
            }
        }
        Some("tool_use") => {
            let input = &part["state"]["input"];
            let detail = ["command", "filePath", "path", "pattern", "description", "url"].iter().find_map(|k| input.get(*k)).map(|d| short(d, 160)).unwrap_or_else(|| short(input, 160));
            out.lines.push(format!("→ {} {detail}", part["tool"].as_str().unwrap_or("tool")));
            if part["state"]["status"] == "error" {
                out.lines.push(format!("  ✗ {}", short(&part["state"]["error"], 300)));
            }
        }
        Some("step_start") => out.tool_open = Some(true),
        Some("step_finish") => {
            out.tool_open = Some(false);
            out.cost_add = part["cost"].as_f64();
            let t = &part["tokens"];
            out.tokens_add = ["input", "output", "reasoning"].iter().filter_map(|k| t[*k].as_u64()).sum::<u64>() + t["cache"]["read"].as_u64().unwrap_or(0);
        }
        Some("error") => {
            let msg = v["error"]["message"].as_str().or(v["error"]["data"]["message"].as_str()).unwrap_or("OpenCode reported an error").to_string();
            out.lines.push(format!("✗ {msg}"));
            out.result = Some(msg);
            out.success = Some(false);
        }
        _ => {}
    }
    out
}

static OPENCODE_MODELS: Mutex<Option<(i64, Vec<String>)>> = Mutex::new(None);

fn on_path(program: &str) -> bool {
    std::process::Command::new("sh").args(["-c", &format!("command -v {program}")]).output().is_ok_and(|o| o.status.success())
}

/// Every model the runtimes on this machine offer, for the pickers.
pub fn models() -> Value {
    let mut list = vec![];
    if on_path("claude") {
        list.push(json!({ "ref": "claude:", "runtime": "claude", "label": "Claude Code · default model" }));
        for m in ["claude-opus-5-5", "claude-sonnet-5-5", "claude-haiku-5-5", "claude-fable-5-2"] {
            list.push(json!({ "ref": format!("claude:{m}"), "runtime": "claude", "label": format!("Claude Code · {m}") }));
        }
    }
    let now = crate::store::now_secs();
    let mut cache = OPENCODE_MODELS.lock().unwrap();
    if cache.as_ref().is_none_or(|(at, _)| now - at > 600) && on_path("opencode") {
        let out = std::process::Command::new("opencode").arg("models").output();
        let names: Vec<String> = out.map(|o| String::from_utf8_lossy(&o.stdout).lines().map(|l| l.trim().to_string()).filter(|l| l.contains('/') && !l.contains(' ')).collect()).unwrap_or_default();
        *cache = Some((now, names));
    }
    for m in cache.as_ref().map(|(_, v)| v.clone()).unwrap_or_default() {
        list.push(json!({ "ref": format!("opencode:{m}"), "runtime": "opencode", "label": format!("OpenCode · {m}"), "free": m.ends_with("-free") }));
    }
    if test_runtime() {
        let mut names: Vec<String> = std::fs::read_dir(fake_dir().join("fake")).into_iter().flatten().flatten().filter_map(|e| e.path().file_stem().map(|s| s.to_string_lossy().into_owned())).collect();
        names.sort();
        for m in names {
            list.push(json!({ "ref": format!("fake:{m}"), "runtime": "fake", "label": format!("Test agent · {m}") }));
        }
    }
    json!(list)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn opencode_commands_and_events() {
        let spec = Spec { model: "opencode:opencode/deepseek-v4.1-flash-free", prompt: "-starts with a dash", resume: Some("ses_1"), title: "t", read_only: true, full: true, budget_usd: Some(1.0), mcp_config: None };
        let (prog, args) = command(&spec);
        assert_eq!(prog, "opencode");
        assert!(args.windows(2).any(|w| w == ["--agent", "plan"]));
        assert!(args.windows(2).any(|w| w == ["--session", "ses_1"]));
        assert_eq!(&args[args.len() - 2..], ["--", "-starts with a dash"]);

        let text = parse_opencode_line(r#"{"type":"text","sessionID":"ses_1","part":{"type":"text","text":"All done\nbye"}}"#);
        assert_eq!(text.session_id.as_deref(), Some("ses_1"));
        assert_eq!(text.result.as_deref(), Some("All done\nbye"));
        let tool = parse_opencode_line(r#"{"type":"tool_use","sessionID":"s","part":{"type":"tool","tool":"shell","state":{"status":"error","input":{"command":"forge check"},"error":"boom"}}}"#);
        assert_eq!(tool.lines, vec!["→ shell forge check", "  ✗ boom"]);
        let step = parse_opencode_line(r#"{"type":"step_finish","part":{"cost":0.01,"tokens":{"input":10,"output":5,"reasoning":1,"cache":{"read":4}}}}"#);
        assert_eq!((step.cost_add, step.tokens_add), (Some(0.01), 20));
        let err = parse_opencode_line(r#"{"type":"error","sessionID":"s","error":{"type":"provider.auth","message":"subscription required"}}"#);
        assert_eq!(err.success, Some(false));
    }

    #[test]
    fn claude_commands() {
        let spec = Spec { model: "claude:claude-haiku-5-5", prompt: "p", resume: None, title: "t", read_only: true, full: true, budget_usd: Some(2.5), mcp_config: None };
        let (prog, args) = command(&spec);
        assert_eq!(prog, "claude");
        assert!(args.windows(2).any(|w| w == ["--max-budget-usd", "2.50"]));
        assert!(!command(&Spec { budget_usd: None, ..spec }).1.iter().any(|a| a == "--max-budget-usd"), "no dollar cap when the weekly share limits the run");
        assert!(args.windows(2).any(|w| w == ["--model", "claude-haiku-5-5"]));
        assert!(args.windows(2).any(|w| w == ["--permission-mode", "bypassPermissions"]));
        assert!(args.iter().any(|a| a.contains("Edit Write")), "read-only agents cannot edit");
        assert!(!args.iter().any(|a| a == "--settings"), "read-only agents get no stop hook");
        assert_eq!(split("claude-sonnet-5-5"), ("claude", "claude-sonnet-5-5"));
        assert!(valid("opencode:opencode/glm-5.3-flash#high") && !valid("opencode:x; rm -rf /"));
    }
}
