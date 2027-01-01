import { AnimatedBackground } from "@atoms/animated-background";
import { Button } from "@atoms/button/button";
import SingleCenterCard from "@atoms/single-center-card/single-center-card";
import { Info, Title } from "@atoms/text";
import { AuthApiClient } from "@features/auth/api-client/api-client";
import { AuthJWT } from "@features/auth/jwt";
import { useAuth } from "@features/auth/state/use-auth";
import { useMutation } from "@tanstack/react-query";
import { ReactNode } from "react";
import { useSearchParams } from "react-router-dom";

const Card = ({ title, children }: { title: string; children: ReactNode }) => (
  <div className="h-full w-full absolute sm:bg-transparent">
    <SingleCenterCard insetLogo>
      <Title>{title}</Title>
      {children}
    </SingleCenterCard>
    <AnimatedBackground />
  </div>
);

/** Replaces the application while the IP of the user is not authorized */
export const IpNotAllowedView = () => {
  const { logout } = useAuth();

  return (
    <Card title="Autorisez cette connexion">
      <Info className="block mb-4 mt-2">
        Vous vous connectez depuis une adresse IP inconnue. Nous venons de vous
        envoyer un e-mail : ouvrez le lien qu'il contient pour autoriser cette
        adresse, puis revenez ici.
      </Info>
      <Info className="block mb-4">
        Rien reçu ? Vérifiez vos courriers indésirables, ou réessayez dans
        2 minutes pour recevoir un nouvel e-mail.
      </Info>
      <div className="space-y-2">
        <Button
          size="md"
          theme="primary"
          className="w-full"
          onClick={() => document.location.reload()}
        >
          J'ai autorisé cette adresse
        </Button>
        {!!AuthJWT.token && (
          <Button
            size="md"
            theme="outlined"
            className="w-full"
            onClick={() => logout()}
          >
            Se déconnecter
          </Button>
        )}
      </div>
    </Card>
  );
};

/**
 * Landing page of the link sent by email. A click is required: some mailboxes
 * open the links of the emails by themselves.
 */
export const AuthorizeIpPage = () => {
  const [params] = useSearchParams();
  const authorize = useMutation({
    mutationFn: () => AuthApiClient.authorizeIp(params.get("token") || ""),
  });

  if (authorize.data) {
    return (
      <Card title="Adresse autorisée">
        <Info className="block mb-4 mt-2">
          Vous pouvez maintenant vous connecter depuis l'adresse{" "}
          <b>{authorize.data.ip}</b>.
        </Info>
        <Button
          size="md"
          theme="primary"
          className="w-full"
          onClick={() => document.location.replace("/login")}
        >
          Continuer
        </Button>
      </Card>
    );
  }

  return (
    <Card title="Autoriser une adresse IP">
      <Info className="block mb-4 mt-2">
        N'autorisez cette adresse que si vous venez de vous connecter à
        L'inventaire. Elle sera acceptée pour votre compte et pour les
        entreprises dont vous êtes membre.
      </Info>
      {authorize.isError && (
        <Info noColor className="block mb-4 text-red-500">
          Ce lien n'est plus valable. Connectez-vous à nouveau pour en recevoir
          un autre.
        </Info>
      )}
      <Button
        size="md"
        theme="primary"
        className="w-full"
        loading={authorize.isPending}
        onClick={() => authorize.mutate()}
      >
        Autoriser cette adresse
      </Button>
    </Card>
  );
};
