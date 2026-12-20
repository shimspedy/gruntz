// Sentry's wrapper adds debug IDs to bundles so crash stack traces map back to source.
const { getSentryExpoConfig } = require('@sentry/react-native/metro');

const config = getSentryExpoConfig(__dirname);
// The offline WebView build has its own React version and build toolchain.
const studio = require('node:path').join(__dirname, 'studio').replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
config.resolver.blockList = [].concat(config.resolver.blockList || [], new RegExp('^' + studio + '[/\\\\].*'));
module.exports = config;
