const { getDefaultConfig } = require('expo/metro-config');
const path = require('path');

// Find the workspace root
const workspaceRoot = path.resolve(__dirname, '../..');

const config = getDefaultConfig(__dirname);

// 0. NO 'gguf' HERE, deliberately. The two LoRA adapters (213.5 MB) used to be
// Metro-bundled assets inside the APK; they are now DOWNLOADED from the mirror and
// verified against a declared size + MD5, exactly like the base model and the LaBSE
// embedder (src/config/model.ts REMOTE_ASSETS, src/engine/modelDownload.ts). Adding
// 'gguf' back would put every .gguf under assets/ into the APK again — the files are
// still on disk because they are what gets uploaded to the mirror, so this line is
// all that stands between them and the shipped binary.
// The bundled int8 semantic-vectors blob — Metro packages it so expo-asset can
// read its bytes into an Int8Array at runtime (for the SemanticIndex).
config.resolver.assetExts.push('bin');
// The prebuilt card database. Metro packages it so expo-asset can resolve a path we can copy
// somewhere SQLite is able to open — the APK entry is a compressed zip member, not a file, so
// it has to be materialised once before it can be queried.
config.resolver.assetExts.push('db');
// The bundled TTS voices. Metro packages each model so expo-asset can resolve a path we
// copy somewhere onnxruntime can open it — the APK entry is a compressed zip member, not
// a file. Their vocabularies ride along as plain .json imports, which Metro already
// handles, so there is no second asset type to register.
config.resolver.assetExts.push('onnx');

// 1. Watch all files in the workspace
config.watchFolders = [workspaceRoot, require('fs').realpathSync(path.join(workspaceRoot,'node_modules'))];
if(process.env.HIRAIA_V05_RC==='1' && process.env.HIRAIA_V05_BUNDLED!=='1') config.watchFolders.push('/data/hiraia/language-experiments/v05-full-app-rc-20261111/build/r0-metro');
// Desktop staging contains its own complete dependency tree. Neither Metro's
// crawler nor asset discovery should recurse into build output.
const escapePath = value => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
config.resolver.blockList = [
  ...(Array.isArray(config.resolver.blockList) ? config.resolver.blockList : [config.resolver.blockList].filter(Boolean)),
  new RegExp('^' + escapePath(path.join(workspaceRoot, 'build')) + '[/\\\\]'),
  new RegExp('^' + escapePath(path.join(workspaceRoot, 'packages/desktop')) + '[/\\\\](renderer|out|resources|build)[/\\\\]'),
];

// 2. Let Metro know where to resolve packages
config.resolver.nodeModulesPaths = [
  require('fs').realpathSync(path.join(workspaceRoot,'node_modules')),
  path.resolve(__dirname, 'node_modules'),
  path.resolve(workspaceRoot, 'node_modules'),
];

// 3. Keep hierarchical (walk-up) resolution ENABLED. pnpm's store nests
// version-conflicting transitive deps under each package (e.g. reanimated needs
// semver@7 while another dep pins semver@6, which is the one hoisted to root).
// disableHierarchicalLookup would pin Metro to the two flat paths and resolve the
// wrong version; letting it walk up finds each package's own nested deps.

// 4. Resolve NodeNext-style `.js` import specifiers to their `.ts(x)` source.
// @hiraia/shared is authored with explicit `.js` extensions (e.g.
// `export * from './types/index.js'`) per NodeNext; tsc and Vite rewrite those
// to the real `.ts` files, but Metro does not — it would look for a literal
// `.js` that doesn't exist and fail to bundle. Strip the extension on relative
// `.js` imports and let Metro re-resolve (its sourceExts cover ts/tsx, and a
// genuine `.js` still resolves extensionless), falling back to the default.
config.resolver.resolveRequest = (context, moduleName, platform) => {
  if (process.env.HIRAIA_V05_RC === '1' && platform === 'android' && context.originModulePath.includes('/src/voice/') && moduleName === './bundled') return {type:'sourceFile',filePath:path.join(__dirname,'src/voice/v05/bundled-download.ts')};
  // SDK optional peers bring their own React. Every renderer dependency must
  // share the app's React singleton, including Expo Router's hooks.
  if (moduleName === 'react' || moduleName.startsWith('react/') || moduleName === 'react-dom' || moduleName.startsWith('react-dom/')) {
    return { type: 'sourceFile', filePath: require.resolve(moduleName, { paths: [__dirname] }) };
  }
  if (platform === 'web' && process.env.HIRAIA_DESKTOP_BUILD === '1') {
    const desktopModules = {
      'expo-file-system': 'filesystem',
      'expo-file-system/legacy': 'filesystemLegacy',
      'expo-sqlite': 'sqlite',
      '@qvac/sdk': 'qvac',
      'onnxruntime-react-native': 'onnx',
      'expo-application': 'application',
      'expo-device': 'device',
    };
    if (desktopModules[moduleName]) return {
      type: 'sourceFile', filePath: path.join(__dirname, 'src/desktop', desktopModules[moduleName] + '.ts'),
    };
  }
  // Only our NodeNext sources need this fallback. Stripping an explicit .js
  // inside dependencies can resolve their .mjs wrapper back to itself.
  if (context.originModulePath.startsWith(path.join(workspaceRoot, 'packages/shared') + path.sep)
    && moduleName.startsWith('.') && moduleName.endsWith('.js')) {
    try {
      return context.resolveRequest(context, moduleName.slice(0, -3), platform);
    } catch {
      // fall through to the default resolver below
    }
  }
  return context.resolveRequest(context, moduleName, platform);
};

module.exports = config;
