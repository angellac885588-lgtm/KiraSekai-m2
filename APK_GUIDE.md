# Cómo convertir KiraSekai en APK de Android

Los archivos de preparación ya están incluidos en el proyecto:

- `capacitor.config.ts`: configuración de la app Android (`com.kirasekai.companion`).
- `scripts/prepare-android.mjs`: crea el proyecto Android, sincroniza `dist/` y añade permisos de cámara, micrófono, audio, sensores de alta frecuencia (`HIGH_SAMPLING_RATE_SENSORS`), ARCore opcional (`com.google.ar.core`) y red.
- `.github/workflows/android-apk.yml`: compila el APK automáticamente en la nube con GitHub Actions.

---

## Opción 1: Automática en la nube (recomendada, sin instalar Android Studio)

1. Usa el botón de **GitHub** para exportar o conectar este proyecto a un repositorio.
2. En tu repositorio de GitHub, abre la pestaña **Actions**.
3. Selecciona **Build Android APK** (se ejecuta solo al subir a `main`/`master`, o pulsa **Run workflow**).
4. Cuando termine (~4–6 min), baja a **Artifacts** y descarga **`KiraSekai-debug-apk`**.
5. Descomprime el `.zip`, pasa **`app-debug.apk`** a tu Android y ábrelo para instalarlo (acepta «Instalar aplicaciones desconocidas» si Android te lo pide).

---

## Opción 2: Con PWABuilder (la más rápida y con WebXR real en Chrome)

1. Pulsa **Publicar** en AI Studio para obtener tu URL pública HTTPS.
2. Entra en **https://www.pwabuilder.com** y pega esa URL.
3. Elige **Package for stores → Android → Download** (genera el `.apk` firmado e incluye el motor de Chrome con **WebXR/ARCore real**).
4. Instala el `.apk` generado en tu teléfono.

---

## Opción 3: En tu computadora con Android Studio

Requisitos: **Node.js 20+**, **Java 21** y **Android Studio**.

```bash
npm install
npm run build
npm install --no-save @capacitor/core@^7 @capacitor/cli@^7 @capacitor/android@^7
npm run android:prepare
```

Después elige cómo generar el APK:

- **Desde Android Studio (fácil):**
  ```bash
  npm run android:open
  ```
  Luego ve a **Build → Build Bundle(s) / APK(s) → Build APK(s)**.

- **Desde terminal:**
  ```bash
  npm run android:apk
  ```
  El instalador quedará en:
  `android/app/build/outputs/apk/debug/app-debug.apk`

> **Nota para modo 100% sin internet:** abre la app una vez con internet para descargar tus modelos locales (voz neural, cerebro local y/o clips guardados) y tu modelo `.vrm`/animaciones; después seguirán guardados en el dispositivo.
