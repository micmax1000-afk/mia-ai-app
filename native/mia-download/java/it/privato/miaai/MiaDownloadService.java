package it.privato.miaai;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.Service;
import android.content.Intent;
import android.content.pm.ServiceInfo;
import android.os.Build;
import android.os.IBinder;
import java.io.File;
import java.io.FileInputStream;
import java.io.InputStream;
import java.io.RandomAccessFile;
import java.net.HttpURLConnection;
import java.net.URL;
import java.security.MessageDigest;

/**
 * Download modelli offline con ripresa vera: file .part conservato,
 * header Range ripresentato anche dopo i redirect di Hugging Face
 * (gestiti a mano: HttpURLConnection li segue perdendo gli header),
 * riprove automatiche con attesa crescente, verifica SHA-256 finale.
 * Il file pronto finisce in filesDir/models/<id>/<id>.bin, lo stesso
 * posto che Dust Serve si aspetta per dichiarare il modello pronto.
 */
public class MiaDownloadService extends Service {
    public static final String EXTRA_ID = "id";
    public static final String EXTRA_NAME = "name";
    public static final String EXTRA_URL = "url";
    public static final String EXTRA_SHA = "sha256";
    public static final String EXTRA_BYTES = "bytes";
    public static final String ACTION_CANCEL = "it.privato.miaai.DOWNLOAD_CANCEL";
    private static final String CHANNEL = "mia-download-modelli";
    private static final int NOTIF_ID = 4711;
    private static final int MAX_ATTEMPTS = 30;

    public interface Listener {
        void onProgress(String id, long received, long total, String state);
        void onDone(String id, String path);
        void onError(String id, String message, long received);
    }
    public static volatile Listener listener;
    public static volatile String activeId = null;
    public static volatile long activeReceived = 0;
    public static volatile String activeState = "";

    private volatile boolean cancelled = false;
    private Thread thread;

    @Override public IBinder onBind(Intent intent) { return null; }

    @Override public int onStartCommand(Intent intent, int flags, int startId) {
        if (intent != null && ACTION_CANCEL.equals(intent.getAction())) {
            cancelled = true;
            return START_NOT_STICKY;
        }
        if (intent == null) return START_NOT_STICKY;
        final String id = intent.getStringExtra(EXTRA_ID);
        final String name = intent.getStringExtra(EXTRA_NAME);
        final String url = intent.getStringExtra(EXTRA_URL);
        final String sha = intent.getStringExtra(EXTRA_SHA);
        final long bytes = intent.getLongExtra(EXTRA_BYTES, 0);
        if (id == null || url == null) { stopSelf(); return START_NOT_STICKY; }
        if (id.equals(activeId) && thread != null && thread.isAlive()) return START_STICKY;
        cancelled = false;
        activeId = id;
        activeState = "download";
        startForegroundWith(name, 0, bytes);
        thread = new Thread(() -> runDownload(id, name, url, sha, bytes), "mia-download");
        thread.start();
        return START_STICKY;
    }

    public static File modelDir(File filesDir, String id) { return new File(new File(filesDir, "models"), id); }
    public static File partFile(File filesDir, String id) { return new File(modelDir(filesDir, id), id + ".bin.part"); }
    public static File binFile(File filesDir, String id) { return new File(modelDir(filesDir, id), id + ".bin"); }

    private void runDownload(String id, String name, String url, String sha, long bytes) {
        File part = partFile(getFilesDir(), id);
        File bin = binFile(getFilesDir(), id);
        try {
            if (!part.getParentFile().exists()) part.getParentFile().mkdirs();
            long received = part.exists() ? part.length() : 0;
            if (bytes > 0 && received > bytes) { part.delete(); received = 0; }
            int attempt = 0;
            // bytes == 0: modello personalizzato, totale sconosciuto finché
            // il server non lo dichiara (Content-Length / Content-Range).
            long total = bytes;
            while (total == 0 || received < total) {
                if (cancelled) { emit(id, received, total, "cancelled"); return; }
                try {
                    long[] out = downloadOnce(id, name, url, part, received, total);
                    received = out[0];
                    if (out[1] > 0) total = out[1];
                    attempt = 0;
                    if (total == 0) total = received; // stream finito senza totale dichiarato: completo
                } catch (Exception e) {
                    if (cancelled) { emit(id, part.exists() ? part.length() : received, total, "cancelled"); return; }
                    attempt++;
                    received = part.exists() ? part.length() : received;
                    if (attempt > MAX_ATTEMPTS) {
                        emitError(id, "rete non raggiungibile dopo molte riprove (" + shortMsg(e) + ")", received);
                        return;
                    }
                    long wait = Math.min(60000L, 5000L << Math.min(4, attempt - 1));
                    activeState = "retry";
                    emit(id, received, total, "retry");
                    notifyProgress(name, received, total, "Connessione interrotta: riprovo da solo tra " + (wait / 1000) + " s, dai " + mb(received) + " già scaricati");
                    try { Thread.sleep(wait); } catch (InterruptedException ie) { return; }
                }
            }
            // Verifica integrità in streaming, mai file intero in memoria.
            activeState = "verify";
            emit(id, received, total, "verify");
            notifyProgress(name, received, total, "Verifica integrità del file…");
            // SHA facoltativa per i personalizzati: senza impronta niente
            // controllo, lo dichiara l'interfaccia prima del download.
            String digest = (sha == null || sha.isEmpty()) ? "" : sha256(part);
            if (sha != null && !sha.isEmpty() && !sha.equalsIgnoreCase(digest)) {
                part.delete();
                emitError(id, "checksum diverso: file rimosso, non verrà usato", 0);
                return;
            }
            if (bin.exists()) bin.delete();
            if (!part.renameTo(bin)) throw new Exception("impossibile spostare il file scaricato");
            activeReceived = received;
            Listener l = listener;
            if (l != null) l.onDone(id, bin.getAbsolutePath());
        } catch (Exception e) {
            emitError(id, shortMsg(e), part.exists() ? part.length() : 0);
        } finally {
            activeId = null;
            activeState = "";
            stopForeground(STOP_FOREGROUND_REMOVE);
            stopSelf();
        }
    }

    /** Ritorna {ricevuti, totale} — totale 0 se il server non lo dichiara. */
    private long[] downloadOnce(String id, String name, String url, File part, long received, long bytes) throws Exception {
        HttpURLConnection conn = openFollowingRedirects(url, received);
        int code = conn.getResponseCode();
        if (code == 416 && received >= bytes && bytes > 0) { conn.disconnect(); return new long[]{received, bytes}; }
        if (received > 0 && code == 200) {
            // Il server ha ignorato Range: si riparte da zero solo in questo caso.
            received = 0;
        } else if (code != 200 && code != 206) {
            conn.disconnect();
            throw new Exception("HTTP " + code);
        }
        long total = bytes;
        String range = conn.getHeaderField("Content-Range");
        if (range != null && range.contains("/")) {
            try { total = Long.parseLong(range.substring(range.lastIndexOf('/') + 1).trim()); } catch (Exception ignored) {}
        }
        if (total == 0) {
            long len = conn.getContentLengthLong();
            if (len > 0) total = (code == 206 ? received : 0) + len;
        }
        long lastEmit = 0;
        try (InputStream in = conn.getInputStream();
             RandomAccessFile out = new RandomAccessFile(part, "rw")) {
            if (received == 0) out.setLength(0); else out.seek(received);
            byte[] buffer = new byte[262144];
            int n;
            while ((n = in.read(buffer)) != -1) {
                if (cancelled) throw new Exception("annullato");
                out.write(buffer, 0, n);
                received += n;
                activeReceived = received;
                long now = System.currentTimeMillis();
                if (now - lastEmit >= 500) {
                    lastEmit = now;
                    activeState = "download";
                    emit(id, received, total, "download");
                    notifyProgress(name, received, total, null);
                }
            }
            out.getFD().sync();
        } finally {
            conn.disconnect();
        }
        if (total > 0 && received < total) throw new Exception("connessione chiusa a " + mb(received) + " di " + mb(total));
        return new long[]{received, total};
    }

    /** Redirect gestiti a mano per non perdere l'header Range (Hugging Face risponde 302 verso il CDN). */
    private HttpURLConnection openFollowingRedirects(String url, long received) throws Exception {
        String current = url;
        for (int hop = 0; hop < 8; hop++) {
            HttpURLConnection conn = (HttpURLConnection) new URL(current).openConnection();
            conn.setInstanceFollowRedirects(false);
            conn.setConnectTimeout(20000);
            conn.setReadTimeout(60000);
            conn.setRequestProperty("User-Agent", "MiaAI-Android/0.5 (download modello offline)");
            conn.setRequestProperty("Accept-Encoding", "identity");
            if (received > 0) conn.setRequestProperty("Range", "bytes=" + received + "-");
            int code = conn.getResponseCode();
            if (code == 301 || code == 302 || code == 303 || code == 307 || code == 308) {
                String loc = conn.getHeaderField("Location");
                conn.disconnect();
                if (loc == null) throw new Exception("redirect senza destinazione");
                current = new URL(new URL(current), loc).toString();
                continue;
            }
            return conn;
        }
        throw new Exception("troppi redirect");
    }

    private String sha256(File f) throws Exception {
        MessageDigest md = MessageDigest.getInstance("SHA-256");
        try (InputStream in = new FileInputStream(f)) {
            byte[] buffer = new byte[262144];
            int n;
            while ((n = in.read(buffer)) != -1) md.update(buffer, 0, n);
        }
        StringBuilder sb = new StringBuilder();
        for (byte b : md.digest()) sb.append(String.format("%02x", b));
        return sb.toString();
    }

    private void emit(String id, long received, long total, String state) {
        Listener l = listener;
        if (l != null) l.onProgress(id, received, total, state);
    }
    private void emitError(String id, String message, long received) {
        Listener l = listener;
        if (l != null) l.onError(id, message, received);
    }
    private static String shortMsg(Exception e) {
        String m = e.getMessage();
        return (m == null || m.isEmpty()) ? e.getClass().getSimpleName() : m;
    }
    private static String mb(long n) { return Math.round(n / 1e6) + " MB"; }

    private void startForegroundWith(String name, long received, long total) {
        NotificationManager nm = (NotificationManager) getSystemService(NOTIFICATION_SERVICE);
        if (Build.VERSION.SDK_INT >= 26 && nm.getNotificationChannel(CHANNEL) == null) {
            nm.createNotificationChannel(new NotificationChannel(CHANNEL, "Download modelli offline", NotificationManager.IMPORTANCE_LOW));
        }
        Notification notif = buildNotification(name, received, total, null);
        if (Build.VERSION.SDK_INT >= 29) startForeground(NOTIF_ID, notif, ServiceInfo.FOREGROUND_SERVICE_TYPE_DATA_SYNC);
        else startForeground(NOTIF_ID, notif);
    }
    private void notifyProgress(String name, long received, long total, String text) {
        NotificationManager nm = (NotificationManager) getSystemService(NOTIFICATION_SERVICE);
        nm.notify(NOTIF_ID, buildNotification(name, received, total, text));
    }
    private Notification buildNotification(String name, long received, long total, String text) {
        int pct = total > 0 ? (int) Math.min(100, received * 100 / total) : 0;
        Notification.Builder b = Build.VERSION.SDK_INT >= 26
            ? new Notification.Builder(this, CHANNEL) : new Notification.Builder(this);
        return b.setContentTitle("Scarico " + name)
            .setContentText(text != null ? text : total > 0 ? pct + "% · " + mb(received) + " di " + mb(total) : mb(received) + " scaricati")
            .setSmallIcon(android.R.drawable.stat_sys_download)
            .setOngoing(true)
            .setOnlyAlertOnce(true)
            .setProgress(100, pct, total <= 0)
            .build();
    }
}
