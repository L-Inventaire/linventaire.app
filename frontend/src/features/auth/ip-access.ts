import { useEffect, useState } from "react";

export const IP_NOT_ALLOWED = "IP_NOT_ALLOWED";

const EVENT = "ip-not-allowed";
let blocked = false;

/** Any response can tell that the user must first authorize their IP by email */
export const detectIpNotAllowed = async (response: Response) => {
  if (response.status !== 403) return;
  const data = await response
    .clone()
    .json()
    .catch(() => null);
  if (data?.code !== IP_NOT_ALLOWED) return;
  blocked = true;
  window.dispatchEvent(new Event(EVENT));
};

export const useIpNotAllowed = () => {
  const [value, setValue] = useState(blocked);
  useEffect(() => {
    const update = () => setValue(blocked);
    update();
    window.addEventListener(EVENT, update);
    return () => window.removeEventListener(EVENT, update);
  }, []);
  return value;
};
