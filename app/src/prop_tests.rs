//! Property tests for the tool server's decision code (`tools`): the agent allowlist, the path resolver and the
//! proposal hash. The allowlist is copied here on purpose: changing what agents may do must change this file too.

use crate::tools::{allowed, base_hash, check_request, resolve_path, Caller};
use proptest::prelude::*;
use proptest::test_runner::{Config, TestRunner};
use serde_json::{json, Map, Value};

/// Every (method, pattern) the router in main.rs serves.
const ROUTES: &[(&str, &str)] = &[
    ("POST", "/api/remote/pair"), ("DELETE", "/api/remote/pair/{id}"),
    ("GET", "/api/health"), ("POST", "/api/login"), ("GET", "/api/remote"), ("PUT", "/api/remote"), ("GET", "/api/settings"), ("PUT", "/api/settings"),
    ("GET", "/api/repos"), ("POST", "/api/repos"), ("DELETE", "/api/repos/{id}"), ("GET", "/api/repos/{id}/runs"), ("GET", "/api/repos/{id}/runs/{run}"),
    ("GET", "/api/repos/{id}/evidence/{run}/{feature}/{file}"), ("GET", "/api/repos/{id}/config"), ("PUT", "/api/repos/{id}/config"), ("GET", "/api/repos/{id}/features"),
    ("PUT", "/api/repos/{id}/features"), ("GET", "/api/repos/{id}/rules"), ("PUT", "/api/repos/{id}/rules"), ("PUT", "/api/repos/{id}/gate"), ("GET", "/api/repos/{id}/debt"),
    ("GET", "/api/repos/{id}/method"), ("PUT", "/api/repos/{id}/method"), ("POST", "/api/repos/{id}/preset"), ("GET", "/api/presets"), ("GET", "/api/repos/{id}/git"),
    ("POST", "/api/repos/{id}/jobs"), ("GET", "/api/repos/{id}/schedules"), ("POST", "/api/repos/{id}/schedules"), ("GET", "/api/schedules"), ("PUT", "/api/schedules/{sid}"),
    ("DELETE", "/api/schedules/{sid}"), ("POST", "/api/schedules/{sid}/run"), ("POST", "/api/repos/{id}/mine"), ("GET", "/api/repos/{id}/rule-ideas"),
    ("POST", "/api/repos/{id}/rule-ideas/ignore"), ("GET", "/api/models"), ("POST", "/api/projects"), ("GET", "/api/repos/{id}/files/{*path}"), ("POST", "/api/uploads"),
    ("GET", "/api/uploads/{uid}/{name}"), ("GET", "/api/repos/{id}/team"), ("POST", "/api/repos/{id}/team"), ("PUT", "/api/repos/{id}/team"), ("POST", "/api/repos/{id}/team/meeting"),
    ("POST", "/api/repos/{id}/team/chat"), ("POST", "/api/repos/{id}/team/keys/{name}"), ("POST", "/api/repos/{id}/team/decisions/{did}"), ("POST", "/api/repos/{id}/team/tasks/{tid}"),
    ("GET", "/api/chats"), ("POST", "/api/chats"), ("GET", "/api/chats/{tid}"), ("PUT", "/api/chats/{tid}"), ("POST", "/api/chats/{tid}/messages"), ("POST", "/api/chats/{tid}/act"),
    ("GET", "/api/repos/{id}/backlog"), ("POST", "/api/repos/{id}/backlog"), ("POST", "/api/proposals/{card}"), ("GET", "/api/stop-all"), ("POST", "/api/stop-all"), ("POST", "/api/start-all"),
    ("GET", "/api/jobs"), ("GET", "/api/jobs/{id}"), ("POST", "/api/jobs/{id}/cancel"), ("POST", "/api/jobs/{id}/review"), ("GET", "/api/jobs/{id}/diff"),
    ("GET", "/api/company"), ("PUT", "/api/company"),
];

const AGENT_READS: &[&str] = &[
    "/api/repos", "/api/repos/{id}/runs", "/api/repos/{id}/runs/{run}", "/api/repos/{id}/config", "/api/repos/{id}/features", "/api/repos/{id}/rules", "/api/repos/{id}/debt",
    "/api/repos/{id}/method", "/api/repos/{id}/git", "/api/repos/{id}/schedules", "/api/repos/{id}/team", "/api/repos/{id}/backlog", "/api/repos/{id}/rule-ideas", "/api/presets",
    "/api/schedules", "/api/models", "/api/settings", "/api/jobs", "/api/jobs/{id}", "/api/jobs/{id}/diff", "/api/chats", "/api/chats/{tid}", "/api/company",
];

#[derive(Clone, Copy, Debug)]
enum Rule {
    Any,
    Only(&'static [&'static str]),
    FieldIn(&'static str, &'static [&'static str]),
}

const AGENT_WRITES: &[(&str, &str, Rule)] = &[
    ("POST", "/api/repos/{id}/team/chat", Rule::Only(&["text"])),
    ("PUT", "/api/repos/{id}/team", Rule::Only(&["running", "maxAgents"])),
    ("POST", "/api/repos/{id}/team/meeting", Rule::Any),
    ("POST", "/api/repos/{id}/team/tasks/{tid}", Rule::FieldIn("action", &["retry", "cancel"])),
    ("POST", "/api/repos/{id}/jobs", Rule::FieldIn("kind", &["check", "verify", "discover"])),
    ("POST", "/api/jobs/{id}/cancel", Rule::Any),
    ("POST", "/api/jobs/{id}/review", Rule::FieldIn("action", &["sendback"])),
    ("POST", "/api/schedules/{sid}/run", Rule::Any),
    ("POST", "/api/chats/{tid}/act", Rule::FieldIn("action", &["plan", "research", "drop"])),
    ("POST", "/api/repos/{id}/backlog", Rule::Only(&["title", "note"])),
    ("POST", "/api/projects", Rule::Only(&["name", "brief", "models", "start"])),
    ("POST", "/api/repos", Rule::Only(&["path"])),
    ("POST", "/api/repos/{id}/team", Rule::Only(&["brief", "models", "start"])),
    ("POST", "/api/repos/{id}/schedules", Rule::FieldIn("action", &["research", "lead", "github"])),
    ("PUT", "/api/schedules/{sid}", Rule::FieldIn("action", &["research", "lead", "github"])),
    ("DELETE", "/api/schedules/{sid}", Rule::Any),
];

/// What the allowlist should decide, written independently of `tools::allowed`.
fn oracle(method: &str, pattern: &str, body: &Value) -> bool {
    if method == "GET" {
        return AGENT_READS.contains(&pattern);
    }
    let Some((_, _, rule)) = AGENT_WRITES.iter().find(|(m, p, _)| *m == method && *p == pattern) else { return false };
    match rule {
        Rule::Any => true,
        Rule::Only(keys) => body.is_null() || body.as_object().is_some_and(|o| o.keys().all(|k| keys.contains(&k.as_str()))),
        Rule::FieldIn(field, values) => body.get(field).and_then(Value::as_str).is_some_and(|v| values.contains(&v)),
    }
}

fn any_json() -> impl Strategy<Value = Value> {
    let leaf = prop_oneof![
        Just(Value::Null),
        any::<bool>().prop_map(Value::from),
        any::<i64>().prop_map(Value::from),
        word().prop_map(Value::from),
    ];
    leaf.prop_recursive(3, 24, 6, |inner| {
        prop_oneof![
            prop::collection::vec(inner.clone(), 0..4).prop_map(Value::Array),
            prop::collection::vec((key(), inner), 0..5).prop_map(|kv| Value::Object(kv.into_iter().collect())),
        ]
    })
}

/// Field names and values the allowlist cares about, mixed with near misses and random text.
fn word() -> impl Strategy<Value = String> {
    prop_oneof![
        3 => prop::sample::select(vec![
            "text", "running", "maxAgents", "title", "note", "action", "kind", "brief", "autoMerge", "models", "retry", "cancel", "check", "verify", "discover",
            "sendback", "approve", "plan", "research", "drop", "agent", "Retry", "verify ", "", "__proto__",
            "name", "path", "parent", "start", "dept", "lead", "github", "briefing", "departments",
        ]).prop_map(String::from),
        1 => ".{0,12}",
    ]
}

fn key() -> impl Strategy<Value = String> {
    word()
}

fn method() -> impl Strategy<Value = String> {
    prop_oneof![
        4 => prop::sample::select(vec!["GET", "POST", "PUT", "DELETE", "PATCH", "HEAD", "OPTIONS", "get", "post"]).prop_map(String::from),
        1 => "[A-Za-z ]{0,8}",
    ]
}

fn pattern() -> impl Strategy<Value = String> {
    prop_oneof![
        6 => prop::sample::select(ROUTES.iter().map(|(_, p)| *p).collect::<Vec<_>>()).prop_map(String::from),
        1 => prop::sample::select(ROUTES.iter().map(|(_, p)| *p).collect::<Vec<_>>()).prop_map(|p| format!("{p}/")),
        1 => "/api/[a-z{}/]{0,30}",
    ]
}

/// A body built from the fields the allowlist checks, so the interesting cases come up often.
fn body() -> impl Strategy<Value = Value> {
    prop_oneof![
        2 => any_json(),
        3 => prop::collection::vec((key(), prop_oneof![word().prop_map(Value::from), any_json()]), 0..4).prop_map(|kv| Value::Object(kv.into_iter().collect())),
    ]
}

proptest! {
    #![proptest_config(Config { cases: 4000, ..Config::default() })]

    /// The allowlist decides exactly what the independent oracle decides: nothing outside it passes, every GET outside
    /// the reads is refused, Only never lets an extra key through and FieldIn never another value.
    #[test]
    fn allowed_matches_the_allowlist(m in method(), p in pattern(), b in body()) {
        prop_assert_eq!(allowed(&m, &p, &b).is_ok(), oracle(&m, &p, &b), "{} {} {}", m, p, b);
    }

    /// Each Only rule refuses any object that holds one key outside its list, whatever the other keys are.
    #[test]
    fn only_never_lets_an_extra_key_through(i in 0usize..2, extra in key(), mut b in prop::collection::btree_map(key(), any_json(), 0..4)) {
        let (m, p, keys) = [("POST", "/api/repos/{id}/team/chat", &["text"][..]), ("PUT", "/api/repos/{id}/team", &["running", "maxAgents"][..])][i];
        prop_assume!(!keys.contains(&extra.as_str()));
        b.insert(extra.clone(), Value::Null);
        let body = Value::Object(b.into_iter().collect());
        let refused = allowed(m, p, &body).unwrap_err();
        prop_assert!(refused.contains("owner-only"), "{}", refused);
    }

    /// Each FieldIn rule refuses every other value of its field, and a missing or non-string field.
    #[test]
    fn field_in_never_lets_another_value_through(i in 0usize..4, v in any_json(), rest in prop::collection::btree_map(key(), any_json(), 0..3)) {
        let (m, p, field, values) = [
            ("POST", "/api/repos/{id}/team/tasks/{tid}", "action", &["retry", "cancel"][..]),
            ("POST", "/api/repos/{id}/jobs", "kind", &["check", "verify", "discover"][..]),
            ("POST", "/api/jobs/{id}/review", "action", &["sendback"][..]),
            ("POST", "/api/chats/{tid}/act", "action", &["plan", "research", "drop"][..]),
        ][i];
        let mut o: Map<String, Value> = rest.into_iter().collect();
        o.insert(field.into(), v.clone());
        let ok = allowed(m, p, &Value::Object(o)).is_ok();
        prop_assert_eq!(ok, v.as_str().is_some_and(|s| values.contains(&s)), "{} {} {}={}", m, p, field, v);
    }

    /// A turn the owner did not start can only read; an owner turn decides exactly like the allowlist; an unmatched
    /// route never passes.
    #[test]
    fn check_request_needs_an_owner_turn_for_writes(m in method(), p in pattern(), b in body(), owner in any::<bool>(), lead in any::<bool>()) {
        let c = Caller { thread: None, owner_turn: owner, lead_repo: lead.then(|| "/r".into()) };
        let r = check_request(&c, &m, Some(&p), &b);
        if !owner && m != "GET" {
            prop_assert!(r.unwrap_err().contains("owner started"));
        } else {
            prop_assert_eq!(r.is_ok(), oracle(&m, &p, &b));
        }
        prop_assert!(check_request(&c, &m, None, &b).is_err());
    }

    /// Changing a key the proposal patches changes the hash; changing or adding any other key never does; the order
    /// the object was built in does not matter.
    #[test]
    fn base_hash_follows_only_the_patched_keys(
        obj in prop::collection::btree_map(key(), any_json(), 1..6),
        pick in prop::collection::vec(any::<bool>(), 6),
        newv in any_json(),
        other in key(),
    ) {
        let keys: Vec<String> = obj.keys().zip(&pick).filter(|(_, p)| **p).map(|(k, _)| k.clone()).collect();
        let current = Value::Object(obj.clone().into_iter().collect());
        let h = base_hash(&current, &keys);
        let reversed = Value::Object(obj.clone().into_iter().rev().collect());
        prop_assert_eq!(&h, &base_hash(&reversed, &keys));
        for k in obj.keys() {
            let mut changed = current.clone();
            changed[k] = newv.clone();
            if keys.contains(k) {
                prop_assert_eq!(h != base_hash(&changed, &keys), obj[k] != newv, "patched key {}", k);
            } else {
                prop_assert_eq!(&h, &base_hash(&changed, &keys), "unpatched key {}", k);
            }
        }
        if !keys.contains(&other) {
            let mut added = current.clone();
            added[&other] = json!("x");
            prop_assert_eq!(&h, &base_hash(&added, &keys));
        }
    }
}

/// A request without a body (forge_api sends none for a null body) passes an Only rule; a body that is not an object
/// does not. Random bodies hit these rarely, so they are checked every run.
#[test]
fn only_rules_take_an_empty_body_but_no_other_shape() {
    for (m, p) in [("POST", "/api/repos/{id}/team/chat"), ("PUT", "/api/repos/{id}/team"), ("POST", "/api/repos/{id}/backlog")] {
        assert!(allowed(m, p, &Value::Null).is_ok(), "{m} {p}");
        for b in [json!([]), json!("text"), json!(1), json!(true)] {
            assert!(allowed(m, p, &b).unwrap_err().contains("JSON object"), "{m} {p} {b}");
        }
    }
}

/// `resolve_path` against a registry with unique names, a name used twice and names that look like paths.
#[test]
fn resolve_path_never_escapes_and_never_guesses() {
    let _env = crate::store::ENV_LOCK.lock().unwrap_or_else(|e| e.into_inner());
    let home = tempfile::tempdir().unwrap();
    unsafe { std::env::set_var("FORGE_HOME", home.path()) };
    let names = ["alpha", "beta", "dup", "dup", "a.b", "x%2e"];
    let repos: Vec<String> = names.iter().enumerate().map(|(i, n)| home.path().join(i.to_string()).join(n).to_string_lossy().into_owned()).collect();
    crate::store::set_repos(&repos).unwrap();
    let unique = |n: &str| names.iter().filter(|x| **x == n).count() == 1;

    let segment = prop_oneof![
        3 => prop::sample::select(vec!["alpha", "beta", "dup", "a.b", "x%2e", "..", ".", "%2e%2e", "0", "3", "007", "-1", "+1", "1e3", "", "alpha%2Fbeta", "ALPHA", " alpha"]).prop_map(String::from),
        1 => "[0-9]{1,4}",
        1 => "[a-z.%/]{0,8}",
    ];
    let tail = prop_oneof![Just(String::new()), "(/[a-z.%{}]{0,8}){1,3}"];
    let input = prop_oneof![
        4 => (segment, tail).prop_map(|(s, t)| format!("/api/repos/{s}{t}")),
        1 => "/api/[a-z/.]{0,20}",
        1 => ".{0,20}",
    ];
    let mut runner = TestRunner::new(Config { cases: 3000, ..Config::default() });
    runner
        .run(&input, |path| {
            let r = resolve_path(&path);
            let Some(rest) = path.strip_prefix("/api/repos/") else {
                prop_assert_eq!(r, Ok(path.clone()), "paths outside /api/repos/ are left as they are");
                return Ok(());
            };
            let (name, tail) = rest.split_once('/').map_or((rest, None), |(n, t)| (n, Some(t)));
            if name.parse::<usize>().is_ok() {
                prop_assert!(r.unwrap_err().contains("folder name"), "numbers are not names: {}", path);
                return Ok(());
            }
            match r {
                Ok(out) => {
                    prop_assert!(unique(name), "{} resolved although {} is not exactly one registered name", path, name);
                    let i = names.iter().position(|n| *n == name).unwrap();
                    let expected = match tail {
                        Some(t) if !t.is_empty() => format!("/api/repos/{i}/{t}"),
                        _ => format!("/api/repos/{i}"),
                    };
                    prop_assert_eq!(out, expected, "only the name changes, the rest stays literal");
                }
                Err(e) => prop_assert!(!unique(name), "{} refused although {} is registered once: {}", path, name, e),
            }
            Ok(())
        })
        .unwrap();
}
