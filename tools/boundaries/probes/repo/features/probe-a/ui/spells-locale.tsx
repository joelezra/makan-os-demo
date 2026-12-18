// probe: E09
/* eslint-disable no-restricted-syntax -- a page not moved to the kit (LEGACY_MARK) still meets E09 */
export const Joined = ({ instant }: { readonly instant: string }) => <p className="muted">{new Date(instant).toLocaleDateString('en-MY', { timeZone: 'Asia/Kuala_Lumpur' })}</p>;
export const startOf = (date: string) => `${date}T00:00:00+08:00`;
