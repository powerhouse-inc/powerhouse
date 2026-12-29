import { createMockActionContext } from "@powerhousedao/pieces-framework";

export type TimeEntry = {
  description: string;
  minutes: number;
  hourlyRateCents: number;
};
export const sample: TimeEntry = {
  description: "Site visit",
  minutes: 75,
  hourlyRateCents: 8000,
};

export function importContext(propsValue: TimeEntry) {
  return createMockActionContext({ propsValue });
}
