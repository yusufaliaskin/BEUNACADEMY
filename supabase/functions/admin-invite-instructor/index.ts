// Edge Function: admin-invite-instructor
//
// Sends the Supabase Auth invitation for a pending instructor invitation and
// grants the instructor role to the invited identity. The service-role key is
// read only from the function environment; it is never bundled into the app.
//
// Deployment requires explicit user approval (hosted change) plus secrets:
//   SUPABASE_URL, SUPABASE_ANON_KEY, SUPABASE_SERVICE_ROLE_KEY, APP_AUTH_REDIRECT_URL
// Until deployed, the mobile admin screen stores pending invitations and marks
// the email delivery step as blocked.

import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.45.4';

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, 'Content-Type': 'application/json' },
  });
}

Deno.serve(async (request) => {
  if (request.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });
  if (request.method !== 'POST') return json({ error: 'method_not_allowed' }, 405);

  const supabaseUrl = Deno.env.get('SUPABASE_URL');
  const anonKey = Deno.env.get('SUPABASE_ANON_KEY');
  const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
  const redirectTo = Deno.env.get('APP_AUTH_REDIRECT_URL');
  if (!supabaseUrl || !anonKey || !serviceKey || !redirectTo) {
    return json({ error: 'server_not_configured' }, 503);
  }

  const authorization = request.headers.get('Authorization');
  if (!authorization) return json({ error: 'unauthorized' }, 401);

  const userClient = createClient(supabaseUrl, anonKey, {
    global: { headers: { Authorization: authorization } },
  });
  const { data: isAdmin, error: adminError } = await userClient.rpc('is_admin');
  if (adminError || isAdmin !== true) return json({ error: 'forbidden' }, 403);

  let invitationId: string | undefined;
  try {
    const body = await request.json();
    invitationId = typeof body?.invitationId === 'string' ? body.invitationId : undefined;
  } catch {
    return json({ error: 'invalid_body' }, 400);
  }
  if (!invitationId) return json({ error: 'invitation_required' }, 400);

  const admin = createClient(supabaseUrl, serviceKey, {
    auth: { autoRefreshToken: false, persistSession: false },
  });

  const { data: invitation, error: invitationError } = await admin
    .from('instructor_invitations')
    .select('id,email,first_name,last_name,status,expires_at')
    .eq('id', invitationId)
    .maybeSingle();

  if (invitationError || !invitation) return json({ error: 'invitation_not_found' }, 404);
  if (invitation.status !== 'pending') return json({ error: 'invitation_not_pending' }, 409);
  if (new Date(invitation.expires_at).getTime() < Date.now()) {
    await admin.from('instructor_invitations').update({ status: 'expired' }).eq('id', invitationId);
    return json({ error: 'invitation_expired' }, 410);
  }

  const displayName = `${invitation.first_name} ${invitation.last_name}`.trim();
  const { data: invited, error: inviteError } = await admin.auth.admin.inviteUserByEmail(
    invitation.email,
    {
      redirectTo,
      data: {
        first_name: invitation.first_name,
        last_name: invitation.last_name,
        display_name: displayName,
      },
    },
  );

  if (inviteError) {
    const status = /already/i.test(inviteError.message) ? 409 : 502;
    return json({ error: 'invite_failed' }, status);
  }

  const invitedUserId = invited?.user?.id;
  if (invitedUserId) {
    const { error: roleError } = await admin
      .from('profiles')
      .update({ role: 'instructor', first_name: invitation.first_name, last_name: invitation.last_name })
      .eq('id', invitedUserId);
    if (roleError) return json({ error: 'role_assignment_failed' }, 502);

    await admin.from('audit_events').insert({
      actor_id: (await userClient.auth.getUser()).data.user?.id ?? null,
      action: 'instructor.invite_sent',
      entity_type: 'instructor_invitation',
      entity_id: invitationId,
      detail: { email: invitation.email },
    });
  }

  return json({ status: 'invited' });
});
