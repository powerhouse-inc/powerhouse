import type { PackagePiece } from "@powerhousedao/pieces-framework";
export const pieces: PackagePiece[] = [
  {
    name: "@ledger/piece-accounting",
    entry: "dist/node/pieces/accounting/index.mjs",
  },
];
export default pieces;
