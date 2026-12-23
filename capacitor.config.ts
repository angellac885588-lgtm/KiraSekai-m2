/**
 * Configuración de Capacitor lista para empaquetar KiraSekai como APK de Android.
 * Usa la carpeta compilada `dist/` generada por `npm run build` con soporte offline.
 */
const config = {
  appId: 'com.kirasekai.companion',
  appName: 'KiraSekai',
  webDir: 'dist',
  server: {
    androidScheme: 'https',
  },
  android: {
    allowMixedContent: false,
    captureInput: true,
    webContentsDebuggingEnabled: false,
  },
};

export default config;
