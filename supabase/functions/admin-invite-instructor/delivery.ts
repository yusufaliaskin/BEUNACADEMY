/**
 * Once the provider is called, only a definitive rejection may free the database claim.
 * A lost response, a timeout or a failed link leaves delivery unknown, so 0058 keeps the
 * claim and an operator has to reconcile it; releasing those would allow a second mail.
 */
export type DeliveryOutcome =
  | 'invited'
  | 'invite_released'
  | 'invite_release_failed'
  | 'invite_delivery_unconfirmed';

export interface SendResult {
  readonly userId: string | null;
  /** 'definitive' proves no mail was sent, 'uncertain' means the outcome is unknown. */
  readonly rejection: 'definitive' | 'uncertain' | null;
}

export async function deliverInvitation(
  send: () => Promise<SendResult>,
  link: (userId: string) => Promise<boolean>,
  release: () => Promise<boolean>,
): Promise<DeliveryOutcome> {
  let sent: SendResult;
  try {
    sent = await send();
  } catch {
    return 'invite_delivery_unconfirmed';
  }
  if (sent.rejection === 'definitive') {
    let released = false;
    try {
      released = await release();
    } catch {
      released = false;
    }
    return released ? 'invite_released' : 'invite_release_failed';
  }
  if (!sent.userId) return 'invite_delivery_unconfirmed';
  try {
    return (await link(sent.userId)) ? 'invited' : 'invite_delivery_unconfirmed';
  } catch {
    return 'invite_delivery_unconfirmed';
  }
}
