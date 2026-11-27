//! The orchestrator: one chat over every repository. It answers the owner, keeps a backlog of ideas per
//! repository, starts read-only research, and hands planned work to each team's own lead.

use crate::jobs::{AgentSpec, Jobs, SharedJobs, Status};
use crate::store::{forge_home, list_repos, now_secs, read_json, write_json};
use crate::team::{self, Attachment};
use anyhow::{bail, Result};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::path::{Path, PathBuf};
use std::sync::Mutex;

// Separate locks: a chat may change backlogs while it is held (never the reverse), so one shared lock would deadlock.
static THREADS: Mutex<()> = Mutex::new(());
static BACKLOGS: Mutex<()> = Mutex::new(());
pub const RESEARCH_CAP_USD: f64 = 2.0;

#[derive(Serialize, Deserialize, Clone, Debug, Default)]
pub struct Card {
    pub kind: String,
    pub repo: String,
    #[serde(default)]
    pub idea: Option<String>,
    pub title: String,
    #[serde(default)]
    pub note: String,
}

#[derive(Serialize, Deserialize, Clone, Debug)]
pub struct Message {
    pub by: String,
    pub text: String,
    pub at: i64,
    #[serde(default)]
    pub files: Vec<Attachment>,
    #[serde(default)]
    pub cards: Vec<Card>,
}

#[derive(Serialize, Deserialize, Clone, Debug)]
pub struct Thread {
    pub id: String,
    pub title: String,
    #[serde(default)]
    pub model: String,
    pub created: i64,
    pub messages: Vec<Message>,
    #[serde(default)]
    pub job: Option<String>,
    /// How many messages the last finished turn covered; later owner messages are unanswered. None in threads written
    /// before this field existed (treated as fully answered, so an upgrade starts no turns).
    #[serde(default)]
    pub answered_upto: Option<usize>,
    /// How many messages the running turn's prompt covered.
    #[serde(default)]
    pub turn_upto: usize,
}

impl Thread {
    /// An owner message arrived after the last answered turn.
    pub fn due(&self) -> bool {
        let from = self.answered_upto.unwrap_or(self.messages.len()).min(self.messages.len());
        self.messages[from..].iter().any(|m| m.by == "owner")
    }
}

#[derive(Serialize, Deserialize, Clone, Debug)]
pub struct Idea {
    pub id: String,
    pub title: String,
    #[serde(default)]
    pub note: String,
    pub status: String,
    pub created: i64,
    #[serde(default)]
    pub research_job: Option<String>,
    #[serde(default)]
    pub report: Option<String>,
    #[serde(default)]
    pub thread: Option<String>,
}

#[derive(Serialize, Deserialize, Clone, Debug, Default)]
pub struct Backlog {
    pub repo: String,
    #[serde(default)]
    pub next: u32,
    #[serde(default)]
    pub items: Vec<Idea>,
}

fn home() -> PathBuf {
    forge_home().join("app").join("orchestrator")
}

fn safe(name: &str) -> String {
    let s: String = name.chars().map(|c| if c.is_ascii_alphanumeric() || c == '-' { c } else { '_' }).collect();
    s.trim_matches('_').to_string()
}

fn thread_file(id: &str) -> PathBuf {
    home().join("threads").join(format!("{}.json", safe(id)))
}

fn backlog_file(repo: &str) -> PathBuf {
    home().join("backlog").join(format!("{}.json", safe(repo)))
}

pub fn workdir() -> PathBuf {
    let d = home().join("work");
    let _ = std::fs::create_dir_all(&d);
    d
}

pub fn load_thread(id: &str) -> Option<Thread> {
    let mut t: Thread = read_json(&thread_file(id)).ok().and_then(|v| serde_json::from_value(v).ok())?;
    if t.answered_upto.is_none() {
        // Written before these fields existed: everything so far, including a reply still running, counts as covered.
        t.answered_upto = Some(t.messages.len());
        t.turn_upto = t.messages.len();
    }
    Some(t)
}

fn save_thread(t: &Thread) -> Result<()> {
    write_json(&thread_file(&t.id), &serde_json::to_value(t)?)
}

pub fn with_thread<T>(id: &str, f: impl FnOnce(&mut Thread) -> Result<T>) -> Result<T> {
    let _g = THREADS.lock().unwrap_or_else(|e| e.into_inner());
    let Some(mut t) = load_thread(id) else { bail!("that chat does not exist") };
    let out = f(&mut t)?;
    save_thread(&t)?;
    Ok(out)
}

pub fn load_backlog(repo: &str) -> Backlog {
    read_json(&backlog_file(repo)).ok().and_then(|v| serde_json::from_value(v).ok()).unwrap_or(Backlog { repo: repo.into(), ..Default::default() })
}

fn with_backlog<T>(repo: &str, f: impl FnOnce(&mut Backlog) -> Result<T>) -> Result<T> {
    let _g = BACKLOGS.lock().unwrap_or_else(|e| e.into_inner());
    let mut b = load_backlog(repo);
    let out = f(&mut b)?;
    write_json(&backlog_file(repo), &serde_json::to_value(&b)?)?;
    Ok(out)
}

pub fn threads() -> Vec<Thread> {
    let mut all: Vec<Thread> = std::fs::read_dir(home().join("threads")).into_iter().flatten().flatten().filter_map(|e| read_json(&e.path()).ok()).filter_map(|v| serde_json::from_value(v).ok()).collect();
    all.sort_by_key(|t: &Thread| -t.messages.last().map(|m| m.at).unwrap_or(t.created));
    all
}

fn title_from(text: &str) -> String {
    let first = text.lines().find(|l| !l.trim().is_empty()).unwrap_or("New chat").trim();
    let mut t: String = first.chars().take(48).collect();
    if first.chars().count() > 48 {
        t.push('…');
    }
    t
}

pub fn create_thread(text: &str, model: &str, files: Vec<Attachment>) -> Result<Thread> {
    if text.trim().is_empty() && files.is_empty() {
        bail!("write something first");
    }
    let id = format!("c{}{}", now_secs(), &crate::auth::random_hex(3));
    let t = Thread { id: id.clone(), title: title_from(text), model: model.into(), created: now_secs(), messages: vec![Message { by: "owner".into(), text: text.trim().into(), at: now_secs(), files, cards: vec![] }], job: None, answered_upto: Some(0), turn_upto: 0 };
    let _g = THREADS.lock().unwrap_or_else(|e| e.into_inner());
    save_thread(&t)?;
    Ok(t)
}

pub fn owner_says(id: &str, text: &str, files: Vec<Attachment>) -> Result<()> {
    if text.trim().is_empty() && files.is_empty() {
        bail!("write something first");
    }
    with_thread(id, |t| {
        t.messages.push(Message { by: "owner".into(), text: text.trim().into(), at: now_secs(), files, cards: vec![] });
        Ok(())
    })
}

/// A registered repository by name (folder name) or full path.
pub fn find_repo(name: &str) -> Option<String> {
    let name = name.trim();
    list_repos().into_iter().find(|r| r == name || Path::new(r).file_name().is_some_and(|f| f.to_string_lossy().eq_ignore_ascii_case(name)))
}

fn repo_name(repo: &str) -> String {
    Path::new(repo).file_name().map(|f| f.to_string_lossy().to_string()).unwrap_or_else(|| repo.into())
}

pub fn add_idea(repo: &str, title: &str, note: &str, thread: Option<&str>) -> Result<Idea> {
    if title.trim().is_empty() {
        bail!("an idea needs a title");
    }
    with_backlog(repo, |b| {
        b.next += 1;
        let idea = Idea { id: format!("B{}", b.next), title: title.trim().into(), note: note.trim().into(), status: "idea".into(), created: now_secs(), research_job: None, report: None, thread: thread.map(String::from) };
        b.items.push(idea.clone());
        Ok(idea)
    })
}

fn research_prompt(repo: &str, topic: &str, idea: Option<&Idea>) -> String {
    let context = idea.map(|i| format!("\n\nThe idea, from the owner's backlog ({}): {}\n{}", i.id, i.title, i.note)).unwrap_or_default();
    format!(
        "You research one question for the owner of the project in {repo}. You do not change anything: read the code, docs and git history, and use web search if you have it. Do not call paid outside services.\n\nThe question: {topic}{context}\n\nEnd with a recommendation the owner can act on, in plain words, under 400 words: what to do, the options you compared and why one wins, the rough effort in days, the risks, and what you did not check."
    )
}

pub fn start_research(jobs: &SharedJobs, repo: &str, topic: &str, idea_id: Option<&str>, thread: Option<&str>) -> Result<String> {
    let idea = idea_id.and_then(|i| load_backlog(repo).items.into_iter().find(|x| x.id == i));
    let topic = if topic.trim().is_empty() { idea.as_ref().map(|i| i.title.clone()).unwrap_or_default() } else { topic.to_string() };
    if topic.trim().is_empty() {
        bail!("research needs a question");
    }
    let prompt = research_prompt(repo, &topic, idea.as_ref());
    let spec = AgentSpec { read_only: true, full: true, in_place: true, max_usd: Some(RESEARCH_CAP_USD), ..Default::default() };
    let title = format!("Research: {}", title_from(&topic));
    let id = jobs.start_agent(repo, "research", &title, Some(topic.clone()), None, spec, move |_| prompt)?;
    let idea_id = match idea {
        Some(i) => i.id,
        None => add_idea(repo, &topic, "", thread)?.id,
    };
    with_backlog(repo, |b| {
        if let Some(i) = b.items.iter_mut().find(|x| x.id == idea_id) {
            i.status = "researching".into();
            i.research_job = Some(id.clone());
            if i.thread.is_none() {
                i.thread = thread.map(String::from);
            }
        }
        Ok(())
    })?;
    Ok(idea_id)
}

pub fn plan_idea(repo: &str, idea_id: &str) -> Result<Idea> {
    let Some(idea) = load_backlog(repo).items.into_iter().find(|x| x.id == idea_id) else { bail!("{idea_id} is not in the backlog of {}", repo_name(repo)) };
    if team::load(repo).is_none() {
        bail!("{} has no team yet: start one from its Team page first", repo_name(repo));
    }
    let report = idea.report.as_deref().map(|r| format!("\n\nResearch on it:\n{r}")).unwrap_or_default();
    let msg = format!("The owner wants this planned now (backlog {}): {}\n{}{report}", idea.id, idea.title, idea.note);
    team::with_team(repo, |t| team::owner_chat(t, &msg, vec![]))?;
    with_backlog(repo, |b| {
        if let Some(i) = b.items.iter_mut().find(|x| x.id == idea_id) {
            i.status = "planned".into();
        }
        Ok(idea.clone())
    })
}

pub fn drop_idea(repo: &str, idea_id: &str) -> Result<()> {
    with_backlog(repo, |b| {
        let Some(i) = b.items.iter_mut().find(|x| x.id == idea_id) else { bail!("{idea_id} is not in the backlog") };
        i.status = "dropped".into();
        Ok(())
    })
}

fn tell_lead(repo: &str, text: &str) -> Result<()> {
    if team::load(repo).is_none() {
        bail!("{} has no team yet", repo_name(repo));
    }
    team::with_team(repo, |t| team::owner_chat(t, &format!("From the owner, through the orchestrator: {text}"), vec![]))
}

fn set_team_running(repo: &str, running: bool) -> Result<()> {
    team::with_team(repo, |t| {
        team::set_running(t, running, "the orchestrator");
        Ok(())
    })
}

/// Carries out the actions in an orchestrator reply. Each one becomes a card, or a line saying why it failed.
pub fn apply_actions(jobs: &SharedJobs, thread: &str, actions: &Value) -> (Vec<Card>, Vec<String>) {
    let (mut cards, mut failed) = (vec![], vec![]);
    let list = |k: &str| actions[k].as_array().cloned().unwrap_or_default();
    let repo_of = |a: &Value| a["repo"].as_str().and_then(find_repo).ok_or_else(|| format!("no registered repository called {}", a["repo"].as_str().unwrap_or("?")));
    for a in list("ideas") {
        match repo_of(&a).and_then(|r| add_idea(&r, a["title"].as_str().unwrap_or(""), a["note"].as_str().unwrap_or(""), Some(thread)).map(|i| (r, i)).map_err(|e| e.to_string())) {
            Ok((r, i)) => cards.push(Card { kind: "idea".into(), repo: r, idea: Some(i.id), title: i.title, note: i.note }),
            Err(e) => failed.push(format!("could not add the idea: {e}")),
        }
    }
    for a in list("research") {
        let res = repo_of(&a).and_then(|r| start_research(jobs, &r, a["topic"].as_str().unwrap_or(""), a["idea"].as_str(), Some(thread)).map(|i| (r, i)).map_err(|e| e.to_string()));
        match res {
            Ok((r, i)) => {
                let title = load_backlog(&r).items.into_iter().find(|x| x.id == i).map(|x| x.title).unwrap_or_default();
                cards.push(Card { kind: "research".into(), repo: r, idea: Some(i), title, note: String::new() })
            }
            Err(e) => failed.push(format!("could not start the research: {e}")),
        }
    }
    for a in list("plan") {
        match repo_of(&a).and_then(|r| plan_idea(&r, a["idea"].as_str().unwrap_or("")).map(|i| (r, i)).map_err(|e| e.to_string())) {
            Ok((r, i)) => cards.push(Card { kind: "plan".into(), repo: r, idea: Some(i.id), title: i.title, note: String::new() }),
            Err(e) => failed.push(format!("could not hand it to the team: {e}")),
        }
    }
    for a in list("tell_lead") {
        let text = a["text"].as_str().unwrap_or("").to_string();
        match repo_of(&a).and_then(|r| tell_lead(&r, &text).map(|_| r).map_err(|e| e.to_string())) {
            Ok(r) => cards.push(Card { kind: "lead".into(), repo: r, idea: None, title: title_from(&text), note: text }),
            Err(e) => failed.push(format!("could not message the team lead: {e}")),
        }
    }
    for a in list("team") {
        let running = a["running"].as_bool().unwrap_or(true);
        match repo_of(&a).and_then(|r| set_team_running(&r, running).map(|_| r).map_err(|e| e.to_string())) {
            Ok(r) => cards.push(Card { kind: "team".into(), repo: r, idea: None, title: if running { "Team started".into() } else { "Team paused".into() }, note: String::new() }),
            Err(e) => failed.push(format!("could not change the team: {e}")),
        }
    }
    (cards, failed)
}

fn projects_summary() -> String {
    let mut out = vec![];
    for repo in list_repos() {
        let mut lines = vec![format!("## {} ({repo})", repo_name(&repo))];
        match team::load(&repo) {
            Some(t) => {
                let done = t.tasks.iter().filter(|x| x.status == team::TaskStatus::Done).count();
                let open = t.tasks.iter().filter(|x| !matches!(x.status, team::TaskStatus::Done | team::TaskStatus::Cancelled)).count();
                let stuck = t.tasks.iter().filter(|x| x.status == team::TaskStatus::Blocked).count();
                let asks = t.decisions.iter().filter(|d| d.answer.is_none()).count();
                lines.push(format!("Team: {}, {done} tasks done, {open} open, {stuck} stuck, {asks} decision(s) waiting for the owner.{}", if t.running { "working" } else { "paused" }, t.paused_reason.as_deref().map(|r| format!(" Paused because: {r}")).unwrap_or_default()));
                if let Some(r) = t.reports.last() {
                    lines.push(format!("The team lead's last report: {}", r.text.chars().take(700).collect::<String>()));
                }
            }
            None => lines.push("No team yet.".into()),
        }
        let ideas: Vec<String> = load_backlog(&repo).items.iter().filter(|i| i.status != "dropped").map(|i| format!("- {} [{}] {}", i.id, i.status, i.title)).collect();
        lines.push(if ideas.is_empty() { "Backlog: empty.".into() } else { format!("Backlog:\n{}", ideas.join("\n")) });
        out.push(lines.join("\n"));
    }
    if out.is_empty() { "No repositories registered yet.".into() } else { out.join("\n\n") }
}

pub fn prompt(t: &Thread) -> String {
    let history = t.messages.iter().rev().take(30).rev().map(|m| {
        let who = match m.by.as_str() { "owner" => "Owner", "forge" => "Forge", _ => "You" };
        let files = m.files.iter().map(|f| format!(" [attached: {}]", team::uploads_dir().join(&f.id).display())).collect::<String>();
        format!("{who}: {}{files}", m.text)
    }).collect::<Vec<_>>().join("\n\n");
    format!(
        r#"You are the orchestrator of Forge, the owner's software company. The owner is the CEO and talks only to you. Every project has its own team with its own lead who plans and runs the work; you do not do their work. You keep the big picture, answer the owner, capture ideas, start research, and hand work to the right team.

# The projects
{projects}

# The conversation
{history}

# How to reply
- Reply to the owner's latest message in plain words for a busy CEO: short and concrete. You may read any project folder above to answer; never edit files.
- A new idea goes to that project's backlog unless the owner says to build or plan it now.
- Act by ending your reply with one fenced block that holds only the actions to take:

```forge-actions
{{"ideas": [{{"repo": "project name", "title": "short title", "note": "what and why, in the owner's words"}}],
 "research": [{{"repo": "project name", "idea": "B3", "topic": "the question, if it is not about a backlog idea"}}],
 "plan": [{{"repo": "project name", "idea": "B3"}}],
 "tell_lead": [{{"repo": "project name", "text": "what the team lead should know or change"}}],
 "team": [{{"repo": "project name", "running": true}}]}}
```
- Research is read-only, capped at ${cap} each, and reports back here. Plan hands a backlog idea to that team's lead, who adds the tasks.
- Only include the actions you take. Without the block nothing happens, so never claim you did something without it. Leave the block out when you only answer."#,
        projects = projects_summary(),
        cap = RESEARCH_CAP_USD,
    )
}

fn start_reply(jobs: &SharedJobs, t: &mut Thread) {
    t.turn_upto = t.messages.len();
    let p = prompt(t);
    let spec = AgentSpec { model: t.model.clone(), read_only: true, full: true, in_place: true, ..Default::default() };
    let work = workdir().to_string_lossy().to_string();
    match jobs.start_agent(&work, "orchestrator", "Orchestrator replies", None, None, spec, move |_| p) {
        Ok(id) => t.job = Some(id),
        Err(e) => {
            // Mark it answered first, so a start failure does not retry every pass.
            t.answered_upto = Some(t.messages.len());
            t.messages.push(Message { by: "forge".into(), text: format!("The orchestrator could not start: {e:#}"), at: now_secs(), files: vec![], cards: vec![] });
        }
    }
}

fn collect_reply(jobs: &SharedJobs, t: &mut Thread) {
    let Some(job) = t.job.as_deref().and_then(|j| jobs.job(j)) else {
        t.job = None;
        return;
    };
    if job.status == Status::Running {
        return;
    }
    t.job = None;
    t.answered_upto = Some(t.turn_upto.min(t.messages.len()));
    if job.status != Status::Ok {
        let why = job.lines.iter().rev().find(|l| !l.trim().is_empty()).cloned().unwrap_or_else(|| "the run failed".into());
        t.messages.push(Message { by: "forge".into(), text: format!("The orchestrator could not answer: {why}. Write again, or pick another model."), at: now_secs(), files: vec![], cards: vec![] });
        return;
    }
    let full = Jobs::summary_of(&job).unwrap_or_default();
    let mut text = team::without_block(&full, "forge-actions");
    let mut cards = vec![];
    match team::read_block(&full, "forge-actions") {
        Ok(actions) => {
            let (c, failed) = apply_actions(jobs, &t.id, &actions);
            cards = c;
            if !failed.is_empty() {
                text.push_str(&format!("\n\n**Not done:** {}.", failed.join("; ")));
            }
        }
        Err(e) if full.contains("forge-actions") => text.push_str(&format!("\n\n**Not done:** the actions could not be read ({e}).")),
        Err(_) => {}
    }
    if text.is_empty() {
        text = "Done.".into();
    }
    t.messages.push(Message { by: "orchestrator".into(), text, at: now_secs(), files: vec![], cards });
}

fn collect_research(jobs: &SharedJobs) {
    for e in std::fs::read_dir(home().join("backlog")).into_iter().flatten().flatten() {
        let Some(repo) = read_json(&e.path()).ok().and_then(|v| v["repo"].as_str().map(String::from)) else { continue };
        let finished: Vec<(String, crate::jobs::Job, Option<String>)> = load_backlog(&repo).items.into_iter().filter(|i| i.status == "researching").filter_map(|i| {
            let j = jobs.job(i.research_job.as_deref()?)?;
            (j.status != Status::Running).then_some((i.id, j, i.thread))
        }).collect();
        for (idea, job, thread) in finished {
            let ok = job.status == Status::Ok;
            let report = if ok { Jobs::summary_of(&job).unwrap_or_default() } else { format!("The research stopped before it finished: {}", job.lines.last().cloned().unwrap_or_default()) };
            let title = with_backlog(&repo, |b| {
                let i = b.items.iter_mut().find(|x| x.id == idea);
                Ok(i.map(|i| {
                    i.status = if ok { "researched".into() } else { "idea".into() };
                    i.report = Some(report.clone());
                    i.title.clone()
                }))
            }).ok().flatten().unwrap_or_default();
            if let Some(tid) = thread {
                let _ = with_thread(&tid, |t| {
                    t.messages.push(Message { by: "orchestrator".into(), text: format!("Research on {idea} for {} is {}.\n\n{report}", repo_name(&repo), if ok { "done" } else { "stopped" }), at: now_secs(), files: vec![], cards: vec![Card { kind: "researched".into(), repo: repo.clone(), idea: Some(idea.clone()), title, note: String::new() }] });
                    Ok(())
                });
            }
        }
    }
}

pub fn spawn_loop(jobs: SharedJobs) {
    tokio::spawn(async move {
        loop {
            for t in threads() {
                if t.job.is_some() || t.due() {
                    let j = jobs.clone();
                    let _ = with_thread(&t.id, |t| {
                        if t.job.is_some() {
                            collect_reply(&j, t);
                        }
                        // Messages written while a reply ran are answered by the next turn.
                        if t.job.is_none() && t.due() {
                            start_reply(&j, t);
                        }
                        Ok(())
                    });
                }
            }
            collect_research(&jobs);
            tokio::time::sleep(std::time::Duration::from_secs(3)).await;
        }
    });
}

/// A chat as the app shows it: cards carry the idea's current status, and a running reply shows its last step.
pub fn view(jobs: &SharedJobs, t: &Thread) -> Value {
    let mut v = serde_json::to_value(t).unwrap();
    for (mi, m) in t.messages.iter().enumerate() {
        for (ci, c) in m.cards.iter().enumerate() {
            let idea = c.idea.as_deref().and_then(|i| load_backlog(&c.repo).items.into_iter().find(|x| x.id == i));
            v["messages"][mi]["cards"][ci]["status"] = json!(idea.as_ref().map(|i| i.status.clone()));
            v["messages"][mi]["cards"][ci]["repoName"] = json!(repo_name(&c.repo));
            v["messages"][mi]["cards"][ci]["repoId"] = json!(list_repos().iter().position(|r| r == &c.repo));
        }
    }
    let live = t.job.as_deref().and_then(|j| jobs.job(j));
    v["busy"] = json!(live.as_ref().is_some_and(|j| j.status == Status::Running) || t.due());
    v["last"] = json!(live.and_then(|j| j.lines.last().cloned()));
    v
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn titles_are_short_first_lines() {
        assert_eq!(title_from("\n  Offline capture for Systms\nmore"), "Offline capture for Systms");
        assert!(title_from(&"x".repeat(80)).ends_with('…'));
    }

    #[test]
    fn owner_messages_after_the_last_turn_are_due() {
        let msg = |by: &str| Message { by: by.into(), text: "x".into(), at: 0, files: vec![], cards: vec![] };
        let mut t = Thread { id: "c1".into(), title: "t".into(), model: String::new(), created: 0, messages: vec![msg("owner")], job: None, answered_upto: Some(0), turn_upto: 0 };
        assert!(t.due());
        // A turn covered message 1; the owner wrote message 2 while it ran; the reply is appended after it.
        t.turn_upto = 1;
        t.messages.push(msg("owner"));
        t.answered_upto = Some(t.turn_upto);
        t.messages.push(msg("orchestrator"));
        assert!(t.due(), "the second message still needs an answer");
        t.answered_upto = Some(t.messages.len());
        assert!(!t.due());
        // Threads from before the field existed count as answered.
        t.answered_upto = None;
        assert!(!t.due());
    }

    #[test]
    fn a_reply_running_during_the_upgrade_is_not_answered_twice() {
        let _env = crate::store::ENV_LOCK.lock().unwrap_or_else(|e| e.into_inner());
        let home = tempfile::tempdir().unwrap();
        unsafe { std::env::set_var("FORGE_HOME", home.path()) };
        let old = json!({ "id": "c1", "title": "t", "created": 0, "job": "1-orchestrator", "messages": [{ "by": "owner", "text": "hi", "at": 0 }] });
        write_json(&thread_file("c1"), &old).unwrap();
        let mut t = load_thread("c1").unwrap();
        // The running reply ends the way collect_reply ends it.
        t.answered_upto = Some(t.turn_upto.min(t.messages.len()));
        t.messages.push(Message { by: "orchestrator".into(), text: "hello".into(), at: 1, files: vec![], cards: vec![] });
        assert!(!t.due(), "the owner's message was answered by the reply that was running");
    }

    #[test]
    fn reads_the_actions_block() {
        let reply = "Added it.\n\n```forge-actions\n{\"ideas\": [{\"repo\": \"Systms\", \"title\": \"Offline capture\"}]}\n```";
        let a = team::read_block(reply, "forge-actions").unwrap();
        assert_eq!(a["ideas"][0]["title"], "Offline capture");
        assert_eq!(team::without_block(reply, "forge-actions"), "Added it.");
    }
}
