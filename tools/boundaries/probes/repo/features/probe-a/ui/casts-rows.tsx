// probe: E13
declare const answer: { readonly outcome: 'rows'; readonly rows: readonly object[] };
export const total = (answer.rows[0] as { total?: number } | undefined)?.total;
