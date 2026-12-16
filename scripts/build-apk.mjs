// Construit l'appli web, la copie dans le projet Android et génère BilanDePartie.apk à la racine.
import { execSync } from 'node:child_process';
import { copyFileSync, existsSync, readdirSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';

const root = join(import.meta.dirname, '..');
const toolchain = process.env.ANDROID_BUILD_DIR ?? join(homedir(), 'android-build');
const env = { ...process.env };

// Gradle exige Java 21 : on prend toujours celui de la boîte à outils, pas le JAVA_HOME du système.
const jdkDir = join(toolchain, 'jdk');
const jdk = existsSync(jdkDir) && readdirSync(jdkDir)[0];
if (!jdk) throw new Error(`JDK 21 introuvable dans ${jdkDir}`);
env.JAVA_HOME = join(jdkDir, jdk);
env.ANDROID_HOME = join(toolchain, 'sdk');

const run = (cmd, cwd = root) => execSync(cmd, { cwd, env, stdio: 'inherit' });

run('npx ng build');
run('npx cap sync android');
const androidDir = join(root, 'android');
const gradlew = join(androidDir, process.platform === 'win32' ? 'gradlew.bat' : 'gradlew');
run(`"${gradlew}" assembleDebug`, androidDir);

const apk = join(root, 'BilanDePartie.apk');
copyFileSync(join(root, 'android/app/build/outputs/apk/debug/app-debug.apk'), apk);
console.log(`\nAPK prêt : ${apk}`);
