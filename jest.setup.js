/* global jest */
// Gesture Handler's official Jest mocks (native modules become no-ops).
require('react-native-gesture-handler/jestSetup');

// `jest.resolver.js` resolves gesture-handler to its web variants, which rely on DOM
// globals (`findNodeHandle.web.ts` uses `viewRef instanceof Element`). The Jest
// environment is node-based, so expose a minimal DOM `Element` shape instead of
// relaxing the resolver or the product code. React Native host refs are not DOM
// nodes, so they fall through to the non-DOM branch and resolve to `undefined`.
if (typeof global.Element === 'undefined') {
  global.Element = class Element {};
}
if (typeof global.HTMLElement === 'undefined') {
  global.HTMLElement = class HTMLElement extends global.Element {};
}
if (typeof global.SVGElement === 'undefined') {
  global.SVGElement = class SVGElement extends global.Element {};
}

// Under Jest, Worklets resolves to its web implementation where runtime holder
// getters throw. Gesture Handler calls them from a microtask during import, so
// provide inert holders while keeping the rest of the module real.
jest.mock('react-native-worklets', () => {
  const actual = jest.requireActual('react-native-worklets');
  return {
    ...actual,
    getUIRuntimeHolder: () => ({}),
    getUISchedulerHolder: () => ({}),
  };
});
