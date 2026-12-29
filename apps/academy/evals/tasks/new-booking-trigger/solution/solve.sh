#!/bin/bash
set -eu
cd /app/project
cp /solution/files/*.ts pieces/scheduling/
sed -i '1i import { newBooking } from "./new-booking.js";' pieces/scheduling/index.ts
sed -i 's/triggers: \[\]/triggers: [newBooking]/' pieces/scheduling/index.ts
