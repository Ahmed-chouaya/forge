use crate::store::{forge_home, read_json, write_json};
use anyhow::{Result, bail};
use serde_json::json;
use sha2::{Digest, Sha256};
use std::io::Read;
use std::path::PathBuf;

fn file() -> PathBuf {
    forge_home().join("app/remote.json")
}

pub fn random_hex(bytes: usize) -> String {
    let mut buf = vec![0u8; bytes];
    if std::fs::File::open("/dev/urandom").and_then(|mut f| f.read_exact(&mut buf)).is_err() {
        panic!("no randomness source");
    }
    buf.iter().map(|b| format!("{b:02x}")).collect()
}

fn hash(salt: &str, secret: &str) -> String {
    let mut h = Sha256::new();
    h.update(salt.as_bytes());
    h.update(b":");
    h.update(secret.as_bytes());
    h.finalize().iter().map(|b| format!("{b:02x}")).collect()
}

fn equal(a: &str, b: &str) -> bool {
    a.len() == b.len() && a.bytes().zip(b.bytes()).fold(0u8, |acc, (x, y)| acc | (x ^ y)) == 0
}

pub fn enabled() -> bool {
    read_json(&file()).is_ok_and(|v| v["hash"].is_string())
}

pub fn set_password(password: &str) -> Result<()> {
    if password.chars().count() < 12 {
        bail!("use at least 12 characters");
    }
    let salt = random_hex(16);
    write_json(&file(), &json!({ "salt": salt, "hash": hash(&salt, password), "sessions": [] }))?;
    restrict(&file());
    Ok(())
}

pub fn disable() -> Result<()> {
    let _ = std::fs::remove_file(file());
    Ok(())
}

/// Checks the password and returns a new session token (stored only as a hash).
pub fn login(password: &str) -> Option<String> {
    let mut v = read_json(&file()).ok()?;
    let (salt, stored) = (v["salt"].as_str()?.to_string(), v["hash"].as_str()?.to_string());
    if !equal(&hash(&salt, password), &stored) {
        return None;
    }
    let token = random_hex(32);
    let mut sessions: Vec<String> = v["sessions"].as_array().cloned().unwrap_or_default().into_iter().filter_map(|s| s.as_str().map(String::from)).collect();
    sessions.push(hash(&salt, &token));
    if sessions.len() > 20 {
        sessions.remove(0);
    }
    v["sessions"] = json!(sessions);
    write_json(&file(), &v).ok()?;
    restrict(&file());
    Some(token)
}

pub fn valid_session(cookie_header: &str) -> bool {
    let Some(token) = cookie_header.split(';').find_map(|c| c.trim().strip_prefix("forge_session=")) else { return false };
    let Ok(v) = read_json(&file()) else { return false };
    let Some(salt) = v["salt"].as_str() else { return false };
    let h = hash(salt, token);
    v["sessions"].as_array().is_some_and(|list| list.iter().any(|s| s.as_str().is_some_and(|s| equal(s, &h))))
}

fn restrict(path: &PathBuf) {
    use std::os::unix::fs::PermissionsExt;
    let _ = std::fs::set_permissions(path, std::fs::Permissions::from_mode(0o600));
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn password_sessions_round_trip() {
        let _env = crate::store::ENV_LOCK.lock().unwrap_or_else(|e| e.into_inner());
        let home = tempfile::tempdir().unwrap();
        unsafe { std::env::set_var("FORGE_HOME", home.path()) };
        assert!(set_password("short").is_err());
        set_password("correct horse battery").unwrap();
        assert!(enabled());
        let stored = std::fs::read_to_string(file()).unwrap();
        assert!(!stored.contains("correct horse"), "the password is never stored");
        assert!(login("wrong password!!").is_none());
        let token = login("correct horse battery").unwrap();
        assert!(!std::fs::read_to_string(file()).unwrap().contains(&token), "session tokens are stored hashed");
        assert!(valid_session(&format!("other=1; forge_session={token}")));
        assert!(!valid_session("forge_session=nope"));
        assert!(!valid_session(""));
        disable().unwrap();
        assert!(!valid_session(&format!("forge_session={token}")));
    }
}
