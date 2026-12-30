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
