import React from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { ThemeProvider } from '@/providers/ThemeProvider';
import { InstructorAdminRepository } from '@/features/studio/data/instructorAdminRepository';
import { InstructorDirectoryScreen } from '@/features/studio/ui/InstructorDirectoryScreen';
import { AppError } from '@/contracts/errors';

jest.mock('expo-router', () => ({
  useRouter: () => ({ push: jest.fn(), replace: jest.fn(), back: jest.fn(), canGoBack: () => true }),
}));
jest.mock('@/providers/AuthGateContext', () => ({
  useAuthGate: () => ({ session: { user: { id: 'admin-1' } } }),
}));
jest.mock('@/hooks/useOnlineStatus', () => ({ useOnlineStatus: () => true }));
jest.mock('@/features/studio/hooks/useStudio', () => ({
  useManagedCourses: () => ({ data: [], isLoading: false, error: null, refetch: jest.fn() }),
}));

// Verbatim Turkish delivery copy the V14.2 mapping produces for each Edge Function outcome token.
const RATE_LIMIT = 'Davet gönderimi için bekleme sınırı doldu, birazdan tekrar deneyin.';
const ALREADY_DELIVERED = 'Bu davet daha önce teslim edilmiş; eğitmen hesabı oluşturulmuş.';
const UNCONFIRMED = 'Davet teslimatı hâlâ doğrulanamadı; yeniden gönderim kilitli.';
const LEGACY_GENERIC = 'kurumsal yöneticinizle';
// The V19 W2 contract: a REJECTED send call (transport crash) is not a mapped Result error, so it
// must get its own copy instead of being collapsed into the documented last-resort sentence.
const SEND_UNPROVEN = 'Davet kaydı oluşturuldu ancak gönderim isteği tamamlanamadı. Bağlantınızı kontrol edip yeniden deneyebilirsiniz; davet kaydı korundu.';
// V19-76 render proof. This sentence is built in the repository layer as an AppError `safeMessage:`
// (instructorAdminRepository.ts:322-324), which is exactly the position translation-coverage.test.ts:25
// cannot see, so nothing in the repo proves it survives the screen. It is asserted here as RENDERED text.
const SCHEMA_LOCK = 'Davet teslimat kilidi bu sürümde okunamıyor; veritabanı güncellemesi tamamlanana dek yeniden gönderim kapalıdır.';
// The 42703 signature PostgREST returns while the held batch has not added delivery_id (isSchemaMismatch,
// instructorAdminRepository.ts:117-124).
const SCHEMA_MISMATCH = { code: '42703', message: 'column "delivery_id" does not exist' };

function functionError(body: unknown) {
  return { name: 'FunctionsHttpError', message: 'non-2xx', context: { json: async () => body } };
}

function invitationRow(id: string, firstName: string, lastName: string) {
  return {
    id,
    email: `${firstName}.${lastName}@beun.edu.tr`.toLowerCase(),
    first_name: firstName,
    last_name: lastName,
    title: null,
    status: 'pending',
    expires_at: '2099-01-01T00:00:00.000Z',
    created_at: '2026-12-01T00:00:00.000Z',
  };
}

const PENDING_ROWS = [invitationRow('inv-1', 'Ayşe', 'Yılmaz'), invitationRow('inv-2', 'Ali', 'Demir')];

interface FakeClientOptions {
  invoke?: () => Promise<{ data: unknown; error: unknown }>;
  invitations?: () => Promise<{ data: unknown; error: unknown }>;
  rpc?: (fn: string) => Promise<{ data: unknown; error: unknown }>;
  // V19-76: makes the resend claim pre-read (instructorAdminRepository.ts:313-316) fail the way hosted
  // does while 0037 is unapplied, so the repository returns its typed schema-gap CONFLICT instead of
  // reaching the Edge Function. Set together with an `admin_create_instructor_invitation` row, this
  // drives the create -> first-send path into the fail-closed branch.
  claimError?: unknown;
}

function buildRepo(options: FakeClientOptions = {}) {
  const invoke = jest.fn(options.invoke ?? (async () => ({ data: null, error: null })));
  const invitations = jest.fn(options.invitations ?? (async () => ({ data: PENDING_ROWS, error: null })));
  const rpc = jest.fn(options.rpc ?? (async () => ({ data: [], error: null })));
  const repo = new InstructorAdminRepository({
    rpc: (fn: string) => rpc(fn),
    functions: { invoke: () => invoke() },
    from: () => ({ select: () => ({
      order: () => invitations(),
      // V19-61 makes the resend claim pre-read typed: LooseClient.from().select() declares .order and
      // .eq as siblings (instructorAdminRepository.ts:66-70), so the double must expose .eq. One CLEARED
      // (delivery_id null) pending claim keeps resend on its existing path to the edge function, so every
      // assertion below is unchanged. The filter is honoured instead of ignored: a production regression
      // that filters the wrong column gets no row and fails closed, which is what the server does. Refuse
      // paths (locked claim, hidden row, the 42703 schema gap on hosted until 0037) are covered by
      // __tests__/services/instructor-admin-invite-error-mapping.test.ts, not duplicated here.
      eq: async (column: string, value: unknown) =>
        column === 'id'
          ? options.claimError !== undefined
            ? { data: null, error: options.claimError }
            : { data: [{ id: String(value), status: 'pending', delivery_id: null }], error: null }
          : { data: [], error: null },
    }) }),
  } as never);
  return { repo, invoke, invitations, rpc };
}

type RenderView = Awaited<ReturnType<typeof render>>;

let view: RenderView | undefined;
let queryClient: QueryClient | undefined;

async function renderScreen(repo: InstructorAdminRepository) {
  queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false, gcTime: 0 }, mutations: { retry: false } },
  });
  view = await render(
    <QueryClientProvider client={queryClient}>
      <ThemeProvider>
        <InstructorDirectoryScreen repo={repo} />
      </ThemeProvider>
    </QueryClientProvider>,
  );
  return view;
}

afterEach(() => {
  view?.unmount();
  queryClient?.clear();
  view = undefined;
  queryClient = undefined;
});

function buttonByLabel(label: string) {
  const matches = screen.getAllByRole('button').filter((el) => String(el.props.accessibilityLabel ?? '') === label);
  expect(matches).toHaveLength(1);
  return matches[0]!;
}

const resendLabel = (name: string) => `${name} davetini yeniden gönder`;
const cancelLabel = (name: string) => `${name} davetini iptal et`;

function invitationActionButtons() {
  return screen.getAllByRole('button').filter((el) => String(el.props.accessibilityLabel ?? '').includes(' davetini '));
}

/** Lets a request be held open while the in-flight UI is inspected. */
function deferred<T>(value: T) {
  let release!: (v: T) => void;
  const promise = new Promise<T>((resolve) => { release = resolve; });
  return { promise, value, release };
}

test('marks only the resent invitation busy and blocks a second tap while it is in flight', async () => {
  const gate = deferred({ data: null, error: null });
  const fake = buildRepo({ invoke: () => gate.promise });
  await renderScreen(fake.repo);

  const ayse = await waitFor(() => buttonByLabel(resendLabel('Ayşe Yılmaz')));
  expect(ayse.props.accessibilityState).toEqual({ disabled: false, busy: false });

  await fireEvent.press(ayse);
  await waitFor(() => expect(fake.invoke).toHaveBeenCalledTimes(1));

  expect(buttonByLabel(resendLabel('Ayşe Yılmaz')).props.accessibilityState).toEqual({ disabled: true, busy: true });
  // The untouched invitation must not claim to be working.
  expect(buttonByLabel(resendLabel('Ali Demir')).props.accessibilityState).toEqual({ disabled: true, busy: false });

  await fireEvent.press(buttonByLabel(resendLabel('Ayşe Yılmaz')));
  gate.release(gate.value);
  await waitFor(() => expect(screen.getByText('Davet yeniden gönderildi.')).toBeTruthy());
  expect(fake.invoke).toHaveBeenCalledTimes(1);
});

test('announces a resent invitation politely instead of as an error', async () => {
  const fake = buildRepo();
  await renderScreen(fake.repo);

  await fireEvent.press(await waitFor(() => buttonByLabel(resendLabel('Ayşe Yılmaz'))));
  await waitFor(() => expect(screen.getByText('Davet yeniden gönderildi.')).toBeTruthy());

  const notice = screen.getByText('Davet yeniden gönderildi.');
  expect(notice.props.accessibilityLiveRegion).toBe('polite');
  expect(notice.props.accessibilityRole).not.toBe('alert');
});

test('keeps a rate-limited resend retryable and announces it as an alert', async () => {
  const fake = buildRepo({ invoke: async () => ({ data: null, error: functionError({ error: 'invite_rate_limited' }) }) });
  await renderScreen(fake.repo);

  await fireEvent.press(await waitFor(() => buttonByLabel(resendLabel('Ayşe Yılmaz'))));
  await waitFor(() => expect(screen.getByText(RATE_LIMIT)).toBeTruthy());

  expect(screen.getByText(RATE_LIMIT).props.accessibilityRole).toBe('alert');
  expect(buttonByLabel(resendLabel('Ayşe Yılmaz')).props.accessibilityState).toEqual({ disabled: false, busy: false });

  await fireEvent.press(buttonByLabel(resendLabel('Ayşe Yılmaz')));
  await waitFor(() => expect(fake.invoke).toHaveBeenCalledTimes(2));
});

test('treats a provably delivered invitation as terminal, locks its row and reloads the lists', async () => {
  const fake = buildRepo({ invoke: async () => ({ data: null, error: functionError({ error: 'invitation_already_delivered' }) }) });
  await renderScreen(fake.repo);

  await waitFor(() => expect(fake.invitations).toHaveBeenCalledTimes(1));
  await fireEvent.press(await waitFor(() => buttonByLabel(resendLabel('Ayşe Yılmaz'))));
  await waitFor(() => expect(screen.getByText(ALREADY_DELIVERED)).toBeTruthy());

  expect(screen.getByText(ALREADY_DELIVERED).props.accessibilityRole).toBe('alert');
  // The row is still "pending" server-side, so the UI has to reload and stop offering a send.
  await waitFor(() => expect(fake.invitations).toHaveBeenCalledTimes(2));
  expect(buttonByLabel(resendLabel('Ayşe Yılmaz')).props.accessibilityState).toEqual({ disabled: true, busy: false });

  await fireEvent.press(buttonByLabel(resendLabel('Ayşe Yılmaz')));
  expect(fake.invoke).toHaveBeenCalledTimes(1);
});

test('keeps an unconfirmed delivery locked without re-firing the send', async () => {
  const fake = buildRepo({ invoke: async () => ({ data: null, error: functionError({ error: 'invite_delivery_unconfirmed' }) }) });
  await renderScreen(fake.repo);

  await fireEvent.press(await waitFor(() => buttonByLabel(resendLabel('Ayşe Yılmaz'))));
  await waitFor(() => expect(screen.getByText(UNCONFIRMED)).toBeTruthy());

  expect(screen.getByText(UNCONFIRMED).props.accessibilityRole).toBe('alert');
  expect(buttonByLabel(resendLabel('Ayşe Yılmaz')).props.accessibilityState.disabled).toBe(true);
  expect(fake.invoke).toHaveBeenCalledTimes(1);
});

test('reports only the cancelled invitation row as busy and confirms the cancellation', async () => {
  const gate = deferred({ data: true, error: null });
  const fake = buildRepo({ rpc: async (fn) => (fn === 'admin_cancel_instructor_invitation' ? gate.promise : { data: [], error: null }) });
  await renderScreen(fake.repo);

  const ayseCancel = await waitFor(() => buttonByLabel(cancelLabel('Ayşe Yılmaz')));
  expect(ayseCancel.props.accessibilityState).toEqual({ disabled: false, busy: false });

  await fireEvent.press(ayseCancel);
  await waitFor(() => expect(fake.rpc).toHaveBeenCalledWith('admin_cancel_instructor_invitation'));

  expect(buttonByLabel(cancelLabel('Ayşe Yılmaz')).props.accessibilityState).toEqual({ disabled: true, busy: true });
  expect(buttonByLabel(cancelLabel('Ali Demir')).props.accessibilityState).toEqual({ disabled: true, busy: false });

  gate.release(gate.value);
  await waitFor(() => expect(screen.getByText('Davet iptal edildi.')).toBeTruthy());
  expect(screen.getByText('Davet iptal edildi.').props.accessibilityLiveRegion).toBe('polite');
});

test('never flashes an invitation placeholder and holds it without actions while loading', async () => {
  const gate = deferred<{ data: unknown; error: unknown }>({ data: PENDING_ROWS, error: null });
  const fake = buildRepo({ invitations: () => gate.promise });
  await renderScreen(fake.repo);

  // Convention: useDelayedLoading suppresses the placeholder for loads under 250ms.
  expect(screen.queryByText('Eğitmen davetleri')).toBeNull();

  await waitFor(() => expect(screen.getByText('Eğitmen davetleri')).toBeTruthy(), { timeout: 2000 });
  // A list that has not loaded yet must not offer row actions it has no rows for.
  expect(invitationActionButtons()).toHaveLength(0);

  gate.release(gate.value);
  await waitFor(() => expect(screen.getByText('Ayşe Yılmaz')).toBeTruthy());
  expect(fake.invitations).toHaveBeenCalledTimes(1);
});

test('states a rate limit on the first send instead of the generic delivery warning', async () => {
  const fake = buildRepo({
    invoke: async () => ({ data: null, error: functionError({ error: 'invite_rate_limited' }) }),
    rpc: async (fn) => (fn === 'admin_create_instructor_invitation'
      ? { data: invitationRow('inv-9', 'Zeynep', 'Kaya'), error: null }
      : { data: [], error: null }),
  });
  await renderScreen(fake.repo);

  await fireEvent.press(await waitFor(() => buttonByLabel('Yeni eğitmen daveti oluştur')));
  await fireEvent.changeText(screen.getByLabelText('Eğitmen adı'), 'Zeynep');
  await fireEvent.changeText(screen.getByLabelText('Eğitmen soyadı'), 'Kaya');
  await fireEvent.changeText(screen.getByLabelText('Davet e-posta adresi'), 'zeynep.kaya@beun.edu.tr');
  await fireEvent.press(screen.getByTestId('instructor-invite-submit'));

  await waitFor(() => expect(screen.getByText(RATE_LIMIT)).toBeTruthy());
  expect(screen.queryByText(new RegExp(LEGACY_GENERIC))).toBeNull();
  expect(screen.getByText(RATE_LIMIT).props.accessibilityRole).toBe('alert');
});

/** Drives the create form to a submit; the send then runs through repo.resendInvitation. */
async function submitInvitation(fake: ReturnType<typeof buildRepo>) {
  await renderScreen(fake.repo);
  await fireEvent.press(await waitFor(() => buttonByLabel('Yeni eğitmen daveti oluştur')));
  await fireEvent.changeText(screen.getByLabelText('Eğitmen adı'), 'Zeynep');
  await fireEvent.changeText(screen.getByLabelText('Eğitmen soyadı'), 'Kaya');
  await fireEvent.changeText(screen.getByLabelText('Davet e-posta adresi'), 'zeynep.kaya@beun.edu.tr');
  await fireEvent.press(screen.getByTestId('instructor-invite-submit'));
  await waitFor(() => expect(fake.invoke).toHaveBeenCalledTimes(1));
}

/**
 * V19-76 render proof for the schema-gap branch. The repository refuses the send BEFORE the Edge
 * Function is reached (instructorAdminRepository.ts:317-325), so `invoke` never fires here and the
 * wait must be on the rendered notice, unlike `submitInvitation` above.
 */
async function submitSchemaLockedInvite(fake: ReturnType<typeof buildRepo>) {
  await renderScreen(fake.repo);
  await fireEvent.press(await waitFor(() => buttonByLabel('Yeni eğitmen daveti oluştur')));
  await fireEvent.changeText(screen.getByLabelText('Eğitmen adı'), 'Zeynep');
  await fireEvent.changeText(screen.getByLabelText('Eğitmen soyadı'), 'Kaya');
  await fireEvent.changeText(screen.getByLabelText('Davet e-posta adresi'), 'zeynep.kaya@beun.edu.tr');
  await fireEvent.press(screen.getByTestId('instructor-invite-submit'));
  await waitFor(() => expect(fake.rpc).toHaveBeenCalledWith('admin_create_instructor_invitation'));
  await waitFor(() => expect(screen.queryByText(SCHEMA_LOCK)).toBeTruthy());
}

function schemaLockedRepo() {
  return buildRepo({
    claimError: SCHEMA_MISMATCH,
    rpc: async (fn) => (fn === 'admin_create_instructor_invitation'
      ? { data: invitationRow('inv-1', 'Ayşe', 'Yılmaz'), error: null }
      : { data: [], error: null }),
  });
}

test('renders the schema-gap refusal in the tree so the safeMessage is not a dead string', async () => {
  const fake = schemaLockedRepo();
  await submitSchemaLockedInvite(fake);

  // The sentence lives in a `safeMessage:` position, invisible to translation-coverage.test.ts:25, so
  // this assertion is the only proof in the repo that the screen actually renders it.
  const alert = screen.getByText(SCHEMA_LOCK);
  expect(alert.props.accessibilityRole).toBe('alert');
  expect(screen.queryByText(new RegExp(LEGACY_GENERIC))).toBeNull();
  // Fail-closed means the non-idempotent send is never attempted against the un-deployed function.
  expect(fake.invoke).not.toHaveBeenCalled();
});

test('keeps the entered address in the form after a refused send so a retry needs no retyping', async () => {
  const fake = schemaLockedRepo();
  await submitSchemaLockedInvite(fake);

  // The refusal is not the operator's fault and is not terminal for the DRAFT; making them retype the
  // address on every attempt is the input-loss defect W4 closes.
  expect(screen.getByLabelText('Eğitmen adı').props.value).toBe('Zeynep');
  expect(screen.getByLabelText('Eğitmen soyadı').props.value).toBe('Kaya');
  expect(screen.getByLabelText('Davet e-posta adresi').props.value).toBe('zeynep.kaya@beun.edu.tr');
});

test('keeps the create form open and still offers a retry after a refused send', async () => {
  const fake = schemaLockedRepo();
  await submitSchemaLockedInvite(fake);

  expect(screen.getByTestId('instructor-invite-submit')).toBeTruthy();
  // The list refresh and the row lock still happen while the form stays open.
  await waitFor(() => expect(fake.invitations).toHaveBeenCalledTimes(2));
  expect(buttonByLabel(resendLabel('Ayşe Yılmaz')).props.accessibilityState).toEqual({ disabled: true, busy: false });
});

test('locks the row against a non-retryable refusal while the create form stays open', async () => {
  const fake = schemaLockedRepo();
  await submitSchemaLockedInvite(fake);

  const ayse = buttonByLabel(resendLabel('Ayşe Yılmaz'));
  expect(ayse.props.accessibilityState).toEqual({ disabled: true, busy: false });
  expect(ayse.props.accessibilityHint).toBe('Bu davet için yeniden gönderim kapalı.');
  // A second submit must be possible for the DRAFT, but the locked row must not offer a send.
  await fireEvent.press(ayse);
  expect(fake.invoke).not.toHaveBeenCalled();
});

test('closes and clears the form only when the send actually succeeds', async () => {
  const fake = buildRepo({
    rpc: async (fn) => (fn === 'admin_create_instructor_invitation'
      ? { data: invitationRow('inv-9', 'Zeynep', 'Kaya'), error: null }
      : { data: [], error: null }),
  });
  await submitInvitation(fake);

  await waitFor(() => expect(screen.getByText('Davet e-postası gönderildi.')).toBeTruthy());
  // The success path is unchanged by the input-preservation fix: the draft is consumed, so it clears.
  expect(screen.queryByTestId('instructor-invite-submit')).toBeNull();
});

test('names a rejected send request as unproven instead of reusing the last-resort sentence', async () => {
  const fake = buildRepo({
    // supabase-js functions.invoke REJECTS on transport failure; only a returned error is a mapped
    // outcome. The screen must not discard the distinction.
    invoke: () => { throw new Error('socket hang up'); },
    rpc: async (fn) => (fn === 'admin_create_instructor_invitation'
      ? { data: invitationRow('inv-9', 'Zeynep', 'Kaya'), error: null }
      : { data: [], error: null }),
  });
  await submitInvitation(fake);

  await waitFor(() => expect(screen.getByText(SEND_UNPROVEN)).toBeTruthy());
  // The copy its own comment calls a last resort must not be the default for every crash.
  expect(screen.queryByText(new RegExp(LEGACY_GENERIC))).toBeNull();
  // An unproven effect keeps the operator in control: surfaced as an alert, retry not suppressed.
  expect(screen.getByText(SEND_UNPROVEN).props.accessibilityRole).toBe('alert');
  expect(buttonByLabel(resendLabel('Ayşe Yılmaz')).props.accessibilityState).toEqual({ disabled: false, busy: false });
});

test('honours a non-retryable outcome thrown by the send call instead of inventing retryability', async () => {
  const terminal = new AppError({
    code: 'CONFLICT',
    messageKey: 'studio.invitationDeliveryUnconfirmed',
    safeMessage: UNCONFIRMED,
    retryable: false,
  });
  const fake = buildRepo({
    invoke: () => { throw terminal; },
    // inv-1 is one of the rendered rows, so the row-level lock is observable.
    rpc: async (fn) => (fn === 'admin_create_instructor_invitation'
      ? { data: invitationRow('inv-1', 'Ayşe', 'Yılmaz'), error: null }
      : { data: [], error: null }),
  });
  await submitInvitation(fake);

  await waitFor(() => expect(screen.getByText(UNCONFIRMED)).toBeTruthy());
  expect(screen.queryByText(new RegExp(LEGACY_GENERIC))).toBeNull();
  // Only a surviving retryable=false can lock the row against a second non-idempotent send.
  const ayse = buttonByLabel(resendLabel('Ayşe Yılmaz'));
  expect(ayse.props.accessibilityState).toEqual({ disabled: true, busy: false });
  expect(ayse.props.accessibilityHint).toBe('Bu davet için yeniden gönderim kapalı.');
});
