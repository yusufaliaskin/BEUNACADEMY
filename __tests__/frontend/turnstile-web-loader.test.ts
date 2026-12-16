import { TURNSTILE_SCRIPT_SRC } from '@/features/auth/components/TurnstileWidget.types';

type ScriptHandlers = { load?: () => void; error?: () => void };

type FakeBrowser = {
  handlers: ScriptHandlers;
  appended: Record<string, unknown>[];
  script: Record<string, unknown>;
};

const globalRef = globalThis as unknown as Record<string, unknown>;
const originalDocument = globalRef.document;

function installFakeDocument(): FakeBrowser {
  const handlers: ScriptHandlers = {};
  const appended: Record<string, unknown>[] = [];
  const script: Record<string, unknown> = {
    dataset: {},
    addEventListener: (type: string, handler: () => void) => {
      handlers[type as keyof ScriptHandlers] = handler;
    },
  };
  globalRef.document = {
    querySelector: () => null,
    createElement: () => script,
    head: {
      appendChild: (node: Record<string, unknown>) => {
        appended.push(node);
      },
    },
  };
  return { handlers, appended, script };
}

function loadWebModule(): { loadTurnstileScript: () => Promise<unknown> } {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  return require('@/features/auth/components/TurnstileWidget.web') as {
    loadTurnstileScript: () => Promise<unknown>;
  };
}

describe('Turnstile web loader', () => {
  beforeEach(() => {
    jest.resetModules();
    delete globalRef.document;
    delete globalRef.turnstile;
  });

  afterEach(() => {
    globalRef.document = originalDocument;
    delete globalRef.turnstile;
  });

  test('rejects when it is not running in a browser', async () => {
    const { loadTurnstileScript } = loadWebModule();
    await expect(loadTurnstileScript()).rejects.toBeTruthy();
  });

  test('loads the official Cloudflare script over HTTPS and resolves the api', async () => {
    const browser = installFakeDocument();
    const { loadTurnstileScript } = loadWebModule();
    const api = { render: jest.fn(), reset: jest.fn(), remove: jest.fn() };
    const promise = loadTurnstileScript();

    expect(browser.appended).toHaveLength(1);
    expect(browser.appended[0]?.src).toBe(TURNSTILE_SCRIPT_SRC);
    expect(String(browser.appended[0]?.src).startsWith('https://challenges.cloudflare.com/')).toBe(true);
    expect(browser.script.dataset).toEqual({ turnstileScript: 'true' });

    globalRef.turnstile = api;
    browser.handlers.load?.();
    await expect(promise).resolves.toBe(api);
  });

  test('rejects when the script fails to load so the screen can show a retry', async () => {
    const browser = installFakeDocument();
    const { loadTurnstileScript } = loadWebModule();
    const promise = loadTurnstileScript();
    browser.handlers.error?.();
    await expect(promise).rejects.toBeTruthy();
  });

  test('reuses an already available api without injecting a second script', async () => {
    const browser = installFakeDocument();
    const api = { render: jest.fn(), reset: jest.fn(), remove: jest.fn() };
    globalRef.turnstile = api;
    const { loadTurnstileScript } = loadWebModule();
    await expect(loadTurnstileScript()).resolves.toBe(api);
    expect(browser.appended).toHaveLength(0);
  });
});
