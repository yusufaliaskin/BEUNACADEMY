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

/**
 * V19 W5 T3(a): the single-row delivery check consumes instructorAdminRepository.reconcileInvitationDelivery
 * (:267). Every copy below is authored in InstructorDirectoryScreen.tsx as a rendered literal, so each test
 * asserts the exact sentence the operator sees; a drift in either direction fails this suite, not a regex.
 */
const RECONCILE_FN = 'admin_reconcile_instructor_invitation_delivery';
const RECONCILE_DELIVERED = 'Teslimat doğrulandı: davet e-postası iletildi. Yeni bir gönderim gerekmez.';
const RECONCILE_NOT_DELIVERED = 'Önceki gönderim teslim edilmemiş; daveti yeniden gönderebilirsiniz.';
const RECONCILE_NO_ATTEMPT = 'Bu davet için kayıtlı bir teslimat denemesi yok; yeniden gönderim açık.';
const RECONCILE_TOO_SOON = 'Teslimat sonucu henüz kesinleşmedi; bu davet için kontrol bir süre kapalı tutuluyor. Yeniden gönderim kilidi değişmedi.';
const RECONCILE_TOO_SOON_HINT = 'Teslimat kontrolü için çok erken; bu davet için kontrol kapalı.';
const RECONCILE_EXISTING_ACCOUNT = 'Bu e-postada zaten bir hesap var; teslimat doğrulanamadı, yeniden gönderim kilitli kaldı.';
const RECONCILE_NOT_PENDING = 'Davet bekliyor durumunda değil; yeniden gönderim kilidi kaldırıldı.';
// 0061 is not installed on live hosted (A02 probe: to_regprocedure -> false). mapSupabaseError has no
// 42883 entry and the message carries no domain token, so the RPC-absent press lands on the generic
// UNKNOWN sentence — asserted here so the fail-closed behaviour is a fact, not an assumption.
const RECONCILE_RPC_MISSING_ERROR = {
  code: '42883',
  message: 'Could not find the function public.admin_reconcile_instructor_invitation_delivery(uuid) in the schema cache',
};
const GENERIC_UNKNOWN = 'Beklenmeyen bir hata oluştu. Lütfen tekrar deneyin.';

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
  rpc?: (fn: string, args?: Record<string, unknown>) => Promise<{ data: unknown; error: unknown }>;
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
    // Forward the payload: a reconcile press must be provably addressed to THIS invitation, which the
    // previous one-argument wrapper silently discarded.
    rpc: (fn: string, args?: Record<string, unknown>) => rpc(fn, args),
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
    defaultOptions: { queries: { retry: false, gcTime: 0 }, mutations: { retry: false, gcTime: 0 } },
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

afterEach(async () => {
  await view?.unmount();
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

const reconcileLabel = (name: string) => `${name} davet teslimatını kontrol et`;

/** Routes the reconcile RPC to one canned row, everything else to an empty success. */
function deliveryRpc(data: unknown, error: unknown = null) {
  return async (fn: string) => (fn === RECONCILE_FN ? { data, error } : { data: [], error: null });
}

/**
 * Locks Ayşe's row the way a real terminal refusal does (the send comes back
 * `invitation_already_delivered`, retryable=false), then returns the rendered row buttons. This is the
 * state the reconcile affordance exists for: an operator whose resend is closed and who has no way to
 * learn what actually happened.
 */
async function lockAyseRow(fake: ReturnType<typeof buildRepo>) {
  await renderScreen(fake.repo);
  await fireEvent.press(await waitFor(() => buttonByLabel(resendLabel('Ayşe Yılmaz'))));
  await waitFor(() => expect(screen.getByText(ALREADY_DELIVERED)).toBeTruthy());
  expect(buttonByLabel(resendLabel('Ayşe Yılmaz')).props.accessibilityState.disabled).toBe(true);
}

function instructorRow(id: string, firstName: string, lastName: string) {
  return {
    id,
    email: `${firstName}.${lastName}@beun.edu.tr`.toLowerCase(),
    first_name: firstName,
    last_name: lastName,
    display_name: `${firstName} ${lastName}`,
    role: 'instructor',
    account_status: 'active',
    course_count: 1,
  };
}

const suspendLabel = (name: string) => `${name} hesabı askıya al`;

function directoryRpc(gate?: { promise: Promise<{ data: unknown; error: unknown }> }) {
  const rows = [instructorRow('p-1', 'Mehmet', 'Kaya'), instructorRow('p-2', 'Fatma', 'Aksoy')];
  return async (fn: string) => (fn === 'admin_list_instructors'
    ? { data: rows, error: null }
    : gate ? gate.promise : { data: true, error: null });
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
  // V19 W5 T3(b): a neighbouring invitation is a different row with a different claim. Greying it out was
  // the coarse behaviour (screen :453 `inviteAction !== null`) and told the operator nothing was available.
  expect(buttonByLabel(resendLabel('Ali Demir')).props.accessibilityState).toEqual({ disabled: false, busy: false });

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
  await waitFor(() => expect(fake.rpc).toHaveBeenCalledWith('admin_cancel_instructor_invitation', expect.any(Object)));

  expect(buttonByLabel(cancelLabel('Ayşe Yılmaz')).props.accessibilityState).toEqual({ disabled: true, busy: true });
  expect(buttonByLabel(cancelLabel('Ali Demir')).props.accessibilityState).toEqual({ disabled: false, busy: false });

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
  await waitFor(() => expect(fake.rpc).toHaveBeenCalledWith('admin_create_instructor_invitation', expect.any(Object)));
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

/* ── V19 W5 T3(a): the single-row delivery check (reconcile) ────────────────── */

test('offers a delivery check on a locked invitation row and routes it to the 0061 reconcile RPC', async () => {
  const fake = buildRepo({
    invoke: async () => ({ data: null, error: functionError({ error: 'invitation_already_delivered' }) }),
    rpc: deliveryRpc({ outcome: 'delivered', authUserId: 'u-9' }),
  });
  await lockAyseRow(fake);

  // Before this affordance the lock was a dead end: the row could neither be sent nor inspected, so the
  // operator had no way to learn whether the e-mail actually went out.
  const check = await waitFor(() => buttonByLabel(reconcileLabel('Ayşe Yılmaz')));
  expect(check.props.accessibilityState).toEqual({ disabled: false, busy: false });

  await fireEvent.press(check);
  await waitFor(() => expect(fake.rpc).toHaveBeenCalledWith(RECONCILE_FN, { p_invitation_id: 'inv-1' }));
  // Reconcile READS the claim; it must never reach the non-idempotent send path.
  expect(fake.invoke).toHaveBeenCalledTimes(1);
});

test('keeps an unlocked pending invitation row free of the check affordance', async () => {
  const fake = buildRepo();
  await renderScreen(fake.repo);

  await waitFor(() => expect(buttonByLabel(resendLabel('Ayşe Yılmaz')).props.accessibilityState.disabled).toBe(false));
  // Deliberate: the affordance exists for the stuck case, not as a third button on every row.
  expect(screen.getAllByRole('button').filter((el) => String(el.props.accessibilityLabel ?? '') === reconcileLabel('Ayşe Yılmaz'))).toHaveLength(0);
  expect(fake.rpc).not.toHaveBeenCalledWith(RECONCILE_FN, expect.anything());
});

test('renders a delivered reconciliation as a neutral confirmation and keeps the row locked', async () => {
  const fake = buildRepo({
    invoke: async () => ({ data: null, error: functionError({ error: 'invitation_already_delivered' }) }),
    rpc: deliveryRpc({ outcome: 'delivered', authUserId: 'u-9' }),
  });
  await lockAyseRow(fake);

  await fireEvent.press(buttonByLabel(reconcileLabel('Ayşe Yılmaz')));
  const notice = await waitFor(() => screen.getByText(RECONCILE_DELIVERED));
  // A proven delivery is not a problem to announce: polite channel, no alert role.
  expect(notice.props.accessibilityLiveRegion).toBe('polite');
  expect(notice.props.accessibilityRole).not.toBe('alert');

  // It is also not a free pass: the claim is real, so a second send would double-invite.
  expect(buttonByLabel(resendLabel('Ayşe Yılmaz')).props.accessibilityState.disabled).toBe(true);
  await fireEvent.press(buttonByLabel(resendLabel('Ayşe Yılmaz')));
  expect(fake.invoke).toHaveBeenCalledTimes(1);
});

test('unlocks the row only when the RPC proves the recorded send did not deliver', async () => {
  const fake = buildRepo({
    invoke: async () => ({ data: null, error: functionError({ error: 'invitation_already_delivered' }) }),
    rpc: deliveryRpc({ outcome: 'not_delivered', previousDeliveryId: 'del-7' }),
  });
  await lockAyseRow(fake);

  await fireEvent.press(buttonByLabel(reconcileLabel('Ayşe Yılmaz')));
  const alert = await waitFor(() => screen.getByText(RECONCILE_NOT_DELIVERED));
  expect(alert.props.accessibilityRole).toBe('alert');
  expect(buttonByLabel(resendLabel('Ayşe Yılmaz')).props.accessibilityState).toEqual({ disabled: false, busy: false });

  await fireEvent.press(buttonByLabel(resendLabel('Ayşe Yılmaz')));
  await waitFor(() => expect(fake.invoke).toHaveBeenCalledTimes(2));
});

test('tells a row with no recorded delivery attempt apart from a provably failed send', async () => {
  const fake = buildRepo({
    invoke: async () => ({ data: null, error: functionError({ error: 'invitation_already_delivered' }) }),
    rpc: deliveryRpc({ outcome: 'nothing_to_reconcile' }),
  });
  await lockAyseRow(fake);

  await fireEvent.press(buttonByLabel(reconcileLabel('Ayşe Yılmaz')));
  const notice = await waitFor(() => screen.getByText(RECONCILE_NO_ATTEMPT));
  // Distinct copy from RECONCILE_NOT_DELIVERED and on the neutral channel: nothing failed, there was
  // simply no attempt to reconcile.
  expect(notice.props.accessibilityRole).not.toBe('alert');
  expect(screen.queryByText(RECONCILE_NOT_DELIVERED)).toBeNull();
  expect(buttonByLabel(resendLabel('Ayşe Yılmaz')).props.accessibilityState.disabled).toBe(false);
});

test('shows a too-soon reconciliation as a status, not a failure, and closes repeat checks on that row', async () => {
  const fake = buildRepo({
    invoke: async () => ({ data: null, error: functionError({ error: 'invitation_already_delivered' }) }),
    rpc: deliveryRpc({ outcome: 'reconcile_too_soon', deliveryId: 'del-7' }),
  });
  await lockAyseRow(fake);

  await fireEvent.press(buttonByLabel(reconcileLabel('Ayşe Yılmaz')));
  const notice = await waitFor(() => screen.getByText(RECONCILE_TOO_SOON));
  expect(notice.props.accessibilityLiveRegion).toBe('polite');
  expect(notice.props.accessibilityRole).not.toBe('alert');
  expect(screen.queryByTestId('instructor-action-error')).toBeNull();

  // No repeat press is offered, so a second tap cannot re-fire the RPC.
  const check = buttonByLabel(reconcileLabel('Ayşe Yılmaz'));
  expect(check.props.accessibilityState).toEqual({ disabled: true, busy: false });
  expect(check.props.accessibilityHint).toBe(RECONCILE_TOO_SOON_HINT);
  await fireEvent.press(check);
  await waitFor(() => expect(fake.invoke).toHaveBeenCalledTimes(1));
  expect(fake.rpc.mock.calls.filter((call) => call[0] === RECONCILE_FN)).toHaveLength(1);

  // The deferral is not evidence about the send, so the row keeps the lock it already had.
  expect(buttonByLabel(resendLabel('Ayşe Yılmaz')).props.accessibilityState.disabled).toBe(true);
});

test('keeps the lock when the invitee already has an account', async () => {
  const fake = buildRepo({
    invoke: async () => ({ data: null, error: functionError({ error: 'invitation_already_delivered' }) }),
    rpc: deliveryRpc({ outcome: 'existing_account', authUserId: 'u-4' }),
  });
  await lockAyseRow(fake);

  await fireEvent.press(buttonByLabel(reconcileLabel('Ayşe Yılmaz')));
  const alert = await waitFor(() => screen.getByText(RECONCILE_EXISTING_ACCOUNT));
  expect(alert.props.accessibilityRole).toBe('alert');
  expect(buttonByLabel(resendLabel('Ayşe Yılmaz')).props.accessibilityState.disabled).toBe(true);
  await fireEvent.press(buttonByLabel(resendLabel('Ayşe Yılmaz')));
  expect(fake.invoke).toHaveBeenCalledTimes(1);
});

test('treats a no-longer-pending reconciliation as informational and frees the row', async () => {
  const fake = buildRepo({
    invoke: async () => ({ data: null, error: functionError({ error: 'invitation_already_delivered' }) }),
    rpc: deliveryRpc({ outcome: 'not_pending' }),
  });
  await lockAyseRow(fake);

  await fireEvent.press(buttonByLabel(reconcileLabel('Ayşe Yılmaz')));
  const notice = await waitFor(() => screen.getByText(RECONCILE_NOT_PENDING));
  // V19-63: a terminal invitation is not a delivery failure, so it must not read as one.
  expect(notice.props.accessibilityRole).not.toBe('alert');
  expect(buttonByLabel(resendLabel('Ayşe Yılmaz')).props.accessibilityState.disabled).toBe(false);
});

test('fails closed when the reconcile RPC is not installed, without inventing a client-side fallback', async () => {
  const fake = buildRepo({
    invoke: async () => ({ data: null, error: functionError({ error: 'invitation_already_delivered' }) }),
    rpc: deliveryRpc(null, RECONCILE_RPC_MISSING_ERROR),
  });
  await lockAyseRow(fake);

  await fireEvent.press(buttonByLabel(reconcileLabel('Ayşe Yılmaz')));
  // On live hosted 0061 is absent, so the press lands on mapSupabaseError's generic UNKNOWN sentence.
  // The lock survives (fail closed) and no local guess is made about what the delivery did.
  const alert = await waitFor(() => screen.getByText(GENERIC_UNKNOWN));
  expect(alert.props.accessibilityRole).toBe('alert');
  expect(buttonByLabel(resendLabel('Ayşe Yılmaz')).props.accessibilityState.disabled).toBe(true);
  expect(fake.invoke).toHaveBeenCalledTimes(1);
});

test('leaves the lock alone for an unrecognised reconciliation token', async () => {
  const fake = buildRepo({
    invoke: async () => ({ data: null, error: functionError({ error: 'invitation_already_delivered' }) }),
    rpc: deliveryRpc({ outcome: 'zzz_unmapped' }),
  });
  await lockAyseRow(fake);

  await fireEvent.press(buttonByLabel(reconcileLabel('Ayşe Yılmaz')));
  const alert = await waitFor(() => screen.getByText(UNCONFIRMED));
  expect(alert.props.accessibilityRole).toBe('alert');
  expect(buttonByLabel(resendLabel('Ayşe Yılmaz')).props.accessibilityState.disabled).toBe(true);
});

/* ── V19 W5 T3(b): per-row in-flight state ─────────────────────────────────── */

test('marks only the toggled instructor busy and leaves a different row actionable', async () => {
  const gate = deferred({ data: true, error: null });
  const fake = buildRepo({ rpc: directoryRpc(gate) });
  await renderScreen(fake.repo);

  const mehmet = await waitFor(() => buttonByLabel(suspendLabel('Mehmet Kaya')));
  expect(mehmet.props.accessibilityState).toEqual({ disabled: false, busy: false });

  await fireEvent.press(mehmet);
  await waitFor(() => expect(fake.rpc).toHaveBeenCalledWith('admin_set_account_status', { p_profile_id: 'p-1', p_status: 'suspended' }));

  expect(buttonByLabel(suspendLabel('Mehmet Kaya')).props.accessibilityState).toEqual({ disabled: true, busy: true });
  // The screen bound loading to toggleStatus.isPending (screen :530), which is true for EVERY row, so a
  // single toggle claimed to be working on the whole directory.
  expect(buttonByLabel(suspendLabel('Fatma Aksoy')).props.accessibilityState).toEqual({ disabled: false, busy: false });

  gate.release(gate.value);
  await waitFor(() => expect(buttonByLabel(suspendLabel('Mehmet Kaya')).props.accessibilityState).toEqual({ disabled: false, busy: false }));
});

test('blocks a second press on the row being toggled without freezing its neighbours', async () => {
  const gate = deferred({ data: true, error: null });
  const fake = buildRepo({ rpc: directoryRpc(gate) });
  await renderScreen(fake.repo);

  await fireEvent.press(await waitFor(() => buttonByLabel(suspendLabel('Mehmet Kaya'))));
  await fireEvent.press(buttonByLabel(suspendLabel('Mehmet Kaya')));
  expect(fake.rpc.mock.calls.filter((call) => call[0] === 'admin_set_account_status')).toHaveLength(1);

  // Two different rows are two different profiles: both may be in flight at once.
  await fireEvent.press(buttonByLabel(suspendLabel('Fatma Aksoy')));
  await waitFor(() => expect(fake.rpc).toHaveBeenCalledWith('admin_set_account_status', { p_profile_id: 'p-2', p_status: 'suspended' }));
  expect(buttonByLabel(suspendLabel('Fatma Aksoy')).props.accessibilityState).toEqual({ disabled: true, busy: true });

  gate.release(gate.value);
  await waitFor(() => expect(buttonByLabel(suspendLabel('Fatma Aksoy')).props.accessibilityState).toEqual({ disabled: false, busy: false }));
});

/* ── V19-05 + A01-NEW-01: revoke & toggleStatus error feedback + Dialog guard ─ */

test('shows actionable error feedback when toggleStatus fails', async () => {
  const fake = buildRepo({
    rpc: async (fn) => {
      if (fn === 'admin_list_instructors') {
        return {
          data: [
            { id: 'p-1', email: 'mehmet@beun.edu.tr', first_name: 'Mehmet', last_name: 'Kaya', role: 'instructor', account_status: 'active', course_count: 1 },
          ],
          error: null,
        };
      }
      if (fn === 'admin_set_account_status') {
        return { data: null, error: { code: '42501', message: 'permission denied' } };
      }
      return { data: [], error: null };
    },
  });
  await renderScreen(fake.repo);

  await fireEvent.press(await waitFor(() => buttonByLabel(suspendLabel('Mehmet Kaya'))));
  const errorBanner = await waitFor(() => screen.getByTestId('instructor-action-error'));
  expect(errorBanner.props.accessibilityRole).toBe('alert');
});

test('keeps revoke dialog open with error feedback on failure and guards duplicate confirm presses while pending', async () => {
  const gate = deferred({ data: null, error: { code: '42501', message: 'permission denied' } });
  const fake = buildRepo({
    rpc: async (fn) => {
      if (fn === 'admin_list_instructors') {
        return {
          data: [
            { id: 'p-1', email: 'mehmet@beun.edu.tr', first_name: 'Mehmet', last_name: 'Kaya', role: 'instructor', account_status: 'active', course_count: 1 },
          ],
          error: null,
        };
      }
      if (fn === 'admin_revoke_instructor') {
        return gate.promise;
      }
      return { data: [], error: null };
    },
  });
  await renderScreen(fake.repo);

  await fireEvent.press(await waitFor(() => buttonByLabel('Mehmet Kaya eğitmen yetkisini kaldır')));
  const confirmBtn = await waitFor(() => screen.getByTestId('instructor-revoke-dialog-confirm'));

  await fireEvent.press(confirmBtn);
  await fireEvent.press(confirmBtn);
  expect(fake.rpc.mock.calls.filter((call) => call[0] === 'admin_revoke_instructor')).toHaveLength(1);

  gate.release(gate.value);
  await waitFor(() => expect(screen.getByTestId('instructor-revoke-dialog-error')).toBeTruthy());
  expect(screen.getByTestId('instructor-revoke-dialog')).toBeTruthy();
});

test('V19-04/05 distinguishes pending-reconciliation delivery fields and exposes reconcile action', async () => {
  const fake = buildRepo({
    invitations: async () => ({
      data: [
        {
          id: 'inv-del-1',
          email: 'zeynep@beun.edu.tr',
          first_name: 'Zeynep',
          last_name: 'Kaya',
          title: null,
          status: 'pending',
          expires_at: '2099-01-01T00:00:00.000Z',
          created_at: '2026-12-10T10:00:00Z',
          delivery_id: 'del-1',
          delivery_requested_at: '2026-12-10T10:01:00Z',
          auth_user_id: null,
        },
      ],
      error: null,
    }),
  });
  await renderScreen(fake.repo);

  await waitFor(() => expect(screen.getByText(/Teslimat doğrulama bekliyor/)).toBeTruthy());
  expect(screen.getByTestId('instructor-reconcile-inv-del-1')).toBeTruthy();
});
