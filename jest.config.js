module.exports = {
  preset: 'jest-expo',
  // Resolves Reanimated/Worklets/Gesture Handler to their web-safe Jest implementations.
  resolver: '<rootDir>/jest.resolver.js',
  setupFilesAfterEnv: ['<rootDir>/jest.setup.js'],
  testPathIgnorePatterns: ['/node_modules/', '/.expo/', '/android/', '/ios/', '<rootDir>/supabase/tests/'],
  moduleNameMapper: {
    '^@/(.*)$': '<rootDir>/src/$1',
  },
};
