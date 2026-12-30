package cn.study.germanwords;

import android.app.Activity;
import android.content.Intent;
import android.content.res.AssetFileDescriptor;
import android.content.res.Configuration;
import android.database.Cursor;
import android.graphics.Color;
import android.media.MediaPlayer;
import android.net.Uri;
import android.os.Bundle;
import android.provider.DocumentsContract;
import android.provider.OpenableColumns;
import android.util.Base64;
import android.webkit.ConsoleMessage;
import android.webkit.JavascriptInterface;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.FrameLayout;
import org.json.JSONArray;
import org.json.JSONObject;
import java.io.*;
import java.nio.charset.StandardCharsets;
import java.util.*;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.zip.InflaterInputStream;
import java.util.zip.Inflater;

/** Offline Android host. Only packaged assets and app-private imports are exposed. */
public class MainActivity extends Activity {
    static final String HOST = "appassets.androidplatform.net";
    static final int FOLDER = 101, FILES = 102, BACKUP = 103;
    WebView web;
    private FrameLayout root;
    private MediaPlayer player;
    private UpdateManager updates;
    private float playbackRate = 1f;
    private boolean audioPrepared;
    private final ExecutorService worker = Executors.newSingleThreadExecutor();
    private final ExecutorService feedbackWorker = Executors.newSingleThreadExecutor();
    private volatile boolean destroyed;
    private final java.util.concurrent.atomic.AtomicBoolean feedbackBusy = new java.util.concurrent.atomic.AtomicBoolean();

    @Override public void onCreate(Bundle state) {
        super.onCreate(state);
        web = new WebView(this);
        root = new FrameLayout(this);
        root.addView(web, new FrameLayout.LayoutParams(FrameLayout.LayoutParams.MATCH_PARENT, FrameLayout.LayoutParams.MATCH_PARENT));
        setContentView(root);
        applyDarkMode(isSystemDark());
        // Android 15 edge-to-edge: keep every control inside system bar / cutout insets.
        root.setOnApplyWindowInsetsListener((view, insets) -> {
            view.setPadding(insets.getSystemWindowInsetLeft(), insets.getSystemWindowInsetTop(),
                    insets.getSystemWindowInsetRight(), insets.getSystemWindowInsetBottom());
            return insets;
        });
        root.requestApplyInsets();
        WebSettings settings = web.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true);
        settings.setTextZoom(Math.round(getResources().getConfiguration().fontScale * 100));
        settings.setAllowFileAccess(false);
        settings.setAllowContentAccess(false);
        settings.setAllowFileAccessFromFileURLs(false);
        settings.setAllowUniversalAccessFromFileURLs(false);
        settings.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
        settings.setMediaPlaybackRequiresUserGesture(false);
        WebView.setWebContentsDebuggingEnabled((getApplicationInfo().flags & android.content.pm.ApplicationInfo.FLAG_DEBUGGABLE) != 0);
        web.addJavascriptInterface(new AndroidBridge(), "Android");
        web.setWebViewClient(new WebViewClient() {
            @Override public void onPageFinished(WebView view, String url) {
                applyTextScale(getResources().getConfiguration().fontScale);
            }
            @Override public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest request) {
                return resource(request.getUrl());
            }
            @Override public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                return !isLocal(request.getUrl());
            }
            @Override public boolean shouldOverrideUrlLoading(WebView view, String url) {
                return !isLocal(Uri.parse(url));
            }
            @Override public boolean onRenderProcessGone(WebView view, android.webkit.RenderProcessGoneDetail detail) {
                recreate();
                return true;
            }
        });
        web.setWebChromeClient(new WebChromeClient() {
            @Override public boolean onConsoleMessage(ConsoleMessage message) {
                android.util.Log.d("GermanWords", message.message() + " @" + message.lineNumber());
                return true;
            }
        });
        updates=new UpdateManager(this);
        web.loadUrl("https://" + HOST + "/assets/web/index.html");
        updates.check(false);
    }

    void applyTextScale(float scale) {
        web.getSettings().setTextZoom(Math.round(scale * 100));
        web.evaluateJavascript("document.documentElement.classList.toggle('large-text'," + (scale >= 1.3f) + ")", null);
    }
    @Override public void onConfigurationChanged(Configuration config) {
        super.onConfigurationChanged(config);
        applyTextScale(config.fontScale);
        web.evaluateJavascript("if(typeof syncSystemTheme==='function')syncSystemTheme()", null);
    }

    private boolean isSystemDark() {
        return (getResources().getConfiguration().uiMode & Configuration.UI_MODE_NIGHT_MASK) == Configuration.UI_MODE_NIGHT_YES;
    }
    private void applyDarkMode(boolean dark) {
        int color=dark?Color.rgb(21,29,25):Color.rgb(246,247,242);
        root.setBackgroundColor(color);
        web.setBackgroundColor(color);
        getWindow().setStatusBarColor(color);
        getWindow().setNavigationBarColor(!dark && android.os.Build.VERSION.SDK_INT<26?Color.rgb(33,61,51):color);
        android.view.View decor=getWindow().getDecorView();
        int flags=decor.getSystemUiVisibility();
        int light=android.view.View.SYSTEM_UI_FLAG_LIGHT_STATUS_BAR;
        if(android.os.Build.VERSION.SDK_INT>=26)light|=android.view.View.SYSTEM_UI_FLAG_LIGHT_NAVIGATION_BAR;
        decor.setSystemUiVisibility(dark?flags & ~light:flags | light);
    }

    private boolean isLocal(Uri uri) { return "https".equals(uri.getScheme()) && HOST.equals(uri.getHost()); }
    private File privateFile(String path) throws IOException {
        File root = new File(getFilesDir(), "library").getCanonicalFile();
        File file = new File(root, path).getCanonicalFile();
        if (!file.getPath().startsWith(root.getPath() + File.separator)) throw new IOException("Invalid path");
        return file;
    }
    private WebResourceResponse resource(Uri uri) {
        try {
            if (!isLocal(uri)) throw new IOException("External request blocked");
            String path = uri.getPath();
            InputStream input;
            if (path.startsWith("/assets/web/")) {
                String name = path.substring("/assets/".length());
                if (name.contains("..")) throw new IOException("Invalid path");
                input = getAssets().open(name);
            } else if (path.startsWith("/library/")) {
                input = new FileInputStream(privateFile(path.substring(9)));
            } else throw new IOException("Missing resource");
            String mime = path.endsWith(".html") ? "text/html" : path.endsWith(".css") ? "text/css" :
                    path.endsWith(".js") ? "application/javascript" : path.endsWith(".json") ? "application/json" :
                    path.endsWith(".svg") ? "image/svg+xml" : path.endsWith(".webp") ? "image/webp" : "application/octet-stream";
            return new WebResourceResponse(mime, "UTF-8", input);
        } catch (IOException error) {
            return new WebResourceResponse("text/plain", "UTF-8", 404, "Not Found", Collections.emptyMap(), new ByteArrayInputStream(new byte[0]));
        }
    }

    private void js(String code) { runOnUiThread(() -> { if (!destroyed) web.evaluateJavascript(code, null); }); }
    private void notice(String text, String kind) { js("notify(" + JSONObject.quote(text) + "," + JSONObject.quote(kind) + ")"); }
    public class AndroidBridge {
        @JavascriptInterface public void submitFeedback(String message,String userAgent) {
            if(destroyed || !feedbackBusy.compareAndSet(false,true))return;
            feedbackWorker.execute(() -> {
                boolean success=false;
                try { FeedbackSender.send(MainActivity.this,message,userAgent);success=true; }
                catch(Exception ignored) { /* Report only a generic failure to the local form. */ }
                finally { feedbackBusy.set(false); }
                js("finishFeedback("+success+")");
            });
        }
        @JavascriptInterface public void checkForUpdates() { runOnUiThread(() -> updates.check(true)); }
        @JavascriptInterface public String getUpdateChannel() { return updates.channel(); }
        @JavascriptInterface public boolean setUpdateChannel(String channel) { return updates.setChannel(channel); }
        @JavascriptInterface public void setPlaybackRate(double rate) {
            float valid = rate==0.75 || rate==1 || rate==1.25 || rate==1.5 ? (float)rate : 1f;
            runOnUiThread(() -> {
                playbackRate=valid;
                try { if(player!=null && audioPrepared && player.isPlaying()) applyPlaybackRate(player); }
                catch(IllegalStateException ignored) { /* An asynchronous decoder error may have completed first. */ }
            });
        }
        @JavascriptInterface public boolean isSystemDark() { return MainActivity.this.isSystemDark(); }
        @JavascriptInterface public void setDarkMode(boolean dark) { runOnUiThread(() -> applyDarkMode(dark)); }
        @JavascriptInterface public String manifest() {
            try {
                JSONArray all;
                try (InputStream in = getAssets().open("web/manifest.json")) {
                    all = new JSONArray(new String(read(in, 4*1024*1024), StandardCharsets.UTF_8));
                }
                File file = new File(getFilesDir(), "import-manifest.json");
                if (file.exists()) {
                    try (InputStream in = new FileInputStream(file)) {
                        JSONArray imported = new JSONArray(new String(read(in, 4*1024*1024), StandardCharsets.UTF_8));
                        for (int i=0; i<imported.length(); i++) all.put(imported.get(i));
                    }
                }
                return all.toString();
            } catch (Exception e) { return "[]"; }
        }
        // Deflate is decoded by Java, so XLSX works with older Android System WebViews too.
        @JavascriptInterface public String inflate(String encoded) {
            Inflater inflater = new Inflater(true);
            try (InputStream in = new InflaterInputStream(new ByteArrayInputStream(Base64.decode(encoded, Base64.DEFAULT)), inflater)) {
                return Base64.encodeToString(read(in, 32*1024*1024), Base64.NO_WRAP);
            } catch (Exception e) { return ""; } finally { inflater.end(); }
        }
        @JavascriptInterface public void importFolder() { runOnUiThread(() -> choose(FOLDER)); }
        @JavascriptInterface public void importFiles() { runOnUiThread(() -> choose(FILES)); }
        @JavascriptInterface public void stopAudio() { runOnUiThread(() -> releaseAudio()); }
        @JavascriptInterface public void play(String url) { runOnUiThread(() -> playAudio(url)); }
        @JavascriptInterface public void exportBackup(String data) {
            if (data.length() > 4*1024*1024) return;
            worker.execute(() -> {
                try (OutputStream out = new FileOutputStream(pendingBackup())) {
                    out.write(data.getBytes(StandardCharsets.UTF_8));
                } catch (IOException e) { notice("备份失败：" + e.getMessage(), "error"); return; }
                runOnUiThread(() -> {
                    if (destroyed) return;
                    Intent intent = new Intent(Intent.ACTION_CREATE_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE)
                            .setType("application/json").putExtra(Intent.EXTRA_TITLE, "german-words-backup.json");
                    try { startActivityForResult(intent, BACKUP); } catch (Exception e) { notice("没有可用的文件管理器", "error"); }
                });
            });
        }
    }
    private File pendingBackup() { return new File(getCacheDir(), "pending-backup.json"); }
    private static byte[] read(InputStream input, int limit) throws IOException {
        ByteArrayOutputStream out = new ByteArrayOutputStream();
        byte[] buffer = new byte[16384];
        int count;
        while ((count=input.read(buffer))!=-1) {
            if (out.size()+count > limit) throw new IOException("文件过大");
            out.write(buffer,0,count);
        }
        return out.toByteArray();
    }
    private void choose(int type) {
        Intent intent;
        if (type == FOLDER) intent = new Intent(Intent.ACTION_OPEN_DOCUMENT_TREE);
        else intent = new Intent(Intent.ACTION_OPEN_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE)
                .setType("*/*").putExtra(Intent.EXTRA_ALLOW_MULTIPLE, true);
        intent.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
        try { startActivityForResult(intent,type); } catch (Exception e) { notice("没有可用的文件选择器", "error"); }
    }
    @Override protected void onActivityResult(int request,int result,Intent data) {
        super.onActivityResult(request,result,data);
        if (result!=RESULT_OK || data==null) {
            if (request==BACKUP) pendingBackup().delete();
            return;
        }
        if (request==BACKUP) {
            try (InputStream in = new FileInputStream(pendingBackup()); OutputStream out=getContentResolver().openOutputStream(data.getData())) {
                if (out == null) throw new IOException("无法写入文件");
                out.write(read(in, 4*1024*1024));
                notice("学习进度已备份", "info");
            } catch (Exception e) { notice("备份失败："+e.getMessage(),"error"); }
            pendingBackup().delete();
            return;
        }
        if (request!=FOLDER && request!=FILES) return;
        js("setImportBusy(true)");
        worker.execute(() -> importDocuments(request,data));
    }
    private static boolean supported(String name) { return name.toLowerCase(Locale.ROOT).matches(".*\\.(xlsx|mp3|m4a|wav|ogg|oga|opus|aac|flac|json)$"); }
    private String displayName(Uri uri) {
        try (Cursor c=getContentResolver().query(uri,new String[]{OpenableColumns.DISPLAY_NAME},null,null,null)) {
            if (c!=null && c.moveToFirst()) return c.getString(0);
        } catch (Exception ignored) { }
        return "import.xlsx";
    }
    private void importDocuments(int request,Intent data) {
        android.util.Log.d("GermanWords", "Import start: " + request);
        File session = new File(new File(getFilesDir(),"library"), UUID.randomUUID().toString());
        JSONArray entries = new JSONArray();
        boolean committed = false;
        boolean restoredBackup = false;
        try {
            if (!session.mkdirs()) throw new IOException("无法创建导入目录");
            if (request==FOLDER) {
                Uri tree=data.getData();
                scanTree(tree,DocumentsContract.getTreeDocumentId(tree),"",session,entries,0);
            } else {
                List<Uri> uris=new ArrayList<>();
                if (data.getClipData()!=null) for(int i=0;i<data.getClipData().getItemCount();i++) uris.add(data.getClipData().getItemAt(i).getUri());
                else if(data.getData()!=null) uris.add(data.getData());
                for(Uri uri:uris) if(copyDocument(uri,displayName(uri),session,entries)) restoredBackup = true;
            }
            if (entries.length()==0) {
                if(!restoredBackup) notice("没有找到支持的文件", "warn");
                return;
            }
            JSONArray all=new JSONArray();
            File manifest=new File(getFilesDir(),"import-manifest.json");
            if(manifest.exists()) try(InputStream in=new FileInputStream(manifest)) { all=new JSONArray(new String(read(in,4*1024*1024),StandardCharsets.UTF_8)); }
            for(int i=0;i<entries.length();i++) all.put(entries.get(i));
            File tmp=new File(getFilesDir(),"import-manifest.tmp");
            try(OutputStream out=new FileOutputStream(tmp)) { out.write(all.toString().getBytes(StandardCharsets.UTF_8)); }
            if(!tmp.renameTo(manifest)) throw new IOException("无法保存导入记录");
            committed = true;
            android.util.Log.d("GermanWords", "Import committed: " + entries.length() + " files");
            js("reloadLibrary(true)");
            notice("已导入，词表和音频已保存到手机", "info");
        } catch(Exception e) { android.util.Log.e("GermanWords", "Import failed", e); notice("导入失败："+e.getMessage(),"error"); }
        finally { if (!committed) deleteSession(session); js("setImportBusy(false)"); }
    }
    private void deleteSession(File file) {
        File[] children=file.listFiles();
        if(children!=null) for(File child:children) deleteSession(child);
        if(file.exists() && !file.delete()) android.util.Log.w("GermanWords","Unable to remove failed import staging file");
    }
    private void scanTree(Uri tree,String id,String parent,File session,JSONArray entries,int depth) throws Exception {
        if(depth>32 || entries.length()>5000) throw new IOException("文件夹层级或文件数过多");
        Uri children=DocumentsContract.buildChildDocumentsUriUsingTree(tree,id);
        try(Cursor cursor=getContentResolver().query(children,new String[]{DocumentsContract.Document.COLUMN_DOCUMENT_ID,DocumentsContract.Document.COLUMN_DISPLAY_NAME,DocumentsContract.Document.COLUMN_MIME_TYPE},null,null,null)) {
            if(cursor==null) throw new IOException("无法读取文件夹");
            while(cursor.moveToNext()) {
                String childId=cursor.getString(0),name=cursor.getString(1),mime=cursor.getString(2);
                String path=parent+name;
                if(DocumentsContract.Document.MIME_TYPE_DIR.equals(mime)) scanTree(tree,childId,path+"/",session,entries,depth+1);
                else if(supported(name) && !name.toLowerCase(Locale.ROOT).endsWith(".json")) {
                    copyDocument(DocumentsContract.buildDocumentUriUsingTree(tree,childId),path,session,entries);
                }
            }
        }
    }
    private boolean copyDocument(Uri uri,String path,File session,JSONArray entries) throws Exception {
        String name=path.substring(path.lastIndexOf('/')+1);
        if(!supported(name)) return false;
        try(InputStream in=getContentResolver().openInputStream(uri)) {
            if(in==null) throw new IOException("无法读取 "+name);
            if(name.toLowerCase(Locale.ROOT).endsWith(".json")) {
                String content=new String(read(in,4*1024*1024),StandardCharsets.UTF_8);
                js("restoreBackup("+JSONObject.quote(content)+")");
                return true;
            }
            File file=privateFile(session.getName()+"/"+path);
            if (!file.getCanonicalPath().startsWith(session.getCanonicalPath() + File.separator)) throw new IOException("无效的文件名");
            File parent=file.getParentFile();
            if(!parent.exists() && !parent.mkdirs()) throw new IOException("无法保存文件");
            try(OutputStream out=new FileOutputStream(file)) {
                byte[] buffer = new byte[16384]; int size = 0, count;
                while ((count=in.read(buffer))!=-1) {
                    size += count;
                    if (size > 32*1024*1024) throw new IOException("文件过大");
                    out.write(buffer, 0, count);
                }
            }
            JSONObject entry=new JSONObject();
            entry.put("name",name).put("path",session.getName()+"/"+path).put("url","/library/"+session.getName()+"/"+path).put("imported",true);
            entries.put(entry);
        }
        return false;
    }
    private void playAudio(String url) {
        releaseAudio();
        try {
            Uri uri=Uri.parse(url);
            if(!isLocal(uri)) throw new IOException("找不到本地音频");
            player=new MediaPlayer();
            String path=uri.getPath();
            if(path.startsWith("/assets/web/")) {
                try(AssetFileDescriptor fd=getAssets().openFd(path.substring(8))) { player.setDataSource(fd.getFileDescriptor(),fd.getStartOffset(),fd.getLength()); }
            } else if(path.startsWith("/library/")) player.setDataSource(privateFile(path.substring(9)).getPath());
            else throw new IOException("找不到本地音频");
            player.setOnPreparedListener(p -> {
                if (p == player) {
                    audioPrepared=true;
                    applyPlaybackRate(p);
                    p.start();
                }
            });
            player.setOnCompletionListener(p -> { if(p==player) releaseAudio(); });
            player.setOnErrorListener((p,what,extra) -> { if (p == player) { releaseAudio(); notice("音频无法播放，请检查文件格式", "error"); } return true; });
            player.prepareAsync();
        } catch(Exception e) { releaseAudio(); notice("音频加载失败："+e.getMessage(),"error"); }
    }
    private void applyPlaybackRate(MediaPlayer audio) {
        try { audio.setPlaybackParams(new android.media.PlaybackParams().setSpeed(playbackRate).setPitch(1f)); }
        catch(IllegalArgumentException | IllegalStateException e) { notice("设备不支持此语速", "warn"); }
    }
    private void releaseAudio() { if(player!=null) { player.release(); player=null; } audioPrepared=false; }
    @Override public void onBackPressed() { web.evaluateJavascript("typeof handleAndroidBack==='function' && handleAndroidBack()", value -> { if(!"true".equals(value)) super.onBackPressed(); }); }
    @Override protected void onPause() { super.onPause(); web.evaluateJavascript("if(typeof pauseStudyAudio==='function')pauseStudyAudio()",null); releaseAudio(); web.onPause(); }
    @Override protected void onResume() { super.onResume(); if(web!=null) web.onResume(); if(updates!=null)updates.resumeInstall(); }
    @Override protected void onDestroy() { destroyed=true; if(updates!=null)updates.close(); releaseAudio(); worker.shutdown(); feedbackWorker.shutdown(); web.removeJavascriptInterface("Android"); web.destroy(); super.onDestroy(); }
}
