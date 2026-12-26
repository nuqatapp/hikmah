// Who is making this request. backend/index.ts sets it once, and the rules read it anywhere without passing it along.
import {AsyncLocalStorage} from 'node:async_hooks';
export type Actor = {id: string; name: string; signed: boolean; authUserId?: string};
export const actorContext = new AsyncLocalStorage<Actor>();
// The current player: a guest or a signed-in account.
export async function identity(): Promise<Actor> {
  const actor = actorContext.getStore();
  if (!actor) throw new Error('Authenticated backend context is missing.');
  return actor;
}
