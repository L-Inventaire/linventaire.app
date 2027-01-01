import { fetchServer } from "@features/utils/fetch-server";
import { AdminIpAccess, TenantDetails, TenantsList } from "./types";

export const ADMIN_IP_NOT_ALLOWED = "ADMIN_IP_NOT_ALLOWED";

const json = async <T>(response: Response, error: string): Promise<T> => {
  const data = await response.json().catch(() => null);
  if (response.status !== 200) {
    const err = new Error(data?.message || error) as Error & { code?: string };
    // Propagate the machine-readable code so the UI can offer the IP-access flow
    err.code = data?.code || (data?.message || "").split(":")[0] || undefined;
    throw err;
  }
  return data as T;
};

export class AdminApiClient {
  static getTenants = async () =>
    json<TenantsList>(
      await fetchServer(`/api/admin/v1/tenants`),
      "Error getting companies",
    );

  static getTenant = async (id: string) =>
    json<TenantDetails>(
      await fetchServer(`/api/admin/v1/tenants/${encodeURIComponent(id)}`),
      "Error getting company",
    );

  static getIpAccess = async () =>
    json<AdminIpAccess>(
      await fetchServer(`/api/admin/v1/ip-access`),
      "Error getting IP access",
    );

  static requestIpAccess = async () =>
    json<{ success: boolean; ip: string }>(
      await fetchServer(`/api/admin/v1/ip-access/request`, { method: "POST" }),
      "Error requesting IP authorization",
    );

  static authorizeIp = async (token: string) =>
    json<{ success: boolean; ip: string; allowed_ips: string[] }>(
      await fetchServer(`/api/admin/v1/ip-access/authorize`, {
        method: "POST",
        body: JSON.stringify({ token }),
      }),
      "Error authorizing IP",
    );
}
