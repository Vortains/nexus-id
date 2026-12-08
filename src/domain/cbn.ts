/**
 * Simulated CBN core-system subscription check (server-side only).
 * Demo rule: customer ids of the form CBN- + 8 digits with an even final
 * digit have an active fiber subscription. The client submits an id; it can
 * never assert the verification result itself.
 */
export function simulatedCbnSubscriptionCheck(cbnId: string): { active: boolean; reason: string } {
  if (!/^CBN-\d{8}$/.test(cbnId)) {
    return { active: false, reason: "CBN customer id format not recognised by the simulated CBN core system." };
  }
  const checkDigit = Number(cbnId.slice(-1));
  if (checkDigit % 2 !== 0) {
    return { active: false, reason: "Simulated CBN core reports no active subscription for this customer id." };
  }
  return { active: true, reason: "Simulated CBN core confirms an active fiber subscription." };
}
