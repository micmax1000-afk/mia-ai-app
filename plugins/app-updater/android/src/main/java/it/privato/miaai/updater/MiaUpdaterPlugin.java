package it.privato.miaai.updater;

import android.Manifest;
import android.app.Activity;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.os.Build;

import androidx.core.app.ActivityCompat;
import androidx.core.content.ContextCompat;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

/**
 * Ponte tra la UI web (Impostazioni → Sincronizzazione e dati) e
 * l'aggiornamento nativo: versione installata, controllo manuale e
 * interruttore degli avvisi. All'avvio programma il controllo ogni 12 ore,
 * mostra le «Novità» una volta dopo un aggiornamento e apre il controllo
 * quando l'app viene aperta dal tocco sulla notifica di nuova versione.
 * Non tocca chat, chiavi, backup né l'uso quotidiano della chat.
 */
@CapacitorPlugin(name = "MiaUpdater")
public class MiaUpdaterPlugin extends Plugin {

    @Override
    public void load() {
        Updater.schedule(getContext());
        Activity activity = getActivity();
        if (activity == null) return;
        if (Updater.autoCheck(getContext()) && !Updater.notificationPermissionAsked(getContext())) {
            Updater.markNotificationPermissionAsked(getContext());
            requestNotificationPermission(activity);
        }
        // «Novità» una volta sola dopo un aggiornamento.
        UpdateDialogs.showNewsAfterUpdate(activity);
        handleUpdateIntent(activity.getIntent());
    }

    @Override
    public void handleOnNewIntent(Intent intent) {
        super.handleOnNewIntent(intent);
        handleUpdateIntent(intent);
    }

    /** Tocco sulla notifica di nuova versione: apre subito il controllo. */
    private void handleUpdateIntent(Intent intent) {
        if (intent == null || !intent.getBooleanExtra(Updater.EXTRA_UPDATE, false)) return;
        intent.removeExtra(Updater.EXTRA_UPDATE);
        Activity activity = getActivity();
        if (activity != null) {
            activity.runOnUiThread(() -> UpdateDialogs.checkForUpdate(activity, true));
        }
    }

    private void requestNotificationPermission(Activity activity) {
        if (Build.VERSION.SDK_INT >= 33
                && ContextCompat.checkSelfPermission(activity, Manifest.permission.POST_NOTIFICATIONS)
                        != PackageManager.PERMISSION_GRANTED) {
            ActivityCompat.requestPermissions(
                    activity, new String[]{Manifest.permission.POST_NOTIFICATIONS}, 4403);
        }
    }

    @PluginMethod
    public void getState(PluginCall call) {
        JSObject result = new JSObject();
        result.put("versionName", Updater.installedName(getContext()));
        result.put("versionCode", Updater.installedCode(getContext()));
        result.put("autoCheck", Updater.autoCheck(getContext()));
        call.resolve(result);
    }

    @PluginMethod
    public void checkNow(PluginCall call) {
        Activity activity = getActivity();
        if (activity == null) {
            call.reject("App non pronta: riprova tra un momento");
            return;
        }
        activity.runOnUiThread(() -> UpdateDialogs.checkForUpdate(activity, true));
        call.resolve();
    }

    @PluginMethod
    public void setAutoCheck(PluginCall call) {
        Boolean enabled = call.getBoolean("enabled", true);
        boolean on = enabled != null && enabled;
        Updater.setAutoCheck(getContext(), on);
        if (on) {
            Updater.markNotificationPermissionAsked(getContext());
            Activity activity = getActivity();
            if (activity != null) requestNotificationPermission(activity);
        }
        JSObject result = new JSObject();
        result.put("autoCheck", Updater.autoCheck(getContext()));
        call.resolve(result);
    }
}
