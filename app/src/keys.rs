//! Keys and settings only the owner has (API keys, OAuth client IDs, secrets). Agents ask for them by name; the owner
//! enters them in the app; forge writes them into the repository's git-ignored env file and every live worktree.
//! Values never enter prompts, the board, logs or git.
use crate::store::forge_home;
use anyhow::{Result, bail};
use serde::{Deserialize, Serialize};
use std::path::{Path, PathBuf};

#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct KeyRequest {
    pub name: String,
    /// The env file it belongs in, relative to the repository (".env", "mobile/.env").
    pub file: String,
    #[serde(default)]
    pub why: String,
    /// Where to get it, step by step.
    #[serde(default)]
    pub help: String,
    /// Hidden while typed and never shown again.
    #[serde(default = "yes")]
    pub secret: bool,
    pub asked: i64,
    #[serde(default)]
    pub set_at: Option<i64>,
    /// What a correct value looks like ("http://192.168.1.10:8000"), shown in the form.
    #[serde(default)]
    pub example: String,
    /// A regular expression a correct value matches; the form warns before saving anything else.
    #[serde(default)]
    pub pattern: String,
}

fn yes() -> bool {
    true
}

pub fn valid_name(name: &str) -> bool {
    !name.is_empty() && name.len() <= 80 && name.chars().next().is_some_and(|c| c.is_ascii_uppercase() || c == '_') && name.chars().all(|c| c.is_ascii_uppercase() || c.is_ascii_digit() || c == '_')
}

/// The env file must stay inside the repository, be named `.env*`, and be ignored by git (so a key is never committed).
pub fn check_file(root: &Path, file: &str) -> Result<PathBuf> {
    let file = file.trim().trim_start_matches("./");
    let base = file.rsplit('/').next().unwrap_or("");
    if file.is_empty() || file.starts_with('/') || file.split('/').any(|p| p == ".." || p.is_empty()) || !base.starts_with(".env") || base.ends_with(".example") || base.ends_with(".sample") {
        bail!("keys go into a git-ignored .env file in the repository, not {file}");
    }
    let ignored = std::process::Command::new("git").args(["check-ignore", "-q", file]).current_dir(root).status().is_ok_and(|s| s.success());
    if !ignored {
        bail!("{file} is not ignored by git, so a key written there could be committed; add it to .gitignore first");
    }
    Ok(root.join(file))
}

/// Sets `KEY=value` in an env file, replacing an existing line or appending one; other lines are kept as they are.
pub fn write_env(path: &Path, key: &str, value: &str) -> Result<()> {
    if !valid_name(key) {
        bail!("{key} is not a valid variable name (capital letters, digits and _)");
    }
    if value.contains('\n') || value.contains('\r') || value.contains('\0') {
        bail!("the value must be on one line");
    }
    let quoted = if value.is_empty() || value.chars().all(|c| c.is_ascii_alphanumeric() || "-_.:/@+=,".contains(c)) {
        value.to_string()
    } else {
        format!("\"{}\"", value.replace('\\', "\\\\").replace('"', "\\\""))
    };
    let existing = std::fs::read_to_string(path).unwrap_or_default();
    let mut found = false;
    let mut lines: Vec<String> = existing
        .lines()
        .map(|l| {
            let t = l.trim_start().trim_start_matches("export ");
            if !found && t.split_once('=').is_some_and(|(k, _)| k.trim() == key) {
                found = true;
                format!("{key}={quoted}")
            } else {
                l.to_string()
            }
        })
        .collect();
    if !found {
        lines.push(format!("{key}={quoted}"));
    }
    let new = path.exists();
    std::fs::write(path, format!("{}\n", lines.join("\n")))?;
    if !new {
        use std::os::unix::fs::PermissionsExt;
        let _ = std::fs::set_permissions(path, std::fs::Permissions::from_mode(0o600));
    }
    Ok(())
}

/// Whether a key has a non-empty value in the env file (the value itself is never returned).
pub fn is_set(path: &Path, key: &str) -> bool {
    value(path, key).is_some()
}

/// A key's non-empty value in the env file (forge's own use only: the release secret search).
pub fn value(path: &Path, key: &str) -> Option<String> {
    std::fs::read_to_string(path).unwrap_or_default().lines().find_map(|l| {
        let t = l.trim_start().trim_start_matches("export ");
        let (k, v) = t.split_once('=')?;
        let v = v.trim().trim_matches('"').trim_matches('\'');
        (k.trim() == key && !v.is_empty()).then(|| v.to_string())
    })
}

/// Writes the key into the repository's env file and the same file in every live worktree of this repository.
pub fn set(root: &Path, file: &str, key: &str, value: &str) -> Result<usize> {
    let path = check_file(root, file)?;
    write_env(&path, key, value)?;
    let rel = file.trim().trim_start_matches("./");
    let name = root.file_name().map(|n| n.to_string_lossy().into_owned()).unwrap_or_default();
    let mut copies = 0;
    for wt in std::fs::read_dir(forge_home().join("worktrees").join(name)).into_iter().flatten().flatten() {
        let target = wt.path().join(rel);
        if target.parent().is_some_and(|p| p.is_dir()) && wt.path().join(".git").exists() {
            write_env(&target, key, value)?;
            copies += 1;
        }
    }
    Ok(copies)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn keys_land_only_in_ignored_env_files() {
        let dir = tempfile::tempdir().unwrap();
        let root = dir.path();
        assert!(std::process::Command::new("git").args(["init", "-q"]).current_dir(root).status().unwrap().success());
        std::fs::write(root.join(".gitignore"), ".env\nmobile/.env\n").unwrap();
        std::fs::create_dir(root.join("mobile")).unwrap();
        std::fs::write(root.join(".env"), "# keep me\nA=1\nGOOGLE_ID=\nB=2\n").unwrap();
        set(root, ".env", "GOOGLE_ID", "123-abc.apps.googleusercontent.com").unwrap();
        let env = std::fs::read_to_string(root.join(".env")).unwrap();
        assert_eq!(env, "# keep me\nA=1\nGOOGLE_ID=123-abc.apps.googleusercontent.com\nB=2\n");
        assert!(is_set(&root.join(".env"), "GOOGLE_ID") && !is_set(&root.join(".env"), "MISSING"));
        set(root, "mobile/.env", "SECRET", "a b\"c").unwrap();
        assert_eq!(std::fs::read_to_string(root.join("mobile/.env")).unwrap(), "SECRET=\"a b\\\"c\"\n");
        assert!(set(root, ".env.example", "X", "1").is_err(), "never the committed example");
        assert!(set(root, "config.env", "X", "1").is_err());
        assert!(set(root, "../.env", "X", "1").is_err());
        assert!(set(root, "backend/.env", "X", "1").is_err(), "not ignored, so it could be committed");
        assert!(set(root, ".env", "bad name", "1").is_err());
        assert!(set(root, ".env", "X", "two\nlines").is_err());
    }
}
