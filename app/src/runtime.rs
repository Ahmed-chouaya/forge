//! Agent runtimes: Claude Code (and the e2e fake agent). A model is chosen as "runtime:model", e.g.
//! "claude:claude-sonnet-5-5"; "claude:" means Claude Code's default. OpenCode models are listed and named, but start_agent
//! refuses them for now.
use crate::jobs::{app_settings, forge_cli};
use serde_json::{Value, json};
use std::sync::Mutex;

pub struct Spec<'a> {
    pub model: &'a str,
    pub prompt: &'a str,
    pub resume: Option<&'a str>,
    /// No file edits (lead, verifier).
    pub read_only: bool,
    /// Every permission, as the owner chose for autonomous teams.
    pub full: bool,
    /// None: no dollar cap (a Claude subscription limited by the weekly share).
    pub budget_usd: Option<f64>,
    /// Forge's tool server config file (Claude Code).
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
    let s = app_settings();
    let mode = if spec.full { "bypassPermissions" } else { s["permissionMode"].as_str().unwrap_or("acceptEdits") };
    // --strict-mcp-config: agents do not inherit the owner's own MCP servers (forge passes its own when it has any).
    let mut args = vec!["-p".to_string(), spec.prompt.to_string(), "--output-format".into(), "stream-json".into(), "--verbose".into(), "--permission-mode".into(), mode.into(), "--strict-mcp-config".into()];
    if mode != "bypassPermissions" {
        args.extend(["--allowedTools".into(), "Bash(forge:*) Bash(npm:*) Bash(npx:*) Bash(node:*) Bash(git:*) Bash(ls:*) Bash(cat:*) Bash(grep:*) Bash(rg:*) Bash(find:*) Edit Write Read Glob Grep".into()]);
    }
    // Headless agents never sleep, schedule, ask, switch modes or worktrees, or start subagents (those would bypass
    // forge's caps and watchdog; forge's own `delegate` helper is the sanctioned way).
    let mut denied = "Bash(git push:*) Bash(git remote:*) Bash(git config:*) ScheduleWakeup CronCreate CronDelete CronList RemoteTrigger Monitor PushNotification EnterPlanMode ExitPlanMode AskUserQuestion EnterWorktree ExitWorktree SendToProject TaskStop Workflow Agent Task SendMessage TeamCreate TeamDelete".to_string();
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
    fn claude_commands() {
        let spec = Spec { model: "claude:claude-haiku-5-5", prompt: "p", resume: None, read_only: true, full: true, budget_usd: Some(2.5), mcp_config: None };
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

    /// A live verifier once called ScheduleWakeup and slept instead of verifying: no agent kind gets Claude Code's
    /// interactive, scheduling, session or subagent tools.
    #[test]
    fn headless_agents_never_get_interactive_tools() {
        for (read_only, full) in [(true, true), (true, false), (false, true), (false, false)] {
            let spec = Spec { model: "claude:", prompt: "p", resume: None, read_only, full, budget_usd: None, mcp_config: None };
            let args = command(&spec).1;
            let i = args.iter().position(|a| a == "--disallowedTools").unwrap();
            let denied: Vec<&str> = args[i + 1].split(' ').collect();
            for t in ["ScheduleWakeup", "CronCreate", "CronDelete", "CronList", "RemoteTrigger", "Monitor", "PushNotification", "EnterPlanMode", "ExitPlanMode", "AskUserQuestion", "EnterWorktree", "ExitWorktree", "SendToProject", "TaskStop", "Workflow", "Agent", "Task", "SendMessage", "TeamCreate", "TeamDelete"] {
                assert!(denied.contains(&t), "{t} is denied (read_only {read_only}, full {full})");
            }
        }
    }
}
