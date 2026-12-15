// A past day is Today with a date (/?day=): old links and bookmarks go there.
import { redirect } from '@sveltejs/kit';
import type { PageServerLoad } from './$types';
import { lockable } from '#lib/server/withhold.ts';

export const load: PageServerLoad = lockable(({ params }) => redirect(303, `/?day=${params.date}`));
