import { execSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const root = process.cwd();
const distDir = path.join(root, 'dist');
const androidDir = path.join(root, 'android');
const manifestPath = path.join(androidDir, 'app', 'src', 'main', 'AndroidManifest.xml');

if (!fs.existsSync(distDir)) {
  console.error('No se encontró dist/. Ejecuta primero: npm run build');
  process.exit(1);
}

const run = (cmd) => {
  console.log(`> ${cmd}`);
  execSync(cmd, { stdio: 'inherit', cwd: root });
};

if (!fs.existsSync(androidDir)) {
 fs.writeFileSync('capacitor.config.json', '{"appId":"com.kirasekai.app","appName":"KiraSekai","webDir":"dist"}');
  run('npx cap add android');
}

run('npx cap sync android');

if (fs.existsSync(manifestPath)) {
  let manifest = fs.readFileSync(manifestPath, 'utf8');
  const requiredPermissions = [
    'android.permission.INTERNET',
    'android.permission.ACCESS_NETWORK_STATE',
    'android.permission.CAMERA',
    'android.permission.RECORD_AUDIO',
    'android.permission.MODIFY_AUDIO_SETTINGS',
    'android.permission.HIGH_SAMPLING_RATE_SENSORS',
  ];

  const missing = requiredPermissions.filter((perm) => !manifest.includes(perm));
  if (missing.length > 0) {
    const block = missing.map((perm) => `    <uses-permission android:name="${perm}" />`).join('\n');
    manifest = manifest.replace('<application', `${block}\n\n    <application`);
    fs.writeFileSync(manifestPath, manifest, 'utf8');
    console.log(`Permisos añadidos en AndroidManifest.xml: ${missing.length}`);
  } else {
    console.log('AndroidManifest.xml ya tenía todos los permisos necesarios.');
  }

  // Optional camera & ARCore declarations so all phones/tablets can install while enabling AR when supported
  if (!manifest.includes('android.hardware.camera"')) {
    manifest = manifest.replace(
      '<application',
      '    <uses-feature android:name="android.hardware.camera" android:required="false" />\n\n    <application',
    );
    fs.writeFileSync(manifestPath, manifest, 'utf8');
  }
  if (!manifest.includes('android.hardware.camera.ar')) {
    manifest = manifest.replace(
      '<application',
      '    <uses-feature android:name="android.hardware.camera.ar" android:required="false" />\n\n    <application',
    );
    fs.writeFileSync(manifestPath, manifest, 'utf8');
  }
  if (!manifest.includes('com.google.ar.core')) {
    manifest = manifest.replace(
      '</application>',
      '        <meta-data android:name="com.google.ar.core" android:value="optional" />\n    </application>',
    );
    fs.writeFileSync(manifestPath, manifest, 'utf8');
  }
}

const gradlewPath = path.join(androidDir, 'gradlew');
if (fs.existsSync(gradlewPath) && process.platform !== 'win32') {
  fs.chmodSync(gradlewPath, 0o755);
}

console.log('\nProyecto Android listo en ./android');
console.log('Siguiente paso:');
console.log('- Con Android Studio: npx cap open android');
console.log('- Por terminal (APK debug): cd android && ./gradlew assembleDebug');
console.log('El archivo APK quedará en: android/app/build/outputs/apk/debug/app-debug.apk');
