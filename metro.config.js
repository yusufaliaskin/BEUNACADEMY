const { getDefaultConfig } = require('expo/metro-config');
const { createLocalAuthorityProxyMiddleware, parseLocalAuthorityProxyConfig } = require('./scripts/local-authority-metro-proxy.cjs');

const config = getDefaultConfig(__dirname);
const localAuthorityProxy = parseLocalAuthorityProxyConfig(process.env);

if (localAuthorityProxy) {
  const existingEnhanceMiddleware = config.server.enhanceMiddleware;

  config.server.enhanceMiddleware = (metroMiddleware, metroServer) => {
    const baseMiddleware = existingEnhanceMiddleware
      ? existingEnhanceMiddleware(metroMiddleware, metroServer)
      : metroMiddleware;
    const localMiddleware = createLocalAuthorityProxyMiddleware(localAuthorityProxy);
    return (request, response, next) => {
      localMiddleware(request, response, () => baseMiddleware(request, response, next));
    };
  };
}

module.exports = config;
