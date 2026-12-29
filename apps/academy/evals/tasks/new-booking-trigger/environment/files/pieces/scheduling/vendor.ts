import { Property } from "@powerhousedao/pieces-framework";

export type Booking = { id: string; sequence: number; address: string };

export const feedProps = {
  feedUrl: Property.ShortText({ displayName: "Booking feed", required: true }),
};

export async function readBookings(feedUrl: string): Promise<Booking[]> {
  const response = await fetch(feedUrl);
  if (!response.ok) throw new Error(`Booking feed returned ${response.status}`);
  return response.json();
}
