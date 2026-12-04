import { getSupabaseClient } from '@/services/supabase/client';
import { listAnnouncements } from '@/features/notifications/data/announcementsRepository';

jest.mock('@/services/supabase/client', () => ({ getSupabaseClient: jest.fn() }));
const mockedClient = getSupabaseClient as jest.MockedFunction<typeof getSupabaseClient>;

describe('announcements repository', () => {
  afterEach(() => jest.resetAllMocks());

  it('maps announcements in reverse chronological order', async () => {
    const limit = jest.fn().mockResolvedValue({
      data: [{ id: 'a1', title: 'Duyuru', body: 'Gövde', created_at: '2026-12-04T10:00:00Z' }],
      error: null,
    });
    const order = jest.fn(() => ({ limit }));
    const select = jest.fn(() => ({ order }));
    const from = jest.fn(() => ({ select }));
    mockedClient.mockReturnValue({ ok: true, data: { from } } as never);

    const items = await listAnnouncements();

    expect(from).toHaveBeenCalledWith('announcements');
    expect(items).toEqual([
      { id: 'a1', title: 'Duyuru', body: 'Gövde', createdAt: '2026-12-04T10:00:00Z' },
    ]);
  });

  it('returns an empty list without a configured client', async () => {
    mockedClient.mockReturnValue({ ok: false } as never);
    await expect(listAnnouncements()).resolves.toEqual([]);
  });
});
