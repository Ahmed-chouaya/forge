package local.forge.mobile;

import android.app.Activity;
import android.content.Intent;
import android.net.Uri;
import android.os.Bundle;
import android.view.ViewGroup;
import android.view.WindowManager;
import android.webkit.*;
import java.io.*;
import java.net.URL;
import javax.net.ssl.HttpsURLConnection;
import java.nio.charset.StandardCharsets;
import java.util.regex.Pattern;

public final class MainActivity extends Activity {
    private static final String LABEL = "[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?";
    private static final Pattern HOST = Pattern.compile("https://" + LABEL + "\\." + LABEL + "\\.ts\\.net:8443");
    private WebView page;
    private String host;
    private ValueCallback<Uri[]> upload;
    private int chooser;

    @Override public void onCreate(Bundle state) {
        super.onCreate(state);
        getWindow().setFlags(WindowManager.LayoutParams.FLAG_SECURE, WindowManager.LayoutParams.FLAG_SECURE);
        getWindow().getDecorView().setOnApplyWindowInsetsListener((v, insets) -> {
            v.setPadding(insets.getSystemWindowInsetLeft(), insets.getSystemWindowInsetTop(),
                insets.getSystemWindowInsetRight(), insets.getSystemWindowInsetBottom());
            return insets.consumeSystemWindowInsets();
        });
        if (android.os.Build.VERSION.SDK_INT >= 33)
            getOnBackInvokedDispatcher().registerOnBackInvokedCallback(0, this::onBackPressed);
        String saved = getPreferences(0).getString("host", "");
        show(HOST.matcher(saved).matches() ? saved : null, false);
    }

    private void dispose() {
        if (upload != null) { upload.onReceiveValue(null); upload = null; }
        if (page == null) return;
        WebView old = page;
        page = null;
        ((ViewGroup) old.getParent()).removeView(old);
        old.destroy();
    }

    private void show(String target, boolean error) {
        dispose();
        host = target;
        page = new WebView(this);
        setContentView(page);
        WebSettings settings = page.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true);
        settings.setAllowFileAccess(false);
        settings.setAllowContentAccess(false);
        settings.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
        settings.setUserAgentString(settings.getUserAgentString() + " ForgeMobile/1");
        page.setBackgroundColor(0xff090909);
        page.setWebViewClient(new WebViewClient() {
            @Override public boolean shouldOverrideUrlLoading(WebView v, WebResourceRequest request) {
                if (page != v || !request.isForMainFrame()) return true;
                String url = request.getUrl().toString();
                if (target == null && url.endsWith("/") && HOST.matcher(url.substring(0, url.length()-1)).matches()) {
                    v.post(() -> { if (v == page) show(url.substring(0, url.length()-1), false); });
                } else if (target != null && url.equals("forge-setup://connect")) {
                    v.post(() -> { if (v == page) show(null, false); });
                } else if (target != null && url.startsWith(target + "/")) return false;
                return true;
            }
            @Override public WebResourceResponse shouldInterceptRequest(WebView v, WebResourceRequest req) {
                if (!req.isForMainFrame() || target == null) return null;
                // Validate the actual document before it can run scripts or ask for credentials.
                HttpsURLConnection connection = null;
                try {
                    Uri url = req.getUrl().buildUpon().fragment(null).build();
                    if (!(target + "/").equals(url.toString()) || !"GET".equals(req.getMethod())) throw new IOException();
                    connection = (HttpsURLConnection) new URL(target + "/").openConnection();
                    connection.setInstanceFollowRedirects(false);
                    connection.setConnectTimeout(15000);
                    connection.setReadTimeout(15000);
                    if (connection.getResponseCode() != 200 || !"1".equals(connection.getHeaderField("X-Forge-Client"))) throw new IOException();
                    java.util.Map<String, String> headers = new java.util.HashMap<>();
                    for (String key : new String[]{"Content-Security-Policy", "X-Content-Type-Options", "Cache-Control"}) {
                        String value = connection.getHeaderField(key);
                        if (value != null) headers.put(key, value);
                    }
                    InputStream html = connection.getInputStream();
                    v.post(() -> { if (v == page) getPreferences(0).edit().putString("host", target).apply(); });
                    return new WebResourceResponse("text/html", "utf-8", 200, "OK", headers, html);
                } catch (IOException error) {
                    if (connection != null) connection.disconnect();
                    v.post(() -> { if (v == page) show(null, true); });
                    return new WebResourceResponse("text/plain", "utf-8", null);
                }
            }
            @Override public void onReceivedError(WebView v, WebResourceRequest req, WebResourceError err) {
                if (v == page && target != null && req.isForMainFrame()) v.post(() -> { if (v == page) show(null, true); });
            }
            @Override public void onReceivedHttpError(WebView v, WebResourceRequest req, WebResourceResponse response) {
                if (v == page && target != null && req.isForMainFrame()) v.post(() -> { if (v == page) show(null, true); });
            }
            @Override public boolean onRenderProcessGone(WebView v, RenderProcessGoneDetail detail) {
                if (v == page) show(null, true);
                return true;
            }
        });
        page.setWebChromeClient(new WebChromeClient() {
            @Override public boolean onShowFileChooser(WebView v, ValueCallback<Uri[]> cb, FileChooserParams params) {
                if (target == null || v != page || upload != null) return false;
                upload = cb;
                Intent i = new Intent(Intent.ACTION_OPEN_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE).setType("*/*");
                i.putExtra(Intent.EXTRA_ALLOW_MULTIPLE, params.getMode() == FileChooserParams.MODE_OPEN_MULTIPLE);
                try { startActivityForResult(i, ++chooser); }
                catch (android.content.ActivityNotFoundException e) { upload = null; cb.onReceiveValue(null); }
                return true;
            }
        });
        if (target != null) {
            page.loadUrl(target + "/");
        } else {
            String saved = getPreferences(0).getString("host", "");
            getPreferences(0).edit().remove("host").apply();
            String attrs = HOST.matcher(saved).matches() ? " data-host=\"" + saved + "\"" : "";
            if (error) attrs += " data-error=\"Cannot reach Forge. Check Tailscale and the computer, then reconnect.\"";
            try (BufferedReader reader = new BufferedReader(new InputStreamReader(getAssets().open("mobile.html"), StandardCharsets.UTF_8))) {
                String html = String.join("\n", (Iterable<String>)reader.lines()::iterator);
                page.loadDataWithBaseURL("https://setup.invalid/", html.replace("<html lang=\"en\"", "<html lang=\"en\"" + attrs), "text/html", "utf-8", null);
            } catch (IOException e) { throw new IllegalStateException("Missing connection page", e); }
        }
    }

    @Override protected void onActivityResult(int request, int result, Intent data) {
        super.onActivityResult(request, result, data);
        if (upload == null || request != chooser) return;
        java.util.ArrayList<Uri> files = new java.util.ArrayList<>();
        if (result == RESULT_OK && data != null) {
            if (data.getClipData() != null) {
                for (int i=0; i<data.getClipData().getItemCount(); i++) files.add(data.getClipData().getItemAt(i).getUri());
            } else files.add(data.getData());
        }
        files.removeIf(uri -> uri == null || !"content".equals(uri.getScheme()));
        upload.onReceiveValue(files.isEmpty() ? null : files.toArray(new Uri[0]));
        upload = null;
    }

    @Override public void onBackPressed() {
        if (host == null) finish();
        else if (page.canGoBack()) page.goBack();
        else show(null, false);
    }
    @Override protected void onDestroy() { dispose(); super.onDestroy(); }
}
