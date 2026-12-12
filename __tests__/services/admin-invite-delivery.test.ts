import { deliverInvitation } from '../../supabase/functions/admin-invite-instructor/delivery';

describe('instructor invitation delivery', () => {
  it('confirms a delivered and linked invitation', async () => {
    const send = jest.fn().mockResolvedValue({ userId: 'user-id' });
    const link = jest.fn().mockResolvedValue(true);
    expect(await deliverInvitation(send, link)).toBe('invited');
    expect(send).toHaveBeenCalledTimes(1);
    expect(link).toHaveBeenCalledWith('user-id');
  });

  it.each([
    ['provider throws', () => Promise.reject(new Error('timeout')), jest.fn()],
    ['provider reports an error', () => Promise.resolve({ userId: null }), jest.fn()],
    ['link throws', () => Promise.resolve({ userId: 'user-id' }), jest.fn().mockRejectedValue(new Error('timeout'))],
    ['link rejects', () => Promise.resolve({ userId: 'user-id' }), jest.fn().mockResolvedValue(false)],
  ])('retains an uncertain claim when %s', async (_label, provider, link) => {
    const send = jest.fn<Promise<{ userId: string | null }>, []>().mockImplementation(provider);
    expect(await deliverInvitation(send, link)).toBe('invite_delivery_unconfirmed');
    expect(send).toHaveBeenCalledTimes(1);
  });
});
