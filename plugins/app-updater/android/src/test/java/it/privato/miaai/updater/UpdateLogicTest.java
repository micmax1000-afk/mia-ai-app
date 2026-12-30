package it.privato.miaai.updater;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertNotNull;
import static org.junit.Assert.assertNull;
import static org.junit.Assert.assertTrue;

import org.junit.Test;

/** Logica pura dell'aggiornamento, adattata dai test di Ascolta (Fase 1) e
 * Quaderno (Fase 2). In Mia AI il versionCode è il numero di esecuzione del
 * workflow, quindi il tag è v<versione>-b<run_number> senza offset. */
public class UpdateLogicTest {

    private static final String JSON =
            "{\"tag_name\":\"v0.6.0-b120\",\"name\":\"Mia AI 0.6.0 (build 120)\",\"body\":\"Novità\","
                    + "\"assets\":[{\"name\":\"notes.txt\",\"browser_download_url\":\"https://x/notes.txt\",\"size\":10},"
                    + "{\"name\":\"mia-ai.apk\",\"browser_download_url\":\"https://x/mia-ai.apk\",\"size\":8765432}]}";

    @Test
    public void numeroDiBuildDalTag() {
        assertEquals(Integer.valueOf(120), UpdateLogic.codeFromTag("v0.6.0-b120"));
        assertEquals(Integer.valueOf(119), UpdateLogic.codeFromTag(" v0.5.0-b119 "));
        assertNull(UpdateLogic.codeFromTag("v0.6.0"));
        assertNull(UpdateLogic.codeFromTag("v0.6.0-beta"));
        assertNull(UpdateLogic.codeFromTag(null));
    }

    @Test
    public void leggeLaRelease() {
        UpdateLogic.Release r = UpdateLogic.parseRelease(JSON);
        assertNotNull(r);
        assertEquals(120, r.code);
        assertEquals("v0.6.0-b120", r.tag);
        assertEquals("Mia AI 0.6.0 (build 120)", r.name);
        assertEquals("https://x/mia-ai.apk", r.apkUrl);
        assertEquals(8765432L, r.size);
        assertEquals("Novità", r.notes);
    }

    @Test
    public void senzaApkONumeroNonCeAggiornamento() {
        assertNull(UpdateLogic.parseRelease("{\"tag_name\":\"v1-b5\",\"assets\":[]}"));
        assertNull(UpdateLogic.parseRelease(
                "{\"tag_name\":\"v1\",\"assets\":[{\"name\":\"a.apk\",\"browser_download_url\":\"u\"}]}"));
        assertNull(UpdateLogic.parseRelease("non è json"));
    }

    @Test
    public void confrontoVersioni() {
        UpdateLogic.Release r = UpdateLogic.parseRelease(JSON);
        assertTrue(UpdateLogic.isNewer(r, 119));
        assertFalse(UpdateLogic.isNewer(r, 120));
        assertFalse(UpdateLogic.isNewer(r, 200));
        assertFalse(UpdateLogic.isNewer(null, 1));
    }

    @Test
    public void sceglieLaBuildPiuNuova() {
        String list = "["
                + "{\"tag_name\":\"v0.5.0-b119\",\"prerelease\":false,\"assets\":[{\"name\":\"mia-ai.apk\",\"browser_download_url\":\"u1\"}]},"
                + "{\"tag_name\":\"v0.6.0-b120\",\"prerelease\":false,\"assets\":[{\"name\":\"mia-ai.apk\",\"browser_download_url\":\"u2\"}]}"
                + "]";
        UpdateLogic.Release best = UpdateLogic.pickBest(list);
        assertNotNull(best);
        assertEquals(120, best.code);
        assertNull(UpdateLogic.pickBest("[]"));
        assertNull(UpdateLogic.pickBest("non è json"));
    }

    @Test
    public void leVersioniProvaNonSiPropongonoMai() {
        // prerelease «prova» più nuova della stabile: si propone la stabile
        String list = "["
                + "{\"tag_name\":\"v0.7.0-prova-b200\",\"prerelease\":true,\"assets\":[{\"name\":\"mia-ai.apk\",\"browser_download_url\":\"u1\"}]},"
                + "{\"tag_name\":\"v0.6.0-b120\",\"prerelease\":false,\"assets\":[{\"name\":\"mia-ai.apk\",\"browser_download_url\":\"u2\"}]}"
                + "]";
        UpdateLogic.Release best = UpdateLogic.pickBest(list);
        assertNotNull(best);
        assertEquals(120, best.code);
        // anche se per errore non fosse marcata prerelease, il tag «prova» basta a escluderla
        String soloProva = "["
                + "{\"tag_name\":\"v0.7.0-prova-b200\",\"prerelease\":false,\"assets\":[{\"name\":\"mia-ai.apk\",\"browser_download_url\":\"u1\"}]}"
                + "]";
        assertNull(UpdateLogic.pickBest(soloProva));
        assertTrue(UpdateLogic.isProva("v0.7.0-prova-b200"));
        assertFalse(UpdateLogic.isProva("v0.6.0-b120"));
    }

    @Test
    public void bozzeEPrereleaseEscluse() {
        String list = "["
                + "{\"tag_name\":\"v0.8.0-b300\",\"draft\":true,\"prerelease\":false,\"assets\":[{\"name\":\"mia-ai.apk\",\"browser_download_url\":\"u1\"}]},"
                + "{\"tag_name\":\"v0.7.0-b200\",\"draft\":false,\"prerelease\":true,\"assets\":[{\"name\":\"mia-ai.apk\",\"browser_download_url\":\"u2\"}]},"
                + "{\"tag_name\":\"v0.6.0-b120\",\"draft\":false,\"prerelease\":false,\"assets\":[{\"name\":\"mia-ai.apk\",\"browser_download_url\":\"u3\"}]}"
                + "]";
        UpdateLogic.Release best = UpdateLogic.pickBest(list);
        assertNotNull(best);
        assertEquals(120, best.code);
    }
}
