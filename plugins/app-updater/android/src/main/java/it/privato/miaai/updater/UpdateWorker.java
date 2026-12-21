package it.privato.miaai.updater;

import android.content.Context;

import androidx.annotation.NonNull;
import androidx.work.Worker;
import androidx.work.WorkerParameters;

/** Controllo periodico (ogni 12 ore) delle nuove versioni su GitHub Releases. */
public class UpdateWorker extends Worker {

    public UpdateWorker(@NonNull Context context, @NonNull WorkerParameters params) {
        super(context, params);
    }

    @NonNull
    @Override
    public Result doWork() {
        Context c = getApplicationContext();
        if (!Updater.autoCheck(c)) return Result.success();
        UpdateLogic.Release r;
        try {
            r = Updater.fetchLatest(c);
        } catch (Exception e) {
            return Result.retry();
        }
        if (UpdateLogic.isNewer(r, Updater.installedCode(c))) {
            Updater.notifyIfNew(c, r);
        }
        return Result.success();
    }
}
