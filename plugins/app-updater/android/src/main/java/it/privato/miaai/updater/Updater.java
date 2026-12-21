package it.privato.miaai.updater;

import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.PackageInfo;
import android.content.pm.PackageManager;
import android.content.pm.Signature;
import android.net.Uri;
import android.os.Build;

import androidx.core.app.NotificationCompat;
import androidx.core.app.NotificationManagerCompat;
import androidx.core.content.FileProvider;
import androidx.work.Constraints;
import androidx.work.ExistingPeriodicWorkPolicy;
import androidx.work.NetworkType;
import androidx.work.PeriodicWorkRequest;
import androidx.work.WorkManager;

import java.io.BufferedReader;
import java.io.File;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.io.InputStreamReader;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.util.HashSet;
import java.util.Set;
import java.util.concurrent.TimeUnit;

/**
 * Controllo aggiornamenti dalle GitHub Releases (stile web-launcher/Ascolta,
 * Fase 1; Quaderno, Fase 2). Ogni push su main pubblica una release
 * v<versione>-b<run_number> con l'APK e il versionCode installato è proprio
 * il run_number: qui si confrontano i due numeri. Non tocca chat, chiavi,
 * backup né impostazioni dell'app: usa solo le sue preferenze private
 * («miaai_update») e la cache update/.
 */
public final class Updater {

    public static final String REPO = "micmax1000-afk/mia-ai-app";
    public static final String EXTRA_UPDATE = "miaai_update";
    private static final String CHANNEL = "aggiornamenti";
    private static final String WORK = "miaai_update_check";
    private static final String PREFS = "miaai_update";
    private static final int NOTIF_ID = 4403;

    private Updater() {}

    private static SharedPreferences prefs(Context c) {
        return c.getSharedPreferences(PREFS, Context.MODE_PRIVATE);
    }

    public static long installedCode(Context c) {
        try {
            PackageInfo pi = c.getPackageManager().getPackageInfo(c.getPackageName(), 0);
            return Build.VERSION.SDK_INT >= 28 ? pi.getLongVersionCode() : pi.versionCode;
        } catch (Exception e) {
            return 0L;
        }
    }

    public static String installedName(Context c) {
        try {
            String name = c.getPackageManager().getPackageInfo(c.getPackageName(), 0).versionName;
            return name != null ? name : "?";
        } catch (Exception e) {
            return "?";
        }
    }

    public static boolean autoCheck(Context c) {
        return prefs(c).getBoolean("auto", true);
    }

    public static void setAutoCheck(Context c, boolean on) {
        prefs(c).edit().putBoolean("auto", on).apply();
        schedule(c);
    }

    /** Chiamata di rete: da eseguire fuori dal thread principale. */
    public static UpdateLogic.Release fetchLatest(Context c) throws Exception {
        HttpURLConnection conn = (HttpURLConnection) new URL(
                "https://api.github.com/repos/" + REPO + "/releases?per_page=15").openConnection();
        conn.setConnectTimeout(10000);
        conn.setReadTimeout(15000);
        conn.setRequestProperty("Accept", "application/vnd.github+json");
        conn.setRequestProperty("User-Agent", "MiaAI-Updater");
        try {
            int status = conn.getResponseCode();
            if (status == 404) return null;
            if (status < 200 || status > 299) {
                throw new IllegalStateException("GitHub ha risposto HTTP " + status);
            }
            StringBuilder body = new StringBuilder();
            try (BufferedReader reader = new BufferedReader(
                    new InputStreamReader(conn.getInputStream(), StandardCharsets.UTF_8))) {
                String line;
                while ((line = reader.readLine()) != null) body.append(line);
            }
            prefs(c).edit().putLong("last", System.currentTimeMillis()).apply();
            return UpdateLogic.pickBest(body.toString());
        } finally {
            conn.disconnect();
        }
    }

    public interface Progress {
        /** 0..100, oppure -1 se la dimensione è ignota. */
        void onProgress(int percent);
    }

    /** Scarica l'APK nella cache (cartella update/). */
    public static File download(Context c, UpdateLogic.Release r, Progress progress) throws Exception {
        File dir = new File(c.getCacheDir(), "update");
        //noinspection ResultOfMethodCallIgnored
        dir.mkdirs();
        File[] old = dir.listFiles();
        if (old != null) {
            for (File f : old) {
                //noinspection ResultOfMethodCallIgnored
                f.delete();
            }
        }
        File out = new File(dir, "mia-ai-" + r.code + ".apk");
        String url = r.apkUrl;
        if (url == null || !url.startsWith("https://")) {
            throw new IllegalStateException("Indirizzo di download non sicuro");
        }
        HttpURLConnection conn;
        int hops = 0;
        while (true) { // GitHub rimanda al suo server dei file: seguiamo i rimandi a mano (https -> https)
            conn = (HttpURLConnection) new URL(url).openConnection();
            conn.setInstanceFollowRedirects(false);
            conn.setConnectTimeout(15000);
            conn.setReadTimeout(30000);
            conn.setRequestProperty("User-Agent", "MiaAI-Updater");
            int status = conn.getResponseCode();
            if (status >= 300 && status <= 399 && hops++ < 5) {
                String location = conn.getHeaderField("Location");
                conn.disconnect();
                if (location == null || !location.startsWith("https://")) {
                    conn.disconnect();
                    throw new IllegalStateException("Download non riuscito (HTTP " + status + ")");
                }
                url = location;
                continue;
            }
            if (status != 200) {
                conn.disconnect();
                throw new IllegalStateException("Download non riuscito (HTTP " + status + ")");
            }
            break;
        }
        long total = conn.getContentLengthLong();
        if (total <= 0) total = r.size;
        try (InputStream input = conn.getInputStream();
             FileOutputStream output = new FileOutputStream(out)) {
            byte[] buf = new byte[64 * 1024];
            long done = 0;
            int last = -2;
            int n;
            while ((n = input.read(buf)) >= 0) {
                output.write(buf, 0, n);
                done += n;
                int p = total > 0 ? (int) (done * 100 / total) : -1;
                if (p != last) {
                    last = p;
                    progress.onProgress(p);
                }
            }
        } finally {
            conn.disconnect();
        }
        if (out.length() == 0 || (r.size > 0 && out.length() != r.size)) {
            //noinspection ResultOfMethodCallIgnored
            out.delete();
            throw new IllegalStateException("Download incompleto: riprova");
        }
        return out;
    }

    /**
     * True se l'APK scaricato è firmato con la stessa chiave dell'app
     * installata (aggiornamento senza disinstallare); null se non si riesce
     * a leggere una delle due firme.
     */
    @SuppressWarnings("deprecation")
    public static Boolean sameSignature(Context c, File apk) {
        try {
            PackageManager pm = c.getPackageManager();
            Set<String> downloaded;
            Set<String> installed;
            if (Build.VERSION.SDK_INT >= 28) {
                PackageInfo a = pm.getPackageArchiveInfo(apk.getPath(), PackageManager.GET_SIGNING_CERTIFICATES);
                PackageInfo b = pm.getPackageInfo(c.getPackageName(), PackageManager.GET_SIGNING_CERTIFICATES);
                if (a == null || a.signingInfo == null || b.signingInfo == null) return null;
                downloaded = signatureSet(a.signingInfo.getApkContentsSigners());
                installed = signatureSet(b.signingInfo.getApkContentsSigners());
            } else {
                PackageInfo a = pm.getPackageArchiveInfo(apk.getPath(), PackageManager.GET_SIGNATURES);
                PackageInfo b = pm.getPackageInfo(c.getPackageName(), PackageManager.GET_SIGNATURES);
                if (a == null) return null;
                downloaded = signatureSet(a.signatures);
                installed = signatureSet(b.signatures);
            }
            if (downloaded == null || installed == null) return null;
            return downloaded.equals(installed);
        } catch (Exception e) {
            return null;
        }
    }

    private static Set<String> signatureSet(Signature[] signatures) {
        if (signatures == null) return null;
        Set<String> set = new HashSet<>();
        for (Signature s : signatures) set.add(s.toCharsString());
        return set;
    }

    public static boolean canInstall(Context c) {
        return c.getPackageManager().canRequestPackageInstalls();
    }

    public static Intent installPermissionIntent(Context c) {
        return new Intent(android.provider.Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES,
                Uri.parse("package:" + c.getPackageName()));
    }

    public static void install(Context c, File apk) {
        Uri uri = FileProvider.getUriForFile(c, c.getPackageName() + ".fileprovider", apk);
        c.startActivity(new Intent(Intent.ACTION_VIEW)
                .setDataAndType(uri, "application/vnd.android.package-archive")
                .addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_ACTIVITY_NEW_TASK));
    }

    /** Controllo periodico ogni 12 ore (se l'avviso è acceso); da chiamare all'apertura dell'app. */
    public static void schedule(Context c) {
        WorkManager wm = WorkManager.getInstance(c);
        if (!autoCheck(c)) {
            wm.cancelUniqueWork(WORK);
            return;
        }
        PeriodicWorkRequest req = new PeriodicWorkRequest.Builder(UpdateWorker.class, 12, TimeUnit.HOURS)
                .setConstraints(new Constraints.Builder()
                        .setRequiredNetworkType(NetworkType.CONNECTED)
                        .build())
                .build();
        wm.enqueueUniquePeriodicWork(WORK, ExistingPeriodicWorkPolicy.KEEP, req);
    }

    /** Avvisa di una nuova versione una sola volta per build; toccando la notifica si apre il controllo. */
    public static void notifyIfNew(Context c, UpdateLogic.Release r) {
        SharedPreferences p = prefs(c);
        if (p.getInt("notified", 0) >= r.code) return;
        // Senza permesso notifiche non si segna la build come avvisata:
        // l'avviso potrà comparire al controllo successivo, una volta sola.
        if (!NotificationManagerCompat.from(c).areNotificationsEnabled()) return;
        NotificationManager nm = c.getSystemService(NotificationManager.class);
        if (nm == null) return;
        nm.createNotificationChannel(new NotificationChannel(
                CHANNEL, "Aggiornamenti", NotificationManager.IMPORTANCE_DEFAULT));
        // MainActivity è generata in CI (android/ non è nel repo): si apre
        // l'app con l'intent di lancio e il plugin legge l'extra al tocco.
        Intent i = c.getPackageManager().getLaunchIntentForPackage(c.getPackageName());
        if (i == null) return;
        i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_SINGLE_TOP)
                .putExtra(EXTRA_UPDATE, true);
        PendingIntent pi = PendingIntent.getActivity(c, NOTIF_ID, i,
                PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT);
        android.app.Notification n = new NotificationCompat.Builder(c, CHANNEL)
                .setSmallIcon(android.R.drawable.stat_sys_download_done)
                .setContentTitle("Nuova versione di Mia AI")
                .setContentText(r.name + ": tocca per aggiornare")
                .setAutoCancel(true)
                .setContentIntent(pi)
                .build();
        try {
            nm.notify(NOTIF_ID, n);
            p.edit().putInt("notified", r.code).apply();
        } catch (SecurityException ignored) {
            // Senza permesso notifiche l'avviso semplicemente non compare.
        }
    }

    /** Il permesso notifiche si chiede una volta sola, per non disturbare l'uso quotidiano. */
    public static boolean notificationPermissionAsked(Context c) {
        return prefs(c).getBoolean("notifAsked", false);
    }

    public static void markNotificationPermissionAsked(Context c) {
        prefs(c).edit().putBoolean("notifAsked", true).apply();
    }

    /** Note della versione in installazione, da mostrare una volta dopo l'aggiornamento («Novità»). */
    public static void rememberNotes(Context c, UpdateLogic.Release r) {
        prefs(c).edit()
                .putInt("notesCode", r.code)
                .putString("notes", r.notes)
                .putString("notesName", r.name)
                .apply();
    }

    /**
     * Restituisce {nome, note} se l'app è appena stata aggiornata e le novità
     * non sono ancora state mostrate, altrimenti null.
     */
    public static String[] pendingNews(Context c) {
        SharedPreferences p = prefs(c);
        int now = (int) installedCode(c);
        int seen = p.getInt("seenCode", 0);
        p.edit().putInt("seenCode", now).apply();
        if (seen == 0 || seen >= now) return null;
        String notes = p.getString("notes", null);
        if (notes == null || notes.trim().isEmpty() || p.getInt("notesCode", 0) != now) return null;
        String name = p.getString("notesName", null);
        return new String[]{name != null ? name : installedName(c), notes};
    }
}
