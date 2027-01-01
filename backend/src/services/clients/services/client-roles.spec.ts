import { describe, expect, test } from "@jest/globals";
import { impliedRoles, satisfiesRoles } from "./client-roles";

describe("satisfiesRoles (multi-tenant authorization)", () => {
  test("a non-member (no effective roles) is refused, even with an empty required list", () => {
    // Regression: checkClientRoles([]) must NOT authorize a non-member.
    expect(satisfiesRoles([], [])).toBe(false);
    expect(satisfiesRoles([], ["CONTACTS_READ"])).toBe(false);
    expect(satisfiesRoles([], ["CLIENT_MANAGE"])).toBe(false);
  });

  test("a member (has at least one role) passes an empty required list", () => {
    expect(satisfiesRoles(["ANY", "CONTACTS_READ"], [])).toBe(true);
  });

  test("a specific required role is enforced", () => {
    expect(satisfiesRoles(["ANY", "CONTACTS_READ"], ["CONTACTS_READ"])).toBe(
      true
    );
    expect(satisfiesRoles(["ANY"], ["CONTACTS_READ"])).toBe(false);
  });

  test("all required roles must be present", () => {
    expect(
      satisfiesRoles(["CONTACTS_READ", "INVOICES_READ"], [
        "CONTACTS_READ",
        "INVOICES_READ",
      ])
    ).toBe(true);
    expect(
      satisfiesRoles(["CONTACTS_READ"], ["CONTACTS_READ", "INVOICES_READ"])
    ).toBe(false);
  });

  test("a member is recognised end-to-end through impliedRoles, a non-member is not", () => {
    // A member always carries at least one explicit role -> implied set is non-empty
    expect(satisfiesRoles(impliedRoles(["CONTACTS_READ"]), [])).toBe(true);
    // A non-member has no roles -> implied set stays empty -> refused
    expect(satisfiesRoles(impliedRoles([]), [])).toBe(false);
  });
});
