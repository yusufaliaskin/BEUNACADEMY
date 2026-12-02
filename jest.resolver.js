const reanimatedResolver = require('react-native-reanimated/jest/resolver');

/**
 * Jest resolver that also prefers web variants inside react-native-gesture-handler.
 * Its native runtime binding calls the Worklets UI-runtime holder, which is not
 * available under Jest; the web variants are safe no-ops.
 */
module.exports = (request, options) => {
  const basedir = options.basedir || '';
  if (
    basedir.includes('react-native-gesture-handler') ||
    request.includes('react-native-gesture-handler')
  ) {
    return options.defaultResolver(request, {
      ...options,
      extensions: [
        '.web.ts',
        '.web.tsx',
        '.web.js',
        '.web.jsx',
        ...(options.extensions || []).filter((ext) => !ext.includes('native')),
      ],
    });
  }
  return reanimatedResolver(request, options);
};
