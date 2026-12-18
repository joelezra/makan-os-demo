import { addDaysToDate } from '@makan/contracts/client';

/** The month a `YYYY-MM-DD` day falls in, `YYYY-MM`. */
export const monthOf = (day: string) => day.slice(0, 7);

/** The month after a `YYYY-MM` month. */
export const monthAfter = (month: string) => monthOf(addDaysToDate(`${month}-28`, 4));

/** A `YYYY-MM` month's last day, `YYYY-MM-DD`. */
export const lastDayOf = (month: string) => addDaysToDate(`${monthAfter(month)}-01`, -1);
