import { StaffId } from './ids.ts';

/**
 * The tests' and the emulator's owner: the one staff id every fixture acts
 * as (audit CLD-02). No real cloud names it: STAFF_DEV_ID is set apart on
 * each, and live mounts no staff dev token at all, so it is an owner nowhere
 * (packages/cloud/tests/auth.test.ts).
 */
export const FIXTURE_OWNER = StaffId.parse('0192a1b2-0000-7000-8000-00000000f001');
