import {
  availabilityState,
  displayNameProblem,
  normalizeDisplayName,
  normalizeUsername,
  passwordProblem,
  usernameProblem,
  usernameTypable,
} from "../src/utils/accountValidators";

describe("accountValidators", () => {
  test("normalizeUsername lowercases and trims", () => {
    expect(normalizeUsername("  Rishi21 ")).toBe("rishi21");
  });

  test("usernameTypable keeps legal characters and strips the rest as the user types", () => {
    expect(usernameTypable("ri_shi.21")).toBe("ri_shi21");
    expect(usernameTypable("@rishi 07!")).toBe("@rishi07");
    expect(usernameTypable("rishi@_07")).toBe("rishi@_07");
    expect(usernameTypable("rishi 21!")).toBe("rishi21");
    expect(usernameTypable("x".repeat(30) + "_")).toBe("x".repeat(20));
  });

  test("valid usernames pass", () => {
    for (const name of ["rishi", "Rishi21", "rishi2026", "abc", "a".repeat(20)]) {
      expect(usernameProblem(name)).toBeNull();
    }
  });

  test("underscores and @ are accepted, in any position", () => {
    for (const name of ["rishi_07", "@rishi", "rishi@", "rishi_07@", "r@i_s_h_i", "___", "@@_"]) {
      expect(usernameProblem(name)).toBeNull();
    }
  });

  test("spaces, dots, hyphens and other symbols are rejected", () => {
    for (const name of ["rishi 21", "rishi.21", "rishi-21", "rishié", "rishi🎉", "rishi/21"]) {
      expect(usernameProblem(name)).not.toBeNull();
    }
  });

  test("length bounds enforced", () => {
    expect(usernameProblem("ab")).not.toBeNull();
    expect(usernameProblem("a".repeat(21))).not.toBeNull();
  });

  test("password minimum length", () => {
    expect(passwordProblem("longenough1")).toBeNull();
    expect(passwordProblem("short")).not.toBeNull();
  });

  test("failed availability lookups read as unknown, never taken", () => {
    expect(availabilityState(true)).toBe("free");
    expect(availabilityState(false)).toBe("taken");
    expect(availabilityState(null)).toBe("unknown");
    expect(availabilityState(undefined)).toBe("unknown");
  });

  test("display name is tidied and bounds enforced by codepoints", () => {
    expect(normalizeDisplayName("  Rishi   Teja  ")).toBe("Rishi Teja");
    expect(normalizeDisplayName("Ri\tshi\nTeja\r\n")).toBe("Ri shi Teja");
    expect(normalizeDisplayName("A\u0007B\u0085C")).toBe("A B C");
    expect(displayNameProblem("R")).toBeNull();
    expect(displayNameProblem("a".repeat(30))).toBeNull();
    expect(displayNameProblem(`${"x".repeat(29)}🎧`)).toBeNull();
    expect(displayNameProblem("")).toMatch(/Enter a display name/);
    expect(displayNameProblem(" \n\t ")).toMatch(/Enter a display name/);
    expect(displayNameProblem("a".repeat(31))).toMatch(/30 characters/);
  });
});
