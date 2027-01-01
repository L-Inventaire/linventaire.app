import { AnimatedBackground } from "@atoms/animated-background";
import { Button } from "@atoms/button/button";
import Link from "@atoms/link";
import SingleCenterCard from "@atoms/single-center-card/single-center-card";
import { Info, Title } from "@atoms/text";
import { useAuth } from "@features/auth/state/use-auth";
import { ClientsApiClient } from "@features/clients/api-client/api-client";
import { useClients } from "@features/clients/state/use-clients";
import { useEInvoicingConfig } from "@features/e-invoicing/hooks/use-e-invoicing-config";
import { getRoute, ROUTES } from "@features/routes";
import { useMutation } from "@tanstack/react-query";
import toast from "react-hot-toast";
import { useSearchParams } from "react-router-dom";

/**
 * Last step of the creation of a company, shown instead of the application:
 * the SuperPDP verification, or "later" which asks the support to call back.
 */
export const FinalizeCompanyView = () => {
  const { logout } = useAuth();
  const { client, clients } = useClients();
  const canManage = !!client?.roles?.list?.includes("CLIENT_MANAGE");
  const otherClients = clients.filter(
    (c) =>
      c.client_id !== client?.client_id &&
      c.client.onboarding?.status !== "pending",
  );

  return (
    <div className="h-full w-full absolute sm:bg-transparent">
      <SingleCenterCard insetLogo>
        {canManage ? <VerificationStep /> : <WaitingForManager />}

        <Info className="block mt-8">
          {otherClients.map((c) => (
            <Link
              key={c.client_id}
              className="block mb-1"
              to={getRoute(ROUTES.Home, { client: c.client_id })}
            >
              Ouvrir {c.client.company.name}
            </Link>
          ))}
          <Link className="block mb-1" to={ROUTES.JoinCompany}>
            Rejoindre ou créer une autre entreprise
          </Link>
          <Link className="block" onClick={() => logout()}>
            Se déconnecter
          </Link>
        </Info>
      </SingleCenterCard>
      <AnimatedBackground />
    </div>
  );
};

const WaitingForManager = () => {
  const { client } = useClients();
  return (
    <>
      <Title>{client?.client?.company?.name} est presque prêt</Title>
      <Info className="block mt-2 mb-4">
        Un administrateur de l'entreprise doit d'abord terminer sa création.
        Revenez ici ensuite.
      </Info>
      <Button
        size="md"
        theme="primary"
        className="w-full"
        onClick={() => document.location.reload()}
      >
        Actualiser
      </Button>
    </>
  );
};

const VerificationStep = () => {
  const { client, refresh } = useClients();
  const { config, authorize, testConnection } = useEInvoicingConfig();
  // Back from SuperPDP without having finished
  const [params] = useSearchParams();
  const error =
    params.get("superpdp") === "error"
      ? params.get("message") || "La vérification n'a pas abouti."
      : config?.connection_status === "error"
        ? config.last_error || "La connexion à SuperPDP a échoué."
        : "";

  const postpone = useMutation({
    mutationFn: () => ClientsApiClient.postponeOnboarding(client!.client_id),
    onSuccess: async () => {
      toast.success("C'est noté, nous vous recontacterons.");
      await refresh();
    },
    onError: () => {
      toast.error("Une erreur est survenue. Veuillez réessayer.");
    },
  });

  return (
    <>
      <Title>Vérifiez votre identité</Title>
      <Info className="block mt-2 mb-4">
        Dernière étape pour {client?.client?.company?.name} : activer la
        facturation électronique. Vous allez être redirigé vers SuperPDP,
        plateforme agréée par l'administration fiscale, pour vérifier votre
        identité et votre entreprise, puis ramené ici.
      </Info>
      {!!error && (
        <Info noColor className="block mb-4 text-red-500">
          {error}
        </Info>
      )}
      <div className="space-y-2">
        <Button
          size="md"
          theme="primary"
          className="w-full"
          loading={authorize.isPending}
          disabled={postpone.isPending}
          onClick={() => authorize.mutate()}
        >
          Vérifier mon identité
        </Button>
        {config?.connection_status === "error" && (
          <Button
            size="md"
            theme="outlined"
            className="w-full"
            loading={testConnection.isPending}
            onClick={() =>
              testConnection.mutate(undefined, { onSettled: refresh })
            }
          >
            J'ai déjà terminé, vérifier à nouveau
          </Button>
        )}
        <Button
          size="md"
          theme="outlined"
          className="w-full"
          loading={postpone.isPending}
          disabled={authorize.isPending}
          onClick={() => postpone.mutate()}
        >
          Je préfère m'en occuper plus tard
        </Button>
      </div>
      <Info className="block mt-2">
        Si vous choisissez plus tard, notre équipe vous recontactera.
      </Info>
    </>
  );
};
