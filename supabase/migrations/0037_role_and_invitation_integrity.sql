-- Preserve legacy role values for shared data while requiring explicit instructor authorization.
BEGIN;

CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = pg_catalog
AS $$
DECLARE
  v_first text := nullif(left(btrim(NEW.raw_user_meta_data ->> 'first_name'), 60), '');
  v_last text := nullif(left(btrim(NEW.raw_user_meta_data ->> 'last_name'), 60), '');
  v_display text := nullif(left(btrim(NEW.raw_user_meta_data ->> 'display_name'), 120), '');
BEGIN
  INSERT INTO public.profiles (id, display_name, first_name, last_name, role)
  VALUES (NEW.id, coalesce(v_display, nullif(concat_ws(' ', v_first, v_last), '')), v_first, v_last, 'user')
  ON CONFLICT (id) DO NOTHING;

  IF to_regclass('public.user_settings') IS NOT NULL THEN
    INSERT INTO public.user_settings (profile_id) VALUES (NEW.id) ON CONFLICT (profile_id) DO NOTHING;
  END IF;
  IF to_regclass('public.user_preferences') IS NOT NULL THEN
    INSERT INTO public.user_preferences (profile_id) VALUES (NEW.id) ON CONFLICT (profile_id) DO NOTHING;
  END IF;
  IF to_regclass('public.user_levels') IS NOT NULL THEN
    INSERT INTO public.user_levels (profile_id) VALUES (NEW.id) ON CONFLICT (profile_id) DO NOTHING;
  END IF;
  RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION public.guard_profile_role()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog
AS $$
BEGIN
  IF current_user IN ('anon', 'authenticated') THEN
    IF TG_OP = 'INSERT' THEN
      IF NEW.role IS DISTINCT FROM 'user' OR NEW.account_status IS DISTINCT FROM 'active' THEN
        RAISE EXCEPTION 'profile_authority_requires_server' USING ERRCODE = '42501';
      END IF;
    ELSIF NEW.role IS DISTINCT FROM OLD.role OR NEW.account_status IS DISTINCT FROM OLD.account_status THEN
      RAISE EXCEPTION 'profile_authority_requires_server' USING ERRCODE = '42501';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

-- The mobile and shared web histories used different trigger names. Consolidate them.
DROP TRIGGER IF EXISTS trg_profiles_role_guard ON public.profiles;
DROP TRIGGER IF EXISTS trg_profiles_guard_role ON public.profiles;
CREATE TRIGGER trg_profiles_guard_role
  BEFORE INSERT OR UPDATE ON public.profiles
  FOR EACH ROW EXECUTE FUNCTION public.guard_profile_role();

-- Auth bootstrap owns profile creation. Direct deletion must use the account-deletion contract.
REVOKE INSERT, DELETE ON public.profiles FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.has_active_account()
RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = pg_catalog
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.profiles
    WHERE id = auth.uid() AND account_status = 'active'
  );
$$;
REVOKE ALL ON FUNCTION public.has_active_account() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.has_active_account() TO authenticated;

CREATE OR REPLACE FUNCTION public.is_content_manager(p_uid uuid DEFAULT auth.uid())
RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = pg_catalog
AS $$
  SELECT coalesce(p_uid = auth.uid(), false) AND EXISTS (
    SELECT 1 FROM public.profiles
    WHERE id = p_uid AND role IN ('instructor', 'admin') AND account_status = 'active'
  );
$$;

CREATE OR REPLACE FUNCTION public.is_course_instructor(p_course_id text, p_uid uuid DEFAULT auth.uid())
RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = pg_catalog
AS $$
  SELECT coalesce(p_uid = auth.uid(), false) AND EXISTS (
    SELECT 1 FROM public.profiles AS p
    WHERE p.id = p_uid AND p.role = 'instructor' AND p.account_status = 'active'
      AND (
        EXISTS (SELECT 1 FROM public.courses AS c WHERE c.id = p_course_id AND c.owner_id = p.id)
        OR EXISTS (SELECT 1 FROM public.course_assignments AS a
                   WHERE a.course_id = p_course_id AND a.instructor_id = p.id)
      )
  );
$$;

CREATE OR REPLACE FUNCTION public.is_course_owner(p_course_id text, p_uid uuid DEFAULT auth.uid())
RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = pg_catalog
AS $$
  SELECT coalesce(p_uid = auth.uid(), false) AND EXISTS (
    SELECT 1 FROM public.profiles AS p
    JOIN public.courses AS c ON c.owner_id = p.id
    WHERE c.id = p_course_id AND p.id = p_uid
      AND p.role IN ('instructor', 'admin') AND p.account_status = 'active'
  );
$$;

DROP POLICY IF EXISTS courses_assigned_instructor_update ON public.courses;
CREATE POLICY courses_assigned_instructor_update ON public.courses
  FOR UPDATE TO authenticated
  USING (public.is_course_instructor(id, auth.uid()))
  WITH CHECK (public.is_course_instructor(id, auth.uid()));

-- The client lists its own assigned courses. Grant the read explicitly because
-- shared Postgres defaults differ between the local fixture and hosted history.
GRANT SELECT ON public.course_assignments TO authenticated;
DROP POLICY IF EXISTS course_assignments_instructor_read ON public.course_assignments;
CREATE POLICY course_assignments_instructor_read ON public.course_assignments
  FOR SELECT TO authenticated
  USING (instructor_id = auth.uid() AND public.is_content_manager(auth.uid()));

CREATE OR REPLACE FUNCTION public.is_enrolled(p_course text)
RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = pg_catalog
AS $$
  SELECT public.has_active_account() AND EXISTS (
    SELECT 1 FROM public.enrollments
    WHERE profile_id = auth.uid() AND course_id = p_course
  );
$$;

-- Keep the own profile readable so the sign-in and foreground checks can show suspension.
DO $$
DECLARE
  v_table text;
BEGIN
  FOR v_table IN
    SELECT c.relname
    FROM pg_class AS c JOIN pg_namespace AS n ON n.oid = c.relnamespace
    WHERE n.nspname = 'public' AND c.relrowsecurity AND c.relname IN (
      'enrollments', 'lesson_progress', 'course_progress', 'quiz_attempts', 'quiz_answers',
      'quiz_receipts', 'final_attempts', 'final_answers', 'final_receipts', 'practice_attempts',
      'practice_answers', 'mini_project_progress', 'course_bookmarks', 'lesson_bookmarks',
      'lesson_highlights', 'study_plans', 'study_sessions', 'learning_activity',
      'learning_notes', 'learning_events', 'user_preferences', 'user_settings',
      'notification_reads', 'course_likes', 'support_requests', 'content_reports',
      'course_assignments'
    )
  LOOP
    EXECUTE format(
      'DROP POLICY IF EXISTS active_account_required ON public.%I',
      v_table
    );
    EXECUTE format(
      'CREATE POLICY active_account_required ON public.%I AS RESTRICTIVE FOR ALL TO authenticated USING ((SELECT public.has_active_account())) WITH CHECK ((SELECT public.has_active_account()))',
      v_table
    );
  END LOOP;
END;
$$;

DROP POLICY IF EXISTS active_account_profile_update ON public.profiles;
CREATE POLICY active_account_profile_update ON public.profiles AS RESTRICTIVE
  FOR UPDATE TO authenticated
  USING ((SELECT public.has_active_account()))
  WITH CHECK ((SELECT public.has_active_account()));

-- A suspended principal may still have a signed access token. Apply the
-- same live authority check to writes issued through older definer RPCs.
CREATE OR REPLACE FUNCTION public.guard_active_account_write()
RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = pg_catalog
AS $$
BEGIN
  IF auth.uid() IS NOT NULL AND auth.role() = 'authenticated' AND NOT public.has_active_account() THEN
    RAISE EXCEPTION 'account_inactive' USING ERRCODE = '42501';
  END IF;
  RETURN NULL;
END;
$$;
REVOKE ALL ON FUNCTION public.guard_active_account_write() FROM PUBLIC, anon, authenticated;

DO $$
DECLARE
  v_table text;
BEGIN
  FOREACH v_table IN ARRAY ARRAY[
    'enrollments','lesson_progress','course_progress','quiz_attempts','quiz_answers','quiz_receipts',
    'final_attempts','final_answers','final_receipts','practice_attempts','practice_answers',
    'mini_project_progress','study_sessions'
  ]
  LOOP
    IF to_regclass('public.' || v_table) IS NOT NULL THEN
      EXECUTE format(
        'DROP TRIGGER IF EXISTS trg_active_account_write ON public.%I',
        v_table
      );
      EXECUTE format(
        'CREATE TRIGGER trg_active_account_write BEFORE INSERT OR UPDATE OR DELETE ON public.%I FOR EACH STATEMENT EXECUTE FUNCTION public.guard_active_account_write()',
        v_table
      );
    END IF;
  END LOOP;
END;
$$;

ALTER TABLE public.instructor_invitations
  ADD COLUMN IF NOT EXISTS auth_user_id uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS delivery_id uuid,
  ADD COLUMN IF NOT EXISTS delivery_requested_at timestamptz,
  ADD COLUMN IF NOT EXISTS last_sent_at timestamptz,
  ADD COLUMN IF NOT EXISTS delivery_attempts integer NOT NULL DEFAULT 0 CHECK (delivery_attempts >= 0);

CREATE UNIQUE INDEX IF NOT EXISTS ux_instructor_invitations_pending_auth_user
  ON public.instructor_invitations (auth_user_id)
  WHERE status = 'pending' AND auth_user_id IS NOT NULL;

REVOKE INSERT, UPDATE, DELETE ON public.instructor_invitations FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.admin_create_instructor_invitation(
  p_email text, p_first_name text, p_last_name text,
  p_title text DEFAULT NULL, p_expertise text DEFAULT NULL, p_bio text DEFAULT NULL
)
RETURNS public.instructor_invitations
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = pg_catalog
AS $$
DECLARE
  v_email text := lower(btrim(p_email));
  v_first text := nullif(btrim(p_first_name), '');
  v_last text := nullif(btrim(p_last_name), '');
  v_invite public.instructor_invitations%ROWTYPE;
BEGIN
  IF NOT public.is_admin() THEN
    RAISE EXCEPTION 'admin_required' USING ERRCODE = '42501';
  END IF;
  IF v_email IS NULL OR char_length(v_email) > 254 OR v_email !~ '^[^[:space:]@]+@[^[:space:]@]+[.][^[:space:]@]+$'
    OR v_first IS NULL OR char_length(v_first) > 60 OR v_last IS NULL OR char_length(v_last) > 60
    OR char_length(p_title) > 120 OR char_length(p_expertise) > 240 OR char_length(p_bio) > 2000 THEN
    RAISE EXCEPTION 'invalid_invitation' USING ERRCODE = '22023';
  END IF;

  PERFORM pg_advisory_xact_lock(hashtextextended('instructor.invitation.' || v_email, 0));
  IF EXISTS (
    SELECT 1 FROM auth.users AS u
    WHERE lower(u.email) = v_email
      AND (u.email_confirmed_at IS NOT NULL OR u.invited_at IS NULL)
  ) THEN
    RAISE EXCEPTION 'existing_account_use_promotion' USING ERRCODE = '23505';
  END IF;

  UPDATE public.instructor_invitations
  SET status = 'expired', updated_at = now()
  WHERE lower(email) = v_email AND status = 'pending' AND expires_at <= now();

  INSERT INTO public.instructor_invitations (email,first_name,last_name,title,expertise,bio,invited_by)
  VALUES (v_email,v_first,v_last,nullif(btrim(p_title),''),nullif(btrim(p_expertise),''),nullif(btrim(p_bio),''),auth.uid())
  RETURNING * INTO v_invite;

  INSERT INTO public.audit_events (actor_id,action,entity_type,entity_id)
  VALUES (auth.uid(),'instructor.invitation_created','instructor_invitation',v_invite.id::text);

  RETURN v_invite;
END;
$$;

CREATE OR REPLACE FUNCTION public.admin_cancel_instructor_invitation(p_invitation_id uuid)
RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = pg_catalog
AS $$
BEGIN
  IF NOT public.is_admin() THEN
    RAISE EXCEPTION 'admin_required' USING ERRCODE = '42501';
  END IF;

  UPDATE public.instructor_invitations
  SET status = 'revoked', updated_at = now(), delivery_id = NULL
  WHERE id = p_invitation_id AND status = 'pending';
  IF NOT FOUND THEN RETURN false; END IF;

  INSERT INTO public.audit_events (actor_id,action,entity_type,entity_id)
  VALUES (auth.uid(),'instructor.invitation_cancelled','instructor_invitation',p_invitation_id::text);
  RETURN true;
END;
$$;

CREATE OR REPLACE FUNCTION public.admin_begin_instructor_invitation_delivery(p_invitation_id uuid)
RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = pg_catalog
AS $$
DECLARE
  v_invite public.instructor_invitations%ROWTYPE;
BEGIN
  IF NOT public.is_admin() THEN
    RAISE EXCEPTION 'admin_required' USING ERRCODE = '42501';
  END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended('instructor.delivery', 0));
  SELECT * INTO v_invite FROM public.instructor_invitations WHERE id = p_invitation_id FOR UPDATE;
  IF NOT FOUND THEN RETURN jsonb_build_object('error', 'invitation_not_found'); END IF;
  IF v_invite.status <> 'pending' THEN RETURN jsonb_build_object('error', 'invitation_not_pending'); END IF;
  IF v_invite.expires_at <= now() THEN RETURN jsonb_build_object('error', 'invitation_expired'); END IF;
  IF v_invite.delivery_requested_at > now() - interval '90 seconds' OR (
    SELECT count(*) FROM public.audit_events
    WHERE action = 'instructor.invitation_delivery_requested' AND created_at > now() - interval '1 hour'
  ) >= 5 THEN
    RETURN jsonb_build_object('error', 'invite_rate_limited');
  END IF;
  IF EXISTS (
    SELECT 1 FROM auth.users AS u WHERE lower(u.email) = lower(v_invite.email)
      AND (u.email_confirmed_at IS NOT NULL OR u.invited_at IS NULL)
  ) THEN
    RETURN jsonb_build_object('error', 'existing_account_use_promotion');
  END IF;

  UPDATE public.instructor_invitations
  SET delivery_id = gen_random_uuid(), delivery_attempts = delivery_attempts + 1,
      delivery_requested_at = now(), updated_at = now()
  WHERE id = p_invitation_id RETURNING * INTO v_invite;

  INSERT INTO public.audit_events (actor_id,action,entity_type,entity_id)
  VALUES (auth.uid(),'instructor.invitation_delivery_requested','instructor_invitation',v_invite.id::text);
  RETURN jsonb_build_object('deliveryId',v_invite.delivery_id,'email',v_invite.email,
                            'firstName',v_invite.first_name,'lastName',v_invite.last_name);
END;
$$;

CREATE OR REPLACE FUNCTION public.finish_instructor_invitation_delivery(
  p_invitation_id uuid, p_delivery_id uuid, p_auth_user_id uuid, p_actor_id uuid
)
RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = pg_catalog
AS $$
BEGIN
  -- The Edge Function calls this only after GoTrue returned the invited identity.
  UPDATE public.instructor_invitations AS i
  SET auth_user_id = p_auth_user_id, last_sent_at = now(), delivery_id = NULL, updated_at = now()
  WHERE i.id = p_invitation_id AND i.delivery_id = p_delivery_id
    AND i.status = 'pending' AND i.expires_at > now()
    AND EXISTS (
      SELECT 1 FROM auth.users AS u
      WHERE u.id = p_auth_user_id AND lower(u.email) = lower(i.email) AND u.invited_at IS NOT NULL
    );
  IF NOT FOUND THEN RETURN false; END IF;
  INSERT INTO public.audit_events (actor_id,action,entity_type,entity_id)
  VALUES (p_actor_id,'instructor.invite_sent','instructor_invitation',p_invitation_id::text);
  RETURN true;
END;
$$;

CREATE OR REPLACE FUNCTION public.accept_instructor_invitation()
RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = pg_catalog
AS $$
DECLARE
  v_actor uuid := auth.uid();
  v_invite public.instructor_invitations%ROWTYPE;
BEGIN
  SELECT i.* INTO v_invite FROM public.instructor_invitations AS i
  JOIN auth.users AS u ON u.id = i.auth_user_id AND lower(u.email) = lower(i.email)
  WHERE i.auth_user_id = v_actor AND i.status = 'pending' AND i.expires_at > now()
    AND u.email_confirmed_at IS NOT NULL AND nullif(u.encrypted_password, '') IS NOT NULL
    AND u.invited_at IS NOT NULL
  FOR UPDATE OF i;
  IF NOT FOUND THEN
    RETURN EXISTS (
      SELECT 1 FROM public.instructor_invitations AS i
      JOIN public.profiles AS p ON p.id = i.accepted_profile_id
      WHERE p.id = v_actor AND p.role = 'instructor' AND p.account_status = 'active' AND i.status = 'accepted'
    );
  END IF;

  UPDATE public.profiles
  SET role = 'instructor', account_status = 'active',
      first_name = v_invite.first_name, last_name = v_invite.last_name,
      instructor_title = v_invite.title, expertise = v_invite.expertise, bio = v_invite.bio,
      updated_at = now()
  WHERE id = v_actor AND role IN ('user', 'instructor') AND account_status IN ('active', 'invited');
  IF NOT FOUND THEN RETURN false; END IF;

  UPDATE public.instructor_invitations
  SET status = 'accepted', accepted_profile_id = v_actor, updated_at = now()
  WHERE id = v_invite.id;

  INSERT INTO public.audit_events (actor_id,action,entity_type,entity_id)
  VALUES (v_actor,'instructor.invitation_accepted','instructor_invitation',v_invite.id::text);
  RETURN true;
END;
$$;

CREATE OR REPLACE FUNCTION public.admin_assign_course_owner(p_course_id text, p_owner_id uuid)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog
AS $$
DECLARE
  v_actor uuid := auth.uid();
  v_owner_role text;
  v_owner_status text;
BEGIN
  IF NOT public.is_admin_uuid(v_actor) THEN
    RAISE EXCEPTION 'admin_required' USING ERRCODE = '42501';
  END IF;

  SELECT role, account_status INTO v_owner_role, v_owner_status
  FROM public.profiles WHERE id = p_owner_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'owner_not_found' USING ERRCODE = '22023';
  END IF;
  IF v_owner_role NOT IN ('instructor', 'admin') OR v_owner_status <> 'active' THEN
    RAISE EXCEPTION 'owner_not_eligible' USING ERRCODE = '22023';
  END IF;

  UPDATE public.courses SET owner_id = p_owner_id, updated_at = now() WHERE id = p_course_id;
  IF NOT FOUND THEN
    RETURN false;
  END IF;

  INSERT INTO public.audit_events (actor_id, action, entity_type, entity_id, detail)
  VALUES (v_actor, 'course.assign_owner', 'course', p_course_id,
          jsonb_build_object('owner_id', p_owner_id));

  RETURN true;
END;
$$;

CREATE OR REPLACE FUNCTION public.admin_assign_course_instructor(p_course_id text, p_profile_id uuid)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog
AS $$
BEGIN
  IF NOT public.is_admin_uuid(auth.uid()) THEN
    RAISE EXCEPTION 'admin_required' USING ERRCODE = '42501';
  END IF;

  INSERT INTO public.course_assignments (course_id, instructor_id, assigned_by)
  SELECT p_course_id, p_profile_id, auth.uid()
  WHERE EXISTS (SELECT 1 FROM public.courses WHERE id = p_course_id)
    AND EXISTS (
      SELECT 1 FROM public.profiles
      WHERE id = p_profile_id AND role IN ('instructor', 'admin') AND account_status = 'active'
    )
  ON CONFLICT (course_id, instructor_id) DO NOTHING;

  IF NOT FOUND THEN
    RETURN false;
  END IF;

  INSERT INTO public.audit_events (actor_id, action, entity_type, entity_id, detail)
  VALUES (auth.uid(), 'course.assign_instructor', 'course', p_course_id,
          jsonb_build_object('instructor_id', p_profile_id));

  RETURN true;
END;
$$;

CREATE OR REPLACE FUNCTION public.admin_list_instructors()
RETURNS TABLE (
  id uuid,
  email text,
  display_name text,
  first_name text,
  last_name text,
  instructor_title text,
  expertise text,
  bio text,
  role text,
  account_status text,
  course_count bigint
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog
AS $$
  SELECT p.id,
         u.email::text,
         p.display_name,
         p.first_name,
         p.last_name,
         p.instructor_title,
         p.expertise,
         p.bio,
         p.role,
         p.account_status,
         (SELECT count(*) FROM public.courses c WHERE c.owner_id = p.id)
  FROM public.profiles p
  JOIN auth.users u ON u.id = p.id
  WHERE public.is_admin_uuid(auth.uid())
    AND p.role IN ('instructor', 'admin')
  ORDER BY p.updated_at DESC;
$$;

CREATE OR REPLACE FUNCTION public.admin_promote_instructor(p_email text)
RETURNS text
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog
AS $$
DECLARE
  v_actor uuid := auth.uid();
  v_profile public.profiles%ROWTYPE;
BEGIN
  IF NOT public.is_admin_uuid(v_actor) THEN
    RAISE EXCEPTION 'admin_required' USING ERRCODE = '42501';
  END IF;
  IF p_email IS NULL OR btrim(p_email) = '' THEN
    RAISE EXCEPTION 'email_required' USING ERRCODE = '22023';
  END IF;

  SELECT p.* INTO v_profile
  FROM public.profiles p
  JOIN auth.users u ON u.id = p.id
  WHERE lower(u.email) = lower(btrim(p_email))
  ORDER BY p.id LIMIT 1 FOR UPDATE OF p;

  IF NOT FOUND THEN
    RETURN 'not_found';
  END IF;
  IF v_profile.role = 'admin' THEN
    RETURN 'already_admin';
  END IF;
  IF v_profile.account_status <> 'active' OR NOT EXISTS (
    SELECT 1 FROM auth.users WHERE id = v_profile.id AND email_confirmed_at IS NOT NULL
  ) THEN
    RETURN 'inactive';
  END IF;

  UPDATE public.profiles
  SET role = 'instructor', updated_at = now()
  WHERE id = v_profile.id;

  INSERT INTO public.audit_events (actor_id, action, entity_type, entity_id, detail)
  VALUES (v_actor, 'role.promote_instructor', 'profile', v_profile.id::text,
          jsonb_build_object('previous_role', v_profile.role));

  RETURN 'promoted';
END;
$$;

CREATE OR REPLACE FUNCTION public.admin_revoke_instructor(p_profile_id uuid)
RETURNS text
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog
AS $$
DECLARE
  v_actor uuid := auth.uid();
  v_previous text;
BEGIN
  IF NOT public.is_admin_uuid(v_actor) THEN
    RAISE EXCEPTION 'admin_required' USING ERRCODE = '42501';
  END IF;
  IF p_profile_id = v_actor THEN
    RAISE EXCEPTION 'self_role_change_forbidden' USING ERRCODE = '42501';
  END IF;

  UPDATE public.instructor_invitations
  SET status = 'revoked', updated_at = now(), delivery_id = NULL
  WHERE auth_user_id = p_profile_id AND status = 'pending';

  SELECT role INTO v_previous FROM public.profiles WHERE id = p_profile_id FOR UPDATE;
  IF NOT FOUND THEN
    RETURN 'not_found';
  END IF;
  IF v_previous = 'admin' THEN
    RETURN 'admin_untouched';
  END IF;

  UPDATE public.profiles SET role = 'user', updated_at = now()
  WHERE id = p_profile_id AND role <> 'user';

  INSERT INTO public.audit_events (actor_id, action, entity_type, entity_id, detail)
  VALUES (v_actor, 'role.revoke_instructor', 'profile', p_profile_id::text,
          jsonb_build_object('previous_role', v_previous));

  RETURN 'revoked';
END;
$$;

REVOKE ALL ON FUNCTION public.admin_create_instructor_invitation(text,text,text,text,text,text),
  public.admin_cancel_instructor_invitation(uuid), public.admin_begin_instructor_invitation_delivery(uuid),
  public.finish_instructor_invitation_delivery(uuid,uuid,uuid,uuid),
  public.accept_instructor_invitation()
FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.admin_create_instructor_invitation(text,text,text,text,text,text),
  public.admin_cancel_instructor_invitation(uuid), public.admin_begin_instructor_invitation_delivery(uuid),
  public.accept_instructor_invitation()
TO authenticated;
GRANT EXECUTE ON FUNCTION public.finish_instructor_invitation_delivery(uuid,uuid,uuid,uuid) TO service_role;

COMMIT;
