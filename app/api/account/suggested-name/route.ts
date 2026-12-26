// GET /api/account/suggested-name: used once, on a new player's first visit, to offer a nickname.
import {getCurrentUser} from '@/lib/auth';

// The name a sign-in provider such as Google gave for the signed-in player, so the first-visit
// step can offer it as their nickname. It is returned only to that player and is never stored
// as their public name unless they confirm it.
export async function GET() {
  const user = await getCurrentUser();
  return Response.json({name: user?.suggestedName ?? null}, {headers: {'Cache-Control': 'private, no-store'}});
}
