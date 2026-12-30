package it.privato.miaai;

import android.content.Intent;
import android.os.Build;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.io.File;

/** Ponte JS per il download modelli con ripresa (MiaDownloadService). */
@CapacitorPlugin(name = "MiaDownload")
public class MiaDownloadPlugin extends Plugin {
    @Override public void load() {
        MiaDownloadService.listener = new MiaDownloadService.Listener() {
            @Override public void onProgress(String id, long received, long total, String state) {
                notifyListeners("downloadProgress", new JSObject()
                    .put("id", id).put("received", received).put("total", total).put("state", state));
            }
            @Override public void onDone(String id, String path) {
                notifyListeners("downloadDone", new JSObject().put("id", id).put("path", path));
            }
            @Override public void onError(String id, String message, long received) {
                notifyListeners("downloadError", new JSObject()
                    .put("id", id).put("message", message).put("received", received));
            }
        };
    }

    @PluginMethod public void start(PluginCall call) {
        Intent i = new Intent(getContext(), MiaDownloadService.class);
        i.putExtra(MiaDownloadService.EXTRA_ID, call.getString("id"));
        i.putExtra(MiaDownloadService.EXTRA_NAME, call.getString("name"));
        i.putExtra(MiaDownloadService.EXTRA_URL, call.getString("url"));
        i.putExtra(MiaDownloadService.EXTRA_SHA, call.getString("sha256"));
        Long bytes = call.getLong("bytes");
        i.putExtra(MiaDownloadService.EXTRA_BYTES, bytes == null ? 0L : bytes);
        if (Build.VERSION.SDK_INT >= 26) getContext().startForegroundService(i);
        else getContext().startService(i);
        call.resolve();
    }

    @PluginMethod public void cancel(PluginCall call) {
        Intent i = new Intent(getContext(), MiaDownloadService.class);
        i.setAction(MiaDownloadService.ACTION_CANCEL);
        getContext().startService(i);
        call.resolve();
    }

    /** Stato reale dal disco: pronto, byte già scaricati (ripresa), download attivo. */
    @PluginMethod public void status(PluginCall call) {
        String id = call.getString("id");
        File bin = MiaDownloadService.binFile(getContext().getFilesDir(), id);
        File part = MiaDownloadService.partFile(getContext().getFilesDir(), id);
        JSObject out = new JSObject();
        out.put("ready", bin.exists() && bin.length() > 0);
        out.put("path", bin.exists() ? bin.getAbsolutePath() : "");
        out.put("received", part.exists() ? part.length() : (bin.exists() ? bin.length() : 0));
        out.put("downloading", id != null && id.equals(MiaDownloadService.activeId));
        out.put("state", MiaDownloadService.activeState);
        call.resolve(out);
    }

    @PluginMethod public void deleteFiles(PluginCall call) {
        String id = call.getString("id");
        File dir = MiaDownloadService.modelDir(getContext().getFilesDir(), id);
        deleteRecursively(dir);
        call.resolve();
    }

    private void deleteRecursively(File f) {
        if (f == null || !f.exists()) return;
        File[] kids = f.listFiles();
        if (kids != null) for (File k : kids) deleteRecursively(k);
        f.delete();
    }
}
