import { byLocale } from '@makan/command-center/kit';

/** Every word the feature's pages show, one object per locale of the same type. */
export interface TemplateStrings {
  readonly tally: { readonly title: string; readonly total: string; readonly loadFailed: string; readonly add: string; readonly adding: string; readonly full: string; readonly addFailed: string };
}

const en: TemplateStrings = {
  tally: { title: 'Tally', total: 'Total', loadFailed: 'Could not load the tally.', add: 'Add one', adding: 'Adding…', full: 'The tally is full.', addFailed: 'Could not add to the tally.' },
};

const zh: TemplateStrings = {
  tally: { title: '计数', total: '总数', loadFailed: '无法载入计数。', add: '加一', adding: '正在添加…', full: '计数已满。', addFailed: '无法添加到计数。' },
};

const ms: TemplateStrings = {
  tally: { title: 'Kiraan', total: 'Jumlah', loadFailed: 'Tidak dapat memuatkan kiraan.', add: 'Tambah satu', adding: 'Menambah…', full: 'Kiraan sudah penuh.', addFailed: 'Tidak dapat menambah kiraan.' },
};

export const t: TemplateStrings = byLocale({ en, zh, ms });
