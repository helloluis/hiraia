/**
 * QVAC SDK Expo configuration for this app's Android and ChromeOS editions.
 *
 * This replaces the single `@qvac/sdk/expo-plugin` entry in app.json. It applies the SDK's own
 * exported sub-plugins in the SDK's own order and changes one step: the worker bundle.
 *
 * Why: the SDK's bundle step (`withMobileBundle`) builds one worker for Android AND iOS and
 * verifies that every native addon in it ships prebuilds for `ios-arm64`, `ios-arm64-simulator`
 * and `ios-x64-simulator`, even during an Android-only prebuild. This app has no iOS edition,
 * and the voices' native runner (`qvac-tts-piper-native`, see BUILD.md) is built for Android
 * only, so that check can never pass here:
 *
 *   Missing prebuild: qvac-tts-piper-native@0.1.0 for ios-arm64 …
 *
 * So this file runs the same public commands the SDK step runs (`bundleSdk`, `verifyBundle`
 * from `@qvac/sdk/commands`) with the same options. The worker is still bundled for the SDK's
 * whole mobile host list, so its layout is exactly the one the SDK produces and the released
 * app has run (`scripts/qvac-android-x64.cjs` reads that layout). Only the prebuild check is
 * scoped: it stays on, stays fatal, and covers the Android host this app packages. x86_64
 * (ChromeOS) uses the same platform-level worker; its libraries are checked after linking by
 * `scripts/qvac-android-x64.cjs`.
 *
 * ORDERING — keep this entry where `@qvac/sdk/expo-plugin` was: AFTER `./plugins/withQvacAddons.js`
 * (see that file: the later-listed mod runs first, and the addon linker needs this run's
 * `qvac/addons.manifest.json`).
 *
 * On an SDK upgrade, compare with `@qvac/sdk/dist/expo/plugins/withQvacSDK.js` and
 * `withMobileBundle.js`; `scripts/voice-v05-qvac.test.mts` pins the SDK files mirrored here and
 * fails until they are reviewed again.
 */
const fs = require('fs');
const path = require('path');
const { withPlugins, withDangerousMod } = require('@expo/config-plugins');

/** The SDK's own mobile host list (withMobileBundle.js MOBILE_HOSTS): the worker is bundled for all of it. */
const BUNDLE_HOSTS = ['android-arm64', 'ios-arm64', 'ios-arm64-simulator', 'ios-x64-simulator'];
/** The host this app packages: every native addon in the worker must ship a prebuild for it. */
const VERIFY_HOSTS = ['android-arm64'];
/** Same deferred modules as the SDK step: provided by the app at run time, not by the bundle. */
const DEFERRED_MODULES = ['expo-file-system', 'react-native-bare-kit'];
/** Same Android build properties the SDK plugin applies. */
const BUILD_PROPERTIES = {
  android: {
    minSdkVersion: 29,
    ndkVersion: '29.0.14206865',
    enableProguardInReleaseBuilds: true,
    enableShrinkResourcesInReleaseBuilds: true,
    enableMinifyInReleaseBuilds: true,
  },
};

/**
 * The SDK step replaces react-native-bare-kit's Gradle-time linker with its manifest-aware
 * version before bundling. Do the same with the SDK's own file, and fail when it is missing
 * (the SDK only warns): a different linker changes what Gradle packages.
 */
function patchBareKitLinker(sdkPlugin, projectRoot, sdkDir) {
  const bareKit = sdkPlugin.findInAncestorNodeModules(projectRoot, 'react-native-bare-kit');
  const patch = path.join(sdkDir, 'expo', 'plugins', 'patches', 'android-link.mjs');
  if (!bareKit || !fs.existsSync(patch)) {
    throw new Error('[withQvacSdkAndroid] react-native-bare-kit or the SDK linker patch is missing; review the SDK upgrade');
  }
  fs.copyFileSync(patch, path.join(bareKit, 'android', 'link.mjs'));
}

function withAndroidWorkerBundle(config) {
  return withDangerousMod(config, ['android', async (cfg) => {
    const sdkPlugin = require('@qvac/sdk/expo-plugin');
    const { bundleSdk, verifyBundle, hasErrors, formatVerifyBundleResult } = await import('@qvac/sdk/commands');
    const projectRoot = sdkPlugin.getProjectRootFromMod(cfg);
    const sdk = sdkPlugin.resolveSDKPackageDir(projectRoot);
    const configPath = path.join(projectRoot, 'qvac.config.json');
    if (!fs.existsSync(configPath)) {
      throw new Error('[withQvacSdkAndroid] qvac.config.json is required: it lists the worker plugins');
    }
    patchBareKitLinker(sdkPlugin, projectRoot, sdk.dir);
    await bundleSdk({
      projectRoot,
      sdkPath: sdk.dir,
      configPath,
      hosts: BUNDLE_HOSTS,
      defer: [...DEFERRED_MODULES, `${sdk.name}/worker.mobile.bundle`],
      quiet: true,
    });
    const bundle = path.join(projectRoot, 'qvac', 'worker.bundle.js');
    const result = await verifyBundle({ projectRoot, addonsSource: bundle, hosts: VERIFY_HOSTS, configPath });
    if (hasErrors(result)) {
      throw new Error(`[withQvacSdkAndroid] ${formatVerifyBundleResult(result)}`);
    }
    fs.copyFileSync(bundle, path.join(sdk.dir, 'dist', 'worker.mobile.bundle.js'));
    console.log(`[withQvacSdkAndroid] worker bundle built; ${result.addons.length} native addons verified for ${VERIFY_HOSTS.join(', ')}`);
    return cfg;
  }]);
}

module.exports = function withQvacSdkAndroid(config) {
  const sdkPlugin = require('@qvac/sdk/expo-plugin');
  return withPlugins(config, [
    withAndroidWorkerBundle,
    sdkPlugin.withDeviceInfo,
    ['expo-build-properties', BUILD_PROPERTIES],
    sdkPlugin.withAndroidNdkVersion,
    sdkPlugin.withAndroidArchitecture,
    sdkPlugin.withOpenCL,
  ]);
};
module.exports.BUNDLE_HOSTS = BUNDLE_HOSTS;
module.exports.VERIFY_HOSTS = VERIFY_HOSTS;
module.exports.DEFERRED_MODULES = DEFERRED_MODULES;
module.exports.BUILD_PROPERTIES = BUILD_PROPERTIES;
