import { PageLoader } from "@atoms/page-loader";
import { Button } from "@atoms/button/button";
import { AdminApiClient } from "@features/admin/api-client";
import { useQuery } from "@tanstack/react-query";
import { Callout, Heading } from "@radix-ui/themes";
import { useSearchParams } from "react-router-dom";

/**
 * Landing page for the one-time link emailed to an administrator. It must be
 * opened from the admin's logged-in session: the backend checks both the signed
 * token (proof of email control) and the session identity before adding the IP.
 */
export const AdminAuthorizeIpPage = () => {
  const [params] = useSearchParams();
  const token = params.get("token") || "";

  const { data, isLoading, isError, error } = useQuery({
    queryKey: ["admin_authorize_ip", token],
    queryFn: () => AdminApiClient.authorizeIp(token),
    enabled: !!token,
    retry: false,
  });

  return (
    <div className="flex justify-center items-center h-full w-full dark:bg-slate-990 bg-slate-50">
      <div className="w-full max-w-lg p-6">
        <Heading size="6">Autorisation d'adresse IP</Heading>

        {!token && (
          <Callout.Root color="red" className="mt-4">
            <Callout.Text>Lien invalide : jeton manquant.</Callout.Text>
          </Callout.Root>
        )}

        {token && isLoading && (
          <div className="mt-6">
            <PageLoader />
          </div>
        )}

        {token && isError && (
          <Callout.Root color="red" className="mt-4">
            <Callout.Text>
              {(error as Error)?.message ||
                "Impossible d'autoriser cette adresse IP."}{" "}
              Assurez-vous d'ouvrir ce lien depuis la session de
              l'administrateur concerné.
            </Callout.Text>
          </Callout.Root>
        )}

        {token && data?.success && (
          <>
            <Callout.Root color="green" className="mt-4">
              <Callout.Text>
                L'adresse IP <b>{data.ip}</b> est désormais autorisée à accéder à
                l'administration de la plateforme.
              </Callout.Text>
            </Callout.Root>
            <Button className="mt-6" theme="primary" to="/">
              Accéder à l'administration
            </Button>
          </>
        )}
      </div>
    </div>
  );
};
