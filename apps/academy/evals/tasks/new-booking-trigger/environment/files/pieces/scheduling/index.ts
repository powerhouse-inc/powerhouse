import { createPiece, PieceAuth } from "@powerhousedao/pieces-framework";

export const scheduling = createPiece({
  displayName: "Scheduling",
  description: "Receive vendor bookings.",
  authors: ["dispatch"],
  logoUrl: "https://dispatch.example/scheduling.svg",
  auth: PieceAuth.None(),
  actions: [],
  triggers: [],
});

export default scheduling;
