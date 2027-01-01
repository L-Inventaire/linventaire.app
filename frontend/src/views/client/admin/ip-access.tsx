import { Button } from "@atoms/button/button";
import { Info } from "@atoms/text";
import { AdminApiClient } from "@features/admin/api-client";
import { Callout, Heading } from "@radix-ui/themes";
import { useMutation, useQuery } from "@tanstack/react-query";
import { useState } from "react";
import toast from "react-hot-toast";

/**
 * Shown instead of the admin content when the current IP is not authorized.
 * The administrator asks for a one-time authorization link sent to their
 * account email; opening it from their logged-in session adds the IP.
 */
export const AdminIpBlocked = () => {
  const [sent, setSent] = useState(false);

  const { data } = useQuery({
    queryKey: ["admin_ip_access"],
    queryFn: AdminApiClient.getIpAccess,
  });

  const request = useMutation({
    mutationFn: AdminApiClient.requestIpAccess,
    onSuccess: () => {
      setSent(true);
      toast.success("E-mail d'autorisation envoyé.");
    },
    onError: (e: Error) =>
      toast.error(e.message || "Impossible d'envoyer l'e-mail."),
  });

  return (
    <div className="w-full max-w-2xl mx-auto mt-10">
      <Heading size="6">Accès à l'administration restreint</Heading>

      <Callout.Root color="orange" className="mt-4">
        <Callout.Text>
          L'accès aux pages d'administration de la plateforme est limité à des
          adresses IP autorisées. Votre adresse IP actuelle
          {data?.current_ip ? (
            <>
              {" "}
              (<b>{data.current_ip}</b>)
            </>
          ) : null}{" "}
          n'est pas encore autorisée.
        </Callout.Text>
      </Callout.Root>

      {!sent ? (
        <div className="mt-6">
          <Info className="block mb-3">
            Pour l'autoriser, demandez un e-mail contenant un lien à usage
            unique. Ouvrez ce lien depuis cette session pour ajouter votre
            adresse IP (lien valable 30 minutes).
          </Info>
          <Button
            theme="primary"
            loading={request.isPending}
            onClick={() => request.mutate()}
          >
            M'envoyer un e-mail d'autorisation
          </Button>
        </div>
      ) : (
        <Callout.Root color="green" className="mt-6">
          <Callout.Text>
            Un e-mail d'autorisation vient de vous être envoyé. Ouvrez le lien
            qu'il contient depuis cette session, puis rechargez cette page.
          </Callout.Text>
        </Callout.Root>
      )}
    </div>
  );
};
