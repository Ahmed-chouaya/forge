//! The fence: every agent (and, through `forge-app wrap`, every command a repository defines) runs inside bubblewrap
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

/// Addresses inside the namespace that must lead nowhere. pasta copies the default interface's addresses into the
/// namespace, so its own LAN address stays local; every other address of this machine (Docker bridges, Tailscale, VPNs)
/// would be reached through pasta from the host itself, so each is blackholed, plus the private ranges that do not
/// hold the default interface's own address.
pub fn blocked_routes() -> Vec<String> {
    let run = |args: &[&str]| std::process::Command::new("ip").args(args).output().map(|o| String::from_utf8_lossy(&o.stdout).into_owned()).unwrap_or_default();
    let default_dev = run(&["route", "show", "default"]).split_whitespace().skip_while(|w| *w != "dev").nth(1).unwrap_or("").to_string();
    let mut own: Vec<String> = vec![];
    let mut out: Vec<String> = vec![];
    for line in run(&["-o", "addr", "show"]).lines() {
        let words: Vec<&str> = line.split_whitespace().collect();
        let (Some(dev), Some(addr)) = (words.get(1), words.iter().position(|w| *w == "inet" || *w == "inet6").and_then(|i| words.get(i + 1))) else { continue };
        let ip = addr.split('/').next().unwrap_or("");
        if *dev == "lo" || ip.starts_with("fe80") {
            continue;
        }
        if *dev == default_dev {
            own.push(ip.to_string());
        } else {
            out.push(if ip.contains(':') { format!("{ip}/128") } else { format!("{ip}/32") });
        }
    }
    let in_range = |ip: &str, range: &str| match range {
        "10.0.0.0/8" => ip.starts_with("10."),
        "172.16.0.0/12" => ip.strip_prefix("172.").and_then(|r| r.split('.').next()).and_then(|o| o.parse::<u8>().ok()).is_some_and(|o| (16..=31).contains(&o)),
        "100.64.0.0/10" => ip.strip_prefix("100.").and_then(|r| r.split('.').next()).and_then(|o| o.parse::<u8>().ok()).is_some_and(|o| (64..=127).contains(&o)),
        "fc00::/7" => ip.starts_with("fc") || ip.starts_with("fd"),
        _ => false,
    };
    for range in ["10.0.0.0/8", "172.16.0.0/12", "100.64.0.0/10", "fc00::/7"] {
        if !own.iter().any(|ip| in_range(ip, range)) {
            out.push(range.to_string());
        }
    }
    out.sort();
    out.dedup();
    out
}

/// Ports the owner allowed agents to reach on this machine (App settings → sandboxPorts), without forge's own.
pub fn allowed_ports(settings: &serde_json::Value) -> Vec<u16> {
    let forge = forge_ports();
    settings["sandboxPorts"].as_array().map(|a| a.iter().filter_map(|v| v.as_u64()).filter_map(|p| u16::try_from(p).ok()).filter(|p| *p > 0 && !forge.contains(p)).collect()).unwrap_or_default()
}

#[derive(Clone, Debug, Default)]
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
    /// Ports on this machine the process may connect to: forge's tool server, and services the owner allowed in App
    /// settings (a local database). Forge's own app ports are never forwarded.
    pub host_ports: Vec<u16>,
    /// A port inside the fence the host may connect to (a dev server the verifier's browser opens).
    pub inbound_port: Option<u16>,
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

/// Toolchains and the agent runtimes' own files under $HOME. The spike on 2026-11-27 found these enough for Claude Code,
/// OpenCode, node, npm and git on this machine; the owner adds more in App settings (sandboxHome).
fn home_read(agent: bool, extra: &[String]) -> Vec<PathBuf> {
    let h = home();
    let mut list: Vec<PathBuf> = [".local/bin", ".local/lib", ".nvm", ".cargo", ".rustup", ".bun", ".deno", ".gitconfig", ".config/git", ".cache/ms-playwright", ".pyenv", ".local/share/uv"].iter().map(|p| h.join(p)).collect();
    if agent {
        list.extend([".local/share/claude", ".claude", ".claude.json", ".opencode", ".config/opencode", ".codex"].iter().map(|p| h.join(p)));
    }
    // Directories on the app's PATH that live in $HOME (a toolchain the list above does not know). Only the
    // directory itself: its parent can be a shared folder such as ~/.local.
    for dir in std::env::var("PATH").unwrap_or_default().split(':').map(PathBuf::from) {
        if dir.starts_with(&h) && dir != h {
            list.push(dir);
        }
    }
    list.extend(extra.iter().map(PathBuf::from));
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

/// Where Claude Code keeps the sessions of one working directory: the only part of ~/.claude an agent may write,
/// besides the login file it refreshes.
pub fn claude_session_dir(cwd: &Path) -> PathBuf {
    let slug: String = cwd.to_string_lossy().chars().map(|c| if c.is_ascii_alphanumeric() { c } else { '-' }).collect();
    home().join(".claude/projects").join(slug)
}

/// Agents keep their own Claude Code sessions, apart from the owner's (`~/.claude/projects` holds the owner's
/// transcripts and memory): one folder per working directory under ~/.forge, so a worker can resume its session.
fn agent_sessions(cwd: &Path) -> PathBuf {
    let slug = claude_session_dir(cwd).file_name().map(|n| n.to_string_lossy().into_owned()).unwrap_or_default();
    let dir = forge_home().join("app/agent-claude/projects").join(slug);
    let _ = std::fs::create_dir_all(&dir);
    dir
}

/// Folders Claude Code writes scripts or state into that the owner's own sessions read later (shell snapshots and
/// session environment files are sourced): every fenced run gets them empty and throwaway.
const CLAUDE_SCRATCH: [&str; 9] = ["session-env", "shell-snapshots", "sessions", "file-history", "todos", "statsig", "telemetry", "cache", "state"];

/// The owner's ~/.claude.json without its MCP servers and per-project records (they can hold keys and history).
fn agent_claude_json() -> Option<PathBuf> {
    let mut v = crate::store::read_json(&home().join(".claude.json")).ok()?;
    let obj = v.as_object_mut()?;
    obj.remove("mcpServers");
    obj.remove("projects");
    let file = forge_home().join("app/agent-claude/claude.json");
    let _ = std::fs::create_dir_all(file.parent()?);
    crate::store::write_json(&file, &v).ok()?;
    Some(file)
}

fn resolv_conf() -> PathBuf {
    let file = forge_home().join("app/sandbox/resolv.conf");
    if !file.exists() {
        let _ = std::fs::create_dir_all(file.parent().unwrap());
        let _ = std::fs::write(&file, format!("nameserver {DNS}\n"));
    }
    file
}

/// The variables an agent runtime needs to log in, copied from the app's own environment.
fn auth_env() -> Vec<(String, String)> {
    std::env::vars().filter(|(k, _)| ["ANTHROPIC_", "OPENAI_", "OPENCODE_", "CLAUDE_CODE_", "CODEX_"].iter().any(|p| k.starts_with(p))).collect()
}

/// The command that runs `program args` inside the fence: `pasta … -- bwrap … -- program args`.
pub fn wrap(program: &str, args: &[String], env: &[(String, String)], cwd: &Path, fence: &Fence, extra_home: &[String]) -> (String, Vec<String>) {
    let h = home();
    let mut p: Vec<String> = vec!["--config-net".into(), "--no-map-gw".into(), "--quiet".into(), "--dns-forward".into(), DNS.into(), "-u".into(), "none".into(), "-U".into(), "none".into()];
    p.extend(["-t".into(), fence.inbound_port.map(|x| x.to_string()).unwrap_or("none".into())]);
    let forge = forge_ports();
    let ports: Vec<String> = fence.host_ports.iter().filter(|p| !forge.contains(p)).map(|p| p.to_string()).collect();
    p.extend(["-T".into(), if ports.is_empty() { "none".into() } else { ports.join(",") }]);
    // Inside the namespace (still privileged there) the blocked routes go in first; bwrap's own user namespace then
    // drops the privilege, so nothing inside can take them out. Any failure stops the launch.
    let routes = blocked_routes().iter().map(|r| format!("ip route add blackhole {r} || exit 97")).collect::<Vec<_>>().join("; ");
    p.extend(["--".into(), "sh".into(), "-c".into(), format!("{routes}; exec \"$@\""), "fence".into(), "bwrap".into()]);
    let s = |x: &Path| x.to_string_lossy().into_owned();
    // pasta's namespace makes the process root; map it back to the owner's ids (Claude Code refuses its
    // bypass-permissions mode as root, and files it writes keep the owner as their owner).
    let me = std::fs::metadata("/proc/self").map(|m| (std::os::unix::fs::MetadataExt::uid(&m), std::os::unix::fs::MetadataExt::gid(&m))).unwrap_or((1000, 1000));
    let mut b: Vec<String> = vec!["--uid".into(), me.0.to_string(), "--gid".into(), me.1.to_string()];
    b.extend(["--unshare-user", "--unshare-pid", "--unshare-ipc", "--unshare-uts", "--unshare-cgroup", "--die-with-parent", "--ro-bind", "/", "/", "--proc", "/proc", "--dev", "/dev", "--tmpfs", "/run", "--tmpfs", "/tmp", "--tmpfs"].iter().map(|x| x.to_string()));
    b.push(s(&h));
    // DNS through pasta: bind our resolv.conf where /etc/resolv.conf points (often a link into /run).
    let target = std::fs::canonicalize("/etc/resolv.conf").unwrap_or_else(|_| PathBuf::from("/etc/resolv.conf"));
    if let Some(dir) = target.parent().filter(|d| d.starts_with("/run")) {
        b.extend(["--dir".into(), s(dir)]);
    }
    b.extend(["--ro-bind".into(), s(&resolv_conf()), s(&target)]);
    for dir in home_read(fence.agent, extra_home) {
        b.extend(["--ro-bind".into(), s(&dir), s(&dir)]);
    }
    if fence.agent && h.join(".claude").is_dir() {
        let claude = h.join(".claude");
        b.extend(["--tmpfs".into(), s(&claude.join("ssh")), "--tmpfs".into(), s(&claude.join("projects"))]);
        for d in CLAUDE_SCRATCH.iter().map(|d| claude.join(d)).filter(|d| d.is_dir()) {
            b.extend(["--tmpfs".into(), s(&d)]);
        }
        b.extend(["--bind".into(), s(&agent_sessions(cwd)), s(&claude_session_dir(cwd))]);
        if let Some(json) = agent_claude_json() {
            b.extend(["--ro-bind".into(), s(&json), s(&h.join(".claude.json"))]);
        }
        // Rewritten when Claude Code refreshes its login; a read-only copy would sign the owner out.
        for f in [claude.join(".credentials.json"), h.join(".local/share/opencode")].iter().filter(|f| f.exists()) {
            b.extend(["--bind".into(), s(f), s(f)]);
        }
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
    b.extend(["--chdir".into(), s(cwd), "--clearenv".into()]);
    let mut vars: Vec<(String, String)> = vec![
        ("HOME".into(), s(&h)),
        ("USER".into(), std::env::var("USER").unwrap_or_default()),
        ("LANG".into(), std::env::var("LANG").unwrap_or_else(|_| "C.UTF-8".into())),
        ("TERM".into(), "dumb".into()),
        ("PATH".into(), std::env::var("PATH").unwrap_or_default().split(':').filter(|d| !hidden(Path::new(d))).collect::<Vec<_>>().join(":")),
        ("npm_config_cache".into(), "/tmp/npm-cache".into()),
    ];
    if fence.agent {
        vars.extend(auth_env());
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

/// Both tools exist, and bwrap is new enough for throwaway overlays (0.10).
pub fn available() -> Result<(), String> {
    let out = std::process::Command::new("bwrap").arg("--version").output().map_err(|_| "bwrap (bubblewrap) is not installed".to_string())?;
    let version = String::from_utf8_lossy(&out.stdout);
    let minor = version.split_whitespace().last().and_then(|v| v.split('.').nth(1)).and_then(|m| m.parse::<u32>().ok()).unwrap_or(0);
    if minor < 10 {
        return Err(format!("bubblewrap is too old ({}): forge needs 0.10 or newer", version.trim()));
    }
    std::process::Command::new("pasta").arg("--version").output().map_err(|_| "pasta (passt) is not installed".to_string())?;
    Ok(())
}

/// Git-ignored env files of a repository: no agent but a worker (and a verifier) may read them.
pub fn env_files(repo: &Path) -> Vec<PathBuf> {
    let listed = crate::store::git(repo, &["ls-files", "--others", "--ignored", "--exclude-standard", "--", "*.env", "*.env.*", "**/.env", "**/.env.*", ".env", ".env.*"]).unwrap_or_default();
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
        let (prog, args) = wrap("sh", &["-c".into(), "true".into()], &[("FORGE_X".into(), "1".into())], dir.path(), &fence, &[]);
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
        assert!(pair(&wrap("true", &[], &[], dir.path(), &with_port, &[]).1, "-T", "4999,5432"), "forge's own port is dropped");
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
        let routes = blocked_routes();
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
        let args: Vec<String> = ["-p", "Reply with the single word ok", "--model", "claude-haiku-5-5", "--output-format", "json", "--strict-mcp-config"].iter().map(|s| s.to_string()).collect();
        let (prog, wrapped) = wrap("claude", &args, &[], dir.path(), &fence, &[]);
        let out = std::process::Command::new(prog).args(wrapped).current_dir(dir.path()).stdin(std::process::Stdio::null()).output().unwrap();
        let text = String::from_utf8_lossy(&out.stdout);
        assert!(text.contains("\"result\":\"ok\"") || text.to_lowercase().contains("\"result\":\"ok"), "{text}\n{}", String::from_utf8_lossy(&out.stderr));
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
        let (prog, args) = wrap("sh", &["-c".into(), script.into()], &[], cwd, fence, &[]);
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
             echo x >> {h}/.claude/settings.json 2>/dev/null && echo WROTE-SETTINGS; true",
            h = h.display()
        );
        let Some((_, out)) = fenced(&fence, repo.path(), &script) else { return };
        assert!(out.contains("changed"), "the agent may write in its overlay: {out}");
        assert_eq!(std::fs::read_to_string(repo.path().join("README.md")).unwrap(), "original", "and the write vanishes");
        for leak in ["REACHED-4545", "REACHED-GW", "SAW-FORGE", "SAW-SSH", "SAW-KEYRING", "SAW-RUN-USER", "WROTE-CLAUDE-JSON", "WROTE-SETTINGS"] {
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
        let (prog, args) = wrap("sh", &["-c".into(), "sleep 1; echo from-the-agent".into()], &[], dir.path(), &fence, &[]);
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
        let dir = tempfile::tempdir().unwrap();
        let marker = format!("forge-cancel-test-{}", std::process::id());
        let fence = Fence { write: vec![dir.path().to_path_buf()], ..Default::default() };
        let (prog, args) = wrap("sh", &["-c".into(), format!("exec -a {marker} sleep 600")], &[], dir.path(), &fence, &[]);
        let mut child = std::process::Command::new(prog).args(args).current_dir(dir.path()).stdin(std::process::Stdio::null()).stdout(std::process::Stdio::null()).stderr(std::process::Stdio::null()).process_group(0).spawn().unwrap();
        let running = || std::process::Command::new("pgrep").args(["-f", &marker]).output().map(|o| o.status.success()).unwrap_or(false);
        for _ in 0..50 {
            if running() {
                break;
            }
            std::thread::sleep(std::time::Duration::from_millis(100));
        }
        assert!(running(), "the fenced process started");
        // What forge's cancel and watchdog do: TERM the process group of the spawned process (KILL follows later).
        std::process::Command::new("kill").args(["-TERM", &format!("-{}", child.id())]).status().unwrap();
        let _ = child.wait();
        for _ in 0..30 {
            if !running() {
                break;
            }
            std::thread::sleep(std::time::Duration::from_millis(100));
        }
        assert!(!running(), "nothing of the fenced process is left");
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
