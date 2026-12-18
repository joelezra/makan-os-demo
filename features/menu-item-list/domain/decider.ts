import { GROUP_ROW, MenuItemId, accept, deciderFor, foldKey, recordIdOf, refuse, row } from '@makan/contracts';
import { CategoryLocalNamesSet, ItemCreated, ItemDeactivated, ItemLocalNamesSet, MenuItemSourceIdsSet, ItemUpdated } from './events.ts';
import type { declared } from './manifest.ts';
import { itemCodes, itemList, menuCategories, menuItemSourceIds } from './projections.ts';
import { MENU_ITEM_SOURCES, sourceKey } from './values.ts';

const { on, define } = deciderFor<typeof declared>();

const codeHolder = (code: string | undefined) => (code === undefined ? {} : { code: row(itemCodes, foldKey(code)) });

const itemIdOf = (named: MenuItemId | undefined, commandId: Parameters<typeof recordIdOf>[0]): MenuItemId => named ?? MenuItemId.parse(recordIdOf(commandId));

const sourceRow = (system: (typeof MENU_ITEM_SOURCES)[number], id: string | null | undefined) => (id === undefined || id === null ? undefined : row(menuItemSourceIds, sourceKey(system, id)));

/** The menu item list's decider: a change that changes nothing emits nothing, so a retry is harmless. */
export const decider = define({
  'set menu item': on('set menu item', {
    load: (command) => ({ held: row(itemList, itemIdOf(command.body.itemId, command.commandId)), ...codeHolder(command.body.code) }),
    decide(state, command) {
      const { name, code, category, pieceGrams } = command.body;
      const itemId = itemIdOf(command.body.itemId, command.commandId);
      const holder = 'code' in state ? state.code : undefined;
      if (holder !== undefined && holder.itemId !== itemId) return refuse('item code taken', { itemId: holder.itemId });
      if (command.body.itemId === undefined) return accept([ItemCreated.emit({ itemId, name, code: code ?? null, category: category ?? null, pieceGrams: pieceGrams ?? null }, {})]);
      const held = state.held;
      if (held === undefined) return refuse('unknown item');
      if (!held.active) return refuse('item deactivated');
      const facts = { itemId, name, code: code ?? held.code, category: category === undefined ? held.category : category, pieceGrams: pieceGrams === undefined ? held.pieceGrams : pieceGrams };
      const changed = facts.name !== held.name || facts.code !== held.code || facts.category !== held.category || facts.pieceGrams !== held.pieceGrams;
      return accept(changed ? [ItemUpdated.emit(facts, {})] : []);
    },
  }),

  'set item local names': on('set item local names', {
    load: (command) => ({ held: row(itemList, command.body.itemId) }),
    decide(state, command) {
      if (state.held === undefined) return refuse('unknown item');
      if (!state.held.active) return refuse('item deactivated');
      const { itemId, nameMs, nameZh } = command.body;
      if (state.held.nameMs === nameMs && state.held.nameZh === nameZh) return accept([]);
      return accept([ItemLocalNamesSet.emit({ itemId, nameMs, nameZh }, {})]);
    },
  }),

  'set menu item source ids': on('set menu item source ids', {
    load: (command) => {
      const feedme = sourceRow('feedme', command.body.feedme);
      const storehub = sourceRow('storehub', command.body.storehub);
      return { held: row(itemList, command.body.itemId), ...(feedme === undefined ? {} : { feedme }), ...(storehub === undefined ? {} : { storehub }) };
    },
    decide(state, command) {
      const held = state.held;
      if (held === undefined) return refuse('unknown item');
      if (!held.active) return refuse('item deactivated');
      const { itemId } = command.body;
      for (const system of MENU_ITEM_SOURCES) {
        const given = system === 'feedme' ? state.feedme : state.storehub;
        if (given?.itemId != null && given.itemId !== itemId) return refuse('source id taken', { 'sourceId.system': system, 'sourceId.id': given.sourceId, itemId: given.itemId });
      }
      const changes = MENU_ITEM_SOURCES.flatMap((system) => {
        const now = command.body[system];
        const was = held.sourceIds[system];
        if (now === undefined || now === was) return [];
        const cleared = was === null ? [] : [MenuItemSourceIdsSet.emit({ itemId, system, sourceId: null, was }, {})];
        return now === null ? cleared : [...cleared, MenuItemSourceIdsSet.emit({ itemId, system, sourceId: now, was: null }, {})];
      });
      return accept(changes);
    },
  }),

  'deactivate menu item': on('deactivate menu item', {
    load: (command) => ({ held: row(itemList, command.body.itemId) }),
    decide(state, command) {
      if (state.held === undefined) return refuse('unknown item');
      if (!state.held.active) return accept([]);
      return accept([ItemDeactivated.emit({ itemId: command.body.itemId }, {})]);
    },
  }),

  'set category local names': on('set category local names', {
    load: () => ({ held: row(menuCategories, GROUP_ROW) }),
    decide(state, command) {
      const { category, nameMs, nameZh } = command.body;
      const held = state.held?.categories.find((at) => at.category === category);
      const naming = nameMs !== null || nameZh !== null;
      if (naming && (held === undefined || held.menuItemIds.length === 0)) return refuse('unknown category');
      const was = held === undefined || (held.nameMs === null && held.nameZh === null) ? null : { nameMs: held.nameMs, nameZh: held.nameZh };
      if ((was?.nameMs ?? null) === nameMs && (was?.nameZh ?? null) === nameZh) return accept([]);
      return accept([CategoryLocalNamesSet.emit({ category, nameMs, nameZh, was }, {})]);
    },
  }),
});
