import { restoreArchived } from '../route'

/** POST — owner only: restore archived telemetry rows (undo Clear Logs). */
export const POST = restoreArchived
