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

p = Path("android/app/src/main/AndroidManifest.xml")
text = p.read_text()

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
