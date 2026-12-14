import { describe, expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));
import { pickNextRoundRobinMember, type RoundRobinCandidate } from "./round-robin";

describe("P7 rodízio (round-robin)", () => {
  const team: RoundRobinCandidate[] = [
    { user_id: "u-1", name: "Ana", status: "active", is_absent: false },
    { user_id: "u-2", name: "Bruno", status: "active", is_absent: true },
    { user_id: "u-3", name: "Carla", status: "active", is_absent: false },
    { user_id: "u-4", name: "Diego", status: "inactive", is_absent: false },
  ];

  it("distribui dois leads seguidos para executivos diferentes pulando ausentes e inativos", () => {
    const first = pickNextRoundRobinMember(team, null);
    expect(first?.user_id).toBe("u-1");

    const second = pickNextRoundRobinMember(team, first?.user_id);
    expect(second?.user_id).toBe("u-3");

    const third = pickNextRoundRobinMember(team, second?.user_id);
    expect(third?.user_id).toBe("u-1");
  });

  it("retorna null quando todos estão ausentes ou inativos", () => {
    const allOut: RoundRobinCandidate[] = [
      { user_id: "u-1", status: "active", is_absent: true },
      { user_id: "u-2", status: "inactive", is_absent: false },
    ];
    expect(pickNextRoundRobinMember(allOut, null)).toBeNull();
  });

  it("isola rodízio por workspace (ponteiros independentes ws-a vs ws-b)", () => {
    const wsA = [
      { user_id: "a-1", status: "active", is_absent: false },
      { user_id: "a-2", status: "active", is_absent: false },
    ];
    const wsB = [
      { user_id: "b-1", status: "active", is_absent: false },
      { user_id: "b-2", status: "active", is_absent: false },
    ];

    const pickA1 = pickNextRoundRobinMember(wsA, null);
    const pickB1 = pickNextRoundRobinMember(wsB, null);
    const pickA2 = pickNextRoundRobinMember(wsA, pickA1?.user_id);

    expect(pickA1?.user_id).toBe("a-1");
    expect(pickB1?.user_id).toBe("b-1");
    expect(pickA2?.user_id).toBe("a-2");
    expect(pickB1?.user_id).not.toBe(pickA2?.user_id);
  });
});
