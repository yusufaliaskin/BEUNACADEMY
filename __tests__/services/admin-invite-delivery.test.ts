import { deliverInvitation, type SendResult } from '../../supabase/functions/admin-invite-instructor/delivery';

describe('instructor invitation delivery', () => {
  it('confirms a delivered and linked invitation without touching the release path', async () => {
    const send = jest.fn().mockResolvedValue({ userId: 'user-id', rejection: null });
    const link = jest.fn().mockResolvedValue(true);
    const release = jest.fn();
    expect(await deliverInvitation(send, link, release)).toBe('invited');
    expect(send).toHaveBeenCalledTimes(1);
    expect(link).toHaveBeenCalledWith('user-id');
    expect(release).not.toHaveBeenCalled();
  });

  it('releases the claim after a definitive provider rejection', async () => {
    const send = jest.fn().mockResolvedValue({ userId: null, rejection: 'definitive' });
    const link = jest.fn();
    const release = jest.fn().mockResolvedValue(true);
    expect(await deliverInvitation(send, link, release)).toBe('invite_released');
    expect(link).not.toHaveBeenCalled();
    expect(release).toHaveBeenCalledTimes(1);
  });

  it('keeps the claim when releasing a definitive rejection fails', async () => {
    const send = jest.fn().mockResolvedValue({ userId: null, rejection: 'definitive' });
    expect(await deliverInvitation(send, jest.fn(), jest.fn().mockResolvedValue(false)))
      .toBe('invite_release_failed');
    expect(await deliverInvitation(send, jest.fn(), jest.fn().mockRejectedValue(new Error('rpc down'))))
      .toBe('invite_release_failed');
  });

  it('releases a throttled claim as deferred so the same invitation can be retried', async () => {
    const send = jest.fn().mockResolvedValue({ userId: null, rejection: 'deferred' });
    const link = jest.fn();
    const release = jest.fn().mockResolvedValue(true);
    expect(await deliverInvitation(send, link, release)).toBe('invite_deferred');
    expect(link).not.toHaveBeenCalled();
    expect(release).toHaveBeenCalledTimes(1);
  });

  it('reports invite_release_failed when a deferred claim cannot be released', async () => {
    const send = jest.fn().mockResolvedValue({ userId: null, rejection: 'deferred' });
    expect(await deliverInvitation(send, jest.fn(), jest.fn().mockResolvedValue(false)))
      .toBe('invite_release_failed');
  });

  const uncertainCases: readonly [string, () => Promise<SendResult>, (userId: string) => Promise<boolean>][] = [
    ['send throws', () => Promise.reject(new Error('timeout')), async () => true],
    ['send reports an unknown outcome', async () => ({ userId: null, rejection: 'uncertain' as const }), async () => true],
    ['link throws', async () => ({ userId: 'user-id', rejection: null }), () => Promise.reject(new Error('timeout'))],
    ['link rejects', async () => ({ userId: 'user-id', rejection: null }), async () => false],
  ];
  it.each(uncertainCases)('retains an uncertain claim when %s', async (_label, sendImpl, link) => {
    const send = jest.fn(sendImpl);
    const release = jest.fn().mockResolvedValue(true);
    expect(await deliverInvitation(send, link, release)).toBe('invite_delivery_unconfirmed');
    expect(send).toHaveBeenCalledTimes(1);
    expect(release).not.toHaveBeenCalled();
  });
});
