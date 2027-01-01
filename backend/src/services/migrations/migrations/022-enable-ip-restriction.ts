import Framework from "#src/platform/index";
import { ClientsDefinition } from "#src/services/clients/entities/clients";
import { addIpToAllowlist } from "#src/services/clients/services/ip-restriction";
import Users, { UsersDefinition } from "#src/services/users/entities/users";
import { Context } from "#src/types";

/**
 * New IPs must be authorized by email, for every company.
 * - Enables the restriction everywhere. The API keys and webhooks stay restricted
 *   only where the restriction was already enabled: servers can't open an email.
 * - Moves the IPs of the platform administrators (users.admin_security) to the
 *   list now shared by all the users (users.security).
 */
export const enableIpRestriction = async (ctx: Context) => {
  const db = await Framework.Db.getService();

  await db.custom(
    ctx,
    `UPDATE ${ClientsDefinition.name}
    SET security = COALESCE(NULLIF(security, 'null'::jsonb), '{}'::jsonb) ||
      jsonb_build_object('ip_restriction', jsonb_build_object(
        'enabled', true,
        'include_api', COALESCE((security #>> '{ip_restriction,enabled}')::boolean, false),
        'allowed_ips', COALESCE(
          NULLIF(security #> '{ip_restriction,allowed_ips}', 'null'::jsonb),
          '[]'::jsonb
        )
      ))`,
    []
  );

  // The column only exists where the previous version ran
  const column = await db.custom<{ rows: any[] }>(
    ctx,
    `SELECT 1 FROM information_schema.columns
    WHERE table_schema = current_schema()
      AND table_name = $1 AND column_name = 'admin_security'`,
    [UsersDefinition.name]
  );
  if (column.rows.length) {
    const admins = await db.custom<{ rows: any[] }>(
      ctx,
      `SELECT id, security, admin_security FROM ${UsersDefinition.name}
      WHERE admin_security #> '{ip_restriction,allowed_ips}' IS NOT NULL`,
      []
    );
    for (const { id, security, admin_security } of admins.rows) {
      const allowed_ips = (
        admin_security.ip_restriction.allowed_ips || []
      ).reduce(
        addIpToAllowlist,
        security?.ip_restriction?.allowed_ips || []
      );
      await db.update<Users>(
        ctx,
        UsersDefinition.name,
        { id },
        { security: { ...(security || {}), ip_restriction: { allowed_ips } } },
        { triggers: false }
      );
    }
  }

  // Raw update: drop the cached rows, once the transaction is committed
  setTimeout(
    () => Framework.Cache?.invalidate(ctx, ClientsDefinition.name),
    5000
  );
};
