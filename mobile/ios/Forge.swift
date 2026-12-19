import SwiftUI
import WebKit

@main
struct ForgeApp: App {
    @Environment(\.scenePhase) private var phase
    var body: some Scene {
        WindowGroup {
            ForgeView()
                .background(Color.black)
                .privacySensitive()
                .opacity(phase == .active ? 1 : 0)
        }
    }
}

struct ForgeView: UIViewControllerRepresentable {
    func makeUIViewController(context: Context) -> HostController { HostController() }
    func updateUIViewController(_ controller: HostController, context: Context) {}
}

final class HostController: UIViewController, WKNavigationDelegate, WKUIDelegate {
    private var pairing = false
    private var validated = false
    private var page: WKWebView!
    private var host: String?
    private let defaults = UserDefaults.standard

    private func valid(_ text: String) -> Bool {
        let label = #"[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?"#
        return text.range(of: #"^https://\#(label)\.\#(label)\.ts\.net:8443\z"#, options: .regularExpression) != nil
    }

    override func viewDidLoad() {
        super.viewDidLoad()
        view.backgroundColor = .black
        let saved = defaults.string(forKey: "host") ?? ""
        open(valid(saved) ? saved : nil)
    }

    private func open(_ target: String?, failed: Bool = false, fragment: String? = nil) {
        pairing = fragment != nil
        validated = false
        page?.uiDelegate = nil
        page?.navigationDelegate = nil
        page?.stopLoading()
        page?.removeFromSuperview()
        let config = WKWebViewConfiguration()
        config.applicationNameForUserAgent = "ForgeMobile/1"
        config.preferences.javaScriptCanOpenWindowsAutomatically = false
        page = WKWebView(frame: .zero, configuration: config)
        page.isOpaque = false
        page.navigationDelegate = self
        page.uiDelegate = self
        page.allowsBackForwardNavigationGestures = true
        page.translatesAutoresizingMaskIntoConstraints = false
        view.addSubview(page)
        let safe = view.safeAreaLayoutGuide
        NSLayoutConstraint.activate([
            page.topAnchor.constraint(equalTo: safe.topAnchor), page.bottomAnchor.constraint(equalTo: safe.bottomAnchor),
            page.leadingAnchor.constraint(equalTo: safe.leadingAnchor), page.trailingAnchor.constraint(equalTo: safe.trailingAnchor)
        ])
        host = target
        if let target, let url = URL(string: target + "/" + (fragment ?? "")) {
            page.load(URLRequest(url: url, cachePolicy: .reloadIgnoringLocalCacheData, timeoutInterval: 20))
        } else {
            let saved = defaults.string(forKey: "host") ?? ""
            var attributes = valid(saved) ? " data-host=\"\(saved)\"" : ""
            if failed { attributes += " data-error=\"Cannot reach Forge. Check Tailscale and the computer, then reconnect.\"" }
            guard let file = Bundle.main.url(forResource: "mobile", withExtension: "html"),
                  let html = try? String(contentsOf: file, encoding: .utf8) else { fatalError("Missing connection page") }
            page.loadHTMLString(html.replacingOccurrences(of: "<html lang=\"en\"", with: "<html lang=\"en\"" + attributes),
                                baseURL: URL(string: "https://setup.invalid/"))
        }
    }

    func webView(_ webView: WKWebView, requestMediaCapturePermissionFor origin: WKSecurityOrigin,
                 initiatedByFrame frame: WKFrameInfo, type: WKMediaCaptureType,
                 decisionHandler: @escaping (WKPermissionDecision) -> Void) {
        let setup = webView === page && host == nil && frame.isMainFrame &&
            origin.protocol == "https" && origin.host == "setup.invalid" && type == .camera
        decisionHandler(setup ? .prompt : .deny)
    }

    func webView(_ webView: WKWebView, decidePolicyFor action: WKNavigationAction, decisionHandler: @escaping (WKNavigationActionPolicy) -> Void) {
        guard webView === page, action.targetFrame?.isMainFrame == true, let url = action.request.url?.absoluteString else {
            decisionHandler(.cancel)
            return
        }
        if let host {
            if pairing && validated && url == "forge-setup://paired" {
                defaults.set(host, forKey: "host")
                decisionHandler(.cancel)
                return
            }
            if url == "forge-setup://connect" {
                decisionHandler(.cancel)
                open(nil)
                return
            }
            decisionHandler(url.hasPrefix(host + "/") ? .allow : .cancel)
        } else if let match = url.range(of: #"/#pair=[0-9a-f]{64}\z"#, options: .regularExpression),
                  valid(String(url[..<match.lowerBound])) {
            decisionHandler(.cancel)
            open(String(url[..<match.lowerBound]), fragment: String(url[match.lowerBound...].dropFirst()))
        } else if url.hasSuffix("/"), valid(String(url.dropLast())) {
            decisionHandler(.cancel)
            open(String(url.dropLast()))
        } else {
            decisionHandler(url == "https://setup.invalid/" || url == "about:blank" ? .allow : .cancel)
        }
    }

    func webView(_ webView: WKWebView, decidePolicyFor response: WKNavigationResponse, decisionHandler: @escaping (WKNavigationResponsePolicy) -> Void) {
        guard webView === page else { decisionHandler(.cancel); return }
        if let host {
            guard let http = response.response as? HTTPURLResponse, http.statusCode == 200,
                  http.url?.absoluteString.hasPrefix(host + "/") == true,
                  http.value(forHTTPHeaderField: "X-Forge-Client") == "1" else {
                decisionHandler(.cancel)
                open(nil, failed: true)
                return
            }
            validated = true
            if !pairing { defaults.set(host, forKey: "host") }
        }
        decisionHandler(.allow)
    }

    private func failed(_ view: WKWebView, _ error: Error) {
        if view === page && host != nil && (error as NSError).code != NSURLErrorCancelled { open(nil, failed: true) }
    }
    func webView(_ webView: WKWebView, didFailProvisionalNavigation navigation: WKNavigation!, withError error: Error) { failed(webView, error) }
    func webView(_ webView: WKWebView, didFail navigation: WKNavigation!, withError error: Error) { failed(webView, error) }
    func webViewWebContentProcessDidTerminate(_ webView: WKWebView) { if webView === page { open(nil, failed: true) } }
}
