/** Once the provider is called, any uncertain outcome must retain the database claim. */
export async function deliverInvitation(
  send: () => Promise<{ userId: string | null }>,
  link: (userId: string) => Promise<boolean>,
): Promise<'invited' | 'invite_delivery_unconfirmed'> {
  try {
    const { userId } = await send();
    if (!userId || !(await link(userId))) return 'invite_delivery_unconfirmed';
    return 'invited';
  } catch {
    return 'invite_delivery_unconfirmed';
  }
}
