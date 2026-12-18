const { getDefaultConfig } = require('expo/metro-config');
const { relayHost } = require('./demo-relay.plugin.cjs');

const config = getDefaultConfig(__dirname);
if (relayHost(process.env) !== null) config.resolver.unstable_conditionNames = [...config.resolver.unstable_conditionNames, 'makan-demo'];

module.exports = config;
