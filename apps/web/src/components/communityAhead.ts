/**
 * The figures of the community build, asked for while the lesson is still on its way. The strip that shows them comes only with the
 * keyboard; asking then would leave its place empty for one more trip to the server.
 */
import type { CommunityStatus } from '@typeguru/contracts';
import { fetchCommunity } from '../api';
import { switchGameBanner } from './gameBannerState';
import { lessonMeter } from './lessonMeter';

let ahead: Promise<CommunityStatus> | null = null;

/** also when a lesson was saved or somebody else signed in meanwhile: the answer may be without it */
export const dropCommunityAhead = (): void => {
    ahead = null;
};

export function askCommunityAhead(): void {
    // a finished lesson is still on its way to the server: the strip asks by itself once it is saved
    if (ahead || !lessonMeter.settled()) return;
    ahead = fetchCommunity();
    // the strip asks again when this fails
    ahead.catch(() => {});
}

/** the answer asked for ahead, once; otherwise a new one */
export async function takeCommunity(): Promise<CommunityStatus> {
    const asked = ahead;
    ahead = null;
    const status = await (asked ? asked.catch(fetchCommunity) : fetchCommunity());
    switchGameBanner(status.gameBanner === true);
    return status;
}

if (typeof window !== 'undefined') for (const event of ['tg:xp', 'tg:auth']) window.addEventListener(event, dropCommunityAhead);
