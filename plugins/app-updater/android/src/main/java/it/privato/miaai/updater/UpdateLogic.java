package it.privato.miaai.updater;

import org.json.JSONArray;
import org.json.JSONObject;

import java.util.regex.Matcher;
import java.util.regex.Pattern;

/**
 * Logica pura dell'aggiornamento (niente classi Android): provata dai test
 * unitari. Adattata da Ascolta (Fase 1) e Quaderno (Fase 2), con org.json.
 */
public final class UpdateLogic {

    public static final class Release {
        public final String tag;
        public final int code;
        public final String name;
        public final String notes;
        public final String apkUrl;
        public final long size;

        public Release(String tag, int code, String name, String notes, String apkUrl, long size) {
            this.tag = tag;
            this.code = code;
            this.name = name;
            this.notes = notes;
            this.apkUrl = apkUrl;
            this.size = size;
        }
    }

    private static final Pattern BUILD_SUFFIX = Pattern.compile("-b(\\d+)$");

    private UpdateLogic() {}

    /** "v1.3.0-b1020" -> 1020; null se il tag non ha il numero di build. */
    public static Integer codeFromTag(String tag) {
        if (tag == null) return null;
        Matcher m = BUILD_SUFFIX.matcher(tag.trim());
        if (!m.find()) return null;
        try {
            return Integer.parseInt(m.group(1));
        } catch (NumberFormatException e) {
            return null;
        }
    }

    /** Le versioni di prova (chiave di firma temporanea) non si propongono mai. */
    public static boolean isProva(String tag) {
        return tag != null && tag.contains("-prova");
    }

    /** Legge il JSON di una release GitHub. Null se manca l'APK o il numero di build. */
    public static Release parseRelease(String json) {
        try {
            return parseRelease(new JSONObject(json));
        } catch (Exception e) {
            return null;
        }
    }

    static Release parseRelease(JSONObject o) {
        try {
            String tag = o.optString("tag_name", "");
            Integer code = codeFromTag(tag);
            if (code == null) return null;
            JSONArray assets = o.optJSONArray("assets");
            if (assets == null) return null;
            JSONObject apk = null;
            for (int i = 0; i < assets.length(); i++) {
                JSONObject a = assets.optJSONObject(i);
                if (a != null && a.optString("name", "").endsWith(".apk")) {
                    apk = a;
                    break;
                }
            }
            if (apk == null) return null;
            String url = apk.optString("browser_download_url", "");
            if (url.isEmpty()) return null;
            String name = o.optString("name", "");
            if (name.isEmpty()) name = tag;
            return new Release(tag, code, name, o.optString("body", ""), url, apk.optLong("size", 0L));
        } catch (Exception e) {
            return null;
        }
    }

    public static boolean isNewer(Release release, long installedCode) {
        return release != null && release.code > installedCode;
    }

    /**
     * Dall'elenco delle release GitHub: la build più nuova, escluse bozze,
     * prerelease e versioni «prova». Null se non c'è nessuna release valida.
     */
    public static Release pickBest(String jsonArray) {
        try {
            JSONArray arr = new JSONArray(jsonArray);
            Release best = null;
            for (int i = 0; i < arr.length(); i++) {
                JSONObject o = arr.optJSONObject(i);
                if (o == null) continue;
                if (o.optBoolean("prerelease", false)) continue;
                if (o.optBoolean("draft", false)) continue;
                if (isProva(o.optString("tag_name", ""))) continue;
                Release r = parseRelease(o);
                if (r != null && (best == null || r.code > best.code)) best = r;
            }
            return best;
        } catch (Exception e) {
            return null;
        }
    }
}
