"""Aggiunge i filtri per ricevere testo, file di testo, PDF e immagini da altre app."""
from pathlib import Path

# I plugin Dust (Qwen3 offline) richiedono compileSdk 36 e minSdk 28:
# allinea le variabili generate da Capacitor senza toccare il workflow.
import re
variables = Path("android/variables.gradle")
if variables.exists():
    v = variables.read_text()
    v = re.sub(r"minSdkVersion = \d+", "minSdkVersion = 28", v)
    v = re.sub(r"compileSdkVersion = \d+", "compileSdkVersion = 36", v)
    v = re.sub(r"targetSdkVersion = \d+", "targetSdkVersion = 36", v)
    variables.write_text(v)

# I moduli Dust sono Kotlin: il progetto generato da Capacitor non dichiara
# il plugin Kotlin nel classpath, aggiungilo. Versione 2.1.21 obbligatoria:
# gli AAR Dust sono compilati con Kotlin 2.1 (metadati mv 2.1.0, stdlib
# 2.1.21) e un compilatore 1.9.x li rifiuta come incompatibili.
root_gradle = Path("android/build.gradle")
if root_gradle.exists():
    g = root_gradle.read_text()
    # AGP 8.7 non compila contro compileSdk 36: serve almeno 8.9.1
    # (Gradle 8.11.1 generato da Capacitor 7 lo supporta).
    g = re.sub(r"com\.android\.tools\.build:gradle:[0-9.]+", "com.android.tools.build:gradle:8.9.3", g)
    if "kotlin-gradle-plugin" not in g:
        g = g.replace("classpath 'com.android.tools.build:gradle:",
                      "classpath 'org.jetbrains.kotlin:kotlin-gradle-plugin:2.1.21'\n        classpath 'com.android.tools.build:gradle:", 1)
    root_gradle.write_text(g)

# Firma debug esplicita: senza signingConfig Gradle usa
# ~/.android/debug.keystore e la continuità dipende dalla copia nel
# workflow e dalla HOME del runner. Punta invece al keystore fisso del
# repo (stessa chiave di sempre, credenziali debug standard già nel
# README) e stampa l'impronta pubblica del certificato nei log CI, così
# ogni build dichiara con quale firma esce. Workflow intatto.
app_gradle = Path("android/app/build.gradle")
keystore = Path("resources/signing/miaai-debug.keystore")
if app_gradle.exists() and keystore.exists():
    ag = app_gradle.read_text()
    if "miaDebug" not in ag:
        signing = """    signingConfigs {
        miaDebug {
            storeFile file('../../resources/signing/miaai-debug.keystore')
            storePassword 'android'
            keyAlias 'androiddebugkey'
            keyPassword 'android'
        }
    }
    buildTypes {
        debug {
            signingConfig signingConfigs.miaDebug
        }
"""
        ag = ag.replace("    buildTypes {\n", signing, 1)
        app_gradle.write_text(ag)
    import subprocess
    try:
        out = subprocess.run(
            ["keytool", "-list", "-v", "-keystore", str(keystore),
             "-storepass", "android", "-alias", "androiddebugkey"],
            capture_output=True, text=True, timeout=30)
        for line in out.stdout.splitlines():
            if "SHA256:" in line:
                print("Firma APK (certificato SHA-256):", line.split("SHA256:")[1].strip())
    except Exception:
        pass

# Thread CPU: il plugin Capacitor Dust (0.2.12) non legge config.nThreads.
# Patch idempotente sul sorgente in node_modules prima della compilazione:
# LLMConfig patchato nell'AAR ha nThreads (default 0 automatico). Se la
# forma cambia, la build si ferma invece di ignorare il selettore in silenzio.
llm_plugin = Path("node_modules/dust-llm-capacitor/android/src/main/java/io/t6x/dust/capacitor/llm/LLMPlugin.kt")
if llm_plugin.exists():
    lp = llm_plugin.read_text()
    if "nThreads" not in lp:
        vecchio = '            batchSize = configObject?.getInteger("batchSize") ?: 512,\n'
        if lp.count(vecchio) != 1:
            raise SystemExit("PATCH PLUGIN DUST FALLITA: LLMConfig in LLMPlugin.kt inatteso per nThreads")
        lp = lp.replace(vecchio, vecchio + '            nThreads = configObject?.getInteger("nThreads") ?: 0,\n', 1)
        llm_plugin.write_text(lp)
    print("Plugin Dust: config.nThreads letto")

p = Path("android/app/src/main/AndroidManifest.xml")
text = p.read_text()

# Niente traffico in chiaro dall'app Android (decisione proprietario
# 2026-12-30: non usa Bridge né server http). capacitor.config.json ha
# server.cleartext=false e android.allowMixedContent=false, ma il primo
# da solo non scrive usesCleartextTraffic nel manifest generato: con
# targetSdk 36 Android blocca gia' http per default, pero' un plugin
# potrebbe dichiarare usesCleartextTraffic="true" e riaprirlo in merge.
# Forza false sull'application con tools:replace, idempotente.
if "xmlns:tools" not in text:
    text = text.replace(
        '<manifest xmlns:android="http://schemas.android.com/apk/res/android">',
        '<manifest xmlns:android="http://schemas.android.com/apk/res/android"\n'
        '    xmlns:tools="http://schemas.android.com/tools">', 1)
if 'android:usesCleartextTraffic="false"' not in text:
    text = re.sub(r'\sandroid:usesCleartextTraffic="(?:true|false)"', '', text, count=1)
    text, n = re.subn(r'(<application\b)',
                      r'\1\n        android:usesCleartextTraffic="false"'
                      r'\n        tools:replace="android:usesCleartextTraffic"',
                      text, count=1)
    if n == 0:
        raise SystemExit("application tag not found")
p.write_text(text)

# Dust Serve scarica con WorkManager in foreground service di tipo dataSync
# (ModelDownloadWorker chiama setForeground con FOREGROUND_SERVICE_TYPE_DATA_SYNC),
# ma il manifest di work-runtime dichiara SystemForegroundService SENZA
# android:foregroundServiceType. Con targetSdk 36 Android rifiuta
# startForeground con un tipo non dichiarato nel manifest
# (MissingForegroundServiceTypeException/SecurityException): il worker non
# cattura quell'eccezione e l'app si chiude appena si tocca «Scarica».
# Dichiara il tipo sul servizio e i permessi, come chiede la documentazione
# WorkManager per i foreground service.
if "SystemForegroundService" not in text:
    if "xmlns:tools" not in text:
        text = text.replace(
            '<manifest xmlns:android="http://schemas.android.com/apk/res/android">',
            '<manifest xmlns:android="http://schemas.android.com/apk/res/android"\n'
            '    xmlns:tools="http://schemas.android.com/tools">', 1)
    fgs = """
        <service
            android:name="androidx.work.impl.foreground.SystemForegroundService"
            android:foregroundServiceType="dataSync"
            tools:node="merge" />
"""
    if "</application>" not in text:
        raise SystemExit("application tag not found")
    text = text.replace("</application>", fgs + "    </application>", 1)
for perm in ("FOREGROUND_SERVICE", "FOREGROUND_SERVICE_DATA_SYNC", "POST_NOTIFICATIONS"):
    if f"android.permission.{perm}" not in text:
        text = text.replace(
            "</manifest>",
            f'    <uses-permission android:name="android.permission.{perm}" />\n</manifest>', 1)
p.write_text(text)

# Downloader modelli locale (ripresa con Range anche dopo redirect HF,
# riprove automatiche): copia le sorgenti Java nel progetto generato,
# dichiara il foreground service dataSync e registra il plugin Capacitor
# in MainActivity. Il workflow CI non si tocca.
import shutil
native_src = Path("native/mia-download/java/it/privato/miaai")
native_dst = Path("android/app/src/main/java/it/privato/miaai")
if native_src.exists():
    native_dst.mkdir(parents=True, exist_ok=True)
    for java_file in native_src.glob("*.java"):
        shutil.copyfile(java_file, native_dst / java_file.name)
    text = p.read_text()
    if "MiaDownloadService" not in text:
        service = """
        <service
            android:name="it.privato.miaai.MiaDownloadService"
            android:foregroundServiceType="dataSync"
            android:exported="false" />
"""
        text = text.replace("</application>", service + "    </application>", 1)
        p.write_text(text)
    main_activity = native_dst / "MainActivity.java"
    if main_activity.exists():
        ma = main_activity.read_text()
        if "MiaDownloadPlugin" not in ma:
            if "import android.os.Bundle;" not in ma:
                ma = ma.replace("import com.getcapacitor.BridgeActivity;",
                                "import android.os.Bundle;\nimport com.getcapacitor.BridgeActivity;", 1)
            ma = re.sub(r"(public class MainActivity extends BridgeActivity \{)",
                        r"\1\n    @Override\n    public void onCreate(Bundle savedInstanceState) {\n"
                        r"        registerPlugin(MiaDownloadPlugin.class);\n"
                        r"        super.onCreate(savedInstanceState);\n    }", ma, count=1)
            main_activity.write_text(ma)

if "android.intent.action.SEND" in text:
    raise SystemExit(0)
snippet = """
            <intent-filter>
                <action android:name="android.intent.action.SEND" />
                <category android:name="android.intent.category.DEFAULT" />
                <data android:mimeType="text/plain" />
            </intent-filter>
            <intent-filter>
                <action android:name="android.intent.action.SEND" />
                <category android:name="android.intent.category.DEFAULT" />
                <data android:mimeType="image/*" />
            </intent-filter>
            <intent-filter>
                <action android:name="android.intent.action.SEND" />
                <category android:name="android.intent.category.DEFAULT" />
                <data android:mimeType="text/*" />
            </intent-filter>
            <intent-filter>
                <action android:name="android.intent.action.SEND" />
                <category android:name="android.intent.category.DEFAULT" />
                <data android:mimeType="application/pdf" />
            </intent-filter>
"""
updated = text.replace("</activity>", snippet + "        </activity>", 1)
if updated == text:
    raise SystemExit("activity tag not found")
p.write_text(updated)
