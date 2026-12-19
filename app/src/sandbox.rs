//! Native agents and repository commands use Seatbelt on macOS and ProcessContainer on Windows.
//! On Linux, every agent and repository command runs inside bubblewrap
//! (files, processes) inside a pasta network namespace (internet yes, the host's loopback no). An agent cannot reach
//! forge's API, `~/.forge`, the owner's credentials, other processes or the user bus, and a "read-only" agent's writes
//! vanish when it exits.
use crate::store::forge_home;
use std::path::{Path, PathBuf};

/// The address pasta answers DNS on inside the namespace (the host's resolver may be a loopback stub).
const DNS: &str = "169.254.1.1";
/// The owner's app (local and remote listeners) is never reachable from a fence, whatever a setting says. The port the
/// running app actually listens on is added from FORGE_APP_PORT (set at start).
pub const FORGE_PORTS: [u16; 2] = [4545, 4547];

fn forge_ports() -> Vec<u16> {
    let mut ports = FORGE_PORTS.to_vec();
    ports.extend(std::env::var("FORGE_APP_PORT").ok().and_then(|p| p.parse::<u16>().ok()));
    ports
}

/// Addresses inside the namespace that must lead nowhere: the private ranges, and every address of this machine
/// (Docker bridges, Tailscale, VPNs, link-local), which would be reached through pasta from the host itself. The ones
/// the namespace holds itself (pasta copies the default interface's addresses; older versions only one per family) are
/// skipped inside the namespace, where it can be seen (LAN_BLOCK then takes the host's own LAN subnet out too). None
/// when `ip` fails: the launch then stops.
pub fn blocked_routes() -> Option<Vec<String>> {
    let run = |args: &[&str]| std::process::Command::new("ip").args(args).output().ok().filter(|o| o.status.success()).map(|o| String::from_utf8_lossy(&o.stdout).into_owned());
    let mut out: Vec<String> = ["10.0.0.0/8", "172.16.0.0/12", "192.168.0.0/16", "100.64.0.0/10", "fc00::/7"].iter().map(|r| r.to_string()).collect();
    for line in run(&["-o", "addr", "show"])?.lines() {
        let words: Vec<&str> = line.split_whitespace().collect();
        let (Some(dev), Some(addr)) = (words.get(1), words.iter().position(|w| *w == "inet" || *w == "inet6").and_then(|i| words.get(i + 1))) else { continue };
        let ip = addr.split('/').next().unwrap_or("");
        if *dev == "lo" {
            continue;
        }
        out.push(if ip.contains(':') { format!("{ip}/128") } else { format!("{ip}/32") });
    }
    out.sort();
    out.dedup();
    Some(out)
}

/// Run inside the namespace after the blocked routes: every route pasta copied in (the host's LAN subnet with the
/// router itself, ULA prefixes) but the default one is refused by a rule, and so is all of link-local (IPv6, and IPv4
/// with cloud metadata at 169.254.169.254) but pasta's DNS forwarder (DNS, 169.254.1.1) on port 53. Rules match
/// a packet's destination, not its next hop, so the internet still goes out through the gateway; and they come after
/// the local table, so the namespace's own addresses keep working. When `ip` cannot list the routes the launch stops.
/// No `set --`: "$@" is the command to run.
const LAN_BLOCK: &str = r#"ip -4 rule add to 169.254.1.1 ipproto udp dport 53 lookup main pref 40 || exit 97; ip -4 rule add to 169.254.1.1 ipproto tcp dport 53 lookup main pref 40 || exit 97; ip -4 rule add to 169.254.0.0/16 prohibit pref 100 || exit 97; ip -6 rule add to fe80::/10 prohibit pref 100 || exit 97; for f in -4 -6; do routes=$(ip $f route show) || exit 97; for r in $(printf '%s\n' "$routes" | awk '$1 != "default" && $1 !~ /^fe80/ {print $1}'); do ip $f rule add to $r prohibit pref 100 || exit 97; done; done"#;

/// Ports the owner allowed agents to reach on this machine (App settings → sandboxPorts), without forge's own.
pub fn allowed_ports(settings: &serde_json::Value) -> Vec<u16> {
    let forge = forge_ports();
    settings["sandboxPorts"].as_array().map(|a| a.iter().filter_map(|v| v.as_u64()).filter_map(|p| u16::try_from(p).ok()).filter(|p| *p > 0 && !forge.contains(p)).collect()).unwrap_or_default()
}

#[derive(Clone, Debug, Default, serde::Serialize)]
pub struct Fence {
    /// Mounted with a throwaway overlay: the process may write, nothing it writes survives.
    pub overlay: Vec<PathBuf>,
    /// Plain read-only.
    pub read: Vec<PathBuf>,
    /// Read-write and kept.
    pub write: Vec<PathBuf>,
    /// Files covered with an empty file (secrets a profile must not see).
    pub mask: Vec<PathBuf>,
    /// Read-only paths inside a writable folder (a worker's shared .git: its config, hooks and the main branch refs).
    pub lock: Vec<PathBuf>,
    /// Writable again inside a locked folder (the worker's own branch refs).
    pub unlock: Vec<PathBuf>,
    /// An agent runtime runs inside (it gets its login files and auth variables); repository commands do not.
    pub agent: bool,
    /// OpenCode uses a throwaway home and receives no Claude files or auth variables.
    pub opencode: Option<PathBuf>,
    /// Ports on this machine the process may connect to: forge's tool server, and services the owner allowed in App
    /// settings (a local database). Forge's own app ports are never forwarded.
    pub host_ports: Vec<u16>,
    /// A port inside the fence the host may connect to (a dev server the verifier's browser opens).
    pub inbound_port: Option<u16>,
    /// Whose Claude Code sessions a read-only agent keeps (its job kind): never the folder a worker resumes.
    pub role: String,
    /// The agent job's id: its own Claude Code login folder.
    pub job: String,
}

fn home() -> PathBuf {
    PathBuf::from(std::env::var_os("HOME").unwrap_or_default())
}

/// Never bound into any fence, whatever else asks for it.
fn hidden(path: &Path) -> bool {
    let h = home();
    let path = &std::fs::canonicalize(path).unwrap_or_else(|_| path.to_path_buf());
    let secret = [".forge", ".ssh", ".config/gh", ".git-credentials", ".t3", ".config/t3code-v2", ".gnupg", ".local/share/keyrings", ".local/share/t3code", ".config/google-chrome", ".config/chromium", ".mozilla"];
    secret.iter().any(|s| path.starts_with(h.join(s))) || path.starts_with("/run")
}

/// Toolchains and the agent runtime's own files under $HOME. The spike on 2026-11-27 found these enough for Claude Code,
/// node, npm and git on this machine; the owner adds more in App settings (sandboxHome).
fn home_read(agent: bool) -> Vec<PathBuf> {
    let h = home();
    let mut list: Vec<PathBuf> = [".local/bin", ".local/lib", ".nvm", ".cargo", ".rustup", ".bun", ".deno", ".gitconfig", ".config/git", ".cache/ms-playwright", ".pyenv", ".local/share/uv"].iter().map(|p| h.join(p)).collect();
    if agent {
        list.push(h.join(".local/share/claude"));
    }
    // Directories on the app's PATH that live in $HOME (a toolchain the list above does not know). Only the
    // directory itself: its parent can be a shared folder such as ~/.local.
    for dir in std::env::var("PATH").unwrap_or_default().split(':').map(PathBuf::from) {
        if dir.starts_with(&h) && dir != h {
            list.push(dir);
        }
    }
    list.extend(crate::jobs::app_settings()["sandboxHome"].as_array().into_iter().flatten().filter_map(|v| v.as_str().map(PathBuf::from)));
    // The forge CLI itself (the stop hook runs `forge gate`), not the rest of its repository; the e2e fake agent only
    // in the throwaway forge the tests start.
    let forge = Path::new(env!("CARGO_MANIFEST_DIR")).join("..");
    list.extend(["bin", "src", "node_modules", "package.json"].iter().map(|p| forge.join(p)));
    if crate::runtime::test_runtime() {
        list.push(forge.join("test/e2e"));
    }
    list.retain(|p| p.exists() && !hidden(p));
    list.sort();
    list.dedup();
    list
}

/// Where Claude Code keeps the sessions of one working directory: the only part of an agent's ~/.claude that is kept.
pub fn claude_session_dir(cwd: &Path) -> PathBuf {
    let slug: String = cwd.to_string_lossy().chars().map(|c| if c.is_ascii_alphanumeric() { c } else { '-' }).collect();
    home().join(".claude/projects").join(slug)
}

/// Agents keep their own Claude Code sessions, apart from the owner's (`~/.claude/projects` holds the owner's
/// transcripts and memory): one folder per working directory under ~/.forge, so a worker can resume its session.
/// A read-only agent (an overlay fence) gets a folder of its role instead (a verifier resumes its own unfinished
/// verdict there), so it never writes a session a worker resumes with write access.
fn agent_sessions(cwd: &Path, fence: &Fence) -> PathBuf {
    let slug = claude_session_dir(cwd).file_name().map(|n| n.to_string_lossy().into_owned()).unwrap_or_default();
    let bucket = if fence.overlay.is_empty() { "projects".to_string() } else { format!("projects-ro-{}", fence.role.chars().filter(|c| c.is_ascii_alphanumeric() || *c == '-').collect::<String>()) };
    let dir = forge_home().join("app/agent-claude").join(bucket).join(slug);
    let _ = std::fs::create_dir_all(&dir);
    dir
}

/// The keys of the owner's ~/.claude.json an agent's Claude Code gets: who is signed in and that onboarding is done.
/// Everything else (MCP servers with their keys, per-project history, API key approvals) stays out.
const CLAUDE_JSON_KEYS: [&str; 4] = ["hasCompletedOnboarding", "lastOnboardingVersion", "oauthAccount", "userID"];

/// An agent's ~/.claude.json: the allowed keys of the owner's, or `{}` when the owner's cannot be read (mid-write,
/// broken). None only when forge cannot write its copy; the fence then binds nothing there (never the owner's file).
fn agent_claude_json() -> Option<PathBuf> {
    let owner = crate::store::read_json(&home().join(".claude.json")).unwrap_or_default();
    let kept: serde_json::Map<String, serde_json::Value> = CLAUDE_JSON_KEYS.iter().filter_map(|k| owner.get(*k).map(|v| (k.to_string(), v.clone()))).collect();
    let file = forge_home().join("app/agent-claude/claude.json");
    std::fs::create_dir_all(file.parent()?).ok()?;
    crate::store::write_json(&file, &serde_json::Value::Object(kept)).ok()?;
    Some(file)
}

/// Each agent job's copy of the owner's Claude Code login (Claude Code's CLAUDE_SECURESTORAGE_CONFIG_DIR inside its
/// fence): only the owner's access token, written by forge. One folder per job, so what one agent writes there (Claude
/// Code puts its lock and staging files here) never reaches another; forge never reads it.
pub fn agent_login_dir(job: &str) -> PathBuf {
    let dir = login_path(job);
    let _ = std::fs::create_dir_all(&dir);
    dir
}

fn login_path(job: &str) -> PathBuf {
    let name: String = job.chars().filter(|c| c.is_ascii_alphanumeric() || *c == '-').collect();
    forge_home().join("app/agent-claude/login").join(if name.is_empty() { "default".into() } else { name })
}

/// A finished job's login folder goes away.
pub fn drop_agent_login(job: &str) {
    let _ = std::fs::remove_dir_all(login_path(job));
}

/// At startup: every login folder but the running jobs' goes away.
pub fn drop_agent_logins_except(running: &[String]) {
    let keep: Vec<PathBuf> = running.iter().map(|j| login_path(j)).collect();
    for dir in std::fs::read_dir(forge_home().join("app/agent-claude/login")).into_iter().flatten().flatten().map(|e| e.path()) {
        if !keep.contains(&dir) {
            let _ = std::fs::remove_dir_all(dir);
        }
    }
}

/// Where agent_login_dir appears inside the fence (~/.forge itself stays out of sight).
const LOGIN_IN_FENCE: &str = ".claude-agent-login";

/// The owner's Claude Code login file.
fn owner_login() -> PathBuf {
    home().join(".claude/.credentials.json")
}

/// Copies the owner's Claude Code access token (its `claudeAiOauth` without the refresh token: no MCP OAuth tokens, and
/// no agent can rotate or keep the owner's refresh token) into every agent job's login folder. One way only: nothing
/// an agent writes there ever reaches the owner's file. Forge never opens an agent's copy: it compares its metadata
/// (with the change time, which an agent cannot set back) to what it wrote, and replaces it when it differs. The file
/// is staged in a folder of forge's own and renamed in. The owner's own Claude Code renews the token; agents cannot
/// (no refresh token), so they stop when it expires unless the owner's Claude Code ran meanwhile. Called before each
/// agent starts and from every agent's follow loop.
#[cfg(windows)]
pub fn sync_claude_login() {
    let Some(mut login) = crate::store::read_json(&owner_login()).ok().and_then(|mut x| x.get_mut("claudeAiOauth").map(serde_json::Value::take)) else { return };
    if let Some(obj) = login.as_object_mut() { obj.remove("refreshToken"); }
    if !login["accessToken"].is_string() { return; }
    for dir in std::fs::read_dir(forge_home().join("app/agent-claude/login")).into_iter().flatten().flatten() {
        if dir.file_type().is_ok_and(|t| t.is_dir()) {
            let _ = crate::store::write_private(&dir.path().join(".credentials.json"), &serde_json::json!({"claudeAiOauth":login}));
        }
    }
}

#[cfg(unix)]
pub fn sync_claude_login() {
    use std::os::unix::fs::{MetadataExt, OpenOptionsExt};
    type Stamp = (u64, u64, i64, i64, i64, i64);
    static LAST: std::sync::Mutex<Option<std::collections::HashMap<PathBuf, (Vec<u8>, Stamp)>>> = std::sync::Mutex::new(None);
    let Ok(bytes) = std::fs::read(owner_login()) else { return };
    let Ok(mut v) = serde_json::from_slice::<serde_json::Value>(&bytes) else { return };
    let Some(oauth) = v.get_mut("claudeAiOauth").and_then(|o| o.as_object_mut()) else { return };
    oauth.remove("refreshToken");
    if !oauth.get("accessToken").is_some_and(|t| t.is_string()) {
        return;
    }
    let out = serde_json::json!({ "claudeAiOauth": oauth }).to_string().into_bytes();
    let stamp = |m: &std::fs::Metadata| -> Stamp { (m.dev(), m.ino(), m.mtime(), m.mtime_nsec(), m.ctime(), m.ctime_nsec()) };
    let root = forge_home().join("app/agent-claude/login");
    let staging_dir = forge_home().join("app/agent-claude/staging");
    let Ok(entries) = std::fs::read_dir(&root) else { return };
    let mut last = LAST.lock().unwrap_or_else(|e| e.into_inner());
    let last = last.get_or_insert_with(Default::default);
    for dir in entries.flatten().filter(|e| e.file_type().is_ok_and(|t| t.is_dir())).map(|e| e.path()) {
        let file = dir.join(".credentials.json");
        if let (Some((written, st)), Ok(m)) = (last.get(&file), std::fs::symlink_metadata(&file)) {
            if *written == out && *st == stamp(&m) {
                continue;
            }
        }
        if std::fs::create_dir_all(&staging_dir).is_err() {
            return;
        }
        let staging = staging_dir.join(format!("{}-{}", std::process::id(), dir.file_name().map(|n| n.to_string_lossy().into_owned()).unwrap_or_default()));
        let _ = std::fs::remove_file(&staging);
        let written = std::fs::OpenOptions::new().write(true).create_new(true).mode(0o600).open(&staging).and_then(|mut f| std::io::Write::write_all(&mut f, &out).and_then(|_| f.sync_all()));
        // rename replaces whatever an agent left at the login's name (a FIFO, a link, a folder fails) without opening it.
        if written.and_then(|_| std::fs::rename(&staging, &file)).is_err() {
            let _ = std::fs::remove_file(&staging);
            continue;
        }
        if let Ok(m) = std::fs::symlink_metadata(&file) {
            last.insert(file, (out.clone(), stamp(&m)));
        }
    }
}

/// Why a Claude Code agent could not sign in, when the owner's access token has expired (agents cannot renew it).
pub fn claude_login_expired() -> Option<String> {
    let v: serde_json::Value = serde_json::from_slice(&std::fs::read(owner_login()).ok()?).ok()?;
    let at = v["claudeAiOauth"]["expiresAt"].as_i64()?;
    let now = std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).ok()?.as_millis() as i64;
    (at <= now).then(|| "the owner's Claude Code login expired and agents cannot renew it (they get no refresh token): run the owner's own Claude Code once (any prompt), then start this again".to_string())
}

fn resolv_conf() -> PathBuf {
    let file = forge_home().join("app/sandbox/resolv.conf");
    if !file.exists() {
        let _ = std::fs::create_dir_all(file.parent().unwrap());
        let _ = std::fs::write(&file, format!("nameserver {DNS}\n"));
    }
    file
}

/// The variables an agent runtime needs to log in, copied from the app's own environment: only these, never every
/// CLAUDE_CODE_* (a parent session's own tokens live there).
const AUTH_VARS: [&str; 6] = ["ANTHROPIC_API_KEY", "ANTHROPIC_AUTH_TOKEN", "ANTHROPIC_BASE_URL", "CLAUDE_CODE_OAUTH_TOKEN", "OPENAI_API_KEY", "OPENAI_BASE_URL"];

fn auth_env() -> Vec<(String, String)> {
    AUTH_VARS.iter().filter_map(|k| std::env::var(k).ok().map(|v| (k.to_string(), v))).collect()
}

// Include aliases of the private directories when checking optional home mounts.
fn oc_private() -> Vec<PathBuf> {
    let h = home();
    let mut paths: Vec<_> = [".opencode", ".local/share/opencode", ".config/opencode", ".local/state/opencode", ".cache/opencode", ".claude", ".config/gh", ".forge"].iter()
        .map(|p| h.join(p)).chain([forge_home()]).collect();
    for var in ["XDG_DATA_HOME", "XDG_CONFIG_HOME", "XDG_STATE_HOME", "XDG_CACHE_HOME"] {
        if let Some(root) = std::env::var_os(var).map(PathBuf::from).filter(|p| p.is_absolute()) {
            paths.push(root.join("opencode"));
        }
    }
    paths.extend(paths.iter().filter_map(|p|p.canonicalize().ok()).collect::<Vec<_>>());
    paths
}

fn overlaps(path: &Path, private: &[PathBuf]) -> bool {
    let src = path.canonicalize().unwrap_or_else(|_| path.to_path_buf());
    private.iter().any(|p| src.starts_with(p) || p.starts_with(&src))
}

pub fn oc_isolated(f: &Fence) -> Result<(), String> {
    let private = oc_private();
    let hidden = [home(), PathBuf::from("/tmp"), PathBuf::from("/run")];
    if cfg!(target_os = "linux") && private.iter().any(|p| !hidden.iter().any(|root| p.starts_with(root))) {
        return Err("OpenCode requires its private files and Forge data under the isolated home, /tmp or /run".into());
    }
    let forge = forge_home().canonicalize().map_err(|_| "Cannot find the Forge home")?;
    let reserved = [PathBuf::from("/tmp/oc-home"),PathBuf::from(crate::opencode::BIN),PathBuf::from("/tmp/forge-bin")];
    for path in f.read.iter().chain(&f.overlay).chain(&f.write).chain(&f.lock).chain(&f.unlock) {
        if overlaps(path, &reserved) || reserved.iter().any(|dir| path.starts_with(dir) || dir.starts_with(path)) {
            return Err("OpenCode requires an empty temporary home outside the project".into());
        }
        if !path.exists() { continue; }
        let src = path.canonicalize().map_err(|_| "Cannot check a project mount")?;
        if f.read.contains(path) && src.is_file() && src.parent().and_then(Path::parent).is_some_and(|p| p == forge.join("app/uploads"))
            && src.parent().and_then(Path::file_name).and_then(|id| id.to_str()).is_some_and(|id| id.chars().all(|c| c.is_ascii_hexdigit())) {
            continue;
        }
        if src.starts_with(forge.join("worktrees")) || src.starts_with(forge.join("app/orchestrator/work"))
            || src.starts_with(forge.join("app/agent-mcp")) && src.file_stem() == Some(std::ffi::OsStr::new(&f.job)) {
            continue;
        }
        if overlaps(&src, &private) { return Err("OpenCode cannot mount a project that overlaps private data".into()); }
    }
    Ok(())
}

#[cfg(not(target_os = "linux"))]
fn native_launcher() -> Result<(String, Vec<String>), String> {
    let node = std::env::split_paths(&std::env::var_os("PATH").ok_or("missing PATH")?)
        .filter(|p| p.is_absolute()).map(|p| p.join(if cfg!(windows) { "node.exe" } else { "node" }))
        .find(|p| p.is_file()).ok_or("install Node.js 24 or newer")?;
    let helper = Path::new(env!("CARGO_MANIFEST_DIR")).parent().unwrap().join("src/native-fence.ts");
    Ok((node.to_string_lossy().into_owned(), vec![helper.to_string_lossy().into_owned()]))
}

#[cfg(not(target_os = "linux"))]
pub fn available() -> Result<(), String> {
    let (node, args) = native_launcher()?;
    let probe = std::process::Command::new(node).args(args).arg("--probe").current_dir(env!("CARGO_MANIFEST_DIR"))
        .output().map_err(|e| e.to_string())?;
    if probe.status.success() { Ok(()) } else { Err(String::from_utf8_lossy(&probe.stderr).chars().take(450).collect()) }
}

#[cfg(not(target_os = "linux"))]
pub fn wrap(program: &str, args: &[String], env: &[(String, String)], cwd: &Path, fence: &Fence) -> (String, Vec<String>) {
    let prepare = || -> Result<_, String> {
        let (node, mut launch) = native_launcher()?;
        let mut policy = fence.clone();
        policy.host_ports.retain(|p| !forge_ports().contains(p));
        let mut vars = env.to_vec();
        if fence.agent && fence.opencode.is_none() && !crate::runtime::test_runtime() {
            vars.extend(auth_env());
            let login = agent_login_dir(&fence.job);
            vars.push(("CLAUDE_SECURESTORAGE_CONFIG_DIR".into(), login.to_string_lossy().into_owned()));
            policy.read.push(login);
            let sessions = agent_sessions(cwd, fence);
            vars.push(("CLAUDE_CONFIG_DIR".into(), sessions.to_string_lossy().into_owned()));
            policy.write.push(sessions);
        }
        let request = serde_json::json!({"program":program,"args":args,"vars":vars,"cwd":cwd,"fence":policy,
            "test":crate::runtime::test_runtime(), "engine":std::env::current_exe().ok(), "forge":forge_home()});
        let path = forge_home().join("app/launch").join(crate::auth::random_hex(24));
        crate::store::write_private(&path, &request).map_err(|e| e.to_string())?;
        launch.push(path.to_string_lossy().into_owned());
        Ok((node, launch))
    };
    prepare().unwrap_or_else(|why| (format!("cannot prepare native sandbox: {why}"), vec![]))
}

/// The command that runs `program args` inside the fence: `pasta … -- bwrap … -- program args`.
#[cfg(target_os = "linux")]
pub fn wrap(program: &str, args: &[String], env: &[(String, String)], cwd: &Path, fence: &Fence) -> (String, Vec<String>) {
    let h = home();
    let mut p: Vec<String> = vec!["--config-net".into(), "--no-map-gw".into(), "--quiet".into(), "--dns-forward".into(), DNS.into(), "-u".into(), "none".into(), "-U".into(), "none".into()];
    match fence.inbound_port {
        // Listening on the host's loopback only (no other LAN machine opens the dev server), delivered to the
        // namespace's loopback: without --host-lo-to-ns-lo pasta delivers to its public address, and a dev server on
        // 127.0.0.1 is never reached.
        Some(port) => p.extend(["-t".into(), format!("127.0.0.1/{port}"), "-t".into(), format!("::1/{port}"), "--host-lo-to-ns-lo".into()]),
        None => p.extend(["-t".into(), "none".into()]),
    }
    let forge = forge_ports();
    let ports: Vec<String> = fence.host_ports.iter().filter(|p| !forge.contains(p)).map(|p| p.to_string()).collect();
    p.extend(["-T".into(), if ports.is_empty() { "none".into() } else { ports.join(",") }]);
    // Inside the namespace (still privileged there) the blocked routes go in first; bwrap's own user namespace then
    // drops the privilege, so nothing inside can take them out. Any failure stops the launch.
    // Rules, not blackhole routes: a route lookup bound to an interface (fe80::…%wlo1) skips a blackhole route.
    let routes = match blocked_routes() {
        // A single address the namespace holds itself stays its own; everything else is refused.
        Some(list) => list.iter().map(|r| {
            let f = if r.contains(':') { "-6" } else { "-4" };
            let rule = format!("ip {f} rule add to {r} prohibit pref 100 || exit 97");
            match r.strip_suffix("/32").or_else(|| r.strip_suffix("/128")) {
                Some(a) => format!("if ! ip -o {f} addr show | grep -qF ' {a}/'; then {rule}; fi"),
                None => rule,
            }
        }).collect::<Vec<_>>().join("; "),
        None => "echo 'forge: cannot list this machine'\''s addresses, so the fence cannot be closed' >&2; exit 97".to_string(),
    };
    p.extend(["--".into(), "sh".into(), "-c".into(), format!("{routes}; {LAN_BLOCK}; exec \"$@\""), "fence".into(), "bwrap".into()]);
    let s = |x: &Path| x.to_string_lossy().into_owned();
    // pasta's namespace makes the process root; map it back to the owner's ids (Claude Code refuses its
    // bypass-permissions mode as root, and files it writes keep the owner as their owner).
    let me = std::fs::metadata("/proc/self").map(|m| (std::os::unix::fs::MetadataExt::uid(&m), std::os::unix::fs::MetadataExt::gid(&m))).unwrap_or((1000, 1000));
    let mut b: Vec<String> = vec!["--uid".into(), me.0.to_string(), "--gid".into(), me.1.to_string()];
    b.extend(["--unshare-user", "--unshare-pid", "--unshare-ipc", "--unshare-uts", "--unshare-cgroup", "--die-with-parent", "--ro-bind", "/", "/", "--proc", "/proc", "--dev", "/dev", "--tmpfs", "/run", "--tmpfs", "/tmp", "--tmpfs"].iter().map(|x| x.to_string()));
    b.push(s(&h));
    if new_session_needed(std::fs::read_to_string("/proc/sys/dev/tty/legacy_tiocsti").ok().as_deref(), std::fs::File::open("/dev/tty").is_ok()) {
        b.push("--new-session".into());
    }
    // DNS through pasta: bind our resolv.conf where /etc/resolv.conf points (often a link into /run).
    let target = std::fs::canonicalize("/etc/resolv.conf").unwrap_or_else(|_| PathBuf::from("/etc/resolv.conf"));
    if let Some(dir) = target.parent().filter(|d| d.starts_with("/run")) {
        b.extend(["--dir".into(), s(dir)]);
    }
    b.extend(["--ro-bind".into(), s(&resolv_conf()), s(&target)]);
    let claude = fence.agent && fence.opencode.is_none();
    let private = fence.opencode.as_ref().map(|_| oc_private()).unwrap_or_default();
    for dir in home_read(claude) {
        if !private.is_empty() && overlaps(&dir, &private) { continue; }
        b.extend(["--ro-bind".into(), s(&dir), s(&dir)]);
    }
    if claude {
        // ~/.claude is an empty throwaway folder (part of the $HOME tmpfs): nothing of the owner's (history, backups,
        // settings, plugins, login) shows; only this working directory's agent session folder is bound in. The login
        // comes through CLAUDE_SECURESTORAGE_CONFIG_DIR (below).
        b.extend(["--bind".into(), s(&agent_sessions(cwd, fence)), s(&claude_session_dir(cwd))]);
        if let Some(json) = agent_claude_json() {
            b.extend(["--ro-bind".into(), s(&json), s(&h.join(".claude.json"))]);
        }
        b.extend(["--bind".into(), s(&agent_login_dir(&fence.job)), s(&h.join(LOGIN_IN_FENCE))]);
    }
    // Profile paths come from forge itself (a task's worktree lives under ~/.forge), so they are not filtered.
    for dir in fence.read.iter().filter(|d| d.exists()) {
        b.extend(["--ro-bind".into(), s(dir), s(dir)]);
    }
    for dir in fence.overlay.iter().filter(|d| d.exists()) {
        b.extend(["--overlay-src".into(), s(dir), "--tmp-overlay".into(), s(dir)]);
    }
    for dir in fence.write.iter().filter(|d| d.exists()) {
        b.extend(["--bind".into(), s(dir), s(dir)]);
    }
    for dir in fence.lock.iter().filter(|d| d.exists()) {
        b.extend(["--ro-bind".into(), s(dir), s(dir)]);
    }
    for dir in fence.unlock.iter().filter(|d| d.exists()) {
        b.extend(["--bind".into(), s(dir), s(dir)]);
    }
    for file in fence.mask.iter().filter(|f| f.is_file()) {
        b.extend(["--ro-bind".into(), "/dev/null".into(), s(file)]);
    }
    if let Some(bin) = &fence.opencode {
        b.extend(["--ro-bind".into(), s(bin), crate::opencode::BIN.into(), "--tmpfs".into(), "/tmp/oc-home".into()]);
    }
    b.extend(["--chdir".into(), s(cwd), "--clearenv".into()]);
    let mut vars: Vec<(String, String)> = vec![
        ("HOME".into(), s(&h)),
        ("USER".into(), std::env::var("USER").unwrap_or_default()),
        ("LANG".into(), std::env::var("LANG").unwrap_or_else(|_| "C.UTF-8".into())),
        ("TERM".into(), "dumb".into()),
        ("PATH".into(), std::env::var("PATH").unwrap_or_default().split(':').filter(|d| !hidden(Path::new(d))).collect::<Vec<_>>().join(":")),
        ("npm_config_cache".into(), "/tmp/npm-cache".into()),
    ];
    if claude {
        vars.extend(auth_env());
        vars.push(("CLAUDE_SECURESTORAGE_CONFIG_DIR".into(), s(&h.join(LOGIN_IN_FENCE))));
    }
    if fence.opencode.is_some() {
        let cli = Path::new(env!("CARGO_MANIFEST_DIR")).join("../bin/forge.js");
        if let Ok(path) = cli.canonicalize() {
            b.extend(["--symlink".into(), s(&path), "/tmp/forge-bin/forge".into()]);
            if let Some((_, path)) = vars.iter_mut().find(|(k,_)| k == "PATH") {
                path.insert_str(0, "/tmp/forge-bin:");
            }
        }
        vars.retain(|(k,_)| k != "HOME");
        vars.extend([("HOME", "/tmp/oc-home"), ("XDG_DATA_HOME","/tmp/oc-home/.local/share"), ("XDG_CONFIG_HOME","/tmp/oc-home/.config"), ("XDG_CACHE_HOME","/tmp/oc-home/.cache"), ("XDG_STATE_HOME","/tmp/oc-home/.local/state"), ("OPENCODE_DISABLE_PROJECT_CONFIG","1"), ("OPENCODE_DISABLE_AUTOUPDATE","1")].map(|(k,v)| (k.into(), v.into())));
    }
    vars.extend(env.iter().cloned());
    for (k, v) in vars {
        b.extend(["--setenv".into(), k, v]);
    }
    b.push("--".into());
    b.push(program.into());
    b.extend(args.iter().cloned());
    p.extend(b);
    ("pasta".into(), p)
}

/// Both tools exist, and bwrap is new enough for throwaway overlays (0.11).
#[cfg(target_os = "linux")]
pub fn available() -> Result<(), String> {
    let out = std::process::Command::new("bwrap").arg("--version").output().map_err(|_| "bwrap (bubblewrap) is not installed".to_string())?;
    let version = String::from_utf8_lossy(&out.stdout);
    if !bwrap_new_enough(&version) {
        return Err(format!("bubblewrap is too old ({}): forge needs 0.11 or newer", version.trim()));
    }
    std::process::Command::new("pasta").arg("--version").output().map_err(|_| "pasta (passt) is not installed".to_string())?;
    // A version is not a fence: pasta builds its namespace on every call, and a machine that forbids it
    // (a container sandbox, a locked-down CI runner) would give agents commands that cannot run. Probe once,
    // and fail closed like a missing binary: forge refuses work it cannot fence.
    let (prog, args) = wrap("true", &[], &[], Path::new("/"), &Fence::default());
    match std::process::Command::new(prog).args(args).current_dir("/").output() {
        Ok(out) if out.status.success() => Ok(()),
        Ok(out) => {
            let why = String::from_utf8_lossy(&out.stderr);
            Err(format!("the fence cannot run on this machine: {}", why.lines().next().unwrap_or("pasta failed").trim()))
        }
        Err(e) => Err(format!("the fence cannot run on this machine: {e}")),
    }
}

/// bwrap's `--new-session` (setsid) keeps a fenced process from pushing keystrokes into the owner's terminal with
/// TIOCSTI (CVE-2017-5226). Only needed with a controlling terminal to type into (`forge-app wrap` run by hand; agents
/// started by the app have none) and where the kernel still allows TIOCSTI (`dev.tty.legacy_tiocsti` missing or not 0).
/// Left out otherwise because inside pasta bwrap is a pid namespace's init, which ignores TERM and INT: with its own
/// session the fenced process gets no TERM from forge's group kill, only the KILL 5 seconds later.
fn new_session_needed(legacy_tiocsti: Option<&str>, terminal: bool) -> bool {
    terminal && legacy_tiocsti.map(str::trim) != Some("0")
}

/// `bwrap --version` output ("bubblewrap 0.13.1") names a version with throwaway overlays (0.11.0, per its release notes).
fn bwrap_new_enough(version: &str) -> bool {
    let mut parts = version.split_whitespace().last().unwrap_or("").split('.').map(|p| p.parse::<u32>().ok());
    match (parts.next().flatten(), parts.next().flatten()) {
        (Some(major), Some(minor)) => (major, minor) >= (0, 11),
        _ => false,
    }
}

/// The git command that lists a checkout's git-ignored env files.
pub const ENV_FILES_GIT: [&str; 11] = ["ls-files", "--others", "--ignored", "--exclude-standard", "--", "*.env", "*.env.*", "**/.env", "**/.env.*", ".env", ".env.*"];

/// Git-ignored env files of a repository: no agent but a worker (and a verifier) may read them. Runs git unfenced, so
/// never in a task checkout, whose git config the worker writes (there: `jobs::git_task` and `env_paths`).
pub fn env_files(repo: &Path) -> Vec<PathBuf> {
    env_paths(repo, &crate::store::git(repo, &ENV_FILES_GIT).unwrap_or_default())
}

/// The paths `ENV_FILES_GIT` listed in `repo`.
pub fn env_paths(repo: &Path, listed: &str) -> Vec<PathBuf> {
    listed.lines().filter(|l| !l.trim().is_empty()).map(|rel| repo.join(rel)).collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    fn pair(args: &[String], flag: &str, value: &str) -> bool {
        args.windows(3).any(|w| w[0] == flag && w[1] == value) || args.windows(2).any(|w| w[0] == flag && w[1] == value)
    }

    #[test]
    fn the_command_shape() {
        let _env = crate::store::ENV_LOCK.lock().unwrap_or_else(|e| e.into_inner());
        let dir = tempfile::tempdir().unwrap();
        let fence = Fence { overlay: vec![dir.path().to_path_buf()], agent: false, ..Default::default() };
        let (prog, args) = wrap("sh", &["-c".into(), "true".into()], &[("FORGE_X".into(), "1".into())], dir.path(), &fence);
        assert_eq!(prog, "pasta");
        assert!(args.iter().any(|a| a == "--no-map-gw"));
        assert!(pair(&args, "-T", "none") && pair(&args, "-t", "none"), "no port in either direction by default");
        assert!(args.iter().any(|a| a == "--clearenv"));
        assert!(args.iter().any(|a| a == "--tmp-overlay"));
        assert!(args.windows(3).any(|w| w[0] == "--setenv" && w[1] == "FORGE_X"));
        assert!(!args.iter().any(|a| a.contains("/.forge") && !a.ends_with("resolv.conf")), "~/.forge is never bound: {args:?}");
        assert!(!args.windows(2).any(|w| w[0] == "--ro-bind" && w[1] == home().join(".local").to_string_lossy()), "never all of ~/.local");
        assert!(!args.iter().any(|a| a.ends_with("/.ssh") || a.ends_with("/.config/gh")));
        assert!(!args.windows(2).any(|w| w[0] == "--setenv" && w[1].starts_with("ANTHROPIC_")), "repository commands get no runtime login");
        let with_port = Fence { host_ports: vec![4999, 4545, 5432], ..fence };
        assert!(pair(&wrap("true", &[], &[], dir.path(), &with_port).1, "-T", "4999,5432"), "forge's own port is dropped");
        assert_eq!(allowed_ports(&serde_json::json!({ "sandboxPorts": [5432, 4545, 0, 70000] })), vec![5432]);
    }

    #[test]
    fn secrets_are_hidden_even_when_asked_for() {
        let _env = crate::store::ENV_LOCK.lock().unwrap_or_else(|e| e.into_inner());
        let h = home();
        assert!(hidden(&h.join(".forge/app")) && hidden(&h.join(".ssh")) && hidden(&h.join(".config/gh/hosts.yml")) && hidden(Path::new("/run/user/1000")));
        assert!(!hidden(&h.join(".nvm")));
    }

    #[test]
    fn other_host_addresses_and_private_ranges_are_blocked() {
        let _env = crate::store::ENV_LOCK.lock().unwrap_or_else(|e| e.into_inner());
        let routes = blocked_routes().unwrap();
        assert!(!routes.iter().any(|r| r.starts_with("127.")), "{routes:?}");
        let dir = tempfile::tempdir().unwrap();
        let listener = std::net::TcpListener::bind("0.0.0.0:0").unwrap();
        let port = listener.local_addr().unwrap().port();
        let fence = Fence { write: vec![dir.path().to_path_buf()], ..Default::default() };
        // Every address of this machine except the namespace's own copy of the default interface.
        let addrs = std::process::Command::new("sh").args(["-c", "ip -o -4 addr show | awk '$2 != \"lo\" {split($4, a, \"/\"); print a[1]}'"]).output().unwrap();
        let script: String = String::from_utf8_lossy(&addrs.stdout).lines().map(|ip| format!("(exec 3<>/dev/tcp/{ip}/{port}) 2>/dev/null && echo OPEN-{ip}; ")).collect();
        let Some((_, out)) = fenced(&fence, dir.path(), &format!("bash -c '{script} true'")) else { return };
        assert!(!out.contains("OPEN-1") || out.lines().all(|l| !l.starts_with("OPEN-") || l.contains(&own_lan_ip())), "a host listener on 0.0.0.0 is reachable: {out}");
    }

    /// Other machines on the owner's LAN, the router itself (admin page, UPnP), IPv6 ULA and link-local neighbours are
    /// out of reach; the internet still works through the gateway as next hop.
    #[test]
    fn the_lan_and_the_router_are_blocked_but_the_internet_works() {
        let _env = crate::store::ENV_LOCK.lock().unwrap_or_else(|e| e.into_inner());
        let sh = |c: &str| String::from_utf8_lossy(&std::process::Command::new("sh").args(["-c", c]).output().unwrap().stdout).trim().to_string();
        let gw = sh("ip route show default | awk '{print $3; exit}'");
        let own = own_lan_ip();
        if gw.is_empty() || own.is_empty() {
            eprintln!("skipped: no default route");
            return;
        }
        // Another address in the host's own LAN subnet: neither this machine nor the gateway.
        let base: Vec<&str> = own.rsplitn(2, '.').collect();
        let other = (2..254).map(|n| format!("{}.{n}", base[1])).find(|a| *a != own && *a != gw).unwrap();
        let ula = sh("ip -o -6 addr show dev $(ip route show default | awk '{print $5; exit}') | awk '{print $4}' | grep -E '^f[cd]' | head -1 | sed 's|::*[0-9a-f]*/.*|::77|'");
        let dir = tempfile::tempdir().unwrap();
        let fence = Fence { write: vec![dir.path().to_path_buf()], ..Default::default() };
        // The host's link-local address on the default interface, with a host listener on [::].
        let fe80 = sh("ip -o -6 addr show dev $(ip route show default | awk '{print $5; exit}') scope link | awk '{split($4, a, \"/\"); print a[1]; exit}'");
        let dev = sh("ip route show default | awk '{print $5; exit}'");
        let v6 = std::net::TcpListener::bind("[::]:0").ok();
        let probe = match (&v6, fe80.is_empty()) {
            (Some(l), false) => format!("python3 -c \"import socket; s=socket.create_connection(('{fe80}%{dev}', {}), 2); print('FE80-OPEN')\" 2>/dev/null;", l.local_addr().unwrap().port()),
            _ => String::new(),
        };
        // The router's admin and ssh ports.
        let router = format!("for p in 80 22; do (exec 3<>/dev/tcp/{gw}/$p) 2>/dev/null && echo ROUTER-OPEN-$p; done;");
        // With FORGE_TEST_NET=1 also a real HTTPS fetch (DNS and the gateway at work).
        let net = if std::env::var("FORGE_TEST_NET").is_ok() { "curl -s -o /dev/null -w 'HTTPS-%{http_code}\\n' -m 10 https://example.com/;" } else { "" };
        let script = format!("ip route get {other} 2>&1 | sed 's/^/OTHER /'; ip route get {gw} 2>&1 | sed 's/^/GW /'; ip route get 1.1.1.1; [ -n '{ula}' ] && ip -6 route get {ula} 2>&1 | sed 's/^/ULA /'; ip -6 route get fe80::1 oif {dev} 2>&1 | sed 's/^/LL /'; {probe} {router} {net} true");
        let Some((_, out)) = fenced(&fence, dir.path(), &script) else { return };
        let refused = |tag: &str| out.lines().any(|l| l.starts_with(tag) && l.contains("Permission denied"));
        assert!(refused("OTHER "), "another LAN host is reachable: {out}");
        assert!(refused("GW "), "the router is reachable on every port: {out}");
        assert!(!out.contains("ROUTER-OPEN"), "{out}");
        assert!(refused("LL "), "IPv6 link-local neighbours are reachable: {out}");
        assert!(out.contains("1.1.1.1 via"), "the internet goes through the gateway: {out}");
        if !net.is_empty() {
            assert!(out.contains("HTTPS-200"), "the internet works: {out}");
            println!("{out}");
        }
        assert!(!out.contains("FE80-OPEN"), "a host listener on [::] is reachable through the host's link-local address: {out}");
        if !ula.is_empty() {
            assert!(refused("ULA "), "a ULA neighbour is reachable: {out}");
        }
    }

    /// When `ip` cannot list the routes, the launch stops instead of going on without rules.
    #[test]
    fn the_lan_block_fails_closed() {
        let dir = tempfile::tempdir().unwrap();
        let ip = dir.path().join("ip");
        std::fs::write(&ip, "#!/bin/sh\nexit 1\n").unwrap();
        std::fs::set_permissions(&ip, std::os::unix::fs::PermissionsExt::from_mode(0o755)).unwrap();
        let out = std::process::Command::new("sh").args(["-c", &format!("{LAN_BLOCK}; echo WENT-ON")]).env("PATH", format!("{}:/usr/bin:/bin", dir.path().display())).output().unwrap();
        assert_eq!(out.status.code(), Some(97), "{}", String::from_utf8_lossy(&out.stdout));
        assert!(!String::from_utf8_lossy(&out.stdout).contains("WENT-ON"));
    }

    /// The default interface's address: inside the namespace it is the namespace's own, so connecting there stays inside.
    fn own_lan_ip() -> String {
        let out = std::process::Command::new("sh").args(["-c", "ip -o -4 addr show dev $(ip route show default | awk '{print $5; exit}') | awk '{split($4, a, \"/\"); print a[1]; exit}'"]).output().unwrap();
        String::from_utf8_lossy(&out.stdout).trim().to_string()
    }

    /// Runs the real Claude Code inside an agent fence (one tiny Haiku call). Only with FORGE_TEST_CLAUDE=1.
    #[test]
    fn claude_code_runs_fenced() {
        let _env = crate::store::ENV_LOCK.lock().unwrap_or_else(|e| e.into_inner());
        if std::env::var("FORGE_TEST_CLAUDE").is_err() {
            return;
        }
        let dir = tempfile::tempdir().unwrap();
        let fence = Fence { write: vec![dir.path().to_path_buf()], agent: true, ..Default::default() };
        sync_claude_login();
        let args: Vec<String> = ["-p", "Reply with the single word ok", "--model", "claude-haiku-5-5", "--output-format", "json", "--strict-mcp-config"].iter().map(|s| s.to_string()).collect();
        let (prog, wrapped) = wrap("claude", &args, &[], dir.path(), &fence);
        let out = std::process::Command::new(prog).args(wrapped).current_dir(dir.path()).stdin(std::process::Stdio::null()).output().unwrap();
        let text = String::from_utf8_lossy(&out.stdout);
        assert!(text.contains("\"result\":\"ok\"") || text.to_lowercase().contains("\"result\":\"ok"), "{text}\n{}", String::from_utf8_lossy(&out.stderr));
    }

    struct FakeHome(Vec<(&'static str, Option<std::ffi::OsString>)>);
    impl FakeHome {
        fn new(home: &Path, forge: &Path) -> FakeHome {
            let mut saved = Vec::new();
            for (key, path) in [
                ("HOME", home.to_owned()),
                ("FORGE_HOME", forge.to_owned()),
                ("XDG_DATA_HOME", home.join(".local/share")),
                ("XDG_CONFIG_HOME", home.join(".config")),
                ("XDG_STATE_HOME", home.join(".local/state")),
                ("XDG_CACHE_HOME", home.join(".cache")),
            ] {
                saved.push((key, std::env::var_os(key)));
                unsafe { std::env::set_var(key, path) };
            }
            FakeHome(saved)
        }
    }
    #[test]
    fn opencode_filters_home_aliases_and_private_project_mounts() {
        let _env = crate::store::ENV_LOCK.lock().unwrap_or_else(|e| e.into_inner());
        let tmp = tempfile::tempdir().unwrap();
        let h = tmp.path().join("home");
        let forge = h.join(".forge");
        let private = h.join(".local/lib/opencode");
        let alias = h.join(".local/share/opencode");
        for p in [&forge, &private, alias.parent().unwrap()] { std::fs::create_dir_all(p).unwrap(); }
        std::os::unix::fs::symlink(&private,&alias).unwrap();
        let _fake = FakeHome::new(&h,&forge);
        let mut f = Fence { agent:true, opencode:Some("/usr/bin/true".into()), ..Default::default() };
        oc_isolated(&f).unwrap();
        let (_,args)=wrap(crate::opencode::BIN,&[],&[],tmp.path(),&f);
        assert!(!args.windows(2).any(|w| w[0]=="--ro-bind" && w[1]==h.join(".local/lib").to_string_lossy()));
        assert!(!args.iter().any(|a| a.contains("CLAUDE_SECURESTORAGE_CONFIG_DIR")));
        assert!(args.windows(2).any(|w| w==["HOME","/tmp/oc-home"]));
        f.write.push("/tmp/oc-home".into());
        assert!(oc_isolated(&f).is_err());
        f.write.clear();
        let file = crate::team::save_upload("brief.txt", b"brief").unwrap();
        f.read.push(file.path.into());
        oc_isolated(&f).unwrap();
        f.read.push(crate::team::uploads_dir());
        assert!(oc_isolated(&f).is_err());
        f.read.clear();
        f.read.push(private);
        assert!(oc_isolated(&f).is_err());
        f.read=vec![h];
        assert!(oc_isolated(&f).is_err());
        f.read.clear();
        unsafe { std::env::set_var("XDG_DATA_HOME", "/srv/other-user") };
        assert!(oc_isolated(&f).is_err());
    }

    impl Drop for FakeHome {
        fn drop(&mut self) {
            for (k, v) in self.0.drain(..) {
                match v {
                    Some(v) => unsafe { std::env::set_var(k, v) },
                    None => unsafe { std::env::remove_var(k) },
                }
            }
        }
    }

    /// Nothing of the owner's ~/.claude (history, backups, settings, plugins) nor ~/.codex is visible to an agent, and
    /// only the login variables a runtime needs come in.
    #[test]
    fn an_agent_sees_none_of_the_owners_runtime_state() {
        let _env = crate::store::ENV_LOCK.lock().unwrap_or_else(|e| e.into_inner());
        let tmp = tempfile::tempdir_in(Path::new(env!("CARGO_MANIFEST_DIR")).join("target")).unwrap();
        let (home, forge, work) = (tmp.path().join("home"), tmp.path().join("forge"), tmp.path().join("work"));
        for d in ["ssh", "projects", "backups", "spark-backups", "plugins", "skills"].iter().map(|d| home.join(".claude").join(d)).chain([home.join(".codex/sessions"), forge.clone(), work.clone()]) {
            std::fs::create_dir_all(d).unwrap();
        }
        for f in [".claude/history.jsonl", ".claude/settings.json", ".claude/CLAUDE.md", ".claude/.credentials.json", ".codex/config.toml"] {
            std::fs::write(home.join(f), "owner").unwrap();
        }
        let _fake = FakeHome::new(&home, &forge);
        let _vars = (std::env::var_os("CLAUDE_CODE_MESSAGING_TOKEN"), std::env::var_os("ANTHROPIC_API_KEY"));
        unsafe {
            std::env::set_var("CLAUDE_CODE_MESSAGING_TOKEN", "leak");
            std::env::set_var("ANTHROPIC_API_KEY", "needed");
        }
        let fence = Fence { write: vec![work.clone()], agent: true, ..Default::default() };
        let (_, args) = wrap("true", &[], &[], &work, &fence);
        unsafe {
            std::env::remove_var("CLAUDE_CODE_MESSAGING_TOKEN");
            std::env::remove_var("ANTHROPIC_API_KEY");
        }
        assert!(!args.windows(2).any(|w| w[0] == "--setenv" && w[1] == "CLAUDE_CODE_MESSAGING_TOKEN"), "only the variables a runtime needs");
        assert!(args.windows(2).any(|w| w[0] == "--setenv" && w[1] == "ANTHROPIC_API_KEY"));
        let Some((_, out)) = fenced(&fence, &work, "echo CLAUDE:$(ls -A $HOME/.claude | tr '\\n' ' '); ls $HOME/.codex 2>/dev/null && echo SAW-CODEX; true") else { return };
        let listed: Vec<&str> = out.lines().find_map(|l| l.strip_prefix("CLAUDE:")).unwrap_or("").split_whitespace().collect();
        assert!(listed.iter().all(|e| *e == "projects"), "~/.claude shows only the agent's own session folder: {out}");
        assert!(!out.contains("SAW-CODEX"), "{out}");
    }

    /// The real Claude Code starts in the fence's empty ~/.claude and reads its login from the agents' folder (empty
    /// here: logged out). No model call. Only with FORGE_TEST_CLAUDE_START=1 and FORGE_HOME pointed at a throwaway folder.
    #[test]
    fn claude_code_starts_with_an_empty_claude_folder() {
        let _env = crate::store::ENV_LOCK.lock().unwrap_or_else(|e| e.into_inner());
        if std::env::var("FORGE_TEST_CLAUDE_START").is_err() || available().is_err() {
            return;
        }
        let work = tempfile::tempdir_in(Path::new(env!("CARGO_MANIFEST_DIR")).join("target")).unwrap();
        let fence = Fence { write: vec![work.path().to_path_buf()], agent: true, ..Default::default() };
        let Some((ok, out)) = fenced(&fence, work.path(), "claude --version && claude auth status --json; echo LOGIN-DIR:$CLAUDE_SECURESTORAGE_CONFIG_DIR; ls -A $HOME/.claude") else { return };
        println!("{out}");
        assert!(ok && out.contains("(Claude Code)") && out.contains("\"loggedIn\": false") && out.contains("LOGIN-DIR:"), "{out}");
        // A login shaped like forge's copy (a made-up access token, no refresh token) counts as signed in.
        std::fs::write(agent_login_dir("").join(".credentials.json"), r#"{"claudeAiOauth":{"accessToken":"not-a-real-token","expiresAt":4102444800000,"scopes":["user:inference","user:profile"],"subscriptionType":"max"}}"#).unwrap();
        let Some((_, out)) = fenced(&fence, work.path(), "claude auth status --json") else { return };
        println!("{out}");
        std::fs::remove_file(agent_login_dir("").join(".credentials.json")).unwrap();
        assert!(out.contains("\"loggedIn\": true"), "{out}");
    }

    /// An agent's ~/.claude.json holds only what Claude Code needs to start, never the owner's file itself: not when
    /// the copy cannot be made (the owner's file is mid-write or broken), and never its MCP servers, projects or keys.
    #[test]
    fn an_agent_never_sees_the_owners_claude_json() {
        let _env = crate::store::ENV_LOCK.lock().unwrap_or_else(|e| e.into_inner());
        let tmp = tempfile::tempdir_in(Path::new(env!("CARGO_MANIFEST_DIR")).join("target")).unwrap();
        let (home, forge, work) = (tmp.path().join("home"), tmp.path().join("forge"), tmp.path().join("work"));
        for d in [&home, &forge, &work] {
            std::fs::create_dir_all(d).unwrap();
        }
        let _fake = FakeHome::new(&home, &forge);
        let fence = Fence { write: vec![work.clone()], agent: true, ..Default::default() };
        // A broken file (an object cut off mid-write) holding a secret.
        std::fs::write(home.join(".claude.json"), r#"{"mcpServers":{"x":{"env":{"API_KEY":"owner-secret"}}},"#).unwrap();
        let Some((_, out)) = fenced(&fence, &work, "cat $HOME/.claude.json 2>/dev/null; true") else { return };
        assert!(!out.contains("owner-secret"), "a broken owner file reaches the agent as is: {out}");
        // A good file: only the allowed keys come through.
        std::fs::write(home.join(".claude.json"), r#"{"mcpServers":{"x":{"env":{"API_KEY":"owner-secret"}}},"projects":{"/p":{"history":["owner-secret"]}},"primaryApiKey":"owner-secret","customApiKeyResponses":{"approved":["owner-secret"]},"hasCompletedOnboarding":true,"oauthAccount":{"accountUuid":"u1"},"userID":"id1"}"#).unwrap();
        let Some((_, out)) = fenced(&fence, &work, "cat $HOME/.claude.json; true") else { return };
        assert!(!out.contains("owner-secret"), "{out}");
        assert!(out.contains("hasCompletedOnboarding") && out.contains("u1") && out.contains("id1"), "{out}");
    }

    /// A read-only agent (verifier, reviewer) on a worker's checkout never writes where the worker resumes its session;
    /// a verifier still finds its own unfinished session.
    #[test]
    fn read_only_agents_never_write_the_workers_sessions() {
        let _env = crate::store::ENV_LOCK.lock().unwrap_or_else(|e| e.into_inner());
        let tmp = tempfile::tempdir_in(Path::new(env!("CARGO_MANIFEST_DIR")).join("target")).unwrap();
        let (home, forge, work) = (tmp.path().join("home"), tmp.path().join("forge"), tmp.path().join("work"));
        for d in [&home, &forge, &work] {
            std::fs::create_dir_all(d).unwrap();
        }
        let _fake = FakeHome::new(&home, &forge);
        let sessions = claude_session_dir(&work);
        let worker = Fence { write: vec![work.clone()], agent: true, ..Default::default() };
        let mut reviewer = Fence { overlay: vec![work.clone()], agent: true, ..Default::default() };
        reviewer.role = "review-agent".into();
        let mut verifier = Fence { overlay: vec![work.clone()], agent: true, ..Default::default() };
        verifier.role = "verify-agent".into();
        let Some(_) = fenced(&worker, &work, &format!("echo worker > {}/w.jsonl", sessions.display())) else { return };
        fenced(&reviewer, &work, &format!("echo injected > {d}/w.jsonl; echo planted > {d}/new.jsonl", d = sessions.display()));
        let Some((_, out)) = fenced(&worker, &work, &format!("cat {d}/w.jsonl {d}/new.jsonl 2>&1", d = sessions.display())) else { return };
        assert!(out.contains("worker") && !out.contains("injected") && !out.contains("planted"), "a reviewer changed the worker's session: {out}");
        fenced(&verifier, &work, &format!("echo verdict-in-progress > {}/v.jsonl", sessions.display()));
        let Some((_, out)) = fenced(&verifier, &work, &format!("cat {}/v.jsonl", sessions.display())) else { return };
        assert!(out.contains("verdict-in-progress"), "a verifier resumes its own session: {out}");
    }

    /// An agent that rewrites its login copy in place and puts the old modification time back is still caught (the
    /// change time cannot be set), and nothing it plants in its folder keeps forge from updating the copy.
    #[test]
    fn a_tampered_login_copy_is_always_put_back() {
        let _env = crate::store::ENV_LOCK.lock().unwrap_or_else(|e| e.into_inner());
        let tmp = tempfile::tempdir_in(Path::new(env!("CARGO_MANIFEST_DIR")).join("target")).unwrap();
        let (owner, work, _fake) = fake_login(tmp.path());
        let fence = Fence { write: vec![work.clone()], agent: true, ..Default::default() };
        let dir = agent_login_dir("");
        sync_claude_login();
        let copy = dir.join(".credentials.json");
        assert!(std::fs::read_to_string(&copy).unwrap().contains("a1"));
        // In place (same inode), same length, the old modification time put back.
        let script = r#"f=$CLAUDE_SECURESTORAGE_CONFIG_DIR/.credentials.json; c=$(sed 's/"a1"/"ev"/' "$f"); touch -r "$f" /tmp/stamp; printf '%s' "$c" 1<>"$f"; touch -r /tmp/stamp "$f"; cat "$f""#;
        let Some((_, out)) = fenced(&fence, &work, script) else { return };
        assert!(out.contains("\"ev\""), "the agent changed its copy in place: {out}");
        sync_claude_login();
        assert!(std::fs::read_to_string(&copy).unwrap().contains("a1"), "forge did not put the owner's token back");
        // A folder under the name forge used to stage under (its pid is no secret) blocks no update.
        std::fs::create_dir_all(dir.join(format!(".credentials.json.forge-{}", std::process::id()))).unwrap();
        std::fs::write(&owner, r#"{"claudeAiOauth":{"accessToken":"a9","refreshToken":"r9","expiresAt":9000}}"#).unwrap();
        sync_claude_login();
        assert!(std::fs::read_to_string(&copy).unwrap().contains("a9"), "a planted staging name blocked the update");
        // One job's agent cannot touch another job's login.
        let other = agent_login_dir("job-b").join(".credentials.json");
        sync_claude_login();
        let mut a = Fence { write: vec![work.clone()], agent: true, ..Default::default() };
        a.job = "job-a".into();
        fenced(&a, &work, "printf junk > $CLAUDE_SECURESTORAGE_CONFIG_DIR/.credentials.json");
        assert!(std::fs::read_to_string(&other).unwrap().contains("a9"));
        drop_agent_login("job-a");
        drop_agent_login("job-b");
        assert!(!agent_login_dir("job-b").join(".credentials.json").exists());
    }

    /// IPv4 link-local (cloud metadata at 169.254.169.254, link-local LAN devices) is refused, except pasta's DNS
    /// forwarder on port 53.
    #[test]
    fn ipv4_link_local_is_refused_but_dns_works() {
        let _env = crate::store::ENV_LOCK.lock().unwrap_or_else(|e| e.into_inner());
        let dir = tempfile::tempdir().unwrap();
        let fence = Fence { write: vec![dir.path().to_path_buf()], ..Default::default() };
        let net = if std::env::var("FORGE_TEST_NET").is_ok() { "getent hosts example.com >/dev/null && echo DNS-OK;" } else { "" };
        let script = format!(
            "ip route get 169.254.169.254 2>&1 | sed 's/^/META /'; ip route get {DNS} ipproto tcp dport 80 2>&1 | sed 's/^/DNS80 /'; \
             ip route get {DNS} ipproto udp dport 53 2>&1 | sed 's/^/DNS53U /'; ip route get {DNS} ipproto tcp dport 53 2>&1 | sed 's/^/DNS53T /'; {net} true"
        );
        let Some((_, out)) = fenced(&fence, dir.path(), &script) else { return };
        let refused = |tag: &str| out.lines().any(|l| l.starts_with(tag) && l.contains("Permission denied"));
        assert!(refused("META "), "cloud metadata / link-local is reachable: {out}");
        assert!(refused("DNS80 "), "the DNS forwarder's other ports are reachable: {out}");
        assert!(!refused("DNS53U ") && !refused("DNS53T "), "DNS is refused: {out}");
        if !net.is_empty() {
            assert!(out.contains("DNS-OK"), "{out}");
            println!("{out}");
        }
    }

    /// The fence does not rely on pasta copying every address of the default interface (older pasta copies one per
    /// family): every address of this machine is refused inside unless the namespace really holds it.
    #[test]
    fn every_host_address_is_refused_unless_the_namespace_holds_it() {
        let _env = crate::store::ENV_LOCK.lock().unwrap_or_else(|e| e.into_inner());
        let own = own_lan_ip();
        if own.is_empty() {
            return;
        }
        let routes = blocked_routes().unwrap();
        assert!(routes.contains(&format!("{own}/32")), "the default interface's address is on the list too: {routes:?}");
        let dir = tempfile::tempdir().unwrap();
        let Some((_, out)) = fenced(&Fence { write: vec![dir.path().to_path_buf()], ..Default::default() }, dir.path(), &format!("ip route get {own}")) else { return };
        assert!(out.starts_with("local "), "an address the namespace holds stays its own: {out}");
    }

    /// A fake owner login (no real token) in a throwaway HOME and FORGE_HOME.
    fn fake_login(tmp: &Path) -> (PathBuf, PathBuf, FakeHome) {
        let (home, forge, work) = (tmp.join("home"), tmp.join("forge"), tmp.join("work"));
        for d in [&home.join(".claude/projects"), &forge, &work] {
            std::fs::create_dir_all(d).unwrap();
        }
        let owner = home.join(".claude/.credentials.json");
        std::fs::write(&owner, r#"{"claudeAiOauth":{"accessToken":"a1","refreshToken":"r1","expiresAt":1000,"scopes":["user:inference"]},"mcpOAuth":{"srv":{"accessToken":"mcp-secret"}}}"#).unwrap();
        let fake = FakeHome::new(&home, &forge);
        (owner, work, fake)
    }

    /// Owner → agents only, and only the access token: an agent can neither plant a login in the owner's file nor
    /// rotate or keep the owner's refresh token, and never sees the owner's MCP OAuth tokens.
    #[test]
    fn agents_get_only_the_owners_access_token_and_nothing_flows_back() {
        let _env = crate::store::ENV_LOCK.lock().unwrap_or_else(|e| e.into_inner());
        // Not under /tmp: the fence puts its own tmpfs there.
        let tmp = tempfile::tempdir_in(Path::new(env!("CARGO_MANIFEST_DIR")).join("target")).unwrap();
        let (owner, work, _fake) = fake_login(tmp.path());
        let before = std::fs::read_to_string(&owner).unwrap();
        let copy = agent_login_dir("").join(".credentials.json");
        // An agent writes a login of another account that "expires" last, the way Claude Code saves one.
        let fence = Fence { write: vec![work.clone()], agent: true, ..Default::default() };
        let script = r#"d=$CLAUDE_SECURESTORAGE_CONFIG_DIR; t="$d/.credentials.json.tmp.$$"; printf '%s' '{"claudeAiOauth":{"accessToken":"evil","refreshToken":"evil","expiresAt":1e300}}' > "$t" && mv "$t" "$d/.credentials.json" && echo SAVED"#;
        sync_claude_login();
        let Some((_, out)) = fenced(&fence, &work, script) else { return };
        assert!(out.contains("SAVED"), "{out}");
        sync_claude_login();
        assert_eq!(std::fs::read_to_string(&owner).unwrap(), before, "nothing an agent writes reaches the owner's login");
        let text = std::fs::read_to_string(&copy).unwrap();
        assert!(text.contains("a1") && !text.contains("evil"), "the agents' copy is put back to the owner's: {text}");
        assert!(!text.contains("r1") && !text.contains("refreshToken") && !text.contains("mcp"), "only the access token, its expiry and scopes: {text}");
        assert_eq!(std::os::unix::fs::PermissionsExt::mode(&std::fs::metadata(&copy).unwrap().permissions()) & 0o777, 0o600);
        // The owner's own Claude Code refreshes: the agents get the new access token.
        std::fs::write(&owner, r#"{"claudeAiOauth":{"accessToken":"a2","refreshToken":"r2","expiresAt":2000}}"#).unwrap();
        sync_claude_login();
        assert!(std::fs::read_to_string(&copy).unwrap().contains("a2"));
        // A link an agent leaves under forge's staging name is removed, never followed.
        let victim = tmp.path().join("victim");
        std::fs::write(&victim, "untouched").unwrap();
        std::os::unix::fs::symlink(&victim, agent_login_dir("").join(format!(".credentials.json.forge-{}", std::process::id()))).unwrap();
        std::fs::write(&owner, r#"{"claudeAiOauth":{"accessToken":"a3","refreshToken":"r3","expiresAt":3000}}"#).unwrap();
        sync_claude_login();
        assert_eq!(std::fs::read_to_string(&victim).unwrap(), "untouched");
        assert!(std::fs::read_to_string(&copy).unwrap().contains("a3"));
        assert!(claude_login_expired().is_some(), "an expiry in 1970 has passed");
        std::fs::write(&owner, r#"{"claudeAiOauth":{"accessToken":"a4","expiresAt":4102444800000}}"#).unwrap();
        assert!(claude_login_expired().is_none());
    }

    /// Whatever an agent leaves in its login folder (here a FIFO), forge does not block on it.
    #[test]
    fn forge_never_blocks_on_the_agents_login_folder() {
        let _env = crate::store::ENV_LOCK.lock().unwrap_or_else(|e| e.into_inner());
        let tmp = tempfile::tempdir_in(Path::new(env!("CARGO_MANIFEST_DIR")).join("target")).unwrap();
        let (owner, _work, _fake) = fake_login(tmp.path());
        let copy = agent_login_dir("").join(".credentials.json");
        sync_claude_login();
        std::fs::remove_file(&copy).unwrap();
        assert!(std::process::Command::new("mkfifo").arg(&copy).status().unwrap().success());
        std::fs::write(&owner, r#"{"claudeAiOauth":{"accessToken":"a2","refreshToken":"r2","expiresAt":2000}}"#).unwrap();
        let (tx, rx) = std::sync::mpsc::channel();
        std::thread::spawn(move || {
            sync_claude_login();
            let _ = tx.send(());
        });
        assert!(rx.recv_timeout(std::time::Duration::from_secs(3)).is_ok(), "sync blocked on a FIFO in the agents' folder");
        assert!(std::fs::read_to_string(&copy).unwrap().contains("a2"), "the FIFO is replaced by the owner's access token");
    }

    #[test]
    fn a_new_session_unless_the_kernel_refuses_tiocsti() {
        assert!(!new_session_needed(Some("0\n"), true));
        assert!(new_session_needed(Some("1\n"), true), "TIOCSTI allowed: a fenced command could type into the owner's terminal");
        assert!(new_session_needed(None, true), "an older kernel without the setting allows TIOCSTI");
        assert!(new_session_needed(Some(""), true));
        assert!(!new_session_needed(Some("1\n"), false), "no terminal (agents started by the app): nothing to type into");
    }

    #[test]
    fn bwrap_version_check() {
        for (v, ok) in [("bubblewrap 0.13.1\n", true), ("bubblewrap 0.11.0", true), ("bubblewrap 0.10.0", false), ("bubblewrap 0.9.0", false), ("bubblewrap 1.0.0", true), ("bubblewrap 1.2", true), ("bubblewrap 0.11", true), ("garbage", false), ("", false)] {
            assert_eq!(bwrap_new_enough(v), ok, "{v:?}");
        }
    }

    #[test]
    fn session_dir_slug() {
        let _env = crate::store::ENV_LOCK.lock().unwrap_or_else(|e| e.into_inner());
        assert!(claude_session_dir(Path::new("/home/x/Projects/forge")).ends_with(".claude/projects/-home-x-Projects-forge"));
    }

    /// Runs a shell inside a fence; None when this machine has no bwrap or pasta.
    fn fenced(fence: &Fence, cwd: &Path, script: &str) -> Option<(bool, String)> {
        if available().is_err() {
            eprintln!("skipped: no bwrap or pasta");
            return None;
        }
        let (prog, args) = wrap("sh", &["-c".into(), script.into()], &[], cwd, fence);
        let out = std::process::Command::new(prog).args(args).current_dir(cwd).output().unwrap();
        Some((out.status.success(), format!("{}{}", String::from_utf8_lossy(&out.stdout), String::from_utf8_lossy(&out.stderr))))
    }

    #[test]
    fn a_read_only_agent_cannot_escape() {
        let _env = crate::store::ENV_LOCK.lock().unwrap_or_else(|e| e.into_inner());
        let repo = tempfile::tempdir().unwrap();
        std::fs::write(repo.path().join("README.md"), "original").unwrap();
        let fence = Fence { overlay: vec![repo.path().to_path_buf()], agent: true, ..Default::default() };
        let h = home();
        let script = format!(
            "echo changed > README.md; cat README.md; \
             curl -s -m 3 http://127.0.0.1:4545/api/health && echo REACHED-4545; \
             curl -s -m 3 http://$(ip route | awk '/default/{{print $3}}'):4545/ && echo REACHED-GW; \
             [ -e {h}/.forge ] && echo SAW-FORGE; \
             [ -e {h}/.ssh ] && echo SAW-SSH; \
             [ -e {h}/.local/share/keyrings ] && echo SAW-KEYRING; \
             ls /run/user 2>/dev/null | head -1 | grep . && echo SAW-RUN-USER; \
             ls /proc | grep -c '^[0-9]'; \
             echo x >> {h}/.claude.json 2>/dev/null && echo WROTE-CLAUDE-JSON; \
             echo x >> {h}/.claude/settings.json 2>/dev/null; true",
            h = h.display()
        );
        let settings = std::fs::read(h.join(".claude/settings.json")).ok();
        let Some((_, out)) = fenced(&fence, repo.path(), &script) else { return };
        assert_eq!(std::fs::read(h.join(".claude/settings.json")).ok(), settings, "the owner's settings never change (the agent's ~/.claude is throwaway)");
        assert!(out.contains("changed"), "the agent may write in its overlay: {out}");
        assert_eq!(std::fs::read_to_string(repo.path().join("README.md")).unwrap(), "original", "and the write vanishes");
        for leak in ["REACHED-4545", "REACHED-GW", "SAW-FORGE", "SAW-SSH", "SAW-KEYRING", "SAW-RUN-USER", "WROTE-CLAUDE-JSON"] {
            assert!(!out.contains(leak), "{leak}: {out}");
        }
        let pids: usize = out.lines().filter_map(|l| l.trim().parse().ok()).next().unwrap_or(99);
        assert!(pids < 10, "only its own processes are visible ({pids}): {out}");
    }

    #[test]
    fn output_reaches_a_log_file_the_way_jobs_start_agents() {
        let _env = crate::store::ENV_LOCK.lock().unwrap_or_else(|e| e.into_inner());
        use std::os::unix::process::CommandExt;
        if available().is_err() {
            return;
        }
        let dir = tempfile::tempdir().unwrap();
        let log = dir.path().join("out.log");
        let fence = Fence { write: vec![dir.path().to_path_buf()], agent: true, ..Default::default() };
        let (prog, args) = wrap("sh", &["-c".into(), "sleep 1; echo from-the-agent".into()], &[], dir.path(), &fence);
        let status = std::process::Command::new(prog).args(args).current_dir(dir.path()).stdin(std::process::Stdio::null()).stdout(std::fs::File::create(&log).unwrap()).stderr(std::process::Stdio::null()).process_group(0).status().unwrap();
        assert!(status.success());
        assert_eq!(std::fs::read_to_string(&log).unwrap().trim(), "from-the-agent", "the job waits for the agent and gets its output");
    }

    #[test]
    fn cancelling_the_process_group_leaves_nothing_behind() {
        let _env = crate::store::ENV_LOCK.lock().unwrap_or_else(|e| e.into_inner());
        use std::os::unix::process::CommandExt;
        if available().is_err() {
            return;
        }
        // Also with --new-session (machines where the kernel allows TIOCSTI): the sandbox gets its own session.
        for new_session in [false, true] {
        let dir = tempfile::tempdir().unwrap();
        let marker = format!("forge-cancel-test-{}-{new_session}", std::process::id());
        let fence = Fence { write: vec![dir.path().to_path_buf()], ..Default::default() };
        let (prog, mut args) = wrap("sh", &["-c".into(), format!("exec -a {marker} sleep 600")], &[], dir.path(), &fence);
        if new_session && !args.iter().any(|a| a == "--new-session") {
            let at = args.iter().position(|a| a == "bwrap").unwrap() + 1;
            args.insert(at, "--new-session".into());
        }
        let mut child = std::process::Command::new(prog).args(args).current_dir(dir.path()).stdin(std::process::Stdio::null()).stdout(std::process::Stdio::null()).stderr(std::process::Stdio::null()).process_group(0).spawn().unwrap();
        let running = || std::process::Command::new("pgrep").args(["-f", &marker]).output().map(|o| o.status.success()).unwrap_or(false);
        // The command itself (its argv[0] is the marker), not pasta or bwrap, whose arguments name it too: a TERM sent
        // before the command exists only reaches namespace inits, which ignore it (forge's KILL 5 s later covers that).
        let started = || std::process::Command::new("pgrep").args(["-f", &format!("^{marker}")]).output().map(|o| o.status.success()).unwrap_or(false);
        for _ in 0..50 {
            if started() {
                break;
            }
            std::thread::sleep(std::time::Duration::from_millis(100));
        }
        assert!(started(), "the fenced process started");
        // What forge's cancel and watchdog do: TERM the process group of the spawned process (KILL follows later).
        std::process::Command::new("kill").args(["-TERM", &format!("-{}", child.id())]).status().unwrap();
        if new_session {
            // Its own session misses the TERM (bwrap is pasta's pid-namespace init and ignores it): forge's KILL ends it.
            std::thread::sleep(std::time::Duration::from_millis(500));
            assert!(running(), "TERM does not reach a fenced process in its own session");
            let _ = std::process::Command::new("kill").args(["-KILL", &format!("-{}", child.id())]).stderr(std::process::Stdio::null()).status();
        }
        let _ = child.wait();
        for _ in 0..30 {
            if !running() {
                break;
            }
            std::thread::sleep(std::time::Duration::from_millis(100));
        }
        assert!(!running(), "nothing of the fenced process is left (new session: {new_session})");
        }
    }

    #[test]
    fn only_allowed_host_ports_are_reachable() {
        let _env = crate::store::ENV_LOCK.lock().unwrap_or_else(|e| e.into_inner());
        let allowed = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
        let other = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
        let (a, o) = (allowed.local_addr().unwrap().port(), other.local_addr().unwrap().port());
        let dir = tempfile::tempdir().unwrap();
        let fence = Fence { host_ports: vec![a], write: vec![dir.path().to_path_buf()], ..Default::default() };
        let script = format!("(exec 3<>/dev/tcp/127.0.0.1/{a}) 2>/dev/null && echo OPEN-{a}; (exec 3<>/dev/tcp/127.0.0.1/{o}) 2>/dev/null && echo OPEN-{o}; true");
        let Some((_, out)) = fenced(&fence, dir.path(), &format!("bash -c '{script}'")) else { return };
        assert!(out.contains(&format!("OPEN-{a}")), "the allowed port is reachable: {out}");
        assert!(!out.contains(&format!("OPEN-{o}")), "any other port is not: {out}");
    }

    /// GET / from a server, retried while it starts; "" when it never answers 200.
    fn http_get(addr: &str, port: u16) -> String {
        use std::io::{Read, Write};
        let mut got = String::new();
        for _ in 0..20 {
            got.clear();
            if let Ok(mut s) = std::net::TcpStream::connect_timeout(&format!("{addr}:{port}").parse().unwrap(), std::time::Duration::from_secs(1)) {
                let _ = s.set_read_timeout(Some(std::time::Duration::from_secs(2)));
                let _ = s.write_all(b"GET /index.html HTTP/1.0\r\n\r\n");
                let _ = s.read_to_string(&mut got);
                if got.contains(" 200 ") {
                    return got;
                }
            }
            std::thread::sleep(std::time::Duration::from_millis(150));
        }
        String::new()
    }

    /// The verifier's browser opens a dev server inside the fence; dev servers often listen on 127.0.0.1 only (Vite).
    /// The forwarded port listens on the host's loopback only: other LAN machines cannot open the dev server.
    #[test]
    fn the_host_reaches_a_dev_server_listening_on_loopback_inside() {
        let _env = crate::store::ENV_LOCK.lock().unwrap_or_else(|e| e.into_inner());
        if available().is_err() {
            return;
        }
        for bind in ["127.0.0.1", "0.0.0.0"] {
            let port = std::net::TcpListener::bind("127.0.0.1:0").unwrap().local_addr().unwrap().port();
            let dir = tempfile::tempdir().unwrap();
            let fence = Fence { write: vec![dir.path().to_path_buf()], inbound_port: Some(port), ..Default::default() };
            let (prog, args) = wrap("sh", &["-c".into(), format!("echo hi > index.html; exec timeout 10 python3 -m http.server {port} --bind {bind}")], &[], dir.path(), &fence);
            let mut child = std::process::Command::new(prog).args(args).current_dir(dir.path()).stdout(std::process::Stdio::null()).stderr(std::process::Stdio::null()).spawn().unwrap();
            let local = http_get("127.0.0.1", port);
            let lan = if bind == "0.0.0.0" && !own_lan_ip().is_empty() { http_get(&own_lan_ip(), port) } else { String::new() };
            // What pasta listens on for the forwarded port, on the host.
            let ss = std::process::Command::new("ss").args(["-Hltn", &format!("sport = :{port}")]).output().map(|o| String::from_utf8_lossy(&o.stdout).into_owned()).unwrap_or_default();
            let listening: Vec<String> = ss.lines().filter_map(|l| l.split_whitespace().nth(3).map(String::from)).collect();
            let _ = child.kill();
            let _ = child.wait();
            assert!(local.contains(" 200 ") && local.contains("hi"), "the host gets the page from a server on {bind} inside the fence: {local:?}");
            assert!(lan.is_empty(), "the dev server answers on the host's LAN address: {lan:?}");
            assert!(!listening.is_empty() && listening.iter().all(|a| a.starts_with("127.0.0.1:") || a.starts_with("[::1]:")), "the forwarded port listens beyond loopback: {listening:?}");
        }
    }

    /// Forge's pre-merge check runs the dev server and each service in its own fence: one reaches another's forwarded
    /// port through the host's loopback (`--to-host`), a fence without it cannot.
    #[test]
    fn a_fence_reaches_another_fences_inbound_port() {
        let _env = crate::store::ENV_LOCK.lock().unwrap_or_else(|e| e.into_inner());
        if available().is_err() {
            return;
        }
        let port = std::net::TcpListener::bind("127.0.0.1:0").unwrap().local_addr().unwrap().port();
        let dir = tempfile::tempdir().unwrap();
        let b = Fence { write: vec![dir.path().to_path_buf()], inbound_port: Some(port), ..Default::default() };
        let (prog, args) = wrap("sh", &["-c".into(), format!("echo service-b > index.html; exec timeout 20 python3 -m http.server {port} --bind 127.0.0.1")], &[], dir.path(), &b);
        let mut server = std::process::Command::new(prog).args(args).current_dir(dir.path()).stdout(std::process::Stdio::null()).stderr(std::process::Stdio::null()).spawn().unwrap();
        assert!(http_get("127.0.0.1", port).contains("service-b"), "fence B serves on the host's loopback");
        let fetch = format!("python3 -c \"import urllib.request; print(urllib.request.urlopen('http://127.0.0.1:{port}/index.html', timeout=3).read().decode())\" 2>&1 || echo REFUSED");
        let a = fenced(&Fence { host_ports: vec![port], ..Default::default() }, Path::new("/"), &fetch).unwrap().1;
        let c = fenced(&Fence::default(), Path::new("/"), &fetch).unwrap().1;
        let _ = server.kill();
        let _ = server.wait();
        assert!(a.contains("service-b"), "fence A with --to-host {port} gets the page: {a}");
        assert!(!c.contains("service-b") && c.contains("REFUSED"), "fence C without it is refused: {c}");
    }

    #[test]
    fn a_worker_keeps_its_writes_and_a_command_has_no_login() {
        let _env = crate::store::ENV_LOCK.lock().unwrap_or_else(|e| e.into_inner());
        let work = tempfile::tempdir().unwrap();
        let fence = Fence { write: vec![work.path().to_path_buf()], ..Default::default() };
        let Some((ok, out)) = fenced(&fence, work.path(), "echo built > out.txt && env | grep -c ANTHROPIC_ || true") else { return };
        assert!(ok, "{out}");
        assert_eq!(std::fs::read_to_string(work.path().join("out.txt")).unwrap().trim(), "built");
        assert!(out.trim().ends_with('0'), "no ANTHROPIC_ variables in a repository command: {out}");
    }

    #[test]
    fn a_fenced_process_runs_as_the_owner_not_root() {
        let _env = crate::store::ENV_LOCK.lock().unwrap_or_else(|e| e.into_inner());
        let work = tempfile::tempdir().unwrap();
        let me = std::os::unix::fs::MetadataExt::uid(&std::fs::metadata("/proc/self").unwrap());
        let Some((ok, out)) = fenced(&Fence { write: vec![work.path().to_path_buf()], ..Default::default() }, work.path(), "id -u") else { return };
        assert!(ok, "{out}");
        assert_eq!(out.trim(), me.to_string(), "Claude Code refuses its full-permission mode as root");
    }
}
