use std::{
    env, fs, io,
    path::{Path, PathBuf},
    process::Command,
};
use tauri::{
    Manager, Url, WebviewUrl, WebviewWindowBuilder, WindowEvent,
    menu::{CheckMenuItem, Menu, MenuItem},
    tray::TrayIconBuilder,
};

fn engine(address: &str) -> Result<Url, &'static str> {
    let error = "Use a local HTTP address or the private https://machine.tailnet.ts.net:8443 address from Forge settings.";
    let url = Url::parse(address).map_err(|_| error)?;
    let host = url.host_str().ok_or(error)?;
    let local = url.scheme() == "http"
        && matches!(host, "127.0.0.1" | "localhost" | "[::1]")
        && url.port() != Some(4547);
    let remote = url.scheme() == "https"
        && host.ends_with(".ts.net")
        && host.split('.').count() == 4
        && url.port() == Some(8443);
    if !(local || remote)
        || url.path() != "/"
        || url.query().is_some()
        || url.fragment().is_some()
        || !url.username().is_empty()
        || url.password().is_some()
        || host.split('.').any(str::is_empty)
    {
        return Err(error);
    }
    Ok(url)
}

#[cfg(target_os = "linux")]
fn autostart_path() -> PathBuf {
    env::var_os("XDG_CONFIG_HOME")
        .filter(|s| Path::new(s).is_absolute())
        .map(PathBuf::from)
        .unwrap_or_else(|| PathBuf::from(env::var_os("HOME").unwrap()).join(".config"))
        .join("autostart/forge-desktop.desktop")
}

#[cfg(any(target_os = "linux", test))]
fn autostart(file: &Path, enabled: bool, executable: &Path, url: &Url) -> io::Result<()> {
    if !enabled {
        return match fs::remove_file(file) {
            Err(e) if e.kind() == io::ErrorKind::NotFound => Ok(()),
            result => result,
        };
    }
    let bin = executable
        .to_str()
        .filter(|b| !b.contains(['\n', '\r', '"', '$', '`', '%', '\\']))
        .ok_or(io::ErrorKind::InvalidInput)?;
    fs::create_dir_all(file.parent().unwrap())?;
    let entry = format!(
        "[Desktop Entry]\nType=Application\nName=Forge\nExec=\"{bin}\" {url}\nTerminal=false\n"
    );
    let tmp = file.with_extension(format!("{}.tmp", std::process::id()));
    use std::io::Write;
    let mut out = fs::OpenOptions::new()
        .write(true)
        .create_new(true)
        .open(&tmp)?;
    out.write_all(entry.as_bytes())
        .and_then(|_| fs::rename(&tmp, file))
        .inspect_err(|_| {
            let _ = fs::remove_file(&tmp);
        })
}

fn title_message(title: &str) -> Option<(u32, Option<&'static str>)> {
    let (count, kind) = title.strip_prefix("Forge|")?.split_once('|')?;
    let alert = match kind {
        "count" => None,
        "decision" => Some("Forge needs you"),
        "briefing" => Some("Your briefing is ready"),
        "failure" => Some("A Forge run failed"),
        _ => return None,
    };
    Some((count.parse().ok()?, alert))
}

fn tray_host() -> bool {
    if !cfg!(target_os = "linux") { return true; }
    Command::new("gdbus")
        .args([
            "call",
            "--session",
            "--timeout",
            "1",
            "--dest",
            "org.kde.StatusNotifierWatcher",
            "--object-path",
            "/StatusNotifierWatcher",
            "--method",
            "org.freedesktop.DBus.Properties.Get",
            "org.kde.StatusNotifierWatcher",
            "IsStatusNotifierHostRegistered",
        ])
        .output()
        .is_ok_and(|out| {
            out.status.success() && String::from_utf8_lossy(&out.stdout).contains("<true>")
        })
}

fn has_indicator() -> bool {
    if !cfg!(target_os = "linux") { return true; }
    Command::new("ldconfig")
        .arg("-p")
        .output()
        .is_ok_and(|out| {
            let libs = String::from_utf8_lossy(&out.stdout);
            libs.contains("libayatana-appindicator3.so.1 ")
                || libs.contains("libappindicator3.so.1 ")
        })
}

fn media(url: &Url, base: &Url) -> bool {
    if url.origin() != base.origin() || !url.username().is_empty() || url.password().is_some() {
        return false;
    }
    let parts = url.path().split('/').collect::<Vec<_>>();
    match parts.as_slice() {
        ["", "api", "uploads", _, _] => true,
        ["", "api", "repos", id, "files" | "evidence", _, ..] => id.parse::<usize>().is_ok(),
        _ => false,
    }
}

fn main() {
    let url = engine(
        &env::args()
            .nth(1)
            .unwrap_or_else(|| "http://127.0.0.1:4545".into()),
    )
    .unwrap_or_else(|e| {
        eprintln!("{e}");
        std::process::exit(2)
    });
    tauri::Builder::default()
        .setup(move |app| {
            let exe = env::current_exe()?;
            #[cfg(target_os = "linux")]
            let auto = autostart_path();
            #[cfg(target_os = "linux")]
            let enabled = auto.exists();
            #[cfg(not(target_os = "linux"))]
            let auto = auto_launch::AutoLaunchBuilder::new()
                .set_app_name("Forge")
                .set_app_path(exe.to_str().ok_or_else(|| io::Error::from(io::ErrorKind::InvalidInput))?)
                .set_args(&[url.as_str()])
                .build()?;
            #[cfg(not(target_os = "linux"))]
            let enabled = auto.is_enabled().unwrap_or(false);
            let show = MenuItem::with_id(app, "show", "Show Forge", true, None::<&str>)?;
            let inbox = MenuItem::with_id(app, "inbox", "Needs you", true, None::<&str>)?;
            let reload = MenuItem::with_id(app, "reload", "Reload", true, None::<&str>)?;
            let login = CheckMenuItem::with_id(
                app,
                "login",
                "Start at login",
                true,
                enabled,
                None::<&str>,
            )?;
            let quit = MenuItem::with_id(app, "quit", "Quit Forge desktop", true, None::<&str>)?;
            let menu = Menu::with_items(app, &[&show, &inbox, &reload, &login, &quit])?;
            let origin = url.origin();
            let source = url.clone();
            let previews = app.handle().clone();
            let win = WebviewWindowBuilder::new(app, "main", WebviewUrl::External(url.clone()))
                .title("Forge")
                .inner_size(1200., 820.)
                .initialization_script(
                    "Object.defineProperty(window,'__FORGE_DESKTOP__',{value:true})",
                )
                .on_navigation(move |target| target.origin() == origin)
                .on_new_window(move |target, features| {
                    use tauri::webview::NewWindowResponse;
                    if !media(&target, &source) {
                        return NewWindowResponse::Deny;
                    }
                    let base = source.clone();
                    static ID: std::sync::atomic::AtomicU64 = std::sync::atomic::AtomicU64::new(0);
                    let label = format!(
                        "file-{}",
                        ID.fetch_add(1, std::sync::atomic::Ordering::Relaxed)
                    );
                    match WebviewWindowBuilder::new(
                        &previews,
                        label,
                        WebviewUrl::External("about:blank".parse().unwrap()),
                    )
                    .window_features(features)
                    .title("Forge file")
                    .on_navigation(move |url| url.as_str() == "about:blank" || media(url, &base))
                    .on_new_window(|_, _| NewWindowResponse::Deny)
                    .build()
                    {
                        Ok(window) => NewWindowResponse::Create { window },
                        Err(_) => NewWindowResponse::Deny,
                    }
                })
                .on_document_title_changed(move |_, title| {
                    if let Some((count, alert)) = title_message(&title) {
                        let _ = inbox.set_text(format!("Needs you ({count})"));
                        if let Some(title) = alert {
                            std::thread::spawn(move || {
                                #[cfg(not(target_os = "linux"))]
                                let _ = notify_rust::Notification::new().summary(title).appname("Forge").show();
                                #[cfg(target_os = "linux")]
                                let _ = Command::new("notify-send")
                                    .args(["--app-name=Forge", title])
                                    .status();
                            });
                        }
                    }
                })
                .build()?;
            app.on_menu_event(move |handle, event| {
                let Some(w) = handle.get_webview_window("main") else {
                    return;
                };
                match event.id().as_ref() {
                    "show" | "inbox" | "reload" => {
                        if event.id().as_ref() == "inbox" {
                            let _ = w.eval("location.hash='#/inbox'");
                        }
                        if event.id().as_ref() == "reload" {
                            let _ = w.navigate(url.clone());
                        }
                        let _ = w.show();
                        let _ = w.set_focus();
                    }
                    "login" => {
                        let enabled = login.is_checked().unwrap_or(false);
                        #[cfg(target_os = "linux")]
                        let result = autostart(&auto, enabled, &exe, &url);
                        #[cfg(not(target_os = "linux"))]
                        let result = if enabled { auto.enable() } else { auto.disable() };
                        if let Err(e) = result {
                            let _ = login.set_checked(!enabled);
                            eprintln!("Cannot change Start at login: {e}");
                        }
                    }
                    "quit" => handle.exit(0),
                    _ => (),
                }
            });
            if tray_host()
                && has_indicator()
                && TrayIconBuilder::new()
                    .icon(app.default_window_icon().unwrap().clone())
                    .menu(&menu)
                    .tooltip("Forge")
                    .build(app)
                    .is_ok()
            {
                let hidden = win.clone();
                win.on_window_event(move |event| {
                    if let WindowEvent::CloseRequested { api, .. } = event {
                        if tray_host() && hidden.hide().is_ok() {
                            api.prevent_close();
                        }
                    }
                });
            } else {
                win.set_menu(menu)?;
            }
            Ok(())
        })
        .run(tauri::generate_context!())
        .expect("Forge desktop failed to start");
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn accepts_only_engine_origins_and_known_messages() {
        for bad in [
            "http://a.b.ts.net:8443",
            "https://other.org",
            "https://x@y.z.ts.net:8443",
            "file:///tmp",
            "http://localhost:4547",
            "http://localhost/a",
            "https://a.b.ts.net:8443/?a=b",
        ] {
            assert!(engine(bad).is_err(), "{bad}");
        }
        let local = engine("http://127.0.0.1:4545").unwrap();
        for path in [
            "/api/repos/1/files/photo.png",
            "/api/repos/2/evidence/a/b/c",
            "/api/uploads/1/note.txt",
        ] {
            assert!(media(&local.join(path).unwrap(), &local));
        }
        for path in [
            "/api/repos",
            "/api/repos/2/jobs/1",
            "//other.test/api/uploads/1/file.txt",
            "/api/repos/x/files/secret",
        ] {
            assert!(!media(&local.join(path).unwrap(), &local));
        }
        assert_eq!(
            title_message("Forge|123|failure"),
            Some((123, Some("A Forge run failed")))
        );
        assert_eq!(title_message("Forge|0|count"), Some((0, None)));
        for bad in [
            "Forge|1|--help",
            "Forge|one|decision",
            "Forge|1|decision|secret",
            "hello",
        ] {
            assert_eq!(title_message(bad), None);
        }
    }
    #[test]
    fn login_entry_preserves_the_engine_and_quotes_the_executable() {
        let root = env::temp_dir().join(format!("forge-login-{}", std::process::id()));
        fs::create_dir(&root).unwrap();
        let file = root.join("forge.desktop");
        let url = engine("https://owner.example.ts.net:8443").unwrap();
        let exe = Path::new("/home/Owner Name/bin/forge-desktop");
        fs::write(file.with_extension("tmp"), "stale").unwrap();
        autostart(&file, true, exe, &url).unwrap();
        assert!(fs::read_to_string(&file).unwrap().contains(
            "Exec=\"/home/Owner Name/bin/forge-desktop\" https://owner.example.ts.net:8443/"
        ));
        autostart(&file, false, exe, &url).unwrap();
        assert!(!file.exists());
        fs::remove_file(file.with_extension("tmp")).unwrap();
        fs::remove_dir(root).unwrap();
    }
}
