package it.privato.miaai;

import android.app.Activity;
import android.content.ContentResolver;
import android.content.ContentValues;
import android.content.Intent;
import android.database.Cursor;
import android.net.Uri;
import android.os.Build;
import android.provider.MediaStore;
import android.provider.OpenableColumns;
import androidx.activity.result.ActivityResult;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.ActivityCallback;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.io.OutputStream;
import java.security.MessageDigest;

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


    /** Salva una copia verificata in Download/Mia AI modelli (MediaStore, nessun permesso). */
    @PluginMethod public void exportModel(PluginCall call) {
        final String id = call.getString("id");
        final String fileName = safeFileName(call.getString("fileName"));
        final String sha = call.getString("sha256");
        File bin = MiaDownloadService.binFile(getContext().getFilesDir(), id);
        if (!bin.exists() || bin.length() <= 0) { call.reject("file modello non trovato"); return; }
        if (Build.VERSION.SDK_INT < 29) { call.reject("salvataggio in Download non disponibile su questa versione Android"); return; }
        new Thread(() -> {
            Uri uri = null;
            try {
                ContentResolver resolver = getContext().getContentResolver();
                ContentValues values = new ContentValues();
                values.put(MediaStore.Downloads.DISPLAY_NAME, fileName);
                values.put(MediaStore.Downloads.MIME_TYPE, "application/octet-stream");
                values.put(MediaStore.Downloads.RELATIVE_PATH, "Download/Mia AI modelli");
                values.put(MediaStore.Downloads.IS_PENDING, 1);
                uri = resolver.insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, values);
                if (uri == null) throw new Exception("Android non ha creato il file in Download");
                long copied;
                String digest;
                try (InputStream in = new FileInputStream(bin); OutputStream out = resolver.openOutputStream(uri, "w")) {
                    if (out == null) throw new Exception("Android non ha aperto il file in Download");
                    CopyResult r = copyWithProgress(id, "export", in, out, bin.length());
                    copied = r.bytes; digest = r.sha256;
                }
                if (copied != bin.length()) throw new Exception("copia incompleta: " + copied + " byte su " + bin.length());
                if (sha != null && !sha.isEmpty() && !sha.equalsIgnoreCase(digest)) throw new Exception("checksum diverso: copia non verificata");
                ContentValues done = new ContentValues();
                done.put(MediaStore.Downloads.IS_PENDING, 0);
                resolver.update(uri, done, null, null);
                call.resolve(new JSObject().put("uri", uri.toString()).put("fileName", fileName)
                    .put("bytes", copied).put("sha256", digest).put("folder", "Download/Mia AI modelli"));
            } catch (Exception e) {
                if (uri != null) { try { getContext().getContentResolver().delete(uri, null, null); } catch (Exception ignored) {} }
                call.reject(shortMsg(e));
            }
        }, "mia-export-model").start();
    }

    /** Importa un GGUF scelto dall'utente: copia, magic GGUF, spazio e SHA facoltativa. */
    @PluginMethod public void importModel(PluginCall call) {
        Intent intent = new Intent(Intent.ACTION_OPEN_DOCUMENT);
        intent.addCategory(Intent.CATEGORY_OPENABLE);
        intent.setType("*/*");
        intent.putExtra(Intent.EXTRA_MIME_TYPES, new String[]{"application/octet-stream", "*/*"});
        startActivityForResult(call, intent, "importModelResult");
    }

    @ActivityCallback public void importModelResult(PluginCall call, ActivityResult result) {
        if (result.getResultCode() != Activity.RESULT_OK || result.getData() == null || result.getData().getData() == null) {
            call.reject("importazione annullata");
            return;
        }
        final Uri uri = result.getData().getData();
        final String id = call.getString("id");
        final String sha = call.getString("sha256");
        new Thread(() -> {
            File temp = null;
            try {
                String displayName = queryDisplayName(uri);
                if (displayName == null || !displayName.toLowerCase().endsWith(".gguf")) throw new Exception("scegli un file .gguf");
                long declared = querySize(uri);
                File dir = MiaDownloadService.modelDir(getContext().getFilesDir(), id);
                if (!dir.exists() && !dir.mkdirs()) throw new Exception("cartella modello non creata");
                long usable = getContext().getFilesDir().getUsableSpace();
                if (declared > 0 && usable < declared + 100L * 1024L * 1024L) throw new Exception("spazio insufficiente sul telefono");
                temp = new File(dir, id + ".bin.import");
                if (temp.exists()) temp.delete();
                long copied; String digest;
                try (InputStream in = getContext().getContentResolver().openInputStream(uri);
                     OutputStream out = new FileOutputStream(temp)) {
                    if (in == null) throw new Exception("file scelto non leggibile");
                    CopyResult r = copyWithProgress(id, "import", in, out, declared);
                    copied = r.bytes; digest = r.sha256;
                    if (!"GGUF".equals(r.magic)) throw new Exception("il file scelto non è un modello GGUF valido");
                }
                if (declared > 0 && copied != declared) throw new Exception("copia incompleta: " + copied + " byte su " + declared);
                if (sha != null && !sha.isEmpty() && !sha.equalsIgnoreCase(digest)) throw new Exception("checksum diverso: file non importato");
                File bin = MiaDownloadService.binFile(getContext().getFilesDir(), id);
                if (bin.exists() && !bin.delete()) throw new Exception("vecchio file modello non sostituibile");
                if (!temp.renameTo(bin)) throw new Exception("modello importato non spostabile nella cartella Mia");
                call.resolve(new JSObject().put("path", bin.getAbsolutePath()).put("fileName", displayName)
                    .put("bytes", copied).put("sha256", digest));
            } catch (Exception e) {
                if (temp != null && temp.exists()) temp.delete();
                call.reject(shortMsg(e));
            }
        }, "mia-import-model").start();
    }

    private static class CopyResult { long bytes; String sha256; String magic; }
    private CopyResult copyWithProgress(String id, String kind, InputStream in, OutputStream out, long total) throws Exception {
        MessageDigest md = MessageDigest.getInstance("SHA-256");
        byte[] buffer = new byte[262144];
        byte[] magic = new byte[4];
        long copied = 0;
        long lastEmit = 0;
        int n;
        while ((n = in.read(buffer)) != -1) {
            if (copied < 4) {
                int take = (int) Math.min(4 - copied, n);
                System.arraycopy(buffer, 0, magic, (int) copied, take);
            }
            out.write(buffer, 0, n);
            md.update(buffer, 0, n);
            copied += n;
            long now = System.currentTimeMillis();
            if (now - lastEmit >= 500) {
                lastEmit = now;
                notifyListeners("fileProgress", new JSObject().put("id", id).put("kind", kind)
                    .put("received", copied).put("total", total));
            }
        }
        out.flush();
        CopyResult r = new CopyResult();
        r.bytes = copied;
        r.magic = new String(magic, "UTF-8");
        StringBuilder sb = new StringBuilder();
        for (byte b : md.digest()) sb.append(String.format("%02x", b));
        r.sha256 = sb.toString();
        notifyListeners("fileProgress", new JSObject().put("id", id).put("kind", kind)
            .put("received", copied).put("total", total > 0 ? total : copied));
        return r;
    }
    private String queryDisplayName(Uri uri) {
        try (Cursor c = getContext().getContentResolver().query(uri, null, null, null, null)) {
            if (c != null && c.moveToFirst()) {
                int i = c.getColumnIndex(OpenableColumns.DISPLAY_NAME);
                if (i >= 0) return c.getString(i);
            }
        } catch (Exception ignored) {}
        return null;
    }
    private long querySize(Uri uri) {
        try (Cursor c = getContext().getContentResolver().query(uri, null, null, null, null)) {
            if (c != null && c.moveToFirst()) {
                int i = c.getColumnIndex(OpenableColumns.SIZE);
                if (i >= 0 && !c.isNull(i)) return c.getLong(i);
            }
        } catch (Exception ignored) {}
        return 0;
    }
    private static String safeFileName(String name) {
        String n = name == null ? "modello.gguf" : name.replaceAll("[^A-Za-z0-9._-]+", "-");
        if (!n.toLowerCase().endsWith(".gguf")) n += ".gguf";
        return n;
    }
    private static String shortMsg(Exception e) {
        String m = e.getMessage();
        return (m == null || m.isEmpty()) ? e.getClass().getSimpleName() : m;
    }

    private void deleteRecursively(File f) {
        if (f == null || !f.exists()) return;
        File[] kids = f.listFiles();
        if (kids != null) for (File k : kids) deleteRecursively(k);
        f.delete();
    }
}
