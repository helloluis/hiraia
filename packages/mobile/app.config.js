const { buildPlatform } = require('./scripts/build-platform.cjs');
// Staged, release-signed upgrade build; RC5 remains a separate installable package.
const finalCandidate = process.env.HIRAIA_V05_FINAL === '1';
// Isolated, manually installed layout/enrollment candidate; never a catalog cutover.
const layoutCandidate = process.env.HIRAIA_CARD_VIEWPORT_CANDIDATE === '1';
const bundledVoices = process.env.HIRAIA_V05_BUNDLED === '1';
if (bundledVoices && (!finalCandidate || layoutCandidate)) throw new Error('Bundled voices require the final v0.5 configuration without the old layout override');
if (layoutCandidate && !finalCandidate) throw new Error('Layout candidate requires the final candidate configuration');
if (finalCandidate && process.env.HIRAIA_V05_RC !== '1') throw new Error('Final candidate requires the frozen v0.5 voice configuration');

// Expo embeds this in assets/app.config and includes it in the native fingerprint.
// The updater uses the installed distribution, never screen width or CPU guessing.
module.exports = ({ config }) => ({
  ...config,
  ...(process.env.HIRAIA_DESKTOP_BUILD === '1' ? { web: { bundler: 'metro', output: 'single' } } : {}),
  ...(process.env.HIRAIA_V05_RC === '1' ? {plugins:[...config.plugins,'./plugins/withV05RC.js'],name:finalCandidate?(layoutCandidate?'Hiraia 0.5.1 Layout Candidate':'Hiraia 0.5.0 Candidate'):'Hiraia v0.5 RC',version:finalCandidate?(layoutCandidate?'0.5.1-rc.2':'0.5.0'):'0.5.0-rc.5',scheme:finalCandidate?'hiraia':'hiraia-v05-rc',updates:{...config.updates,enabled:false,checkAutomatically:'NEVER'},android:{...config.android,versionCode:finalCandidate?(layoutCandidate?53:51):50005}} : {}),
  ...(bundledVoices ? { name: 'Hiraia', version: config.version, android: config.android } : {}),
  extra: { ...config.extra, voiceAssetsOnDemand:process.env.HIRAIA_V05_RC === '1' && !bundledVoices, voiceReleaseCandidate:process.env.HIRAIA_V05_RC === '1', voiceBundled:bundledVoices, distributionPlatform: process.env.HIRAIA_DESKTOP_BUILD === '1' ? 'windows' : buildPlatform() },
});
