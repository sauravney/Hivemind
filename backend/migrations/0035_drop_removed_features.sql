-- Phase 2 cleanup: drop what the features removed in Phase 1 left behind
-- (billing, voice, media, the MCP server's OAuth, personal access tokens,
-- phone and social sign-in, the admin app), and rewrite the two housekeeping
-- functions that still referred to them.

DROP FUNCTION IF EXISTS app.resolve_access_token(text);
--> statement-breakpoint
DROP FUNCTION IF EXISTS app.revoke_member_access(uuid, uuid);
--> statement-breakpoint
DROP FUNCTION IF EXISTS app.voice_session_owner(uuid);
--> statement-breakpoint
DROP FUNCTION IF EXISTS app.workspace_member_count(uuid);
--> statement-breakpoint
DROP FUNCTION IF EXISTS app.workspace_extra_cost(uuid, timestamp with time zone);
--> statement-breakpoint
DROP FUNCTION IF EXISTS app.workspace_extra_cost_between(uuid, timestamp with time zone, timestamp with time zone);
--> statement-breakpoint
DROP FUNCTION IF EXISTS app.admin_overview();
--> statement-breakpoint
DROP FUNCTION IF EXISTS app.admin_usage_by_day(timestamp with time zone);
--> statement-breakpoint
DROP FUNCTION IF EXISTS app.admin_top_workspaces(timestamp with time zone, integer);
--> statement-breakpoint
DROP FUNCTION IF EXISTS app.admin_top_users(timestamp with time zone, integer);
--> statement-breakpoint
DROP FUNCTION IF EXISTS app.admin_user_cost(uuid, timestamp with time zone);
--> statement-breakpoint
DROP FUNCTION IF EXISTS app.admin_user_workspaces(uuid);
--> statement-breakpoint
DROP FUNCTION IF EXISTS app.admin_voice_by_day(timestamp with time zone);
--> statement-breakpoint
DROP FUNCTION IF EXISTS app.admin_voice_summary(timestamp with time zone, integer);
--> statement-breakpoint
ALTER TABLE "login_tickets" DISABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "phone_challenges" DISABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "user_identities" DISABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "personal_access_tokens" DISABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "oauth_authorizations" DISABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "oauth_clients" DISABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "oauth_grants" DISABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "billing_accounts" DISABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "billing_events" DISABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "extra_usage_requests" DISABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "usage_alerts" DISABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "usage_windows" DISABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "voice_sessions" DISABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "voice_turns" DISABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "user_voices" DISABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "media" DISABLE ROW LEVEL SECURITY;--> statement-breakpoint
DROP TABLE "login_tickets" CASCADE;--> statement-breakpoint
DROP TABLE "phone_challenges" CASCADE;--> statement-breakpoint
DROP TABLE "user_identities" CASCADE;--> statement-breakpoint
DROP TABLE "personal_access_tokens" CASCADE;--> statement-breakpoint
DROP TABLE "oauth_authorizations" CASCADE;--> statement-breakpoint
DROP TABLE "oauth_clients" CASCADE;--> statement-breakpoint
DROP TABLE "oauth_grants" CASCADE;--> statement-breakpoint
DROP TABLE "billing_accounts" CASCADE;--> statement-breakpoint
DROP TABLE "billing_events" CASCADE;--> statement-breakpoint
DROP TABLE "extra_usage_requests" CASCADE;--> statement-breakpoint
DROP TABLE "usage_alerts" CASCADE;--> statement-breakpoint
DROP TABLE "usage_windows" CASCADE;--> statement-breakpoint
DROP TABLE "voice_sessions" CASCADE;--> statement-breakpoint
DROP TABLE "voice_turns" CASCADE;--> statement-breakpoint
DROP TABLE "user_voices" CASCADE;--> statement-breakpoint
DROP TABLE "media" CASCADE;--> statement-breakpoint
ALTER TABLE "users" DROP CONSTRAINT "users_phone_unique";--> statement-breakpoint
ALTER TABLE "users" DROP COLUMN "phone";--> statement-breakpoint
ALTER TABLE "users" DROP COLUMN "phone_verified_at";--> statement-breakpoint
ALTER TABLE "users" DROP COLUMN "voice_preference";--> statement-breakpoint
ALTER TABLE "messages" DROP COLUMN "voice_session_id";--> statement-breakpoint
DROP TYPE "public"."identity_provider";--> statement-breakpoint
DROP TYPE "public"."phone_challenge_purpose";--> statement-breakpoint
DROP TYPE "public"."oauth_authorization_status";--> statement-breakpoint
DROP TYPE "public"."billing_interval";--> statement-breakpoint
DROP TYPE "public"."billing_plan";--> statement-breakpoint
DROP TYPE "public"."billing_provider";--> statement-breakpoint
DROP TYPE "public"."billing_status";--> statement-breakpoint
DROP TYPE "public"."usage_window_kind";--> statement-breakpoint
DROP TYPE "public"."voice_session_status";--> statement-breakpoint
DROP TYPE "public"."media_kind";--> statement-breakpoint
DROP TYPE "public"."media_status";
--> statement-breakpoint

-- The report loses the keys for tokens, sign-in tickets, phone codes, and
-- OAuth rows, which no longer exist. The return type is unchanged (jsonb).
CREATE OR REPLACE FUNCTION app.run_maintenance()
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  refresh_deleted integer;
  runs_expired integer;
  runs_deleted integer;
  states_cleared integer;
  signups_deleted integer;
  resets_deleted integer;
  invitations_deleted integer;
  audit_deleted integer;
BEGIN
  -- Refresh tokens a day past expiry, or a week after they were revoked
  -- (kept that long so reuse of a stolen token is still detected).
  DELETE FROM refresh_tokens
  WHERE expires_at < now() - interval '1 day' OR revoked_at < now() - interval '7 days';
  GET DIAGNOSTICS refresh_deleted = ROW_COUNT;

  -- Approvals nobody answered for a week: cancel the run and close the reply.
  WITH expired AS (
    UPDATE agent_runs SET status = 'cancelled', updated_at = now()
    WHERE status = 'waiting' AND updated_at < now() - interval '7 days'
    RETURNING message_id
  )
  UPDATE messages m SET
    status = 'complete',
    tool_calls = (
      SELECT COALESCE(
        jsonb_agg(
          CASE WHEN call->>'status' = 'waiting'
            THEN jsonb_set(call, '{status}', '"cancelled"')
            ELSE call END
          ORDER BY position
        ),
        '[]'::jsonb
      )
      FROM jsonb_array_elements(m.tool_calls) WITH ORDINALITY AS t(call, position)
    )
  FROM expired
  WHERE m.id = expired.message_id;
  GET DIAGNOSTICS runs_expired = ROW_COUNT;

  -- Finished runs' checkpoints aren't needed after a month.
  DELETE FROM agent_runs
  WHERE status IN ('completed', 'cancelled') AND updated_at < now() - interval '30 days';
  GET DIAGNOSTICS runs_deleted = ROW_COUNT;

  -- Abandoned connector sign-ins.
  UPDATE connector_connections SET oauth_state_hash = NULL, oauth_state_expires_at = NULL
  WHERE oauth_state_expires_at < now();
  GET DIAGNOSTICS states_cleared = ROW_COUNT;

  -- Signup codes and reset links that have expired.
  DELETE FROM signup_challenges WHERE expires_at < now() - interval '1 day';
  GET DIAGNOSTICS signups_deleted = ROW_COUNT;
  DELETE FROM password_resets WHERE expires_at < now() - interval '1 day';
  GET DIAGNOSTICS resets_deleted = ROW_COUNT;
  DELETE FROM workspace_invitations
  WHERE expires_at < now() - interval '30 days'
     OR accepted_at < now() - interval '30 days'
     OR revoked_at < now() - interval '30 days';
  GET DIAGNOSTICS invitations_deleted = ROW_COUNT;
  DELETE FROM audit_events WHERE created_at < now() - interval '365 days';
  GET DIAGNOSTICS audit_deleted = ROW_COUNT;

  RETURN jsonb_build_object(
    'refreshTokensDeleted', refresh_deleted,
    'waitingRunsExpired', runs_expired,
    'agentRunsDeleted', runs_deleted,
    'oauthStatesCleared', states_cleared,
    'signupsDeleted', signups_deleted,
    'passwordResetsDeleted', resets_deleted,
    'invitationsDeleted', invitations_deleted,
    'auditEventsDeleted', audit_deleted
  );
END;
$$;
--> statement-breakpoint

-- An unconfirmed account loses every way in set up before the email was
-- proven: password, two-step sign-in, and sessions.
CREATE OR REPLACE FUNCTION app.reset_unverified_account(target_user uuid)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  PERFORM 1 FROM users WHERE id = target_user AND email_verified_at IS NULL FOR UPDATE;
  IF NOT FOUND THEN
    RETURN false;
  END IF;
  UPDATE users SET
    password_hash = NULL,
    totp_secret = NULL,
    totp_pending_secret = NULL,
    totp_enabled_at = NULL,
    totp_last_step = NULL
  WHERE id = target_user;
  DELETE FROM recovery_codes WHERE user_id = target_user;
  UPDATE refresh_tokens SET revoked_at = now() WHERE user_id = target_user AND revoked_at IS NULL;
  RETURN true;
END;
$$;
