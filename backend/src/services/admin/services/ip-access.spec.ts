import { describe, expect, test } from "@jest/globals";
import { isIpAllowed } from "../../clients/services/ip-restriction";
import { addIpToAllowlist, removeIpFromAllowlist } from "./ip-access";

describe("admin IP access", () => {
  describe("gate decision", () => {
    test("an admin with an empty allowlist is blocked from every IP", () => {
      expect(isIpAllowed("1.2.3.4", [])).toBe(false);
    });

    test("only authorized IPs (and their subnets) pass", () => {
      const allowed = ["1.2.3.4", "10.0.0.0/24"];
      expect(isIpAllowed("1.2.3.4", allowed)).toBe(true);
      expect(isIpAllowed("10.0.0.42", allowed)).toBe(true);
      expect(isIpAllowed("1.2.3.5", allowed)).toBe(false);
      expect(isIpAllowed("192.168.0.1", allowed)).toBe(false);
    });

    test("IPv4-mapped IPv6 form of an allowed IP still matches", () => {
      expect(isIpAllowed("::ffff:1.2.3.4", ["1.2.3.4"])).toBe(true);
    });
  });

  describe("addIpToAllowlist", () => {
    test("adds a valid IP and de-duplicates", () => {
      expect(addIpToAllowlist([], "1.2.3.4")).toEqual(["1.2.3.4"]);
      expect(addIpToAllowlist(["1.2.3.4"], "1.2.3.4")).toEqual(["1.2.3.4"]);
      expect(addIpToAllowlist(["1.2.3.4"], "5.6.7.8")).toEqual([
        "1.2.3.4",
        "5.6.7.8",
      ]);
    });

    test("ignores an invalid IP", () => {
      expect(addIpToAllowlist(["1.2.3.4"], "not-an-ip")).toEqual(["1.2.3.4"]);
      expect(addIpToAllowlist(["1.2.3.4"], "")).toEqual(["1.2.3.4"]);
    });
  });

  describe("removeIpFromAllowlist", () => {
    test("removes the matching IP (including its mapped form)", () => {
      expect(removeIpFromAllowlist(["1.2.3.4", "5.6.7.8"], "1.2.3.4")).toEqual([
        "5.6.7.8",
      ]);
      expect(
        removeIpFromAllowlist(["1.2.3.4", "5.6.7.8"], "::ffff:1.2.3.4")
      ).toEqual(["5.6.7.8"]);
    });

    test("leaves the list unchanged for an invalid IP", () => {
      expect(removeIpFromAllowlist(["1.2.3.4"], "nope")).toEqual(["1.2.3.4"]);
    });
  });
});
