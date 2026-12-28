export type Delivery = {
  number: string;
  lines: {
    partCode: string;
    quantity: number;
    condition: "NEW" | "REFURBISHED";
  }[];
};

export const sampleDelivery: Delivery = {
  number: "D-105",
  lines: [
    { partCode: "P-01234", quantity: 2, condition: "NEW" },
    { partCode: "P-06789", quantity: 1, condition: "REFURBISHED" },
  ],
};
