package it.privato.miaai.updater;

import android.app.Activity;
import android.app.AlertDialog;
import android.widget.LinearLayout;
import android.widget.ProgressBar;
import android.widget.TextView;
import android.widget.Toast;

import java.io.File;
import java.util.Locale;

/**
 * Dialoghi dell'aggiornamento (controllo, download, installazione, «Novità»),
 * adattati da Ascolta (Fase 1) e Quaderno (Fase 2) con i dialoghi Android di
 * serie. Compaiono solo su richiesta (Impostazioni o tocco sulla notifica)
 * o una volta dopo un aggiornamento: la chat non viene mai interrotta.
 */
public final class UpdateDialogs {

    private UpdateDialogs() {}

    public static void checkForUpdate(Activity activity, boolean manual) {
        if (manual) Toast.makeText(activity, "Controllo aggiornamenti…", Toast.LENGTH_SHORT).show();
        new Thread(() -> {
            UpdateLogic.Release release = null;
            Exception failure = null;
            try {
                release = Updater.fetchLatest(activity);
            } catch (Exception e) {
                failure = e;
            }
            final UpdateLogic.Release r = release;
            final Exception error = failure;
            activity.runOnUiThread(() -> {
                if (activity.isFinishing()) return;
                if (error != null) {
                    if (manual) {
                        new AlertDialog.Builder(activity)
                                .setTitle("Aggiornamenti")
                                .setMessage("Controllo non riuscito: verifica la connessione e riprova."
                                        + (error.getMessage() != null ? " (" + error.getMessage() + ")" : ""))
                                .setPositiveButton("OK", null)
                                .show();
                    }
                } else if (r == null) {
                    if (manual) {
                        new AlertDialog.Builder(activity)
                                .setTitle("Aggiornamenti")
                                .setMessage("Non ci sono ancora versioni pubblicate.")
                                .setPositiveButton("OK", null)
                                .show();
                    }
                } else if (!UpdateLogic.isNewer(r, Updater.installedCode(activity))) {
                    if (manual) {
                        new AlertDialog.Builder(activity)
                                .setTitle("Sei aggiornato")
                                .setMessage("Hai già l'ultima versione (" + Updater.installedName(activity)
                                        + ", build " + Updater.installedCode(activity) + ").")
                                .setPositiveButton("OK", null)
                                .show();
                    }
                } else {
                    String notes = r.notes.trim().isEmpty()
                            ? "Miglioramenti e correzioni."
                            : r.notes.substring(0, Math.min(1200, r.notes.length()));
                    String size = r.size > 0
                            ? "\n\nDimensione: " + String.format(Locale.ITALIAN, "%.1f MB", r.size / 1048576.0)
                            : "";
                    new AlertDialog.Builder(activity)
                            .setTitle("Nuova versione: " + r.name)
                            .setMessage(notes + size)
                            .setPositiveButton("Aggiorna", (d, w) -> downloadUpdate(activity, r))
                            .setNegativeButton("Più tardi", null)
                            .show();
                }
            });
        }).start();
    }

    public static void downloadUpdate(Activity activity, UpdateLogic.Release r) {
        if (!Updater.canInstall(activity)) {
            new AlertDialog.Builder(activity)
                    .setTitle("Permesso necessario")
                    .setMessage("Per installare l'aggiornamento Android chiede di consentire a Mia AI "
                            + "di installare app sconosciute. Attivalo nella pagina che si apre, poi torna "
                            + "qui e tocca di nuovo «Aggiorna».")
                    .setPositiveButton("Apri impostazioni", (d, w) -> {
                        try {
                            activity.startActivity(Updater.installPermissionIntent(activity));
                        } catch (Exception ignored) {
                        }
                    })
                    .setNegativeButton("Annulla", null)
                    .show();
            return;
        }
        int pad = (int) (24 * activity.getResources().getDisplayMetrics().density);
        TextView label = new TextView(activity);
        label.setText("Download in corso…");
        ProgressBar bar = new ProgressBar(activity, null, android.R.attr.progressBarStyleHorizontal);
        bar.setMax(100);
        bar.setIndeterminate(true);
        LinearLayout box = new LinearLayout(activity);
        box.setOrientation(LinearLayout.VERTICAL);
        box.setPadding(pad, pad / 2, pad, 0);
        box.addView(label);
        box.addView(bar);
        AlertDialog dialog = new AlertDialog.Builder(activity)
                .setTitle("Aggiornamento " + r.name)
                .setView(box)
                .setCancelable(false)
                .show();
        new Thread(() -> {
            File apk = null;
            Exception failure = null;
            try {
                apk = Updater.download(activity, r, percent -> activity.runOnUiThread(() -> {
                    if (percent >= 0) {
                        bar.setIndeterminate(false);
                        bar.setProgress(percent);
                        label.setText("Download " + percent + "%");
                    }
                }));
            } catch (Exception e) {
                failure = e;
            }
            final File downloaded = apk;
            final Exception error = failure;
            activity.runOnUiThread(() -> {
                try {
                    dialog.dismiss();
                } catch (Exception ignored) {
                }
                if (activity.isFinishing()) return;
                if (downloaded == null) {
                    new AlertDialog.Builder(activity)
                            .setTitle("Download non riuscito")
                            .setMessage("Verifica la connessione e riprova."
                                    + (error != null && error.getMessage() != null
                                            ? " (" + error.getMessage() + ")" : ""))
                            .setPositiveButton("OK", null)
                            .show();
                    return;
                }
                if (Boolean.FALSE.equals(Updater.sameSignature(activity, downloaded))) {
                    new AlertDialog.Builder(activity)
                            .setTitle("Firma diversa")
                            .setMessage("Questa versione è firmata con una chiave diversa da quella "
                                    + "installata: Android non può installarla sopra l'app attuale.\n\n"
                                    + "Prima fai un backup completo cifrato (Impostazioni → "
                                    + "Sincronizzazione e dati → «Backup completo cifrato»), poi "
                                    + "disinstalla Mia AI, installa la nuova versione e ripristina "
                                    + "il backup: chat e chiavi tornano come prima.")
                            .setPositiveButton("OK", null)
                            .show();
                } else {
                    Updater.rememberNotes(activity, r);
                    try {
                        Updater.install(activity, downloaded);
                    } catch (Exception e) {
                        Toast.makeText(activity, "Impossibile avviare l'installazione", Toast.LENGTH_LONG).show();
                    }
                }
            });
        }).start();
    }

    /** «Novità» una volta sola dopo un aggiornamento. */
    public static void showNewsAfterUpdate(Activity activity) {
        String[] news = Updater.pendingNews(activity);
        if (news == null) return;
        String notes = news[1].substring(0, Math.min(2500, news[1].length()));
        new AlertDialog.Builder(activity)
                .setTitle("Novità di " + news[0])
                .setMessage(notes)
                .setPositiveButton("OK", null)
                .show();
    }
}
