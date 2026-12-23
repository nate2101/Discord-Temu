package com.lyra.client;

import android.app.Activity;
import android.app.AlertDialog;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.PackageManager;
import android.graphics.Color;
import android.graphics.drawable.GradientDrawable;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.text.InputType;
import android.util.TypedValue;
import android.view.Gravity;
import android.view.MotionEvent;
import android.view.View;
import android.view.ViewGroup;
import android.view.Window;
import android.view.WindowManager;
import android.view.inputmethod.EditorInfo;
import android.webkit.ConsoleMessage;
import android.webkit.CookieManager;
import android.webkit.JavascriptInterface;
import android.webkit.JsPromptResult;
import android.webkit.JsResult;
import android.webkit.PermissionRequest;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.Button;
import android.widget.EditText;
import android.widget.FrameLayout;
import android.widget.LinearLayout;
import android.widget.ProgressBar;
import android.widget.ScrollView;
import android.widget.TextView;
import android.widget.Toast;

import java.io.BufferedReader;
import java.io.InputStreamReader;
import java.net.HttpURLConnection;
import java.net.URL;
import java.util.ArrayList;
import java.util.List;

public class MainActivity extends Activity {
    private static final String PREFS = "lyra";
    private static final String KEY_SERVER = "server_url";
    private static final int REQUEST_FILE = 4101;
    private static final int REQUEST_MEDIA = 4102;

    private static final int BG = 0xFF0B0D13;
    private static final int PANEL = 0xFF151824;
    private static final int LINE = 0xFF2A2F42;
    private static final int ACCENT = 0xFF8B6CFF;
    private static final int TEXT = 0xFFF2F4FA;
    private static final int MUTED = 0xFF9AA1B8;
    private static final int FAINT = 0xFF6B7288;
    private static final int DANGER = 0xFFFF788C;

    private FrameLayout root;
    private WebView webView;
    private ProgressBar progress;
    private View setupView;
    private SharedPreferences prefs;
    private String serverUrl;
    private ValueCallback<Uri[]> fileCallback;
    private PermissionRequest pendingPermission;
    private long lastThreeFingerTap;

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        Window window = getWindow();
        window.setStatusBarColor(BG);
        window.setNavigationBarColor(BG);
        window.setSoftInputMode(WindowManager.LayoutParams.SOFT_INPUT_ADJUST_RESIZE);

        prefs = getSharedPreferences(PREFS, MODE_PRIVATE);
        root = new FrameLayout(this);
        root.setBackgroundColor(BG);
        setContentView(root);

        String saved = prefs.getString(KEY_SERVER, "");
        serverUrl = normalize(saved);
        if (serverUrl == null) {
            showSetup(null, true);
        } else {
            showWebView();
        }
    }

    /* --------------------------------------------------------------- setup -- */

    private String defaultServer() {
        try (BufferedReader reader = new BufferedReader(new InputStreamReader(getAssets().open("default-server.txt")))) {
            String line = reader.readLine();
            if (line != null && line.trim().length() > 0) return line.trim();
        } catch (Exception ignored) { }
        return "https://bde059385950dcff-102-210-28-1.serveousercontent.com";
    }

    private void showSetup(String current, final boolean firstRun) {
        if (setupView != null) return;

        final ScrollView scroll = new ScrollView(this);
        scroll.setFillViewport(true);
        scroll.setBackgroundColor(BG);

        LinearLayout panel = new LinearLayout(this);
        panel.setOrientation(LinearLayout.VERTICAL);
        panel.setPadding(dp(28), dp(firstRun ? 54 : 32), dp(28), dp(28));
        scroll.addView(panel, new ScrollView.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT));

        TextView brand = new TextView(this);
        brand.setText("LYRA");
        brand.setTextColor(ACCENT);
        brand.setTextSize(TypedValue.COMPLEX_UNIT_SP, 12);
        brand.setLetterSpacing(0.28f);
        brand.setTypeface(android.graphics.Typeface.DEFAULT_BOLD);
        panel.addView(brand);

        TextView title = new TextView(this);
        title.setText(firstRun ? "Connect to Lyra" : "Change server");
        title.setTextColor(TEXT);
        title.setTextSize(TypedValue.COMPLEX_UNIT_SP, 28);
        title.setTypeface(android.graphics.Typeface.DEFAULT_BOLD);
        LinearLayout.LayoutParams titleParams = new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT);
        titleParams.topMargin = dp(14);
        panel.addView(title, titleParams);

        TextView subtitle = new TextView(this);
        subtitle.setText("Enter the address of your Lyra server. The same server works from anywhere.");
        subtitle.setTextColor(MUTED);
        subtitle.setTextSize(TypedValue.COMPLEX_UNIT_SP, 14);
        subtitle.setLineSpacing(dp(4), 1f);
        LinearLayout.LayoutParams subtitleParams = new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT);
        subtitleParams.topMargin = dp(10);
        panel.addView(subtitle, subtitleParams);

        TextView label = new TextView(this);
        label.setText("Server address");
        label.setTextColor(MUTED);
        label.setTextSize(TypedValue.COMPLEX_UNIT_SP, 12.5f);
        LinearLayout.LayoutParams labelParams = new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT);
        labelParams.topMargin = dp(30);
        panel.addView(label, labelParams);

        final EditText input = new EditText(this);
        input.setText(current != null ? current : defaultServer());
        input.setSingleLine(true);
        input.setInputType(InputType.TYPE_CLASS_TEXT | InputType.TYPE_TEXT_VARIATION_URI);
        input.setImeOptions(EditorInfo.IME_ACTION_GO);
        input.setTextColor(TEXT);
        input.setHintTextColor(FAINT);
        input.setHint("https://lyra.example.com");
        input.setTextSize(TypedValue.COMPLEX_UNIT_SP, 15);
        input.setPadding(dp(14), dp(13), dp(14), dp(13));
        input.setBackground(rounded(PANEL, LINE, 12, dp(1)));
        LinearLayout.LayoutParams inputParams = new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT);
        inputParams.topMargin = dp(8);
        panel.addView(input, inputParams);

        final TextView status = new TextView(this);
        status.setTextColor(FAINT);
        status.setTextSize(TypedValue.COMPLEX_UNIT_SP, 13);
        status.setLineSpacing(dp(3), 1f);
        LinearLayout.LayoutParams statusParams = new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT);
        statusParams.topMargin = dp(14);
        panel.addView(status, statusParams);

        final Button connect = new Button(this);
        connect.setText(firstRun ? "Connect" : "Save and reconnect");
        connect.setAllCaps(false);
        connect.setTextColor(Color.WHITE);
        connect.setTextSize(TypedValue.COMPLEX_UNIT_SP, 15);
        connect.setTypeface(android.graphics.Typeface.DEFAULT_BOLD);
        connect.setBackground(rounded(ACCENT, ACCENT, 12, 0));
        connect.setPadding(0, dp(14), 0, dp(14));
        LinearLayout.LayoutParams connectParams = new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT);
        connectParams.topMargin = dp(18);
        panel.addView(connect, connectParams);

        LinearLayout row = new LinearLayout(this);
        row.setOrientation(LinearLayout.HORIZONTAL);
        LinearLayout.LayoutParams rowParams = new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT);
        rowParams.topMargin = dp(10);
        panel.addView(row, rowParams);

        Button local = new Button(this);
        local.setText("Use local server");
        local.setAllCaps(false);
        local.setTextColor(MUTED);
        local.setTextSize(TypedValue.COMPLEX_UNIT_SP, 13.5f);
        local.setBackground(rounded(PANEL, LINE, 12, dp(1)));
        LinearLayout.LayoutParams localParams = new LinearLayout.LayoutParams(0,
                ViewGroup.LayoutParams.WRAP_CONTENT, 1f);
        localParams.rightMargin = dp(5);
        row.addView(local, localParams);

        Button exit = new Button(this);
        exit.setText(firstRun ? "Exit" : "Cancel");
        exit.setAllCaps(false);
        exit.setTextColor(MUTED);
        exit.setTextSize(TypedValue.COMPLEX_UNIT_SP, 13.5f);
        exit.setBackground(rounded(PANEL, LINE, 12, dp(1)));
        LinearLayout.LayoutParams exitParams = new LinearLayout.LayoutParams(0,
                ViewGroup.LayoutParams.WRAP_CONTENT, 1f);
        exitParams.leftMargin = dp(5);
        row.addView(exit, exitParams);

        TextView hint = new TextView(this);
        hint.setText("Tip: three-finger tap anywhere to change servers. Lyra uses HTTPS for public servers; use http:// only on your own network.");
        hint.setTextColor(FAINT);
        hint.setTextSize(TypedValue.COMPLEX_UNIT_SP, 11.5f);
        hint.setLineSpacing(dp(3), 1f);
        LinearLayout.LayoutParams hintParams = new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT);
        hintParams.topMargin = dp(22);
        panel.addView(hint, hintParams);

        final boolean[] force = { false };
        View.OnClickListener go = new View.OnClickListener() {
            @Override
            public void onClick(View v) {
                String url = normalize(input.getText().toString());
                if (url == null) {
                    status.setTextColor(DANGER);
                    status.setText("That doesn't look like a valid http:// or https:// address.");
                    return;
                }
                input.setText(url);
                if (force[0]) {
                    connectTo(url);
                    return;
                }
                connect.setEnabled(false);
                connect.setText("Connecting...");
                status.setTextColor(MUTED);
                status.setText("Checking " + url);
                final String target = url;
                new Thread(new Runnable() {
                    @Override
                    public void run() {
                        final boolean ok = ping(target);
                        runOnUiThread(new Runnable() {
                            @Override
                            public void run() {
                                if (isFinishing()) return;
                                connect.setEnabled(true);
                                if (ok) {
                                    connectTo(target);
                                    return;
                                }
                                force[0] = true;
                                connect.setText("Connect anyway");
                                status.setTextColor(0xFFF2B36B);
                                status.setText("Couldn't reach that server. Check the address, or tap Connect anyway.");
                            }
                        });
                    }
                }).start();
            }
        };
        connect.setOnClickListener(go);
        input.setOnEditorActionListener(new TextView.OnEditorActionListener() {
            @Override
            public boolean onEditorAction(TextView v, int actionId, android.view.KeyEvent event) {
                if (actionId == EditorInfo.IME_ACTION_GO) {
                    go.onClick(v);
                    return true;
                }
                return false;
            }
        });
        local.setOnClickListener(new View.OnClickListener() {
            @Override
            public void onClick(View v) {
                input.setText("http://localhost:4322");
                go.onClick(v);
            }
        });
        exit.setOnClickListener(new View.OnClickListener() {
            @Override
            public void onClick(View v) {
                if (firstRun) {
                    finish();
                } else {
                    hideSetup();
                }
            }
        });

        setupView = scroll;
        root.addView(scroll, new FrameLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));
        if (webView != null) webView.setVisibility(View.GONE);
        input.requestFocus();
        input.postDelayed(new Runnable() {
            @Override
            public void run() {
                input.setSelection(0, input.getText().length());
            }
        }, 80);
    }

    private void hideSetup() {
        if (setupView != null) {
            root.removeView(setupView);
            setupView = null;
        }
        if (webView != null) webView.setVisibility(View.VISIBLE);
    }

    private void connectTo(String url) {
        prefs.edit().putString(KEY_SERVER, url).apply();
        serverUrl = url;
        setupView = null;
        for (int i = root.getChildCount() - 1; i >= 0; i--) {
            View child = root.getChildAt(i);
            if (child != webView) root.removeViewAt(i);
        }
        showWebView();
    }

    private boolean ping(String url) {
        HttpURLConnection connection = null;
        try {
            connection = (HttpURLConnection) new URL(url + "/api/health").openConnection();
            connection.setConnectTimeout(6000);
            connection.setReadTimeout(6000);
            connection.setRequestProperty("User-Agent", "LyraAndroid/1.0");
            int code = connection.getResponseCode();
            BufferedReader reader = new BufferedReader(new InputStreamReader(
                    code >= 400 ? connection.getErrorStream() : connection.getInputStream()));
            StringBuilder text = new StringBuilder();
            String line;
            while ((line = reader.readLine()) != null) text.append(line);
            reader.close();
            return code == 200 && text.indexOf("\"ok\":true") >= 0;
        } catch (Exception ignored) {
            return false;
        } finally {
            if (connection != null) connection.disconnect();
        }
    }

    /* ---------------------------------------------------------------- web -- */

    private void showWebView() {
        if (webView != null) {
            root.removeView(webView);
            webView.destroy();
            webView = null;
        }

        webView = new WebView(this);
        webView.setBackgroundColor(BG);
        webView.setVisibility(View.VISIBLE);

        WebSettings settings = webView.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true);
        settings.setDatabaseEnabled(true);
        settings.setMediaPlaybackRequiresUserGesture(false);
        settings.setAllowFileAccess(true);
        settings.setAllowContentAccess(true);
        settings.setLoadsImagesAutomatically(true);
        settings.setUseWideViewPort(true);
        settings.setLoadWithOverviewMode(false);
        settings.setSupportMultipleWindows(false);
        settings.setJavaScriptCanOpenWindowsAutomatically(false);
        settings.setUserAgentString(settings.getUserAgentString() + " LyraAndroid/1.0");

        CookieManager cookies = CookieManager.getInstance();
        cookies.setAcceptCookie(true);

        webView.setWebViewClient(new WebViewClient() {
            @Override
            public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                Uri uri = request.getUrl();
                String scheme = uri.getScheme() == null ? "" : uri.getScheme().toLowerCase();
                if ("http".equals(scheme) || "https".equals(scheme)) {
                    String host = uri.getHost() == null ? "" : uri.getHost();
                    String base = Uri.parse(serverUrl).getHost();
                    if (host.equalsIgnoreCase(base)) return false;
                    try {
                        startActivity(new Intent(Intent.ACTION_VIEW, uri));
                    } catch (Exception ignored) { }
                    return true;
                }
                return true;
            }
        });

        webView.setWebChromeClient(new WebChromeClient() {
            @Override
            public void onProgressChanged(WebView view, int newProgress) {
                if (progress == null) return;
                if (newProgress < 100) {
                    progress.setVisibility(View.VISIBLE);
                    progress.setProgress(newProgress);
                } else {
                    progress.setVisibility(View.GONE);
                }
            }

            @Override
            public void onPermissionRequest(final PermissionRequest request) {
                runOnUiThread(new Runnable() {
                    @Override
                    public void run() {
                        grantWebPermission(request);
                    }
                });
            }

            @Override
            public boolean onShowFileChooser(WebView view, ValueCallback<Uri[]> callback,
                                             FileChooserParams params) {
                if (fileCallback != null) {
                    fileCallback.onReceiveValue(null);
                }
                fileCallback = callback;
                Intent intent = new Intent(Intent.ACTION_GET_CONTENT);
                intent.addCategory(Intent.CATEGORY_OPENABLE);
                intent.setType("*/*");
                if (params.getMode() == FileChooserParams.MODE_OPEN_MULTIPLE) {
                    intent.putExtra(Intent.EXTRA_ALLOW_MULTIPLE, true);
                }
                Intent chooser = Intent.createChooser(intent, "Choose a file");
                try {
                    startActivityForResult(chooser, REQUEST_FILE);
                } catch (Exception e) {
                    fileCallback = null;
                    callback.onReceiveValue(null);
                    return false;
                }
                return true;
            }

            @Override
            public boolean onJsAlert(WebView view, String url, String message, final JsResult result) {
                new AlertDialog.Builder(MainActivity.this)
                        .setTitle("Lyra")
                        .setMessage(message)
                        .setPositiveButton("OK", new android.content.DialogInterface.OnClickListener() {
                            @Override public void onClick(android.content.DialogInterface dialog, int which) { result.confirm(); }
                        })
                        .setOnCancelListener(new android.content.DialogInterface.OnCancelListener() {
                            @Override public void onCancel(android.content.DialogInterface dialog) { result.cancel(); }
                        })
                        .show();
                return true;
            }

            @Override
            public boolean onJsConfirm(WebView view, String url, String message, final JsResult result) {
                new AlertDialog.Builder(MainActivity.this)
                        .setTitle("Lyra")
                        .setMessage(message)
                        .setPositiveButton("OK", new android.content.DialogInterface.OnClickListener() {
                            @Override public void onClick(android.content.DialogInterface dialog, int which) { result.confirm(); }
                        })
                        .setNegativeButton("Cancel", new android.content.DialogInterface.OnClickListener() {
                            @Override public void onClick(android.content.DialogInterface dialog, int which) { result.cancel(); }
                        })
                        .setOnCancelListener(new android.content.DialogInterface.OnCancelListener() {
                            @Override public void onCancel(android.content.DialogInterface dialog) { result.cancel(); }
                        })
                        .show();
                return true;
            }

            @Override
            public boolean onJsPrompt(WebView view, String url, String message, String defaultValue,
                                      final JsPromptResult result) {
                final EditText input = new EditText(MainActivity.this);
                input.setText(defaultValue == null ? "" : defaultValue);
                input.setSelection(input.getText().length());
                new AlertDialog.Builder(MainActivity.this)
                        .setTitle("Lyra")
                        .setMessage(message)
                        .setView(input)
                        .setPositiveButton("OK", new android.content.DialogInterface.OnClickListener() {
                            @Override public void onClick(android.content.DialogInterface dialog, int which) {
                                result.confirm(input.getText().toString());
                            }
                        })
                        .setNegativeButton("Cancel", new android.content.DialogInterface.OnClickListener() {
                            @Override public void onClick(android.content.DialogInterface dialog, int which) { result.cancel(); }
                        })
                        .setOnCancelListener(new android.content.DialogInterface.OnCancelListener() {
                            @Override public void onCancel(android.content.DialogInterface dialog) { result.cancel(); }
                        })
                        .show();
                return true;
            }

            @Override
            public boolean onConsoleMessage(ConsoleMessage consoleMessage) {
                return true;
            }
        });

        webView.addJavascriptInterface(new LyraBridge(), "LyraAndroid");

        progress = new ProgressBar(this, null, android.R.attr.progressBarStyleHorizontal);
        progress.setMax(100);
        progress.setProgressTintList(android.content.res.ColorStateList.valueOf(ACCENT));
        FrameLayout.LayoutParams progressParams = new FrameLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, dp(2), Gravity.TOP);
        root.addView(progress, progressParams);

        root.addView(webView, new FrameLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));
        webView.loadUrl(serverUrl);
        webView.requestFocus();
    }

    private void grantWebPermission(final PermissionRequest request) {
        boolean needsAudio = false;
        boolean needsVideo = false;
        for (String resource : request.getResources()) {
            if (PermissionRequest.RESOURCE_AUDIO_CAPTURE.equals(resource)) needsAudio = true;
            if (PermissionRequest.RESOURCE_VIDEO_CAPTURE.equals(resource)) needsVideo = true;
        }

        List<String> missing = new ArrayList<>();
        if (needsAudio && checkSelfPermission(android.Manifest.permission.RECORD_AUDIO) != PackageManager.PERMISSION_GRANTED) {
            missing.add(android.Manifest.permission.RECORD_AUDIO);
        }
        if (needsVideo && checkSelfPermission(android.Manifest.permission.CAMERA) != PackageManager.PERMISSION_GRANTED) {
            missing.add(android.Manifest.permission.CAMERA);
        }

        if (!missing.isEmpty()) {
            if (pendingPermission != null) {
                try { pendingPermission.deny(); } catch (Exception ignored) { }
            }
            pendingPermission = request;
            requestPermissions(missing.toArray(new String[0]), REQUEST_MEDIA);
            return;
        }
        request.grant(request.getResources());
    }

    @Override
    public void onRequestPermissionsResult(int requestCode, String[] permissions, int[] grantResults) {
        super.onRequestPermissionsResult(requestCode, permissions, grantResults);
        if (requestCode != REQUEST_MEDIA || pendingPermission == null) return;
        boolean granted = true;
        for (int result : grantResults) {
            if (result != PackageManager.PERMISSION_GRANTED) granted = false;
        }
        try {
            if (granted) pendingPermission.grant(pendingPermission.getResources());
            else pendingPermission.deny();
        } catch (Exception ignored) { }
        pendingPermission = null;
    }

    @Override
    protected void onActivityResult(int requestCode, int resultCode, Intent data) {
        super.onActivityResult(requestCode, resultCode, data);
        if (requestCode != REQUEST_FILE || fileCallback == null) return;

        if (resultCode != RESULT_OK || data == null) {
            fileCallback.onReceiveValue(null);
            fileCallback = null;
            return;
        }

        Uri[] uris;
        if (data.getClipData() != null) {
            int count = data.getClipData().getItemCount();
            uris = new Uri[count];
            for (int i = 0; i < count; i++) uris[i] = data.getClipData().getItemAt(i).getUri();
        } else if (data.getData() != null) {
            uris = new Uri[] { data.getData() };
        } else {
            uris = new Uri[0];
        }
        fileCallback.onReceiveValue(uris.length > 0 ? uris : null);
        fileCallback = null;
    }

    /* -------------------------------------------------------------- events -- */

    @Override
    public void onBackPressed() {
        if (setupView != null) {
            if (webView != null) hideSetup();
            else super.onBackPressed();
            return;
        }
        if (webView != null && webView.canGoBack()) {
            webView.goBack();
            return;
        }
        super.onBackPressed();
    }

    @Override
    public boolean dispatchTouchEvent(MotionEvent event) {
        if (setupView == null && event.getActionMasked() == MotionEvent.ACTION_POINTER_DOWN && event.getPointerCount() == 3) {
            long now = System.currentTimeMillis();
            if (now - lastThreeFingerTap > 1200) {
                lastThreeFingerTap = now;
                showSetup(serverUrl, false);
                return true;
            }
        }
        return super.dispatchTouchEvent(event);
    }

    @Override
    protected void onDestroy() {
        if (webView != null) {
            webView.destroy();
            webView = null;
        }
        super.onDestroy();
    }

    private class LyraBridge {
        @JavascriptInterface
        public boolean isAndroidClient() {
            return true;
        }

        @JavascriptInterface
        public String getServerUrl() {
            return serverUrl == null ? "" : serverUrl;
        }

        @JavascriptInterface
        public void changeServer() {
            runOnUiThread(new Runnable() {
                @Override
                public void run() {
                    showSetup(serverUrl, false);
                }
            });
        }

        @JavascriptInterface
        public void toast(String message) {
            runOnUiThread(new Runnable() {
                @Override
                public void run() {
                    Toast.makeText(MainActivity.this, message, Toast.LENGTH_SHORT).show();
                }
            });
        }
    }

    /* --------------------------------------------------------------- utils -- */

    private static String normalize(String input) {
        if (input == null) return null;
        input = input.trim();
        if (input.length() == 0) return null;
        if (!input.contains("://")) input = "https://" + input;
        try {
            Uri uri = Uri.parse(input);
            String scheme = uri.getScheme() == null ? "" : uri.getScheme().toLowerCase();
            if (!scheme.equals("http") && !scheme.equals("https")) return null;
            String host = uri.getHost();
            if (host == null || host.length() == 0) return null;
            int port = uri.getPort();
            return scheme + "://" + host + (port > 0 ? ":" + port : "");
        } catch (Exception e) {
            return null;
        }
    }

    private int dp(int value) {
        return (int) (value * getResources().getDisplayMetrics().density + 0.5f);
    }

    private GradientDrawable rounded(int fill, int stroke, int radiusDp, int strokeDp) {
        GradientDrawable drawable = new GradientDrawable();
        drawable.setColor(fill);
        drawable.setCornerRadius(dp(radiusDp));
        if (strokeDp > 0) drawable.setStroke(dp(strokeDp), stroke);
        return drawable;
    }
}
