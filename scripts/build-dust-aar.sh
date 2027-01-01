#!/usr/bin/env bash
# Costruisce in CI un AAR dust-llm-kotlin patchato, senza fork.
#
# Perché: dust-llm-capacitor 0.2.12 dipende da io.t6x.dust:dust-llm-kotlin:0.2.3
# (verificato in android/build.gradle del pacchetto npm). In quel codice
# nativeTokenize chiama llama_tokenize(..., parse_special=false): i marcatori
# costruiti da Mia (<|im_start|> ecc.) non diventano token speciali veri.
# Qui compiliamo lo stesso commit con parse_special=true, conversione
# UTF-8 corretta in ingresso/uscita JNI e backend Vulkan acceso
# (GGML_VULKAN=ON: a monte è OFF, quindi nGpuLayers=-1 da solo non
# userebbe nessuna GPU). Se una patch non si applica
# esattamente, la build FALLISCE: mai un AAR mezzo patchato in silenzio.
set -euo pipefail

# Versioni fissate (commit, non branch/tag mobili).
DUST_KOTLIN_REPO="https://github.com/rogelioRuiz/dust-llm-kotlin.git"
DUST_KOTLIN_COMMIT="51c6a8e5b19062963d1a98a6ac37b9d85eefc062"   # tag 0.2.3
DUST_SWIFT_REPO="https://github.com/rogelioRuiz/dust-llm-swift.git"
# Commit coevo esatto del Kotlin sopra (stesso messaggio/ora, tag 0.2.2):
# il workflow di pubblicazione Dust clona dust-llm-swift senza pin, quindi
# il pin esatto dell'AAR Maven non è dichiarato a monte; questo è il
# fratello contemporaneo verificabile. CMake legge llama.cpp da qui.
DUST_SWIFT_COMMIT="b614c57ed73c318170048d99a20be2002c28f691"
LLAMA_CPP_COMMIT="4d828bd1ab52773ba9570cc008cf209eb4a8b2f5"    # submodule in dust-llm-swift
NDK_VERSION="27.0.12077973"
CMAKE_VERSION="3.22.1"

CACHE_DIR="${MIA_DUST_AAR_CACHE:-$HOME/.cache/mia-dust-aar}"
AAR_OUT="$CACHE_DIR/dust-llm-kotlin-0.2.3-patchato.aar"
META_OUT="$CACHE_DIR/dust-llm-kotlin-0.2.3-patchato.meta"
WORK_DIR="${RUNNER_TEMP:-/tmp}/mia-dust-aar-src"
SCRIPT_SHA="$(sha256sum "$0" | awk '{print $1}')"

meta_attesa() {
  printf 'kotlin=%s\nswift=%s\nllama=%s\nndk=%s\ncmake=%s\nscript=%s\n' \
    "$DUST_KOTLIN_COMMIT" "$DUST_SWIFT_COMMIT" "$LLAMA_CPP_COMMIT" \
    "$NDK_VERSION" "$CMAKE_VERSION" "$SCRIPT_SHA"
}

if [ -f "$AAR_OUT" ] && [ -f "$META_OUT" ] && [ "$(cat "$META_OUT")" = "$(meta_attesa)" ]; then
  echo "MIA_DUST_AAR_PATCHATO cache=hit percorso=$AAR_OUT sha256=$(sha256sum "$AAR_OUT" | awk '{print $1}')"
  echo "MIA_DUST_AAR_PATCHATO pin kotlin=$DUST_KOTLIN_COMMIT swift=$DUST_SWIFT_COMMIT llama=$LLAMA_CPP_COMMIT"
  exit 0
fi

clone_pin() { # repo commit destinazione
  rm -rf "$3"
  git init -q "$3"
  git -C "$3" remote add origin "$1"
  git -C "$3" fetch -q --depth 1 origin "$2"
  git -C "$3" checkout -q FETCH_HEAD
  test "$(git -C "$3" rev-parse HEAD)" = "$2"
}

mkdir -p "$CACHE_DIR" "$WORK_DIR"
# CMake di dust-llm-kotlin cerca ../../../../dust-llm-swift: fratelli.
clone_pin "$DUST_KOTLIN_REPO" "$DUST_KOTLIN_COMMIT" "$WORK_DIR/dust-llm-kotlin"
clone_pin "$DUST_SWIFT_REPO" "$DUST_SWIFT_COMMIT" "$WORK_DIR/dust-llm-swift"
git -C "$WORK_DIR/dust-llm-swift" submodule update -q --init --depth 1 native/llama.cpp
test "$(git -C "$WORK_DIR/dust-llm-swift/native/llama.cpp" rev-parse HEAD)" = "$LLAMA_CPP_COMMIT"
grep -q "Apache License" "$WORK_DIR/dust-llm-kotlin/LICENSE"
grep -q "Apache License" "$WORK_DIR/dust-llm-swift/LICENSE"

# glslc serve a ggml-vulkan per compilare gli shader: sta nell'NDK
# (shader-tools). Senza, la build deve fallire, non produrre un AAR CPU.
SDK_ROOT="${ANDROID_SDK_ROOT:-${ANDROID_HOME:-}}"
GLSLC=""
for cand in "$SDK_ROOT/ndk/$NDK_VERSION/shader-tools/linux-x86_64/glslc" \
            "$SDK_ROOT/ndk/$NDK_VERSION/shader-tools/darwin-x86_64/glslc"; do
  if [ -n "$SDK_ROOT" ] && [ -x "$cand" ]; then GLSLC="$cand"; break; fi
done
if [ -z "$GLSLC" ]; then
  if [ "${MIA_DUST_AAR_PATCH_ONLY:-}" = "1" ]; then
    GLSLC="/percorso/ndk/shader-tools/glslc"
    echo "MIA_DUST_AAR_PATCHATO patch-only: glslc NDK non trovato qui, uso segnaposto $GLSLC"
  else
    echo "PATCH DUST FALLITA: glslc non trovato nell'NDK $NDK_VERSION (SDK_ROOT=$SDK_ROOT)" >&2
    exit 1
  fi
fi
echo "MIA_DUST_AAR_PATCHATO glslc=$GLSLC"

python3 - "$WORK_DIR/dust-llm-kotlin" "$NDK_VERSION" "$CMAKE_VERSION" "$GLSLC" <<'PY'
import pathlib, sys
root = pathlib.Path(sys.argv[1]); ndk, cmake, glslc = sys.argv[2], sys.argv[3], sys.argv[4]
jni = root / "src/main/cpp/llama_jni.cpp"
s = jni.read_text()

def segmento(s, inizio, fine):
    a = s.index(inizio); b = s.index(fine, a)
    return a, b, s[a:b]

# 1) parse_special=false -> true: esattamente 2 chiamate in nativeTokenize.
a, b, seg = segmento(s, "Java_io_t6x_dust_llm_LlamaJNI_nativeTokenize",
                        "Java_io_t6x_dust_llm_LlamaJNI_nativeDetokenize")
vecchio = "llama_tokenize(vocab, raw, text_len"
if seg.count(vecchio) != 2 or seg.count("add_special, false") != 2:
    raise SystemExit("PATCH DUST FALLITA: attese 2 chiamate llama_tokenize parse_special=false in nativeTokenize, trovate %d/%d" % (seg.count(vecchio), seg.count("add_special, false")))
seg = seg.replace("add_special, false", "add_special, true")

# 2) Ingresso prompt in UTF-8 vero: GetStringUTFChars dà Modified UTF-8
# (emoji = coppie surrogate codificate male per llama.cpp). Usa getBytes.
ingresso_vecchio = """    const llama_vocab * vocab = llama_model_get_vocab(state->model);
    const char * raw = env->GetStringUTFChars(text, nullptr);
    if (raw == nullptr) {
        return nullptr;
    }

    const int32_t text_len = env->GetStringUTFLength(text);"""
ingresso_nuovo = """    const llama_vocab * vocab = llama_model_get_vocab(state->model);
    // UTF-8 vero (non Modified UTF-8 di GetStringUTFChars): emoji e
    // lettere accentate devono arrivare a llama.cpp come byte UTF-8.
    jclass string_class = env->FindClass("java/lang/String");
    jmethodID get_bytes = string_class == nullptr ? nullptr
        : env->GetMethodID(string_class, "getBytes", "(Ljava/lang/String;)[B");
    jstring charset = env->NewStringUTF("UTF-8");
    jbyteArray text_bytes = (get_bytes == nullptr || charset == nullptr) ? nullptr
        : static_cast<jbyteArray>(env->CallObjectMethod(text, get_bytes, charset));
    if (text_bytes == nullptr) {
        return nullptr;
    }
    const int32_t text_len = env->GetArrayLength(text_bytes);
    std::vector<char> text_buffer(text_len > 0 ? text_len : 1, 0);
    if (text_len > 0) {
        env->GetByteArrayRegion(text_bytes, 0, text_len,
                                reinterpret_cast<jbyte *>(text_buffer.data()));
    }
    const char * raw = text_buffer.data();"""
if seg.count(ingresso_vecchio) != 1:
    raise SystemExit("PATCH DUST FALLITA: blocco ingresso nativeTokenize non trovato esattamente una volta")
seg = seg.replace(ingresso_vecchio, ingresso_nuovo)
if seg.count("env->ReleaseStringUTFChars(text, raw);") != 1:
    raise SystemExit("PATCH DUST FALLITA: ReleaseStringUTFChars in nativeTokenize non trovato esattamente una volta")
seg = seg.replace("    env->ReleaseStringUTFChars(text, raw);\n", "")
s = s[:a] + seg + s[b:]

# 3) Uscita detokenize in UTF-8 vero: NewStringUTF vuole Modified UTF-8 e
# abortisce su byte spezzati/invalidi (crash Redmi). Byte array + charset:
# i byte invalidi diventano carattere di sostituzione, mai abort.
a, b, seg = segmento(s, "Java_io_t6x_dust_llm_LlamaJNI_nativeDetokenize",
                        "Java_io_t6x_dust_llm_LlamaJNI_nativeGenerate(")
uscita_vecchia = """    env->ReleaseIntArrayElements(tokens, data, JNI_ABORT);
    buffer[length] = '\\0';
    return env->NewStringUTF(buffer.data());"""
uscita_nuova = """    env->ReleaseIntArrayElements(tokens, data, JNI_ABORT);
    // UTF-8 vero via byte array + charset: emoji/accentate integre,
    // byte invalidi sostituiti da Java, niente abort Modified UTF-8.
    jbyteArray bytes = env->NewByteArray(length);
    if (bytes == nullptr) {
        return nullptr;
    }
    if (length > 0) {
        env->SetByteArrayRegion(bytes, 0, length,
                                reinterpret_cast<const jbyte *>(buffer.data()));
    }
    jclass string_class = env->FindClass("java/lang/String");
    jmethodID ctor = string_class == nullptr ? nullptr
        : env->GetMethodID(string_class, "<init>", "([BLjava/lang/String;)V");
    jstring charset = env->NewStringUTF("UTF-8");
    if (ctor == nullptr || charset == nullptr) {
        return nullptr;
    }
    return static_cast<jstring>(env->NewObject(string_class, ctor, bytes, charset));"""
if seg.count(uscita_vecchia) != 1:
    raise SystemExit("PATCH DUST FALLITA: uscita nativeDetokenize NewStringUTF non trovata esattamente una volta")
seg = seg.replace(uscita_vecchia, uscita_nuova)
s = s[:a] + seg + s[b:]
jni.write_text(s)

# 4) NDK/CMake pinnati nel progetto Dust (fallisce se la forma cambia).
gradle = root / "build.gradle"
g = gradle.read_text()
if g.count("compileSdk 36") != 1 or "ndkVersion" in g:
    raise SystemExit("PATCH DUST FALLITA: build.gradle Dust inatteso (compileSdk/ndkVersion)")
g = g.replace("    compileSdk 36\n",
              "    compileSdk 36\n    ndkVersion '%s'\n" % ndk, 1)
vecchio_cmake = "        cmake {\n            path file('src/main/cpp/CMakeLists.txt')\n        }"
nuovo_cmake = "        cmake {\n            version '%s'\n            path file('src/main/cpp/CMakeLists.txt')\n        }" % cmake
if g.count(vecchio_cmake) != 1:
    raise SystemExit("PATCH DUST FALLITA: blocco cmake in build.gradle Dust non trovato esattamente una volta")
g = g.replace(vecchio_cmake, nuovo_cmake, 1)
# 5) Backend Vulkan acceso + percorso glslc dell'NDK per gli shader.
g = gradle.read_text()
vecchi_arg = 'arguments "-DANDROID_STL=c++_shared"'
if g.count(vecchi_arg) != 1:
    raise SystemExit("PATCH DUST FALLITA: arguments CMake in build.gradle Dust non trovati esattamente una volta")
g = g.replace(vecchi_arg, 'arguments "-DANDROID_STL=c++_shared", "-DVulkan_GLSLC_EXECUTABLE=%s"' % glslc, 1)
gradle.write_text(g)
cmake_file = root / "src/main/cpp/CMakeLists.txt"
c = cmake_file.read_text()
if c.count("set(GGML_VULKAN OFF") != 1:
    raise SystemExit("PATCH DUST FALLITA: GGML_VULKAN OFF non trovato esattamente una volta in CMakeLists.txt")
c = c.replace("set(GGML_VULKAN OFF", "set(GGML_VULKAN ON", 1)
cmake_file.write_text(c)
print("PATCH DUST applicata: parse_special=true x2, UTF-8 ingresso/uscita, Vulkan ON, NDK/CMake pinnati")
PY

if [ "${MIA_DUST_AAR_PATCH_ONLY:-}" = "1" ]; then
  grep -c "add_special, true" "$WORK_DIR/dust-llm-kotlin/src/main/cpp/llama_jni.cpp"
  grep -q "set(GGML_VULKAN ON" "$WORK_DIR/dust-llm-kotlin/src/main/cpp/CMakeLists.txt"
  grep -q "Vulkan_GLSLC_EXECUTABLE" "$WORK_DIR/dust-llm-kotlin/build.gradle"
  echo "MIA_DUST_AAR_PATCHATO vulkan=ON glslc=$GLSLC"
  echo "MIA_DUST_AAR_PATCHATO patch-only ok (niente build AAR)"
  exit 0
fi

cd "$WORK_DIR/dust-llm-kotlin"
chmod +x gradlew
# assembleRelease: niente pubblicazione/firma Maven (plugin presente ma non usato).
./gradlew assembleRelease --no-daemon --stacktrace

AAR_SRC="$(find build/outputs/aar -name '*.aar' | sort | head -n 1)"
test -n "$AAR_SRC" && test -f "$AAR_SRC"
# L'AAR deve contenere la libreria nativa arm64 patchata.
unzip -l "$AAR_SRC" | grep -q "jni/arm64-v8a/libllama_jni.so"
# Prova che il backend Vulkan è davvero dentro la .so (simboli ggml_vulkan
# e dipendenza libvulkan), non solo acceso in CMake.
SO_TMP="$(mktemp -d)"
unzip -q -o "$AAR_SRC" "jni/arm64-v8a/libllama_jni.so" -d "$SO_TMP"
if ! strings "$SO_TMP/jni/arm64-v8a/libllama_jni.so" | grep -q "ggml_vulkan"; then
  echo "PATCH DUST FALLITA: simboli ggml_vulkan assenti nella .so" >&2; exit 1
fi
if ! strings "$SO_TMP/jni/arm64-v8a/libllama_jni.so" | grep -q "libvulkan.so"; then
  echo "PATCH DUST FALLITA: dipendenza libvulkan.so assente nella .so" >&2; exit 1
fi
rm -rf "$SO_TMP"
echo "MIA_DUST_AAR_PATCHATO vulkan=nella-so ggml_vulkan+libvulkan.so"
cp "$AAR_SRC" "$AAR_OUT"
meta_attesa > "$META_OUT"
echo "MIA_DUST_AAR_PATCHATO cache=miss percorso=$AAR_OUT sha256=$(sha256sum "$AAR_OUT" | awk '{print $1}')"
echo "MIA_DUST_AAR_PATCHATO pin kotlin=$DUST_KOTLIN_COMMIT swift=$DUST_SWIFT_COMMIT llama=$LLAMA_CPP_COMMIT"
