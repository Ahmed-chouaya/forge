use crate::store::{forge_home, now_secs, read_json, write_json};
use anyhow::{Result, anyhow, bail};
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::process::Stdio;
use std::sync::{Arc, Mutex};
use tokio::io::{AsyncBufReadExt, BufReader};
use tokio::process::Command;

#[derive(Clone, Debug, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "lowercase")]
pub enum Status {
    Running,
    Ok,
    Failed,
    Cancelled,
}

#[derive(Clone, Debug, Serialize, Deserialize)]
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
    #[serde(default)]
    pub prompt: Option<String>,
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
    let defaults = json!({ "permissionMode": "acceptEdits", "model": "", "commit": true, "notify": true });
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
    write_json(&forge_home().join("app/settings.json"), value)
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

fn new_id(kind: &str) -> String {
    let nanos = std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map(|d| d.as_nanos()).unwrap_or(0);
    format!("{}-{kind}", nanos / 1_000_000)
}

impl Jobs {
    pub fn load() -> SharedJobs {
        let jobs = Jobs::default();
        if let Ok(entries) = std::fs::read_dir(jobs_dir()) {
            for entry in entries.flatten() {
                if let Ok(mut job) = read_json(&entry.path()).and_then(|v| serde_json::from_value::<Job>(v).map_err(Into::into)) {
                    if job.status == Status::Running {
                        job.status = Status::Failed;
                        job.lines.push("[forge-app restarted while this job was running]".into());
                    }
                    jobs.jobs.lock().unwrap().insert(job.id.clone(), job);
                }
            }
        }
        Arc::new(jobs)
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
        Some(v)
    }

    pub fn running(&self, repo: &str, kinds: &[&str]) -> Option<String> {
        self.jobs.lock().unwrap().values().find(|j| j.repo == repo && j.status == Status::Running && kinds.contains(&j.kind.as_str())).map(|j| j.id.clone())
    }

    fn update(&self, id: &str, f: impl FnOnce(&mut Job)) {
        if let Some(job) = self.jobs.lock().unwrap().get_mut(id) {
            f(job);
        }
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

    pub fn repo_of(&self, id: &str) -> Option<String> {
        self.jobs.lock().unwrap().get(id).map(|j| j.repo.clone())
    }

    pub fn session_of(&self, id: &str) -> Option<(String, String)> {
        let jobs = self.jobs.lock().unwrap();
        let j = jobs.get(id)?;
        Some((j.repo.clone(), j.session_id.clone()?))
    }

    pub fn cancel(&self, id: &str) -> Result<()> {
        let pid = self.pids.lock().unwrap().get(id).copied().ok_or_else(|| anyhow!("job {id} is not running"))?;
        unsafe_kill_group(pid);
        self.update(id, |j| j.status = Status::Cancelled);
        Ok(())
    }

    pub fn start(self: &Arc<Self>, repo: &str, kind: &str, title: &str, program: String, args: Vec<String>, agent: bool, parent: Option<String>, prompt: Option<String>) -> Result<String> {
        let id = new_id(kind);
        let mut cmd = Command::new(&program);
        cmd.args(&args).current_dir(repo).stdin(Stdio::null()).stdout(Stdio::piped()).stderr(Stdio::piped()).process_group(0).kill_on_drop(false);
        let mut child = cmd.spawn().map_err(|e| anyhow!("could not start {program}: {e}"))?;
        let job = Job {
            id: id.clone(),
            repo: repo.to_string(),
            kind: kind.to_string(),
            title: title.to_string(),
            status: Status::Running,
            started: now_secs(),
            ended: None,
            lines: vec![format!("$ {} {}", program, args.iter().map(|a| if a.contains(' ') { format!("{a:?}") } else { a.clone() }).collect::<Vec<_>>().join(" "))],
            session_id: None,
            parent,
            result: None,
            cost_usd: None,
            review: None,
            prompt,
        };
        self.jobs.lock().unwrap().insert(id.clone(), job);
        if let Some(pid) = child.id() {
            self.pids.lock().unwrap().insert(id.clone(), pid);
        }
        self.persist(&id);

        let stdout = child.stdout.take().unwrap();
        let stderr = child.stderr.take().unwrap();
        let me = self.clone();
        let jid = id.clone();
        tokio::spawn(async move {
            let mut lines = BufReader::new(stderr).lines();
            while let Ok(Some(line)) = lines.next_line().await {
                me.update(&jid, |j| j.lines.push(line));
            }
        });
        let me = self.clone();
        let jid = id.clone();
        tokio::spawn(async move {
            let mut lines = BufReader::new(stdout).lines();
            while let Ok(Some(line)) = lines.next_line().await {
                if agent {
                    let parsed = parse_agent_line(&line);
                    me.update(&jid, |j| {
                        if let Some(sid) = parsed.session_id {
                            j.session_id = Some(sid);
                        }
                        if let Some(result) = parsed.result {
                            j.result = Some(result);
                        }
                        if let Some(cost) = parsed.cost {
                            j.cost_usd = Some(cost);
                        }
                        j.lines.extend(parsed.lines);
                    });
                } else {
                    me.update(&jid, |j| j.lines.push(line));
                }
            }
            let status = child.wait().await;
            me.pids.lock().unwrap().remove(&jid);
            me.update(&jid, |j| {
                j.ended = Some(now_secs());
                if j.status == Status::Running {
                    j.status = if status.map(|s| s.success()).unwrap_or(false) { Status::Ok } else { Status::Failed };
                }
                if j.lines.len() > 20_000 {
                    let cut = j.lines.len() - 20_000;
                    j.lines.drain(0..cut);
                }
            });
            me.persist(&jid);
            if agent && app_settings()["notify"] != false {
                if let Some(j) = me.jobs.lock().unwrap().get(&jid) {
                    let what = match j.status { Status::Ok => "finished: review it", Status::Cancelled => "was stopped", _ => "failed" };
                    let repo = Path::new(&j.repo).file_name().map(|n| n.to_string_lossy().into_owned()).unwrap_or_default();
                    let _ = std::process::Command::new("notify-send").args(["--app-name=Forge", &format!("Forge · {repo}"), &format!("{} {what}", j.title)]).spawn();
                }
            }
        });
        Ok(id)
    }
}

fn unsafe_kill_group(pid: u32) {
    let _ = std::process::Command::new("kill").args(["-TERM", &format!("-{pid}")]).status();
}

#[derive(Default, Debug)]
pub struct AgentLine {
    pub lines: Vec<String>,
    pub session_id: Option<String>,
    pub result: Option<String>,
    pub cost: Option<f64>,
}

fn short(value: &Value, max: usize) -> String {
    let s = match value {
        Value::String(s) => s.clone(),
        other => other.to_string(),
    };
    let one_line = s.replace('\n', " ");
    if one_line.chars().count() > max { format!("{}…", one_line.chars().take(max).collect::<String>()) } else { one_line }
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
                    Some("text") => out.lines.extend(block["text"].as_str().unwrap_or("").lines().map(String::from)),
                    Some("tool_use") => {
                        let input = &block["input"];
                        let detail = input.get("command").or_else(|| input.get("file_path")).or_else(|| input.get("pattern")).or_else(|| input.get("description")).map(|d| short(d, 160)).unwrap_or_else(|| short(input, 160));
                        out.lines.push(format!("→ {} {}", block["name"].as_str().unwrap_or("tool"), detail));
                    }
                    _ => {}
                }
            }
        }
        Some("user") => {
            for block in v["message"]["content"].as_array().into_iter().flatten() {
                if block["type"] == "tool_result" && block["is_error"] == true {
                    out.lines.push(format!("  ✗ {}", short(&block["content"], 300)));
                }
            }
        }
        Some("result") => {
            out.result = v["result"].as_str().map(String::from);
            out.cost = v["total_cost_usd"].as_f64();
            out.lines.push(format!("● done: {} · {} turns · ${:.2}", v["subtype"].as_str().unwrap_or("?"), v["num_turns"], v["total_cost_usd"].as_f64().unwrap_or(0.0)));
        }
        _ => {}
    }
    out
}

pub fn agent_args(prompt: &str, resume: Option<&str>) -> Vec<String> {
    let s = app_settings();
    let mut args = vec!["-p".to_string(), prompt.to_string(), "--output-format".into(), "stream-json".into(), "--verbose".into()];
    args.extend(["--permission-mode".into(), s["permissionMode"].as_str().unwrap_or("acceptEdits").to_string()]);
    if s["permissionMode"] != "bypassPermissions" {
        args.extend(["--allowedTools".into(), "Bash(forge:*) Bash(npm:*) Bash(npx:*) Bash(node:*) Bash(git:*) Bash(ls:*) Bash(cat:*) Bash(grep:*) Bash(rg:*) Bash(find:*) Edit Write Read Glob Grep".into()]);
    }
    if let Some(model) = s["model"].as_str().filter(|m| !m.is_empty()) {
        args.extend(["--model".into(), model.to_string()]);
    }
    if let Some(sid) = resume {
        args.extend(["--resume".into(), sid.to_string()]);
    }
    args
}

pub fn task_prompt(task: &str) -> String {
    let commit = if app_settings()["commit"] == true { "When the work is done and verified, commit it on the current branch with a clear message. Never push." } else { "Do not commit; the owner reviews the uncommitted changes." };
    format!(
        "{task}\n\n---\nWork in this repository and follow AGENTS.md and the forge skill (.claude/skills/forge/SKILL.md): run `forge check` and `forge verify --changed`, look at the screenshots, and fix what fails. {commit} End with a short summary: what you changed, the verify run id, and anything the owner must decide."
    )
}

pub fn rule_prompt(correction: &str) -> String {
    format!(
        "The owner corrected an agent's work in this repository with this note:\n\n\"{correction}\"\n\nTurn the correction into a deterministic lint rule so no agent repeats the mistake.\n\n0. Run `forge init --no-install` so the rule loader and skill are current (it keeps settings, features, local rules and debt).\n1. Read .forge/rules/index.mjs to see the rule style (oxlint JS plugins use the ESLint rule API: meta.messages + create(context)).\n2. Add the new rule to .forge/rules/local.mjs (create it if missing) as `export default {{ \"rule-name\": {{ meta, create }} }}`; never edit index.mjs, which forge owns. Its message must tell the agent how to fix the root cause, not just what is wrong.\n3. Enable it in .oxlintrc.json as \"forge/<rule-name>\": \"error\".\n4. Run `forge baseline --add-rule forge/<rule-name>` so existing violations become recorded debt and only new ones fail.\n5. Prove it works: write a throwaway file that breaks the rule, confirm `forge check --no-typecheck` reports it, then delete the file.\n6. If the existing violations are few and mechanical, fix them (forge lowers the debt by itself).\n7. Run `forge check`, then commit with a message starting \"rule: \". Never push.\n\nEnd with: the rule name, what it catches, how many existing violations it found, and how many you fixed."
    )
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_claude_stream_json() {
        let init = parse_agent_line(r#"{"type":"system","subtype":"init","session_id":"s1","model":"claude-opus-5-5"}"#);
        assert_eq!(init.session_id.as_deref(), Some("s1"));
        let tool = parse_agent_line(r#"{"type":"assistant","session_id":"s1","message":{"content":[{"type":"text","text":"Checking\nnow"},{"type":"tool_use","name":"Bash","input":{"command":"forge check"}}]}}"#);
        assert_eq!(tool.lines, vec!["Checking", "now", "→ Bash forge check"]);
        let done = parse_agent_line(r#"{"type":"result","subtype":"success","result":"All done","total_cost_usd":0.42,"num_turns":7,"session_id":"s1"}"#);
        assert_eq!(done.result.as_deref(), Some("All done"));
        assert_eq!(done.cost, Some(0.42));
        assert_eq!(parse_agent_line("plain text").lines, vec!["plain text"]);
    }
}
