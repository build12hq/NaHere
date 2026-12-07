const key = "nahere-fixtures-v1";
export const sample = {
  id: "demo-home",
  label: "My place in Yaba",
  addressText: "Akoka, Yaba, Lagos",
  code: "NH-YABA-24",
  visibility: "PRIVATE",
  version: 1,
  building: { latitude: 6.5172, longitude: 3.3821 },
  entrances: [
    {
      id: "gate-1",
      label: "Yellow gate",
      primary: true,
      latitude: 6.5171,
      longitude: 3.382,
      notes:
        "After the pharmacy, turn left. Look for the yellow gate beside the blue kiosk.",
    },
  ],
  landmarks: [
    {
      id: "landmark-1",
      label: "Blue kiosk",
      notes: "The gate is just after it.",
    },
  ],
  shares: [],
  traces: [],
  reports: [],
  photos: [],
};
const seed = {
  addresses: [sample],
  inbox: [
    {
      id: "delivery-demo",
      address: {
        ...sample,
        label: "Pickup at Amaka’s",
        addressText: "Rumuola, Port Harcourt",
        code: "NH-PH-08",
      },
    },
  ],
  profile: {
    displayName: "Amaka Okafor",
    handle: "amaka",
    email: "amaka@example.test",
    role: "USER",
  },
};
export function load() {
  try {
    return JSON.parse(localStorage.getItem(key)) ?? structuredClone(seed);
  } catch {
    return structuredClone(seed);
  }
}
export function persist(state) {
  try {
    localStorage.setItem(key, JSON.stringify(state));
  } catch {
    /* Preview works for this tab. */
  }
}
export const uid = () =>
  globalThis.crypto?.randomUUID?.() ??
  Date.now().toString(36) + "-" + Math.random().toString(36).slice(2);
export function newAddress(body) {
  return {
    ...body,
    id: uid(),
    code: "NH-" + uid().slice(0, 8).toUpperCase(),
    version: 1,
    shares: [],
    traces: [],
    reports: [],
    photos: [],
  };
}
export function guestView(state, token) {
  if (token === "demo") return sample;
  const a = state.addresses.find((a) =>
    a.shares.some(
      (g) =>
        g.id === token &&
        g.kind === "LINK" &&
        !g.revoked &&
        Date.parse(g.expiresAt) > Date.now(),
    ),
  );
  return a?.archived || a?.hidden ? undefined : a;
}
