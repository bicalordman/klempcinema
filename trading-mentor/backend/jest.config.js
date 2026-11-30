const base = {
  rootDir: '.',
  moduleFileExtensions: ['ts', 'js', 'json'],
  testEnvironment: 'node',
  transform: { '^.+\\.ts$': ['ts-jest', { tsconfig: 'tsconfig.json' }] },
  setupFiles: ['<rootDir>/test/setup/env.ts'],
};

module.exports = {
  testTimeout: 60000,
  projects: [
    { ...base, displayName: 'unit', testMatch: ['<rootDir>/test/unit/**/*.spec.ts'] },
    { ...base, displayName: 'integration', testMatch: ['<rootDir>/test/integration/**/*.spec.ts'], globalSetup: '<rootDir>/test/setup/global-setup.ts' },
    { ...base, displayName: 'api', testMatch: ['<rootDir>/test/api/**/*.spec.ts'], globalSetup: '<rootDir>/test/setup/global-setup.ts' },
    { ...base, displayName: 'agents', testMatch: ['<rootDir>/test/agents/**/*.spec.ts'], globalSetup: '<rootDir>/test/setup/global-setup.ts' },
    { ...base, displayName: 'rag', testMatch: ['<rootDir>/test/rag/**/*.spec.ts'], globalSetup: '<rootDir>/test/setup/global-setup.ts' },
  ],
};
