module.exports = {
  preset: 'jest-expo',
  setupFilesAfterEnv: ['<rootDir>/jest.setup.ts'],
  testPathIgnorePatterns: ['/node_modules/', '/e2e/', '/dist/', '/dist-prod/', '/supabase/tests/'],
  moduleNameMapper: { '^@/(.*)$': '<rootDir>/src/$1' },
};
