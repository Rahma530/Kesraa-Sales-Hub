import { Role } from "@/lib/enums";
import {
  can,
  defaultRouteForRole,
  isManagementRole,
  teamRoleForManager,
  PERMISSIONS,
  PermissionKey,
} from "./permissions";

describe("permissions — can()", () => {
  it("allows a role explicitly listed for a permission", () => {
    expect(can(Role.ADMIN, "DELETE_LEAD")).toBe(true);
  });

  it("denies a role not listed for a permission", () => {
    // DELETE_LEAD is admin-only by design — everyone else must be denied.
    expect(can(Role.TELE_SALES, "DELETE_LEAD")).toBe(false);
    expect(can(Role.SALES, "DELETE_LEAD")).toBe(false);
    expect(can(Role.HEAD_OF_SALES, "DELETE_LEAD")).toBe(false);
    expect(can(Role.HEAD_OF_TELE_SALES, "DELETE_LEAD")).toBe(false);
  });

  it("every permission list only contains valid Role values (catches typos in PERMISSIONS)", () => {
    const validRoles = Object.values(Role);
    for (const key of Object.keys(PERMISSIONS) as PermissionKey[]) {
      for (const role of PERMISSIONS[key]) {
        expect(validRoles).toContain(role);
      }
    }
  });

  it("HOLD_MEETING excludes Tele-Sales (they schedule, but don't join the meeting)", () => {
    expect(can(Role.TELE_SALES, "HOLD_MEETING")).toBe(false);
    expect(can(Role.SALES, "HOLD_MEETING")).toBe(true);
  });

  it("MANAGE_MARKETING_PERFORMANCE is limited to admin and the two head roles", () => {
    expect(can(Role.ADMIN, "MANAGE_MARKETING_PERFORMANCE")).toBe(true);
    expect(can(Role.HEAD_OF_SALES, "MANAGE_MARKETING_PERFORMANCE")).toBe(true);
    expect(can(Role.HEAD_OF_TELE_SALES, "MANAGE_MARKETING_PERFORMANCE")).toBe(true);
    expect(can(Role.TELE_SALES, "MANAGE_MARKETING_PERFORMANCE")).toBe(false);
    expect(can(Role.SALES, "MANAGE_MARKETING_PERFORMANCE")).toBe(false);
  });

  it("MANAGE_USERS is admin-only", () => {
    for (const role of Object.values(Role)) {
      expect(can(role, "MANAGE_USERS")).toBe(role === Role.ADMIN);
    }
  });
});

describe("defaultRouteForRole", () => {
  it.each([
    [Role.ADMIN, "/admin"],
    [Role.HEAD_OF_SALES, "/admin"],
    [Role.HEAD_OF_TELE_SALES, "/admin"],
    [Role.TELE_SALES, "/tele-sales"],
    [Role.SALES, "/sales"],
  ])("routes %s to %s", (role, expected) => {
    expect(defaultRouteForRole(role)).toBe(expected);
  });
});

describe("isManagementRole", () => {
  it("is true for admin and both head roles", () => {
    expect(isManagementRole(Role.ADMIN)).toBe(true);
    expect(isManagementRole(Role.HEAD_OF_SALES)).toBe(true);
    expect(isManagementRole(Role.HEAD_OF_TELE_SALES)).toBe(true);
  });

  it("is false for individual-contributor roles", () => {
    expect(isManagementRole(Role.TELE_SALES)).toBe(false);
    expect(isManagementRole(Role.SALES)).toBe(false);
  });
});

describe("teamRoleForManager", () => {
  it("returns null for ADMIN (unrestricted — manages everyone)", () => {
    expect(teamRoleForManager(Role.ADMIN)).toBeNull();
  });

  it("maps each head role to the team it manages", () => {
    expect(teamRoleForManager(Role.HEAD_OF_SALES)).toBe(Role.SALES);
    expect(teamRoleForManager(Role.HEAD_OF_TELE_SALES)).toBe(Role.TELE_SALES);
  });

  it("returns undefined for non-manager roles", () => {
    expect(teamRoleForManager(Role.TELE_SALES)).toBeUndefined();
    expect(teamRoleForManager(Role.SALES)).toBeUndefined();
  });
});
