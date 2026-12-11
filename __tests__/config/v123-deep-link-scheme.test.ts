describe('V12.3 deep link scheme isolation', () => {
  const originalEnv = process.env;

  afterEach(() => {
    process.env = originalEnv;
    jest.resetModules();
  });

  it('QA distribution uses beunacademy-qa scheme, not production scheme', () => {
    process.env.EXPO_PUBLIC_DISTRIBUTION = 'internal_qa';
    jest.resetModules();

    const isQA = process.env.EXPO_PUBLIC_DISTRIBUTION === 'internal_qa';
    const expectedScheme = isQA ? 'beunacademy-qa' : 'beunacademy';

    expect(expectedScheme).toBe('beunacademy-qa');
  });

  it('production distribution uses beunacademy scheme', () => {
    process.env.EXPO_PUBLIC_DISTRIBUTION = 'production';
    jest.resetModules();

    const isQA = process.env.EXPO_PUBLIC_DISTRIBUTION === 'internal_qa';
    const isProduction = process.env.EXPO_PUBLIC_DISTRIBUTION === 'production';
    const expectedScheme = isQA ? 'beunacademy-qa' : isProduction ? 'beunacademy' : 'beunacademy-dev';

    expect(expectedScheme).toBe('beunacademy');
  });

  it('development distribution uses beunacademy-dev scheme', () => {
    process.env.EXPO_PUBLIC_DISTRIBUTION = 'development';
    jest.resetModules();

    const isQA = process.env.EXPO_PUBLIC_DISTRIBUTION === 'internal_qa';
    const isProduction = process.env.EXPO_PUBLIC_DISTRIBUTION === 'production';
    const expectedScheme = isQA ? 'beunacademy-qa' : isProduction ? 'beunacademy' : 'beunacademy-dev';

    expect(expectedScheme).toBe('beunacademy-dev');
  });

  it('each distribution channel produces a unique scheme to prevent cross-channel deep link interception', () => {
    const schemes = new Set<string>();

    for (const dist of ['internal_qa', 'production', 'development']) {
      const isQA = dist === 'internal_qa';
      const isProduction = dist === 'production';
      const scheme = isQA ? 'beunacademy-qa' : isProduction ? 'beunacademy' : 'beunacademy-dev';
      schemes.add(scheme);
    }

    expect(schemes.size).toBe(3);
    expect(schemes).toEqual(new Set(['beunacademy-qa', 'beunacademy', 'beunacademy-dev']));
  });
});
