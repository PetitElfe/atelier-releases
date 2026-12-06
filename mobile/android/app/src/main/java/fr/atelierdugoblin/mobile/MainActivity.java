package fr.atelierdugoblin.mobile;

import android.app.Activity;
import android.os.Bundle;
import android.graphics.Color;
import android.os.Build;
import android.view.View;
import android.view.WindowInsets;
import android.view.WindowInsetsController;
import android.window.OnBackInvokedDispatcher;
import android.window.OnBackInvokedCallback;
import android.widget.FrameLayout;
import android.view.WindowManager;
import android.webkit.WebResourceRequest;
import android.content.Intent;
import android.webkit.JavascriptInterface;
import java.io.OutputStream;
import java.nio.charset.StandardCharsets;
import android.net.Uri;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebChromeClient;
import android.webkit.ValueCallback;
import androidx.webkit.WebViewAssetLoader;
import androidx.webkit.WebViewClientCompat;

public class MainActivity extends Activity {
    private WebView webView;
    private TailnetBridge tailnet;
    private UpdateBridge updateBridge;
    private AutoBackupBridge autoBackupBridge;
    private ValueCallback<Uri[]> pendingAudioChooser;
    private static final int AUDIO_PICKER_REQUEST=7283;
    private String pendingBackup;
    private static final int BACKUP_REQUEST=7281;
    private boolean nativeBackRegistered = false;
    @Override public void onCreate(Bundle state) {
        super.onCreate(state);
        getWindow().setStatusBarColor(Color.rgb(36, 55, 45));
        getWindow().setNavigationBarColor(Color.rgb(25, 43, 34));
        getWindow().clearFlags(WindowManager.LayoutParams.FLAG_TRANSLUCENT_STATUS | WindowManager.LayoutParams.FLAG_TRANSLUCENT_NAVIGATION);
        WebViewAssetLoader loader = new WebViewAssetLoader.Builder()
            .addPathHandler("/assets/", new WebViewAssetLoader.AssetsPathHandler(this))
            .build();
        webView = new WebView(this);
        webView.setWebViewClient(new WebViewClientCompat() {
            @Override public void onPageFinished(WebView view,String url) { openGroceryIntent(); }
            @Override public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                return handleNavigation(request.getUrl());
            }
            @Override public boolean shouldOverrideUrlLoading(WebView view, String url) {
                return handleNavigation(Uri.parse(url));
            }
            private boolean handleNavigation(Uri uri) {
                if ("https".equals(uri.getScheme()) && "appassets.androidplatform.net".equals(uri.getHost())) return false;
                if ("tel".equals(uri.getScheme())) {
                    String number=uri.getSchemeSpecificPart();
                    if (number != null && number.matches("[+]?[0-9]{3,18}")) {
                        try { startActivity(new Intent(Intent.ACTION_DIAL, Uri.fromParts("tel", number, null))); }
                        catch (android.content.ActivityNotFoundException ignored) { android.widget.Toast.makeText(MainActivity.this,"Aucune application de téléphone disponible.",android.widget.Toast.LENGTH_SHORT).show(); }
                    }
                } else if ("https".equals(uri.getScheme()) || "http".equals(uri.getScheme()) || "mailto".equals(uri.getScheme())) {
                    try { startActivity(new Intent(Intent.ACTION_VIEW, uri)); }
                    catch (android.content.ActivityNotFoundException ignored) { android.widget.Toast.makeText(MainActivity.this,"Aucune application disponible pour ce lien.",android.widget.Toast.LENGTH_SHORT).show(); }
                }
                return true;
            }
            @Override public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest request) {
                return loader.shouldInterceptRequest(request.getUrl());
            }
        });
        WebSettings settings = webView.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true);
        // Kitchen timers fire after a real user starts them, not during a click.
        // Permit playing the imported local clip when the timer expires.
        settings.setMediaPlaybackRequiresUserGesture(false);
        webView.setWebChromeClient(new WebChromeClient() {
            @Override public boolean onShowFileChooser(WebView view,
                ValueCallback<Uri[]> callback, FileChooserParams params) {
                if (pendingAudioChooser != null) pendingAudioChooser.onReceiveValue(null);
                pendingAudioChooser=callback;
                try {
                    Intent picker=params.createIntent();
                    picker.addCategory(Intent.CATEGORY_OPENABLE);
                    startActivityForResult(picker,AUDIO_PICKER_REQUEST);
                    return true;
                } catch (Exception ignored) {
                    pendingAudioChooser=null;
                    callback.onReceiveValue(null);
                    return true;
                }
            }
        });
        settings.setAllowFileAccess(false);
        settings.setAllowContentAccess(false);
        updateBridge = new UpdateBridge(this, webView);
        webView.addJavascriptInterface(updateBridge, "AtelierUpdates");
        // Available before offline HTML executes, so it can capture legacy data first.
        autoBackupBridge = new AutoBackupBridge(this);
        webView.addJavascriptInterface(autoBackupBridge, "AtelierAutoBackup");
        tailnet = new TailnetBridge(this, webView);
        webView.addJavascriptInterface(tailnet, "AtelierTailnet");
        webView.addJavascriptInterface(new KitchenTimerBridge(this), "AtelierTimers");
        webView.addJavascriptInterface(new ReminderBridge(this), "AtelierReminders");
        webView.addJavascriptInterface(new FoodReminderBridge(this), "AtelierFoods");
        FoodReminderBridge.resume(this);
        webView.addJavascriptInterface(new AgendaWidgetProvider.Bridge(this), "AtelierWidget");
        webView.addJavascriptInterface(new Object() {
            @JavascriptInterface public void exportBackup(String json) {
                if(json==null || json.length()>48*1024*1024)return;
                runOnUiThread(()->{
                    pendingBackup=json;
                    Intent intent=new Intent(Intent.ACTION_CREATE_DOCUMENT);
                    intent.addCategory(Intent.CATEGORY_OPENABLE);
                    intent.setType("application/json");
                    intent.putExtra(Intent.EXTRA_TITLE,"atelier-goblin-sauvegarde.json");
                    startActivityForResult(intent,BACKUP_REQUEST);
                });
            }
        }, "AtelierBackup");
        // Android 15+ draws apps beneath system bars even when targeting SDK 35.
        // Keep the WebView in a safe content area instead of overlapping the clock.
        FrameLayout frame = new FrameLayout(this);
        frame.setBackgroundColor(Color.rgb(36, 55, 45));
        frame.addView(webView, new FrameLayout.LayoutParams(
            FrameLayout.LayoutParams.MATCH_PARENT,
            FrameLayout.LayoutParams.MATCH_PARENT));
        getWindow().setSoftInputMode(WindowManager.LayoutParams.SOFT_INPUT_ADJUST_RESIZE);
        if (Build.VERSION.SDK_INT >= 30) getWindow().setDecorFitsSystemWindows(false);
        frame.setOnApplyWindowInsetsListener((view, insets) -> {
            int top, bottom, left=0, right=0;
            if (Build.VERSION.SDK_INT >= 30) {
                android.graphics.Insets bars=insets.getInsets(WindowInsets.Type.systemBars() | WindowInsets.Type.displayCutout());
                android.graphics.Insets keyboard=insets.getInsets(WindowInsets.Type.ime());
                top=bars.top;bottom=Math.max(bars.bottom,keyboard.bottom);left=bars.left;right=bars.right;
            } else {
                top=insets.getSystemWindowInsetTop();bottom=insets.getSystemWindowInsetBottom();
                left=insets.getSystemWindowInsetLeft();right=insets.getSystemWindowInsetRight();
            }
            FrameLayout.LayoutParams params=(FrameLayout.LayoutParams)webView.getLayoutParams();
            if(params.topMargin!=top||params.bottomMargin!=bottom||params.leftMargin!=left||params.rightMargin!=right){
                params.setMargins(left,top,right,bottom);webView.setLayoutParams(params);
            }
            return insets;
        });
        webView.addJavascriptInterface(new Object(){
            @JavascriptInterface public void theme(String value){
                if(!"dark".equals(value)&&!"classic".equals(value))return;
                runOnUiThread(()->{
                    boolean light="classic".equals(value);int color=light?Color.rgb(241,229,201):Color.rgb(36,55,45);
                    frame.setBackgroundColor(color);getWindow().setStatusBarColor(color);getWindow().setNavigationBarColor(color);
                    if(Build.VERSION.SDK_INT>=30){WindowInsetsController c=getWindow().getInsetsController();if(c!=null){int mask=WindowInsetsController.APPEARANCE_LIGHT_STATUS_BARS|WindowInsetsController.APPEARANCE_LIGHT_NAVIGATION_BARS;c.setSystemBarsAppearance(light?mask:0,mask);}}
                    else {int mask=View.SYSTEM_UI_FLAG_LIGHT_STATUS_BAR|View.SYSTEM_UI_FLAG_LIGHT_NAVIGATION_BAR;View decor=getWindow().getDecorView();decor.setSystemUiVisibility((decor.getSystemUiVisibility()&~mask)|(light?mask:0));}
                });
            }
        },"AtelierDisplay");
        setContentView(frame);
        frame.requestApplyInsets();
        webView.loadUrl("https://appassets.androidplatform.net/assets/index.html");
        if (Build.VERSION.SDK_INT >= 33) {
            getOnBackInvokedDispatcher().registerOnBackInvokedCallback(
                OnBackInvokedDispatcher.PRIORITY_DEFAULT,
                () -> dispatchBackToWeb());
            nativeBackRegistered = true;
        }
    }
    private void openGroceryIntent() {
        if(webView!=null && getIntent().getBooleanExtra("groceries_inventory",false)) {
            webView.evaluateJavascript("window.openGroceryInventory&&window.openGroceryInventory()",null);
            getIntent().removeExtra("groceries_inventory");
        }
    }
    @Override protected void onNewIntent(Intent intent) { super.onNewIntent(intent);setIntent(intent);openGroceryIntent(); }
    private void dispatchBackToWeb() {
        if (webView == null) { moveTaskToBack(true); return; }
        webView.evaluateJavascript(
            "(window.__atelierHandleAndroidBack ? window.__atelierHandleAndroidBack() : 'exit')",
            result -> {
                if (result == null || "\"exit\"".equals(result)) moveTaskToBack(true);
            });
    }
    @Override public void onBackPressed() {
        dispatchBackToWeb();
    }
    @Override protected void onActivityResult(int requestCode,int resultCode,Intent data) {
        super.onActivityResult(requestCode,resultCode,data);
        if(requestCode==AUDIO_PICKER_REQUEST){
            if(pendingAudioChooser!=null){
                pendingAudioChooser.onReceiveValue(
                    WebChromeClient.FileChooserParams.parseResult(resultCode,data));
                pendingAudioChooser=null;
            }
            return;
        }
        if(requestCode==BACKUP_REQUEST){
            boolean success=false;
            if(resultCode==RESULT_OK&&data!=null&&data.getData()!=null&&pendingBackup!=null){
                try(OutputStream out=getContentResolver().openOutputStream(data.getData())){
                    if(out!=null){out.write(pendingBackup.getBytes(StandardCharsets.UTF_8));success=true;}
                }catch(Exception ignored){}
            }
            pendingBackup=null;
            if(webView!=null)webView.evaluateJavascript("window.__atelierBackupComplete&&window.__atelierBackupComplete("+success+")",null);
        }
    }
    @Override protected void onResume() {
        super.onResume();
        KitchenTimerBridge.resume(this);
        ReminderBridge.resume(this);
        FoodReminderBridge.resume(this);
        AgendaWidgetProvider.updateAll(this);
        // On returning from the background, refresh remote PC lists only.
        // Existing local WebView data and the offline journal remain untouched.
        if (webView != null) webView.evaluateJavascript(
            "window.__atelierOnResume&&window.__atelierOnResume()", null);
    }
    @Override protected void onDestroy() {
        if (tailnet != null) tailnet.close();
        if (updateBridge != null) updateBridge.close();
        if (pendingAudioChooser != null) { pendingAudioChooser.onReceiveValue(null); pendingAudioChooser=null; }
        if (webView != null) webView.destroy();
        super.onDestroy();
    }
}