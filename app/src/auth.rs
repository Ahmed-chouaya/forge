use crate::store::{forge_home, now_secs, read_json, write_private};
use anyhow::{Result, anyhow, bail};
use argon2::{Argon2, PasswordHash, PasswordHasher, PasswordVerifier, password_hash::SaltString};
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use sha2::{Digest, Sha256};
use std::{path::PathBuf, sync::Mutex};

const TTL: i64 = 30 * 86400;
struct Invitation {
    id: String,
    host: String,
    digest: String,
    expires: std::time::Instant,
}

static LOCK: Mutex<Option<Invitation>> = Mutex::new(None);
static SETUP: tokio::sync::Mutex<()> = tokio::sync::Mutex::const_new(());
const PROXY: &str = "http://127.0.0.1:4547";

#[derive(Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct Device {
    id: String,
    label: String,
    created: i64,
    last_seen: i64,
    digest: String,
    subscription: Option<Value>,
    #[serde(default)]
    pairing_id: Option<String>,
}

#[derive(Serialize, Deserialize)]
struct Access {
    hash: String,
    host: Option<String>,
    devices: Vec<Device>,
}

fn file() -> PathBuf {
    forge_home().join("app/remote.json")
}

pub fn random_hex(bytes: usize) -> String {
    let mut buf = vec![0u8; bytes];
    getrandom::fill(&mut buf).expect("no randomness source");
    buf.iter().map(|b| format!("{b:02x}")).collect()
}

fn load() -> Option<Access> {
    let mut access: Access = serde_json::from_value(read_json(&file()).ok()?).ok()?;
    let hash = PasswordHash::new(&access.hash).ok()?;
    if hash.algorithm.as_str() != "argon2id"
        || hash.version != Some(19)
        || hash.salt?.as_str().len() != 43
        || hash.hash?.len() != 32
        || hash.params.to_string() != "m=19456,t=2,p=1"
    {
        return None;
    }
    if let Some(host) = &access.host {
        if !valid_name(host.strip_suffix(":8443")?) {
            return None;
        }
    } else if !access.devices.is_empty() {
        return None;
    }
    let hex = |s: &str, n| s.len() == n && s.bytes().all(|b| b.is_ascii_hexdigit());
    if access.devices.len() > 20 {
        return None;
    }
    for (i, d) in access.devices.iter().enumerate() {
        if !hex(&d.id, 16)
            || !hex(&d.digest, 64)
            || d.pairing_id.as_ref().is_some_and(|id| !hex(id, 16))
            || d.created <= 0
            || d.last_seen < d.created
            || d.label.is_empty()
            || d.label.len() > 96
            || d.label.chars().any(char::is_control)
            || d.subscription.as_ref().is_some_and(|s| crate::push::validate(s).is_err())
            || access.devices[..i].iter().any(|other| other.id == d.id || other.digest == d.digest)
        {
            return None;
        }
    }
    let cutoff = now_secs() - TTL;
    access.devices.retain(|d| if d.pairing_id.is_some() { d.last_seen > cutoff } else { d.created > cutoff });
    Some(access)
}

fn save(access: &Access) -> Result<()> {
    write_private(&file(), &json!(access))
}

pub fn enabled() -> bool {
    load().is_some()
}
pub fn host() -> Option<String> {
    load()?.host
}

pub fn status() -> Value {
    let pending = LOCK.lock().unwrap();
    let pairing_id = pending.as_ref().filter(|p| p.expires > std::time::Instant::now()).map(|p| &p.id);
    let access = load();
    let devices: Vec<_> = access
        .iter()
        .flat_map(|a| &a.devices)
        .map(|d| json!({"id":d.id,"pairingId":d.pairing_id,"label":d.label,"lastSeen":d.last_seen,"alerts":d.subscription.is_some()}))
        .collect();
    json!({"local":true,"pairingId":pairing_id,"enabled":access.is_some(),"devices":devices,"url":access.and_then(|a|a.host).map(|h|format!("https://{h}"))})
}

pub fn set_password(password: &str) -> Result<()> {
    if password.chars().count() < 12 || password.len() > 1024 {
        bail!("use at least 12 characters and at most 1024 bytes")
    }
    let salt = SaltString::encode_b64(random_hex(16).as_bytes()).map_err(|_| anyhow!("could not generate password salt"))?;
    let hash = Argon2::default().hash_password(password.as_bytes(), &salt).map_err(|_| anyhow!("could not hash password"))?.to_string();
    let mut pending = LOCK.lock().unwrap();
    *pending = None;
    save(&Access { hash, host: host(), devices: vec![] })
}

pub fn disable() -> Result<()> {
    let mut pending = LOCK.lock().unwrap();
    *pending = None;
    if file().try_exists()? {
        std::fs::remove_file(file())?;
    }
    Ok(())
}

pub fn login(password: &str, label: &str, authority: &str) -> Option<String> {
    if password.len() > 1024 {
        return None;
    }
    let before = load()?;
    let hash = PasswordHash::new(&before.hash).ok()?;
    Argon2::default().verify_password(password.as_bytes(), &hash).ok()?;
    let _lock = LOCK.lock().unwrap();
    let state = load()?;
    if state.hash != before.hash || state.host.as_deref() != Some(authority) {
        return None;
    }
    add_device(state, label, None)
}

pub async fn invite() -> Result<Value> {
    let _setup = SETUP.lock().await;
    let before = load().ok_or_else(|| anyhow!("Remote access is off."))?;
    let host = before.host.as_deref().ok_or_else(|| anyhow!("Set up Tailscale first."))?;
    if !crate::runtime::test_runtime() {
        let current = authority(&serde_json::from_slice(&tailscale(&["status", "--json"]).await?)?)?;
        if current != host || !mapped(host).await? {
            bail!("Verify your Tailscale link before pairing.")
        }
    }
    issue(&before.hash, host)
}

fn issue(hash: &str, host: &str) -> Result<Value> {
    let mut pending = LOCK.lock().unwrap();
    let state = load().filter(|a| a.hash == hash && a.host.as_deref() == Some(host))
        .ok_or_else(|| anyhow!("Remote access changed. Try again."))?;
    if state.devices.len() >= 20 {
        bail!("Remove an old device before pairing another.")
    }
    let secret = random_hex(32);
    let id = random_hex(8);
    *pending = Some(Invitation {
        id: id.clone(), host: host.into(), digest: format!("{:x}", Sha256::digest(secret.as_bytes())),
        expires: std::time::Instant::now() + std::time::Duration::from_secs(120),
    });
    Ok(json!({"id":id, "url":format!("https://{host}/#pair={secret}")}))
}

pub fn cancel_invite(id: &str) {
    let mut pending = LOCK.lock().unwrap();
    if pending.as_ref().is_some_and(|p| p.id == id) {
        *pending = None;
    }
}

pub fn pair(secret: &str, label: &str, authority: &str) -> Option<String> {
    if secret.len() != 64 {
        return None;
    }
    let mut pending = LOCK.lock().unwrap();
    let invitation = pending.as_ref()?;
    if invitation.host != authority || invitation.expires <= std::time::Instant::now()
        || invitation.digest != format!("{:x}", Sha256::digest(secret.as_bytes())) {
        return None;
    }
    let id = pending.take()?.id;
    let state = load()?;
    if state.host.as_deref() != Some(authority) || state.devices.len() >= 20 {
        return None;
    }
    add_device(state, label, Some(id))
}

fn add_device(mut state: Access, label: &str, pairing_id: Option<String>) -> Option<String> {
    let token = random_hex(32);
    let label: String = label.chars().filter(|c| c.is_ascii_graphic()).take(96).collect();
    let label = if label.is_empty() { "Unlabelled device".into() } else { label };
    let now = now_secs();
    state.devices.push(Device {
        id: random_hex(8),
        label,
        created: now,
        last_seen: now,
        digest: format!("{:x}", Sha256::digest(token.as_bytes())),
        subscription: None,
        pairing_id,
    });
    state.devices.drain(..state.devices.len().saturating_sub(20));
    save(&state).ok()?;
    Some(token)
}

#[derive(Clone)]
pub struct Session(pub String);

pub fn authenticate(header: &str, authority: &str) -> Option<Session> {
    let token = header.strip_prefix("Bearer ")?;
    if token.len() != 64 {
        return None;
    }
    let digest = format!("{:x}", Sha256::digest(token.as_bytes()));
    let _lock = LOCK.lock().unwrap();
    let mut state = load()?;
    if state.host.as_deref() != Some(authority) {
        return None;
    }
    let device = state.devices.iter_mut().find(|d| d.digest == digest)?;
    let session = Session(device.id.clone());
    let now = now_secs();
    if now - device.last_seen >= 60 {
        device.last_seen = now;
        let _ = save(&state);
    }
    Some(session)
}

pub fn remove(id: &str) -> Result<()> {
    let _lock = LOCK.lock().unwrap();
    let mut state = load().ok_or_else(|| anyhow!("remote access is off"))?;
    state.devices.retain(|d| d.id != id);
    save(&state)
}

pub fn subscription(session: &Session) -> Option<Option<Value>> {
    load()?.devices.into_iter().find(|d| d.id == session.0).map(|d| d.subscription)
}

pub fn subscriptions() -> Vec<(Session, Value)> {
    load().into_iter().flat_map(|a| a.devices).filter_map(|d| Some((Session(d.id), d.subscription?))).collect()
}

pub fn subscribe(session: &Session, value: Option<Value>, expected: Option<&Value>) -> Result<()> {
    let _lock = LOCK.lock().unwrap();
    let mut state = load().ok_or_else(|| anyhow!("remote access is off"))?;
    let d = state.devices.iter_mut().find(|d| d.id == session.0).ok_or_else(|| anyhow!("login required"))?;
    if expected.is_some() && d.subscription.as_ref() != expected {
        return Ok(());
    }
    d.subscription = value;
    save(&state)
}

fn valid_name(name: &str) -> bool {
    name.ends_with(".ts.net")
        && name.split('.').count() == 4
        && name.split('.').all(|part| {
            (1..=63).contains(&part.len())
                && !part.starts_with('-')
                && !part.ends_with('-')
                && part.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'-')
        })
}

fn authority(status: &Value) -> Result<String> {
    let name = status["Self"]["DNSName"].as_str().unwrap_or("").trim_end_matches('.').to_ascii_lowercase();
    if status["BackendState"] != "Running" || !valid_name(&name) {
        bail!("Sign in to Tailscale and enable MagicDNS and HTTPS first.")
    }
    Ok(format!("{name}:8443"))
}

fn mapping(config: &Value, host: &str) -> Result<bool> {
    let invalid = || anyhow!("Cannot read the Tailscale Serve configuration.");
    if !config.is_object() {
        return Err(invalid());
    }
    for key in ["TCP", "Web", "AllowFunnel", "Foreground"] {
        if !config[key].is_null() && !config[key].is_object() {
            return Err(invalid());
        }
    }
    for session in config["Foreground"].as_object().into_iter().flat_map(|m| m.values()) {
        if mapping(session, host)? {
            bail!("Tailscale port 8443 is already in use by a foreground service.")
        }
    }
    let at_port = |name: &str| name.ends_with(":8443");
    if config["AllowFunnel"].as_object().is_some_and(|m| m.iter().any(|(k, v)| at_port(k) && v != false)) {
        bail!("Turn off Funnel on port 8443. Forge requires private Tailscale Serve.")
    }
    let count = config["Web"].as_object().map_or(0, |m| m.keys().filter(|k| at_port(k)).count());
    if config["TCP"].get("8443").is_none() && count == 0 {
        return Ok(false);
    }
    if count == 1 && config["TCP"]["8443"] == json!({"HTTPS":true}) && config["Web"][host] == json!({"Handlers":{"/":{"Proxy":PROXY}}}) {
        return Ok(true);
    }
    bail!("Tailscale port 8443 is in use. Forge left that service unchanged.")
}

async fn tailscale(args: &[&str]) -> Result<Vec<u8>> {
    let mut cmd = tokio::process::Command::new("tailscale");
    cmd.args(args).kill_on_drop(true).stdin(std::process::Stdio::null());
    let output = tokio::time::timeout(std::time::Duration::from_secs(15), cmd.output())
        .await
        .map_err(|_| anyhow!("Tailscale timed out. Check HTTPS and Serve in Tailscale."))?
        .map_err(|_| anyhow!("Install Tailscale on the Forge machine first."))?;
    if !output.status.success() {
        bail!("Tailscale could not complete setup. Check sign-in, HTTPS and Serve permission.")
    }
    Ok(output.stdout)
}

async fn mapped(host: &str) -> Result<bool> {
    let bytes = tailscale(&["serve", "status", "--json"]).await?;
    mapping(&serde_json::from_slice(&bytes)?, host)
}

pub async fn setup() -> Result<()> {
    let _setup = SETUP.lock().await;
    if crate::runtime::test_runtime() {
        bail!("Tailscale setup is disabled during tests")
    }
    let before = load().ok_or_else(|| anyhow!("Set a password first."))?;
    let host = authority(&serde_json::from_slice(&tailscale(&["status", "--json"]).await?)?)?;
    if !mapped(&host).await? {
        tailscale(&["serve", "--bg", "--https=8443", PROXY]).await?;
        if !mapped(&host).await? {
            bail!("Tailscale did not confirm Forge on 8443. Check tailscale serve status.")
        }
    }
    link(&before.hash, &host)
}

fn link(hash: &str, host: &str) -> Result<()> {
    let mut pending = LOCK.lock().unwrap();
    let mut state = load()
        .filter(|a| a.hash == hash)
        .ok_or_else(|| anyhow!("Remote access changed during setup. Check tailscale serve status before trying again."))?;
    if state.host.as_deref() != Some(host) {
        *pending = None;
        state.devices.clear();
    }
    state.host = Some(host.into());
    save(&state)
}

pub fn test_proxy() -> Result<()> {
    if !crate::runtime::test_runtime() {
        bail!("test runtime only")
    }
    let state = load().ok_or_else(|| anyhow!("Set a password first."))?;
    link(&state.hash, "forge.example.ts.net:8443")
}

#[cfg(test)]
pub fn test_link(host: &str) {
    link(&load().unwrap().hash, host).unwrap()
}

#[cfg(test)]
mod tests {
    use super::*;
    const HOST: &str = "forge.example.ts.net:8443";
    #[test]
    fn preserves_other_services_and_rejects_funnel_or_a_busy_target() {
        assert_eq!(authority(&json!({"BackendState":"Running","Self":{"DNSName":"forge.example.ts.net."}})).unwrap(), HOST);
        assert!(authority(&json!({"BackendState":"Running","Self":{"DNSName":"forge.example.ts.net.other."}})).is_err());
        let mut config = json!({"TCP":{"443":{"HTTPS":true}},"Web":{"forge.example.ts.net:443":{}}});
        assert!(!mapping(&config, HOST).unwrap());
        for other in [json!({"TCP":{"8443":{"HTTPS":true}}}), json!({"Web":{HOST:{}}}), json!({"AllowFunnel":{HOST:true}})] {
            assert!(mapping(&json!({"Foreground":{"session":other}}), HOST).is_err());
        }
        assert!(mapping(&json!({"TCP":[]}), HOST).is_err());
        config["TCP"]["8443"] = json!({"HTTPS":true});
        assert!(mapping(&config, HOST).is_err());
        config["Web"][HOST] = json!({"Handlers":{"/":{"Proxy":PROXY}}});
        assert!(mapping(&config, HOST).unwrap());
        let mut conflict = config.clone();
        conflict["Web"]["other.example.ts.net:8443"] = json!({});
        assert!(mapping(&conflict, HOST).is_err());
        config["Foreground"]["session"] = config.clone();
        assert!(mapping(&config, HOST).is_err());
        config["Foreground"] = json!({});
        config["AllowFunnel"][HOST] = json!(true);
        assert!(mapping(&config, HOST).is_err());
    }

    #[test]
    fn rotation_removal_expiry_and_disable_invalidate_devices() {
        use std::os::unix::fs::PermissionsExt;
        let _env = crate::store::ENV_LOCK.lock().unwrap_or_else(|e| e.into_inner());
        let home = tempfile::tempdir().unwrap();
        unsafe { std::env::set_var("FORGE_HOME", home.path()) };
        write_private(&file(), &json!({"salt":"x","hash":"legacy","sessions":["y"]})).unwrap();
        assert!(!enabled());
        let password = "correct horse battery";
        assert!(set_password("short").is_err());
        set_password(password).unwrap();
        test_link(HOST);
        assert!(login("wrong", "label", HOST).is_none());
        let token = login(password, "name", HOST).unwrap();
        let raw = std::fs::read_to_string(file()).unwrap();
        assert!(raw.contains("$argon2id$") && !raw.contains(&token) && !raw.contains(password));
        assert_eq!(file().metadata().unwrap().permissions().mode() & 0o777, 0o600);
        let session = authenticate(&format!("Bearer {token}"), HOST).unwrap();
        for (key, value) in [("hash", "$argon2id$v=19"), ("host", "example.com:8443")] {
            let mut invalid: Value = serde_json::from_str(&raw).unwrap();
            invalid[key] = json!(value);
            write_private(&file(), &invalid).unwrap();
            assert!(!enabled());
        }
        let mut invalid: Value = serde_json::from_str(&raw).unwrap();
        invalid["devices"][0]["id"] = json!("invalid");
        write_private(&file(), &invalid).unwrap();
        assert!(!enabled());
        write_private(&file(), &serde_json::from_str(&raw).unwrap()).unwrap();
        subscribe(&session, Some(json!({"endpoint":"https://web.push.apple.com/test","keys":{"p256dh":"A".repeat(87),"auth":"B".repeat(22)}})), None)
            .unwrap();
        subscribe(&session, None, Some(&json!("stale"))).unwrap();
        assert_eq!(subscriptions().len(), 1);
        remove(&session.0).unwrap();
        assert!(subscriptions().is_empty() && authenticate(&format!("Bearer {token}"), HOST).is_none());
        login(password, "label", HOST).unwrap();
        let mut state = load().unwrap();
        state.devices[0].created -= TTL;
        save(&state).unwrap();
        assert_eq!(status()["devices"], json!([]));
        login(password, "label", HOST).unwrap();
        set_password("a different password").unwrap();
        assert!(link(&state.hash, HOST).is_err());
        assert_eq!(host().as_deref(), Some(HOST));
        assert_eq!(status()["devices"], json!([]));
        disable().unwrap();
        assert!(!enabled());
    }

    #[test]
    fn pairing_is_single_use_revocable_and_bound_to_the_verified_computer() {
        let _env = crate::store::ENV_LOCK.lock().unwrap_or_else(|e| e.into_inner());
        let home = tempfile::tempdir().unwrap();
        unsafe { std::env::set_var("FORGE_HOME", home.path()) };
        set_password("first password").unwrap();
        test_link(HOST);
        let invite = || {
            let code = issue(&load().unwrap().hash, HOST).unwrap();
            let secret = code["url"].as_str().unwrap().split_once("#pair=").unwrap().1.to_string();
            assert!(!status().to_string().contains(&secret));
            (code["id"].as_str().unwrap().to_string(), secret)
        };
        let (old, first) = invite();
        let (id, second) = invite();
        cancel_invite(&old);
        assert_eq!(status()["pairingId"], id);
        assert!(pair(&first, "phone", HOST).is_none());
        assert!(pair(&second, "phone", "other.example.ts.net:8443").is_none());
        cancel_invite(&id);
        assert!(pair(&second, "phone", HOST).is_none());
        let (_, expired) = invite();
        LOCK.lock().unwrap().as_mut().unwrap().expires = std::time::Instant::now();
        assert!(pair(&expired, "phone", HOST).is_none());
        let (id, code) = invite();
        let token = std::thread::scope(|s| {
            let a = s.spawn(|| pair(&code, "one", HOST));
            let b = s.spawn(|| pair(&code, "two", HOST));
            a.join().unwrap().xor(b.join().unwrap()).unwrap()
        });
        assert!(pair(&code, "replay", HOST).is_none());
        let mut state = load().unwrap();
        assert_eq!(state.devices.len(), 1);
        assert_eq!(status()["devices"][0]["pairingId"], id);
        state.devices[0].created -= TTL + 10;
        save(&state).unwrap();
        let bearer = format!("Bearer {token}");
        let session = authenticate(&bearer, HOST).unwrap();
        remove(&session.0).unwrap();
        assert!(authenticate(&bearer, HOST).is_none());
        state.devices[0].last_seen -= TTL;
        save(&state).unwrap();
        assert!(authenticate(&bearer, HOST).is_none());
        let (_, stale) = invite();
        set_password("second password").unwrap();
        assert!(pair(&stale, "phone", HOST).is_none());
        let (_, stale) = invite();
        test_link("other.example.ts.net:8443");
        test_link(HOST);
        assert!(pair(&stale, "phone", HOST).is_none());
        let (_, stale) = invite();
        disable().unwrap();
        assert!(pair(&stale, "phone", HOST).is_none());
    }
}
