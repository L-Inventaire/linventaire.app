import platform from "../../../platform";
import { createContext } from "../../../types";
import Clients, { ClientsDefinition } from "../entities/clients";
import ClientsUsers, { ClientsUsersDefinition } from "../entities/clients-users";

/** Companies the user is a member of, without any access check */
export const getActiveClients = async (userId: string): Promise<Clients[]> => {
  const ctx = createContext("active-clients", "SYSTEM");
  const db = await platform.Db.getService();
  const memberships = await db.select<ClientsUsers>(
    ctx,
    ClientsUsersDefinition.name,
    { user_id: userId, active: true }
  );
  const clients = await Promise.all(
    memberships.map((m) =>
      db.selectOne<Clients>(ctx, ClientsDefinition.name, { id: m.client_id })
    )
  );
  return clients.filter(Boolean);
};
